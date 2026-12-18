/**
 * Export / Import for every section of the admin.
 *
 * A "dataset" describes one section (a content type, Users, Media, Orders…):
 *   {
 *     key, label, group, url, description,
 *     canExport(user), canImport(user)          → booleans
 *     columns({ user, query })                  → [{ key, label }]   (export + import headers)
 *     pdfColumns?({ user, query })              → narrower set for PDF (max 12 fit)
 *     hidden?: true                             → not listed on the Import / Export page (needs a query, e.g. ?customer=)
 *     rows({ user, query, limit })              → [{ [column key]: value }]
 *     import?: {
 *       modes: ['create', 'update', 'upsert'],  matchFields: [{ key, label }], defaultMatch,
 *       notes?: [string]                        → shown in the import dialog
 *       plan(record, ctx)  → { action: 'create'|'update'|'skip', label, matchValue?, ... }  (throws on invalid rows)
 *       save(plan, ctx)    → { id, label }
 *     }
 *   }
 * Core sections are registered here; plugins call dataTransferService.register(def).
 * Every import is validated first (preview, nothing saved) and then confirmed.
 */
import { Op } from 'sequelize';
import registry from '../models/registry.js';
import { User, Role, Media, MediaFolder } from '../models/index.js';
import dataFormats, { EXPORT_FORMATS, IMPORT_FORMATS, IMPORT_ACCEPT, parseCellValue } from './dataFormats.js';
import entryService, { displayField } from './entryService.js';
import permissionService from './permissionService.js';
import listFilterService from './listFilterService.js';
import settingsService from './settingsService.js';
import passwordService from './passwordService.js';
import hooks from './hooks.js';
import { FK_RELATIONS, USER_TARGET } from './fieldTypes.js';
import { HttpError, ValidationError, badRequest, forbidden, notFound } from './errors.js';
import { randomToken } from './crypto.js';

export const LIMITS = { exportRows: 20_000, importRows: 5_000, importBytes: 10 * 1024 * 1024, previewRows: 500 };
export const MODE_LABELS = {
  create: 'Add new rows',
  update: 'Update existing rows',
  upsert: 'Update existing, add new',
};

const datasets = new Map();
const KEY_RE = /^[a-z0-9][a-z0-9._:-]{0,120}$/i;
const today = () => new Date().toISOString().slice(0, 10);
const slug = (s) => String(s || 'export').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export';
const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const str = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Flatten a ValidationError (or any error) into "field: message" lines. */
export function errorLines(err) {
  const e = err?.details?.errors;
  if (e && typeof e === 'object' && !Array.isArray(e)) return Object.entries(e).map(([k, v]) => `${k}: ${v}`);
  if (Array.isArray(e)) return e.map(String);
  return [err?.message || String(err)];
}

// ── Content types (collection + single) ────────────────────────────────────────
const SKIP_TYPES = new Set(['password']);
const JSONISH = new Set(['json', 'component', 'dynamiczone', 'daterange']);

function contentColumns(schema) {
  const cols = [{ key: 'id', label: 'id' }];
  for (const [name, attr] of Object.entries(schema.attributes)) {
    if (SKIP_TYPES.has(attr.type)) continue;
    cols.push({ key: name, label: name, type: attr.type });
    if (attr.type === 'relation') cols.push({ key: `${name}__labels`, label: `${name}__labels`, helper: true });
    if (attr.type === 'media') cols.push({ key: `${name}__urls`, label: `${name}__urls`, helper: true });
  }
  if (schema.draftAndPublish) cols.push({ key: 'status', label: 'status' }, { key: 'published_at', label: 'published_at' });
  if (schema.kind !== 'singleType') cols.push({ key: 'is_featured', label: 'is_featured' });
  cols.push({ key: 'created_at', label: 'created_at' }, { key: 'updated_at', label: 'updated_at' });
  return cols;
}

/** Readable labels for relation ids and URLs for media ids (helper columns). */
async function helperMaps(schema, raws) {
  const relIds = new Map(); // target → Set(ids)
  const mediaIds = new Set();
  for (const r of raws) {
    for (const [name, attr] of Object.entries(schema.attributes)) {
      const v = r.data[name];
      if (attr.type === 'relation') {
        const ids = Array.isArray(v) ? v : v ? [v] : [];
        if (!relIds.has(attr.target)) relIds.set(attr.target, new Set());
        ids.forEach((id) => relIds.get(attr.target).add(Number(id)));
      } else if (attr.type === 'media') {
        (Array.isArray(v) ? v : v ? [v] : []).forEach((id) => mediaIds.add(Number(id)));
      }
    }
  }
  const labels = new Map(); // `${target}:${id}` → label
  for (const [target, set] of relIds) {
    if (!set.size) continue;
    const ids = [...set];
    if (target === USER_TARGET) {
      (await User.findAll({ where: { id: ids } })).forEach((u) => labels.set(`${target}:${u.id}`, u.fullName || u.email));
      continue;
    }
    const t = registry.get(target);
    if (!t) continue;
    const f = displayField(t.schema);
    (await t.model.findAll({ where: { id: ids }, paranoid: false })).forEach((row) => labels.set(`${target}:${row.id}`, (f && row.get(f)) || `#${row.id}`));
  }
  const urls = new Map();
  if (mediaIds.size) (await Media.findAll({ where: { id: [...mediaIds] }, paranoid: false })).forEach((m) => urls.set(m.id, m.url));
  return { labels, urls };
}

