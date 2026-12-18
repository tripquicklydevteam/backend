/**
 * Schema generator / validator for Content Types and Components.
 * Turns raw builder payloads into normalised, safe schema definitions.
 */
import registry from '../models/registry.js';
import {
  FIELD_TYPES, FIELD_NAME_RE, RESERVED_FIELD_NAMES, RELATION_KINDS, USER_TARGET, COMPONENT_FORBIDDEN_TYPES, MAX_COMPONENT_DEPTH, columnName,
} from './fieldTypes.js';
import { ValidationError } from './errors.js';
import { normalizeIcon } from './iconSet.js';
import { normalizeSortBy } from './itemOrder.js';

const API_NAME_RE = /^[a-z][a-z0-9-]{0,60}$/;
// Also the module sections of the API (/api/v1/store, /hotels, /customer …).
const RESERVED_API_NAMES = new Set(['auth', 'users', 'media', 'upload', 'admin', 'api', 'versions', 'health', 'me', 'store', 'hotels', 'referrals', 'agents', 'contact', 'customer']);
const MEDIA_ALLOWED = ['images', 'files', 'videos'];

const toBool = (v) => v === true || v === 'true' || v === 'on' || v === 1 || v === '1';
const toNum = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v));

/** Accept attributes as an ordered array [{name, ...}] or an object map. */
function attributeEntries(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((a) => [String(a.name || '').trim(), a]);
  return Object.entries(raw);
}

/**
 * Normalise a single attribute definition.
 * @param {string} name
 * @param {object} raw
 * @param {{ inComponent?: boolean, selfUid?: string, siblingNames?: Set<string>, errors: object }} ctx
 */
