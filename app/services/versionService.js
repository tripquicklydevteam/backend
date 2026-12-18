/**
 * API Version Manager — admin-controlled /api/vN versions with per-version
 * content-type exposure, frozen schema snapshots, deprecation and rate limits.
 */
import { ApiVersion } from '../models/index.js';
import registry from '../models/registry.js';
import { createLimiter } from '../config/security.js';
import { HttpError, notFound, ValidationError } from './errors.js';
import hooks from './hooks.js';

let cache = null;
const limiters = new Map();

const versionNumber = (name) => Number(String(name).replace(/^v/, '')) || 0;

async function load() {
  const rows = await ApiVersion.findAll();
  cache = rows.sort((a, b) => versionNumber(a.name) - versionNumber(b.name));
  return cache;
}

function normalize(input, existing = null) {
  const errors = {};
  const out = {};
  if (!existing) {
    const name = String(input.name || '').trim().toLowerCase();
    if (!/^v[0-9]+(\.[0-9]+)?$/.test(name)) errors.name = 'Version name must look like v1, v2 or v2.1.';
    out.name = name;
  }
  if (input.label !== undefined) out.label = String(input.label || '').slice(0, 120) || null;
  if (input.description !== undefined) out.description = String(input.description || '').slice(0, 500) || null;
  if (input.status !== undefined) {
    if (!['active', 'deprecated', 'inactive'].includes(input.status)) errors.status = 'Invalid status.';
    out.status = input.status;
  }
  if (input.rateLimitMax !== undefined) {
    const max = input.rateLimitMax === '' || input.rateLimitMax === null ? null : Number(input.rateLimitMax);
    if (max !== null && (!Number.isInteger(max) || max < 1)) errors.rateLimitMax = 'Rate limit must be a positive integer.';
    out.rateLimitMax = max;
  }
  if (input.rateLimitWindowMs !== undefined) {
    const w = input.rateLimitWindowMs === '' || input.rateLimitWindowMs === null ? null : Number(input.rateLimitWindowMs);
    if (w !== null && (!Number.isInteger(w) || w < 1000)) errors.rateLimitWindowMs = 'Window must be ≥ 1000 ms.';
    out.rateLimitWindowMs = w;
  }
  if (input.exposeAll !== undefined || input.contentTypes !== undefined) {
    const all = input.exposeAll === true || input.exposeAll === 'on' || input.exposeAll === 'true';
    if (all) out.contentTypes = null;
    else {
      const list = (Array.isArray(input.contentTypes) ? input.contentTypes : [input.contentTypes]).filter(Boolean).map(String);
      out.contentTypes = list.filter((uid) => registry.has(uid));
    }
  }
  if (input.sunsetAt !== undefined) {
    out.sunsetAt = input.sunsetAt ? new Date(input.sunsetAt) : null;
    if (out.sunsetAt && Number.isNaN(out.sunsetAt.getTime())) errors.sunsetAt = 'Invalid date.';
  }
  if (input.deprecationMessage !== undefined) out.deprecationMessage = String(input.deprecationMessage || '').slice(0, 500) || null;
  if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
  return out;
}

export const versionService = {
  async list() {
    return cache || load();
  },

  invalidate() {
    cache = null;
    limiters.clear();
  },

  /** Resolve "v1" | "latest" | "default" to an ApiVersion (or null). */
  async resolve(name) {
    const versions = await this.list();
    const n = String(name || '').toLowerCase();
    if (n === 'default' || n === 'latest') {
      if (n === 'default') {
        const def = versions.find((v) => v.isDefault && v.status !== 'inactive');
        if (def) return def;
      }
      return [...versions].reverse().find((v) => v.status === 'active') || null;
    }
    return versions.find((v) => v.name === n) || null;
  },

  exposes(version, uid) {
    return !Array.isArray(version.contentTypes) || version.contentTypes.includes(uid);
  },

  /** Field allow-list from the frozen snapshot (null = live schema). */
  fieldsFor(version, uid) {
    const snap = version.schemaSnapshot?.[uid];
    if (!version.schemaSnapshot) return null;
    if (!snap) return new Set(); // type did not exist when snapshotted
    return new Set(Object.keys(snap.attributes || {}));
  },

  limiterFor(version) {
    if (!version.rateLimitMax) return null;
    const windowMs = version.rateLimitWindowMs || 60_000;
    const key = `${version.id}:${windowMs}:${version.rateLimitMax}`;
    if (!limiters.has(key)) limiters.set(key, createLimiter({ windowMs, limit: version.rateLimitMax, keyPrefix: `apiv:${version.name}` }));
    return limiters.get(key);
  },

  async create(input, { user = null } = {}) {
    const exposeAll = input.exposeAll ?? (input.contentTypes === undefined ? true : undefined);
    const data = normalize({ status: 'active', ...input, exposeAll });
    if (await ApiVersion.findOne({ where: { name: data.name } })) throw new ValidationError({ name: 'This version already exists.' }, 'This version already exists.');
    const count = await ApiVersion.count();
    const v = await ApiVersion.create({ ...data, isDefault: count === 0 });
    this.invalidate();
    await hooks.run('api.version', { action: 'create', version: v.get({ plain: true }), user });
    return v;
  },

  async update(id, input, { user = null } = {}) {
    const v = await ApiVersion.findByPk(id);
    if (!v) throw notFound('API version');
    const before = v.get({ plain: true });
    const data = normalize(input, v);
    if (v.isDefault && data.status === 'inactive') throw new HttpError(409, 'The default version cannot be deactivated. Set another default first.');
    v.set(data);
    if ('contentTypes' in data) v.changed('contentTypes', true);
    await v.save();
    this.invalidate();
    await hooks.run('api.version', { action: 'update', before, version: v.get({ plain: true }), user });
    return v;
  },

  async setDefault(id, { user = null } = {}) {
    const v = await ApiVersion.findByPk(id);
    if (!v) throw notFound('API version');
    if (v.status === 'inactive') throw new HttpError(409, 'An inactive version cannot be the default.');
    await ApiVersion.update({ isDefault: false }, { where: {} });
    v.isDefault = true;
    await v.save();
    this.invalidate();
    await hooks.run('api.version', { action: 'set-default', version: v.get({ plain: true }), user });
    return v;
  },

  /** Freeze the current schema of every exposed type into this version. */
  async snapshot(id, { clear = false, user = null } = {}) {
    const v = await ApiVersion.findByPk(id);
    if (!v) throw notFound('API version');
    if (clear) {
      v.schemaSnapshot = null;
      v.snapshotAt = null;
    } else {
      v.schemaSnapshot = Object.fromEntries(
        registry.all().map((s) => [s.uid, { displayName: s.displayName, kind: s.kind, attributes: s.attributes }]),
      );
      v.snapshotAt = new Date();
    }
    v.changed('schemaSnapshot', true);
    await v.save();
    this.invalidate();
    await hooks.run('api.version', { action: clear ? 'snapshot-clear' : 'snapshot', version: { id: v.id, name: v.name }, user });
    return v;
  },

  async remove(id, { user = null } = {}) {
    const v = await ApiVersion.findByPk(id);
    if (!v) throw notFound('API version');
    if (v.isDefault) throw new HttpError(409, 'The default version cannot be deleted.');
    const before = v.get({ plain: true });
    await v.destroy();
    this.invalidate();
    await hooks.run('api.version', { action: 'delete', before, user });
    return true;
  },
};

export default versionService;