function contentRecord(schema, raw, maps) {
  const out = { id: raw.id };
  for (const [name, attr] of Object.entries(schema.attributes)) {
    if (SKIP_TYPES.has(attr.type)) continue;
    const v = raw.data[name];
    out[name] = v;
    if (attr.type === 'relation') {
      const ids = Array.isArray(v) ? v : v ? [v] : [];
      out[`${name}__labels`] = ids.map((id) => maps.labels.get(`${attr.target}:${id}`) || `#${id}`).join(', ');
      if (Array.isArray(v)) out[name] = v.join(',');
    }
    if (attr.type === 'media') {
      const ids = Array.isArray(v) ? v : v ? [v] : [];
      out[`${name}__urls`] = ids.map((id) => maps.urls.get(Number(id)) || '').filter(Boolean).join(' ');
      if (Array.isArray(v)) out[name] = v.join(',');
    }
    if (attr.type === 'enumeration' && attr.multiple && Array.isArray(v)) out[name] = v.join(',');
  }
  if (schema.draftAndPublish) { out.status = raw.status; out.published_at = raw.publishedAt; }
  if (schema.kind !== 'singleType') out.is_featured = Boolean(raw.isFeatured);
  out.created_at = raw.createdAt;
  out.updated_at = raw.updatedAt;
  return out;
}

