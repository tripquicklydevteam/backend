/**
 * Response fields — choose, per API version, what an API response contains.
 *
 * Content types (and single types): an ALLOW-list, kept separately for the two responses of a collection type:
 *   list    "All posts"   GET /api/v1/:plural
 *   single  "Single post" GET /api/v1/:plural/:id (and the entry returned by create / update / publish …)
 * A single type has one response ("single"). Once a response is configured, only the ticked fields are sent:
 * normal fields, components (nested, repeatable), dynamic zones (per component type), media (which keys and image
 * sizes) and relations — the related entry's own fields, nested up to MAX_DEPTH relations deep. Configured relations
 * are loaded automatically (no ?populate needed). A relation back to a type already on the path is a cycle and
 * cannot be configured. Private fields and password / secret / token fields are never offered or sent.
 *
 * Rules (enforced here, on the server — the admin's checkboxes are only a way to edit them):
 *  - A parent that is off removes everything under it, whatever its children say.
 *  - A related entry is also limited by its OWN type's "All posts" setting (when that type is configured):
 *    a field off there is never sent through a relation either.
 *  - policy.emptyNode  keep | omit   a ticked component / media / dynamic zone with no ticked fields is sent
 *                                    empty ({ id }) or left out.
 *  - policy.newFields  hide | show   fields added to the schema after the setting was saved stay off until ticked
 *                                    (default, deny-by-default) or are sent when their parent is on.
 *  - Schema changes (Content-Type Builder): a field renamed (one removed + one added of the same kind at the same
 *    place) keeps its setting, removed fields are dropped from saved settings, new fields are marked "new".
 *
 * Module responses (packages, hotels, bookings, profile, …): built by the store / hotel / customer code, so the
 * tree comes from the documented response and the configuration is a HIDE-list: unticked keys are removed.
 * A few keys the website needs to work (tokens, ids, keys) cannot be hidden.
 *
 * Not configured = the response is exactly as before.
 * Stored in api_field_configs (one row per version × target); changes go to the Audit log.
 *   content: { v: 2, rev, list: Scope | null, single: Scope | null }
 *            Scope = { fields: {…}, policy: { emptyNode, newFields }, known: [{ path, kind, component?, target? }], savedAt }
 *            (an older { fields } row counts as the same setting for both responses)
 *   module:  { hidden: [paths] }
 */
import config from '../../config/index.js';
import { ValidationError } from '../../services/errors.js';
import { ENDPOINTS } from './registry.js';

export const MAX_DEPTH = config.apiFields?.maxRelationDepth || 3; // relations deep (package → hotel → category)
export const SCOPES = { list: 'All posts', single: 'Single post' };
export const POLICY_DEFAULT = Object.freeze({ emptyNode: 'keep', newFields: 'hide' });
const POLICY_VALUES = { emptyNode: ['keep', 'omit'], newFields: ['hide', 'show'] };
const SYSTEM = ['status', 'publishedAt', 'scheduledAt', 'isFeatured', 'createdAt', 'updatedAt'];
export const MEDIA_KEYS = ['url', 'absoluteUrl', 'alternativeText', 'caption', 'name', 'width', 'height', 'mime', 'ext', 'size', 'thumbnailUrl', 'absoluteThumbnailUrl', 'srcset', 'focalPoint', 'kind'];
const MEDIA_DEFAULT = new Set(['url', 'absoluteUrl', 'alternativeText', 'width', 'height']);
const LINK = new Set(['oneToMany', 'manyToMany', 'manyWay']);
const isList = (attr) => LINK.has(attr.relation) || (attr.relation && !['oneToOne', 'manyToOne', 'oneWay'].includes(attr.relation));
// Never offered or sent, even when not marked private (sign-in data of a related type, keys, …).
const SENSITIVE = /(password|passwd|secret|token|api[-_]?key|salt)$/i;
const sendable = (name, a) => Boolean(a) && !a.private && !SENSITIVE.test(name);
const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : null);

/** Stored content setting → { v: 2, list, single } (an older { fields } row applies to both responses). */
export function normalize(cfg) {
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg.hidden)) return null;
  if (cfg.v === 2) return cfg;
  if (cfg.fields) { const s = { fields: cfg.fields, policy: { ...POLICY_DEFAULT }, known: null }; return { v: 2, rev: 1, list: s, single: s }; }
  return null;
}
/** Which response of a type: single types have one ("single"); a list is "list", one entry "single". */
export const scopeOf = (schema, scope, data) => (schema?.kind === 'singleType' ? 'single' : scope === 'list' || scope === 'single' ? scope : Array.isArray(data) ? 'list' : 'single');
export const policyOf = (input) => Object.fromEntries(Object.entries(POLICY_VALUES).map(([k, ok]) => [k, ok.includes(input?.[k]) ? input[k] : POLICY_DEFAULT[k]]));

