/**
 * Sequelize connection + global table prefixing.
 *
 * Prefixing mechanism
 * ───────────────────
 * A permanent `beforeDefine` hook runs for EVERY model definition — core models,
 * plugin models, auto-generated belongsToMany "through" models and the dynamic
 * content-type models registered at runtime. It rewrites `options.tableName`
 * to `${DB_TABLE_PREFIX}${tableName}` (idempotent: already-prefixed names are kept).
 *
 * Raw DDL executed through QueryInterface (dynamic table sync) uses
 * `physicalTable(name)` so both paths always agree on the physical name.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Sequelize, Op } from 'sequelize';
import config from './index.js';

export const TABLE_PREFIX = config.db.tablePrefix;

/** camelCase / PascalCase → snake_case */
export const toSnake = (s) =>
  String(s)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase();

/** Resolve the physical (prefixed) table name for a logical name. */
export const physicalTable = (logical) =>
  TABLE_PREFIX && String(logical).startsWith(TABLE_PREFIX) ? String(logical) : `${TABLE_PREFIX}${logical}`;

function buildSequelize() {
  const { db } = config;
  const common = {
    dialect: db.dialect,
    logging: db.logging ? (sql) => console.log(`[sql] ${sql}`) : false,
    define: {
      underscored: true,
      freezeTableName: true,
      timestamps: true,
      charset: db.dialect === 'mysql' ? 'utf8mb4' : undefined,
      collate: db.dialect === 'mysql' ? 'utf8mb4_unicode_ci' : undefined,
    },
    pool: { max: 10, min: 0, idle: 10_000, acquire: 30_000 },
  };

  if (db.dialect === 'sqlite') {
    fs.mkdirSync(path.dirname(db.storage), { recursive: true });
    return new Sequelize({ ...common, storage: db.storage });
  }

  return new Sequelize(db.name, db.user, db.password, {
    ...common,
    host: db.host,
    port: db.port || (db.dialect === 'postgres' ? 5432 : 3306),
    dialectOptions: db.ssl ? { ssl: { require: true, rejectUnauthorized: false } } : {},
  });
}

export const sequelize = buildSequelize();

// ── Global prefix hook ────────────────────────────────────────────────────────
sequelize.addHook('beforeDefine', (attributes, options) => {
  const base = options.tableName || toSnake(options.modelName);
  options.tableName = physicalTable(base);

  // ── Portable JSON columns ──────────────────────────────────────────────────
  // MariaDB stores JSON as LONGTEXT and returns it as a string (as do some
  // MySQL/driver combinations). Give every JSON attribute a getter that parses
  // string values, so models behave identically on SQLite, MySQL, MariaDB and PG.
  for (const [name, def] of Object.entries(attributes)) {
    const type = def && typeof def === 'object' && 'type' in def ? def.type : def;
    const key = type?.key ?? type?.prototype?.key;
    if (key !== 'JSON' || (def && typeof def === 'object' && def.get)) continue;
    const parsing = {
      get() {
        const value = this.getDataValue(name);
        if (typeof value !== 'string') return value;
        try {
          return JSON.parse(value);
        } catch {
          return value;
        }
      },
    };
    attributes[name] = def && typeof def === 'object' && 'type' in def ? { ...def, ...parsing } : { type: def, ...parsing };
  }
});

/** Case-insensitive LIKE operator portable across dialects. */
export const likeOp = () => (config.db.dialect === 'postgres' ? Op.iLike : Op.like);

export async function connectDatabase() {
  await sequelize.authenticate();
  if (config.db.dialect === 'sqlite') {
    // WAL gives much better read/write concurrency for SQLite.
    // NOTE: foreign_keys is intentionally left OFF — SQLite column alters rebuild
    // tables (CREATE/COPY/DROP) and enforced FKs would cascade during the DROP.
    await sequelize.query('PRAGMA journal_mode = WAL;');
  }
  return sequelize;
}

export default sequelize;
