/**
 * Demo data — ONE seeder for every section (Packages, Hotels, Homestays & Villas, store, agents, referrals…).
 *
 * The demo data is a snapshot of a real database (app/seeders/demo/snapshot.json + the images in
 * app/seeders/demo/uploads/), taken with "Save current data as demo data". So it always matches the code and the
 * content types as they are now — no hand-written lists to keep in step.
 *
 *   npm run demo                  → what the snapshot holds and what the database holds now (changes nothing)
 *   npm run demo:import -- --yes  → replace the content & business data with the demo data (Reset to demo)
 *   npm run demo:clear -- --yes   → remove all content & business data (empty site, staff and settings kept)
 *   npm run demo:save -- --yes    → make the current database the demo data (writes the snapshot files)
 *   Options: --password=Xyz#12345678   password for the demo staff, agents and customers (default: random, printed once)
 *            --env=uat                 the environment (npm run demo:import:dev | :uat | :prod)
 *            --allow-production        Production only: import / clear although the database has real customers or bookings
 *
 * Same code as Settings → Demo data in the admin (Super Admin only). Works in Development, UAT and Production.
 * Production: import and clear are refused as soon as the database holds real business data — a customer, order,
 * booking, payment, message … that did not come from the demo data (see realActivity).
 *
 * Kept, never touched: Super Admin and every staff login that is not in the snapshot, roles, permissions, settings
 * (incl. encrypted keys), plugin settings, theme, Site Settings, API versions / tokens / switches, notification
 * templates & rules, audit log, password policies, MFA. Content types and components only get fields they miss.
 * Before an import or a clear, every row that is replaced is copied to backups/demo-<time>/ (and the removed images).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Op } from 'sequelize';
import config from '../../config/index.js';
import sequelize, { physicalTable } from '../../config/database.js';
import { Role, User } from '../../models/index.js';
import registry from '../../models/registry.js';
import contentTypeService from '../../services/contentTypeService.js';
import passwordService from '../../services/passwordService.js';
import settingsService from '../../services/settingsService.js';
import hooks from '../../services/hooks.js';
import packageCategoryService from '../../services/packageCategoryService.js';
import { phonesOf, rememberPhones } from '../../services/demoContacts.js';
import { HttpError } from '../../services/errors.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
export const SNAPSHOT_FILE = path.join(HERE, 'snapshot.json');
export const SNAPSHOT_UPLOADS = path.join(HERE, 'uploads');
const SITE_IMAGES = path.join(ROOT, 'public', 'site', 'images'); // pictures of the website templates, already in the code
const BACKUP_DIR = path.join(ROOT, 'backups');
const PREFIX = physicalTable('');

/** System tables: never in the demo data, never cleared. */
const SYSTEM = new Set([
  'users', 'roles', 'permissions', 'user_mfa', 'password_histories', 'password_policies', 'settings', 'plugin_states',
  'site_settings', 'theme_settings', 'content_types', 'components', 'audit_logs', 'audit_log_archives',
  'api_endpoint_settings', 'api_field_configs', 'api_tokens', 'api_token_usages', 'api_versions',
  'notify_email_templates', 'notify_rules', 'notify_sms_templates', 'wc_access', 'SequelizeMeta',
  'system_environment', // which environment this database belongs to (dbEnvGuard.js) — must never change here
]);
/** Short-lived or history tables: emptied on import / clear, not part of the demo data. */
const TRANSIENT = new Set([
  'api_idempotency_keys', 'customer_otps', 'customer_sessions', 'customer_password_links', 'wc_carts', 'wc_seat_blocks',
  'notify_logs', 'content_revisions',
]);
/** Records that only real visitors or the team create: one that is newer than the demo import = real business data. */
const ACTIVITY = {
  wc_orders: 'orders', hotel_bookings: 'hotel / homestay bookings', wc_payments: 'payments', wc_customers: 'customers', customer_accounts: 'customer accounts',
  contact_messages: 'contact messages', wc_reviews: 'reviews', wc_waitlist: 'waitlist entries', wc_withdrawals: 'withdrawals', wc_wallet_txns: 'wallet entries', agents: 'agents',
};
/** Settings keys written by the old seeders. */
const OLD_KEYS = ['dummy.seededAt', 'dummy.records', 'dummy.homestaysSeededAt'];
/** Columns that point to a staff user (users.id). */
const USER_COL = /(^|_)user_id$|_by_id$/;
/** Group names for the summary. */
const GROUPS = [
  ['Packages', /^(group_packages|personal_packages|package_categories|destinations|wc_packages|wc_price_rules)/],
  ['Hotels & homestays', /^(hotel|homestay)/],
  ['Orders, payments & invoices', /^wc_(orders|order_|payments|invoices|inventory_log|waitlist|allotments)/],
  ['Customers & wallets', /^(wc_customers|customer_accounts|wc_wallet|wc_withdrawals)/],
  ['Coupons & reviews', /^wc_(coupons|reviews)/],
  ['Agents & referrals', /^(agent|referral)/],
  ['Pages, blogs & messages', /^(pages|blogs|contact_messages|website_layouts)/],
  ['Media library', /^media/],
];

