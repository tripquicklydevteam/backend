/**
 * Destination hierarchy — Country › Zone › State › Place / Location.
 *
 *  • Every destination has a level and (except countries) a parent exactly one level up.
 *  • The country "India" (code IN) and everything under it is **National**;
 *    every other country and its descendants is **International**.
 *  • `full_path` ("India › North India › Himachal Pradesh › Manali") and `region`
 *    are computed on save and kept in sync for all descendants when a parent changes.
 */
import { Op } from 'sequelize';
import registry from '../models/registry.js';
import hooks from './hooks.js';
import { ValidationError } from './errors.js';

export const DESTINATION_UID = 'destination';
export const LEVELS = ['Country', 'Zone', 'State', 'Place'];
export const NATIONAL_COUNTRY = { name: 'india', code: 'IN' };
const SEP = ' › ';
const MAX_DEPTH = LEVELS.length;

const model = () => registry.getModel(DESTINATION_UID);
const isNational = (country) =>
  String(country?.code || '').trim().toUpperCase() === NATIONAL_COUNTRY.code || String(country?.name || '').trim().toLowerCase() === NATIONAL_COUNTRY.name;

/** Ancestors from the root country down to (not including) `parentId`'s child. */
async function chain(parentId) {
  const out = [];
  let id = parentId;
  for (let i = 0; id && i < MAX_DEPTH + 1; i += 1) {
    const row = await model().findByPk(id, { paranoid: false });
    if (!row) break;
    out.unshift(row.get({ plain: true }));
    id = row.parent_id;
  }
  return out;
}

function compute(self, ancestors) {
  const path = [...ancestors.map((a) => a.name), self.name].filter(Boolean).join(SEP);
  const country = ancestors[0] || self;
  return { full_path: path.slice(0, 1000), region: isNational(country) ? 'National' : 'International' };
}

/** Validate level / parent and fill the computed columns (entry.beforeSave). */
async function beforeSave({ uid, columns, id, existingRow }) {
  if (uid !== DESTINATION_UID) return;
  const cur = { ...(existingRow || {}), ...columns };
  const level = cur.level || 'Country';
  if (!columns.level && !existingRow) columns.level = level;
  const errors = {};
  const idx = LEVELS.indexOf(level);
  if (idx === -1) errors.level = `Level must be one of ${LEVELS.join(', ')}.`;
  const parentId = cur.parent_id || null;
  let ancestors = [];
  if (idx === 0) {
    if (parentId) errors.parent = 'A Country cannot have a parent.';
  } else if (idx > 0) {
    if (!parentId) errors.parent = `A ${level} needs a parent ${LEVELS[idx - 1]}.`;
    else if (id && Number(parentId) === Number(id)) errors.parent = 'A destination cannot be its own parent.';
    else {
      const parent = await model().findByPk(parentId);
      if (!parent) errors.parent = 'The parent destination does not exist (or is in the Trash).';
      else if (parent.level !== LEVELS[idx - 1]) {
        errors.parent = `The parent of a ${level} must be a ${LEVELS[idx - 1]} — “${parent.name}” is a ${parent.level}.`;
      } else ancestors = await chain(parent.id);
    }
  }
  // Changing the level of a destination that already has children would break their chain.
  if (id && existingRow && columns.level && columns.level !== existingRow.level) {
    const children = await model().count({ where: { parent_id: id } });
    if (children) errors.level = `This ${existingRow.level} has ${children} child destination${children === 1 ? '' : 's'}; move them first before changing its level.`;
  }
  if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
  Object.assign(columns, compute({ name: cur.name, code: cur.code }, ancestors));
  if (idx === 0) columns.code = cur.code ? String(cur.code).trim().toUpperCase().slice(0, 10) : cur.code ?? null;
}

/** After a rename / move, refresh full_path & region of every descendant. */
async function cascade(rootId) {
  let frontier = [rootId];
  for (let depth = 0; frontier.length && depth < MAX_DEPTH; depth += 1) {
    const children = await model().findAll({ where: { parent_id: { [Op.in]: frontier } }, paranoid: false });
    for (const child of children) {
      const ancestors = await chain(child.parent_id);
      const next = compute(child.get({ plain: true }), ancestors);
      if (next.full_path !== child.full_path || next.region !== child.region) await model().update(next, { where: { id: child.id }, paranoid: false, silent: true });
    }
    frontier = children.map((c) => c.id);
  }
}

async function afterUpdate({ uid, id, before, after }) {
  if (uid !== DESTINATION_UID) return;
  const changed = ['name', 'code', 'parent'].some((k) => JSON.stringify(before?.data?.[k]) !== JSON.stringify(after?.data?.[k]));
  if (changed) await cascade(id);
}

let registered = false;
export const destinationService = {
  LEVELS,
  register() {
    if (registered) return;
    registered = true;
    hooks.register('entry.beforeSave', beforeSave, { plugin: 'core', priority: 20 });
    hooks.register('entry.afterUpdate', afterUpdate, { plugin: 'core', priority: 20 });
  },
  cascade,
};

export default destinationService;
