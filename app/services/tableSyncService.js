/**
 * Dynamic table syncer — applies schema changes to the database at runtime
 * through Sequelize's QueryInterface (createTable / addColumn / changeColumn /
 * removeColumn / addIndex / dropTable). Every physical name is prefixed.
 *
 * Operations are idempotent: the live table is described first and only the
 * missing / obsolete columns are touched, so a half-applied change can be
 * safely re-run.
 */
import crypto from 'node:crypto';
import sequelize, { physicalTable } from '../config/database.js';
import { systemColumns, linkColumns } from '../models/registry.js';
import { columnDefinition, columnName, columnSignature, LINK_RELATIONS, linkTableName } from './fieldTypes.js';

const qi = () => sequelize.getQueryInterface();

/**
 * Drop a column. On MySQL / MariaDB Sequelize's removeColumn first searches information_schema for foreign keys,
 * which can take minutes (or stop the server) on some MySQL installs. The table's own definition (SHOW CREATE TABLE)
 * lists them at once: drop those on this column, then the column.
 */
async function dropColumn(table, col) {
  const dialect = sequelize.getDialect();
  if (dialect !== 'mysql' && dialect !== 'mariadb') return qi().removeColumn(table, col);
  const q = (n) => `\`${String(n).replace(/`/g, '``')}\``;
  const [[row]] = await sequelize.query(`SHOW CREATE TABLE ${q(table)}`);
  const ddl = String(row?.['Create Table'] || Object.values(row || {})[1] || '');
  for (const m of ddl.matchAll(/CONSTRAINT `([^`]+)` FOREIGN KEY \(`([^`]+)`\)/g)) {
    if (m[2] === col) await sequelize.query(`ALTER TABLE ${q(table)} DROP FOREIGN KEY ${q(m[1])}`);
  }
  await sequelize.query(`ALTER TABLE ${q(table)} DROP COLUMN ${q(col)}`);
}

/** Index names are limited to 63/64 chars on PG/MySQL. */
function indexName(table, column, suffix) {
  const raw = `${table}_${column}_${suffix}`;
  if (raw.length <= 60) return raw;
  return `${raw.slice(0, 48)}_${crypto.createHash('md5').update(raw).digest('hex').slice(0, 8)}`;
}

async function describe(table) {
  try {
    return await qi().describeTable(table);
  } catch {
    return null;
  }
}

/** Map of column → attribute for regular (non-link) fields. */
function columnsOf(schema) {
  const out = new Map();
  for (const [name, attr] of Object.entries(schema?.attributes || {})) {
    const col = columnName(name, attr);
    if (col) out.set(col, attr);
  }
  return out;
}

function linksOf(schema) {
  const out = new Map();
  for (const [name, attr] of Object.entries(schema?.attributes || {})) {
    if (attr.type === 'relation' && LINK_RELATIONS.has(attr.relation)) out.set(name, attr);
  }
  return out;
}

async function addUniqueIndex(table, column) {
  try {
    await qi().addIndex(table, [column], { unique: true, name: indexName(table, column, 'uq') });
  } catch (err) {
    // Existing duplicate data or index already present — surface a clear message.
    if (!/exists|duplicate key name/i.test(err.message)) {
      throw new Error(`Could not add a unique index on "${column}" (does the column contain duplicate values?): ${err.message}`);
    }
  }
}

async function removeUniqueIndex(table, column) {
  try {
    await qi().removeIndex(table, indexName(table, column, 'uq'));
  } catch {
    /* index did not exist */
  }
}

async function ensureLinkTable(schema, field) {
  const table = physicalTable(linkTableName(schema.collectionName, field));
  if (await describe(table)) return;
  await qi().createTable(table, linkColumns());
  await qi().addIndex(table, ['entity_id'], { name: indexName(table, 'entity_id', 'idx') });
  await qi().addIndex(table, ['target_id'], { name: indexName(table, 'target_id', 'idx') });
}

