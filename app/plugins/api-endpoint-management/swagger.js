/**
 * Swagger UI for the REST API — the OpenAPI 3 spec is built live from the endpoint registry and the
 * switches of the chosen API version (docs.js → openApi), so it always matches what the server answers.
 *
 *   Admin (Super Admin):  /admin/plugins/api-endpoint-management/swagger?version=<id>&edition=full|frontend
 *   Public (optional):    /api/docs  — the frontend edition of the default version.
 *                         On by default in Development only; API_DOCS_PUBLIC=true|false overrides.
 *
 * The page has no inline script (the admin CSP allows scripts from 'self' only): settings travel in data-*
 * attributes and /swagger-init.js starts the UI. "Try it out" calls this same server (servers[0] = the origin
 * the page was opened on), so CORS and CSP need no exceptions.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import express from 'express';
import { ApiVersion } from '../../models/index.js';
import { buildModel, openApi } from './docs.js';

const require = createRequire(import.meta.url);
/** Folder of the swagger-ui-dist package (null when it is not installed). */
export const SWAGGER_DIR = (() => { try { return path.dirname(require.resolve('swagger-ui-dist/package.json')); } catch { return null; } })();

const EDITIONS = ['full', 'frontend'];

/** The default API version, or the one asked for (by id or name, e.g. "v1"). */
export async function pickApiVersion(want) {
  const versions = await ApiVersion.findAll({ order: [['id', 'ASC']] });
  if (!versions.length) return { versions, version: null };
  const def = versions.find((v) => v.isDefault) || versions[0];
  const w = String(want ?? '');
  return { versions, version: versions.find((v) => String(v.id) === w || v.name === w) || def };
}

const originOf = (req) => `${req.protocol}://${req.get('host')}`;

/** OpenAPI 3 document for one version + edition; servers point at the server the request came to. */
export async function specFor(ctx, version, edition, req) {
  const m = await buildModel({ version, switches: ctx.switches, manager: ctx.manager, fields: ctx.fields, audience: EDITIONS.includes(edition) ? edition : 'full', baseUrl: originOf(req) });
  const spec = openApi(m);
  spec.info['x-endpoints'] = m.total;
  return spec;
}

/** Static Swagger UI files (CSS, JS bundles, icons). */
export function swaggerAssets() {
  if (!SWAGGER_DIR) return (req, res) => res.status(503).type('text/plain').send('Swagger UI is not installed: run npm install.');
  return express.static(SWAGGER_DIR, { index: false, maxAge: '7d', fallthrough: false });
}

/** HTML of the Swagger page. No inline scripts or event handlers. */
export function swaggerPage({ title, specUrl, assets, backUrl = null, backLabel = '', note = '', versions = [], version = null, edition = null, switchUrl = null }) {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const picker = switchUrl && versions.length ? `
    <form class="tq-sw-form" method="get" action="${esc(switchUrl)}">
      <label>Version <select name="version">${versions.map((v) => `<option value="${esc(v.id)}"${version && v.id === version.id ? ' selected' : ''}>${esc(v.name)}${v.isDefault ? ' (default)' : ''}</option>`).join('')}</select></label>
      <label>Edition <select name="edition">${EDITIONS.map((e) => `<option value="${e}"${e === edition ? ' selected' : ''}>${e === 'full' ? 'Full API' : 'Frontend (website / app)'}</option>`).join('')}</select></label>
      <button type="submit">Show</button>
    </form>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(title)}</title>
  <link rel="stylesheet" href="${esc(assets)}/swagger-ui.css">
  <link rel="stylesheet" href="/css/swagger-page.css">
  <link rel="icon" type="image/png" href="${esc(assets)}/favicon-32x32.png">
</head>
<body data-spec="${esc(specUrl)}">
  <header class="tq-sw-bar">
    <strong>${esc(title)}</strong>
    ${picker}
    ${backUrl ? `<a class="tq-sw-back" href="${esc(backUrl)}">${esc(backLabel || 'Back')}</a>` : ''}
  </header>
  ${note ? `<p class="tq-sw-note">${note}</p>` : ''}
  <div id="swagger-ui"></div>
  <script src="${esc(assets)}/swagger-ui-bundle.js"></script>
  <script src="${esc(assets)}/swagger-ui-standalone-preset.js"></script>
  <script src="/js/swagger-init.js"></script>
</body>
</html>`;
}

const NOTE = 'Click <b>Authorize</b> and enter the API secret (<code>x-api-secret</code>); for customer endpoints also a customer access token from <code>/customer/login</code> (Bearer). “Try it out” sends real requests to this server.';

/** Admin pages, mounted on the plugin's admin router (behind superAdminOnly). */
export function adminSwaggerRoutes(router, ctx, BASE) {
  router.use('/swagger/ui', swaggerAssets());
  router.get('/swagger', async (req, res) => {
    const { versions, version } = await pickApiVersion(req.query.version);
    if (!version) return res.status(404).type('text/plain').send('No API version.');
    const edition = EDITIONS.includes(req.query.edition) ? req.query.edition : 'full';
    res.set('Cache-Control', 'no-store').type('html').send(swaggerPage({
      title: `Trip Quickly API ${version.name} — Swagger`, specUrl: `${BASE}/swagger/openapi.json?version=${version.id}&edition=${edition}`,
      assets: `${BASE}/swagger/ui`, backUrl: `${BASE}/docs?version=${version.id}`, backLabel: 'Documentation & Postman',
      note: NOTE, versions, version, edition, switchUrl: `${BASE}/swagger`,
    }));
  });
  router.get('/swagger/openapi.json', async (req, res) => {
    const { version } = await pickApiVersion(req.query.version);
    if (!version) return res.status(404).json({ error: 'No API version.' });
    res.set('Cache-Control', 'no-store').json(await specFor(ctx, version, req.query.edition, req));
  });
}

/**
 * Public /api/docs (frontend edition, default version) — a router for app.js. Answers 404 when switched off,
 * so the address does not reveal that it exists.
 */
export function publicSwaggerRouter({ enabled, getCtx }) {
  const r = express.Router();
  r.use((req, res, next) => (enabled() && getCtx() ? next() : res.status(404).json({ data: null, error: { status: 404, name: 'NotFound', message: 'Not found', details: {} } })));
  r.use('/ui', swaggerAssets());
  r.get('/openapi.json', async (req, res) => {
    const { version } = await pickApiVersion(req.query.version);
    if (!version) return res.status(404).json({ error: 'No API version.' });
    res.set('Cache-Control', 'no-cache').json(await specFor(getCtx(), version, 'frontend', req));
  });
  r.get('/', async (req, res) => {
    const { version } = await pickApiVersion(req.query.version);
    if (!version) return res.status(404).type('text/plain').send('No API version.');
    res.set('Cache-Control', 'no-cache').type('html').send(swaggerPage({
      title: `Trip Quickly API ${version.name}`, specUrl: `/api/docs/openapi.json?version=${encodeURIComponent(version.name)}`, assets: '/api/docs/ui', note: NOTE,
    }));
  });
  return r;
}
