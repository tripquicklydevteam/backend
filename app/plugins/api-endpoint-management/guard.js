/**
 * Endpoint guard — every customer-facing API request passes here.
 *   1. Finds the endpoint in the registry. Inside a module section an address that is not in the registry
 *      answers 404 (nothing is reachable without a registry entry, and therefore without a switch).
 *   2. Works out the API version: /api/:version/… → that version; old address (/api/store/…) → the default version.
 *   3. Switched off for that version → 404 "This API endpoint is switched off."
 *   Old addresses also get Deprecation / Link headers pointing at /api/<version>/….
 */
import { ENDPOINTS, SECTIONS, sectionOf } from './registry.js';
import { resolve as resolvePostRead } from './postAliases.js';
import versionService from '../../services/versionService.js';
import registry from '../../models/registry.js';

function compile(path) {
  if (path === '/') return /^\/?$/;
  const src = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:[a-zA-Z]+/g, '([^/]+)');
  return new RegExp(`^${src}/?$`);
}
const literalLen = (p) => p.replace(/:[a-zA-Z]+/g, '').length;
const paramCount = (p) => (p.match(/:[a-zA-Z]+/g) || []).length;
const bySection = new Map();
for (const e of ENDPOINTS) {
  if (e.access === 'content') continue;
  if (!bySection.has(e.section)) bySection.set(e.section, []);
  bySection.get(e.section).push({ e, re: compile(e.path) });
}
// Literal paths before parameters (/meta before /:idOrSlug), then the longest literal part.
for (const list of bySection.values()) list.sort((a, b) => paramCount(a.e.path) - paramCount(b.e.path) || literalLen(b.e.path) - literalLen(a.e.path));

/** The registry entry for a request inside a section (path relative to the section). */
export function match(section, method, path) {
  const m = method === 'HEAD' ? 'GET' : String(method || '').toUpperCase();
  for (const { e, re } of bySection.get(section) || []) if (e.method === m && re.test(path || '/')) return e;
  return null;
}

const byId = new Map(ENDPOINTS.map((e) => [e.id, e]));
/** Content-type routes of /api/:version (/:resource, /:resource/:id, …) → their registry entry. */
export function matchContent(method, path) {
  const m = method === 'HEAD' ? 'GET' : String(method || '').toUpperCase();
  const seg = String(path || '/').split('/').filter(Boolean);
  if (!seg.length || seg.length > 3) return null;
  const single = () => registry.findByApiName?.(seg[0])?.schema?.kind === 'singleType';
  let id = null;
  if (seg.length === 1) id = { GET: single() ? 'content.single' : 'content.find', POST: 'content.create', PUT: 'content.update', DELETE: 'content.delete' }[m];
  else if (seg.length === 2) {
    if (m === 'POST' && seg[1] === 'publish') id = 'content.publish';
    else if (m === 'POST' && seg[1] === 'unpublish') id = 'content.unpublish';
    else id = { GET: 'content.findOne', PUT: 'content.update', PATCH: 'content.update', DELETE: 'content.delete' }[m];
  } else if (m === 'POST') id = { publish: 'content.publish', unpublish: 'content.unpublish', restore: 'content.restore' }[seg[2]];
  return id ? byId.get(id) || null : null;
}

const notFound = (res, message, details = {}) => res.status(404).json({ data: null, error: { status: 404, name: 'NotFound', message, details } });

/**
 * Which endpoint and API version an address reaches (admin "Check an address"), the way the guard sees it.
 * → { endpoint, version (name or alias), legacy, via } or { error }.
 */
