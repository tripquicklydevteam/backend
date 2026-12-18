// The saved demo data (app/seeders/demo): complete, without secrets, and safe to import into every environment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isExampleEmail, phonesOf } from '../app/services/demoContacts.js';

const ROOT = path.join(import.meta.dirname, '..');
const snap = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/seeders/demo/snapshot.json'), 'utf8'));
const cells = (table, column) => { const t = snap.tables[table]; const i = t.columns.indexOf(column); return t.rows.map((r) => r[i]); };

test('no system table is in the demo data (settings, logins, the environment stamp of the database)', () => {
  for (const t of ['system_environment', 'settings', 'users', 'roles', 'permissions', 'plugin_states', 'api_tokens', 'audit_logs', 'user_mfa']) assert.ok(!snap.tables[t], t);
});
test('no password hashes, tokens or payment keys', () => {
  assert.doesNotMatch(JSON.stringify(snap), /\$2[aby]\$\d\d\$|rzp_(live|test)_[A-Za-z0-9]{6}|eyJ[\w-]{30,}/);
  for (const h of cells('customer_accounts', 'password_hash')) assert.ok(!h || h === '!set-on-import');
});
test('the people are invented: customers and logins use example.com, and their numbers are known', () => {
  for (const e of [...cells('wc_customers', 'email'), ...cells('customer_accounts', 'email'), ...cells('wc_orders', 'customer_email'), ...snap.users.map((u) => u.email)]) assert.ok(!e || isExampleEmail(e), e);
  assert.ok(phonesOf(snap.tables).includes('9810000000'));
  assert.equal(isExampleEmail('person@tripquickly.com'), false);
});
test('every picture is in the code', () => {
  for (const rel of snap.files) {
    const f = snap.siteImages?.[rel] ? path.join(ROOT, 'public/site/images', snap.siteImages[rel]) : path.join(ROOT, 'app/seeders/demo/uploads', rel);
    assert.ok(fs.existsSync(f), rel);
  }
});