function normalizeAttribute(name, raw, ctx) {
  const err = (msg) => {
    ctx.errors[name || '(unnamed)'] = msg;
    return null;
  };
  if (!FIELD_NAME_RE.test(name)) return err('Field names must be snake_case, start with a letter and be ≤ 63 characters.');
  if (RESERVED_FIELD_NAMES.has(name)) return err(`"${name}" is a reserved field name.`);
  const type = String(raw.type || '');
  if (!FIELD_TYPES[type]) return err(`Unknown field type "${type}".`);
  if (ctx.inComponent && COMPONENT_FORBIDDEN_TYPES.has(type)) return err(`"${FIELD_TYPES[type].label}" fields are not supported inside components.`);

  const attr = { type };
  if (toBool(raw.required)) attr.required = true;
  if (toBool(raw.private)) attr.private = true;
  // Read-only: filled in by the system (e.g. Destination full path / region) — editors cannot change it.
  if (toBool(raw.readOnly)) attr.readOnly = true;
  // System key: an id the system keeps (e.g. the booking engine's room id) — shown read-only, sent back unchanged.
  if (toBool(raw.systemKey)) attr.systemKey = true;
  // Own error messages per rule (Content-Type Builder → field → Error messages).
  if (raw.messages && typeof raw.messages === 'object') {
    const m = {};
    for (const k of ['required', 'min', 'max', 'pattern', 'unique', 'invalid']) { const v = String(raw.messages[k] ?? '').trim(); if (v) m[k] = v.slice(0, 300); }
    if (Object.keys(m).length) attr.messages = m;
  }
  if (raw.description) attr.description = String(raw.description).slice(0, 300);
  if (raw.placeholder) attr.placeholder = String(raw.placeholder).slice(0, 150);

  switch (type) {
    case 'string':
    case 'text':
    case 'email': {
      const min = toNum(raw.minLength);
      const max = toNum(raw.maxLength);
      if (min !== undefined) { if (!Number.isInteger(min) || min < 0) return err('minLength must be a positive integer.'); attr.minLength = min; }
      if (max !== undefined) { if (!Number.isInteger(max) || max < 1) return err('maxLength must be a positive integer.'); attr.maxLength = max; }
      if (min !== undefined && max !== undefined && min > max) return err('minLength cannot exceed maxLength.');
      if (type === 'string' && max !== undefined && max > 1000) return err('Short text maxLength cannot exceed 1000 (use Long text).');
      if (raw.regex) {
        try { new RegExp(raw.regex); } catch { return err('Invalid regular expression.'); }
        attr.regex = String(raw.regex);
      }
      if (toBool(raw.unique) && type !== 'text') attr.unique = true;
      if (raw.default !== undefined && raw.default !== '') attr.default = String(raw.default);
      break;
    }
    case 'richtext':
      attr.format = raw.format === 'markdown' ? 'markdown' : 'html';
      break;
    case 'uid':
      attr.unique = true;
      if (raw.targetField) attr.targetField = String(raw.targetField);
      break;
    case 'integer':
    case 'biginteger':
    case 'decimal':
    case 'float': {
      const min = toNum(raw.min);
      const max = toNum(raw.max);
      if (min !== undefined) { if (Number.isNaN(min)) return err('min must be a number.'); attr.min = min; }
      if (max !== undefined) { if (Number.isNaN(max)) return err('max must be a number.'); attr.max = max; }
      if (min !== undefined && max !== undefined && min > max) return err('min cannot exceed max.');
      if (toBool(raw.unique) && (type === 'integer' || type === 'biginteger')) attr.unique = true;
      const def = toNum(raw.default);
      if (def !== undefined && !Number.isNaN(def)) attr.default = def;
      break;
    }
    case 'boolean':
      if (raw.default !== undefined && raw.default !== '') attr.default = toBool(raw.default);
      break;
    case 'enumeration': {
      const values = (Array.isArray(raw.enum) ? raw.enum : String(raw.enum || '').split(/[\n,]/))
        .map((v) => String(v).trim())
        .filter(Boolean);
      const unique = [...new Set(values)];
      if (!unique.length) return err('Enumeration needs at least one value.');
      if (unique.some((v) => v.length > 100)) return err('Enumeration values must be ≤ 100 characters.');
      attr.enum = unique;
      attr.multiple = toBool(raw.multiple);
      // Editors may add new values from the entry form unless this is switched off.
      if (raw.allowNewValues !== undefined && !toBool(raw.allowNewValues)) attr.allowNewValues = false;
      if (attr.multiple) {
        // Checkboxes: default is a list of values; optional min / max number of selections.
        const defs = (Array.isArray(raw.default) ? raw.default : String(raw.default || '').split(/[\n,]/)).map((v) => String(v).trim()).filter((v) => unique.includes(v));
        if (defs.length) attr.default = [...new Set(defs)];
        const min = toNum(raw.min);
        const max = toNum(raw.max);
        if (min !== undefined) { if (!Number.isInteger(min) || min < 0) return err('Min selections must be a positive integer.'); attr.min = min; }
        if (max !== undefined) { if (!Number.isInteger(max) || max < 1) return err('Max selections must be a positive integer.'); attr.max = max; }
        if (min !== undefined && max !== undefined && min > max) return err('Min selections cannot exceed max.');
        if (attr.max !== undefined && attr.max > unique.length) attr.max = unique.length;
      } else if (raw.default && unique.includes(String(raw.default))) {
        attr.default = String(raw.default);
      }
      break;
    }
    case 'daterange':
      if (toBool(raw.allowSameDay === undefined ? true : raw.allowSameDay) === false) attr.allowSameDay = false;
      break;
    case 'date':
    case 'datetime':
      if (raw.afterField) attr.afterField = String(raw.afterField);
      if (raw.beforeField) attr.beforeField = String(raw.beforeField);
      if (raw.afterPrevious) attr.afterPrevious = String(raw.afterPrevious);
      break;
    case 'time':
    case 'json':
      break;
    case 'media': {
      attr.multiple = toBool(raw.multiple);
      const allowed = (Array.isArray(raw.allowedTypes) ? raw.allowedTypes : String(raw.allowedTypes || '').split(','))
        .map((s) => String(s).trim())
        .filter((s) => MEDIA_ALLOWED.includes(s));
      attr.allowedTypes = allowed.length ? [...new Set(allowed)] : [...MEDIA_ALLOWED];
      break;
    }
    case 'relation': {
      if (!RELATION_KINDS.includes(raw.relation)) return err(`Relation kind must be one of ${RELATION_KINDS.join(', ')}.`);
      attr.relation = raw.relation;
      const target = String(raw.target || '');
      if (target !== USER_TARGET && target !== ctx.selfUid && !registry.has(target)) return err(`Relation target "${target}" does not exist.`);
      attr.target = target;
      break;
    }
    case 'component': {
      const uid = String(raw.component || '');
      if (ctx.selfComponentUid && uid === ctx.selfComponentUid) return err('A component cannot contain itself.');
      if (!registry.getComponent(uid)) return err(`Component "${uid}" does not exist.`);
      if (ctx.selfComponentUid) {
        const path = componentCycle(uid, ctx.selfComponentUid);
        if (path) return err(`Circular nesting: ${[ctx.selfComponentUid, ...path].join(' → ')}.`);
        const depth = 1 + componentDepth(uid);
        if (depth >= MAX_COMPONENT_DEPTH) return err(`Components can be nested at most ${MAX_COMPONENT_DEPTH} levels deep.`);
      }
      attr.component = uid;
      attr.repeatable = toBool(raw.repeatable);
      if (attr.repeatable) {
        const min = toNum(raw.min);
        const max = toNum(raw.max);
        if (min !== undefined) attr.min = min;
        if (max !== undefined) attr.max = max;
        const sortErr = normalizeSortBy(raw.sortBy, attr, (u) => registry.getComponent(u));
        if (sortErr) return err(sortErr);
      }
      break;
    }
    case 'dynamiczone': {
      const list = (Array.isArray(raw.components) ? raw.components : String(raw.components || '').split(','))
        .map((c) => String(c).trim())
        .filter(Boolean);
      const unique = [...new Set(list)];
      if (!unique.length) return err('Select at least one component for the dynamic zone.');
      const missing = unique.filter((c) => !registry.getComponent(c));
      if (missing.length) return err(`Unknown component(s): ${missing.join(', ')}.`);
      attr.components = unique;
      const min = toNum(raw.min);
      const max = toNum(raw.max);
      if (min !== undefined) { if (!Number.isInteger(min) || min < 0) return err('Min must be a positive integer.'); attr.min = min; }
      if (max !== undefined) { if (!Number.isInteger(max) || max < 1) return err('Max must be a positive integer.'); attr.max = max; }
      if (min !== undefined && max !== undefined && min > max) return err('Min cannot exceed max.');
      // Per-component maximum uses: { "<uid>": { max } } (empty = no limit).
      if (raw.limits && typeof raw.limits === 'object') {
        const limits = {};
        for (const [uid, l] of Object.entries(raw.limits)) {
          if (!unique.includes(uid)) continue; // limits for unticked components are dropped
          const lmax = toNum(l && typeof l === 'object' ? l.max : l);
          if (lmax === undefined) continue;
          if (!Number.isInteger(lmax) || lmax < 1) return err(`Max uses for ${registry.getComponent(uid)?.displayName || uid} must be a whole number of 1 or more.`);
          limits[uid] = { max: lmax };
        }
        if (Object.keys(limits).length) attr.limits = limits;
      }
      { // Item order: manual (default) or automatic by a field — see itemOrder.js
        const sortErr = normalizeSortBy(raw.sortBy, attr, (u) => registry.getComponent(u));
        if (sortErr) return err(sortErr);
      }
      break;
    }
    default:
      break;
  }
  return attr;
}