const logical = (t) => (PREFIX && t.startsWith(PREFIX) ? t.slice(PREFIX.length) : t);
const qi = () => sequelize.getQueryInterface();
const dialect = () => sequelize.getDialect();
const quote = (t) => qi().quoteIdentifier(t);
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

export function demoPassword() {
  const pick = (set, n) => Array.from(crypto.randomBytes(n), (b) => set[b % set.length]).join('');
  return `Tq-${pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 3)}${pick('abcdefghijkmnpqrstuvwxyz', 4)}${pick('23456789', 3)}!${pick('abcdefghijkmnpqrstuvwxyz', 2)}`;
}

/** Every prefixed table of this database, by logical name. */
async function liveTables() {
  const all = (await qi().showAllTables()).map((t) => (typeof t === 'string' ? t : t.tableName || t.name));
  return all.filter((t) => !PREFIX || t.startsWith(PREFIX)).map(logical);
}
/** Tables with content & business data (everything that is not system or transient). */
async function dataTables() {
  return (await liveTables()).filter((t) => !SYSTEM.has(t) && !TRANSIENT.has(t)).sort();
}
async function countOf(t) {
  const [[r]] = await sequelize.query(`SELECT COUNT(*) AS n FROM ${quote(physicalTable(t))}`);
  return Number(r.n ?? r.N ?? Object.values(r)[0]) || 0;
}
async function rowsOf(t) {
  return sequelize.query(`SELECT * FROM ${quote(physicalTable(t))}`, { type: sequelize.QueryTypes.SELECT });
}

/** Real business data in this database: [{ label, count }] — empty = only demo data, or nothing. */
export async function realActivity() {
  const since = await settingsService.get('demo.importedAt');
  const live = new Set(await liveTables());
  const out = [];
  for (const [t, label] of Object.entries(ACTIVITY)) {
    if (!live.has(t)) continue;
    const [[r]] = await sequelize.query(`SELECT COUNT(*) AS n FROM ${quote(physicalTable(t))}${since ? ` WHERE ${quote('created_at')} > :since` : ''}`, { replacements: since ? { since: new Date(since) } : {} });
    const n = Number(r.n ?? Object.values(r)[0]) || 0;
    if (n) out.push({ label, count: n });
  }
  return out;
}
async function refuseRealData(allowProduction, what) {
  if (!config.isProd || allowProduction) return;
  const real = await realActivity();
  if (real.length) throw new HttpError(409, `${what} is refused: this Production database holds real data (${real.map((x) => `${x.count} ${x.label}`).join(', ')}).`);
}

function modelColumns(t) {
  const models = Object.values(sequelize.models).filter((m) => String(m.getTableName()?.tableName || m.getTableName()) === physicalTable(t));
  return models.length ? new Set(models.flatMap((m) => Object.values(m.rawAttributes).map((x) => x.field || x.fieldName))) : null;
}

