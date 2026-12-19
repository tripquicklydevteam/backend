/**
 * Package Category hierarchy — unlimited nesting:
 *   Main Category › Subcategory › Sub-item category › … ("n" levels)
 *
 *  • A category with no parent is a Main Category (level 1); every child is one level deeper.
 *  • `level` and `full_path` ("Adventure › Trekking › Himalayan Treks") are computed on save
 *    and kept in sync for all descendants when a category is renamed or moved.
 *  • A category cannot be its own parent or be moved under one of its own subcategories.
 */
import { Op } from 'sequelize';
import registry from '../models/registry.js';
import hooks from './hooks.js';
import { ValidationError } from './errors.js';

export const PACKAGE_CATEGORY_UID = 'package-category';
/**
 * Content types that use the same unlimited parent › child tree (field "parent" + read-only level / full_path):
 * Package Category, and the Hotel Category & Hotel Location (and Homestays & Villas Category / Location) types of WooCommerce › Hotel.
 */
const TREES = { 'package-category': 'category', 'hotel-category': 'category', 'hotel-location': 'location', 'homestay-category': 'category', 'homestay-location': 'location' };
export const isTreeType = (uid) => Object.hasOwn(TREES, uid);
export const registerTreeType = (uid, noun = 'item') => { TREES[uid] = noun; };
const SEP = ' › ';
const GUARD = 500; // safety stop for broken data (not a level limit)

const model = (uid = PACKAGE_CATEGORY_UID) => registry.getModel(uid);

/** Ancestors from the main category down to `parentId` (inclusive). Detects loops. */
async function chain(parentId, selfId = null, uid = PACKAGE_CATEGORY_UID) {
  const out = [];
  const seen = new Set();
  let id = parentId;
  for (let i = 0; id && i < GUARD; i += 1) {
    if (selfId && Number(id) === Number(selfId)) return { loop: true, ancestors: out };
    if (seen.has(Number(id))) return { loop: true, ancestors: out };
    seen.add(Number(id));
    const row = await model(uid).findByPk(id, { paranoid: false });
    if (!row) break;
    out.unshift(row.get({ plain: true }));
    id = row.parent_id;
  }
  return { loop: false, ancestors: out };
}

const compute = (name, ancestors) => ({
  level: ancestors.length + 1,
  full_path: [...ancestors.map((a) => a.name), name].filter(Boolean).join(SEP).slice(0, 1000),
});

/** Validate the parent and fill level / full_path (entry.beforeSave). */
async function beforeSave({ uid, columns, id, existingRow }) {
  const noun = TREES[uid];
  if (!noun || !registry.has(uid)) return;
  const cur = { ...(existingRow || {}), ...columns };
  const parentId = cur.parent_id || null;
  let ancestors = [];
  if (parentId) {
    if (id && Number(parentId) === Number(id)) throw new ValidationError({ parent: `A ${noun} cannot be its own parent.` }, `A ${noun} cannot be its own parent.`);
    const parent = await model(uid).findByPk(parentId);
    if (!parent) throw new ValidationError({ parent: `The parent ${noun} does not exist (or is in the Trash).` }, `The parent ${noun} does not exist (or is in the Trash).`);
    const res = await chain(parentId, id, uid);
    if (res.loop) {
      const msg = `“${parent.name}” is inside this ${noun}, so it cannot be its parent.`;
      throw new ValidationError({ parent: msg }, msg);
    }
    ancestors = res.ancestors;
  }
  Object.assign(columns, compute(cur.name, ancestors));
}

/** After a rename / move, refresh level & full_path of every descendant (any depth). */
async function cascade(rootId, uid = PACKAGE_CATEGORY_UID) {
  let frontier = [rootId];
  const done = new Set([Number(rootId)]);
  for (let depth = 0; frontier.length && depth < GUARD; depth += 1) {
    const children = await model(uid).findAll({ where: { parent_id: { [Op.in]: frontier } }, paranoid: false });
    const next = [];
    for (const child of children) {
      if (done.has(Number(child.id))) continue;
      done.add(Number(child.id));
      const { ancestors } = await chain(child.parent_id, null, uid);
      const v = compute(child.name, ancestors);
      if (v.full_path !== child.full_path || Number(v.level) !== Number(child.level)) await model(uid).update(v, { where: { id: child.id }, paranoid: false, silent: true });
      next.push(child.id);
    }
    frontier = next;
  }
}

async function afterUpdate({ uid, id, before, after }) {
  if (!TREES[uid] || !registry.has(uid)) return;
  const changed = ['name', 'parent'].some((k) => JSON.stringify(before?.data?.[k]) !== JSON.stringify(after?.data?.[k]));
  if (changed) await cascade(id, uid);
}

/**
 * Set level & full_path right on every entry where they differ from its place in the tree (older installs counted
 * Hotel Location levels from 0). Reads each type once; writes only wrong rows. Returns how many were corrected.
 */
async function repair() {
  let fixed = 0;
  for (const uid of Object.keys(TREES)) {
    if (!registry.has(uid) || !model(uid)?.rawAttributes?.parent_id || !model(uid).rawAttributes.level) continue;
    const rows = await model(uid).findAll({ attributes: ['id', 'name', 'parent_id', 'level', 'full_path'], paranoid: false, raw: true });
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    for (const r of rows) {
      const ancestors = [];
      const seen = new Set([Number(r.id)]);
      let p = r.parent_id ? byId.get(Number(r.parent_id)) : null;
      while (p && !seen.has(Number(p.id))) { seen.add(Number(p.id)); ancestors.unshift(p); p = p.parent_id ? byId.get(Number(p.parent_id)) : null; }
      if (p) continue; // a loop: leave it for the editor
      const v = compute(r.name, ancestors);
      if (Number(r.level) === v.level && r.full_path === v.full_path) continue;
      await model(uid).update(v, { where: { id: r.id }, paranoid: false, silent: true });
      fixed += 1;
    }
  }
  return fixed;
}

let registered = false;
export const packageCategoryService = {
  register() {
    if (registered) return;
    registered = true;
    hooks.register('entry.beforeSave', beforeSave, { plugin: 'core', priority: 20 });
    hooks.register('entry.afterUpdate', afterUpdate, { plugin: 'core', priority: 20 });
  },
  cascade,
  repair,
};

export default packageCategoryService;