/** Keep only what both allow: a (the parent's sub-setting of a relation) ∩ b (the related type's own setting). */
export function intersect(a, b) {
  if (!b || b === true || !a || a === true) return a;
  const out = {};
  if (a.media) out.media = Array.isArray(b.media) ? a.media.filter((k) => b.media.includes(k)) : a.media;
  if (a.components) {
    out.components = {};
    for (const [cu, n] of Object.entries(a.components)) if (b.components?.[cu]) out.components[cu] = intersect(n, b.components[cu]);
  }
  if (a.fields) {
    out.fields = {};
    const bf = b.fields || {};
    for (const [k, v] of Object.entries(a.fields)) if (k in bf) out.fields[k] = v === true ? true : intersect(v, bf[k]);
  }
  return out;
}

// ── module targets ────────────────────────────────────────────────────────────
/** Endpoints that return the same kind of object share one setting. */
const GROUPS = [
  { key: 'module:package', label: 'Package (list and details)', section: 'store', endpoints: ['store.packages', 'store.package', 'store.package.bySlug'] },
  { key: 'module:hotel', label: 'Hotel (search and details)', section: 'hotels', endpoints: ['hotels.search', 'hotels.detail'] },
  { key: 'module:package-booking', label: 'Package booking (order page and My bookings)', section: 'store', endpoints: ['store.order', 'customer.me.package'] },
  { key: 'module:hotel-booking', label: 'Hotel booking (booking page and My bookings)', section: 'hotels', endpoints: ['hotels.booking', 'customer.me.hotel'] },
  { key: 'module:profile', label: 'Customer profile', section: 'customer', endpoints: ['customer.me', 'customer.me.update', 'customer.me.phone.verify'] },
];
// Sign-in / token answers and webhooks are never shaped (the website depends on every key).
const NOT_SHAPED = new Set(['customer.password.link.check', 'customer.password.link', 'customer.config', 'customer.register', 'customer.register.verify', 'customer.login', 'customer.login.verify', 'customer.otp.resend', 'customer.token.refresh', 'customer.password.forgot', 'customer.password.reset', 'customer.logout', 'customer.me.password', 'customer.me.phone', 'store.webhook.razorpay', 'store.cart.create', 'store.cart.view', 'store.cart.clear', 'store.cart.add', 'store.cart.update', 'store.cart.remove', 'store.cart.coupon.add', 'store.cart.coupon.remove', 'store.checkout', 'store.razorpay.verify', 'hotels.booking.verify', 'store.order.invoice', 'hotels.booking.invoice', 'customer.me.package.invoice', 'customer.me.hotel.invoice']);
/** Keys that can never be hidden (ids, secret keys and tokens the website needs). */
export const LOCKED = new Set(['id', 'key', 'number', 'accessToken', 'refreshToken', 'tokenType', 'otpRequired', 'canCancel', 'status']);

function exampleData(e) {
  const d = e.response?.data;
  return Array.isArray(d) ? d[0] : d;
}
function mergeShape(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) return [mergeShape(Array.isArray(a) ? a[0] : a, Array.isArray(b) ? b[0] : b)];
  if (a && typeof a === 'object' && b && typeof b === 'object') {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = k in out ? mergeShape(out[k], v) : v;
    return out;
  }
  return a === undefined ? b : a;
}

export function moduleTargets() {
  const byId = new Map(ENDPOINTS.map((e) => [e.id, e]));
  const grouped = new Set(GROUPS.flatMap((g) => g.endpoints));
  const out = GROUPS.map((g) => ({ ...g, shape: g.endpoints.map((id) => exampleData(byId.get(id) || {})).reduce((a, b) => mergeShape(a, b), undefined) }));
  for (const e of ENDPOINTS) {
    if (e.access === 'content' || e.access === 'webhook' || grouped.has(e.id) || NOT_SHAPED.has(e.id)) continue;
    const d = exampleData(e);
    if (!d || typeof d !== 'object') continue;
    out.push({ key: `module:${e.id}`, label: `${e.title} (${e.method} ${e.path})`, section: e.section, endpoints: [e.id], shape: d });
  }
  return out;
}
const targetForEndpoint = (() => {
  let map = null;
  return (id) => {
    if (!map) { map = new Map(); for (const t of moduleTargets()) for (const e of t.endpoints) map.set(e, t.key); }
    return map.get(id) || null;
  };
})();

