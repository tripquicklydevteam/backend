/**
 * API Endpoint Management — manage every customer-facing REST endpoint from the admin (Super Admin only).
 *
 * Phase 1 (this file): endpoint registry, enable / disable each endpoint per API version, the guard that
 * enforces it on /api/:version/… and on the old addresses (/api/store, /api/hotels, …).
 * Documentation & Postman: Markdown, Word, Postman Collection v2.1 and Environment, generated live on each
 * download from the registry and the switches of the chosen version (docs.js).
 * Phase 2: customer sign-in /api/:version/customer/… (phone + password + OTP, access + refresh tokens) — customer/.
 * Phase 3: the customer's profile, bookings, payments, wallet, coupons, referral (customer/account.js) and
 * Idempotency-Key on checkout / booking / payment calls (idempotency.js, applied by the guard).
 * Later phases add customer authentication, customer APIs, field-level responses and live documentation.
 * See docs/API-IMPLEMENTATION-PLAN.md.
 *
 * Super Admin only — every page and form checks the role on the server; other roles get 403.
 * Always on: the API cannot work without it.
 */
import { isDemoPhone } from '../../services/demoContacts.js';
import { Op } from 'sequelize';
import { ApiVersion, User } from '../../models/index.js';
import versionService from '../../services/versionService.js';
import { forbidden, notFound } from '../../services/errors.js';
import { defineModels } from './models.js';
import { createSwitches } from './switches.js';
import { createGuard } from './guard.js';
import { ENDPOINTS, SECTIONS, fullPath, legacyPath, sectionOf } from './registry.js';
import { buildGroups } from './groups.js';
import { FILES, POSTMAN_VARS, buildModel, render, varsFor } from './docs.js';
import config from '../../config/index.js';
import passwordService from '../../services/passwordService.js';
import { useCustomerTokenVerifier } from '../../middlewares/apiAuth.js';
import { createCustomerAuth } from './customer/auth.js';
import { createSender } from './customer/sender.js';
import { buildCustomerRoutes } from './customer/routes.js';
import { createCustomerAccount } from './customer/account.js';
import { createIdempotency } from './idempotency.js';
import { createFieldConfig } from './fields.js';
import { explain as explainAddress } from './guard.js';
import registry from '../../models/registry.js';
import entryService from '../../services/entryService.js';
import { getSizes } from '../../services/imageSizeService.js';
import { useResponseFields } from '../../controllers/apiController.js';
import { openSecret } from '../woocommerce/service.js';
import permissionService from '../../services/permissionService.js';
import { createCustomerStaff } from './customer/staff.js';
import { ValidationError } from '../../services/errors.js';
import { clientIp } from '../../services/requestContext.js';
import { adminSwaggerRoutes } from './swagger.js';

const BASE = '/admin/plugins/api-endpoint-management';
let models = null;

/** Server-side Super Admin check for every page and form of the plugin. */
/** Password rules + checklist for the password forms (same as the admin's reset page). */
const pwRules = async () => { const rules = await passwordService.rules({ roleId: null }); return { rules, ruleList: passwordService.describeRules(rules) }; };

export const superAdminOnly = (req, res, next) => (req.user?.role?.code === 'super-admin' ? next() : next(forbidden('API Endpoint Management is for Super Admins only.')));

const ACCESS = { public: 'Public', customer: 'Customer', user: 'Signed-in user', content: 'Content type', webhook: 'Webhook' };

