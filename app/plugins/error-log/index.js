/**
 * Error Log plugin — writes server errors to daily .log files and shows them in the admin.
 *
 * What is written (one JSON line per error, file logs/error-log/error-YYYY-MM-DD.log):
 *  - every server error (HTTP 500+) of the admin panel and the API, with its reference,
 *    request, user, IP and stack trace (the reference is shown on the error page / API answer);
 *  - optionally client errors (4xx) and "page not found" (404);
 *  - console.error messages of the app and plugins (background jobs, hooks, mail …);
 *  - optionally console.warn messages;
 *  - a crash of the process (uncaught exception / unhandled promise rejection).
 *
 * Files are kept for `retentionDays` (default 180) and then deleted automatically
 * (at start and every 6 hours). Only Super Admin and the roles given the "Error Log"
 * permission (read; delete to remove files) can see them.
 */
import path from 'node:path';
import config from '../../config/index.js';
import requestContext from '../../services/requestContext.js';
import { forbidden, notFound } from '../../services/errors.js';
import { createStore, DAY_RE } from './store.js';

const SUBJECT = 'error-log';
const BASE = '/admin/plugins/error-log';
const LEVELS = { error: 'Error', warning: 'Warning' };
const KINDS = { request: 'Request', console: 'Console', process: 'Process crash', system: 'System' };
const SOURCES = { admin: 'Admin panel', api: 'API', system: 'System / background' };
const PAGE_SIZES = [25, 50, 100, 200];
const RANGES = { 1: 'Today', 2: 'Last 2 days', 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days', 180: 'Last 180 days' };
const SECRET_KEY = /pass|secret|token|key|otp|code|signature|auth|session|cookie|card|cvv|pin/i;
const MAX_MSG = 4000;
const MAX_STACK = 12000;

let store = null;
let consolePatched = false;
let processHooked = false;

const clip = (v, n) => {
  const s = String(v ?? '');
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

/** URL with secret-looking query values hidden. */
function safeUrl(url) {
  const raw = String(url || '');
  const q = raw.indexOf('?');
  if (q < 0) return clip(raw, 500);
  const params = new URLSearchParams(raw.slice(q + 1));
  for (const k of [...params.keys()]) if (SECRET_KEY.test(k)) params.set(k, '[hidden]');
  const qs = params.toString();
  return clip(`${raw.slice(0, q)}${qs ? `?${qs}` : ''}`, 500);
}

/** Text of console arguments (errors keep their stack). */
function describeArgs(args) {
  let stack = null;
  let name = null;
  const parts = args.map((a) => {
    if (a instanceof Error) {
      stack = stack || a.stack || null;
      name = name || a.name || null;
      return a.message;
    }
    if (typeof a === 'string') return a;
    try { return JSON.stringify(a); } catch { return String(a); }
  });
  return { message: clip(parts.join(' '), MAX_MSG), stack: stack ? clip(stack, MAX_STACK) : null, name };
}

/** Who and where, from the request context (when the line was written during a request). */
function contextFields() {
  const rc = requestContext.get();
  if (!rc) return { source: 'system' };
  return {
    source: rc.source || 'system',
    method: rc.request?.method || null,
    path: rc.request?.path ? clip(rc.request.path, 500) : null,
    userId: rc.user?.id ?? null,
    user: rc.user?.email ?? null,
    ip: rc.ip || null,
    requestId: rc.request?.requestId || null,
  };
}

export default {
  name: 'error-log',
  displayName: 'Error Log',
  description: 'Writes server errors, failed background jobs and crashes to daily .log files, keeps them for 180 days, then deletes them automatically. Only Super Admin and the roles you choose can see them.',
  version: '1.0.0',
  icon: '🐞',
  settingsUrl: `${BASE}/settings`,
  nav: [{ label: 'Error Log', url: BASE, iconName: 'bug', perm: ['read', SUBJECT] }],
  defaultConfig: {
    retentionDays: 180,
    logClientErrors: false, // 4xx (except 404)
    logNotFound: false, // 404
    captureConsole: true, // console.error
    captureWarnings: false, // console.warn
    captureCrashes: true, // uncaught exception / unhandled rejection
    maxFileMb: 50,
  },

  register(ctx) {
    ctx.permissionService.registerSubject({ subject: SUBJECT, label: 'Error Log', description: 'View server error log files (delete = remove log files)', actions: ['read', 'delete'] });
  },

  async bootstrap(ctx) {
    const cfg = () => ctx.config();
    const on = () => ctx.enabled();
    store = createStore({
      dir: path.resolve(config.root, process.env.ERROR_LOG_DIR || './logs/error-log'),
      timezone: config.timezone,
      maxFileBytes: () => Math.max(1, Number(cfg().maxFileMb) || 50) * 1024 * 1024,
    });
    ctx.store = store;

    // ── Request errors (from the global error handler) ──
    ctx.hooks.register('error.captured', ({ reference, err, status, message, req }) => {
      if (!on()) return;
      const s = Number(status) || 500;
      if (s < 500) {
        if (s === 404 ? !cfg().logNotFound : !cfg().logClientErrors) return;
      }
      const isApi = String(req?.originalUrl || '').startsWith('/api');
      const user = req?.user || requestContext.get()?.user || null;
      store.write({
        id: reference,
        level: s >= 500 ? 'error' : 'warning',
        kind: 'request',
        status: s,
        // 500s: the real message (the visitor may only see "Internal server error")
        message: clip((s >= 500 ? err?.message || message : message || err?.message) || 'Error', MAX_MSG),
        name: err?.name || null,
        code: err?.code ? String(err.code) : null,
        stack: s >= 500 && err?.stack ? clip(err.stack, MAX_STACK) : null,
        source: isApi ? 'api' : 'admin',
        method: req?.method || null,
        path: safeUrl(req?.originalUrl),
        userId: user?.id ?? null,
        user: user?.email ?? null,
        role: user?.role?.name ?? null,
        apiToken: requestContext.get()?.apiToken?.name ?? null,
        ip: requestContext.get()?.ip || req?.ip || null,
        userAgent: clip(req?.get?.('user-agent') || '', 300) || null,
        requestId: requestContext.get()?.request?.requestId || null,
      });
    }, { plugin: 'error-log', priority: 100 });

    // ── console.error / console.warn of the app and plugins ──
    if (!consolePatched) {
      consolePatched = true;
      const wrap = (method, level, enabled) => {
        const original = console[method].bind(console);
        let busy = false;
        console[method] = (...args) => {
          original(...args);
          if (busy || !store || !on() || !enabled()) return;
          if (args[0] === '[error]') return; // already written by the error handler
          busy = true;
          try {
            const d = describeArgs(args);
            store.write({ level, kind: 'console', ...d, ...contextFields() });
          } finally {
            busy = false;
          }
        };
      };
      wrap('error', 'error', () => cfg().captureConsole !== false);
      wrap('warn', 'warning', () => !!cfg().captureWarnings);
    }

    // ── Process crash (does not change how Node handles it — it still exits) ──
    if (!processHooked) {
      processHooked = true;
      process.on('uncaughtExceptionMonitor', (err, origin) => {
        if (!store || !on() || cfg().captureCrashes === false) return;
        store.writeSync({
          level: 'error', kind: 'process', name: err?.name || null,
          message: clip(`${origin === 'unhandledRejection' ? 'Unhandled promise rejection' : 'Uncaught exception'}: ${err?.message ?? err}`, MAX_MSG),
          stack: err?.stack ? clip(err.stack, MAX_STACK) : null, source: 'system', pid: process.pid,
        });
      });
    }

    // ── Retention: delete files older than retentionDays (at start, then every 6 hours) ──
    const cleanup = async () => {
      const removed = await store.cleanup(cfg().retentionDays);
      if (removed.length) console.log(`[error-log] deleted ${removed.length} log file(s) older than ${cfg().retentionDays} days: ${removed.join(', ')}`);
    };
    ctx.cleanup = cleanup;
    setTimeout(() => cleanup().catch(() => {}), 10_000).unref();
    setInterval(() => cleanup().catch(() => {}), 6 * 3600 * 1000).unref();

    // ── Dashboard: errors of the last 24 hours ──
    ctx.hooks.register('dashboard.widgets', async ({ user }) => {
      if (!on() || !(await ctx.permissionService.can(user, 'read', SUBJECT))) return null;
      const since = Date.now() - 24 * 3600 * 1000;
      const days = [store.dayOf(), store.dayOf(new Date(since))];
      const list = [];
      for (const d of [...new Set(days)]) list.push(...(await store.read(d)));
      const recent = list.filter((e) => e.time && Date.parse(e.time) >= since).sort((a, b) => String(b.time).localeCompare(String(a.time)));
      return { id: 'error-log', partial: 'plugins/error-log/widget', data: { total: recent.length, errors: recent.filter((e) => e.level === 'error').length, rows: recent.slice(0, 6) } };
    }, { plugin: 'error-log' });
  },

  routes(router, ctx) {
    const { permissionService } = ctx;
    const need = (action) => async (req, res, next) => ((await permissionService.can(req.user, action, SUBJECT)) ? next() : next(forbidden()));
    const canManage = async (req, res, next) => ((await permissionService.can(req.user, 'manage', 'plugins')) ? next() : next(forbidden()));
    const audit = (action, meta, entityLabel) => ctx.hooks.emit('audit.event', { action, category: 'plugin', entityType: 'error-log', entityLabel, meta });
    const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);
    const ready = () => { if (!store) throw notFound('Error log'); };

    /** Read the chosen day(s) and apply the filters. */
    async function query(q) {
      const files = await store.files();
      const range = RANGES[q.range] ? Number(q.range) : 0;
      let days;
      if (DAY_RE.test(str(q.day))) days = [str(q.day)];
      else if (range) {
        const from = store.dayOf(new Date(Date.now() - (range - 1) * 86_400_000));
        days = files.map((f) => f.day).filter((d) => d >= from);
      } else days = files.length ? [files[0].day] : [store.dayOf()];
      let rows = [];
      for (const d of days) rows.push(...(await store.read(d)));
      const all = rows.length;
      const counts = { error: 0, warning: 0 };
      rows.forEach((e) => { if (counts[e.level] !== undefined) counts[e.level] += 1; });
      if (LEVELS[q.level]) rows = rows.filter((e) => e.level === q.level);
      if (KINDS[q.kind]) rows = rows.filter((e) => e.kind === q.kind);
      if (SOURCES[q.source]) rows = rows.filter((e) => e.source === q.source);
      if (q.status === '5xx') rows = rows.filter((e) => Number(e.status) >= 500);
      if (q.status === '4xx') rows = rows.filter((e) => Number(e.status) >= 400 && Number(e.status) < 500);
      const text = str(q.q).toLowerCase();
      if (text) {
        rows = rows.filter((e) => [e.id, e.message, e.path, e.user, e.ip, e.name, e.code, e.stack].some((v) => v && String(v).toLowerCase().includes(text)));
      }
      rows.sort((a, b) => (q.sort === 'oldest' ? 1 : -1) * (String(a.time || '').localeCompare(String(b.time || '')) || a.line - b.line));
      return { files, days, rows, all, counts, range };
    }

    router.get('/', need('read'), async (req, res) => {
      ready();
      const q = req.query;
      const { files, days, rows, all, counts, range } = await query(q);
      const pageSize = PAGE_SIZES.includes(Number(q.pageSize)) ? Number(q.pageSize) : 50;
      const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
      const page = Math.min(pageCount, Math.max(1, Number(q.page) || 1));
      const filters = Object.fromEntries(['day', 'range', 'level', 'kind', 'source', 'status', 'q', 'sort'].map((k) => [k, str(q[k])]).filter(([, v]) => v));
      res.render(ctx.view('index'), {
        title: 'Error Log', enabled: ctx.enabled(), cfg: ctx.config(), files, days, range, rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, all, counts,
        filters, LEVELS, KINDS, SOURCES, RANGES, PAGE_SIZES, pageSize, today: store.dayOf(),
        canDelete: await permissionService.can(req.user, 'delete', SUBJECT),
        canManage: await permissionService.can(req.user, 'manage', 'plugins'),
        pagination: { page, pageCount, total: rows.length, pageSize },
        listQueryString: new URLSearchParams({ ...filters, ...(pageSize !== 50 ? { pageSize } : {}) }).toString(),
      });
    });

    router.get('/entry/:day/:line', need('read'), async (req, res) => {
      ready();
      if (!DAY_RE.test(req.params.day)) throw notFound('Error log entry');
      const entry = (await store.read(req.params.day)).find((e) => e.line === Number(req.params.line));
      if (!entry) throw notFound('Error log entry');
      res.render(ctx.view('show'), { title: `Error ${entry.id || ''}`.trim(), e: entry, LEVELS, KINDS, SOURCES, back: str(req.query.back, 1000) });
    });

    // Find an entry by the reference shown on an error page or API answer.
    router.get(['/ref', '/ref/:id'], need('read'), async (req, res) => {
      ready();
      const id = str(req.params.id || req.query.id, 16).toLowerCase();
      if (!/^[0-9a-f]{8}$/.test(id)) { req.flash('error', 'A reference has 8 letters and digits, e.g. 3fa9c21b.'); return res.redirect(BASE); }
      for (const f of (await store.files()).slice(0, 14)) {
        const e = (await store.read(f.day)).find((x) => x.id === id);
        if (e) return res.redirect(`${BASE}/entry/${e.day}/${e.line}`);
      }
      req.flash('error', `No error with reference ${id} in the last 14 days of logs.`);
      res.redirect(BASE);
    });

    router.get('/download/:day', need('read'), async (req, res) => {
      ready();
      if (!DAY_RE.test(req.params.day)) throw notFound('Log file');
      const f = (await store.files()).find((x) => x.day === req.params.day);
      if (!f) throw notFound('Log file');
      audit('error-log.download', { day: f.day }, f.name);
      res.download(f.file, f.name);
    });

    router.post('/delete/:day', need('delete'), async (req, res) => {
      ready();
      if (!DAY_RE.test(req.params.day)) throw notFound('Log file');
      await store.remove(req.params.day);
      audit('error-log.delete', { day: req.params.day }, `error-${req.params.day}.log`);
      req.flash('success', `Deleted the error log of ${req.params.day}.`);
      res.redirect(BASE);
    });

    // ── Settings (plugin managers) ──
    const rolesWithAccess = async () => {
      const { Role, Permission } = ctx.models;
      const roles = await Role.findAll({ order: [['id', 'ASC']] });
      const perms = await Permission.findAll({ where: { subject: SUBJECT } });
      return roles.map((r) => ({
        id: r.id, name: r.name, code: r.code, isSuper: r.code === 'super-admin',
        read: r.code === 'super-admin' || perms.some((p) => p.roleId === r.id && (p.action === 'read' || p.action === 'manage')),
        del: r.code === 'super-admin' || perms.some((p) => p.roleId === r.id && (p.action === 'delete' || p.action === 'manage')),
      }));
    };

    router.get('/settings', canManage, async (req, res) => {
      ready();
      const files = await store.files();
      res.render(ctx.view('settings'), {
        title: 'Error Log settings', cfg: ctx.config(), enabled: ctx.enabled(), roles: await rolesWithAccess(),
        dir: path.relative(config.root, store.dir) || store.dir, fileCount: files.length, totalBytes: files.reduce((n, f) => n + f.size, 0), oldest: files.at(-1)?.day || null,
      });
    });

    router.post('/settings', canManage, async (req, res) => {
      const b = req.body || {};
      const days = Math.min(3650, Math.max(1, Math.round(Number(b.retentionDays) || 180)));
      const mb = Math.min(500, Math.max(1, Math.round(Number(b.maxFileMb) || 50)));
      const next = {
        retentionDays: days, maxFileMb: mb,
        logClientErrors: b.logClientErrors === 'on', logNotFound: b.logNotFound === 'on',
        captureConsole: b.captureConsole === 'on', captureWarnings: b.captureWarnings === 'on', captureCrashes: b.captureCrashes === 'on',
      };
      await ctx.setConfig(next);

      // Who can see / delete the log: write only this plugin's permission rows.
      const { Role, Permission } = ctx.models;
      const want = (key) => new Set([].concat(b[key] ?? []).map(Number).filter(Boolean));
      const read = want('readRoles');
      const del = want('deleteRoles');
      for (const id of del) read.add(id); // delete needs read
      const changes = [];
      for (const role of await Role.findAll()) {
        if (role.code === 'super-admin') continue;
        for (const [action, set] of [['read', read], ['delete', del]]) {
          const has = await Permission.findOne({ where: { roleId: role.id, subject: SUBJECT, action } });
          if (set.has(role.id) && !has) { await Permission.create({ roleId: role.id, subject: SUBJECT, action }); changes.push(`${role.name}: +${action}`); }
          if (!set.has(role.id) && has) { await has.destroy(); changes.push(`${role.name}: -${action}`); }
        }
        permissionService.invalidate(role.id);
      }
      audit('error-log.settings', { ...next, access: changes }, 'Error Log settings');
      const removed = await store.cleanup(days);
      req.flash('success', `Error Log settings saved.${changes.length ? ` Access changed: ${changes.join(', ')}.` : ''}${removed.length ? ` Deleted ${removed.length} file(s) older than ${days} days.` : ''}`);
      res.redirect(`${BASE}/settings`);
    });

    router.post('/cleanup', canManage, async (req, res) => {
      ready();
      const removed = await store.cleanup(ctx.config().retentionDays);
      if (removed.length) audit('error-log.cleanup', { removed }, 'Error Log');
      req.flash('success', removed.length ? `Deleted ${removed.length} file(s) older than ${ctx.config().retentionDays} days.` : `Nothing to delete — every file is newer than ${ctx.config().retentionDays} days.`);
      res.redirect(`${BASE}/settings`);
    });
  },
};
