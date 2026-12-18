/**
 * Dynamic entry service — CRUD for every runtime content type.
 * Handles input coercion & validation, UID generation, rich-text sanitising,
 * relation links, media/relation population, filtering/sorting/pagination,
 * draft & publish, and emits lifecycle hooks consumed by plugins.
 */
import { Op } from 'sequelize';
import sanitizeHtml from 'sanitize-html';
import sequelize, { likeOp } from '../config/database.js';
import registry from '../models/registry.js';
import { Media, User } from '../models/index.js';
import { FK_RELATIONS, LINK_RELATIONS, USER_TARGET, columnName, defaultValueFor } from './fieldTypes.js';
import { ValidationError, notFound, badRequest } from './errors.js';
import { slugify } from './crypto.js';
import hooks from './hooks.js';
import settingsService from './settingsService.js';
import { formatRichText } from './richTextService.js';
import { sortItems } from './itemOrder.js';

const getComp = (uid) => registry.getComponent(uid);

const SANITIZE_OPTIONS = {
  allowedTags: [
    ...sanitizeHtml.defaults.allowedTags,
    'img', 'h1', 'h2', 'span', 'u', 's', 'figure', 'figcaption', 'video', 'source',
  ],
  allowedAttributes: {
    a: ['href', 'name', 'target', 'rel', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
    video: ['src', 'controls', 'width', 'height', 'poster'],
    source: ['src', 'type'],
    '*': ['class', 'id'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  // Normalise browser contenteditable output to portable, semantic HTML that
  // React (html-react-parser) and Flutter (flutter_widget_from_html) render well.
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }),
    b: 'strong',
    i: 'em',
    strike: 's',
    div: 'p',
  },
  // Drop empty paragraphs / spans left behind by the editor.
  exclusiveFilter: (frame) => ['p', 'span'].includes(frame.tag) && !frame.text.trim() && !(frame.mediaChildren && frame.mediaChildren.length),
};

const SYSTEM_SORTABLE = { id: 'id', createdAt: 'createdAt', updatedAt: 'updatedAt', publishedAt: 'publishedAt', scheduledAt: 'scheduledAt', status: 'status', createdById: 'createdById', isFeatured: 'isFeatured' };
export const STATUSES = ['draft', 'scheduled', 'published'];
/** Smallest gap between "now" and a schedule time (a past/near time publishes immediately, like WordPress). */
const SCHEDULE_GRACE_MS = 30_000;
const TEXT_TYPES = new Set(['string', 'text', 'email', 'uid', 'enumeration', 'richtext']);
const DISPLAY_CANDIDATES = ['full_path', 'title', 'name', 'label', 'heading', 'headline'];

const toBool = (v) => v === true || v === 1 || ['true', '1', 'on', 'yes'].includes(String(v).toLowerCase());

/** Drop read-only fields from user input — they are computed by the system (entry.beforeSave hooks). */
function stripReadOnly(schema, input) {
  if (!input || typeof input !== 'object') return input;
  const ro = Object.entries(schema.attributes).filter(([, a]) => a.readOnly).map(([n]) => n);
  if (!ro.length) return input;
  const copy = { ...input };
  ro.forEach((n) => { delete copy[n]; });
  return copy;
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ── helpers ───────────────────────────────────────────────────────────────────
function entryFor(uid) {
  const entry = registry.get(uid);
  if (!entry) throw notFound(`Content type "${uid}"`);
  return entry;
}

const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

const toId = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(typeof v === 'object' ? v.id : v);
  return Number.isInteger(n) && n > 0 ? n : NaN;
};

function toIdList(v) {
  if (v === null || v === undefined || v === '') return [];
  let list = v;
  if (typeof v === 'string') {
    try { list = JSON.parse(v); } catch { list = v.split(','); }
  }
  if (list && !Array.isArray(list) && typeof list === 'object') list = list.set ?? list.connect ?? [list];
  if (!Array.isArray(list)) list = [list];
  return list.map(toId);
}

/** Field used as a human label for entries of a schema. */
export function displayField(schema) {
  for (const c of DISPLAY_CANDIDATES) if (schema.attributes[c] && TEXT_TYPES.has(schema.attributes[c].type)) return c;
  const first = Object.entries(schema.attributes).find(([, a]) => ['string', 'uid', 'email'].includes(a.type));
  return first ? first[0] : null;
}

function mediaMatchesAllowed(media, allowed) {
  if (!allowed || !allowed.length) return true;
  const kind = media.mime.startsWith('image/') ? 'images' : media.mime.startsWith('video/') ? 'videos' : 'files';
  return allowed.includes(kind);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const toDateOnly = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  return DATE_RE.test(s) && !Number.isNaN(Date.parse(s)) ? s : undefined; // undefined = invalid
};

/** Multiple-select enumeration → array of allowed values (keeps the schema's order). */
function coerceEnumList(attr, raw) {
  let list = raw;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { list = list.split(','); }
  }
  if (!Array.isArray(list)) list = [list];
  const values = [...new Set(list.map((v) => String(v).trim()).filter(Boolean))];
  const invalid = values.filter((v) => !attr.enum.includes(v));
  if (invalid.length) return { error: `Not allowed: ${invalid.join(', ')}. Choose from: ${attr.enum.join(', ')}.` };
  if (attr.min !== undefined && values.length < attr.min) return { error: `Select at least ${attr.min}.` };
  if (attr.max !== undefined && values.length > attr.max) return { error: `Select at most ${attr.max}.` };
  return { value: attr.enum.filter((v) => values.includes(v)) };
}

/** Date range → { start, end } (accepts {start,end}, [start,end] or "start/end"). */
function coerceDateRange(attr, raw) {
  let start;
  let end;
  if (Array.isArray(raw)) [start, end] = raw;
  else if (typeof raw === 'object') ({ start, end } = raw);
  else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return coerceDateRange(attr, parsed);
    } catch {
      [start, end] = raw.split(/\s*(?:\/|→|\.\.)\s*/);
    }
  }
  const s = toDateOnly(start);
  const e = toDateOnly(end);
  if (s === undefined || e === undefined) return { error: 'Dates must be in YYYY-MM-DD format.' };
  if (!s && !e) return { value: null };
  if (!s || !e) return { error: 'Both a start and an end date are required.' };
  if (e < s) return { error: 'End date must be on or after the start date.' };
  if (attr.allowSameDay === false && e === s) return { error: 'End date must be after the start date.' };
  return { value: { start: s, end: e } };
}

/**
 * Cross-field date rules for date / datetime siblings:
 *  • afterField  — "must be on or after <field>"   (e.g. end_date ≥ start_date)
 *  • beforeField — "must be before <field>" (strict, e.g. end_date < package_booking_date)
 */
function checkAfterFields(attributes, values, fallback, report) {
  const get = (n) => (values[n] !== undefined ? values[n] : fallback?.[n]);
  const label = (n) => n.replace(/_/g, ' ');
  for (const [name, attr] of Object.entries(attributes)) {
    if (!attr.afterField && !attr.beforeField) continue;
    const mine = get(name);
    if (!mine) continue;
    const t = new Date(mine).getTime();
    if (attr.afterField) {
      const other = get(attr.afterField);
      if (other && t < new Date(other).getTime()) { report(name, `Must be on or after ${label(attr.afterField)}.`); continue; }
    }
    if (attr.beforeField) {
      const other = get(attr.beforeField);
      if (other && t >= new Date(other).getTime()) report(name, `Must be before ${label(attr.beforeField)}.`);
    }
  }
}

/**
 * Repeatable components — "must be after the previous item's <field>" rule
 * (attr.afterPrevious). E.g. Dynamic Pricing: each row's start_date must be
 * later than the previous row's end_date, so windows run in order without overlap.
 */