export function explain(method, address) {
  let m = String(method || 'GET').toUpperCase();
  let p = String(address || '').trim();
  try { if (/^https?:\/\//i.test(p)) p = new URL(p).pathname; } catch { return { error: 'Not a valid address.' }; }
  p = p.split('?')[0].split('#')[0].replace(/^\{\{\s*base_url\s*\}\}/i, '').replace(/\{\{[^}]*\}\}/g, (x) => (/api_version/.test(x) ? 'default' : '1'));
  if (!p.startsWith('/')) p = `/${p}`;
  if (!/^\/api(\/|$)/.test(p)) return { error: 'The address must start with /api (e.g. /api/v1/store/packages).' };
  let rel = p.slice(4) || '/';
  let via = null;
  if (m === 'POST') {
    const found = resolvePostRead(rel);
    if (found) { const hit = found.hit[0]; via = hit.e.postPath; rel = `${found.prefix}${hit.e.path.replace(/:([a-zA-Z]+)/g, (_, k) => hit.urlValues[k] ?? '1')}`; m = 'GET'; }
  }
  for (const s of [...SECTIONS].filter((x) => x.legacy).sort((a, b) => b.legacy.length - a.legacy.length)) {
    if (rel === s.legacy || rel.startsWith(`${s.legacy}/`)) {
      const ep = match(s.key, m, rel.slice(s.legacy.length) || '/');
      return ep ? { endpoint: ep, version: 'default', legacy: true, via } : { error: 'No endpoint has this address (it answers 404).' };
    }
  }
  const v = /^\/([^/]+)(\/.*)?$/.exec(rel);
  if (!v) return { error: 'Add the API version: /api/v1/…' };
  const [, version, rest = '/'] = v;
  for (const s of [...SECTIONS].filter((x) => x.mount).sort((a, b) => b.mount.length - a.mount.length)) {
    if (rest === s.mount || rest.startsWith(`${s.mount}/`)) {
      const ep = match(s.key, m, rest.slice(s.mount.length) || '/');
      return ep ? { endpoint: ep, version, legacy: false, via } : { error: 'No endpoint has this address (it answers 404).' };
    }
  }
  const ep = match('core', m, rest) || matchContent(m, rest);
  return ep ? { endpoint: ep, version, legacy: false, via } : { error: 'No endpoint has this address (it answers 404).' };
}

export function createGuard({ switches, idempotency = null, fields = null }) {
  async function versionOf(req) {
    if (req.apiVersion) return req.apiVersion;
    try { return await versionService.resolve('default'); } catch { return null; }
  }
  async function check(req, res, next, ep, { legacy = false, section = null } = {}) {
    req.apiEndpoint = ep;
    res.set('X-API-Endpoint', ep.id);
    const version = await versionOf(req);
    if (legacy && section && version) {
      const tail = req.path === '/' ? '' : req.path;
      res.set('Deprecation', 'true');
      res.set('Link', `</api/${version.name}${section.mount}${tail}>; rel="successor-version"`);
    }
    if (version) res.set('X-API-Version', version.name); // which version's switches answered (old addresses = default)
    if (version && !(await switches.isEnabled(version.id, ep.id))) return notFound(res, 'This API endpoint is switched off.', { endpoint: ep.id, version: version.name });
    // Response fields (module answers): hidden keys removed for this version.
    const shaper = fields ? await fields.moduleShaper(version, ep.id) : null;
    if (shaper) { const json = res.json.bind(res); res.json = (body) => json(shaper(body)); }
    if (ep.idempotent && idempotency) return idempotency.handle(req, res, next, ep); // Idempotency-Key (checkout, booking, payment)
    return next();
  }
  return {
    /** Guard for a module section (store, hotels, …): unknown address → 404. */
    section(key, { legacy = false } = {}) {
      const section = sectionOf(key);
      return async (req, res, next) => {
        if (req.method === 'OPTIONS') return next(); // CORS preflight
        const ep = match(key, req.method, req.path);
        if (!ep) return notFound(res, 'Endpoint not found');
        return check(req, res, next, ep, { legacy, section });
      };
    },
    /** Guard for /api/:version itself: user sign-in, media, content routes. Other paths pass. */
    async core(req, res, next) {
      if (req.method === 'OPTIONS') return next(); // CORS preflight (GET /api/:version itself = core.info, switchable)
      const ep = match('core', req.method, req.path) || matchContent(req.method, req.path);
      if (!ep) return next();
      return check(req, res, next, ep);
    },
  };
}

export default createGuard;