// ── values ─────────────────────────────────────────────────────────────────────
const encode = (v) => {
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v)) return { $b64: v.toString('base64') };
  return v;
};
const DATE_TYPE = /^(DATETIME|TIMESTAMP|DATE\b(?!ONLY)|TIMESTAMP WITH)/i;
function decoder(desc) {
  return (col, v) => {
    if (v === null || v === undefined) return null;
    const type = String(desc[col]?.type || '');
    if (v && typeof v === 'object' && v.$b64 !== undefined) return Buffer.from(v.$b64, 'base64');
    if (typeof v === 'string' && DATE_TYPE.test(type) && !/^DATE$/i.test(type) && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v);
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  };
}

// ── media files ───────────────────────────────────────────────────────────────
function mediaFiles(rows) {
  const out = new Set();
  const add = (url) => { if (typeof url === 'string' && url.startsWith(`${config.uploads.publicPath}/`)) out.add(url.slice(config.uploads.publicPath.length + 1)); };
  for (const r of rows) {
    add(r.url); add(r.thumbnail_url);
    let f = r.formats;
    if (typeof f === 'string') { try { f = JSON.parse(f); } catch { f = null; } }
    if (f && typeof f === 'object') Object.values(f).forEach((x) => add(x?.url));
  }
  return [...out].filter((rel) => !rel.includes('..'));
}
const copyFile = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };

// ── schemas (only add what is missing — never remove a field) ─────────────────
async function addMissingFields(snap, warnings) {
  let changed = 0;
  for (const c of snap.schemas?.components || []) {
    const live = registry.getComponent(c.uid);
    try {
      if (!live) { await contentTypeService.createComponent(c); changed += 1; continue; }
      const missing = Object.keys(c.attributes || {}).filter((k) => !live.attributes?.[k]);
      if (missing.length) { await contentTypeService.updateComponent(c.uid, { ...live, attributes: { ...live.attributes, ...Object.fromEntries(missing.map((k) => [k, c.attributes[k]])) } }); changed += 1; }
    } catch (err) { warnings.push(`Component ${c.uid}: ${err.message}`); }
  }
  for (const s of snap.schemas?.contentTypes || []) {
    const live = registry.getSchema(s.uid);
    if (!live) { warnings.push(`Content type "${s.displayName || s.uid}" does not exist here — its entries were skipped.`); continue; }
    const missing = Object.keys(s.attributes || {}).filter((k) => !live.attributes?.[k]);
    if (!missing.length) continue;
    try {
      await contentTypeService.update(s.uid, { ...live, attributes: { ...live.attributes, ...Object.fromEntries(missing.map((k) => [k, s.attributes[k]])) } });
      changed += 1;
    } catch (err) { warnings.push(`Content type ${s.uid}: fields ${missing.join(', ')} could not be added (${err.message}) — their values were skipped.`); }
  }
  return changed;
}

// ── backup ────────────────────────────────────────────────────────────────────
async function backup(tables, label) {
  const dir = path.join(BACKUP_DIR, `demo-${label}-${stamp()}`);
  fs.mkdirSync(dir, { recursive: true });
  const out = {};
  for (const t of tables) out[t] = (await rowsOf(t)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, encode(v)])));
  fs.writeFileSync(path.join(dir, 'rows.json'), JSON.stringify({ createdAt: new Date().toISOString(), prefix: PREFIX, tables: out }));
  return dir;
}

// ── replace rows (one connection, foreign-key checks off) ───────────────────────
async function withChecksOff(fn) {
  return sequelize.transaction(async (transaction) => {
    const d = dialect();
    if (d === 'mysql' || d === 'mariadb') await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
    if (d === 'postgres') await sequelize.query('SET LOCAL session_replication_role = replica', { transaction }).catch(() => {});
    try { return await fn(transaction); } finally {
      if (d === 'mysql' || d === 'mariadb') await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
    }
  });
}
async function resetSequences(tables) {
  if (dialect() !== 'postgres') return; // MySQL / SQLite move the counter by themselves
  for (const t of tables) {
    const p = physicalTable(t);
    await sequelize.query(`SELECT setval(pg_get_serial_sequence('"${p}"', 'id'), COALESCE((SELECT MAX(id) FROM "${p}"), 0) + 1, false)`).catch(() => {});
  }
}