export default {
  name: 'api-endpoint-management',
  displayName: 'API Endpoint Management',
  description: 'Manage every customer-facing REST API from the admin: switch endpoints on or off per API version (Super Admin only). Next: customer sign-in with OTP, customer APIs, response fields and live documentation.',
  version: '1.0.0',
  icon: '🔌',
  alwaysOn: true,
  settingsUrl: BASE,
  // A subject no role can be given → only the Super Admin (who passes every check) sees the menu item.
  nav: [
    { label: 'API endpoints', url: BASE, iconName: 'plug', group: 'API Endpoint Management', perm: ['manage', 'api-endpoint-management'] },
    { label: 'Response fields', url: `${BASE}/fields`, iconName: 'layers', group: 'API Endpoint Management', perm: ['manage', 'api-endpoint-management'] },
    { label: 'Documentation & Postman', url: `${BASE}/docs`, iconName: 'file', group: 'API Endpoint Management', perm: ['manage', 'api-endpoint-management'] },
    { label: 'Swagger (try the API)', url: `${BASE}/swagger`, iconName: 'external', group: 'API Endpoint Management', perm: ['manage', 'api-endpoint-management'] },
  ],

  register(ctx) {
    models = defineModels(ctx.sequelize);
    Object.assign(ctx.models, models);
    // Roles & Permissions → who may help customers with their sign-in (Super Admin always may).
    (ctx.permissionService || permissionService).registerSubject({
      subject: 'customer-accounts', label: 'Customer sign-in accounts', group: 'WooCommerce',
      description: 'Website / app sign-in of customers (mobile number + password): see it on the customer page, change the password, create a reset / set-password link to share',
      actions: ['read', 'password', 'link'], actionLabels: { read: 'See sign-in account', password: 'Change password', link: 'Create reset / set-password link' },
    });
  },

  async bootstrap(ctx) {
    ctx.switches = createSwitches({ models, hooks: ctx.hooks });
    ctx.idempotency = createIdempotency({ models });
    ctx.fields = createFieldConfig({ models, registry, entryService, versionService, hooks: ctx.hooks, sizes: async () => (await getSizes()).filter((x) => x.enabled !== false).map((x) => x.key) });
    useResponseFields(ctx.fields);
    ctx.manager?.useApiGuard?.(createGuard({ switches: ctx.switches, idempotency: ctx.idempotency, fields: ctx.fields }));
    // Customer sign-in. MSG91 key and test numbers come from Email & SMS settings (Notifications plugin).
    const notify = () => ctx.manager?.get?.('notifications')?.ctx?.notify || null;
    ctx.customerSender = createSender({
      cfg: () => config.customer,
      isProd: () => config.isProd,
      isDemoPhone,
      appEnv: () => config.appEnv,
      msg91: () => { const s = notify()?.settings?.(); return s ? { authKey: openSecret(s.msg91?.authKey) || '', senderId: s.msg91?.senderId || '', testNumbers: s.testNumbers || [] } : {}; },
    });
    ctx.customerAuth = createCustomerAuth({
      models, cfg: () => config.customer, jwtSecret: config.auth.jwtSecret, isProd: () => config.isProd, appEnv: () => config.appEnv,
      sender: ctx.customerSender, passwords: passwordService, hooks: ctx.hooks,
      storeCustomer: () => ctx.sequelize?.models?.WcCustomer || ctx.manager?.get?.('woocommerce')?.ctx?.models?.WcCustomer || null,
    });
    useCustomerTokenVerifier((token) => ctx.customerAuth.verifyAccessToken(token));
    // Staff help: change a customer's password, share a reset / set-password link (WooCommerce customer page).
    ctx.customerStaff = createCustomerStaff({ models, cfg: () => config.customer, appUrl: () => config.appUrl, passwords: passwordService, hooks: ctx.hooks });
    ctx.hooks.register('wc.customerPanels', async ({ customer, user }) => {
      const can = { read: await permissionService.can(user, 'read', 'customer-accounts'), password: await permissionService.can(user, 'password', 'customer-accounts'), link: await permissionService.can(user, 'link', 'customer-accounts') };
      if (!can.read && !can.password && !can.link) return null;
      const accounts = await ctx.customerStaff.accountsFor(customer);
      const staffIds = [...new Set(accounts.flatMap((a) => a.links.map((l) => l.createdById)).filter(Boolean))];
      const staff = staffIds.length ? new Map((await User.findAll({ where: { id: staffIds }, attributes: ['id', 'firstname', 'lastname', 'email'] })).map((u) => [u.id, [u.firstname, u.lastname].filter(Boolean).join(' ') || u.email])) : new Map();
      return { partial: 'plugins/api-endpoint-management/customer-panel', data: { caAccounts: accounts, caCan: can, caStaff: staff, caBase: `${BASE}/customer-accounts/${customer.id}`, ...(await pwRules()) } };
    }, { plugin: 'api-endpoint-management' });
    // The customer's own bookings, payments, wallet, coupons and referral — through the existing services.
    const plug = (n) => ctx.manager?.get?.(n)?.ctx || null;
    ctx.customerAccount = createCustomerAccount({
      hooks: ctx.hooks,
      store: () => { const c = plug('woocommerce'); return c ? { service: c.service, models: c.models, wallet: c.wallet, cancellation: c.cancellation, payments: c.payments, reviews: c.reviews, stock: c.stock } : null; },
      hotel: () => { const c = plug('hotel'); return c ? { service: c.service, models: c.models } : null; },
      referrals: () => plug('referral')?.referrals || null,
    });
  },

  // /api/:version/customer/… (switches and docs: section "customer" of the registry)
  apiSections: { customer: (router, ctx) => buildCustomerRoutes(router, ctx) },

  // Public page the customer opens from a shared link: /account/password?token=…
  publicMount: '/password',
  publicRoutes(router, ctx) {
    const page = async (req, res, status, extra = {}) => res.status(status).render(ctx.view('customer-password'), {
      title: 'Choose your password', errors: [], token: '', ...(await pwRules()), ...extra,
    });
    router.get('/', async (req, res) => {
      const info = await ctx.customerStaff.checkLink(req.query.token);
      await page(req, res, info.valid ? 200 : 400, { info, token: info.valid ? String(req.query.token) : '' });
    });
    router.post('/', async (req, res) => {
      const info = await ctx.customerStaff.checkLink(req.body.token);
      if (!info.valid) return page(req, res, 400, { info });
      try {
        const done = await ctx.customerStaff.useLink(req.body.token, req.body, { ip: clientIp(req) });
        return page(req, res, 200, { info, done });
      } catch (err) {
        if (!(err instanceof ValidationError) && err.status !== 400) throw err;
        return page(req, res, err.status === 400 ? 400 : 422, { info: err.status === 400 ? { valid: false } : info, token: err.status === 400 ? '' : String(req.body.token), errors: Object.values(err.details?.errors || { x: err.message }) });
      }
    });
  },

  routes(router, ctx) {
    // ── Customer sign-in help (role permission "Customer sign-in accounts") — before the Super-Admin-only area ──
    const needCA = (action) => async (req, res, next) => ((await permissionService.can(req.user, action, 'customer-accounts')) ? next() : next(forbidden('Your role may not do this (Customer sign-in accounts).')));
    const storeCustomer = async (id) => {
      const Wc = ctx.sequelize?.models?.WcCustomer || ctx.manager?.get?.('woocommerce')?.ctx?.models?.WcCustomer;
      const c = Wc && /^\d+$/.test(String(id)) ? await Wc.findByPk(Number(id)) : null;
      if (!c) throw notFound('Customer');
      return c;
    };
    const back = (id) => `/admin/plugins/woocommerce/customers/${id}#sign-in-account`;
    router.post('/customer-accounts/:customerId/password', needCA('password'), async (req, res) => {
      const customer = await storeCustomer(req.params.customerId);
      const accounts = await ctx.customerStaff.accountsFor(customer);
      const found = accounts.find((a) => String(a.account.id) === String(req.body.account));
      if (!found) throw notFound('Sign-in account');
      try {
        await ctx.customerStaff.setPassword(found.account, req.body || {}, { user: req.user });
        req.flash('success', 'Password changed. The customer was signed out on every device — tell them the new password in a safe way (never by email in plain text if you can avoid it).');
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
        req.flash('error', err.message);
      }
      res.redirect(back(customer.id));
    });
    router.post('/customer-accounts/:customerId/link', needCA('link'), async (req, res) => {
      const customer = await storeCustomer(req.params.customerId);
      try {
        const r = await ctx.customerStaff.createLink(customer, { user: req.user, accountId: req.body.account || null });
        // Shown once on this page (never in a cookie / flash), then only its hash exists.
        const name = customer.firstName || r.account.firstName || 'there';
        const text = `Hi ${name}, ${r.purpose === 'set' ? 'set your Trip Quickly password' : 'reset your Trip Quickly password'} here: ${r.url} (valid until ${r.expiresAt.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}). Sign in with your mobile number.`;
        const msisdn = String(customer.phoneE164 || r.account.phoneE164 || '').replace(/^\+/, '');
        res.render(ctx.view('customer-link'), {
          title: r.purpose === 'set' ? 'Set-password link' : 'Reset-password link', customer, purpose: r.purpose, url: r.url, expiresAt: r.expiresAt, text,
          whatsapp: msisdn ? `https://wa.me/${msisdn}?text=${encodeURIComponent(text)}` : null,
          mailto: customer.email ? `mailto:${customer.email}?subject=${encodeURIComponent(r.purpose === 'set' ? 'Set your Trip Quickly password' : 'Reset your Trip Quickly password')}&body=${encodeURIComponent(text)}` : null,
          backUrl: back(customer.id), phone: r.account.phone || r.account.phoneE164,
        });
      } catch (err) {
        if (!(err instanceof ValidationError) && err.status !== 409 && err.status !== 404) throw err;
        req.flash('error', err.message);
        res.redirect(back(customer.id));
      }
    });

    router.use(superAdminOnly);

    // Swagger UI: the OpenAPI spec of the chosen version / edition, built live (swagger.js).
    adminSwaggerRoutes(router, ctx, BASE);

    const pickVersion = async (id) => {
      const versions = await ApiVersion.findAll({ order: [['id', 'ASC']] });
      if (!versions.length) throw notFound('API version');
      const def = versions.find((v) => v.isDefault) || versions[0];
      return { versions, version: versions.find((v) => String(v.id) === String(id)) || def };
    };

    router.get('/', async (req, res) => {
      const { versions, version } = await pickVersion(req.query.version);
      const state = await ctx.switches.stateFor(version.id);
      const userIds = [...new Set([...state.values()].map((s) => s.updatedById).filter(Boolean))];
      const users = userIds.length ? await User.findAll({ where: { id: { [Op.in]: userIds } } }) : [];
      const who = new Map(users.map((u) => [u.id, u.email]));
      const sectionOn = (s) => !s.plugin || Boolean(ctx.manager?.isEnabled?.(s.plugin));
      const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
      const show = ['all', 'on', 'off'].includes(req.query.show) ? req.query.show : 'all';
      // The same 12 groups as the documents (groups.js); here every endpoint is listed once — under the first group that
      // uses it — because one switch covers it everywhere.
      // An endpoint used by a later group too (List packages in Group and Personal Package…) is shown there read-only,
      // pointing to its switch.
      const placedIn = new Map();
      const groups = buildGroups(ENDPOINTS).map((g) => {
        const ids = [...new Set(g.endpoints.map((e) => e.id))];
        const shared = Object.fromEntries(ids.filter((id) => placedIn.has(id)).map((id) => [id, placedIn.get(id)]));
        for (const id of ids) if (!placedIn.has(id)) placedIn.set(id, g.label);
        const secs = [...new Set(ids.map((id) => ENDPOINTS.find((e) => e.id === id).section))].map(sectionOf).filter(Boolean);
        return { key: g.key, title: g.label, description: g.description.replace(/\*\*|`/g, ''), pluginOn: secs.every(sectionOn), sectionsOff: secs.filter((s) => !sectionOn(s)).map((s) => s.title), ids, shared };
      }).map((g) => ({
        ...g,
        endpoints: ENDPOINTS.filter((e) => g.ids.includes(e.id)).sort((a, b) => g.ids.indexOf(a.id) - g.ids.indexOf(b.id))
          .filter((e) => !q || `${e.id} ${e.title} ${e.method} ${fullPath(e, version.name)} ${e.postPath ? `post ${fullPath({ ...e, path: e.postPath }, version.name)}` : ''}`.toLowerCase().includes(q))
          .map((e) => ({ e, sharedWith: g.shared[e.id] || null, path: fullPath(e, version.name), post: e.postPath ? fullPath({ ...e, path: e.postPath }, version.name) : null, legacy: legacyPath(e), access: ACCESS[e.access] || e.access, ...state.get(e.id), by: who.get(state.get(e.id)?.updatedById) || null }))
          .filter((x) => show === 'all' || (show === 'on' ? x.enabled : !x.enabled)),
      })).filter((g) => g.endpoints.length);
      const totals = { all: ENDPOINTS.length, off: [...state.values()].filter((s) => !s.enabled).length };
      // "Check an address": which endpoint and version a Postman / app call reaches, and whether it is on.
      let check = null;
      const checkUrl = String(req.query.check || '').trim().slice(0, 500);
      if (checkUrl) {
        const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.query.method || '').toUpperCase()) ? String(req.query.method).toUpperCase() : 'GET';
        const r = explainAddress(method, checkUrl);
        check = { method, url: checkUrl, ...r };
        if (r.endpoint) {
          const v = await versionService.resolve(r.version);
          check.versionRow = v;
          check.enabled = v ? await ctx.switches.isEnabled(v.id, r.endpoint.id) : true;
          check.unknownVersion = !v;
        }
      }
      res.render(ctx.view('endpoints'), { title: 'API endpoints', versions, version, groups, totals, q, show, check, BASE });
    });

    // Save the switches of one version (the whole list is posted: ticked = enabled).
    router.post('/versions/:id', async (req, res) => {
      const version = await ApiVersion.findByPk(Number(req.params.id) || 0);
      if (!version) throw notFound('API version');
      const shown = [].concat(req.body.shown || []).map(String); // endpoints that were on the page (filters)
      const on = new Set([].concat(req.body.enabled || []).map(String));
      const notes = req.body.note && typeof req.body.note === 'object' ? req.body.note : {};
      const changes = Object.fromEntries(shown.filter((id) => ENDPOINTS.some((e) => e.id === id)).map((id) => [id, { enabled: on.has(id), note: notes[id] || '' }]));
      const changed = await ctx.switches.save(version, changes, { user: req.user });
      const off = changed.filter((c) => !c.to).length; const back = changed.filter((c) => c.to).length;
      req.flash('success', changed.length ? `API ${version.name}: ${off ? `${off} endpoint${off === 1 ? '' : 's'} switched off` : ''}${off && back ? ', ' : ''}${back ? `${back} switched on` : ''}.` : 'No changes.');
      res.redirect(`${BASE}?version=${version.id}${req.body.return ? `&${String(req.body.return).replace(/^[?&]+/, '').slice(0, 200)}` : ''}`);
    });

    // Documentation & Postman — generated on every download from the registry + the version's switches.
    router.get('/docs', async (req, res) => {
      const { versions, version } = await pickVersion(req.query.version);
      const [m, fm] = await Promise.all(['full', 'frontend'].map((audience) => buildModel({ version, switches: ctx.switches, manager: ctx.manager, fields: ctx.fields, audience })));
      const files = Object.entries(FILES).map(([key, f]) => ({ key, label: f.label, name: f.name(version.name), audience: f.audience || 'full' }));
      res.render(ctx.view('docs'), { title: 'Documentation & Postman', versions, version, model: m, frontendModel: fm, files, vars: POSTMAN_VARS, frontendVars: varsFor('frontend'), BASE, apiDocsPublic: Boolean(config.apiDocs?.public) });
    });

    router.get('/docs/download/:file', async (req, res) => {
      const f = FILES[req.params.file];
      if (!f) throw notFound('Download');
      const version = await ApiVersion.findByPk(Number(req.query.version) || 0) || (await pickVersion()).version;
      const m = await buildModel({ version, switches: ctx.switches, manager: ctx.manager, fields: ctx.fields, audience: f.audience || 'full' });
      const bytes = render(req.params.file, m);
      await Promise.resolve(ctx.hooks?.run?.('audit.event', {
        action: 'api.docs.download', category: 'api', status: 'success', user: req.user, entityType: 'api-version', entityId: version.id, entityLabel: `API ${version.name}`,
        meta: { file: req.params.file, edition: m.audience, version: version.name, endpoints: m.total },
      })).catch(() => {});
      res.set({ 'Content-Type': f.type, 'Content-Disposition': `attachment; filename="${f.name(version.name)}"`, 'Cache-Control': 'no-store', 'Content-Length': String(bytes.length) });
      res.end(bytes);
    });

    // ── Response fields (Phase 4) ──
    // Every collection type and every single type is listed, also those this version does not serve yet: their
    // settings are kept and apply as soon as the type is added to the version. Those are checked against the live
    // schema (the version's snapshot only covers the types it serves).
    const contentTargets = (version) => registry.all()
      .map((x) => ({ key: x.uid, label: x.displayName, kind: x.kind === 'singleType' ? 'singleType' : 'collectionType', inVersion: versionService.exposes(version, x.uid) && (!version.schemaSnapshot || Boolean(version.schemaSnapshot[x.uid])) }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const schemaVersion = (version, t) => (t?.inVersion ? version : null);
    // "All posts" (list) and "Single post" (one entry) of a collection type have their own setting; a single type has one.
    const scopeFor = (t, raw) => (t?.kind === 'singleType' ? 'single' : raw === 'single' ? 'single' : 'list');
    router.get('/fields', async (req, res) => {
      const { versions, version } = await pickVersion(req.query.version);
      const content = contentTargets(version);
      const modules = ctx.fields.moduleTargets().map(({ key, label, section }) => ({ key, label, section }));
      const configured = new Set([...(await ctx.fields.forVersion(version.id)).keys()]);
      const target = String(req.query.target || (content.find((x) => x.kind === 'collectionType') || content[0])?.key || '');
      const isModule = target.startsWith('module:');
      const raw = await ctx.fields.get(version.id, target);
      let rows = []; let stale = []; let scope = null; let scopeCfg = null; let scopes = []; let policy = null;
      if (isModule) {
        const t = ctx.fields.moduleTargets().find((x) => x.key === target);
        if (!t) throw notFound('Response');
        const hidden = new Set(raw?.hidden || []);
        rows = ctx.fields.moduleTree(t.shape).map((r) => ({ ...r, type: r.group ? (r.list ? 'list' : 'object') : typeof r.example === 'number' ? 'number' : typeof r.example === 'boolean' ? 'boolean' : 'value', checked: r.locked || ![...hidden].some((h) => r.path === h || r.path.startsWith(`${h}/`)) }));
      } else {
        const t = content.find((x) => x.key === target);
        if (!t) throw notFound('Content type');
        const cfg = ctx.fields.normalize(raw);
        scope = scopeFor(t, req.query.scope);
        scopeCfg = cfg?.[scope] || null;
        scopes = (t.kind === 'singleType' ? ['single'] : ['list', 'single']).map((k) => ({ key: k, label: t.kind === 'singleType' ? 'The entry' : ctx.fields.SCOPES[k], configured: Boolean(cfg?.[k]), active: k === scope }));
        policy = { emptyNode: scopeCfg?.policy?.emptyNode || 'keep', newFields: scopeCfg?.policy?.newFields || 'hide' };
        rows = await ctx.fields.contentTree(target, schemaVersion(version, t));
        const ticked = scopeCfg ? new Set(ctx.fields.contentPaths(scopeCfg)) : null;
        const known = Array.isArray(scopeCfg?.known) ? new Set(scopeCfg.known.map((k) => (typeof k === 'string' ? k : k.path))) : null;
        // A related type's own "All posts" setting also limits what a relation sends: say so on the rows it turns off.
        const own = new Map();
        for (const uid of new Set(rows.map((r) => r.relUid).filter(Boolean))) {
          const eff = await ctx.fields.effective(version, uid, 'list');
          if (eff) own.set(uid, { paths: new Set(ctx.fields.contentPaths(eff)), label: registry.get(uid)?.schema?.displayName || uid });
        }
        rows = rows.map((r) => {
          const o = r.relUid && own.get(r.relUid);
          const limited = o && !o.paths.has(r.relPath) ? `off in ${o.label}’s own All posts setting — not sent` : null;
          return { ...r, checked: ticked ? ticked.has(r.path) : !r.inRel && r.type !== 'image size', def: r.def ?? !r.inRel, isNew: Boolean(known && !known.has(r.path)), note: r.note || limited };
        });
        stale = ctx.fields.stale(target, scopeCfg, schemaVersion(version, t));
      }
      const current = isModule ? null : content.find((x) => x.key === target);
      const label = isModule ? modules.find((x) => x.key === target)?.label : current?.label;
      const collections = content.filter((x) => x.kind === 'collectionType');
      const singles = content.filter((x) => x.kind === 'singleType');
      const configuredNow = isModule ? Boolean(raw) : Boolean(scopeCfg);
      res.render(ctx.view('fields'), { title: 'Response fields', versions, version, content, collections, singles, current, modules, configured, target, label, isModule, configuredNow, rows, stale, scope, scopes, policy, maxDepth: ctx.fields.MAX_DEPTH, BASE });
    });

    router.post('/fields', async (req, res) => {
      const version = await ApiVersion.findByPk(Number(req.body.version) || 0);
      if (!version) throw notFound('API version');
      const target = String(req.body.target || '').slice(0, 120);
      const ticked = [].concat(req.body.f || []).map(String);
      if (target.startsWith('module:')) {
        const back = `${BASE}/fields?version=${version.id}&target=${encodeURIComponent(target)}`;
        if (req.body.reset === '1') {
          await ctx.fields.save(version, target, null, { user: req.user });
          req.flash('success', `API ${version.name}: ${target.replace(/^module:/, '')} sends every field again (not configured).`);
          return res.redirect(back);
        }
        const t = ctx.fields.moduleTargets().find((x) => x.key === target);
        if (!t) throw notFound('Response');
        const on = new Set(ticked);
        const all = ctx.fields.moduleTree(t.shape);
        const hidden = [];
        for (const r of all) {
          if (r.locked || on.has(r.path)) continue;
          if (hidden.some((h) => r.path.startsWith(`${h}/`))) continue; // its parent is already hidden
          if (r.group && all.some((x) => x.locked && x.path.startsWith(`${r.path}/`))) continue; // keeps its always-sent keys; its other fields are hidden one by one
          hidden.push(r.path);
        }
        await ctx.fields.save(version, target, { hidden }, { user: req.user });
        req.flash('success', `API ${version.name}: ${hidden.length ? `${hidden.length} field${hidden.length === 1 ? '' : 's'} hidden` : 'every field shown'} in “${t.label}”.`);
        return res.redirect(back);
      }
      const t = contentTargets(version).find((x) => x.key === target);
      if (!t) throw notFound('Content type');
      const scope = scopeFor(t, req.body.scope);
      const scopeLabel = t.kind === 'singleType' ? '' : ` — ${ctx.fields.SCOPES[scope]}`;
      const back = `${BASE}/fields?version=${version.id}&target=${encodeURIComponent(target)}&scope=${scope}`;
      if (req.body.reset === '1') {
        await ctx.fields.saveScope(version, target, scope, null, { user: req.user });
        req.flash('success', `API ${version.name}: ${t.label}${scopeLabel} sends every field again (not configured).`);
        return res.redirect(back);
      }
      // Copy the other response's setting into this one (e.g. start "Single post" from "All posts").
      if (req.body.copyFrom === 'list' || req.body.copyFrom === 'single') {
        const other = ctx.fields.normalize(await ctx.fields.get(version.id, target))?.[req.body.copyFrom];
        if (!other || req.body.copyFrom === scope) { req.flash('error', 'That response has no setting to copy.'); return res.redirect(back); }
        const node = ctx.fields.contentConfig(target, ctx.fields.contentPaths(other), schemaVersion(version, t), { lenient: true });
        await ctx.fields.saveScope(version, target, scope, node, { policy: other.policy, user: req.user });
        req.flash('success', `API ${version.name}: ${t.label}${scopeLabel} now uses the ${ctx.fields.SCOPES[req.body.copyFrom]} setting. Change it here as needed — the two stay separate.`);
        return res.redirect(back);
      }
      try {
        const node = ctx.fields.contentConfig(target, ticked, schemaVersion(version, t));
        await ctx.fields.saveScope(version, target, scope, node, { policy: { emptyNode: req.body.emptyNode, newFields: req.body.newFields }, user: req.user });
        req.flash('success', `API ${version.name}: response fields of ${t.label}${scopeLabel} saved (${ctx.fields.contentPaths(node).length} ticked).${t.inVersion ? '' : ' This version does not serve it yet; the setting applies once it is added.'}`);
      } catch (err) {
        if (err.status !== 422) throw err;
        req.flash('error', err.message);
      }
      res.redirect(back);
    });
    router.post('/fields/copy', async (req, res) => {
      const [to, from] = await Promise.all([ApiVersion.findByPk(Number(req.body.version) || 0), ApiVersion.findByPk(Number(req.body.from) || 0)]);
      if (!to || !from || to.id === from.id) throw notFound('API version');
      const n = await ctx.fields.copy(from, to, { user: req.user });
      req.flash('success', `Copied ${n} response-field setting${n === 1 ? '' : 's'} from API ${from.name} to ${to.name}.`);
      res.redirect(`${BASE}/fields?version=${to.id}`);
    });

    // Copy every switch of another version into this one.
    router.post('/versions/:id/copy', async (req, res) => {
      const [to, from] = await Promise.all([ApiVersion.findByPk(Number(req.params.id) || 0), ApiVersion.findByPk(Number(req.body.from) || 0)]);
      if (!to || !from || to.id === from.id) throw notFound('API version');
      const changed = await ctx.switches.copy(from, to, { user: req.user });
      versionService.invalidate?.();
      req.flash('success', `Copied the switches of API ${from.name} to ${to.name} (${changed.length} change${changed.length === 1 ? '' : 's'}).`);
      res.redirect(`${BASE}?version=${to.id}`);
    });
  },
};
