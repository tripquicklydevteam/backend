/**
 * API Endpoint guard — every API request goes through here.
 *
 *  1. Finds the endpoint in the catalog (unknown addresses in a section → 404, so nothing is reachable
 *     without a catalog entry and therefore without a permission).
 *  2. Works out who is calling:
 *       Bearer <user JWT>                → that user's role
 *       nothing / x-api-secret / API token → the "Public" role
 *  3. Checks Roles & Permissions:
 *       public / customer endpoints → the role needs `api-…:<endpoint>` (Roles & Permissions → API Endpoint)
 *       staff endpoints             → a team role with the admin permission of that screen
 *       webhooks                    → no role (the gateway signature is checked by the handler)
 *  Old addresses (/api/store/…) get Deprecation + Link headers pointing at /api/v1/….
 */
import { ENDPOINTS, sectionOf } from './catalog.js';
import { Role } from '../../models/index.js';
import permissionService from '../../services/permissionService.js';
import versionService from '../../services/versionService.js';
import { apiAuthenticate } from '../../middlewares/apiAuth.js';
import { HttpError, forbidden } from '../../services/errors.js';

export const PUBLIC_ROLE = 'public';
export const AUTH_ROLE = 'authenticated';

// ── matching ──────────────────────────────────────────────────────────────────
function compile(path) {
  if (path === '/') return /^\/?$/;
  const src = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\?:[a-zA-Z]+/g, '([^/]+)');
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
// Literal paths before parameters (/meta before /:slug), then the longest literal part.
for (const list of bySection.values()) list.sort((a, b) => paramCount(a.e.path) - paramCount(b.e.path) || literalLen(b.e.path) - literalLen(a.e.path));

/** The catalog entry for a request inside a section (path relative to the section). */
export function match(section, method, path) {
  const m = method === 'HEAD' ? 'GET' : String(method || '').toUpperCase();
  const p = path || '/';
  for (const { e, re } of bySection.get(section) || []) if (e.method === m && re.test(p)) return e;
  return null;
}

// ── who is calling ────────────────────────────────────────────────────────────
let publicCache = { at: 0, role: null };
/** The "Public" role (visitors without a sign-in), cached for a minute. */
export async function publicRole({ fresh = false } = {}) {
  if (!fresh && publicCache.role && Date.now() - publicCache.at < 60_000) return publicCache.role;
  const role = await Role.findOne({ where: { code: PUBLIC_ROLE } });
  publicCache = { at: Date.now(), role };
  return role;
}
export function resetPublicRoleCache() { publicCache = { at: 0, role: null }; }

/** The "user" whose permissions apply: the signed-in user, else a stand-in for the Public role. */
export async function principalOf(req) {
  const a = req.apiAuth || { kind: 'anonymous' };
  if (a.kind === 'user' && a.user) return a.user;
  const role = await publicRole();
  return role ? { id: null, roleId: role.id, role, isPublicVisitor: true } : null;
}

const runAuth = (req, res) => new Promise((resolve, reject) => {
  Promise.resolve(apiAuthenticate(req, res, (err) => (err ? reject(err) : resolve()))).catch(reject);
});

const isTeam = (u) => Boolean(u?.role && (u.role.code === 'super-admin' || u.role.adminAccess));

/** Throws 401 / 403 when the caller may not use the endpoint. */
export async function authorize(req, ep) {
  if (!ep || ['webhook', 'open', 'content'].includes(ep.access)) return;
  const a = req.apiAuth || { kind: 'anonymous' };
  const user = a.kind === 'user' ? a.user : null;
  if (ep.user && !user) throw new HttpError(401, 'Sign in first: send Authorization: Bearer <jwt> (from POST /auth/local).');
  if (ep.access === 'staff') {
    if (!isTeam(user)) throw forbidden('This endpoint is for team accounts (a role with admin access).');
    const [action, subject] = ep.perm;
    if (!(await permissionService.can(user, action, subject))) throw forbidden(`Your role needs the “${action}” permission on “${subject}” (Roles & Permissions).`);
    return;
  }
  const who = await principalOf(req);
  if (who && (await permissionService.can(who, ep.action, ep.subject))) return;
  if (!user) {
    // Visitors: tell them to sign in when signed-in customers may use it.
    const authRole = await Role.findOne({ where: { code: AUTH_ROLE } });
    if (authRole && (await permissionService.can({ roleId: authRole.id, role: authRole }, ep.action, ep.subject))) throw new HttpError(401, 'Sign in to use this endpoint.');
    throw forbidden('This endpoint is not open to the public (Roles & Permissions → Public).');
  }
  throw forbidden(`Your role (${user.role?.name || 'unknown'}) may not use this endpoint (Roles & Permissions → API Endpoint).`);
}

async function successorBase() {
  try { return (await versionService.resolve('default'))?.name || 'v1'; } catch { return 'v1'; }
}

/**
 * Guard for one section's router.
 *  legacy: true → the old address (/api/store/…): adds Deprecation / Link headers.
 */
export function sectionGuard(sectionKey, { legacy = false } = {}) {
  const section = sectionOf(sectionKey);
  return async (req, res, next) => {
    if (req.method === 'OPTIONS') return next(); // CORS preflight
    const ep = match(sectionKey, req.method, req.path);
    if (!ep) return next(new HttpError(404, 'Endpoint not found'));
    req.apiEndpoint = ep;
    res.set('X-API-Endpoint', ep.id);
    if (legacy && section) {
      const v = await successorBase();
      const tail = req.path === '/' ? '' : req.path;
      res.set('Deprecation', 'true');
      res.set('Link', `</api/${v}${section.mount}${tail}>; rel="successor-version"`);
      res.set('X-API-Deprecation-Message', `Old address. Use /api/${v}${section.mount}${tail} — this one keeps working for now.`);
    }
    if (ep.access !== 'webhook') await runAuth(req, res);
    await authorize(req, ep);
    next();
  };
}

/** Guard for the core routes (/auth/…, /users/me, /media…) inside /api/:version; other paths pass (content API). */
export async function coreGuard(req, res, next) {
  if (req.method === 'OPTIONS') return next();
  const ep = match('core', req.method, req.path);
  if (!ep) return next();
  req.apiEndpoint = ep;
  res.set('X-API-Endpoint', ep.id);
  await authorize(req, ep);
  next();
}

export default { match, authorize, sectionGuard, coreGuard, principalOf, publicRole };