// ── public API ────────────────────────────────────────────────────────────────
export function readSnapshot() {
  if (!fs.existsSync(SNAPSHOT_FILE)) return null;
  return JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'));
}

/** What the snapshot holds and what the database holds now (by group). */
export async function demoStatus() {
  const snap = readSnapshot();
  const tables = await dataTables();
  const now = {};
  for (const t of tables) now[t] = await countOf(t);
  const group = (counts) => GROUPS.map(([label, re]) => [label, Object.entries(counts).filter(([t]) => re.test(t)).reduce((a, [, n]) => a + n, 0)]);
  const snapCounts = snap ? Object.fromEntries(Object.entries(snap.tables).map(([t, x]) => [t, x.rows.length])) : {};
  return {
    snapshot: snap ? { createdAt: snap.createdAt, from: snap.from, users: snap.users.map((u) => ({ email: u.email, role: u.role })), images: snap.files.length, groups: group(snapCounts), total: Object.values(snapCounts).reduce((a, n) => a + n, 0), tables: Object.keys(snap.tables).length } : null,
    database: { groups: group(now), total: Object.values(now).reduce((a, n) => a + n, 0) },
    production: config.isProd,
    real: config.isProd ? await realActivity() : [],
    importedAt: (await settingsService.get('demo.importedAt')) || null,
  };
}

/** Make the current database the demo data (writes snapshot.json and copies the images). */
export async function saveSnapshot({ user = null } = {}) {
  const tables = await dataTables();
  const out = {};
  let media = [];
  for (const t of tables) {
    const rows = await rowsOf(t);
    if (t === 'media') media = rows;
    const known = modelColumns(t); // a column no model uses any more (left by an older version) is not saved
    const columns = (rows.length ? Object.keys(rows[0]) : Object.keys(await qi().describeTable(physicalTable(t)))).filter((c) => !known || known.has(c));
    // No password hashes or sign-in secrets in the codebase: the demo password is set on import.
    const SECRET = /^(password_hash|token_hash|reset_token_hash|otp_hash|secret)$/;
    out[t] = { columns, rows: rows.map((r) => columns.map((c) => (SECRET.test(c) && r[c] ? '!set-on-import' : encode(r[c])))) };
  }
  // Demo staff & agent logins (not the Super Admin): email, name and role — the password is set on import.
  const supers = (await Role.findAll({ where: { code: 'super-admin' } })).map((r) => r.id);
  const roles = new Map((await Role.findAll()).map((r) => [r.id, r.code]));
  const users = (await User.findAll({ where: { roleId: { [Op.notIn]: supers.length ? supers : [0] } } })).map((u) => ({ id: u.id, email: u.email, username: u.username, firstname: u.firstname, lastname: u.lastname, role: roles.get(u.roleId), isActive: u.isActive }));
  // Images
  const files = mediaFiles(media);
  fs.rmSync(SNAPSHOT_UPLOADS, { recursive: true, force: true });
  const missing = [];
  // Pictures of the website templates are in public/site/images already: only their place is written down.
  const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
  const known = new Map((fs.existsSync(SITE_IMAGES) ? fs.readdirSync(SITE_IMAGES, { recursive: true, withFileTypes: true }) : []).filter((e) => e.isFile()).map((e) => { const f = path.join(e.parentPath, e.name); return [sha(f), path.relative(SITE_IMAGES, f).replace(/\\/g, '/')]; }));
  const site = {};
  for (const rel of files) {
    const from = path.join(config.uploads.dir, rel);
    if (!fs.existsSync(from)) { missing.push(rel); continue; }
    const same = known.get(sha(from));
    if (same) site[rel] = same; else copyFile(from, path.join(SNAPSHOT_UPLOADS, rel));
  }
  const schemas = {
    contentTypes: registry.all().map((s) => ({ uid: s.uid, kind: s.kind, displayName: s.displayName, singularName: s.singularName, pluralName: s.pluralName, collectionName: s.collectionName, description: s.description, icon: s.icon, draftAndPublish: s.draftAndPublish, attributes: s.attributes })),
    components: registry.allComponents().map((c) => ({ uid: c.uid, category: c.category, name: c.name, displayName: c.displayName, description: c.description, icon: c.icon, attributes: c.attributes })),
  };
  const snap = { version: 1, createdAt: new Date().toISOString(), from: { app: config.appName, env: config.appEnv }, schemas, users, files: files.filter((f) => !missing.includes(f)), siteImages: site, tables: out };
  // One table per line: small, readable diffs when the demo data changes.
  const body = [
    '{',
    `"version":1,"createdAt":${JSON.stringify(snap.createdAt)},"from":${JSON.stringify(snap.from)},`,
    `"schemas":${JSON.stringify(schemas)},`,
    `"users":${JSON.stringify(users)},`,
    `"files":${JSON.stringify(snap.files)},`,
    `"siteImages":${JSON.stringify(site)},`,
    '"tables":{',
    Object.entries(out).map(([t, x]) => `${JSON.stringify(t)}:${JSON.stringify(x)}`).join(',\n'),
    '}}',
  ].join('\n');
  fs.writeFileSync(SNAPSHOT_FILE, `${body}\n`);
  return { tables: tables.length, rows: Object.values(out).reduce((a, x) => a + x.rows.length, 0), images: snap.files.length, missingImages: missing, users: users.length, file: path.relative(ROOT, SNAPSHOT_FILE) };
}