function checkSequence(componentAttributes, items, basePath, report) {
  const rules = Object.entries(componentAttributes).filter(([, a]) => a.afterPrevious && ['date', 'datetime'].includes(a.type));
  if (!rules.length) return;
  for (let i = 1; i < items.length; i += 1) {
    const cur = items[i];
    const prev = items[i - 1];
    if (!cur || !prev) continue;
    for (const [name, attr] of rules) {
      const mine = cur[name];
      const theirs = prev[attr.afterPrevious];
      if (!mine || !theirs) continue;
      if (new Date(mine).getTime() <= new Date(theirs).getTime()) {
        const shown = attr.type === 'date' ? String(theirs).slice(0, 10) : new Date(theirs).toISOString();
        report(`${basePath}[${i}].${name}`, `Must be after the previous item's ${attr.afterPrevious.replace(/_/g, ' ')} (${shown}).`);
      }
    }
  }
}

/** Coerce a scalar value for one attribute. Returns { value } or { error }. */
/**
 * Admin-written error message for a field rule (Content-Type Builder → field → Error messages), else the default.
 * rule: required | min | max | pattern | unique | invalid. {label}, {min}, {max} are filled in.
 */
function fieldMsg(attr, rule, fallback) {
  const m = attr?.messages?.[rule];
  if (!m) return fallback;
  return String(m).replace(/\{(label|min|max)\}/g, (x, k) => {
    if (k === 'label') return attr.label || attr.description || 'This field';
    const v = k === 'min' ? attr.min ?? attr.minLength : attr.max ?? attr.maxLength;
    return v === undefined ? x : String(v);
  });
}
/** Which rule a built-in message belongs to. */
function ruleOf(message) {
  if (/at least|≥|Needs at least/.test(message)) return 'min';
  if (/at most|≤|Allows at most/.test(message)) return 'max';
  if (/invalid format|valid email|lowercase letters/.test(message)) return 'pattern';
  return 'invalid';
}
function coerceScalar(attr, raw) {
  const r = coerceScalarBase(attr, raw);
  if (r && r.error && attr?.messages) r.error = fieldMsg(attr, ruleOf(r.error), r.error);
  return r;
}
function coerceScalarBase(attr, raw) {
  if (raw === undefined) return { value: undefined };
  if (raw === null || (raw === '' && attr.type !== 'string' && attr.type !== 'text' && attr.type !== 'richtext')) return { value: null };
  if (attr.type === 'enumeration' && attr.multiple) return coerceEnumList(attr, raw);
  if (attr.type === 'daterange') return coerceDateRange(attr, raw);
  switch (attr.type) {
    case 'string':
    case 'text':
    case 'email':
    case 'uid':
    case 'enumeration': {
      if (typeof raw === 'object') return { error: 'Must be a string.' };
      const v = String(raw);
      if (v === '') return { value: null };
      if (attr.minLength !== undefined && v.length < attr.minLength) return { error: `Must be at least ${attr.minLength} characters.` };
      if (attr.maxLength !== undefined && v.length > attr.maxLength) return { error: `Must be at most ${attr.maxLength} characters.` };
      if (attr.type === 'string' && v.length > 1000) return { error: 'Must be at most 1000 characters.' };
      if (attr.regex && !new RegExp(attr.regex).test(v)) return { error: 'Has an invalid format.' };
      if (attr.type === 'email' && !EMAIL_RE.test(v)) return { error: 'Must be a valid email address.' };
      if (attr.type === 'uid' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) return { error: 'Must be lowercase letters, numbers and dashes.' };
      if (attr.type === 'enumeration' && !attr.enum.includes(v)) return { error: `Must be one of: ${attr.enum.join(', ')}.` };
      return { value: v };
    }
    case 'richtext': {
      if (typeof raw === 'object') return { error: 'Must be a string.' };
      const v = String(raw);
      if (v === '') return { value: null };
      return { value: attr.format === 'markdown' ? v : sanitizeHtml(v, SANITIZE_OPTIONS) };
    }
    case 'integer':
    case 'biginteger':
    case 'decimal':
    case 'float': {
      const n = Number(raw);
      if (!Number.isFinite(n)) return { error: 'Must be a number.' };
      if ((attr.type === 'integer' || attr.type === 'biginteger') && !Number.isInteger(n)) return { error: 'Must be a whole number.' };
      if (attr.min !== undefined && n < attr.min) return { error: `Must be ≥ ${attr.min}.` };
      if (attr.max !== undefined && n > attr.max) return { error: `Must be ≤ ${attr.max}.` };
      return { value: n };
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return { value: raw };
      const s = String(raw).toLowerCase();
      if (['true', '1', 'on', 'yes'].includes(s)) return { value: true };
      if (['false', '0', 'off', 'no'].includes(s)) return { value: false };
      return { error: 'Must be true or false.' };
    }
    case 'date': {
      const s = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return { error: 'Must be a date (YYYY-MM-DD).' };
      return { value: s };
    }
    case 'datetime': {
      const d = raw instanceof Date ? raw : new Date(raw);
      if (Number.isNaN(d.getTime())) return { error: 'Must be a valid date/time.' };
      return { value: d };
    }
    case 'time': {
      const s = String(raw);
      if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(s)) return { error: 'Must be a time (HH:mm or HH:mm:ss).' };
      return { value: s.length === 5 ? `${s}:00` : s };
    }
    case 'json': {
      if (typeof raw === 'string') {
        try { return { value: JSON.parse(raw) }; } catch { return { error: 'Must be valid JSON.' }; }
      }
      return { value: raw };
    }
    default:
      return { error: `Unsupported type ${attr.type}` };
  }
}

// ── Population helpers ────────────────────────────────────────────────────────
function collectMediaIds(attributes, data, out) {
  for (const [name, attr] of Object.entries(attributes)) {
    const v = data?.[name];
    if (v === null || v === undefined) continue;
    if (attr.type === 'media') {
      (attr.multiple ? (Array.isArray(v) ? v : []) : [v]).forEach((id) => Number.isInteger(Number(id)) && out.add(Number(id)));
    } else if (attr.type === 'component') {
      const comp = registry.getComponent(attr.component);
      if (!comp) continue;
      (attr.repeatable ? (Array.isArray(v) ? v : []) : [v]).forEach((item) => collectMediaIds(comp.attributes, item, out));
    } else if (attr.type === 'dynamiczone') {
      (Array.isArray(v) ? v : []).forEach((item) => {
        const comp = item && registry.getComponent(item.__component);
        if (comp) collectMediaIds(comp.attributes, item, out);
      });
    }
  }
}

/** Convert rich-text values (also inside components / dynamic zones) to an API format. */
function applyRichText(attributes, data, format) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  for (const [name, attr] of Object.entries(attributes)) {
    const v = out[name];
    if (attr.type === 'richtext') out[name] = formatRichText(v, attr, format);
    else if (attr.type === 'component' && v) {
      const comp = registry.getComponent(attr.component);
      if (!comp) continue;
      out[name] = attr.repeatable ? (Array.isArray(v) ? v : []).map((item) => applyRichText(comp.attributes, item, format)) : applyRichText(comp.attributes, v, format);
    } else if (attr.type === 'dynamiczone' && Array.isArray(v)) {
      out[name] = v.map((item) => {
        const comp = item && registry.getComponent(item.__component);
        return comp ? { __component: item.__component, ...applyRichText(comp.attributes, item, format) } : item;
      });
    }
  }
  return out;
}