/** Spreadsheet text → what entryService accepts for the attribute. */
function contentValue(attr, v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (['string', 'text', 'email', 'uid', 'richtext', 'enumeration'].includes(attr.type) && !(attr.type === 'enumeration' && attr.multiple)) {
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  if (JSONISH.has(attr.type) && typeof v === 'string') {
    try { return JSON.parse(v); } catch { return attr.type === 'daterange' ? v : v; }
  }
  return v;
}

function uniqueFields(schema) {
  const out = [{ key: 'id', label: 'ID' }];
  for (const [name, attr] of Object.entries(schema.attributes)) {
    if (attr.type === 'uid' || (attr.unique && ['string', 'email', 'integer', 'biginteger'].includes(attr.type))) out.push({ key: name, label: name });
  }
  return out;
}

async function findContentRow(schema, model, field, value, user) {
  if (blank(value)) return null;
  const where = field === 'id' ? { id: Number(value) } : { [field]: String(value) };
  if (field === 'id' && !Number.isInteger(where.id)) throw new ValidationError({ id: 'Must be a whole number.' });
  return model.findOne({ where });
}

function contentDataset(schema) {
  const uid = schema.uid;
  const single = schema.kind === 'singleType';
  return {
    key: `content.${uid}`,
    label: schema.displayName,
    group: single ? 'Single types' : 'Collection types',
    url: `/admin/content/${uid}`,
    description: single ? 'The single entry of this type.' : 'All entries (the list’s search and filters are kept).',
    canExport: (user) => permissionService.can(user, 'read', uid),
    canImport: async (user) => (await permissionService.can(user, 'create', uid)) || (await permissionService.can(user, 'update', uid)),
    columns: () => contentColumns(schema),
    pdfColumns: () => {
      const cols = [{ key: 'id', label: 'ID' }];
      const main = displayField(schema);
      if (main) cols.push({ key: main, label: main });
      for (const [name, attr] of Object.entries(schema.attributes)) {
        if (cols.length >= 9) break;
        if (name === main || SKIP_TYPES.has(attr.type) || JSONISH.has(attr.type) || attr.type === 'richtext' || attr.type === 'text') continue;
        if (attr.type === 'media') continue;
        cols.push(attr.type === 'relation' ? { key: `${name}__labels`, label: name } : { key: name, label: name });
      }
      if (schema.draftAndPublish) cols.push({ key: 'status', label: 'status' });
      cols.push({ key: 'updated_at', label: 'updated' });
      return cols;
    },
    async rows({ user, query = {}, limit = LIMITS.exportRows }) {
      const { model, links } = registry.get(uid);
      let ids = [];
      if (single) {
        const row = await entryService.singleRow(uid);
        ids = row ? [row.id] : [];
      } else {
        const conditions = await permissionService.conditions(user, 'read', uid);
        const filterFields = await listFilterService.fieldsFor(schema);
        const { filters } = listFilterService.build(filterFields, query.f, query.logic === 'or' ? 'or' : 'and');
        const maxPage = Number(await settingsService.get('api.maxPageSize')) || 100;
        const base = { q: query.q, status: query.status, sort: query.sort || 'updatedAt:desc', filters, pageSize: maxPage };
        const opts = { includePrivate: true, creatorId: conditions?.includes('isCreator') ? user.id : null };
        for (let page = 1; ids.length < limit; page += 1) {
          const res = await entryService.findMany(uid, { ...base, page }, opts);
          ids.push(...res.data.map((e) => e.id));
          if (page >= res.meta.pagination.pageCount) break;
        }
        ids = ids.slice(0, limit);
      }
      if (!ids.length) return [];
      const rows = await model.findAll({ where: { id: ids } });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const raws = [];
      for (const id of ids) {
        const row = byId.get(id);
        if (!row) continue;
        const raw = await entryService.rawFromRow(schema, row, links);
        raw.isFeatured = row.get('isFeatured');
        raws.push(raw);
      }
      const maps = await helperMaps(schema, raws);
      return raws.map((r) => contentRecord(schema, r, maps));
    },
    import: {
      modes: single ? ['update'] : ['create', 'update', 'upsert'],
      matchFields: single ? [] : uniqueFields(schema),
      defaultMatch: single ? null : 'id',
      notes: [
        'Only the columns in your file are changed — leave a column out to keep its current value.',
        'Columns ending in __labels or __urls are for reading only and are ignored.',
        'Relations and multiple media: IDs separated by commas (1,2,3). Components and dynamic zones: JSON, as exported.',
        schema.draftAndPublish ? 'status = published publishes the entry (needs Publish permission); anything else saves a draft.' : null,
        single ? 'Single type: the first row of the file is saved.' : null,
      ].filter(Boolean),
      async plan(record, ctx) {
        const { model } = registry.get(uid);
        const { user, mode, match, emptyCells } = ctx;
        const input = {};
        for (const [name, attr] of Object.entries(schema.attributes)) {
          if (SKIP_TYPES.has(attr.type) || attr.readOnly || !(name in record)) continue;
          const v = record[name];
          if (v === null && emptyCells !== 'clear' && mode !== 'create') continue; // empty cell = keep
          input[name] = contentValue(attr, v);
        }
        if ('is_featured' in record && !single && !blank(record.is_featured)) input.isFeatured = ['true', '1', 'yes', 'on', true, 1].includes(typeof record.is_featured === 'string' ? record.is_featured.toLowerCase() : record.is_featured);
        const wantPublish = schema.draftAndPublish && 'status' in record && !blank(record.status) ? String(record.status).toLowerCase().trim() : null;

        let row = null;
        if (single) row = await entryService.singleRow(uid);
        else if (mode !== 'create') {
          const value = record[match];
          if (blank(value)) {
            if (mode === 'update') throw new ValidationError({ [match]: 'Needed to find the entry to update.' });
          } else {
            row = await findContentRow(schema, model, match, value, user);
            if (!row && mode === 'update') throw new ValidationError({ [match]: `No ${schema.displayName} with ${match} “${str(value)}”.` });
          }
        }
        const action = row ? 'update' : 'create';
        if (!(await permissionService.can(user, action, uid, row))) throw forbidden(`You cannot ${action} this entry.`);
        if (wantPublish === 'published' && !(await permissionService.can(user, 'publish', uid, row))) throw forbidden('You cannot publish entries of this type.');
        if (action === 'create' && 'id' in input) delete input.id;
        if (action === 'update' && !Object.keys(input).length && !wantPublish) return { action: 'skip', label: entryLabel(schema, row), reason: 'Nothing to change.' };
        // Validate without saving.
        const coerced = await entryService.coerceInput(schema, model, input, action === 'update'
          ? { partial: true, existingId: row.id, existingRow: row.get({ plain: true }) }
          : { partial: false });
        if (action === 'update' && !(await contentChanged(schema, row, coerced, input, wantPublish))) return { action: 'skip', label: entryLabel(schema, row.get({ plain: true })), reason: 'Nothing to change.', matchValue: record[match] };
        const label = entryLabel(schema, row ? { ...row.get({ plain: true }), ...input } : input) || (row ? `#${row.id}` : 'New entry');
        return { action, id: row?.id ?? null, label, input, wantPublish, matchValue: single ? 'single' : (mode === 'create' ? null : record[match]) };
      },
      async save(p, ctx) {
        const opts = { user: ctx.user, meta: { source: 'import' } };
        let entry = single
          ? await entryService.upsertSingle(uid, p.input, opts)
          : p.action === 'update'
            ? await entryService.update(uid, p.id, p.input, opts)
            : await entryService.create(uid, p.input, opts);
        if (schema.draftAndPublish && p.wantPublish) {
          if (p.wantPublish === 'published' && entry.status !== 'published') entry = await entryService.publish(uid, entry.id, opts);
          else if (p.wantPublish === 'draft' && entry.status === 'published' && (await permissionService.can(ctx.user, 'publish', uid))) entry = await entryService.unpublish(uid, entry.id, opts);
        }
        return { id: entry.id, label: p.label };
      },
    },
  };
}

/** Loose equality for stored vs imported values (numbers as text, dates, JSON). */
function same(a, b) {
  const n = (v) => (v === undefined || v === '' ? null : v);
  a = n(a); b = n(b);
  if (a === null || b === null) return a === b;
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  if (typeof a === 'object' || typeof b === 'object') {
    const j = (v) => (typeof v === 'string' ? (() => { try { return JSON.stringify(JSON.parse(v)); } catch { return v; } })() : JSON.stringify(v));
    return j(a) === j(b);
  }
  if (typeof a === 'boolean' || typeof b === 'boolean') return Boolean(a === true || a === 1 || a === '1' || a === 'true') === Boolean(b === true || b === 1 || b === '1' || b === 'true');
  if (!Number.isNaN(Number(a)) && !Number.isNaN(Number(b)) && String(a).trim() !== '' && String(b).trim() !== '') return Number(a) === Number(b);
  return String(a) === String(b);
}

async function contentChanged(schema, row, { columns, links }, input, wantPublish) {
  const plain = row.get({ plain: true });
  if (Object.entries(columns).some(([k, v]) => !same(v, plain[k]))) return true;
  if (Object.keys(links || {}).length) {
    const raw = await entryService.rawFromRow(schema, row, registry.get(schema.uid).links);
    if (Object.entries(links).some(([k, ids]) => (raw.data[k] || []).join(',') !== ids.join(','))) return true;
  }
  if (input.isFeatured !== undefined && Boolean(plain.isFeatured) !== input.isFeatured) return true;
  if (schema.draftAndPublish && wantPublish === 'published' && plain.status !== 'published') return true;
  if (schema.draftAndPublish && wantPublish === 'draft' && plain.status === 'published') return true;
  return false;
}

function entryLabel(schema, values) {
  if (!values) return '';
  const f = displayField(schema);
  const v = f && values[f];
  return v ? String(v).slice(0, 80) : values.id ? `#${values.id}` : '';
}

// ── Users ──────────────────────────────────────────────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const bool = (v, fallback) => (blank(v) ? fallback : ['true', '1', 'yes', 'on', 'active'].includes(String(v).toLowerCase().trim()));

const usersDataset = {
  key: 'users',
  label: 'Users',
  group: 'Administration',
  url: '/admin/users',
  description: 'Admin users and their roles. Passwords are never exported or imported.',
  canExport: (user) => permissionService.can(user, 'read', 'users'),
  canImport: async (user) => (await permissionService.can(user, 'create', 'users')) || (await permissionService.can(user, 'update', 'users')),
  columns: () => [
    { key: 'id', label: 'id' }, { key: 'email', label: 'email' }, { key: 'firstname', label: 'firstname' }, { key: 'lastname', label: 'lastname' },
    { key: 'username', label: 'username' }, { key: 'role', label: 'role' }, { key: 'is_active', label: 'is_active' },
    { key: 'last_login_at', label: 'last_login_at' }, { key: 'created_at', label: 'created_at' },
  ],
  pdfColumns: () => [{ key: 'email', label: 'Email' }, { key: 'firstname', label: 'First name' }, { key: 'lastname', label: 'Last name' }, { key: 'role', label: 'Role' }, { key: 'is_active', label: 'Active' }, { key: 'last_login_at', label: 'Last login' }, { key: 'created_at', label: 'Created' }],
  async rows({ user, query = {}, limit }) {
    const where = { ...(await permissionService.visibleUsersWhere(user)) }; // only users below the exporter's level
    const q = String(query.q || '').trim().slice(0, 100);
    if (q) where[Op.or] = [{ email: { [Op.like]: `%${q}%` } }, { firstname: { [Op.like]: `%${q}%` } }, { lastname: { [Op.like]: `%${q}%` } }];
    if (query.role) where.roleId = where.roleId && !where.roleId.includes(Number(query.role)) ? -1 : Number(query.role);
    const [users, roles] = await Promise.all([User.findAll({ where, order: [['createdAt', 'DESC']], limit }), Role.findAll()]);
    const codes = new Map(roles.map((r) => [r.id, r.code]));
    return users.map((u) => ({
      id: u.id, email: u.email, firstname: u.firstname, lastname: u.lastname, username: u.username, role: codes.get(u.roleId) || '',
      is_active: Boolean(u.isActive), last_login_at: u.lastLoginAt || null, created_at: u.createdAt,
    }));
  },
  import: {
    modes: ['create', 'update', 'upsert'],
    matchFields: [{ key: 'email', label: 'Email' }, { key: 'id', label: 'ID' }],
    defaultMatch: 'email',
    notes: [
      'role = the role code (e.g. editor) or name. Only a Super Admin can give the Super Admin role.',
      'New users get a random password and must use “Forgot password” to sign in. Passwords are never imported.',
      'You cannot deactivate yourself or the last active Super Admin.',
    ],
    async prepare(ctx) {
      const roles = await Role.findAll();
      ctx.roles = roles;
      ctx.isSuper = ctx.user.role?.code === 'super-admin';
      const superRole = roles.find((r) => r.code === 'super-admin');
      ctx.superCount = superRole ? await User.count({ where: { roleId: superRole.id, isActive: true } }) : 0;
    },
    async plan(record, ctx) {
      const { mode, match, user } = ctx;
      const errors = {};
      const email = blank(record.email) ? null : String(record.email).trim().toLowerCase();
      let row = null;
      if (mode !== 'create') {
        const value = match === 'id' ? record.id : email;
        if (!blank(value)) row = await User.findOne({ where: match === 'id' ? { id: Number(value) } : { email: value }, include: [{ model: Role, as: 'role' }] });
        if (!row && mode === 'update') throw new ValidationError({ [match]: blank(value) ? 'Needed to find the user to update.' : `No user with ${match} “${str(value)}”.` });
      }
      const action = row ? 'update' : 'create';
      if (!(await permissionService.can(user, action, 'users'))) throw forbidden(`You cannot ${action} users.`);
      if (row && row.role?.code === 'super-admin' && !ctx.isSuper) throw forbidden('Only a Super Admin can edit a Super Admin.');
      if (row && row.id !== user.id && !permissionService.outranks(user, row.role)) throw forbidden(`Only a user above ${row.role?.name} can change ${row.email}.`);
      const values = {};
      if (email !== null || action === 'create') {
        if (!email || !EMAIL_RE.test(email)) errors.email = 'A valid email is required.';
        else if (await User.count({ where: { email, ...(row ? { id: { [Op.ne]: row.id } } : {}) } })) errors.email = 'Email is already in use.';
        else values.email = email;
      }
      for (const k of ['firstname', 'lastname', 'username']) if (k in record && !blank(record[k])) values[k] = String(record[k]).trim().slice(0, 120);
      if (values.username && (await User.count({ where: { username: values.username, ...(row ? { id: { [Op.ne]: row.id } } : {}) } }))) errors.username = 'Username is already in use.';
      if ('role' in record && !blank(record.role)) {
        const r = String(record.role).trim().toLowerCase();
        const role = ctx.roles.find((x) => x.code.toLowerCase() === r || x.name.toLowerCase() === r || String(x.id) === r);
        if (!role) errors.role = `Unknown role “${record.role}”. Use: ${ctx.roles.filter((x) => permissionService.outranks(user, x)).map((x) => x.code).join(', ')}.`;
        else if (role.code === 'super-admin' && !ctx.isSuper) errors.role = 'Only a Super Admin can give the Super Admin role.';
        else if (!permissionService.outranks(user, role) && !(row && row.id === user.id && role.id === row.roleId)) errors.role = `You can only give roles below your own level.`;
        else values.roleId = role.id;
      } else if (action === 'create') {
        const below = ctx.roles.filter((x) => permissionService.outranks(user, x));
        const fallback = below.find((x) => x.code === 'editor') || below.sort((a, b) => b.rank - a.rank)[0];
        if (!fallback) errors.role = 'A role is required.'; else values.roleId = fallback.id;
      }
      if ('is_active' in record && !blank(record.is_active)) values.isActive = bool(record.is_active, true);
      else if (action === 'create') values.isActive = true;
      if (row) {
        if (row.id === user.id && values.isActive === false) errors.is_active = 'You cannot deactivate your own account.';
        const losingSuper = row.role?.code === 'super-admin' && ((values.roleId && values.roleId !== row.roleId) || values.isActive === false);
        if (losingSuper && ctx.superCount <= 1) errors.role = 'You cannot demote or deactivate the last active Super Admin.';
      }
      if (Object.keys(errors).length) throw new ValidationError(errors);
      if (row && !Object.keys(values).some((k) => values[k] !== row.get(k))) return { action: 'skip', label: row.email, reason: 'Nothing to change.' };
      return { action, id: row?.id ?? null, label: values.email || row?.email, values, matchValue: match === 'id' ? record.id : email };
    },
    async save(p, ctx) {
      if (p.action === 'create') {
        const created = await User.create({ ...p.values, createdById: ctx.user?.id || null, passwordHash: await passwordService.hash(`${randomToken(24)}Aa1!`), passwordChangedAt: new Date() });
        await hooks.run('user.created', { user: created, actor: ctx.user });
        return { id: created.id, label: created.email };
      }
      const u = await User.findByPk(p.id);
      const previousRoleId = u.roleId;
      u.set(p.values);
      if (p.values.isActive === false) u.tokenVersion = (u.tokenVersion || 0) + 1;
      await u.save();
      if (p.values.roleId && previousRoleId !== p.values.roleId) await hooks.run('user.roleChanged', { user: u, from: previousRoleId, to: p.values.roleId, actor: ctx.user });
      return { id: u.id, label: u.email };
    },
  },
};

// ── Media Library ──────────────────────────────────────────────────────────────
const mediaDataset = {
  key: 'media',
  label: 'Media Library',
  group: 'Build',
  url: '/admin/media',
  description: 'File details (not the files themselves). Import updates names, alt text, captions and folders.',
  canExport: (user) => permissionService.can(user, 'read', 'media'),
  canImport: (user) => permissionService.can(user, 'update', 'media'),
  columns: () => [
    { key: 'id', label: 'id' }, { key: 'name', label: 'name' }, { key: 'alternative_text', label: 'alternative_text' }, { key: 'caption', label: 'caption' },
    { key: 'folder', label: 'folder' }, { key: 'mime', label: 'mime' }, { key: 'ext', label: 'ext' }, { key: 'size_kb', label: 'size_kb' },
    { key: 'width', label: 'width' }, { key: 'height', label: 'height' }, { key: 'url', label: 'url' }, { key: 'created_at', label: 'created_at' },
  ],
  pdfColumns: () => [{ key: 'id', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'folder', label: 'Folder' }, { key: 'mime', label: 'Type' }, { key: 'size_kb', label: 'KB' }, { key: 'alternative_text', label: 'Alt text' }, { key: 'url', label: 'URL' }, { key: 'created_at', label: 'Uploaded' }],
  async rows({ query = {}, limit }) {
    const where = {};
    if (query.q) where.name = { [Op.like]: `%${String(query.q).slice(0, 100)}%` };
    if (!query.q && query.folder && query.folder !== 'all' && query.folder !== 'trash') where.folderId = query.folder === 'root' ? null : Number(query.folder) || null;
    if (query.kind === 'image') where.mime = { [Op.like]: 'image/%' };
    if (query.kind === 'video') where.mime = { [Op.like]: 'video/%' };
    if (query.kind === 'pdf') where.mime = 'application/pdf';
    const [files, folders] = await Promise.all([Media.findAll({ where, order: [['createdAt', 'DESC']], limit }), MediaFolder.findAll()]);
    const names = new Map(folders.map((f) => [f.id, f.name]));
    return files.map((m) => ({
      id: m.id, name: m.name, alternative_text: m.alternativeText, caption: m.caption, folder: m.folderId ? names.get(m.folderId) || `#${m.folderId}` : '',
      mime: m.mime, ext: m.ext, size_kb: Math.round((m.size || 0) / 102.4) / 10, width: m.width, height: m.height, url: m.url, created_at: m.createdAt,
    }));
  },
  import: {
    modes: ['update'],
    matchFields: [{ key: 'id', label: 'ID' }],
    defaultMatch: 'id',
    notes: ['Files cannot be uploaded from a sheet — use Upload in the Media Library. This import changes file details only.', 'folder = folder name (empty = root). Unknown folders are created.'],
    async prepare(ctx) { ctx.folders = await MediaFolder.findAll(); },
    async plan(record, ctx) {
      if (blank(record.id)) throw new ValidationError({ id: 'Needed to find the file.' });
      const m = await Media.findByPk(Number(record.id));
      if (!m) throw new ValidationError({ id: `No file with id ${str(record.id)}.` });
      const values = {};
      const keep = ctx.emptyCells !== 'clear';
      if ('name' in record) { if (blank(record.name)) { if (!keep) throw new ValidationError({ name: 'Name cannot be empty.' }); } else values.name = String(record.name).trim().slice(0, 255); }
      if ('alternative_text' in record && !(keep && blank(record.alternative_text))) values.alternativeText = blank(record.alternative_text) ? null : str(record.alternative_text).slice(0, 500);
      if ('caption' in record && !(keep && blank(record.caption))) values.caption = blank(record.caption) ? null : str(record.caption).slice(0, 1000);
      if ('folder' in record && !(keep && blank(record.folder))) values.folderName = blank(record.folder) ? null : String(record.folder).trim().slice(0, 120);
      const current = ctx.folders.find((f) => f.id === m.folderId)?.name || null;
      const changed = Object.entries(values).some(([k, v]) => (k === 'folderName' ? v !== current : v !== m.get(k)));
      if (!changed) return { action: 'skip', label: m.name, reason: 'Nothing to change.' };
      return { action: 'update', id: m.id, label: values.name || m.name, values, matchValue: m.id };
    },
    async save(p) {
      const m = await Media.findByPk(p.id);
      const { folderName, ...rest } = p.values;
      if (folderName !== undefined) {
        if (folderName === null) rest.folderId = null;
        else {
          const folder = (await MediaFolder.findOne({ where: { name: folderName, parentId: null } })) || (await MediaFolder.create({ name: folderName, parentId: null }));
          rest.folderId = folder.id;
        }
      }
      await m.update(rest);
      return { id: m.id, label: m.name };
    },
  },
};

// ── Service ────────────────────────────────────────────────────────────────────
export const dataTransferService = {
  LIMITS,
  EXPORT_FORMATS,
  IMPORT_FORMATS,
  IMPORT_ACCEPT,

  /** Plugins: register a dataset (see the file header). */
  register(def) {
    if (!def?.key || !KEY_RE.test(def.key)) throw new Error(`Invalid dataset key "${def?.key}"`);
    datasets.set(def.key, def);
    return def;
  },
  unregister(key) { datasets.delete(key); },

  get(key) {
    if (String(key).startsWith('content.')) {
      const t = registry.get(String(key).slice(8));
      return t ? contentDataset(t.schema) : null;
    }
    if (key === 'users') return usersDataset;
    if (key === 'media') return mediaDataset;
    return datasets.get(key) || null;
  },

  all() {
    return [
      ...registry.all().map((schema) => contentDataset(schema)),
      mediaDataset, usersDataset,
      ...[...datasets.values()].filter((d) => d !== usersDataset && d !== mediaDataset && (!d.enabled || d.enabled())),
    ];
  },

  /** Datasets the user may export or import (for the hub page). */
  async available(user) {
    const out = [];
    for (const d of this.all()) {
      if (d.hidden) continue; // exported only from its own page (e.g. one customer's wallet statement)
      const canExport = await d.canExport(user);
      const canImport = Boolean(d.import) && (d.canImport ? await d.canImport(user) : false);
      if (canExport || canImport) out.push({ key: d.key, label: d.label, group: d.group || 'Other', url: d.url, description: d.description, canExport, canImport });
    }
    return out;
  },

  async permissions(user, key) {
    const d = this.get(key);
    if (!d || (d.enabled && !d.enabled())) return { canExport: false, canImport: false };
    return { canExport: await d.canExport(user), canImport: Boolean(d.import) && (d.canImport ? await d.canImport(user) : false) };
  },

  /** Dialog details for the import form. */
  async describe(user, key) {
    const d = this.need(key);
    const perms = await this.permissions(user, key);
    const cols = (await d.columns({ user, query: {} })).filter((c) => !c.helper);
    return {
      key: d.key, label: d.label, ...perms,
      exportFormats: Object.entries(EXPORT_FORMATS).map(([value, f]) => ({ value, label: f.label })),
      import: d.import && perms.canImport ? {
        modes: d.import.modes.map((m) => ({ value: m, label: MODE_LABELS[m] || m })),
        matchFields: d.import.matchFields || [],
        defaultMatch: d.import.defaultMatch || null,
        notes: d.import.notes || [],
        columns: cols.map((c) => c.key),
        accept: IMPORT_ACCEPT,
        maxRows: LIMITS.importRows,
        maxBytes: LIMITS.importBytes,
      } : null,
    };
  },

  need(key) {
    const d = this.get(key);
    if (!d || (d.enabled && !d.enabled())) throw notFound('Section');
    return d;
  },

  /** Build an export file. */
  async exportFile(key, { user, query = {}, format = 'csv' }) {
    const d = this.need(key);
    if (!(await d.canExport(user))) throw forbidden('You cannot export this section.');
    const fmt = EXPORT_FORMATS[format] ? format : 'csv';
    const ctx = { user, query, limit: LIMITS.exportRows, format: fmt };
    let columns = await d.columns(ctx);
    if (fmt === 'pdf' && d.pdfColumns) columns = await d.pdfColumns(ctx);
    const rows = await d.rows(ctx);
    const title = d.title ? await d.title(ctx) : d.label;
    const subtitle = d.subtitle ? await d.subtitle(ctx) : `${rows.length} row${rows.length === 1 ? '' : 's'}${rows.length >= LIMITS.exportRows ? ` (limit ${LIMITS.exportRows.toLocaleString('en')})` : ''} · exported ${new Date().toLocaleString('en-GB', { timeZone: 'UTC' })} UTC${user ? ` by ${user.email}` : ''}`;
    const file = dataFormats.write(fmt, { title, subtitle, columns: columns.map(({ key: k, label }) => ({ key: k, label })), rows });
    await audit(user, 'data.export', d, { format: fmt, rows: rows.length, filtered: Object.keys(query).filter((k) => !['format', '_'].includes(k)).length > 0 });
    return { ...file, rows: rows.length, filename: `${slug(d.filename || d.label)}-${today()}.${file.ext}` };
  },

  /** Empty file with the import headers (one example row of the current data when there is one). */
  async templateFile(key, { user, format = 'csv' }) {
    const d = this.need(key);
    if (!(await this.permissions(user, key)).canImport) throw forbidden('You cannot import into this section.');
    const fmt = ['csv', 'xlsx', 'json', 'xml'].includes(format) ? format : 'csv';
    const columns = (await d.columns({ user, query: {} })).filter((c) => !c.helper && !['created_at', 'updated_at', 'published_at', 'last_login_at'].includes(c.key));
    const sample = (await d.rows({ user, query: {}, limit: 1 }).catch(() => []))[0];
    const file = dataFormats.write(fmt, { title: `${d.label} import template`, columns: columns.map(({ key: k, label }) => ({ key: k, label })), rows: sample ? [sample] : [] });
    return { ...file, filename: `${slug(d.label)}-import-template.${file.ext}` };
  },

  /**
   * Import a file. dryRun = validate only (preview). Without dryRun, the file is
   * validated again and saved; invalid rows stop the import unless skipInvalid.
   */
  async importFile(key, { user, buffer, filename, options = {}, dryRun = true }) {
    const d = this.need(key);
    if (!d.import) throw badRequest('This section can only be exported.');
    if (!(await this.permissions(user, key)).canImport) throw forbidden('You cannot import into this section.');
    if (!buffer?.length) throw badRequest('Choose a file to import.');
    if (buffer.length > LIMITS.importBytes) throw new HttpError(413, `The file is too large (max ${LIMITS.importBytes / 1024 / 1024} MB).`);
    let parsed;
    try { parsed = dataFormats.read(buffer, filename); } catch (err) { throw badRequest(err.message); }
    const modes = d.import.modes;
    const mode = modes.includes(options.mode) ? options.mode : modes[0];
    const matchKeys = (d.import.matchFields || []).map((m) => m.key);
    const match = matchKeys.includes(options.match) ? options.match : d.import.defaultMatch || matchKeys[0] || null;
    const ctx = { user, mode, match, emptyCells: options.emptyCells === 'clear' ? 'clear' : 'keep', dryRun, meta: { source: 'import' } };

    // Headers → column keys (by key or label, any case; spaces/dashes = underscores).
    const columns = await d.columns({ user, query: {} });
    const norm = (s) => String(s).trim().toLowerCase().replace(/[\s-]+/g, '_');
    const lookup = new Map();
    columns.forEach((c) => { lookup.set(norm(c.key), c); lookup.set(norm(c.label), c); });
    const headers = [...new Set(parsed.rows.flatMap((r) => Object.keys(r)))];
    const mapped = {};
    const ignored = [];
    for (const h of headers) {
      const c = lookup.get(norm(h));
      if (c?.helper) continue; // readable extras of our own exports
      if (c) mapped[h] = c.key; else ignored.push(h);
    }
    if (!Object.keys(mapped).length) throw badRequest(`None of the columns in this file belong to ${d.label}. Expected columns like: ${columns.filter((c) => !c.helper).slice(0, 8).map((c) => c.key).join(', ')}.`);
    if (mode !== 'create' && match && !Object.values(mapped).includes(match) && !(d.import.modes.length === 1 && !matchKeys.length)) {
      throw badRequest(`To ${mode === 'update' ? 'update' : 'match'} rows the file needs a “${match}” column.`);
    }

    const records = parsed.rows
      .map((r, i) => ({ line: i + 2, record: Object.fromEntries(Object.entries(r).filter(([h]) => mapped[h]).map(([h, v]) => [mapped[h], typeof v === 'string' ? parseCellValue(v) : v])) }))
      .filter(({ record }) => Object.values(record).some((v) => !blank(v)));
    if (!records.length) throw badRequest('The file has no data rows.');
    if (records.length > LIMITS.importRows) throw badRequest(`The file has ${records.length} rows — import at most ${LIMITS.importRows.toLocaleString('en')} at a time.`);

    if (d.import.prepare) await d.import.prepare(ctx);
    const results = [];
    const seen = new Map();
    for (const { line, record } of records) {
      try {
        const plan = await d.import.plan(record, ctx);
        const k = plan.matchValue !== undefined && plan.matchValue !== null && plan.matchValue !== '' ? `${plan.matchValue}`.toLowerCase() : null;
        if (k && seen.has(k) && plan.action !== 'skip') throw badRequest(match ? `Same ${match} as row ${seen.get(k)} — each row must be different.` : `Only one row can be imported here — row ${seen.get(k)} is used.`);
        if (k) seen.set(k, line);
        results.push({ line, ...plan });
      } catch (err) {
        if (!(err instanceof HttpError)) console.error('[import]', d.key, err);
        results.push({ line, action: 'error', errors: err instanceof HttpError ? errorLines(err) : ['Unexpected error — see the server log.'] });
      }
    }
    const count = (a) => results.filter((r) => r.action === a).length;
    const summary = {
      key: d.key, label: d.label, format: parsed.format, mode, match, total: results.length,
      create: count('create'), update: count('update'), skip: count('skip'), invalid: count('error'),
      columns: Object.values(mapped), ignoredColumns: ignored,
    };
    const preview = (list) => list.slice(0, LIMITS.previewRows).map((r) => ({ line: r.line, action: r.action, label: r.label || '', id: r.id ?? null, errors: r.errors || [], reason: r.reason || '' }));

    if (dryRun) return { dryRun: true, ...summary, rows: preview(results) };
    if (summary.invalid && !options.skipInvalid) {
      throw new ValidationError(results.filter((r) => r.action === 'error').slice(0, 20).map((r) => `Row ${r.line}: ${r.errors.join('; ')}`), `${summary.invalid} row(s) have errors — nothing was imported. Fix them or choose “Skip rows with errors”.`);
    }
    const done = { created: 0, updated: 0, failed: 0 };
    const outcome = [];
    for (const r of results) {
      if (r.action !== 'create' && r.action !== 'update') { outcome.push(r); continue; }
      try {
        const saved = await d.import.save(r, ctx);
        done[r.action === 'create' ? 'created' : 'updated'] += 1;
        outcome.push({ ...r, id: saved?.id ?? r.id, label: saved?.label || r.label });
      } catch (err) {
        done.failed += 1;
        if (!(err instanceof HttpError)) console.error('[import]', d.key, err);
        outcome.push({ ...r, action: 'error', errors: err instanceof HttpError ? errorLines(err) : ['Could not be saved — see the server log.'] });
      }
    }
    await audit(user, 'data.import', d, { format: parsed.format, mode, match, file: String(filename || '').slice(0, 120), rows: results.length, ...done, skipped: summary.skip, invalid: summary.invalid }, done.failed ? 'failure' : 'success');
    return { dryRun: false, ...summary, ...done, rows: preview(outcome) };
  },
};

async function audit(user, action, d, meta, status = 'success') {
  try {
    await hooks.run('audit.event', { action, category: 'data', status, user, entityType: d.key.startsWith('content.') ? d.key.slice(8) : d.key, entityLabel: d.label, meta });
  } catch (err) {
    console.error('[data-transfer] audit failed:', err.message);
  }
}

export default dataTransferService;