/** Nested component uids used by a component's attributes. */
function childComponents(uid) {
  const comp = registry.getComponent(uid);
  if (!comp) return [];
  return Object.values(comp.attributes || {}).filter((a) => a.type === 'component').map((a) => a.component);
}

/** If `startUid` (transitively) contains `targetUid`, return the path to it. */
function componentCycle(startUid, targetUid, seen = new Set()) {
  if (startUid === targetUid) return [startUid];
  if (seen.has(startUid)) return null;
  seen.add(startUid);
  for (const child of childComponents(startUid)) {
    const rest = componentCycle(child, targetUid, seen);
    if (rest) return [startUid, ...rest];
  }
  return null;
}

/** Deepest nesting below a component (0 = no nested components). */
function componentDepth(uid, seen = new Set()) {
  if (seen.has(uid)) return 0;
  seen.add(uid);
  const kids = childComponents(uid);
  return kids.length ? 1 + Math.max(...kids.map((k) => componentDepth(k, new Set(seen)))) : 0;
}

function normalizeAttributes(rawAttributes, ctx) {
  const attributes = {};
  const columns = new Set();
  for (const [rawName, raw] of attributeEntries(rawAttributes)) {
    const name = String(rawName).trim();
    if (attributes[name]) {
      ctx.errors[name] = 'Duplicate field name.';
      continue;
    }
    const attr = normalizeAttribute(name, raw || {}, ctx);
    if (!attr) continue;
    const col = columnName(name, attr);
    if (col && columns.has(col)) {
      ctx.errors[name] = `Column "${col}" collides with another field.`;
      continue;
    }
    if (col) columns.add(col);
    attributes[name] = attr;
  }
  // Cross-field checks
  for (const [name, attr] of Object.entries(attributes)) {
    if (attr.afterField) {
      const other = attributes[attr.afterField];
      if (attr.afterField === name || !other || other.type !== attr.type) ctx.errors[name] = `"Must be on or after" needs another ${attr.type} field of this schema.`;
    }
    if (attr.afterPrevious) {
      const other = attributes[attr.afterPrevious];
      if (!other || other.type !== attr.type) ctx.errors[name] = `"After the previous item's" needs a ${attr.type} field of this component.`;
    }
    if (attr.beforeField) {
      const other = attributes[attr.beforeField];
      if (attr.beforeField === name || !other || other.type !== attr.type) ctx.errors[name] = `"Must be before" needs another ${attr.type} field of this schema.`;
      else if (attr.beforeField === attr.afterField) ctx.errors[name] = '"Must be before" and "Must be on or after" cannot use the same field.';
    }
    const before = ctx.existingAttributes?.[name];
    if (before && before.type === 'enumeration' && attr.type === 'enumeration' && Boolean(before.multiple) !== Boolean(attr.multiple)) {
      ctx.errors[name] = 'Single/multiple cannot be switched on an existing enumeration (stored values differ). Create a new field instead.';
    }
    if (attr.type === 'uid' && attr.targetField) {
      const t = attributes[attr.targetField];
      if (!t || !['string', 'text'].includes(t.type)) ctx.errors[name] = 'UID target field must be a text field of this type.';
    }
  }
  return attributes;
}