function applyMedia(attributes, data, mediaMap) {
  const out = { ...data };
  for (const [name, attr] of Object.entries(attributes)) {
    const v = data?.[name];
    if (attr.type === 'media') {
      if (attr.multiple) out[name] = (Array.isArray(v) ? v : []).map((id) => mediaMap.get(Number(id))).filter(Boolean);
      else out[name] = v ? mediaMap.get(Number(v)) || null : null;
    } else if (attr.type === 'component' && v) {
      const comp = registry.getComponent(attr.component);
      if (!comp) continue;
      // Automatic item order (Content-Type Builder) also applies to entries saved before it was set.
      out[name] = attr.repeatable
        ? sortItems((Array.isArray(v) ? v : []).map((item) => applyMedia(comp.attributes, item, mediaMap)), attr, getComp)
        : applyMedia(comp.attributes, v, mediaMap);
    } else if (attr.type === 'dynamiczone' && v) {
      out[name] = sortItems((Array.isArray(v) ? v : []).map((item) => {
        const comp = item && registry.getComponent(item.__component);
        return comp ? { __component: item.__component, ...applyMedia(comp.attributes, item, mediaMap) } : item;
      }), attr, getComp);
    }
  }
  return out;
}

function publicUser(u) {
  if (!u) return null;
  return { id: u.id, firstname: u.firstname, lastname: u.lastname, username: u.username };
}

async function loadTargets(target, ids, { live, withTrashed = false }) {
  if (!ids.length) return new Map();
  if (target === USER_TARGET) {
    const users = await User.findAll({ where: { id: ids } });
    return new Map(users.map((u) => [u.id, publicUser(u)]));
  }
  const t = registry.get(target);
  if (!t) return new Map();
  const where = { id: ids };
  if (live && t.schema.draftAndPublish) where.status = 'published';
  // The admin editor still sees links to trashed entries (flagged), so saving never drops them.
  const rows = await t.model.findAll({ where, paranoid: !withTrashed });
  return new Map(rows.map((r) => [r.id, r.deletedAt ? { ...shallowFormat(t.schema, r), trashed: true } : shallowFormat(t.schema, r)]));
}

/** Format a related entry without nested population. */
function shallowFormat(schema, row) {
  const raw = row.get({ plain: true });
  const out = { id: raw.id };
  for (const [name, attr] of Object.entries(schema.attributes)) {
    if (attr.private) continue;
    if (attr.type === 'relation') continue;
    if (attr.type === 'media' || attr.type === 'component') continue;
    out[name] = raw[name] ?? null;
  }
  if (schema.draftAndPublish) {
    out.status = raw.status;
    out.publishedAt = raw.publishedAt;
  }
  if (schema.kind !== 'singleType') out.isFeatured = Boolean(raw.isFeatured);
  out.createdAt = raw.createdAt;
  out.updatedAt = raw.updatedAt;
  return out;
}

function parsePopulate(schema, populate) {
  const relationFields = Object.entries(schema.attributes).filter(([, a]) => a.type === 'relation').map(([n]) => n);
  if (!populate) return new Set();
  if (populate === '*' || populate === true || populate === 'true') return new Set(relationFields);
  let list = populate;
  if (typeof populate === 'string') list = populate.split(',');
  else if (!Array.isArray(populate) && typeof populate === 'object') list = Object.keys(populate);
  return new Set(list.map((s) => String(s).trim()).filter((f) => relationFields.includes(f)));
}

// ── Filters / sort ────────────────────────────────────────────────────────────
function filterableField(schema, field) {
  if (SYSTEM_SORTABLE[field]) {
    if (['publishedAt', 'scheduledAt', 'status'].includes(field) && !schema.draftAndPublish) return null;
    if (field === 'isFeatured') return schema.kind === 'singleType' ? null : { key: 'isFeatured', attr: { type: 'boolean' } };
    return { key: SYSTEM_SORTABLE[field], attr: ['id', 'createdById'].includes(field) ? { type: 'integer' } : { type: field === 'status' ? 'string' : 'datetime' } };
  }
  const attr = schema.attributes[field];
  if (!attr) return null;
  if (attr.type === 'relation' && !FK_RELATIONS.has(attr.relation)) return null;
  if (['component', 'dynamiczone', 'json', 'media', 'daterange'].includes(attr.type) && !(attr.type === 'media' && !attr.multiple)) return null;
  if (attr.type === 'enumeration' && attr.multiple) return null;
  return { key: columnName(field, attr), attr };
}

const likeEscape = (v) => String(v).replace(/[\\%_]/g, (c) => `\\${c}`);

function buildCondition(attr, ops) {
  const L = likeOp();
  const notL = L === Op.iLike ? Op.notILike : Op.notLike;
  if (ops === null || typeof ops !== 'object' || Array.isArray(ops)) return { [Op.eq]: ops };
  const cond = {};
  for (const [op, val] of Object.entries(ops)) {
    const list = Array.isArray(val) ? val : String(val).split(',');
    switch (op) {
      case '$eq': cond[Op.eq] = val; break;
      case '$ne': cond[Op.ne] = val; break;
      case '$lt': cond[Op.lt] = val; break;
      case '$lte': cond[Op.lte] = val; break;
      case '$gt': cond[Op.gt] = val; break;
      case '$gte': cond[Op.gte] = val; break;
      case '$in': cond[Op.in] = list; break;
      case '$notIn': cond[Op.notIn] = list; break;
      case '$between': cond[Op.between] = list.slice(0, 2); break;
      case '$contains': cond[L] = `%${likeEscape(val)}%`; break;
      case '$notContains': cond[notL] = `%${likeEscape(val)}%`; break;
      case '$startsWith': cond[L] = `${likeEscape(val)}%`; break;
      case '$endsWith': cond[L] = `%${likeEscape(val)}`; break;
      case '$null': if (String(val) !== 'false') cond[Op.is] = null; else cond[Op.not] = null; break;
      case '$notNull': if (String(val) !== 'false') cond[Op.not] = null; else cond[Op.is] = null; break;
      default: throw badRequest(`Unsupported filter operator "${op}"`);
    }
  }
  return cond;
}

function parseFilters(schema, filters, depth = 0) {
  if (!filters || typeof filters !== 'object') return {};
  if (depth > 4) throw badRequest('Filters are nested too deeply.');
  const where = {};
  const and = [];
  for (const [key, value] of Object.entries(filters)) {
    if (key === '$or' || key === '$and') {
      const parts = (Array.isArray(value) ? value : Object.values(value || {})).map((f) => parseFilters(schema, f, depth + 1));
      and.push({ [key === '$or' ? Op.or : Op.and]: parts });
      continue;
    }
    const f = filterableField(schema, key);
    if (!f) throw badRequest(`Cannot filter on "${key}".`);
    // relation filters: author[id][$eq]=1 or author=1
    let ops = value;
    if (f.attr.type === 'relation' && value && typeof value === 'object' && 'id' in value) ops = value.id;
    and.push({ [f.key]: buildCondition(f.attr, ops) });
  }
  if (and.length) where[Op.and] = and;
  return where;
}

function parseSort(schema, sort) {
  if (!sort) return [['id', 'DESC']];
  const parts = (Array.isArray(sort) ? sort : String(sort).split(',')).map((s) => String(s).trim()).filter(Boolean);
  const order = [];
  for (const part of parts) {
    const [field, dir = 'asc'] = part.split(':');
    const f = filterableField(schema, field);
    if (!f) throw badRequest(`Cannot sort on "${field}".`);
    order.push([f.key, dir.toLowerCase() === 'desc' ? 'DESC' : 'ASC']);
  }
  return order.length ? order : [['id', 'DESC']];
}

