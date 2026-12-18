/**
 * Tree content types (Package Category, Destination, Hotel Category, Homestays & Villas Category …):
 * every entry may have a `parent` of the same type. Filters use "parent logic": choosing an entry also
 * matches everything below it (Adventure → Trekking → Himalayan Treks).
 *
 *   await taxonomyTree.rows('package-category')            → published entries [{ id, name, slug, parentId, level, path, … }]
 *   await taxonomyTree.resolve('destination', 'kerala,12')  → [Set(ids of Kerala and below), Set(12 and below)] (unknown → empty set)
 */
import registry from '../models/registry.js';

const MAX_ROWS = 20_000;

/** Published, not-trashed entries of a tree type (plain objects). */
async function rows(uid) {
  const schema = registry.getSchema(uid);
  const model = registry.getModel(uid);
  if (!schema || !model) return [];
  const attrs = Object.keys(model.rawAttributes);
  const pick = ['id', 'name', 'slug', 'parent_id', 'level', 'full_path', 'region', 'kind', 'code', 'sort_order'].filter((a) => attrs.includes(a));
  const where = schema.draftAndPublish && attrs.includes('status') ? { status: 'published' } : {};
  const list = await model.findAll({ attributes: pick, where, raw: true, limit: MAX_ROWS });
  return list.map((r) => ({
    id: r.id, name: r.name ?? null, slug: r.slug ?? null, parentId: r.parent_id ?? null,
    ...(r.level !== undefined ? { level: r.level } : {}), ...(r.full_path !== undefined ? { path: r.full_path } : {}),
    ...(r.region !== undefined ? { region: r.region } : {}), ...(r.kind !== undefined ? { kind: r.kind } : {}),
    ...(r.code !== undefined ? { code: r.code } : {}), ...(r.sort_order !== undefined ? { sortOrder: r.sort_order } : {}),
  }));
}

/** Ids of `rootId` and every entry below it. */
function descendants(list, rootId) {
  const children = new Map();
  for (const r of list) if (r.parentId) (children.get(r.parentId) || children.set(r.parentId, []).get(r.parentId)).push(r.id);
  const out = new Set([rootId]);
  const stack = [rootId];
  while (stack.length) for (const c of children.get(stack.pop()) || []) if (!out.has(c)) { out.add(c); stack.push(c); }
  return out;
}

/** "a,b" / ["a","b"] → ['a','b'] (ids or slugs, trimmed, max 50). */
const values = (v) => [].concat(v ?? []).flatMap((x) => String(x).split(',')).map((x) => x.trim()).filter(Boolean).slice(0, 50);

/**
 * Each value (id or slug) → the set of entry ids it stands for: itself and everything below it.
 * An unknown value gives an empty set (so a filter on it matches nothing).
 */
async function resolve(uid, input, list = null) {
  const wanted = values(input);
  if (!wanted.length) return [];
  const all = list || (await rows(uid));
  return wanted.map((v) => {
    const hit = all.find((r) => (/^\d+$/.test(v) ? r.id === Number(v) : r.slug === v));
    return hit ? descendants(all, hit.id) : new Set();
  });
}

/** Entries as a tree order (parents before children) with depth — for filter lists. */
function ordered(list) {
  const byParent = new Map();
  for (const r of list) (byParent.get(r.parentId || 0) || byParent.set(r.parentId || 0, []).get(r.parentId || 0)).push(r);
  const ids = new Set(list.map((r) => r.id));
  const sort = (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name));
  const out = [];
  const walk = (parent, depth) => { for (const r of (byParent.get(parent) || []).sort(sort)) { out.push({ ...r, depth }); walk(r.id, depth + 1); } };
  walk(0, 0);
  // Entries whose parent is unpublished / trashed: shown at the top level.
  for (const r of list.filter((x) => x.parentId && !ids.has(x.parentId)).sort(sort)) if (!out.some((o) => o.id === r.id)) { out.push({ ...r, depth: 0 }); walk(r.id, 1); }
  return out;
}

export const taxonomyTree = { rows, resolve, descendants, ordered, values };
export default taxonomyTree;
