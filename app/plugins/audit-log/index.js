/**
 * Audit Log plugin — records logins, schema changes, content mutations, role
 * changes, API token events, settings changes and (optionally) every mutating
 * HTTP request, with actor, IP, user-agent and a before/after JSON diff.
 *
 * Device tracking: every entry also stores the parsed device (desktop / mobile / tablet / bot / app /
 * API client), browser & version, OS & version, device vendor & model, request method & path,
 * referrer, origin, language, country (from a CDN header) and the source (admin / api / system).
 * All of it can be filtered, and the list shows a device / browser / OS breakdown.
 *
 * Sources: explicit service hooks + permanent Sequelize model hooks
 * (afterCreate / afterUpdate / afterDestroy) for core data models.
 */
import { DataTypes, Model, Op, fn, col } from 'sequelize';
import { likeOp } from '../../config/database.js';
import config from '../../config/index.js';
import requestContext from '../../services/requestContext.js';
import { parseUserAgent } from '../../services/userAgent.js';
import { forbidden, notFound } from '../../services/errors.js';
import dataTransferService from '../../services/dataTransferService.js';
import { defineRegistry, createArchiver, LIVE_DAYS, PERIOD_DAYS } from './archive.js';

let AuditLog;
let AuditLogArchive;
let archiver = null;
const REDACT = /password|secret|token|hash|backup/i;
const MODEL_HOOKED = new Set(['User', 'Role', 'Media', 'MediaFolder']);
const NOISY_USER_FIELDS = new Set(['lastLoginAt', 'failedLoginAttempts', 'lockedUntil', 'updatedAt', 'tokenVersion', 'resetTokenHash', 'resetTokenExpiresAt']);
const CATEGORIES = ['auth', 'content', 'schema', 'user', 'role', 'api', 'media', 'settings', 'plugin', 'security', 'http', 'data', 'commerce', 'contact', 'hotel'];
const PAGE_SIZES = [20, 40, 100, 200];
const DEVICE_TYPES = { desktop: 'Desktop', mobile: 'Mobile', tablet: 'Tablet', tv: 'TV', bot: 'Bot / crawler', 'api-client': 'API client', unknown: 'Unknown' };
const CLIENT_TYPES = { browser: 'Web browser', app: 'Mobile app', 'api-client': 'API client / tool', bot: 'Bot', unknown: 'Unknown' };
const SOURCES = { admin: 'Admin panel', api: 'API', system: 'System / background', seed: 'Seeder' };
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
/** Columns offered as dropdown filters (values come from the log itself). */
const FACETS = ['action', 'entityType', 'userEmail', 'deviceType', 'clientType', 'browser', 'os', 'deviceVendor', 'country', 'source', 'method', 'apiTokenName', 'language'];

/** Columns of an audit entry — the live table and every archive table share them. */
export const auditAttributes = () => ({
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  action: { type: DataTypes.STRING(120), allowNull: false },
  category: { type: DataTypes.STRING(40), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'success' },
  entityType: { type: DataTypes.STRING(150), allowNull: true },
  entityId: { type: DataTypes.STRING(64), allowNull: true },
  entityLabel: { type: DataTypes.STRING(300), allowNull: true },
  userId: { type: DataTypes.INTEGER, allowNull: true },
  userEmail: { type: DataTypes.STRING(190), allowNull: true },
  apiTokenId: { type: DataTypes.INTEGER, allowNull: true },
  apiTokenName: { type: DataTypes.STRING(150), allowNull: true },
  ip: { type: DataTypes.STRING(64), allowNull: true },
  userAgent: { type: DataTypes.STRING(300), allowNull: true },
  // ── Device & browser (parsed from the user-agent + client hints) ──
  deviceType: { type: DataTypes.STRING(20), allowNull: true },
  deviceVendor: { type: DataTypes.STRING(60), allowNull: true },
  deviceModel: { type: DataTypes.STRING(80), allowNull: true },
  clientType: { type: DataTypes.STRING(20), allowNull: true },
  browser: { type: DataTypes.STRING(60), allowNull: true },
  browserVersion: { type: DataTypes.STRING(30), allowNull: true },
  os: { type: DataTypes.STRING(40), allowNull: true },
  osVersion: { type: DataTypes.STRING(30), allowNull: true },
  isBot: { type: DataTypes.BOOLEAN, allowNull: true },
  // ── Request ──
  source: { type: DataTypes.STRING(20), allowNull: true },
  method: { type: DataTypes.STRING(10), allowNull: true },
  path: { type: DataTypes.STRING(300), allowNull: true },
  referer: { type: DataTypes.STRING(500), allowNull: true },
  origin: { type: DataTypes.STRING(200), allowNull: true },
  language: { type: DataTypes.STRING(20), allowNull: true },
  country: { type: DataTypes.STRING(4), allowNull: true },
  client: { type: DataTypes.JSON, allowNull: true }, // engine, client hints, host, protocol, time zone, app version, request id
  before: { type: DataTypes.JSON, allowNull: true },
  after: { type: DataTypes.JSON, allowNull: true },
  diff: { type: DataTypes.JSON, allowNull: true },
  meta: { type: DataTypes.JSON, allowNull: true },
});
export const AUDIT_INDEXES = [{ fields: ['created_at'] }, { fields: ['category'] }, { fields: ['user_id'] }, { fields: ['entity_type', 'entity_id'] }, { fields: ['device_type'] }, { fields: ['browser'] }, { fields: ['os'] }, { fields: ['ip'] }];