/** Replace the content & business data with the demo data. */
export async function importDemo({ password = null, allowProduction = false, user = null } = {}) {
  const snap = readSnapshot();
  if (!snap) throw new HttpError(404, 'There is no demo data yet. Save the current data as demo data first (Development).');
  await refuseRealData(allowProduction, 'The demo import');
  const pw = password || demoPassword();
  if (password) {
    const errs = await passwordService.validate(password, {});
    if (errs.length) throw new HttpError(422, `Demo password: ${errs.join(' ')}`);
  }
  const warnings = [];
  const schemaChanges = await addMissingFields(snap, warnings);
  const live = new Set(await liveTables());
  const replace = [...new Set([...Object.keys(snap.tables), ...(await dataTables()), ...[...TRANSIENT]])].filter((t) => live.has(t) && !SYSTEM.has(t));
  const backupDir = await backup(replace, 'import');

  // Staff & agent logins of the demo data: matched by email (kept), else created; all get the demo password.
  const hash = await passwordService.hash(pw);
  const roleIds = new Map((await Role.findAll()).map((r) => [r.code, r.id]));
  const userMap = new Map();
  for (const u of snap.users || []) {
    const roleId = roleIds.get(u.role);
    if (!roleId) { warnings.push(`Role "${u.role}" does not exist — ${u.email} was not created.`); continue; }
    let row = await User.findOne({ where: { email: u.email } });
    const fields = { firstname: u.firstname, lastname: u.lastname, roleId, isActive: u.isActive !== false, passwordHash: hash, passwordChangedAt: new Date(), failedLoginAttempts: 0, lockedUntil: null };
    if (row) { row.set(fields); row.tokenVersion = (row.tokenVersion || 0) + 1; await row.save({ hooks: false }); }
    else {
      const free = !(await User.findByPk(u.id));
      row = await User.create({ ...(free ? { id: u.id } : {}), email: u.email, username: (await User.findOne({ where: { username: u.username } })) ? null : u.username, ...fields }, { hooks: false });
    }
    userMap.set(Number(u.id), row.id);
  }
  const fallbackUser = user?.id || (await User.findOne({ include: [{ model: Role, as: 'role', where: { code: 'super-admin' } }] }).catch(() => null))?.id || null;
  const knownUsers = new Set((await User.findAll({ attributes: ['id'] })).map((u) => u.id));
  const mapUser = (v) => { if (v === null || v === undefined || v === '') return v; const n = Number(v); if (userMap.has(n)) return userMap.get(n); return knownUsers.has(n) ? n : fallbackUser; };

  const counts = {};
  await withChecksOff(async (transaction) => {
    for (const t of replace) await sequelize.query(`DELETE FROM ${quote(physicalTable(t))}`, { transaction });
    for (const [t, x] of Object.entries(snap.tables)) {
      if (!live.has(t) || SYSTEM.has(t)) { if (x.rows.length) warnings.push(`Table ${t} does not exist here — ${x.rows.length} row(s) skipped.`); continue; }
      const desc = await qi().describeTable(physicalTable(t));
      const cols = x.columns.filter((c) => desc[c]);
      const dropped = x.columns.filter((c) => !desc[c]);
      if (dropped.length && x.rows.length) warnings.push(`${t}: column(s) ${dropped.join(', ')} not in this database — skipped.`);
      const dec = decoder(desc);
      const idx = cols.map((c) => x.columns.indexOf(c));
      const rows = x.rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, USER_COL.test(c) && !/customer/.test(c) && t !== 'customer_accounts' ? mapUser(dec(c, r[idx[i]])) : dec(c, r[idx[i]])])));
      for (let i = 0; i < rows.length; i += 200) await qi().bulkInsert(physicalTable(t), rows.slice(i, i + 200), { transaction });
      counts[t] = rows.length;
    }
    // Demo customers sign in with the same demo password.
    if (live.has('customer_accounts')) await sequelize.query(`UPDATE ${quote(physicalTable('customer_accounts'))} SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL`, { replacements: [hash], transaction });
  });
  await resetSequences(Object.keys(counts));
  await packageCategoryService.repair().catch((err) => warnings.push(`Category / location levels: ${err.message}`));

  // Images
  let copied = 0;
  for (const rel of snap.files || []) {
    const from = snap.siteImages?.[rel] ? path.join(SITE_IMAGES, snap.siteImages[rel]) : path.join(SNAPSHOT_UPLOADS, rel);
    const to = path.join(config.uploads.dir, rel);
    if (!fs.existsSync(from)) { warnings.push(`Image ${rel} is missing from the demo data.`); continue; }
    if (!fs.existsSync(to)) { copyFile(from, to); copied += 1; }
  }
  for (const k of OLD_KEYS) await settingsService.set(k, null).catch(() => {});
  await settingsService.set('demo.importedAt', new Date().toISOString());
  await rememberPhones(phonesOf(snap.tables));
  await hooks.run('demo.imported', { user }).catch((err) => warnings.push(`After import: ${err.message}`));
  await hooks.run('audit.event', { action: 'demo.import', category: 'system', status: 'success', user, entityType: 'system', entityLabel: 'Demo data', meta: { rows: Object.values(counts).reduce((a, n) => a + n, 0), backup: path.relative(ROOT, backupDir) } }).catch(() => {});
  const accounts = live.has('customer_accounts') ? (snap.tables.customer_accounts?.rows || []).map((r) => r[snap.tables.customer_accounts.columns.indexOf('phone')]).filter(Boolean) : [];
  return {
    rows: Object.values(counts).reduce((a, n) => a + n, 0), tables: Object.keys(counts).length, images: copied, schemaChanges, password: pw,
    staff: (snap.users || []).filter((u) => u.role !== 'agent').map((u) => u.email), agents: (snap.users || []).filter((u) => u.role === 'agent').map((u) => u.email), customers: accounts,
    backup: path.relative(ROOT, backupDir), warnings,
  };
}

