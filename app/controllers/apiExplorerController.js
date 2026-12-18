/**
 * API Explorer — the admin's "Open REST API" page: pick an endpoint, send it and read the live JSON response.
 *
 *  GET  /admin/api-explorer        page (permission api-explorer:read)
 *  POST /admin/api-explorer/run    { method, path, body?, auth, token?, cartToken?, idempotencyKey? } → { data: result }
 *                                  GET needs api-explorer:read; POST / PUT / PATCH / DELETE also need api-explorer:execute.
 * Roles get these rights in Roles & Permissions → "API Explorer (Open REST API)"; the Super Admin always has them.
 */
import registry from '../models/registry.js';
import versionService from '../services/versionService.js';
import permissionService from '../services/permissionService.js';
import hooks from '../services/hooks.js';
import apiExplorerService, { AUTH_MODES, METHODS } from '../services/apiExplorerService.js';
import { forbidden } from '../services/errors.js';
import { createLimiter } from '../config/security.js';
import { ENDPOINTS, SECTIONS, fullPath } from '../plugins/api-endpoint-management/registry.js';

/** Example JSON body from the registry's body fields ("billing.firstName" → { billing: { firstName } }). */
function exampleBody(e) {
  if (!e.body?.length) return null;
  const blank = { integer: 0, number: 0, boolean: false, object: {}, array: [] };
  const out = {};
  for (const f of e.body) {
    if (!/^[A-Za-z0-9_.]+$/.test(f.name)) continue; // "a / b / c" style descriptions
    const value = f.example !== undefined ? f.example : f.type in blank ? blank[f.type] : '';
    const keys = f.name.split('.');
    let node = out;
    keys.slice(0, -1).forEach((k) => { node = node[k] = node[k] && typeof node[k] === 'object' ? node[k] : {}; });
    node[keys.at(-1)] = value;
  }
  return Object.keys(out).length ? out : null;
}

export const apiExplorerController = {
  // 30 runs a minute per IP: enough to work with, too slow to hammer the API from the admin.
  limiter: createLimiter({ windowMs: 60_000, limit: 30, keyPrefix: 'api-explorer' }),

  async page(req, res) {
    const canExecute = await permissionService.can(req.user, 'execute', 'api-explorer');
    const versions = (await versionService.list()).filter((v) => v.status !== 'inactive');
    const def = versions.find((v) => v.isDefault) || versions[0];
    const version = versions.find((v) => v.name === req.query.version)?.name || def?.name || 'v1';
    const sectionOn = (s) => !s.plugin || Boolean(req.app.locals.plugins?.isEnabled?.(s.plugin));
    const sections = SECTIONS.filter(sectionOn).map((s) => ({
      key: s.key, title: s.title,
      endpoints: ENDPOINTS.filter((e) => e.section === s.key && e.access !== 'webhook').map((e) => ({
        id: e.id, method: e.method, title: e.title, access: e.access,
        template: fullPath(e, '{version}'), body: exampleBody(e),
      })),
    })).filter((s) => s.endpoints.length);
    const content = registry.all().map((s) => ({ name: s.kind === 'singleType' ? s.singularName : s.pluralName, label: s.displayName, kind: s.kind }));
    // Prefill from a link: ?endpoint=<registry id>&version=v1, or ?method=GET&path=/api/v1/…
    const picked = ENDPOINTS.find((e) => e.id === req.query.endpoint) || null;
    const prefill = {
      endpoint: picked?.id || null,
      method: METHODS.includes(String(req.query.method || '').toUpperCase()) ? String(req.query.method).toUpperCase() : null,
      path: typeof req.query.path === 'string' && req.query.path.startsWith('/api') ? req.query.path.slice(0, 2000) : null,
    };
    res.render('api/explorer', {
      title: 'API Explorer',
      crumbs: [{ label: 'Administration' }, { label: 'API Explorer' }],
      pageScripts: ['/js/api-explorer.js'],
      explorer: { versions: versions.map((v) => ({ name: v.name, label: v.label, status: v.status, isDefault: v.isDefault })), version, sections, content, prefill, canExecute, methods: canExecute ? METHODS : ['GET'], authModes: AUTH_MODES, csrf: req.csrfToken },
    });
  },

  async run(req, res) {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const method = String(b.method || 'GET').toUpperCase();
    // Server-side check — the page hides the write methods too, but the URL can be called directly.
    if (method !== 'GET' && !(await permissionService.can(req.user, 'execute', 'api-explorer'))) {
      throw forbidden('Your role may only send GET requests in the API Explorer.');
    }
    const result = await apiExplorerService.run(req.user, { ...b, method });
    hooks.run('audit.event', {
      action: 'api-explorer.run', category: 'api', user: req.user, status: result.ok ? 'success' : 'failure',
      entityType: 'api-endpoint', entityLabel: `${result.request.method} ${result.request.path}`.slice(0, 250),
      meta: { method: result.request.method, path: result.request.path, auth: result.request.auth, status: result.status, durationMs: result.durationMs },
    }).catch(() => {});
    res.json({ data: result });
  },
};

export default apiExplorerController;
