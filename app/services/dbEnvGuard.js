/**
 * Database environment stamp.
 *
 * Every database remembers which environment it belongs to (table <prefix>system_environment, key app_env).
 * The first start of an environment writes the stamp; every later start compares it with APP_ENV and refuses
 * to start on a mismatch. So a developer's computer can never start against the UAT or Production database,
 * and UAT can never start against Production's — even when the database names are the same.
 *
 * A copy of one environment's database used for another (e.g. Production data copied into UAT) is
 * claimed on purpose with:  npm run db:claim -- --env=uat
 */
import { DataTypes } from 'sequelize';

const KEY = 'app_env';

export function stampTableName(prefix = '') {
  return `${prefix}system_environment`;
}

async function ensureTable(sequelize, table) {
  const qi = sequelize.getQueryInterface();
  try {
    await qi.describeTable(table);
  } catch {
    await qi.createTable(table, {
      key: { type: DataTypes.STRING(64), primaryKey: true, allowNull: false },
      value: { type: DataTypes.STRING(255), allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    });
  }
}

export async function readStamp(sequelize, prefix) {
  const table = stampTableName(prefix);
  await ensureTable(sequelize, table);
  const [rows] = await sequelize.query(`SELECT value FROM ${sequelize.getQueryInterface().quoteIdentifier(table)} WHERE ${sequelize.getQueryInterface().quoteIdentifier('key')} = :key`, { replacements: { key: KEY } });
  return rows?.[0]?.value || null;
}

export async function writeStamp(sequelize, prefix, appEnv) {
  const table = stampTableName(prefix);
  await ensureTable(sequelize, table);
  const qi = sequelize.getQueryInterface();
  const t = qi.quoteIdentifier(table);
  const k = qi.quoteIdentifier('key');
  await sequelize.query(`DELETE FROM ${t} WHERE ${k} = :key`, { replacements: { key: KEY } });
  await sequelize.query(`INSERT INTO ${t} (${k}, value, updated_at) VALUES (:key, :value, :now)`, { replacements: { key: KEY, value: appEnv, now: new Date() } });
}

/**
 * Compare the stamp with the running environment. Unstamped → stamp it. Mismatch → throw.
 * @returns {{ stamp: string, created: boolean }}
 */
export async function assertDatabaseEnvironment(sequelize, { prefix, appEnv, label }) {
  const stamp = await readStamp(sequelize, prefix);
  if (!stamp) {
    await writeStamp(sequelize, prefix, appEnv);
    return { stamp: appEnv, created: true };
  }
  if (stamp !== appEnv) {
    const err = new Error(
      `This database belongs to the "${stamp}" environment, but the app is starting as "${appEnv}" (${label}). `
      + 'Refusing to start so one environment never changes another one\'s data. '
      + `Check DATABASE_HOST / DATABASE_NAME in .env.${appEnv}. If this database really is a copy meant for ${appEnv}, `
      + `claim it with: npm run db:claim -- --env=${appEnv}`,
    );
    err.code = 'DB_ENV_MISMATCH';
    throw err;
  }
  return { stamp, created: false };
}

export default { assertDatabaseEnvironment, readStamp, writeStamp, stampTableName };