export const schemaService = {
  /**
   * @param {object} input raw builder payload
   * @param {object|null} existing current schema (for updates — uid/collection/kind are immutable)
   */
  normalizeContentType(input, existing = null) {
    const errors = {};
    const kind = existing ? existing.kind : input.kind === 'singleType' ? 'singleType' : 'collectionType';
    const displayName = String(input.displayName || '').trim();
    if (!displayName || displayName.length > 150) errors.displayName = 'Display name is required (≤ 150 chars).';

    const singularName = existing ? existing.singularName : String(input.singularName || '').trim().toLowerCase();
    const pluralName = existing ? existing.pluralName : String(input.pluralName || '').trim().toLowerCase();
    if (!existing) {
      if (!API_NAME_RE.test(singularName)) errors.singularName = 'Singular API ID must be kebab-case (a-z, 0-9, -).';
      if (!API_NAME_RE.test(pluralName)) errors.pluralName = 'Plural API ID must be kebab-case (a-z, 0-9, -).';
      if (singularName && singularName === pluralName) errors.pluralName = 'Plural and singular API IDs must differ.';
      for (const n of [singularName, pluralName]) {
        if (RESERVED_API_NAMES.has(n)) errors.singularName = `"${n}" is reserved.`;
      }
      for (const s of registry.all()) {
        const taken = [s.singularName, s.pluralName];
        if (taken.includes(singularName)) errors.singularName = `"${singularName}" is already used by ${s.displayName}.`;
        if (taken.includes(pluralName)) errors.pluralName = `"${pluralName}" is already used by ${s.displayName}.`;
      }
    }

    const uid = existing ? existing.uid : singularName;
    const ctx = { errors: {}, selfUid: uid, existingAttributes: existing?.attributes };
    const attributes = normalizeAttributes(input.attributes, ctx);
    if (Object.keys(ctx.errors).length) errors.attributes = ctx.errors;
    if (Object.keys(errors).length) throw new ValidationError(errors, 'The content type definition is invalid.');

    return {
      uid,
      kind,
      displayName,
      singularName,
      pluralName,
      collectionName: existing ? existing.collectionName : pluralName.replace(/-/g, '_'),
      description: input.description ? String(input.description).slice(0, 500) : null,
      icon: input.icon !== undefined ? normalizeIcon(input.icon) : existing?.icon || null,
      draftAndPublish: input.draftAndPublish === undefined ? (existing ? existing.draftAndPublish : true) : toBool(input.draftAndPublish),
      isSystem: existing ? existing.isSystem : Boolean(input.isSystem),
      attributes,
    };
  },

  normalizeComponent(input, existing = null) {
    const errors = {};
    const category = existing ? existing.category : String(input.category || '').trim().toLowerCase();
    const name = existing ? existing.name : String(input.name || '').trim().toLowerCase();
    if (!existing) {
      if (!API_NAME_RE.test(category)) errors.category = 'Category must be kebab-case.';
      if (!API_NAME_RE.test(name)) errors.name = 'Name must be kebab-case.';
      if (registry.getComponent(`${category}.${name}`)) errors.name = 'A component with this category/name already exists.';
    }
    const displayName = String(input.displayName || '').trim();
    if (!displayName) errors.displayName = 'Display name is required.';
    const ctx = { errors: {}, inComponent: true, selfComponentUid: existing ? existing.uid : `${category}.${name}`, existingAttributes: existing?.attributes };
    const attributes = normalizeAttributes(input.attributes, ctx);
    if (Object.keys(ctx.errors).length) errors.attributes = ctx.errors;
    if (!Object.keys(attributes).length && !errors.attributes) errors.attributes = { _: 'A component needs at least one field.' };
    if (Object.keys(errors).length) throw new ValidationError(errors, 'The component definition is invalid.');
    return {
      uid: existing ? existing.uid : `${category}.${name}`,
      category,
      name,
      displayName,
      description: input.description ? String(input.description).slice(0, 500) : null,
      icon: input.icon !== undefined ? normalizeIcon(input.icon) : existing?.icon || null,
      attributes,
    };
  },

  /** Content types / components that reference a target uid. */
  referencesTo(targetUid) {
    const refs = [];
    for (const c of registry.allComponents()) {
      for (const [field, a] of Object.entries(c.attributes || {})) {
        if (a.type === 'component' && a.component === targetUid && c.uid !== targetUid) refs.push(`${c.displayName} (component).${field}`);
      }
    }
    for (const s of registry.all()) {
      for (const [field, a] of Object.entries(s.attributes)) {
        if (a.type === 'relation' && a.target === targetUid && s.uid !== targetUid) refs.push(`${s.displayName}.${field}`);
        if (a.type === 'component' && a.component === targetUid) refs.push(`${s.displayName}.${field}`);
        if (a.type === 'dynamiczone' && (a.components || []).includes(targetUid)) refs.push(`${s.displayName}.${field} (dynamic zone)`);
      }
    }
    return refs;
  },
};

export default schemaService;