export const tableSyncService = {
  physicalName(schema) {
    return physicalTable(schema.collectionName);
  },

  /** Create the table (and link tables) for a brand-new content type. */
  async createForType(schema) {
    const table = physicalTable(schema.collectionName);
    if (await describe(table)) {
      // Table survived from an earlier install — reconcile instead of failing.
      return this.syncType(null, schema);
    }
    const cols = { ...systemColumns(schema) };
    for (const [col, attr] of columnsOf(schema)) cols[col] = columnDefinition(attr);
    await qi().createTable(table, cols);
    for (const [col, attr] of columnsOf(schema)) if (attr.unique) await addUniqueIndex(table, col);
    if (schema.draftAndPublish) await qi().addIndex(table, ['status'], { name: indexName(table, 'status', 'idx') });
    await qi().addIndex(table, ['deleted_at'], { name: indexName(table, 'deleted_at', 'idx') });
    for (const field of linksOf(schema).keys()) await ensureLinkTable(schema, field);
    return { table, created: true };
  },

  /**
   * Add any missing system columns (e.g. the Trash columns deleted_at /
   * deleted_by_id) to an existing content-type table. Safe to run at every boot.
   * @returns {string[]} the columns that were added
   */
  async ensureSystemColumns(schema) {
    const table = physicalTable(schema.collectionName);
    const live = await describe(table);
    if (!live) return [];
    const added = [];
    for (const [col, def] of Object.entries(systemColumns(schema))) {
      if (live[col] || col === 'id') continue;
      await qi().addColumn(table, col, def);
      added.push(col);
    }
    if (added.includes('deleted_at')) {
      try {
        await qi().addIndex(table, ['deleted_at'], { name: indexName(table, 'deleted_at', 'idx') });
      } catch { /* index already exists */ }
    }
    return added;
  },

  /**
   * Reconcile the live table with `next`. `prev` (the previous schema) is used
   * to know which columns we own and are therefore allowed to drop.
   * @returns {{ added: string[], removed: string[], changed: string[] }}
   */
  async syncType(prev, next) {
    const table = physicalTable(next.collectionName);
    const live = (await describe(table)) || {};
    if (!Object.keys(live).length) {
      await this.createForType(next);
      return { added: [...columnsOf(next).keys()], removed: [], changed: [] };
    }
    const report = { added: [], removed: [], changed: [] };
    const prevCols = columnsOf(prev);
    const nextCols = columnsOf(next);

    // System columns (draft & publish may be toggled on later).
    for (const [col, def] of Object.entries(systemColumns(next))) {
      if (!live[col] && col !== 'id') {
        await qi().addColumn(table, col, def);
        report.added.push(col);
      }
    }

    // Removed columns (only those we previously owned).
    for (const [col, attr] of prevCols) {
      if (!nextCols.has(col) && live[col]) {
        if (attr.unique) await removeUniqueIndex(table, col);
        await dropColumn(table, col);
        report.removed.push(col);
      }
    }

    // Added + changed columns.
    for (const [col, attr] of nextCols) {
      const before = prevCols.get(col);
      if (!live[col]) {
        await qi().addColumn(table, col, columnDefinition(attr));
        if (attr.unique) await addUniqueIndex(table, col);
        report.added.push(col);
        continue;
      }
      if (before && columnSignature(before) !== columnSignature(attr)) {
        if (before.unique) await removeUniqueIndex(table, col);
        await qi().changeColumn(table, col, columnDefinition(attr));
        if (attr.unique) await addUniqueIndex(table, col);
        report.changed.push(col);
        continue;
      }
      if (before && Boolean(before.unique) !== Boolean(attr.unique)) {
        if (attr.unique) await addUniqueIndex(table, col);
        else await removeUniqueIndex(table, col);
        report.changed.push(col);
      }
    }

    // Link tables
    const prevLinks = linksOf(prev);
    const nextLinks = linksOf(next);
    for (const [field] of prevLinks) {
      if (!nextLinks.has(field)) {
        await qi().dropTable(physicalTable(linkTableName(next.collectionName, field)));
        report.removed.push(`${field} (links)`);
      }
    }
    for (const [field, attr] of nextLinks) {
      await ensureLinkTable(next, field);
      const before = prevLinks.get(field);
      if (!before) report.added.push(`${field} (links)`);
      else if (before.target !== attr.target) {
        // Target changed → existing links point at the wrong table; clear them.
        await qi().bulkDelete(physicalTable(linkTableName(next.collectionName, field)), {});
        report.changed.push(`${field} (links)`);
      }
    }
    return report;
  },

  async dropForType(schema) {
    for (const field of linksOf(schema).keys()) {
      await qi().dropTable(physicalTable(linkTableName(schema.collectionName, field)));
    }
    await qi().dropTable(physicalTable(schema.collectionName));
  },
};

export default tableSyncService;