function defineModel(sequelize) {
  class AuditLogModel extends Model {}
  AuditLogModel.init(
    auditAttributes(),
    {
      sequelize,
      modelName: 'AuditLog',
      tableName: 'audit_logs',
      updatedAt: false,
      indexes: AUDIT_INDEXES,
    },
  );
  return AuditLogModel;
}

/** Deep-redact secrets and cap size. */
function sanitize(value, depth = 0) {
  if (value === null || value === undefined) return value ?? null;
  if (depth > 6) return '[…]';
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => sanitize(v, depth + 1));
  if (typeof value === 'object') {
    if (typeof value.get === 'function' && value.dataValues) return sanitize(value.get({ plain: true }), depth);
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = REDACT.test(k) ? '[redacted]' : sanitize(v, depth + 1);
    return out;
  }
  if (typeof value === 'string' && value.length > 5000) return `${value.slice(0, 5000)}…`;
  return value;
}

/** Device / browser / request columns for one entry. */
export function deviceColumns(userAgent, req = {}) {
  const d = parseUserAgent(userAgent, req.hints || {});
  const lang = req.language ? String(req.language).split(',')[0].split(';')[0].trim().slice(0, 20) || null : null;
  return {
    deviceType: d.deviceType, deviceVendor: d.deviceVendor, deviceModel: d.deviceModel, clientType: d.clientType,
    browser: d.browser, browserVersion: d.browserVersion, os: d.os, osVersion: d.osVersion, isBot: d.isBot,
    method: req.method || null, path: req.path || null, referer: req.referer || null, origin: req.origin || null, language: lang, country: req.country || null,
    client: {
      engine: d.engine, host: req.host || null, protocol: req.protocol || null, timezone: req.timezone || null, appVersion: req.appVersion || null, requestId: req.requestId || null,
      hints: req.hints && Object.values(req.hints).some(Boolean) ? req.hints : null, acceptLanguage: req.language || null,
    },
  };
}

/** Shallow field diff: { field: { from, to } }. */
export function diffObjects(before, after) {
  const a = before && typeof before === 'object' ? before : {};
  const b = after && typeof after === 'object' ? after : {};
  const diff = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (JSON.stringify(a[key] ?? null) !== JSON.stringify(b[key] ?? null)) diff[key] = { from: a[key] ?? null, to: b[key] ?? null };
  }
  return Object.keys(diff).length ? diff : null;
}

