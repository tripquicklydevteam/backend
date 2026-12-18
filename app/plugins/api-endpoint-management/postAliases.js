/**
 * Read endpoints as POST + JSON body (the documented way). Mounted on /api before every API router.
 *
 *   POST /api/v1/store/orders/get        { "key": "wc_order_…" }          → served by GET /api/v1/store/orders/wc_order_…
 *   POST /api/v1/hotels/search            { "city": "Munnar", "page": 2 }  → served by GET /api/v1/hotels?city=Munnar&page=2
 *   POST /api/v1/articles/list            { "filters": { "title": { "$contains": "kerala" } }, "pagination": { "page": 1 } }
 *   POST /api/store/orders/get            (old addresses too)
 *
 * The request is handed to the same GET handler, so the endpoint switch, the version, response fields, rate limits,
 * tokens, Cart-Token and the answer are exactly the same — one switch per endpoint covers both ways. Body values that
 * belong in the address (key, ref, idOrSlug, …) are required; everything else becomes the query (nested objects and
 * arrays as filters[title][$contains] / populate[0]). GET keeps working for older apps.
 */
import { ENDPOINTS, SECTIONS } from './registry.js';
import registry from '../../models/registry.js';

const paramsOf = (p) => (p.match(/:[a-zA-Z]+/g) || []).map((x) => x.slice(1));
function compile(path) {
  const src = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:([a-zA-Z]+)/g, '([^/]+)');
  return new RegExp(`^${src}/?$`);
}

// Per section: [{ e, re, urlParams, bodyParams }] — literal aliases before ones with a :param.
const ALIASES = new Map();
for (const e of ENDPOINTS) {
  if (e.method !== 'GET' || !e.postPath) continue;
  const urlParams = paramsOf(e.postPath);
  const item = { e, re: compile(e.postPath), urlParams, bodyParams: paramsOf(e.path).filter((p) => !urlParams.includes(p)) };
  if (!ALIASES.has(e.section)) ALIASES.set(e.section, []);
  ALIASES.get(e.section).push(item);
}
for (const list of ALIASES.values()) list.sort((a, b) => a.urlParams.length - b.urlParams.length);

const MOUNTED = SECTIONS.filter((s) => s.mount).sort((a, b) => b.mount.length - a.mount.length);
const LEGACY = SECTIONS.filter((s) => s.legacy).sort((a, b) => b.legacy.length - a.legacy.length);
const SECTION_SEGMENTS = new Set(SECTIONS.filter((s) => s.mount).map((s) => s.mount.split('/')[1]));

/** Every alias of the section matching rel (e.g. /about/get = one entry of a collection OR a single type). */
function findIn(sectionKey, rel) {
  const out = [];
  for (const a of ALIASES.get(sectionKey) || []) {
    const m = a.re.exec(rel);
    if (m) out.push({ ...a, urlValues: Object.fromEntries(a.urlParams.map((p, i) => [p, m[i + 1]])) });
  }
  return out.length ? out : null;
}
/** path is relative to /api → { alias, prefix } or null. */
export function resolve(path) {
  const p = `/${String(path || '').replace(/^\/+/, '')}`;
  // Old addresses: /store/…, /hotels/…, /store/referrals/…
  for (const s of LEGACY) {
    if (p.startsWith(`${s.legacy}/`)) { const hit = findIn(s.key, p.slice(s.legacy.length)); if (hit) return { hit, prefix: s.legacy }; }
  }
  // Versioned: /:version/<section>/…, then core, then content types.
  const m = /^\/([^/]+)(\/.*)$/.exec(p);
  if (!m) return null;
  const [, version, rest] = m;
  for (const s of MOUNTED) {
    if (rest.startsWith(`${s.mount}/`)) { const hit = findIn(s.key, rest.slice(s.mount.length)); if (hit) return { hit, prefix: `/${version}${s.mount}` }; return null; }
  }
  const core = findIn('core', rest);
  if (core) return { hit: core, prefix: `/${version}` };
  if (SECTION_SEGMENTS.has(rest.split('/')[1])) return null;
  const content = findIn('content', rest);
  return content ? { hit: content, prefix: `/${version}` } : null;
}

/** Body → query string (qs "extended" style: a[b]=c, a[0]=x). */
export function toQuery(obj, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) {
      v.forEach((x, i) => {
        if (x !== null && typeof x === 'object') out.push(toQuery(x, `${key}[${i}]`));
        else if (x !== undefined && x !== null) out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(x))}`);
      });
    } else if (typeof v === 'object') out.push(toQuery(v, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.filter(Boolean).join('&');
}

export function postAliases() {
  return (req, res, next) => {
    if (req.method !== 'POST') return next();
    const found = resolve(req.path);
    if (!found) return next();
    const { prefix } = found;
    // Several aliases can share an address (content: /:plural/get with idOrSlug, /:singular/get without): the first
    // whose body values are all there.
    const given = (k) => { const v = req.body?.[k]; return !(v === undefined || v === null || v === '' || typeof v === 'object'); };
    const isSingle = (h) => registry.findByApiName?.(decodeURIComponent(h.urlValues.singular || h.urlValues.plural || ''))?.schema?.kind === 'singleType';
    const fits = (h) => h.bodyParams.every(given) && (h.e.id !== 'content.single' || isSingle(h)) && (h.e.id !== 'content.findOne' || !isSingle(h));
    const hit = found.hit.find(fits) || found.hit[0];
    const raw = req.body;
    if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
      return res.status(400).json({ data: null, error: { status: 400, name: 'BadRequest', message: 'Send a JSON object as the body.', details: {} } });
    }
    const body = { ...(raw || {}) };
    let path = hit.e.path;
    for (const [k, v] of Object.entries(hit.urlValues)) path = path.replace(`:${k}`, v);
    const errors = {};
    for (const p of hit.bodyParams) {
      const v = body[p];
      if (v === undefined || v === null || v === '' || typeof v === 'object') { errors[p] = `Send "${p}" in the JSON body.`; continue; }
      path = path.replace(`:${p}`, encodeURIComponent(String(v)));
      delete body[p];
    }
    if (Object.keys(errors).length) {
      return res.status(422).json({ data: null, error: { status: 422, name: 'ValidationError', message: Object.values(errors)[0], details: { errors } } });
    }
    const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '';
    const query = [q, toQuery(body)].filter(Boolean).join('&');
    req.url = `${prefix}${path === '/' ? '' : path}${query ? `?${query}` : ''}` || '/';
    req.method = 'GET';
    req.apiPostAlias = hit.e.postPath;
    res.set('X-API-Read-Via', 'POST');
    return next();
  };
}