/** Remove all content & business data (staff, settings and the structure stay). */
export async function clearData({ allowProduction = false, user = null } = {}) {
  await refuseRealData(allowProduction, 'Clearing the data');
  const live = new Set(await liveTables());
  const tables = [...new Set([...(await dataTables()), ...[...TRANSIENT]])].filter((t) => live.has(t));
  const backupDir = await backup(tables, 'clear');
  const media = live.has('media') ? await rowsOf('media') : [];
  let rows = 0;
  for (const t of tables) rows += await countOf(t);
  await withChecksOff(async (transaction) => {
    for (const t of tables) await sequelize.query(`DELETE FROM ${quote(physicalTable(t))}`, { transaction });
  });
  // Images of the removed media library go to the backup (not deleted).
  let moved = 0;
  for (const rel of mediaFiles(media)) {
    const from = path.join(config.uploads.dir, rel);
    if (!fs.existsSync(from)) continue;
    copyFile(from, path.join(backupDir, 'uploads', rel));
    fs.rmSync(from, { force: true });
    moved += 1;
  }
  for (const k of OLD_KEYS) await settingsService.set(k, null).catch(() => {});
  await settingsService.set('demo.importedAt', null).catch(() => {});
  await rememberPhones([]).catch(() => {});
  await hooks.run('demo.imported', { user, cleared: true }).catch(() => {});
  await hooks.run('audit.event', { action: 'demo.clear', category: 'system', status: 'success', user, entityType: 'system', entityLabel: 'All content & business data', meta: { rows, backup: path.relative(ROOT, backupDir) } }).catch(() => {});
  return { rows, tables: tables.length, images: moved, backup: path.relative(ROOT, backupDir) };
}

