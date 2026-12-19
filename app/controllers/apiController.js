/**
 * Public / private versioned REST API: /api/:version/...
 * Response envelope follows the Strapi convention: { data, meta } / { data: null, error }.
 */
import registry from '../models/registry.js';
import { Role, User } from '../models/index.js';
import entryService from '../services/entryService.js';
import versionService from '../services/versionService.js';
import apiTokenService from '../services/apiTokenService.js';
import permissionService from '../services/permissionService.js';
import authService from '../services/authService.js';
import passwordService from '../services/passwordService.js';
import passwordResetService, { resetSettings, humanDuration } from '../services/passwordResetService.js';
import settingsService from '../services/settingsService.js';
import mediaService from '../services/mediaService.js';
import hooks from '../services/hooks.js';
import taxonomyTree from '../services/taxonomyTree.js';
import { isTreeType } from '../services/packageCategoryService.js';
import { DESTINATION_UID } from '../services/destinationService.js';
import { HttpError, notFound, forbidden, ValidationError, AuthError } from '../services/errors.js';
import { clientIp } from '../services/requestContext.js';
import { RICH_TEXT_FORMATS } from '../services/richTextService.js';

/** ?richText=html (default) | blocks | json | all */
function richTextFormat(req) {
  const f = String(req.query.richText || req.query.richtext || 'html').toLowerCase();
  if (!RICH_TEXT_FORMATS.includes(f)) throw new HttpError(400, `richText must be one of: ${RICH_TEXT_FORMATS.join(', ')}.`);
  return f;
}

/** Can the current API caller perform `action` on content type `uid` (optionally a specific row)? */
async function apiCan(req, action, uid, row = null) {
  const auth = req.apiAuth || { kind: 'anonymous' };
  if (auth.kind === 'token') return apiTokenService.can(auth.token, action, uid);
  if (auth.kind === 'user') return permissionService.can(auth.user, action, uid, row);
  return action === 'read';
}

async function assertCan(req, action, uid, row = null) {
  if (!(await apiCan(req, action, uid, row))) throw forbidden(`Not allowed to ${action} ${uid}.`);
}

function resolveType(req) {
  const entry = registry.findByApiName(req.params.resource);
  if (!entry || !versionService.exposes(req.apiVersion, entry.schema.uid)) throw notFound(`Endpoint /${req.params.resource}`);
  return { schema: entry.schema, fields: versionService.fieldsFor(req.apiVersion, entry.schema.uid) };
}

/** Accept `{ data: {...} }` (Strapi style) or a bare object; drop fields outside the version snapshot. */
function inputFrom(req, schema, fields) {
  const body = req.body && typeof req.body === 'object' ? (req.body.data && typeof req.body.data === 'object' ? req.body.data : req.body) : {};
  const out = {};
  for (const key of Object.keys(schema.attributes)) {
    if (fields && !fields.has(key)) continue;
    if (Object.prototype.hasOwnProperty.call(body, key)) out[key] = body[key];
  }
  return out;
}

/** draft visibility: ?status=draft|all (or publicationState=preview) requires update permission. */
async function liveMode(req, schema) {
  const wantsPreview = req.query.publicationState === 'preview' || ['draft', 'scheduled', 'all'].includes(req.query.status);
  if (!schema.draftAndPublish || !wantsPreview) return { live: Boolean(schema.draftAndPublish), status: undefined };
  if (!(await apiCan(req, 'update', schema.uid))) throw forbidden('Draft content requires write access.');
  return { live: false, status: ['draft', 'scheduled'].includes(req.query.status) ? req.query.status : undefined };
}

const apiUser = (req) => (req.apiAuth?.kind === 'user' ? req.apiAuth.user : null);