// ── Service ───────────────────────────────────────────────────────────────────
export const entryService = {
  displayField,

  /**
   * Coerce + validate input against a schema.
   * @returns {Promise<{ columns: object, links: Record<string, number[]>, raw: object }>}
   */
  async coerceInput(schema, model, input, { partial = false, existingId = null, existingRow = null } = {}) {
    const data = input && typeof input === 'object' ? input : {};
    const errors = {};
    const columns = {};
    const links = {};
    const mediaIds = new Map(); // id → attr (allowedTypes check)
    const relationChecks = []; // { field, target, ids }

    const coerceComponent = (comp, value, path) => {
      if (value === null || value === undefined) return null;
      if (typeof value !== 'object' || Array.isArray(value)) {
        errors[path] = 'Must be an object.';
        return null;
      }
      const out = {};
      for (const [name, attr] of Object.entries(comp.attributes)) {
        const v = value[name];
        if (attr.type === 'component') {
          // Nested component (single or repeatable) — validated recursively.
          const p = `${path}.${name}`;
          const sub = registry.getComponent(attr.component);
          if (!sub) { errors[p] = `Component ${attr.component} is missing.`; continue; }
          let nested = v;
          if (typeof nested === 'string') {
            try { nested = JSON.parse(nested); } catch { errors[p] = 'Invalid component payload.'; continue; }
          }
          if (attr.repeatable) {
            const items = nested === null || nested === undefined ? [] : Array.isArray(nested) ? nested : null;
            if (!items) { errors[p] = 'Must be a list.'; continue; }
            if (attr.min !== undefined && items.length < attr.min) errors[p] = fieldMsg(attr, 'min', `Needs at least ${attr.min} item(s).`);
            if (attr.max !== undefined && items.length > attr.max) errors[p] = fieldMsg(attr, 'max', `Allows at most ${attr.max} item(s).`);
            const mapped = sortItems(items.map((item, i) => coerceComponent(sub, item, `${p}[${i}]`)), attr, getComp);
            checkSequence(sub.attributes, mapped, p, (k, msg) => { if (!errors[k]) errors[k] = msg; });
            out[name] = mapped.filter(Boolean);
          } else {
            out[name] = nested ? coerceComponent(sub, nested, p) : null;
          }
          if (attr.required && isEmpty(out[name])) errors[p] = fieldMsg(attr, 'required', 'This field is required.');
          continue;
        }
        if (attr.type === 'media') {
          if (attr.multiple) {
            const ids = toIdList(v);
            if (ids.some(Number.isNaN)) { errors[`${path}.${name}`] = 'Invalid media id.'; continue; }
            ids.forEach((id) => mediaIds.set(id, attr));
            out[name] = ids;
          } else {
            const id = toId(v);
            if (Number.isNaN(id)) { errors[`${path}.${name}`] = 'Invalid media id.'; continue; }
            if (id) mediaIds.set(id, attr);
            out[name] = id;
          }
        } else {
          const r = coerceScalar(attr, v === undefined ? defaultValueFor(attr) : v);
          if (r.error) { errors[`${path}.${name}`] = r.error; continue; }
          out[name] = r.value ?? null;
        }
        if (attr.required && isEmpty(out[name])) errors[`${path}.${name}`] = fieldMsg(attr, 'required', 'This field is required.');
      }
      checkAfterFields(comp.attributes, out, null, (field, msg) => { errors[`${path}.${field}`] = msg; });
      return out;
    };

    for (const [name, attr] of Object.entries(schema.attributes)) {
      const provided = Object.prototype.hasOwnProperty.call(data, name);
      if (partial && !provided && attr.type !== 'uid') continue;
      let value = provided ? data[name] : undefined;
      if (!partial && !provided) value = defaultValueFor(attr);

      if (attr.type === 'relation') {
        if (FK_RELATIONS.has(attr.relation)) {
          const id = toId(value);
          if (Number.isNaN(id)) { errors[name] = 'Invalid relation id.'; continue; }
          if (value !== undefined) columns[`${name}_id`] = id;
          if (id) relationChecks.push({ field: name, target: attr.target, ids: [id] });
          if (attr.required && !id && (provided || !partial)) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        } else if (value !== undefined) {
          const ids = toIdList(value);
          if (ids.some(Number.isNaN)) { errors[name] = 'Invalid relation ids.'; continue; }
          if (attr.relation === 'oneToMany' && new Set(ids).size !== ids.length) { errors[name] = 'Duplicate relation ids.'; continue; }
          links[name] = [...new Set(ids)];
          if (ids.length) relationChecks.push({ field: name, target: attr.target, ids: links[name] });
          if (attr.required && !ids.length) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        } else if (attr.required && !partial) {
          errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        }
        continue;
      }

      if (attr.type === 'media') {
        if (value === undefined) { if (attr.required && !partial) errors[name] = fieldMsg(attr, 'required', 'This field is required.'); continue; }
        if (attr.multiple) {
          const ids = toIdList(value);
          if (ids.some(Number.isNaN)) { errors[name] = 'Invalid media ids.'; continue; }
          ids.forEach((id) => mediaIds.set(id, attr));
          columns[name] = ids;
          if (attr.required && !ids.length) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        } else {
          const id = toId(value);
          if (Number.isNaN(id)) { errors[name] = 'Invalid media id.'; continue; }
          if (id) mediaIds.set(id, attr);
          columns[name] = id;
          if (attr.required && !id) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        }
        continue;
      }

      if (attr.type === 'component') {
        if (value === undefined) { if (attr.required && !partial) errors[name] = fieldMsg(attr, 'required', 'This field is required.'); continue; }
        const comp = registry.getComponent(attr.component);
        if (!comp) { errors[name] = `Component ${attr.component} is missing.`; continue; }
        let parsed = value;
        if (typeof parsed === 'string') {
          try { parsed = JSON.parse(parsed); } catch { errors[name] = 'Invalid component payload.'; continue; }
        }
        if (attr.repeatable) {
          const items = parsed === null ? [] : Array.isArray(parsed) ? parsed : null;
          if (!items) { errors[name] = 'Must be a list.'; continue; }
          if (attr.min !== undefined && items.length < attr.min) errors[name] = fieldMsg(attr, 'min', `Needs at least ${attr.min} item(s).`);
          if (attr.max !== undefined && items.length > attr.max) errors[name] = fieldMsg(attr, 'max', `Allows at most ${attr.max} item(s).`);
          // Manual order = as sent by the editor; automatic order (sortBy) = sorted here before saving.
          const mapped = sortItems(items.map((item, i) => coerceComponent(comp, item, `${name}[${i}]`)), attr, getComp);
          checkSequence(comp.attributes, mapped, name, (k, msg) => { if (!errors[k]) errors[k] = msg; });
          columns[name] = mapped.filter(Boolean);
          if (attr.required && !columns[name].length) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        } else {
          columns[name] = coerceComponent(comp, parsed, name);
          if (attr.required && !columns[name]) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        }
        continue;
      }

      if (attr.type === 'dynamiczone') {
        if (value === undefined) { if (attr.required && !partial) errors[name] = fieldMsg(attr, 'required', 'This field is required.'); continue; }
        let parsed = value;
        if (typeof parsed === 'string') {
          try { parsed = JSON.parse(parsed); } catch { errors[name] = 'Invalid dynamic zone payload.'; continue; }
        }
        const items = parsed === null ? [] : Array.isArray(parsed) ? parsed : null;
        if (!items) { errors[name] = 'Must be a list of components.'; continue; }
        if (attr.min !== undefined && items.length < attr.min) errors[name] = fieldMsg(attr, 'min', `Needs at least ${attr.min} component(s).`);
        if (attr.max !== undefined && items.length > attr.max) errors[name] = fieldMsg(attr, 'max', `Allows at most ${attr.max} component(s).`);
        const out = [];
        items.forEach((item, i) => {
          const path = `${name}[${i}]`;
          const uid = item && typeof item === 'object' ? item.__component : null;
          if (!uid || !attr.components.includes(uid)) {
            errors[path] = uid ? `Component "${uid}" is not allowed in this dynamic zone.` : 'Each item needs a "__component" key.';
            return;
          }
          const comp = registry.getComponent(uid);
          if (!comp) { errors[path] = `Component "${uid}" is missing.`; return; }
          const coerced = coerceComponent(comp, item, path);
          if (coerced) out.push({ __component: uid, ...coerced });
        });
        columns[name] = sortItems(out, attr, getComp); // automatic order from the Content-Type Builder (manual: kept as sent)
        if (attr.required && !out.length) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        // Per-component "Max uses" set in the Content-Type Builder.
        if (attr.limits && !errors[name]) {
          const counts = {};
          out.forEach((it) => { counts[it.__component] = (counts[it.__component] || 0) + 1; });
          const over = Object.entries(attr.limits)
            .filter(([uid, l]) => l?.max !== undefined && (counts[uid] || 0) > l.max)
            .map(([uid, l]) => `${registry.getComponent(uid)?.displayName || uid} can be used at most ${l.max} time${l.max === 1 ? '' : 's'} (currently ${counts[uid]})`);
          if (over.length) errors[name] = `${over.join('; ')}.`;
        }
        continue;
      }

      if (attr.type === 'uid') {
        let v = provided ? value : partial ? undefined : null;
        if (isEmpty(v) && attr.targetField) {
          const source = data[attr.targetField] ?? existingRow?.[attr.targetField];
          const currentValue = existingRow?.[name];
          if (!provided && currentValue) continue; // keep existing slug on partial updates
          v = source ? slugify(source) : v;
        }
        if (v === undefined) continue;
        const r = coerceScalar(attr, v);
        if (r.error) { errors[name] = r.error; continue; }
        if (r.value) columns[name] = await this.uniqueUid(model, name, r.value, existingId);
        else columns[name] = null;
        if (attr.required && !columns[name]) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        continue;
      }

      const r = coerceScalar(attr, value);
      if (r.error) { errors[name] = r.error; continue; }
      if (r.value === undefined) {
        if (attr.required && !partial) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
        continue;
      }
      columns[name] = r.value;
      if (attr.required && isEmpty(r.value)) errors[name] = fieldMsg(attr, 'required', 'This field is required.');
    }

    // Unique constraints (non-uid; uid values are de-duplicated automatically).
    for (const [name, attr] of Object.entries(schema.attributes)) {
      if (!attr.unique || attr.type === 'uid' || isEmpty(columns[name]) || errors[name]) continue;
      const where = { [name]: columns[name] };
      if (existingId) where.id = { [Op.ne]: existingId };
      // Trashed entries still own their unique values (they can be restored).
      const clash = await model.findOne({ where, paranoid: false, attributes: ['id', 'deletedAt'] });
      if (clash) errors[name] = clash.deletedAt ? `This value is used by entry #${clash.id} in the Trash — restore or permanently delete it first.` : fieldMsg(attr, 'unique', 'This value is already used by another entry.');
    }

    // Media existence + allowed types.
    if (mediaIds.size) {
      const found = await Media.findAll({ where: { id: [...mediaIds.keys()] }, paranoid: false });
      const byId = new Map(found.map((m) => [m.id, m]));
      for (const [id, attr] of mediaIds) {
        const m = byId.get(id);
        if (!m) errors._media = `Media #${id} does not exist.`;
        else if (!mediaMatchesAllowed(m, attr.allowedTypes)) errors._media = `"${m.name}" is not an allowed file type for this field.`;
      }
    }

    // Relation targets must exist.
    for (const { field, target, ids } of relationChecks) {
      if (errors[field]) continue;
      const targetModel = target === USER_TARGET ? User : registry.getModel(target);
      if (!targetModel) { errors[field] = 'Relation target is missing.'; continue; }
      const count = await targetModel.count({ where: { id: ids }, paranoid: false }); // trashed targets keep their links
      if (count !== ids.length) errors[field] = 'One or more related entries do not exist.';
    }

    checkAfterFields(schema.attributes, columns, existingRow, (field, msg) => { if (!errors[field]) errors[field] = msg; });

    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the highlighted fields.');
    return { columns, links };
  },

  async uniqueUid(model, field, base, excludeId) {
    let candidate = base;
    for (let i = 2; i < 500; i += 1) {
      const where = { [field]: candidate };
      if (excludeId) where.id = { [Op.ne]: excludeId };
      if (!(await model.count({ where, paranoid: false }))) return candidate;
      candidate = `${base}-${i}`;
    }
    return `${base}-${Date.now()}`;
  },

  /** Raw editable data (ids for media/relations) — used for revisions & restore. */
  async getRaw(uid, id) {
    const { schema, model, links } = entryFor(uid);
    const row = await model.findByPk(id);
    if (!row) return null;
    return this.rawFromRow(schema, row, links);
  },

  async rawFromRow(schema, row, links) {
    const plain = row.get({ plain: true });
    const data = {};
    for (const [name, attr] of Object.entries(schema.attributes)) {
      if (attr.type === 'relation') {
        if (FK_RELATIONS.has(attr.relation)) data[name] = plain[`${name}_id`] ?? null;
        else {
          const rows = await links[name].findAll({ where: { entityId: plain.id }, order: [['position', 'ASC']] });
          data[name] = rows.map((l) => l.targetId);
        }
      } else {
        data[name] = plain[name] ?? null;
      }
    }
    return {
      id: plain.id,
      data,
      status: plain.status,
      publishedAt: plain.publishedAt,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
      createdById: plain.createdById,
      updatedById: plain.updatedById,
    };
  },

  /** Format DB rows for output (media & relations populated). */
  async formatRows(schema, rows, { populate = null, live = false, includePrivate = false, fields = null, richText = null } = {}) {
    if (!rows.length) return [];
    const { links } = entryFor(schema.uid);
    const plains = rows.map((r) => r.get({ plain: true }));
    const populateSet = parsePopulate(schema, populate);

    // Media
    const mediaIds = new Set();
    plains.forEach((p) => collectMediaIds(schema.attributes, p, mediaIds));
    const mediaMap = new Map();
    if (mediaIds.size) {
      // Public API hides trashed files; the admin (includePrivate) keeps them so a save never loses the reference.
      (await Media.findAll({ where: { id: [...mediaIds] }, paranoid: !includePrivate })).forEach((m) => mediaMap.set(m.id, m.toPublicJSON()));
    }

    // Relations
    const relationValues = {}; // field → Map(entityId → value)
    for (const field of populateSet) {
      const attr = schema.attributes[field];
      if (FK_RELATIONS.has(attr.relation)) {
        const ids = [...new Set(plains.map((p) => p[`${field}_id`]).filter(Boolean))];
        const targets = await loadTargets(attr.target, ids, { live, withTrashed: includePrivate });
        relationValues[field] = new Map(plains.map((p) => [p.id, p[`${field}_id`] ? targets.get(p[`${field}_id`]) || null : null]));
      } else if (LINK_RELATIONS.has(attr.relation)) {
        const linkRows = await links[field].findAll({ where: { entityId: plains.map((p) => p.id) }, order: [['position', 'ASC']] });
        const targets = await loadTargets(attr.target, [...new Set(linkRows.map((l) => l.targetId))], { live, withTrashed: includePrivate });
        const byEntity = new Map(plains.map((p) => [p.id, []]));
        for (const l of linkRows) {
          const t = targets.get(l.targetId);
          if (t) byEntity.get(l.entityId)?.push(t);
        }
        relationValues[field] = byEntity;
      }
    }

    return plains.map((p) => {
      // richText is only set by the public API — the admin editor always receives raw HTML.
      const withMediaRaw = applyMedia(schema.attributes, p, mediaMap);
      const withMedia = richText ? applyRichText(schema.attributes, withMediaRaw, richText) : withMediaRaw;
      const out = { id: p.id };
      for (const [name, attr] of Object.entries(schema.attributes)) {
        if (attr.private && !includePrivate) continue;
        if (fields && !fields.has(name)) continue;
        if (attr.type === 'relation') {
          if (relationValues[name]) out[name] = relationValues[name].get(p.id) ?? (LINK_RELATIONS.has(attr.relation) ? [] : null);
          else if (FK_RELATIONS.has(attr.relation)) out[name] = p[`${name}_id`] ? { id: p[`${name}_id`] } : null;
          continue;
        }
        out[name] = withMedia[name] ?? null;
      }
      if (schema.draftAndPublish) {
        out.status = p.status;
        out.publishedAt = p.publishedAt;
        out.scheduledAt = p.scheduledAt ?? null;
      }
      if (schema.kind !== 'singleType') out.isFeatured = Boolean(p.isFeatured);
      out.createdAt = p.createdAt;
      out.updatedAt = p.updatedAt;
      if (includePrivate) {
        out.createdById = p.createdById;
        out.updatedById = p.updatedById;
      }
      return out;
    });
  },

  /**
   * List entries.
   * @param {string} uid
   * @param {object} query { filters, sort, page, pageSize, populate, q, status }
   * @param {object} opts  { live, includePrivate, fields, creatorId }
   */
  async findMany(uid, query = {}, opts = {}) {
    const { schema, model } = entryFor(uid);
    const maxPageSize = Number(await settingsService.get('api.maxPageSize')) || 100;
    const defaultPageSize = Number(await settingsService.get('api.defaultPageSize')) || 25;
    const pagination = query.pagination || {};
    const page = Math.max(1, Number.parseInt(query.page ?? pagination.page, 10) || 1);
    const pageSize = Math.min(maxPageSize, Math.max(1, Number.parseInt(query.pageSize ?? pagination.pageSize, 10) || defaultPageSize));

    const where = parseFilters(schema, query.filters);
    const extra = [];
    if (schema.draftAndPublish) {
      if (opts.live) extra.push({ status: 'published' });
      else if (STATUSES.includes(query.status)) extra.push({ status: query.status });
    }
    if (opts.creatorId) extra.push({ createdById: opts.creatorId });
    if (query.q) {
      const L = likeOp();
      const textCols = Object.entries(schema.attributes)
        .filter(([, a]) => ['string', 'text', 'email', 'uid', 'richtext'].includes(a.type) && !(a.private && !opts.includePrivate))
        .map(([n]) => ({ [n]: { [L]: `%${likeEscape(String(query.q).slice(0, 100))}%` } }));
      if (textCols.length) extra.push({ [Op.or]: textCols });
    }
    if (extra.length) where[Op.and] = [...(where[Op.and] || []), ...extra];

    const { rows, count } = await model.findAndCountAll({
      where,
      order: parseSort(schema, query.sort),
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    const data = await this.formatRows(schema, rows, { ...opts, populate: query.populate });
    return { data, meta: { pagination: { page, pageSize, pageCount: Math.ceil(count / pageSize) || 0, total: count } } };
  },

  /** Find by numeric id, or by the first UID field when `idOrSlug` is not numeric. */
  async findRow(uid, idOrSlug) {
    const { schema, model } = entryFor(uid);
    if (/^\d+$/.test(String(idOrSlug))) return model.findByPk(Number(idOrSlug));
    const uidField = Object.entries(schema.attributes).find(([, a]) => a.type === 'uid');
    if (!uidField) return null;
    return model.findOne({ where: { [uidField[0]]: String(idOrSlug) } });
  },

  async findOne(uid, idOrSlug, query = {}, opts = {}) {
    const { schema } = entryFor(uid);
    const row = await this.findRow(uid, idOrSlug);
    if (!row) return null;
    if (opts.live && schema.draftAndPublish && row.status !== 'published') return null;
    const [data] = await this.formatRows(schema, [row], { ...opts, populate: query.populate });
    return data;
  },

  async create(uid, input, { user = null, publish = false, publishAt = null, meta = {} } = {}) {
    const { schema, model, links } = entryFor(uid);
    const { columns, links: linkValues } = await this.coerceInput(schema, model, stripReadOnly(schema, input), { partial: false });
    if (schema.kind !== 'singleType' && input && input.isFeatured !== undefined) columns.isFeatured = toBool(input.isFeatured);
    // Last chance to validate across rows / fill computed fields (may throw a ValidationError).
    await hooks.run('entry.beforeSave', { uid, schema, model, columns, links: linkValues, id: null, existingRow: null, user, meta });
    const row = await sequelize.transaction(async (transaction) => {
      const created = await model.create(
        { ...columns, createdById: user?.id ?? null, updatedById: user?.id ?? null, ...(schema.draftAndPublish ? { status: 'draft' } : {}) },
        { transaction },
      );
      for (const [field, ids] of Object.entries(linkValues)) {
        if (ids.length) await links[field].bulkCreate(ids.map((targetId, position) => ({ entityId: created.id, targetId, position })), { transaction });
      }
      return created;
    });
    const after = await this.rawFromRow(schema, row, links);
    await hooks.run('entry.afterCreate', { uid, id: row.id, before: null, after, user, meta });
    if (publish && schema.draftAndPublish) {
      return publishAt ? this.schedule(uid, row.id, publishAt, { user, meta }) : this.publish(uid, row.id, { user, meta });
    }
    return this.findOne(uid, row.id, { populate: '*' }, { includePrivate: true });
  },

  async update(uid, id, input, { user = null, meta = {} } = {}) {
    const { schema, model, links } = entryFor(uid);
    const row = await model.findByPk(id);
    if (!row) throw notFound('Entry');
    const before = await this.rawFromRow(schema, row, links);
    const { columns, links: linkValues } = await this.coerceInput(schema, model, stripReadOnly(schema, input), {
      partial: true,
      existingId: row.id,
      existingRow: row.get({ plain: true }),
    });
    if (schema.kind !== 'singleType' && input && input.isFeatured !== undefined) columns.isFeatured = toBool(input.isFeatured);
    await hooks.run('entry.beforeSave', { uid, schema, model, columns, links: linkValues, id: row.id, existingRow: row.get({ plain: true }), user, meta });
    await sequelize.transaction(async (transaction) => {
      row.set({ ...columns, updatedById: user?.id ?? row.updatedById });
      for (const [name, attr] of Object.entries(schema.attributes)) {
        if (['json', 'component', 'dynamiczone', 'daterange'].includes(attr.type) || (attr.type === 'media' && attr.multiple) || (attr.type === 'enumeration' && attr.multiple)) {
          if (name in columns) row.changed(name, true);
        }
      }
      await row.save({ transaction });
      for (const [field, ids] of Object.entries(linkValues)) {
        await links[field].destroy({ where: { entityId: row.id }, transaction });
        if (ids.length) await links[field].bulkCreate(ids.map((targetId, position) => ({ entityId: row.id, targetId, position })), { transaction });
      }
    });
    const after = await this.rawFromRow(schema, row, links);
    await hooks.run('entry.afterUpdate', { uid, id: row.id, before, after, user, meta });
    return this.findOne(uid, row.id, { populate: '*' }, { includePrivate: true });
  },

  /**
   * Duplicate an entry with every field (text, media, relations, components,
   * dynamic zones…) as a new DRAFT. The title gets " (copy)", UID slugs are
   * regenerated and other unique values get a "-copy" suffix so the copy can be saved.
   */
  async duplicate(uid, id, { user = null, meta = {} } = {}) {
    const { schema, model } = entryFor(uid);
    if (schema.kind !== 'collectionType') throw badRequest('Only collection type entries can be duplicated.');
    const raw = await this.getRaw(uid, id);
    if (!raw) throw notFound('Entry');
    const data = JSON.parse(JSON.stringify(raw.data)); // deep copy of components / dynamic zones
    const main = displayField(schema);
    if (main && typeof data[main] === 'string' && data[main]) {
      const max = schema.attributes[main].maxLength || 255;
      data[main] = `${data[main].slice(0, Math.max(1, max - 7))} (copy)`;
    }
    for (const [name, attr] of Object.entries(schema.attributes)) {
      if (attr.type === 'uid') {
        // Regenerated from its source field (e.g. "my-post-copy"); always de-duplicated on create.
        if (attr.targetField && data[attr.targetField]) data[name] = null;
        continue;
      }
      if (!attr.unique || isEmpty(data[name])) continue;
      if (typeof data[name] !== 'string') { data[name] = null; continue; }
      let candidate = `${data[name]}-copy`;
      for (let i = 2; i < 200 && (await model.count({ where: { [name]: candidate }, paranoid: false })); i += 1) candidate = `${data[name]}-copy-${i}`;
      data[name] = candidate;
    }
    return this.create(uid, data, { user, publish: false, meta: { ...meta, duplicatedFrom: Number(id) } });
  },

  /** Mark / unmark an entry as a Featured post (does not change its content or "updated" date). */
  async setFeatured(uid, id, featured, { user = null, meta = {} } = {}) {
    const { schema, model } = entryFor(uid);
    if (schema.kind === 'singleType') throw badRequest('Single types cannot be featured.');
    const row = await model.findByPk(id);
    if (!row) throw notFound('Entry');
    const value = Boolean(featured);
    if (Boolean(row.isFeatured) !== value) {
      row.set({ isFeatured: value });
      await row.save({ silent: true });
      await hooks.run('entry.afterFeature', { uid, id: row.id, before: null, after: { data: row.get({ plain: true }) }, user, meta: { ...meta, featured: value } });
    }
    return { id: row.id, isFeatured: value };
  },

  async featuredCount(uid) {
    const { schema, model } = entryFor(uid);
    return schema.kind === 'singleType' ? 0 : model.count({ where: { isFeatured: true } });
  },

  // ── Trash (WordPress-style) ─────────────────────────────────────────────────
  /**
   * "Delete" = move to Trash. The row keeps all its data, relation links and
   * references; it is just hidden (deleted_at is set) until restored.
   */
  async trash(uid, id, { user = null, meta = {} } = {}) {
    const { schema, model, links } = entryFor(uid);
    const row = await model.findByPk(id);
    if (!row) throw notFound('Entry');
    const before = await this.rawFromRow(schema, row, links);
    // Plugins may refuse (e.g. a hotel with upcoming bookings) by throwing.
    await hooks.run('entry.beforeTrash', { uid, id: row.id, before, user, meta });
    await sequelize.transaction(async (transaction) => {
      row.set({ deletedById: user?.id ?? null });
      await row.save({ transaction, silent: true });
      await row.destroy({ transaction });
    });
    await hooks.run('entry.afterTrash', { uid, id: row.id, before, after: null, user, meta });
    return before;
  },

  /** Kept for callers that "delete": it moves the entry to the Trash. */
  async remove(uid, id, opts = {}) {
    return this.trash(uid, id, opts);
  },

  /** A trashed row (or null). */
  async findTrashedRow(uid, id) {
    const { schema, model } = entryFor(uid);
    let row = null;
    if (/^\d+$/.test(String(id))) row = await model.findByPk(Number(id), { paranoid: false });
    else {
      // By slug (the type's UID field), e.g. POST /api/v1/blogs/my-post/restore
      const uidField = Object.entries(schema.attributes).find(([, a]) => a.type === 'uid');
      if (uidField) row = await model.findOne({ where: { [uidField[0]]: String(id).slice(0, 255) }, paranoid: false });
    }
    return row && row.deletedAt ? row : null;
  },

  /** Bring an entry back from the Trash (as it was, incl. its status and relations). */
  async restore(uid, id, { user = null, meta = {} } = {}) {
    const { schema, model, links } = entryFor(uid);
    const row = await this.findTrashedRow(uid, id);
    if (!row) throw notFound('Entry in Trash');
    if (schema.kind === 'singleType' && (await model.count())) {
      throw new ValidationError({}, `${schema.displayName} already has content. Move the current one to the Trash before restoring this one.`);
    }
    // Unique values may have been taken while this entry was in the Trash.
    const errors = {};
    const updates = { deletedById: null };
    // A schedule that passed while the entry was in the Trash is not published silently.
    if (schema.draftAndPublish && row.status === 'scheduled' && row.scheduledAt && new Date(row.scheduledAt) <= new Date()) updates.status = 'draft';
    for (const [name, attr] of Object.entries(schema.attributes)) {
      const value = row.get(name);
      if (!attr.unique && attr.type !== 'uid') continue;
      if (isEmpty(value)) continue;
      const taken = await model.count({ where: { [name]: value, id: { [Op.ne]: row.id } } });
      if (!taken) continue;
      if (attr.type === 'uid') updates[name] = await this.uniqueUid(model, name, String(value), row.id); // like WordPress: a new slug
      else errors[name] = `"${value}" is now used by another entry.`;
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, `Cannot restore: ${Object.values(errors).join(' ')} Change that entry first.`);
    await sequelize.transaction(async (transaction) => {
      await row.restore({ transaction });
      row.set(updates);
      await row.save({ transaction, silent: true });
    });
    const after = await this.rawFromRow(schema, row, links);
    await hooks.run('entry.afterRestore', { uid, id: row.id, before: null, after, user, meta });
    return { id: row.id, renamed: Object.keys(updates).filter((k) => !['deletedById', 'status'].includes(k)), unscheduled: updates.status === 'draft' };
  },

  /** Permanently delete an entry that is already in the Trash. This is the only real delete. */
  async destroyPermanently(uid, id, { user = null, meta = {} } = {}) {
    const { schema, links } = entryFor(uid);
    const row = await this.findTrashedRow(uid, id);
    if (!row) throw notFound('Entry in Trash');
    const before = await this.rawFromRow(schema, row, links);
    await sequelize.transaction(async (transaction) => {
      for (const link of Object.values(links)) await link.destroy({ where: { entityId: row.id }, transaction });
      // Referential clean-up: links / FKs in other types that point at this entry.
      for (const other of registry.all()) {
        const o = registry.get(other.uid);
        for (const [field, attr] of Object.entries(other.attributes)) {
          if (attr.type !== 'relation' || attr.target !== uid) continue;
          if (LINK_RELATIONS.has(attr.relation)) await o.links[field].destroy({ where: { targetId: row.id }, transaction });
          else await o.model.update({ [`${field}_id`]: null }, { where: { [`${field}_id`]: row.id }, transaction, paranoid: false, silent: true });
        }
      }
      await row.destroy({ transaction, force: true });
    });
    await hooks.run('entry.afterDelete', { uid, id: Number(id), before, after: null, user, meta: { ...meta, permanent: true } });
    return before;
  },

  /** Trashed entries of one type, newest first. */
  async findTrash(uid, { q = '', page = 1, pageSize = 20, creatorId = null } = {}) {
    const { schema, model } = entryFor(uid);
    const size = Math.min(100, Math.max(1, Number(pageSize) || 20));
    const p = Math.max(1, Number.parseInt(page, 10) || 1);
    const and = [{ deletedAt: { [Op.ne]: null } }];
    if (creatorId) and.push({ createdById: creatorId });
    if (q) {
      const L = likeOp();
      const textCols = Object.entries(schema.attributes)
        .filter(([, a]) => ['string', 'text', 'email', 'uid', 'richtext'].includes(a.type))
        .map(([n]) => ({ [n]: { [L]: `%${likeEscape(String(q).slice(0, 100))}%` } }));
      if (textCols.length) and.push({ [Op.or]: textCols });
    }
    const { rows, count } = await model.findAndCountAll({
      where: { [Op.and]: and },
      paranoid: false,
      order: [['deletedAt', 'DESC'], ['id', 'DESC']],
      limit: size,
      offset: (p - 1) * size,
    });
    const data = await this.formatRows(schema, rows, { includePrivate: true });
    data.forEach((d, i) => { d.deletedAt = rows[i].deletedAt; d.deletedById = rows[i].deletedById ?? null; });
    return { data, meta: { pagination: { page: p, pageSize: size, pageCount: Math.ceil(count / size) || 0, total: count } } };
  },

  async trashCount(uid) {
    const { model } = entryFor(uid);
    return model.count({ where: { deletedAt: { [Op.ne]: null } }, paranoid: false });
  },

  /** Ids of trashed entries, optionally only those trashed before `olderThan`. */
  async trashedIds(uid, { olderThan = null } = {}) {
    const { model } = entryFor(uid);
    const where = { deletedAt: olderThan ? { [Op.ne]: null, [Op.lt]: olderThan } : { [Op.ne]: null } };
    return (await model.findAll({ where, paranoid: false, attributes: ['id'] })).map((r) => r.id);
  },

  async publish(uid, id, { user = null, meta = {} } = {}) {
    const { schema, model, links } = entryFor(uid);
    if (!schema.draftAndPublish) throw badRequest('This content type does not use draft & publish.');
    const row = await model.findByPk(id);
    if (!row) throw notFound('Entry');
    const before = await this.rawFromRow(schema, row, links);
    // Required-field validation before going live.
    const { data } = before;
    const missing = Object.entries(schema.attributes)
      .filter(([n, a]) => a.required && isEmpty(data[n]))
      .map(([n]) => n);
    if (missing.length) throw new ValidationError(Object.fromEntries(missing.map((n) => [n, 'Required before publishing.'])), 'Fill in all required fields before publishing.');
    row.set({ status: 'published', publishedAt: new Date(), scheduledAt: null, updatedById: user?.id ?? row.updatedById });
    await row.save();
    const after = await this.rawFromRow(schema, row, links);
    await hooks.run('entry.afterPublish', { uid, id: row.id, before, after, user, meta });
    return this.findOne(uid, row.id, { populate: '*' }, { includePrivate: true });
  },

  async unpublish(uid, id, { user = null, meta = {} } = {}) {
    const { schema, model, links } = entryFor(uid);
    if (!schema.draftAndPublish) throw badRequest('This content type does not use draft & publish.');
    const row = await model.findByPk(id);
    if (!row) throw notFound('Entry');
    const before = await this.rawFromRow(schema, row, links);
    const wasScheduled = row.status === 'scheduled';
    row.set({ status: 'draft', publishedAt: null, scheduledAt: null, updatedById: user?.id ?? row.updatedById });
    await row.save();
    const after = await this.rawFromRow(schema, row, links);
    await hooks.run(wasScheduled ? 'entry.afterUnschedule' : 'entry.afterUnpublish', { uid, id: row.id, before, after, user, meta });
    return this.findOne(uid, row.id, { populate: '*' }, { includePrivate: true });
  },

  // ── Scheduled publishing (WordPress "Schedule") ─────────────────────────────
  /** Parse a schedule time (ISO string / Date / epoch ms). Returns a Date or throws. */
  parsePublishAt(value) {
    const d = value instanceof Date ? value : new Date(typeof value === 'number' || /^\d+$/.test(String(value)) ? Number(value) : String(value));
    if (Number.isNaN(d.getTime())) throw new ValidationError({ publishAt: 'Pick a valid date and time.' }, 'The schedule date is not valid.');
    if (d.getFullYear() > 9999) throw new ValidationError({ publishAt: 'That date is too far in the future.' }, 'The schedule date is not valid.');
    return d;
  },

  /**
   * Schedule an entry to go live at `when`. A time in the past (or within 30s)
   * publishes immediately, like WordPress. Required fields are checked now so
   * the scheduled publish cannot fail later.
   */
  async schedule(uid, id, when, { user = null, meta = {} } = {}) {
    const { schema, model, links } = entryFor(uid);
    if (!schema.draftAndPublish) throw badRequest('This content type does not use draft & publish.');
    const at = this.parsePublishAt(when);
    if (at.getTime() <= Date.now() + SCHEDULE_GRACE_MS) return this.publish(uid, id, { user, meta: { ...meta, scheduledFor: at } });
    const row = await model.findByPk(id);
    if (!row) throw notFound('Entry');
    const before = await this.rawFromRow(schema, row, links);
    const missing = Object.entries(schema.attributes)
      .filter(([n, a]) => a.required && isEmpty(before.data[n]))
      .map(([n]) => n);
    if (missing.length) throw new ValidationError(Object.fromEntries(missing.map((n) => [n, 'Required before scheduling.'])), 'Fill in all required fields before scheduling.');
    // Like WordPress: a published entry that is rescheduled goes offline until the new date.
    row.set({ status: 'scheduled', scheduledAt: at, publishedAt: null, updatedById: user?.id ?? row.updatedById });
    await row.save();
    const after = await this.rawFromRow(schema, row, links);
    await hooks.run('entry.afterSchedule', { uid, id: row.id, before, after, user, meta: { ...meta, scheduledAt: at } });
    return this.findOne(uid, row.id, { populate: '*' }, { includePrivate: true });
  },

  /** Cancel a schedule → back to draft. */
  async unschedule(uid, id, opts = {}) {
    return this.unpublish(uid, id, opts);
  },

  /** Upcoming scheduled entries of one type (soonest first). */
  async scheduled(uid, { limit = 50 } = {}) {
    const { schema, model } = entryFor(uid);
    if (!schema.draftAndPublish) return [];
    return model.findAll({ where: { status: 'scheduled' }, order: [['scheduledAt', 'ASC']], limit });
  },

  /**
   * Publish every scheduled entry whose time has come (called by the scheduler).
   * An entry that can no longer be published (e.g. a required field was emptied)
   * goes back to draft and an `entry.scheduleFailed` hook is emitted ("Missed schedule").
   */
  async publishDue(now = new Date()) {
    const report = { published: [], failed: [] };
    for (const schema of registry.all()) {
      if (!schema.draftAndPublish) continue;
      const { model, links } = entryFor(schema.uid);
      const due = await model.findAll({ where: { status: 'scheduled', scheduledAt: { [Op.lte]: now } }, order: [['scheduledAt', 'ASC']], limit: 200 });
      for (const row of due) {
        // Re-read: another process may have published / changed it meanwhile.
        const fresh = await model.findByPk(row.id);
        if (!fresh || fresh.status !== 'scheduled') continue;
        try {
          await this.publish(schema.uid, fresh.id, { user: null, meta: { source: 'scheduler', scheduledFor: fresh.scheduledAt } });
          report.published.push({ uid: schema.uid, id: fresh.id });
        } catch (err) {
          const before = await this.rawFromRow(schema, fresh, links);
          fresh.set({ status: 'draft' }); // keep scheduledAt so the editor can show what was missed
          await fresh.save({ silent: true });
          await hooks.run('entry.scheduleFailed', { uid: schema.uid, id: fresh.id, before, after: null, user: null, meta: { source: 'scheduler', reason: err.message } });
          report.failed.push({ uid: schema.uid, id: fresh.id, reason: err.message });
        }
      }
    }
    return report;
  },

  // ── Single types ────────────────────────────────────────────────────────────
  async singleRow(uid) {
    const { model } = entryFor(uid);
    return model.findOne({ order: [['id', 'ASC']] });
  },

  async getSingle(uid, query = {}, opts = {}) {
    const row = await this.singleRow(uid);
    if (!row) return null;
    return this.findOne(uid, row.id, query, opts);
  },

  async upsertSingle(uid, input, opts = {}) {
    const row = await this.singleRow(uid);
    return row ? this.update(uid, row.id, input, opts) : this.create(uid, input, opts);
  },

  async count(uid, where = {}) {
    return entryFor(uid).model.count({ where });
  },
};

export default entryService;
