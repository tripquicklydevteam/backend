/**
 * Admin list filters — turns the "Filters" panel rows (?f[0][field]=…&f[0][op]=…&f[0][value]=…)
 * into the Strapi-style `filters` object understood by entryService.findMany.
 */
import registry from '../models/registry.js';
import { User } from '../models/index.js';
import { FK_RELATIONS, USER_TARGET } from './fieldTypes.js';
import { displayField } from './entryService.js';

export const OPS = {
  text: ['$contains', '$notContains', '$eq', '$ne', '$startsWith', '$endsWith', '$null', '$notNull'],
  number: ['$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$between', '$null', '$notNull'],
  date: ['$eq', '$gt', '$lt', '$between', '$null', '$notNull'],
  boolean: ['$eq'],
  enum: ['$eq', '$ne', '$null', '$notNull'],
  relation: ['$eq', '$null', '$notNull'],
  media: ['$notNull', '$null'],
};
const KIND = {
  string: 'text', text: 'text', email: 'text', uid: 'text', richtext: 'text', password: null,
  integer: 'number', biginteger: 'number', decimal: 'number', float: 'number',
  date: 'date', datetime: 'date', time: 'text', boolean: 'boolean', enumeration: 'enum',
};
const NO_VALUE = new Set(['$null', '$notNull']);
const MAX_ROWS = 10;
const MAX_OPTIONS = 300;
const humanize = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

async function relationOptions(target) {
  if (target === USER_TARGET) {
    const users = await User.findAll({ attributes: ['id', 'firstname', 'lastname', 'email'], limit: MAX_OPTIONS, order: [['firstname', 'ASC']] });
    return users.map((u) => ({ value: String(u.id), label: [u.firstname, u.lastname].filter(Boolean).join(' ') || u.email }));
  }
  const t = registry.get(target);
  if (!t) return null;
  const main = displayField(t.schema);
  if ((await t.model.count()) > MAX_OPTIONS) return null; // too many → filter by id
  const rows = await t.model.findAll({ attributes: ['id', ...(main ? [main] : [])], order: [[main || 'id', 'ASC']], limit: MAX_OPTIONS });
  return rows.map((r) => ({ value: String(r.id), label: (main && r.get(main)) || `#${r.id}` }));
}