/** Flat tree of a module response shape: [{ path, name, depth, group }]. */
export function moduleTree(shape, prefix = '', depth = 0, out = []) {
  const obj = Array.isArray(shape) ? shape[0] : shape;
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}/${k}` : k;
    const inner = Array.isArray(v) ? v[0] : v;
    const group = Boolean(inner && typeof inner === 'object');
    out.push({ path, name: k, depth, group, list: Array.isArray(v), locked: LOCKED.has(k), example: group ? null : v });
    if (group) moduleTree(v, path, depth + 1, out);
  }
  return out;
}

/** Remove hidden paths ({ a: { b: true } } tree) from a value; arrays are walked through. */
export function prune(value, hidden) {
  if (!hidden || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => prune(v, hidden));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const h = hidden[k];
    if (h === true && !LOCKED.has(k)) continue;
    out[k] = h && typeof h === 'object' ? prune(v, h) : v;
  }
  return out;
}
const hiddenTree = (paths) => {
  const t = {};
  for (const p of paths || []) {
    const seg = String(p).split('/');
    let o = t;
    seg.forEach((s, i) => { if (i === seg.length - 1) o[s] = true; else { if (o[s] === true) return; o[s] ||= {}; o = o[s]; } });
  }
  return t;
};

// ── service ───────────────────────────────────────────────────────────────────
/**
 * @param {object} d  models: { ApiFieldConfig }, registry, entryService, versionService, hooks, sizes() → ['thumbnail', …]
 */
export function createFieldConfig(d) {
  const { ApiFieldConfig } = d.models;
  // versionId → { at, map(target → config), eff(uid|scope → effective setting) }, kept a few seconds so other
  // server processes see a change quickly. Cleared at once on a save and on every schema change.
  const TTL_MS = 3000;
  const cache = new Map();

  async function entry(versionId) {
    const key = Number(versionId);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at <= TTL_MS) return hit;
    const rows = await ApiFieldConfig.findAll({ where: { versionId: key } });
    const e = { at: Date.now(), map: new Map(rows.filter((r) => r.config).map((r) => [r.target, r.config])), eff: new Map() };
    cache.set(key, e);
    return e;
  }
  const forVersion = async (versionId) => (await entry(versionId)).map;
  const get = async (versionId, target) => (await forVersion(versionId)).get(target) || null;
  const invalidate = (versionId) => (versionId ? cache.delete(Number(versionId)) : cache.clear());

  const schemaOf = (uid) => d.registry.get(uid)?.schema || null;
  const componentAttrs = (cu) => Object.entries(d.registry.getComponent(cu)?.attributes || {}).filter(([n, a]) => sendable(n, a));
  const allowed = (version, uid) => (version ? d.versionService.fieldsFor(version, uid) : null);
  const visibleAttrs = (schema, version) => {
    const allow = allowed(version, schema.uid);
    return Object.entries(schema.attributes).filter(([n, a]) => sendable(n, a) && (!allow || allow.has(n)));
  };
  const sizesNow = async () => (await d.sizes?.().catch(() => [])) || [];

  // ── content: the tree (admin screen, new-field detection, sync) ──
  /**
   * Rows in tree order: { path, name, type (label), kind, depth, group, note, inRel, def, component?, target?,
   * relUid? / relPath? (the nearest relation's type and the path inside it) }.
   */
  function buildTree(uid, version, sizes) {
    const schema = schemaOf(uid);
    if (!schema) return [];
    const out = [];
    const rel = (ctx, p) => (ctx ? { relUid: ctx.uid, relPath: p.slice(ctx.base.length + 1) } : {});
    const mediaRows = (path, depth, ctx) => {
      for (const k of MEDIA_KEYS) out.push({ path: `${path}/@${k}`, name: k, type: 'media key', kind: 'media-key', depth, def: MEDIA_DEFAULT.has(k), ...rel(ctx, `${path}/@${k}`) });
      out.push({ path: `${path}/@formats`, name: 'formats (all sizes)', type: 'media key', kind: 'media-key', depth, def: false, ...rel(ctx, `${path}/@formats`) });
      for (const s of sizes) out.push({ path: `${path}/@formats:${s}`, name: `formats → ${s}`, type: 'image size', kind: 'image-size', depth, def: false, ...rel(ctx, `${path}/@formats:${s}`) });
    };
    const walk = (attrs, path, depth, chain, relDepth, ctx) => {
      for (const [name, attr] of attrs) {
        const p = path ? `${path}/${name}` : name;
        if (attr.type === 'relation') {
          const target = schemaOf(attr.target);
          const cycle = chain.includes(attr.target);
          const tooDeep = relDepth >= MAX_DEPTH;
          const open = Boolean(target) && !cycle && !tooDeep;
          out.push({ path: p, name, type: `relation → ${target?.displayName || attr.target}${isList(attr) ? ' (list)' : ''}`, kind: 'relation', target: attr.target, depth, group: open, note: cycle ? 'cycle — only the id' : tooDeep ? `deeper than ${MAX_DEPTH} relations — only the id` : null, ...rel(ctx, p) });
          if (open) walk(visibleAttrs(target, null), p, depth + 1, [...chain, attr.target], relDepth + 1, { uid: attr.target, base: p });
        } else if (attr.type === 'component') {
          const comp = d.registry.getComponent(attr.component);
          out.push({ path: p, name, type: `component ${attr.component}${attr.repeatable ? ' (repeatable)' : ''}`, kind: 'component', component: attr.component, depth, group: Boolean(comp), ...rel(ctx, p) });
          if (comp && depth < 8) walk(componentAttrs(attr.component), p, depth + 1, chain, relDepth, ctx);
        } else if (attr.type === 'dynamiczone') {
          out.push({ path: p, name, type: 'dynamic zone', kind: 'dynamiczone', depth, group: true, ...rel(ctx, p) });
          for (const cu of attr.components || []) {
            const comp = d.registry.getComponent(cu);
            out.push({ path: `${p}/#${cu}`, name: comp?.displayName || cu, type: `component type ${cu}`, kind: 'dz-component', component: cu, depth: depth + 1, group: Boolean(comp), ...rel(ctx, `${p}/#${cu}`) });
            if (comp) walk(componentAttrs(cu), `${p}/#${cu}`, depth + 2, chain, relDepth, ctx);
          }
        } else if (attr.type === 'media') {
          out.push({ path: p, name, type: `media${attr.multiple ? ' (several)' : ''}`, kind: 'media', depth, group: true, ...rel(ctx, p) });
          mediaRows(p, depth + 1, ctx);
        } else {
          out.push({ path: p, name, type: attr.type, kind: attr.type, depth, ...rel(ctx, p) });
        }
      }
    };
    walk(visibleAttrs(schema, version), '', 0, [uid], 0, null);
    // Rows inside a relation (the related entry's fields) are not ticked by default — the relation alone sends its id.
    for (const r of out) r.inRel = Boolean(r.relUid);
    for (const s of SYSTEM) {
      if (['status', 'publishedAt', 'scheduledAt'].includes(s) && !schema.draftAndPublish) continue;
      if (s === 'isFeatured' && schema.kind === 'singleType') continue;
      out.push({ path: s, name: s, type: 'system', kind: 'system', depth: 0 });
    }
    return out;
  }
  const contentTree = async (uid, version) => buildTree(uid, version, await sizesNow());
  /** What is stored as "known" with a saved setting (to tell new fields later). */
  const knownOf = (rows) => rows.map((r) => ({ path: r.path, kind: r.kind, ...(r.component ? { component: r.component } : {}), ...(r.target ? { target: r.target } : {}) }));

  // ── content: ticked paths ⇄ configuration ──
  /**
   * Ticked paths → { fields } (validated against the schema, the version snapshot, depth and cycles).
   * lenient: skip paths that are no longer valid instead of refusing them.
   */
  function contentConfig(uid, paths, version, { lenient = false } = {}) {
    const schema = schemaOf(uid);
    if (!schema) throw new ValidationError({ target: 'Unknown content type.' }, 'Unknown content type.');
    const root = { fields: {} };
    const errors = [];
    // Parents first, so a lenient build never keeps a child whose parent was refused.
    const given = new Set((paths || []).map(String));
    const list = [...given].sort((a, b) => a.split('/').length - b.split('/').length);
    const kept = new Set();
    for (const raw of list) {
      const seg = raw.split('/').filter(Boolean);
      if (!seg.length) continue;
      if (seg.length === 1 && SYSTEM.includes(seg[0])) { root.fields[seg[0]] = true; continue; }
      // A parent that is off (or was refused) switches off everything under it: a child never turns its parent on.
      if (seg.length > 1 && !kept.has(seg.slice(0, -1).join('/'))) continue;
      let node = root; let attrs = Object.fromEntries(visibleAttrs(schema, version)); let chain = [uid]; let relDepth = 0; let ok = true;
      const fail = (msg) => { errors.push(`${raw}: ${msg}`); ok = false; };
      for (let i = 0; i < seg.length && ok; i++) {
        const s = seg[i]; const last = i === seg.length - 1;
        if (s.startsWith('@')) { // media key
          if (!node.media) { fail('not a media field'); break; }
          const k = s.slice(1);
          if (!(MEDIA_KEYS.includes(k) || k === 'formats' || k.startsWith('formats:'))) { fail('unknown media key'); break; }
          if (!node.media.includes(k)) node.media.push(k);
          break;
        }
        if (s.startsWith('#')) { // dynamic zone component
          const cu = s.slice(1);
          if (!node.components || !node.allowed?.includes(cu)) { fail('not a component of this dynamic zone'); break; }
          node.components[cu] ||= { fields: {} };
          node = node.components[cu]; attrs = Object.fromEntries(componentAttrs(cu));
          continue;
        }
        const attr = attrs[s];
        if (!attr) { fail(`“${s}” is not a field here (or it is private / not in this API version)`); break; }
        node.fields ||= {};
        if (attr.type === 'relation') {
          // The relation itself (its id) may always be ticked; going into its fields must not loop or go too deep.
          if (last && (chain.includes(attr.target) || relDepth >= MAX_DEPTH)) { if (typeof node.fields[s] !== 'object') node.fields[s] = { fields: {} }; break; }
          if (chain.includes(attr.target)) { fail(`“${s}” goes back to ${attr.target} — a cycle cannot be configured`); break; }
          if (relDepth >= MAX_DEPTH) { fail(`more than ${MAX_DEPTH} relations deep`); break; }
          const target = schemaOf(attr.target);
          if (!target) { fail('unknown related type'); break; }
          if (typeof node.fields[s] !== 'object') node.fields[s] = { fields: {} };
          node = node.fields[s]; attrs = Object.fromEntries(visibleAttrs(target, null)); chain = [...chain, attr.target]; relDepth += 1;
        } else if (attr.type === 'component') {
          if (typeof node.fields[s] !== 'object') node.fields[s] = { fields: {} };
          node = node.fields[s]; attrs = Object.fromEntries(componentAttrs(attr.component));
        } else if (attr.type === 'dynamiczone') {
          if (typeof node.fields[s] !== 'object') node.fields[s] = { components: {} };
          node = node.fields[s];
          if (!('allowed' in node)) Object.defineProperty(node, 'allowed', { value: attr.components || [], enumerable: false });
        } else if (attr.type === 'media') {
          if (typeof node.fields[s] !== 'object') node.fields[s] = { media: [] };
          node = node.fields[s];
        } else {
          if (!last) { fail(`“${s}” has no sub-fields`); break; }
          node.fields[s] = true;
        }
      }
      if (ok) kept.add(raw);
    }
    if (errors.length && !lenient) throw new ValidationError({ fields: errors.join(' · ') }, errors[0]);
    return root;
  }

  /** Configuration → ticked paths (for the admin screen). */
  function contentPaths(node, prefix = '') {
    const out = [];
    for (const [k, v] of Object.entries(node?.fields || {})) {
      const p = prefix ? `${prefix}/${k}` : k;
      out.push(p);
      if (v && typeof v === 'object') {
        if (v.media) v.media.forEach((m) => out.push(`${p}/@${m}`));
        if (v.components) for (const [cu, cn] of Object.entries(v.components)) { out.push(`${p}/#${cu}`); out.push(...contentPaths(cn, `${p}/#${cu}`)); }
        if (v.fields) out.push(...contentPaths(v, p));
      }
    }
    return out;
  }

  /** Ticked fields that no longer exist in the schema (shown as a notice; saving drops them). */
  function stale(uid, scopeCfg, version) {
    if (!scopeCfg) return [];
    const all = contentPaths(scopeCfg);
    const kept = new Set(contentPaths(contentConfig(uid, all, version, { lenient: true })));
    return all.filter((p) => !kept.has(p));
  }

  /**
   * The setting in force for one response of a type: the saved one, plus — with policy.newFields = show — the
   * fields added to the schema since it was saved whose parent is on.
   */
  async function effective(version, uid, scope) {
    if (!version) return null;
    const e = await entry(version.id);
    const key = `${uid}|${scope}`;
    if (e.eff.has(key)) return e.eff.get(key);
    const s = normalize(e.map.get(uid))?.[scope] || null;
    let out = s;
    if (s && s.policy?.newFields === 'show' && Array.isArray(s.known) && schemaOf(uid)) {
      const known = new Set(s.known.map((k) => (typeof k === 'string' ? k : k.path)));
      const ticked = new Set(contentPaths(s));
      let added = 0;
      for (const r of buildTree(uid, version, await sizesNow())) {
        if (known.has(r.path) || ticked.has(r.path)) continue;
        const par = parentOf(r.path);
        if (!par || ticked.has(par)) { ticked.add(r.path); added += 1; }
      }
      if (added) out = { ...s, ...contentConfig(uid, [...ticked], version, { lenient: true }) };
    }
    e.eff.set(key, out);
    return out;
  }

  // ── content: apply ──
  const relationNames = (schema, node) => Object.keys(node?.fields || {}).filter((n) => schema.attributes[n]?.type === 'relation');
  /** Is a ticked group empty (no ticked fields inside)? Relations are never empty: they send the id. */
  const emptyGroup = (attr, sub) => {
    if (attr.type === 'component') return !Object.keys(sub?.fields || {}).length;
    if (attr.type === 'media') return !(sub?.media || []).length;
    if (attr.type === 'dynamiczone') return !Object.values(sub?.components || {}).some((c) => Object.keys(c?.fields || {}).length);
    return false;
  };

  function pickMedia(v, keys) {
    const one = (m) => {
      if (!m || typeof m !== 'object') return m;
      const out = { id: m.id };
      const sizes = keys.filter((k) => k.startsWith('formats:')).map((k) => k.slice(8));
      for (const k of keys) if (MEDIA_KEYS.includes(k)) out[k] = m[k] ?? null;
      if (keys.includes('formats')) out.formats = m.formats ?? null;
      else if (sizes.length) out.formats = m.formats ? Object.fromEntries(sizes.filter((s) => m.formats[s]).map((s) => [s, m.formats[s]])) : null;
      return out;
    };
    return Array.isArray(v) ? v.map(one) : one(v);
  }
  /** One value of a component / media / dynamic-zone / plain field, shaped by its sub-setting. undefined = leave out. */
  function pickValue(attr, v, sub, opts) {
    if (opts.policy.emptyNode === 'omit' && emptyGroup(attr, sub)) return undefined;
    if (attr.type === 'media') return v == null ? null : pickMedia(v, sub?.media || []);
    if (attr.type === 'component') return v == null ? null : pickComponent(Object.fromEntries(componentAttrs(attr.component)), v, sub, opts);
    if (attr.type === 'dynamiczone') {
      const comps = sub?.components || {};
      const keep = (it) => it && comps[it.__component] && !(opts.policy.emptyNode === 'omit' && !Object.keys(comps[it.__component].fields || {}).length);
      return (Array.isArray(v) ? v : []).filter(keep).map((it) => pickComponent(Object.fromEntries(componentAttrs(it.__component)), it, comps[it.__component], opts));
    }
    return v ?? null;
  }
  function pickComponent(attrs, value, node, opts) {
    const one = (item) => {
      if (!item || typeof item !== 'object') return item;
      const out = {};
      if (item.id !== undefined) out.id = item.id;
      if (item.__component !== undefined) out.__component = item.__component;
      for (const [name, sub] of Object.entries(node?.fields || {})) {
        const attr = attrs[name];
        if (!attr) continue;
        if (attr.type === 'relation') { out[name] = item[name] ?? null; continue; }
        const v = pickValue(attr, item[name], sub, opts);
        if (v !== undefined) out[name] = v;
      }
      return out;
    };
    return Array.isArray(value) ? value.map(one) : one(value);
  }

  /** Load related entries fully (their own media, components, relations), shaped by the sub-configuration. */
  async function loadRelated(version, targetUid, ids, node, opts, depth) {
    const t = d.registry.get(targetUid);
    if (!t || !ids.length) return new Map();
    const where = { id: ids };
    if (opts.live && t.schema.draftAndPublish) where.status = 'published';
    const rows = await t.model.findAll({ where });
    const formatted = await d.entryService.formatRows(t.schema, rows, { live: opts.live, populate: relationNames(t.schema, node), richText: opts.richText, fields: allowed(version, targetUid) });
    const shaped = await shapeRows(version, t.schema, formatted, node, opts, depth + 1);
    return new Map(shaped.map((r) => [r.id, r]));
  }

  async function shapeRows(version, schema, rows, node, opts, depth = 0) {
    const related = {};
    const subs = {};
    for (const name of relationNames(schema, node)) {
      const attr = schema.attributes[name];
      if (!sendable(name, attr)) continue;
      // The related type's own "All posts" setting limits what goes through the relation.
      const own = await effective(version, attr.target, 'list');
      const sub = own ? intersect(node.fields[name], own) : node.fields[name];
      subs[name] = sub;
      const ids = new Set();
      for (const r of rows) {
        const v = r[name];
        (Array.isArray(v) ? v : v ? [v] : []).forEach((x) => x?.id && ids.add(x.id));
      }
      const wantsMore = Object.keys(sub?.fields || {}).length > 0;
      related[name] = wantsMore && depth < MAX_DEPTH ? await loadRelated(version, attr.target, [...ids], sub, opts, depth) : null;
    }
    return rows.map((r) => {
      const out = { id: r.id };
      for (const [name, sub] of Object.entries(node.fields || {})) {
        if (SYSTEM.includes(name)) { if (name in r) out[name] = r[name]; continue; }
        const attr = schema.attributes[name];
        if (!sendable(name, attr)) continue;
        if (!(name in r)) { if (attr.type === 'relation') out[name] = isList(attr) ? [] : null; continue; }
        const v = r[name];
        if (attr.type === 'relation') {
          const pick = (x) => (x ? (related[name] ? related[name].get(x.id) || null : { id: x.id }) : null);
          out[name] = Array.isArray(v) ? v.map(pick).filter(Boolean) : pick(v);
        } else {
          const shaped = pickValue(attr, v, subs[name] ?? sub, opts);
          if (shaped !== undefined) out[name] = shaped;
        }
      }
      return out;
    });
  }

  // ── schema changes (Content-Type Builder) ──
  const attrsOfUid = (uid) => schemaOf(uid)?.attributes || d.registry.getComponent(uid)?.attributes || {};
  /** Rename one field (uid.from → uid.to) wherever it appears in a path that starts at rootUid. */
  function renamePath(rootUid, path, ren) {
    const seg = path.split('/');
    let level = rootUid;
    for (let i = 0; i < seg.length; i++) {
      const s = seg[i];
      if (s.startsWith('@')) break;
      if (s.startsWith('#')) { level = s.slice(1); continue; }
      if (level === ren.uid && s === ren.from) seg[i] = ren.to;
      const attr = attrsOfUid(level)[seg[i]];
      if (!attr) break;
      if (attr.type === 'relation') level = attr.target;
      else if (attr.type === 'component') level = attr.component;
      else if (attr.type !== 'dynamiczone') break;
    }
    return seg.join('/');
  }
  /** One removed + one added field of the same kind (type, target, component) = a rename. */
  function findRename(uid, before, after) {
    const a = before?.attributes || {}; const b = after?.attributes || {};
    const removed = Object.keys(a).filter((k) => !(k in b));
    const added = Object.keys(b).filter((k) => !(k in a));
    if (removed.length !== 1 || added.length !== 1) return null;
    const x = a[removed[0]]; const y = b[added[0]];
    const same = x?.type === y?.type && (x.target || null) === (y.target || null) && (x.component || null) === (y.component || null) && Boolean(x.repeatable) === Boolean(y.repeatable) && Boolean(x.multiple) === Boolean(y.multiple);
    return same ? { uid, from: removed[0], to: added[0] } : null;
  }

  /** Bring every saved content setting in line with the schemas: renames kept, removed fields dropped. */
  async function syncAll({ rename = null, user = null } = {}) {
    const rows = await ApiFieldConfig.findAll();
    let changed = 0;
    for (const row of rows) {
      if (!row.config || row.target.startsWith('module:') || !schemaOf(row.target)) continue;
      const cfg = normalize(row.config);
      if (!cfg) continue;
      const next = { ...cfg };
      for (const scope of Object.keys(SCOPES)) {
        const s = cfg[scope];
        if (!s) continue;
        const paths = contentPaths(s).map((p) => (rename ? renamePath(row.target, p, rename) : p));
        const rebuilt = contentConfig(row.target, paths, null, { lenient: true });
        const known = Array.isArray(s.known) ? s.known.map((k) => (typeof k === 'string' ? k : { ...k, path: rename ? renamePath(row.target, k.path, rename) : k.path })) : s.known;
        next[scope] = { ...s, fields: rebuilt.fields, known };
      }
      if (JSON.stringify(next) === JSON.stringify(cfg)) continue; // nothing to change (older rows stay as they are too)
      next.rev = (cfg.rev || 1) + 1;
      await row.update({ config: next });
      changed += 1;
    }
    invalidate();
    if (changed) {
      await Promise.resolve(d.hooks?.run?.('audit.event', {
        action: 'api.fields.sync', category: 'api', status: 'success', user, entityType: 'api-version', entityLabel: 'Response fields',
        meta: { settings: changed, ...(rename ? { renamed: `${rename.uid}.${rename.from} → ${rename.to}` } : {}) },
      })).catch(() => {});
    }
    return changed;
  }
  d.hooks?.register?.('schema.changed', async ({ action, kind, uid, before, after, user }) => {
    invalidate();
    if (!['update', 'delete'].includes(action) || !['content-type', 'component'].includes(kind)) return;
    try {
      await syncAll({ rename: action === 'update' ? findRename(uid, before, after) : null, user });
    } catch (err) {
      console.error('[api-endpoint-management] response-field sync after a schema change failed:', err);
    }
  }, { plugin: 'api-endpoint-management', priority: 80 });

  async function audit(version, target, before, after, user, extra = {}) {
    await Promise.resolve(d.hooks?.run?.('audit.event', {
      action: 'api.fields.update', category: 'api', status: 'success', user, entityType: 'api-version', entityId: version.id, entityLabel: `API ${version.name} · ${target}`,
      before, after, meta: { version: version.name, target, ...extra },
    })).catch(() => {});
  }

  return {
    get, invalidate, forVersion, effective, contentTree, contentConfig, contentPaths, stale, moduleTargets, moduleTree, normalize, knownOf, syncAll, MAX_DEPTH, SCOPES,

    /** Relations to load for a configured response of a content type (merged into ?populate by the API). */
    async populateFor(version, uid, scope) {
      const schema = schemaOf(uid);
      const node = schema ? await effective(version, uid, scopeOf(schema, scope)) : null;
      return node ? relationNames(schema, node) : null;
    },

    /**
     * Shape a content response for this version. scope: list ("All posts") | single ("Single post"); left out,
     * an array is a list and one entry a single post. Not configured → unchanged. The data is a copy: nothing
     * is written back.
     */
    async shapeContent({ version, schema, data, live = true, richText = null, scope = null }) {
      if (!version || data == null) return data;
      const node = await effective(version, schema.uid, scopeOf(schema, scope, data));
      if (!node) return data;
      const list = Array.isArray(data) ? data : [data];
      const shaped = await shapeRows(version, schema, list, node, { live, richText, policy: policyOf(node.policy) }, 0);
      return Array.isArray(data) ? shaped : shaped[0];
    },

    /** Hide-list of a module endpoint for this version → function(body) or null. */
    async moduleShaper(version, endpointId) {
      const target = targetForEndpoint(endpointId);
      if (!version || !target) return null;
      const cfg = await get(version.id, target);
      if (!cfg?.hidden?.length) return null;
      const tree = hiddenTree(cfg.hidden);
      return (body) => (body && typeof body === 'object' && 'data' in body ? { ...body, data: prune(body.data, tree) } : body);
    },
    /** For the docs: the documented example with hidden keys removed. */
    async exampleFor(version, e) {
      const s = await this.moduleShaper(version, e.id);
      return s && e.response ? s(e.response) : e.response;
    },

    /** Save (or clear with config = null) a module target, or a whole content type (null = both responses). */
    async save(version, target, cfg, { user = null } = {}) {
      const before = await get(version.id, target);
      const row = await ApiFieldConfig.findOne({ where: { versionId: version.id, target } });
      if (row) await row.update({ config: cfg, updatedById: user?.id || null });
      else await ApiFieldConfig.create({ versionId: version.id, target, config: cfg, updatedById: user?.id || null });
      invalidate(version.id);
      await audit(version, target, before ? { configured: true } : { configured: false }, cfg ? { configured: true, ...(cfg.hidden ? { hidden: cfg.hidden } : {}) } : { configured: false });
    },

    /**
     * Save one response ("list" / "single") of a content type. node = { fields } from contentConfig, or null to
     * send every field again. The other response is left as it is.
     */
    async saveScope(version, uid, scope, node, { policy = null, user = null } = {}) {
      if (!SCOPES[scope]) throw new ValidationError({ scope: 'Unknown response.' }, 'Unknown response.');
      const before = normalize(await get(version.id, uid));
      const next = { v: 2, rev: (before?.rev || 0) + 1, list: before?.list || null, single: before?.single || null };
      next[scope] = node ? { fields: node.fields, policy: policyOf(policy), known: knownOf(buildTree(uid, version, await sizesNow())), savedAt: new Date().toISOString() } : null;
      const cfg = next.list || next.single ? next : null;
      const row = await ApiFieldConfig.findOne({ where: { versionId: version.id, target: uid } });
      if (row) await row.update({ config: cfg, updatedById: user?.id || null });
      else await ApiFieldConfig.create({ versionId: version.id, target: uid, config: cfg, updatedById: user?.id || null });
      invalidate(version.id);
      await audit(version, uid,
        { configured: Boolean(before?.[scope]), ...(before?.[scope] ? { fields: contentPaths(before[scope]), policy: policyOf(before[scope].policy) } : {}) },
        { configured: Boolean(node), ...(node ? { fields: contentPaths(node), policy: policyOf(policy) } : {}) },
        user, { scope, rev: next.rev });
      return cfg;
    },

    /** Copy every response-field setting of one version to another. */
    async copy(from, to, { user = null } = {}) {
      const src = await ApiFieldConfig.findAll({ where: { versionId: from.id } });
      for (const r of src) {
        const row = await ApiFieldConfig.findOne({ where: { versionId: to.id, target: r.target } });
        if (row) await row.update({ config: r.config, updatedById: user?.id || null });
        else await ApiFieldConfig.create({ versionId: to.id, target: r.target, config: r.config, updatedById: user?.id || null });
      }
      invalidate(to.id);
      await Promise.resolve(d.hooks?.run?.('audit.event', { action: 'api.fields.copy', category: 'api', status: 'success', user, entityType: 'api-version', entityId: to.id, entityLabel: `API ${to.name}`, meta: { from: from.name, to: to.name, targets: src.length } })).catch(() => {});
      return src.length;
    },
  };
}

export default createFieldConfig;
