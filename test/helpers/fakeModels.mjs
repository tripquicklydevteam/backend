/**
 * In-memory stand-ins for the Sequelize models used by customer sign-in (CustomerAccount, CustomerOtp,
 * CustomerSession). Enough of findOne / findByPk / count / create / update / increment for auth.js —
 * so the sign-in flows can be tested without a database.
 */
import { Op } from 'sequelize';

const val = (v) => (v instanceof Date ? v.getTime() : v);

function matchValue(actual, cond) {
  if (cond === null) return actual === null || actual === undefined;
  if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
    for (const sym of Object.getOwnPropertySymbols(cond)) {
      const c = val(cond[sym]); const a = val(actual);
      if (sym === Op.gt && !(a > c)) return false;
      if (sym === Op.gte && !(a >= c)) return false;
      if (sym === Op.lt && !(a < c)) return false;
      if (sym === Op.lte && !(a <= c)) return false;
      if (sym === Op.ne && a === c) return false;
      if (sym === Op.in && !cond[sym].includes(actual)) return false;
    }
    return true;
  }
  return val(actual) === val(cond);
}
const matches = (row, where = {}) => Object.entries(where).every(([k, c]) => matchValue(row[k], c));

export function fakeModel(clock) {
  const rows = [];
  let nextId = 1;
  const wrap = (data) => {
    const r = { ...data };
    Object.defineProperties(r, {
      set: { value(o) { Object.assign(r, o); } },
      save: { value: async () => r },
      update: { value: async (o) => { Object.assign(r, o); return r; } },
      destroy: { value: async () => { rows.splice(rows.indexOf(r), 1); } },
      get: { value: () => ({ ...r }) },
    });
    return r;
  };
  const sorted = (list, order) => {
    if (order?.[0]?.[0] === 'id') list.sort((a, b) => (order[0][1] === 'DESC' ? b.id - a.id : a.id - b.id));
    return list;
  };
  return {
    rows,
    async create(data) { const r = wrap({ id: nextId++, createdAt: clock(), updatedAt: clock(), deletedAt: null, ...data }); rows.push(r); return r; },
    async findOne({ where, order } = {}) { return sorted(rows.filter((r) => matches(r, where)), order)[0] || null; },
    async findAll({ where, order } = {}) { return sorted(rows.filter((r) => matches(r, where)), order); },
    async findByPk(id) { return rows.find((r) => r.id === Number(id)) || null; },
    async count({ where } = {}) { return rows.filter((r) => matches(r, where)).length; },
    async update(values, { where } = {}) { const hit = rows.filter((r) => matches(r, where)); hit.forEach((r) => Object.assign(r, values)); return [hit.length]; },
    async increment(field, { where } = {}) { rows.filter((r) => matches(r, where)).forEach((r) => { r[field] = (r[field] || 0) + 1; }); },
  };
}

/** Plain passwords service: hash = "h:" + password. */
export const fakePasswords = {
  validate: async () => [],
  hash: async (p) => `h:${p}`,
  compare: async (p, h) => h === `h:${p}`,
};
