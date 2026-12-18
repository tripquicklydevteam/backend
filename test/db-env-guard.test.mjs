/** Database environment stamp (app/services/dbEnvGuard.js) with an in-memory database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertDatabaseEnvironment, readStamp } from '../app/services/dbEnvGuard.js';

/** Just enough of Sequelize: one key/value table. */
function fakeSequelize() {
  const tables = new Map();
  return {
    tables,
    getQueryInterface: () => ({
      quoteIdentifier: (s) => `\`${s}\``,
      describeTable: async (t) => { if (!tables.has(t)) throw new Error('no table'); return {}; },
      createTable: async (t) => { tables.set(t, new Map()); },
    }),
    async query(sql, { replacements: r } = {}) {
      const t = tables.get(sql.match(/`([a-z_]+system_environment)`/)[1]);
      if (sql.startsWith('SELECT')) return [t.has(r.key) ? [{ value: t.get(r.key) }] : []];
      if (sql.startsWith('DELETE')) { t.delete(r.key); return [[]]; }
      if (sql.startsWith('INSERT')) { t.set(r.key, r.value); return [[]]; }
      throw new Error(`unexpected SQL ${sql}`);
    },
  };
}

test('a new database is stamped with the environment that first starts on it', async () => {
  const db = fakeSequelize();
  const r = await assertDatabaseEnvironment(db, { prefix: 'tq_', appEnv: 'uat', label: 'UAT' });
  assert.deepEqual(r, { stamp: 'uat', created: true });
  assert.equal(await readStamp(db, 'tq_'), 'uat');
  assert.deepEqual(await assertDatabaseEnvironment(db, { prefix: 'tq_', appEnv: 'uat', label: 'UAT' }), { stamp: 'uat', created: false });
});

test('Development cannot start on the Production or UAT database', async () => {
  for (const owner of ['production', 'uat']) {
    const db = fakeSequelize();
    await assertDatabaseEnvironment(db, { prefix: 'tq_', appEnv: owner, label: owner });
    await assert.rejects(() => assertDatabaseEnvironment(db, { prefix: 'tq_', appEnv: 'development', label: 'Development' }), (e) => e.code === 'DB_ENV_MISMATCH' && /belongs to the "/.test(e.message));
  }
});

test('UAT cannot start on the Production database, and the other way round', async () => {
  const prod = fakeSequelize();
  await assertDatabaseEnvironment(prod, { prefix: 'tq_', appEnv: 'production', label: 'Production' });
  await assert.rejects(() => assertDatabaseEnvironment(prod, { prefix: 'tq_', appEnv: 'uat', label: 'UAT' }), /db:claim -- --env=uat/);
  const uat = fakeSequelize();
  await assertDatabaseEnvironment(uat, { prefix: 'tq_', appEnv: 'uat', label: 'UAT' });
  await assert.rejects(() => assertDatabaseEnvironment(uat, { prefix: 'tq_', appEnv: 'production', label: 'Production' }));
});