// ── Prices on content entries ─────────────────────────────────────────────────
// Packages, Hotels and Homestays & Villas entries get a `pricing` block from their plugin (hook api.contentPricing):
// the same price as the store / hotel lists (sale, festival & offer prices, GST split). Their lists also take
// minPrice / maxPrice and sort=price:asc | price:desc.
async function pricingProvider(uid) {
  const list = (await hooks.collect('api.contentPricing', { uid })).flat().filter(Boolean);
  return list.find((p) => (p.uids || []).includes(uid)) || null;
}
const PRICE_SORTS = { 'price:asc': 1, 'price:desc': -1 };
/** Takes the price filters out of the query (entryService does not know them). */
function priceQuery(query) {
  const q = { ...query };
  const num = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const out = { min: num(q.minPrice), max: num(q.maxPrice), dir: 0 };
  delete q.minPrice; delete q.maxPrice;
  const sorts = [].concat(q.sort ?? []).flatMap((s) => String(s).split(',')).map((s) => s.trim()).filter(Boolean);
  const priceSort = sorts.find((s) => PRICE_SORTS[s]);
  if (priceSort) { out.dir = PRICE_SORTS[priceSort]; const rest = sorts.filter((s) => !PRICE_SORTS[s]); if (rest.length) q.sort = rest.join(','); else delete q.sort; }
  out.active = out.min !== null || out.max !== null || out.dir !== 0;
  return { q, f: out };
}
/**
 * ?fields=title,slug (also fields[0]=title, or { "fields": ["title"] } in a POST body): the answer keeps `id` and the
 * named fields only. Names that do not exist are ignored; when none exists the whole entry is sent.
 */
function onlyFields(req, schema, data) {
  const f = req.query.fields;
  const names = (f && typeof f === 'object' ? Object.values(f) : [f ?? '']).flatMap((x) => String(x).split(',')).map((x) => x.trim()).filter(Boolean);
  if (!names.length || names.includes('*')) return data;
  const known = names.filter((n) => Object.hasOwn(schema.attributes, n) || ['status', 'publishedAt', 'scheduledAt', 'isFeatured', 'createdAt', 'updatedAt', 'pricing'].includes(n));
  if (!known.length) return data;
  const pick = (e) => (e && typeof e === 'object' ? Object.fromEntries(['id', ...known].filter((k) => Object.hasOwn(e, k)).map((k) => [k, e[k]])) : e);
  return Array.isArray(data) ? data.map(pick) : pick(data);
}
/** ?level=1 on categories, locations and destinations (trees): only the entries of that level. Other types: no effect. */
function levelQuery(schema, query) {
  if (!(isTreeType(schema.uid) || schema.uid === DESTINATION_UID) || !schema.attributes.level) return query;
  const levels = taxonomyTree.parseLevels(query.level);
  if (!levels) return query;
  return { ...query, filters: { $and: [query.filters || {}, taxonomyTree.levelFilter(schema, levels)] } };
}
const withPricing = (data, prices) => (Array.isArray(data) ? data.map((e) => (e && prices.has(e.id) ? { ...e, pricing: prices.get(e.id) } : e)) : data && prices.has(data.id) ? { ...data, pricing: prices.get(data.id) } : data);

// Response fields per API version (API Endpoint Management → Response fields), registered at start-up.
let responseFields = null;
export function useResponseFields(provider) { responseFields = provider; }
/** ?populate plus the relations the version's field configuration needs (scope: list = "All posts", single = one entry). */
async function populateWith(req, schema, scope) {
  const extra = responseFields ? await responseFields.populateFor(req.apiVersion, schema.uid, scope) : null;
  const p = req.query.populate;
  if (!extra?.length || p === '*' || p === true || p === 'true') return p;
  const list = !p ? [] : typeof p === 'string' ? p.split(',') : Array.isArray(p) ? p : Object.keys(p);
  return [...new Set([...list.map((x) => String(x).trim()).filter(Boolean), ...extra])].join(',');
}
const shape = (req, schema, data, mode, richText, scope) => (responseFields ? responseFields.shapeContent({ version: req.apiVersion, schema, data, live: mode.live, richText, scope }) : data);
/** Re-read an entry after a write and shape it like GET does (Response fields + their relations). */
async function written(req, schema, fields, id) {
  const rt = richTextFormat(req);
  const data = await entryService.findOne(schema.uid, id, { populate: await populateWith(req, schema, 'single') }, { fields, richText: rt });
  return shape(req, schema, data, { live: false }, rt, 'single');
}