export default {
  name: 'audit-log',
  displayName: 'Audit Log',
  description: 'Tracks every login, schema change, content mutation, role change and API token event with before/after diffs — plus the device, browser, OS and request details behind each one, with filters for all of them.',
  version: '1.1.0',
  icon: '🧾',
  settingsUrl: '/admin/plugins/audit-log/settings',
  nav: [{ label: 'Audit Log', url: '/admin/plugins/audit-log', icon: '🧾', perm: ['read', 'audit'] }],
  // Entries are never deleted: after 180 days they move to an archive table (one per 180-day period).
  defaultConfig: { logHttpRequests: false, logModelChanges: true, trackDevices: true },

  register(ctx) {
    AuditLog = defineModel(ctx.sequelize);
    AuditLogArchive = defineRegistry(ctx.sequelize);
    ctx.models.AuditLog = AuditLog;
    ctx.models.AuditLogArchive = AuditLogArchive;
    ctx.permissionService.registerSubject({ subject: 'audit', label: 'Audit Log', description: 'View audit trail', actions: ['read'] });
  },

  async bootstrap(ctx) {
    const { hooks, sequelize, registry } = ctx;

    /** Persist an audit entry (never throws). */
    const record = async (entry) => {
      if (!entry || !ctx.enabled()) return;
      try {
        const rc = requestContext.get() || {};
        const before = sanitize(entry.before);
        const after = sanitize(entry.after);
        await AuditLog.create({
          action: entry.action,
          category: entry.category,
          status: entry.status || 'success',
          entityType: entry.entityType || null,
          entityId: entry.entityId !== undefined && entry.entityId !== null ? String(entry.entityId) : null,
          entityLabel: entry.entityLabel ? String(entry.entityLabel).slice(0, 300) : null,
          userId: entry.user?.id ?? rc.user?.id ?? null,
          userEmail: entry.user?.email ?? rc.user?.email ?? entry.email ?? null,
          apiTokenId: rc.apiToken?.id ?? null,
          apiTokenName: rc.apiToken?.name ?? null,
          ip: entry.ip ?? rc.ip ?? null,
          userAgent: String(entry.userAgent ?? rc.userAgent ?? '').slice(0, 300) || null,
          ...(ctx.config().trackDevices === false ? {} : deviceColumns(entry.userAgent ?? rc.userAgent, rc.request || {})),
          source: rc.source || 'system',
          before,
          after,
          diff: entry.diff ?? diffObjects(before, after),
          meta: sanitize(entry.meta) || null,
        }, { hooks: false });
      } catch (err) {
        console.error('[audit-log] failed to record entry:', err.message);
      }
    };
    ctx.record = record;
    const on = (name, fn) => hooks.register(name, (p) => record(fn(p)), { plugin: 'audit-log', priority: 100 });

    // ── Auth ──
    on('auth.sessionStarted', ({ user, ip, userAgent, remember }) => ({ action: 'auth.login', category: 'auth', user, ip, userAgent, entityType: 'user', entityId: user.id, entityLabel: user.email, meta: remember ? { remember: true } : undefined }));
    on('auth.loginFailed', ({ user, email, reason, ip, userAgent, channel }) => ({ action: 'auth.login-failed', category: 'auth', status: 'failure', user: user ? { id: user.id, email: user.email } : null, email, ip, userAgent, entityType: 'user', entityId: user?.id, entityLabel: email, meta: { reason, channel } }));
    on('auth.logout', ({ user, ip, userAgent }) => ({ action: 'auth.logout', category: 'auth', user, ip, userAgent, entityType: 'user', entityId: user.id, entityLabel: user.email }));
    on('auth.passwordResetRequested', ({ user, byAdmin, channel, ip, userAgent, expiresAt }) => ({ action: byAdmin ? 'auth.password-reset-sent-by-admin' : 'auth.password-reset-requested', category: 'auth', user: byAdmin || user, ip, userAgent, entityType: 'user', entityId: user.id, entityLabel: user.email, meta: { channel, expiresAt } }));
    on('auth.passwordResetThrottled', ({ user, channel, ip, userAgent }) => ({ action: 'auth.password-reset-throttled', category: 'security', status: 'failure', user, ip, userAgent, entityType: 'user', entityId: user.id, entityLabel: user.email, meta: { channel } }));
    on('auth.passwordResetCancelled', ({ user, actor }) => ({ action: 'auth.password-reset-cancelled', category: 'auth', user: actor, entityType: 'user', entityId: user.id, entityLabel: user.email }));
    on('auth.passwordChangeRequired', ({ user, on: required, actor }) => (actor ? { action: required ? 'user.password-change-required' : 'user.password-change-not-required', category: 'security', user: actor, entityType: 'user', entityId: user.id, entityLabel: user.email } : null));
    on('auth.passwordReset', ({ user, channel, ip, userAgent }) => ({ action: 'auth.password-reset', category: 'auth', user, ip, userAgent, entityType: 'user', entityId: user.id, entityLabel: user.email, meta: { channel } }));
    on('password.changed', ({ user }) => ({ action: 'user.password-changed', category: 'security', entityType: 'user', entityId: user.id, entityLabel: user.email }));
    on('password.lockout', ({ user, until }) => ({ action: 'security.account-locked', category: 'security', status: 'failure', entityType: 'user', entityId: user.id, entityLabel: user.email, meta: { until } }));
    on('mfa.event', ({ action, user, actor }) => ({ action: `mfa.${action}`, category: 'security', status: action === 'verify-failed' ? 'failure' : 'success', user: actor || user, entityType: 'user', entityId: user.id, entityLabel: user.email }));

    // ── Users & roles ──
    on('user.created', ({ user, actor }) => ({ action: 'user.create', category: 'user', user: actor, entityType: 'user', entityId: user.id, entityLabel: user.email, after: user }));
    on('user.registered', ({ user, channel }) => ({ action: 'user.register', category: 'user', user, entityType: 'user', entityId: user.id, entityLabel: user.email, meta: { channel } }));
    on('user.avatarChanged', ({ user, actor, media }) => ({ action: media ? 'user.avatar-update' : 'user.avatar-remove', category: 'user', user: actor, entityType: 'user', entityId: user.id, entityLabel: user.email, after: media }));
    on('user.deleted', ({ user, actor }) => ({ action: 'user.delete', category: 'user', user: actor, entityType: 'user', entityId: user.id, entityLabel: user.email, before: user }));
    on('user.roleChanged', ({ user, from, to, actor }) => ({ action: 'user.role-change', category: 'role', user: actor, entityType: 'user', entityId: user.id, entityLabel: user.email, before: { roleId: from }, after: { roleId: to } }));
    on('role.changed', ({ action, role, before, after, actor }) => ({ action: `role.${action}`, category: 'role', user: actor, entityType: 'role', entityId: role.id, entityLabel: role.name, before, after }));

    // ── Schema & content ──
    on('schema.changed', ({ action, kind, uid, before, after, user }) => ({ action: `schema.${kind}.${action}`, category: 'schema', user, entityType: kind, entityId: uid, entityLabel: after?.displayName || before?.displayName || uid, before: before?.attributes ?? before, after: after?.attributes ?? after }));
    const contentEntry = (verb) => ({ uid, id, before, after, user, meta }) => {
      const schema = registry.getSchema(uid);
      const label = schema ? (after?.data || before?.data)?.[ctx.entryService.displayField(schema)] : null;
      return { action: `content.${verb}`, category: 'content', user, entityType: uid, entityId: id, entityLabel: label || `#${id}`, before: before?.data, after: after?.data, meta };
    };
    on('entry.afterCreate', contentEntry('create'));
    on('entry.afterUpdate', contentEntry('update'));
    on('entry.afterTrash', contentEntry('trash'));
    on('entry.afterFeature', (p) => ({ ...contentEntry(p.meta?.featured ? 'feature' : 'unfeature')(p), meta: { ...p.meta } }));
    on('entry.afterRestore', contentEntry('restore'));
    on('entry.afterDelete', contentEntry('delete'));
    on('entry.afterPublish', contentEntry('publish'));
    on('entry.afterUnpublish', contentEntry('unpublish'));
    on('entry.afterSchedule', (p) => ({ ...contentEntry('schedule')(p), meta: { ...p.meta } }));
    on('entry.afterUnschedule', contentEntry('unschedule'));
    on('entry.scheduleFailed', (p) => ({ ...contentEntry('schedule-missed')(p), status: 'failure' }));

    // ── API ──
    on('api.token', ({ action, token, user }) => ({ action: `api.token.${action}`, category: 'api', user, entityType: 'api-token', entityId: token.id, entityLabel: token.name, after: token }));
    on('api.token.denied', ({ token, ip }) => ({ action: 'api.token.ip-denied', category: 'security', status: 'failure', ip, entityType: 'api-token', entityId: token.id, entityLabel: token.name }));
    on('api.version', ({ action, before, version, user }) => ({ action: `api.version.${action}`, category: 'api', user, entityType: 'api-version', entityId: version?.id ?? before?.id, entityLabel: version?.name ?? before?.name, before, after: version }));

    // ── Settings / plugins / media ──
    on('settings.changed', ({ before, after, user }) => ({ action: 'settings.update', category: 'settings', user, entityType: 'settings', before: Object.fromEntries(Object.keys(after).map((k) => [k, before[k]])), after }));
    on('theme.changed', ({ before, after, user }) => ({ action: 'settings.theme-update', category: 'settings', user, entityType: 'theme', before, after }));
    on('plugin.toggled', ({ name, enabled, user }) => ({ action: `plugin.${enabled ? 'enable' : 'disable'}`, category: 'plugin', user, entityType: 'plugin', entityId: name, entityLabel: name }));
    on('plugin.configured', ({ name, before, after }) => ({ action: 'plugin.configure', category: 'plugin', entityType: 'plugin', entityId: name, entityLabel: name, before, after }));
    on('media.uploaded', ({ files, user }) => ({ action: 'media.upload', category: 'media', user, entityType: 'media', entityLabel: files.map((f) => f.name).join(', ').slice(0, 300), after: files }));

    // ── Activity from other plugins (e.g. WooCommerce orders, customers, coupons) ──
    // Any plugin can call hooks.run('audit.event', { action, category, user, entityType, entityId, entityLabel, before, after, meta, status }).
    hooks.register('audit.event', (p) => record({
      ...p,
      category: CATEGORIES.includes(p.category) ? p.category : 'plugin',
      action: String(p.action || 'plugin.event').slice(0, 120),
    }), { plugin: 'audit-log', priority: 100 });

    // ── HTTP mutations (denied always, others when enabled) ──
    hooks.register('http.mutation', (p) => {
      const denied = p.status === 401 || p.status === 403;
      if (!denied && !ctx.config().logHttpRequests) return;
      return record({ action: denied ? 'http.denied' : 'http.request', category: denied ? 'security' : 'http', status: p.status >= 400 ? 'failure' : 'success', user: p.user, ip: p.ip, userAgent: p.userAgent, entityType: 'route', entityLabel: `${p.method} ${p.path}`, meta: { status: p.status, durationMs: p.durationMs, apiToken: p.apiToken } });
    }, { plugin: 'audit-log', priority: 100 });

    // ── Generic model hooks (core data models not covered by explicit events) ──
    const modelName = (m) => m?.constructor?.name;
    sequelize.addHook('afterCreate', (instance) => {
      if (!ctx.config().logModelChanges || !MODEL_HOOKED.has(modelName(instance)) || modelName(instance) === 'User') return;
      return record({ action: `data.${modelName(instance).toLowerCase()}.create`, category: modelName(instance).startsWith('Media') ? 'media' : 'data', entityType: modelName(instance), entityId: instance.id, entityLabel: instance.name || instance.email, after: instance.get({ plain: true }) });
    });
    sequelize.addHook('afterUpdate', (instance) => {
      const name = modelName(instance);
      if (!ctx.config().logModelChanges || !MODEL_HOOKED.has(name)) return;
      const changed = (instance.changed() || []).filter((f) => !(name === 'User' && NOISY_USER_FIELDS.has(f)) && f !== 'updatedAt');
      if (!changed.length) return;
      const before = Object.fromEntries(changed.map((f) => [f, instance.previous(f)]));
      const after = Object.fromEntries(changed.map((f) => [f, instance.get(f)]));
      return record({ action: `data.${name.toLowerCase()}.update`, category: name.startsWith('Media') ? 'media' : name === 'User' ? 'user' : 'data', entityType: name, entityId: instance.id, entityLabel: instance.name || instance.email, before, after });
    });
    sequelize.addHook('afterDestroy', (instance) => {
      const name = modelName(instance);
      if (!ctx.config().logModelChanges || !MODEL_HOOKED.has(name) || name === 'User') return;
      return record({ action: `data.${name.toLowerCase()}.delete`, category: name.startsWith('Media') ? 'media' : 'data', entityType: name, entityId: instance.id, entityLabel: instance.name || instance.email, before: instance.get({ plain: true }) });
    });

    // ── Archive: the list keeps the last 180 days; older entries move to archive tables (never deleted) ──
    archiver = createArchiver({ sequelize, AuditLog, Registry: AuditLogArchive, attributes: auditAttributes, indexes: AUDIT_INDEXES });
    ctx.archiver = archiver;
    const archive = () => archiver.run().catch((err) => console.error('[audit-log] archive failed:', err.message));
    setTimeout(archive, 8_000).unref();

    // ── Backfill device / browser columns of older entries from their stored user-agent ──
    const backfill = async () => {
      for (let round = 0; round < 200; round += 1) {
        const rows = await AuditLog.findAll({ where: { deviceType: null }, order: [['id', 'DESC']], limit: 500 });
        if (!rows.length) return;
        for (const r of rows) {
          const cols = r.userAgent ? deviceColumns(r.userAgent) : { deviceType: 'unknown', clientType: 'unknown' };
          delete cols.method; delete cols.path; delete cols.referer; delete cols.origin; delete cols.language; delete cols.country;
          await AuditLog.update({ ...cols, source: r.source || (String(r.entityLabel || '').includes(' /api/') ? 'api' : null) }, { where: { id: r.id }, hooks: false });
        }
      }
    };
    setTimeout(() => backfill().catch((err) => console.error('[audit-log] backfill:', err.message)), 4_000).unref();
    if (config.jobsEnabled) setInterval(archive, 6 * 3600 * 1000).unref();

    hooks.register('dashboard.widgets', async ({ user }) => {
      if (!ctx.enabled() || !(await ctx.permissionService.can(user, 'read', 'audit'))) return null;
      const rows = await AuditLog.findAll({ order: [['createdAt', 'DESC']], limit: 8 });
      return { id: 'audit', partial: 'plugins/audit-log/widget', data: { rows } };
    }, { plugin: 'audit-log' });
  },

  routes(router, ctx) {
    const { permissionService } = ctx;
    const canRead = async (req, res, next) => ((await permissionService.can(req.user, 'read', 'audit')) ? next() : next(forbidden()));
    const canManage = async (req, res, next) => ((await permissionService.can(req.user, 'manage', 'plugins')) ? next() : next(forbidden()));

    const str = (v, max = 100) => String(v ?? '').trim().slice(0, max);
    const many = (v) => [].concat(v ?? []).flatMap((x) => String(x).split(',')).map((x) => x.trim()).filter(Boolean).slice(0, 30);

    /** Every filter of the list, CSV export and breakdown. */
    function buildWhere(q) {
      const L = likeOp();
      const and = [];
      const like = (v) => ({ [L]: `%${str(v)}%` });
      // Free-text search over the main columns
      if (str(q.q)) {
        const t = like(q.q);
        and.push({ [Op.or]: [{ action: t }, { entityLabel: t }, { entityType: t }, { userEmail: t }, { ip: t }, { path: t }, { browser: t }, { os: t }, { deviceModel: t }, { apiTokenName: t }] });
      }
      // Event
      const cats = many(q.category).filter((c) => CATEGORIES.includes(c));
      if (cats.length) and.push({ category: { [Op.in]: cats } });
      if (q.status === 'success' || q.status === 'failure') and.push({ status: q.status });
      if (str(q.action)) and.push({ action: q.actionExact ? str(q.action) : like(q.action) });
      if (str(q.entityType)) and.push({ entityType: str(q.entityType) });
      if (str(q.entity)) and.push({ entityLabel: like(q.entity) });
      if (str(q.entityId)) and.push({ entityId: str(q.entityId, 64) });
      // Actor
      if (str(q.user)) and.push({ userEmail: like(q.user) });
      if (q.actor === 'user') and.push({ [Op.or]: [{ userId: { [Op.ne]: null } }, { userEmail: { [Op.ne]: null } }] });
      if (q.actor === 'token') and.push({ apiTokenName: { [Op.ne]: null } });
      if (q.actor === 'system') and.push({ userId: null }, { userEmail: null }, { apiTokenName: null });
      if (str(q.apiToken)) and.push({ apiTokenName: str(q.apiToken, 150) });
      // Device & browser
      const dt = many(q.deviceType).filter((d) => DEVICE_TYPES[d]);
      if (dt.length) and.push({ deviceType: { [Op.in]: dt } });
      const ct = many(q.clientType).filter((d) => CLIENT_TYPES[d]);
      if (ct.length) and.push({ clientType: { [Op.in]: ct } });
      for (const k of ['browser', 'os', 'deviceVendor']) {
        const vals = many(q[k]);
        if (vals.length) and.push({ [k]: { [Op.in]: vals } });
      }
      if (str(q.deviceModel)) and.push({ deviceModel: like(q.deviceModel) });
      if (q.bot === 'yes') and.push({ isBot: true });
      if (q.bot === 'no') and.push({ [Op.or]: [{ isBot: false }, { isBot: null }] });
      // Network & request
      if (str(q.ip)) and.push({ ip: q.ipExact ? str(q.ip, 64) : { [L]: `${str(q.ip, 64)}%` } });
      if (str(q.country)) and.push({ country: str(q.country, 4).toUpperCase() });
      if (str(q.language)) and.push({ language: like(q.language) });
      const src = many(q.source).filter((x) => SOURCES[x]);
      if (src.length) and.push({ source: { [Op.in]: src } });
      const meth = many(q.method).map((m) => m.toUpperCase()).filter((m) => METHODS.includes(m));
      if (meth.length) and.push({ method: { [Op.in]: meth } });
      if (str(q.path)) and.push({ path: like(q.path) });
      if (str(q.referer)) and.push({ referer: like(q.referer) });
      // Time (date or date-time; "to" date-only = end of that day)
      const range = {};
      const fromD = q.from && !Number.isNaN(Date.parse(q.from)) ? new Date(q.from) : null;
      const toD = q.to && !Number.isNaN(Date.parse(q.to)) ? new Date(String(q.to).length <= 10 ? `${q.to}T23:59:59.999` : q.to) : null;
      if (fromD) range[Op.gte] = fromD;
      if (toD) range[Op.lte] = toD;
      if (q.period && !fromD && !toD) {
        const hours = { '1h': 1, '24h': 24, '7d': 168, '30d': 720, '90d': 2160 }[q.period];
        if (hours) range[Op.gte] = new Date(Date.now() - hours * 3600_000);
      }
      if (Object.getOwnPropertySymbols(range).length) and.push({ createdAt: range });
      return and.length ? { [Op.and]: and } : {};
    }

    /** Distinct values + counts of a column (for dropdowns and the breakdown). */
    async function facet(field, where = {}, limit = 50, M = AuditLog) {
      const column = M.rawAttributes[field]?.field || field;
      const rows = await M.findAll({
        where: { [Op.and]: [where, { [field]: { [Op.ne]: null } }] },
        attributes: [[col(column), 'v'], [fn('COUNT', col('id')), 'n']],
        group: [col(column)], groupKey: field,
        order: [[ctx.sequelize.literal('n'), 'DESC']], limit, raw: true,
      });
      return rows.map((r) => ({ value: r.v, count: Number(r.n) })).filter((r) => r.value !== null && r.value !== '');
    }
    const optionsCache = new Map(); // '' = live table, stamp = archive table
    async function filterOptions(M = AuditLog, key = '') {
      const hit = optionsCache.get(key);
      if (hit && Date.now() - hit.at < 60_000) return hit.data;
      const data = {};
      for (const f of FACETS) data[f] = (await facet(f, {}, f === 'action' || f === 'userEmail' ? 200 : 100, M)).map((x) => x.value).sort((a, b) => String(a).localeCompare(String(b)));
      optionsCache.set(key, { at: Date.now(), data });
      return data;
    }
    /** ?archive=YYYYMMDD → that archive table (read-only), else the live table. */
    async function source(q) {
      const stamp = /^\d{8}$/.test(String(q.archive || '')) ? String(q.archive) : null;
      const M = stamp && archiver ? await archiver.modelFor(stamp) : null;
      if (stamp && !M) throw notFound('Audit archive');
      return { M: M || AuditLog, stamp: M ? stamp : null };
    }

    const FILTER_KEYS = ['archive', 'q', 'category', 'status', 'action', 'actionExact', 'entityType', 'entity', 'entityId', 'user', 'actor', 'apiToken', 'deviceType', 'clientType', 'browser', 'os', 'deviceVendor', 'deviceModel', 'bot', 'ip', 'ipExact', 'country', 'language', 'source', 'method', 'path', 'referer', 'from', 'to', 'period'];
    const activeFilters = (q) => Object.fromEntries(FILTER_KEYS.map((k) => [k, many(q[k]).join(',')]).filter(([, v]) => v));

    router.get('/', canRead, async (req, res) => {
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = PAGE_SIZES.includes(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 40;
      const sort = req.query.sort === 'oldest' ? 'ASC' : 'DESC';
      const { M, stamp } = await source(req.query);
      const where = buildWhere(req.query);
      const { rows, count } = await M.findAndCountAll({ where, order: [['createdAt', sort]], limit: pageSize, offset: (page - 1) * pageSize });
      const breakdown = {};
      for (const f of ['deviceType', 'browser', 'os', 'clientType', 'country']) breakdown[f] = await facet(f, where, 6, M);
      const filters = activeFilters(req.query);
      const archives = await AuditLogArchive.findAll({ order: [['periodStart', 'DESC']] });
      res.render(ctx.view('index'), {
        title: stamp ? 'Audit Log archive' : 'Audit Log', rows, categories: CATEGORIES, filters, query: req.query, enabled: ctx.enabled(),
        archives, archive: stamp ? archives.find((a) => a.stamp === stamp) : null, LIVE_DAYS, PERIOD_DAYS,
        options: await filterOptions(M, stamp || ''), breakdown, DEVICE_TYPES, CLIENT_TYPES, SOURCES, METHODS, PAGE_SIZES, pageSize, sort: sort === 'ASC' ? 'oldest' : 'newest',
        pagination: { page, pageCount: Math.max(1, Math.ceil(count / pageSize)), total: count, pageSize },
        listQueryString: new URLSearchParams({ ...filters, ...(pageSize !== 40 ? { pageSize } : {}), ...(sort === 'ASC' ? { sort: 'oldest' } : {}) }).toString(),
      });
    });

    // Export in every format (Import / Export). Audit entries are never imported.
    const EXPORT_COLS = [
      ['time', 'Time'], ['action', 'Action'], ['category', 'Category'], ['status', 'Status'], ['user', 'User'], ['api_token', 'API token'],
      ['entity_type', 'Entity type'], ['entity_id', 'Entity ID'], ['entity', 'Entity'], ['source', 'Source'], ['device_type', 'Device'],
      ['device_vendor', 'Vendor'], ['device_model', 'Model'], ['client_type', 'Client'], ['browser', 'Browser'], ['browser_version', 'Browser version'],
      ['os', 'OS'], ['os_version', 'OS version'], ['bot', 'Bot'], ['ip', 'IP'], ['country', 'Country'], ['language', 'Language'],
      ['method', 'Method'], ['path', 'Path'], ['referer', 'Referer'], ['origin', 'Origin'], ['user_agent', 'User agent'], ['changes', 'Changes'],
    ].map(([key, label]) => ({ key, label }));
    dataTransferService.register({
      key: 'audit-log',
      label: 'Audit Log',
      group: 'Administration',
      url: '/admin/plugins/audit-log',
      description: 'Every recorded event with device, browser and request details (the list’s filters are kept). Export only.',
      enabled: () => ctx.enabled(),
      canExport: (user) => permissionService.can(user, 'read', 'audit'),
      canImport: async () => false,
      columns: () => EXPORT_COLS,
      pdfColumns: () => ['time', 'action', 'status', 'user', 'entity', 'device_type', 'browser', 'os', 'ip', 'country'].map((k) => EXPORT_COLS.find((c) => c.key === k)),
      subtitle: ({ query }) => {
        const f = activeFilters(query);
        const parts = Object.entries(f).map(([k, v]) => `${k}: ${v}`);
        return parts.length ? `Filters — ${parts.join(' · ')}`.slice(0, 300) : 'All events';
      },
      async rows({ query = {}, limit }) {
        const { M } = await source(query);
        const rows = await M.findAll({ where: buildWhere(query), order: [['createdAt', query.sort === 'oldest' ? 'ASC' : 'DESC']], limit });
        return rows.map((r) => ({
          time: r.createdAt, action: r.action, category: r.category, status: r.status, user: r.userEmail, api_token: r.apiTokenName,
          entity_type: r.entityType, entity_id: r.entityId, entity: r.entityLabel, source: r.source, device_type: r.deviceType,
          device_vendor: r.deviceVendor, device_model: r.deviceModel, client_type: r.clientType, browser: r.browser, browser_version: r.browserVersion,
          os: r.os, os_version: r.osVersion, bot: r.isBot ? 'yes' : 'no', ip: r.ip, country: r.country, language: r.language,
          method: r.method, path: r.path, referer: r.referer, origin: r.origin, user_agent: r.userAgent, changes: r.diff ?? null,
        }));
      },
    });

    router.get('/export.csv', canRead, async (req, res) => {
      const { M, stamp } = await source(req.query);
      const rows = await M.findAll({ where: buildWhere(req.query), order: [['createdAt', req.query.sort === 'oldest' ? 'ASC' : 'DESC']], limit: 50_000 });
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const cols = ['time', 'action', 'category', 'status', 'user', 'api_token', 'entity_type', 'entity_id', 'entity', 'source', 'device_type', 'device_vendor', 'device_model', 'client_type', 'browser', 'browser_version', 'os', 'os_version', 'bot', 'ip', 'country', 'language', 'method', 'path', 'referer', 'origin', 'user_agent'];
      const lines = [cols.join(',')];
      for (const r of rows) {
        lines.push([r.createdAt.toISOString(), r.action, r.category, r.status, r.userEmail, r.apiTokenName, r.entityType, r.entityId, r.entityLabel, r.source, r.deviceType, r.deviceVendor, r.deviceModel, r.clientType, r.browser, r.browserVersion, r.os, r.osVersion, r.isBot ? 'yes' : 'no', r.ip, r.country, r.language, r.method, r.path, r.referer, r.origin, r.userAgent].map(esc).join(','));
      }
      res.set('Content-Disposition', `attachment; filename="audit-log-${stamp ? `archive-${stamp}` : new Date().toISOString().slice(0, 10)}.csv"`);
      res.type('text/csv').send(lines.join('\n'));
    });

    router.get('/settings', canManage, async (req, res) => {
      res.render(ctx.view('settings'), { title: 'Audit Log settings', cfg: ctx.config(), enabled: ctx.enabled(), LIVE_DAYS, PERIOD_DAYS, archives: await AuditLogArchive.findAll({ order: [['periodStart', 'DESC']] }) });
    });

    router.post('/settings', canManage, async (req, res) => {
      await ctx.setConfig({
        logHttpRequests: req.body.logHttpRequests === 'on',
        logModelChanges: req.body.logModelChanges === 'on',
        trackDevices: req.body.trackDevices === 'on',
      });
      req.flash('success', 'Audit log settings saved.');
      res.redirect('/admin/plugins/audit-log/settings');
    });

    // Move entries older than 180 days to the archive now (it also runs every 6 hours).
    router.post('/archive/run', canManage, async (req, res) => {
      const r = archiver ? await archiver.run() : { moved: 0 };
      req.flash('success', r.skipped ? 'The archive is already running — try again in a minute.' : r.moved ? `${r.moved} entr${r.moved === 1 ? 'y' : 'ies'} moved to ${r.tables.join(', ')}.` : `Nothing to archive — every entry is from the last ${LIVE_DAYS} days.`);
      res.redirect('/admin/plugins/audit-log/settings');
    });

    router.get('/:id', canRead, async (req, res) => {
      const { M, stamp } = await source(req.query);
      const row = await M.findByPk(req.params.id);
      if (!row) throw notFound('Audit entry');
      res.render(ctx.view('show'), { title: `Audit · ${row.action}`, row, archive: stamp });
    });
  },
};