// ── CLI ───────────────────────────────────────────────────────────────────────
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const cmd = ['import', 'clear', 'save'].find((c) => args.includes(c)) || 'status';
  const flag = (n) => args.includes(`--${n}`);
  const value = (n) => args.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') || null;
  const { boot } = await import('../../services/kernel.js');
  const { runSeed } = await import('../index.js');
  try {
    const { plugins } = await boot({ quiet: true });
    await runSeed(); // roles, Super Admin, built-in types
    await hooks.run('system.ready', { plugins }); // plugins add their own types (Hotel, Homestays & Villas, …)
    const st = await demoStatus();
    const table = (g) => g.map(([l, n]) => `   ${String(n).padStart(6)}  ${l}`).join('\n');
    console.log(`[demo] Environment: ${config.appEnv} · database: ${config.db.name || config.db.storage}`);
    if (st.real.length) console.log(`[demo] Real data in this Production database: ${st.real.map((x) => `${x.count} ${x.label}`).join(', ')} — import and clear are refused.`);
    if (cmd === 'status' || !flag('yes')) {
      console.log(st.snapshot ? `[demo] Demo data saved ${st.snapshot.createdAt} (${st.snapshot.tables} tables, ${st.snapshot.total} rows, ${st.snapshot.images} images):\n${table(st.snapshot.groups)}` : '[demo] No demo data saved yet — run "npm run demo:save -- --yes".');
      console.log(`\n[demo] This database now (${st.database.total} rows):\n${table(st.database.groups)}`);
      if (cmd !== 'status') console.log(`\n[demo] Nothing changed. Add --yes to ${cmd === 'save' ? 'save the current data as demo data' : cmd === 'clear' ? 'remove all content & business data' : 'replace the data with the demo data'}.`);
    } else if (cmd === 'save') {
      if (!config.isDev) throw new Error('The demo data is saved on Development only.');
      const r = await saveSnapshot();
      console.log(`[demo] Saved ${r.rows} rows from ${r.tables} tables, ${r.images} images and ${r.users} demo logins to ${r.file}.${r.missingImages.length ? `\n[demo] ${r.missingImages.length} image file(s) were missing on disk and are not included.` : ''}`);
    } else if (cmd === 'clear') {
      const r = await clearData({ allowProduction: flag('allow-production') });
      console.log(`[demo] Removed ${r.rows} rows from ${r.tables} tables (${r.images} images). Copy: ${r.backup}`);
    } else {
      const r = await importDemo({ password: value('password'), allowProduction: flag('allow-production') });
      console.log(`[demo] Imported ${r.rows} rows into ${r.tables} tables, ${r.images} images copied. Copy of the old data: ${r.backup}`);
      console.log(`\n[demo] Password for every demo login: ${r.password}\n       staff:     ${r.staff.join(', ') || '—'}\n       agents:    ${r.agents.join(', ') || '—'}\n       customers: ${r.customers.join(', ') || '—'} (phone + password)`);
      if (r.warnings.length) console.log(`\n[demo] ${r.warnings.length} warning(s):\n - ${r.warnings.join('\n - ')}`);
    }
    await sequelize.close();
    process.exit(0);
  } catch (err) {
    console.error(`[demo] ${err.message}`);
    await sequelize.close().catch(() => {});
    process.exit(1);
  }
}