export const apiController = {
  /** GET /api — list available versions */
  async versions(req, res) {
    const versions = (await versionService.list()).filter((v) => v.status !== 'inactive');
    res.json({
      data: versions.map((v) => ({
        name: v.name, label: v.label, status: v.status, isDefault: v.isDefault, sunsetAt: v.sunsetAt, baseUrl: `/api/${v.name}`,
      })),
    });
  },

  /** GET /api/:version — version info + exposed endpoints */
  async info(req, res) {
    const v = req.apiVersion;
    const types = registry.all().filter((s) => versionService.exposes(v, s.uid));
    res.json({
      data: {
        name: v.name,
        label: v.label,
        status: v.status,
        isDefault: v.isDefault,
        snapshotAt: v.snapshotAt,
        contentTypes: types.map((s) => {
          const fields = versionService.fieldsFor(v, s.uid);
          const base = `/api/${v.name}/${s.kind === 'singleType' ? s.singularName : s.pluralName}`;
          return {
            uid: s.uid,
            displayName: s.displayName,
            kind: s.kind,
            endpoint: base,
            draftAndPublish: s.draftAndPublish,
            fields: Object.entries(s.attributes)
              .filter(([n, a]) => !a.private && (!fields || fields.has(n)))
              .map(([n, a]) => ({ name: n, type: a.type, required: Boolean(a.required), ...(a.relation ? { relation: a.relation, target: a.target } : {}), ...(a.enum ? { enum: a.enum, multiple: Boolean(a.multiple) } : {}), ...(a.type === 'component' ? { component: a.component, repeatable: Boolean(a.repeatable), ...(a.repeatable ? { order: a.sortBy ? { mode: 'automatic', ...a.sortBy } : { mode: 'manual' } } : {}) } : {}), ...(a.type === 'dynamiczone' ? { components: a.components, limits: a.limits || {}, min: a.min, max: a.max, order: a.sortBy ? { mode: 'automatic', ...a.sortBy } : { mode: 'manual' } } : {}) })),
          };
        }),
      },
    });
  },

  // ── Collection & single types ──────────────────────────────────────────────
  async find(req, res) {
    const { schema, fields } = resolveType(req);
    await assertCan(req, 'read', schema.uid);
    const mode = await liveMode(req, schema);
    const populate = await populateWith(req, schema, schema.kind === 'singleType' ? 'single' : 'list');
    const rt = richTextFormat(req);
    if (schema.kind === 'singleType') {
      const data = await entryService.getSingle(schema.uid, { populate }, { live: mode.live, fields, richText: rt });
      if (!data) throw notFound(schema.displayName);
      return res.json({ data: onlyFields(req, schema, await shape(req, schema, data, mode, rt, 'single')), meta: {} });
    }
    const provider = await pricingProvider(schema.uid);
    const { q, f } = provider ? priceQuery(req.query) : { q: levelQuery(schema, req.query), f: { active: false } };
    if (provider && f.active) {
      // Price filter / sort: price every matching entry, then page the result.
      const pagination = q.pagination || {};
      const page = Math.max(1, Number.parseInt(q.page ?? pagination.page, 10) || 1);
      const pageSize = Math.min(100, Math.max(1, Number.parseInt(q.pageSize ?? pagination.pageSize, 10) || 25));
      const all = [];
      for (let p = 1; p <= 50; p += 1) {
        const r = await entryService.findMany(schema.uid, { ...q, page: p, pageSize: 100, pagination: undefined, populate, status: mode.status }, { live: mode.live, fields, richText: rt });
        all.push(...r.data);
        if (p >= (r.meta.pagination.pageCount || 1)) break;
      }
      const prices = await provider.priceOf(schema.uid, all.map((e) => e.id));
      const priceOf = (e) => { const v = prices.get(e.id)?.price; return v === null || v === undefined ? null : Number(v); };
      let list = all.filter((e) => { const v = priceOf(e); if (f.min !== null && !(v !== null && v >= f.min)) return false; if (f.max !== null && !(v !== null && v <= f.max)) return false; return true; });
      if (f.dir) list = list.sort((a, b) => { const x = priceOf(a); const y = priceOf(b); if (x === null) return 1; if (y === null) return -1; return (x - y) * f.dir; });
      const slice = list.slice((page - 1) * pageSize, page * pageSize);
      return res.json({ data: onlyFields(req, schema, withPricing(await shape(req, schema, slice, mode, rt, 'list'), prices)), meta: { pagination: { page, pageSize, pageCount: Math.ceil(list.length / pageSize), total: list.length } } });
    }
    const result = await entryService.findMany(
      schema.uid,
      { ...q, populate, status: mode.status },
      { live: mode.live, fields, richText: rt },
    );
    const shaped = await shape(req, schema, result.data, mode, rt, 'list');
    const prices = provider ? await provider.priceOf(schema.uid, result.data.map((e) => e.id)) : null;
    res.json({ ...result, data: onlyFields(req, schema, prices ? withPricing(shaped, prices) : shaped) });
  },

  async findOne(req, res) {
    const { schema, fields } = resolveType(req);
    if (schema.kind === 'singleType') throw notFound('Endpoint');
    await assertCan(req, 'read', schema.uid);
    const mode = await liveMode(req, schema);
    const rt = richTextFormat(req);
    const data = await entryService.findOne(schema.uid, req.params.id, { populate: await populateWith(req, schema, 'single') }, { live: mode.live, fields, richText: rt });
    if (!data) throw notFound(schema.displayName);
    const provider = await pricingProvider(schema.uid);
    const shaped = await shape(req, schema, data, mode, rt, 'single');
    res.json({ data: onlyFields(req, schema, provider ? withPricing(shaped, await provider.priceOf(schema.uid, [data.id])) : shaped), meta: {} });
  },

  async create(req, res) {
    const { schema, fields } = resolveType(req);
    if (schema.kind === 'singleType') return apiController.upsertSingle(req, res);
    await assertCan(req, 'create', schema.uid);
    const publishAt = req.body?.publishAt || null; // ISO date-time → schedule instead of publishing now
    const publish = Boolean(req.body?.publish || publishAt || req.query.publish === 'true');
    if (publish) await assertCan(req, 'publish', schema.uid);
    if (publishAt) entryService.parsePublishAt(publishAt);
    const created = await entryService.create(schema.uid, inputFrom(req, schema, fields), { user: apiUser(req), publish, publishAt, meta: { source: 'api' } });
    res.status(201).json({ data: await written(req, schema, fields, created.id), meta: {} });
  },

  async update(req, res) {
    const { schema, fields } = resolveType(req);
    if (schema.kind === 'singleType') return apiController.upsertSingle(req, res);
    const row = await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound(schema.displayName);
    await assertCan(req, 'update', schema.uid, row);
    await entryService.update(schema.uid, row.id, inputFrom(req, schema, fields), { user: apiUser(req), meta: { source: 'api' } });
    res.json({ data: await written(req, schema, fields, row.id), meta: {} });
  },

  async upsertSingle(req, res) {
    const { schema, fields } = resolveType(req);
    if (schema.kind !== 'singleType') throw new HttpError(405, 'Use PUT /:resource/:id to update a collection entry.');
    const row = await entryService.singleRow(schema.uid);
    await assertCan(req, row ? 'update' : 'create', schema.uid, row);
    const saved = await entryService.upsertSingle(schema.uid, inputFrom(req, schema, fields), { user: apiUser(req), meta: { source: 'api' } });
    res.json({ data: await written(req, schema, fields, saved.id), meta: {} });
  },

  async remove(req, res) {
    const { schema } = resolveType(req);
    const row = schema.kind === 'singleType' ? await entryService.singleRow(schema.uid) : await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound(schema.displayName);
    await assertCan(req, 'delete', schema.uid, row);
    // Never a hard delete: the entry goes to the Trash and can be restored.
    await entryService.trash(schema.uid, row.id, { user: apiUser(req), meta: { source: 'api' } });
    res.json({ data: { id: row.id }, meta: { trashed: true, restore: `${req.baseUrl}/${req.params.resource}/${row.id}/restore` } });
  },

  /** POST /:plural/:id/restore — bring an entry back from the Trash (needs the delete permission). */
  async restore(req, res) {
    const { schema, fields } = resolveType(req);
    const row = await entryService.findTrashedRow(schema.uid, req.params.id);
    if (!row) throw notFound(`${schema.displayName} in Trash`);
    await assertCan(req, 'delete', schema.uid, row);
    await entryService.restore(schema.uid, row.id, { user: apiUser(req), meta: { source: 'api' } });
    res.json({ data: await written(req, schema, fields, row.id), meta: { restored: true } });
  },

  async publish(req, res) {
    const { schema, fields } = resolveType(req);
    const row = schema.kind === 'singleType' ? await entryService.singleRow(schema.uid) : await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound(schema.displayName);
    await assertCan(req, 'publish', schema.uid, row);
    const action = req.path.endsWith('/unpublish') ? 'unpublish' : 'publish';
    const publishAt = action === 'publish' ? req.body?.publishAt || null : null;
    const opts = { user: apiUser(req), meta: { source: 'api' } };
    // POST …/publish { "publishAt": "2026-12-01T09:00:00+05:30" } schedules; /unpublish also cancels a schedule.
    if (publishAt) await entryService.schedule(schema.uid, row.id, publishAt, opts);
    else await entryService[action](schema.uid, row.id, opts);
    const data = await written(req, schema, fields, row.id);
    res.json({ data, meta: data?.status === 'scheduled' ? { scheduled: true, publishAt: data.scheduledAt } : {} });
  },

  // ── Media (read-only on the public API) ────────────────────────────────────
  async mediaList(req, res) {
    res.json(await mediaService.list({ q: req.query.q, kind: req.query.kind, folderId: req.query.folder, page: req.query.page, pageSize: req.query.pageSize }));
  },

  async mediaOne(req, res) {
    const m = await mediaService.get(req.params.id);
    res.json({ data: m.toPublicJSON(), meta: {} });
  },

  // ── End-user auth ───────────────────────────────────────────────────────────
  async login(req, res) {
    const { identifier, email, password } = req.body || {};
    const user = await authService.verifyCredentials(identifier || email, password, { ip: clientIp(req), userAgent: req.get('user-agent'), channel: 'api' });
    // Plugins (MFA, password policy) can veto token issuance.
    await hooks.run('api.beforeIssueJwt', { user, body: req.body || {} });
    res.json({ jwt: authService.signApiJwt(user), user: user.toSafeJSON() });
  },

  async register(req, res) {
    if (!(await settingsService.get('auth.apiRegistration'))) throw new HttpError(403, 'Public registration is disabled.');
    const { email, password, username, firstname, lastname } = req.body || {};
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) throw new ValidationError({ email: 'A valid email is required.' }, 'A valid email is required.');
    if (await User.count({ where: { email: String(email).toLowerCase() } })) throw new ValidationError({ email: 'Email is already registered.' }, 'Email is already registered.');
    const role = await Role.findOne({ where: { code: 'authenticated' } });
    if (!role) throw new HttpError(500, 'The "authenticated" role is missing. Run the seeders.');
    await passwordService.assertValid(password, { roleId: role.id, user: { email } });
    const user = await User.create({
      email, username: username || null, firstname: firstname || null, lastname: lastname || null, roleId: role.id,
      passwordHash: await passwordService.hash(password), passwordChangedAt: new Date(),
    });
    await hooks.run('password.changed', { user, hash: user.passwordHash });
    await hooks.run('user.registered', { user, channel: 'api' });
    const fresh = await User.findByPk(user.id, { include: [{ model: Role, as: 'role' }] });
    res.status(201).json({ jwt: authService.signApiJwt(fresh), user: fresh.toSafeJSON() });
  },

  /**
   * POST /api/:v/auth/forgot-password  { email }
   * Always 200 with the same message (no account discovery). Emails a link to the website's
   * reset page (Settings → Sign-in & passwords → Website reset page).
   */
  async forgotPassword(req, res) {
    const email = String(req.body?.email || '').trim().slice(0, 190);
    if (!email) throw new ValidationError({ email: 'Email is required.' }, 'Email is required.');
    await passwordResetService.requestByEmail(email, { channel: 'api', meta: { ip: clientIp(req), userAgent: req.get('user-agent') } });
    const { linkMinutes } = await resetSettings();
    res.json({ ok: true, message: `If an account exists for this email, a reset link has been sent. It expires in ${humanDuration(linkMinutes)}.` });
  },

  /**
   * POST /api/:v/auth/reset-password  { email, token, password, passwordConfirmation }
   * → { ok, jwt, user }. Signs the account out of every other device.
   */
  async resetPassword(req, res) {
    const { email, token, password } = req.body || {};
    const confirmation = req.body?.passwordConfirmation ?? req.body?.passwordConfirm;
    const user = await passwordResetService.findUser(String(token || ''), email);
    if (!user) throw new HttpError(400, 'This reset link is invalid, has already been used or has expired.');
    if (confirmation !== undefined && confirmation !== password) throw new ValidationError({ passwordConfirmation: 'Passwords do not match.' }, 'Passwords do not match.');
    await passwordResetService.complete(user, password, { channel: 'api', meta: { ip: clientIp(req), userAgent: req.get('user-agent') } });
    const fresh = await User.findByPk(user.id, { include: [{ model: Role, as: 'role' }] });
    let jwt = null;
    try {
      await hooks.run('api.beforeIssueJwt', { user: fresh, body: req.body || {} });
      jwt = authService.signApiJwt(fresh);
    } catch (err) {
      if (!err.status || err.status >= 500) throw err; // e.g. MFA required → the app signs in normally
    }
    res.json({ ok: true, message: 'Password updated.', jwt, user: fresh.toSafeJSON() });
  },

  /** GET /api/:v/auth/password-rules?email= → the rules to show on a sign-up / reset form. */
  async passwordRules(req, res) {
    const role = await Role.findOne({ where: { code: 'authenticated' } });
    const rules = await passwordService.rules({ roleId: role?.id || null });
    res.json({ data: { ...rules, list: passwordService.describeRules(rules).map((r) => r.text) } });
  },

  /** POST /api/:v/auth/change-password (user JWT) { currentPassword, password, passwordConfirmation } → new jwt. */
  async changePassword(req, res) {
    const me = apiUser(req);
    if (!me) throw new AuthError('A user JWT is required for this endpoint.');
    const { currentPassword, password } = req.body || {};
    const confirmation = req.body?.passwordConfirmation ?? req.body?.passwordConfirm;
    const user = await User.scope('withSecrets').findByPk(me.id, { include: [{ model: Role, as: 'role' }] });
    if (!user) throw new AuthError('Invalid or expired bearer token.');
    if (!(await passwordService.compare(currentPassword, user.passwordHash))) throw new ValidationError({ currentPassword: 'Current password is incorrect.' }, 'Current password is incorrect.');
    if (confirmation !== undefined && confirmation !== password) throw new ValidationError({ passwordConfirmation: 'Passwords do not match.' }, 'Passwords do not match.');
    if (password === currentPassword) throw new ValidationError({ password: 'The new password must differ from the current one.' }, 'The new password must differ from the current one.');
    await passwordService.setPassword(user, password);
    if (user.preferences?.mustChangePassword) await passwordResetService.setMustChange(user, false, null);
    await passwordResetService.notifyChanged(user, { how: 'changed', ip: clientIp(req), userAgent: req.get('user-agent') });
    const fresh = await User.findByPk(user.id, { include: [{ model: Role, as: 'role' }] });
    res.json({ ok: true, message: 'Password changed. Other devices were signed out.', jwt: authService.signApiJwt(fresh), user: fresh.toSafeJSON() });
  },

  async me(req, res) {
    const user = apiUser(req);
    if (!user) throw new AuthError('A user JWT is required for this endpoint.');
    res.json({ data: user.toSafeJSON() });
  },
};

export default apiController;
