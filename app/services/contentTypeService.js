/**
 * Orchestrates Content-Type Builder operations:
 * validate → sync DB tables → persist definition → (re)register runtime model → emit events.
 * Because models are re-registered in memory, REST endpoints for new types are
 * live immediately — no restart required.
 */
import { ContentType, Component, Permission } from '../models/index.js';
import registry, { toSchema } from '../models/registry.js';
import schemaService from './schemaService.js';
import tableSyncService from './tableSyncService.js';
import permissionService from './permissionService.js';
import hooks from './hooks.js';
import { HttpError, notFound } from './errors.js';

export const contentTypeService = {
  list() {
    return registry.all();
  },

  get(uid) {
    const schema = registry.getSchema(uid);
    if (!schema) throw notFound('Content type');
    return schema;
  },

  async create(input, { user = null } = {}) {
    const schema = schemaService.normalizeContentType(input, null);
    await tableSyncService.createForType(schema);
    const last = await ContentType.max('position');
    const ct = await ContentType.create({ ...schema, position: (Number(last) || 0) + 1 });
    registry.register(ct);
    await hooks.run('schema.changed', { action: 'create', kind: 'content-type', uid: schema.uid, before: null, after: schema, user });
    return toSchema(ct);
  },

  async update(uid, input, { user = null } = {}) {
    const ct = await ContentType.findOne({ where: { uid } });
    if (!ct) throw notFound('Content type');
    const before = toSchema(ct);
    const next = schemaService.normalizeContentType(input, before);
    const report = await tableSyncService.syncType(before, next);
    ct.set({
      displayName: next.displayName,
      description: next.description,
      icon: next.icon,
      draftAndPublish: next.draftAndPublish,
      attributes: next.attributes,
    });
    ct.changed('attributes', true);
    await ct.save();
    registry.register(ct);
    permissionService.invalidate();
    await hooks.run('schema.changed', { action: 'update', kind: 'content-type', uid, before, after: toSchema(ct), report, user });
    return { schema: toSchema(ct), report };
  },

  async remove(uid, { user = null } = {}) {
    const ct = await ContentType.findOne({ where: { uid } });
    if (!ct) throw notFound('Content type');
    if (ct.isSystem) throw new HttpError(409, `"${ct.displayName}" is a system content type and cannot be deleted.`);
    const refs = schemaService.referencesTo(uid);
    if (refs.length) throw new HttpError(409, `Cannot delete: referenced by ${refs.join(', ')}.`);
    // No silent data loss: a type can only be deleted once it has no entries (live or in the Trash).
    const model = registry.getModel(uid);
    if (model) {
      const live = await model.count();
      const total = await model.count({ paranoid: false });
      if (total) {
        throw new HttpError(409, `Cannot delete "${ct.displayName}": it still has ${live} entr${live === 1 ? 'y' : 'ies'}${total > live ? ` and ${total - live} in the Trash` : ''}. Move them to the Trash and empty it first.`);
      }
    }
    const before = toSchema(ct);
    await tableSyncService.dropForType(before);
    await ct.destroy();
    registry.unregister(uid);
    await Permission.destroy({ where: { subject: uid } });
    permissionService.invalidate();
    await hooks.run('schema.changed', { action: 'delete', kind: 'content-type', uid, before, after: null, user });
    return true;
  },

  /**
   * Persist a new display order. `uids` may be the full list or one group
   * (collection types or single types); positions are rewritten for every
   * type so the overall order stays consistent.
   */
  async reorder(uids, { user = null } = {}) {
    const requested = (Array.isArray(uids) ? uids : []).map(String).filter((uid) => registry.has(uid));
    if (!requested.length) throw new HttpError(400, 'Provide the content-type uids in their new order.');
    const before = registry.all().map((s) => s.uid);
    const moved = new Set(requested);
    // Keep untouched types where they were; place the moved group in the
    // slots it occupied, in the requested order.
    const queue = [...requested];
    const final = before.map((uid) => (moved.has(uid) ? queue.shift() : uid));
    await ContentType.sequelize.transaction(async (transaction) => {
      for (const [i, uid] of final.entries()) {
        await ContentType.update({ position: i + 1 }, { where: { uid }, transaction });
        registry.setPosition(uid, i + 1);
      }
    });
    await hooks.run('schema.changed', { action: 'reorder', kind: 'content-type', uid: 'display-order', before, after: final, user });
    return registry.all().map((s) => ({ uid: s.uid, position: s.position }));
  },

  // ── Components ─────────────────────────────────────────────────────────────
  listComponents() {
    return registry.allComponents();
  },

  async createComponent(input, { user = null } = {}) {
    const def = schemaService.normalizeComponent(input, null);
    const comp = await Component.create(def);
    registry.setComponent(comp);
    await hooks.run('schema.changed', { action: 'create', kind: 'component', uid: def.uid, before: null, after: def, user });
    return comp.get({ plain: true });
  },

  async updateComponent(uid, input, { user = null } = {}) {
    const comp = await Component.findOne({ where: { uid } });
    if (!comp) throw notFound('Component');
    const before = comp.get({ plain: true });
    const def = schemaService.normalizeComponent(input, before);
    comp.set({ displayName: def.displayName, description: def.description, icon: def.icon, attributes: def.attributes });
    comp.changed('attributes', true);
    await comp.save();
    registry.setComponent(comp);
    await hooks.run('schema.changed', { action: 'update', kind: 'component', uid, before, after: comp.get({ plain: true }), user });
    return comp.get({ plain: true });
  },

  async removeComponent(uid, { user = null } = {}) {
    const comp = await Component.findOne({ where: { uid } });
    if (!comp) throw notFound('Component');
    const refs = schemaService.referencesTo(uid);
    if (refs.length) throw new HttpError(409, `Cannot delete: used by ${refs.join(', ')}.`);
    const before = comp.get({ plain: true });
    await comp.destroy();
    registry.removeComponent(uid);
    await hooks.run('schema.changed', { action: 'delete', kind: 'component', uid, before, after: null, user });
    return true;
  },
};

export default contentTypeService;