export const listFilterService = {
  /** Fields the user can filter on, with their kind, operators and select options. */
  async fieldsFor(schema) {
    const fields = [];
    for (const [name, attr] of Object.entries(schema.attributes)) {
      let kind = KIND[attr.type] || null;
      let options;
      if (attr.type === 'enumeration') {
        if (attr.multiple) continue;
        options = attr.enum.map((v) => ({ value: v, label: v }));
      } else if (attr.type === 'boolean') {
        options = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
      } else if (attr.type === 'relation') {
        if (!FK_RELATIONS.has(attr.relation)) continue;
        kind = 'relation';
        options = await relationOptions(attr.target);
        if (!options) kind = 'number'; // fall back to "id is …"
      } else if (attr.type === 'media') {
        if (attr.multiple) continue;
        kind = 'media';
      }
      if (!kind) continue;
      fields.push({ name, label: humanize(name), kind, type: attr.type, ...(options ? { options } : {}) });
    }
    if (schema.kind !== 'singleType') fields.push({ name: 'isFeatured', label: 'Featured', kind: 'boolean', type: 'boolean', group: 'system', options: [{ value: 'true', label: 'Yes ★' }, { value: 'false', label: 'No' }] });
    fields.push({ name: 'id', label: 'ID', kind: 'number', type: 'integer', group: 'system' });
    fields.push({ name: 'createdById', label: 'Created by', kind: 'relation', type: 'relation', group: 'system', options: await relationOptions(USER_TARGET) });
    fields.push({ name: 'createdAt', label: 'Created', kind: 'date', type: 'datetime', group: 'system' });
    fields.push({ name: 'updatedAt', label: 'Updated', kind: 'date', type: 'datetime', group: 'system' });
    if (schema.draftAndPublish) fields.push({ name: 'publishedAt', label: 'Published', kind: 'date', type: 'datetime', group: 'system' });
    fields.forEach((f) => { f.ops = OPS[f.kind]; });
    return fields;
  },

  /**
   * Validate panel rows → { rows (clean, for the UI), filters (for findMany), problems }.
   * Invalid rows are dropped with a message instead of failing the whole page.
   */
  build(fields, rawRows, logic = 'and') {
    const byName = new Map(fields.map((f) => [f.name, f]));
    const list = Array.isArray(rawRows) ? rawRows : rawRows && typeof rawRows === 'object' ? Object.values(rawRows) : [];
    const rows = [];
    const conds = [];
    const problems = [];
    for (const r of list.slice(0, MAX_ROWS)) {
      if (!r || typeof r !== 'object') continue;
      const field = byName.get(String(r.field || ''));
      if (!field) continue;
      const op = field.ops.includes(r.op) ? r.op : field.ops[0];
      const value = String(r.value ?? '').trim();
      const value2 = String(r.value2 ?? '').trim();
      const row = { field: field.name, op, value, value2 };
      if (NO_VALUE.has(op)) {
        rows.push(row);
        conds.push({ [field.name]: { [op]: true } });
        continue;
      }
      if (!value || (op === '$between' && !value2)) continue; // incomplete row: ignore silently
      let cond;
      if (field.kind === 'number' || (field.kind === 'relation' && !field.options)) {
        const a = Number(value);
        const b = Number(value2);
        if (!Number.isFinite(a) || (op === '$between' && !Number.isFinite(b))) { problems.push(`${field.label}: “${value}” is not a number.`); continue; }
        cond = op === '$between' ? { $between: [Math.min(a, b), Math.max(a, b)] } : { [op]: a };
      } else if (field.kind === 'boolean') {
        cond = { $eq: value === 'true' };
      } else if (field.kind === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || (op === '$between' && !/^\d{4}-\d{2}-\d{2}$/.test(value2))) { problems.push(`${field.label}: use a valid date.`); continue; }
        if (field.type === 'date') {
          cond = op === '$between' ? { $between: [value, value2].sort() } : { [op]: value };
        } else {
          // Date-time columns: whole days in the app time zone (process TZ = APP_TIMEZONE).
          const start = (d) => new Date(`${d}T00:00:00`);
          const next = (d) => { const x = start(d); x.setDate(x.getDate() + 1); return x; };
          const [lo, hi] = [value, value2].sort();
          if (op === '$eq') cond = { $gte: start(value), $lt: next(value) };
          else if (op === '$gt') cond = { $gte: next(value) };
          else if (op === '$lt') cond = { $lt: start(value) };
          else cond = { $gte: start(lo), $lt: next(hi) };
        }
      } else {
        cond = { [op]: value };
      }
      rows.push(row);
      conds.push({ [field.name]: cond });
    }
    const filters = conds.length ? { [logic === 'or' ? '$or' : '$and']: conds } : undefined;
    return { rows, filters, problems };
  },

  /** Short human label for a chip, e.g. “Region is National”. */
  describe(fields, row) {
    const f = fields.find((x) => x.name === row.field);
    if (!f) return '';
    const optLabel = (v) => f.options?.find((o) => o.value === v)?.label || v;
    const date = f.kind === 'date';
    const words = {
      $contains: 'contains', $notContains: 'does not contain', $eq: date ? 'is on' : 'is', $ne: 'is not', $startsWith: 'starts with', $endsWith: 'ends with',
      $null: f.kind === 'media' ? 'is missing' : 'is empty', $notNull: f.kind === 'media' ? 'is set' : 'is not empty',
      $gt: date ? 'is after' : '>', $gte: '≥', $lt: date ? 'is before' : '<', $lte: '≤', $between: 'is between',
    };
    if (NO_VALUE.has(row.op)) return `${f.label} ${words[row.op]}`;
    if (row.op === '$between') return `${f.label} ${words.$between} ${row.value} and ${row.value2}`;
    return `${f.label} ${words[row.op]} “${optLabel(row.value)}”`;
  },
};

export default listFilterService;
