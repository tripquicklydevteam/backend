/**
 * Trash (WordPress-style) — one place that knows about trashed content and media.
 *
 *  • "Delete" anywhere in the admin or REST API only MOVES an entry / file to the Trash.
 *  • Trashed items keep all their data, relations and files and can be restored.
 *  • Only a Super Admin can "Delete permanently" or "Empty Trash".
 *  • Optional auto-empty after TRASH_AUTO_EMPTY_DAYS days (default 0 = never).
 */
import config from '../config/index.js';
import registry from '../models/registry.js';
import { User } from '../models/index.js';
import entryService, { displayField } from './entryService.js';
import mediaService from './mediaService.js';
import permissionService from './permissionService.js';
import { forbidden } from './errors.js';
import hooks from './hooks.js';

const isSuper = (user) => user?.role?.code === 'super-admin';

let timer = null;
// Sidebar badge cache: userId → { value, at }. Cleared whenever something is trashed / restored / deleted.
const badgeCache = new Map();
const BADGE_TTL = 30_000;
for (const name of ['entry.afterTrash', 'entry.afterRestore', 'entry.afterDelete']) {
  hooks.register(name, () => badgeCache.clear(), { plugin: 'core', priority: 50 });
}

export const trashService = {
  autoEmptyDays: () => config.trash.autoEmptyDays,

  invalidate() {
    badgeCache.clear();
  },

  /** Cached item count for the sidebar "Trash" badge (never throws). */
  async badgeFor(user) {
    if (!user) return 0;
    const hit = badgeCache.get(user.id);
    if (hit && Date.now() - hit.at < BADGE_TTL) return hit.value;
    let value = 0;
    try {
      value = await this.totalFor(user);
    } catch (err) {
      console.warn('[trash] badge count failed:', err.message);
    }
    badgeCache.set(user.id, { value, at: Date.now() });
    return value;
  },

  /** Permanent deletion is reserved for Super Admins. */
  canDeletePermanently(user) {
    return isSuper(user);
  },

  assertCanDeletePermanently(user) {
    if (!this.canDeletePermanently(user)) throw forbidden('Only a Super Admin can permanently delete items from the Trash.');
  },

  /** Content types whose Trash this user may open (needs the delete permission). */
  async visibleTypes(user) {
    const out = [];
    for (const schema of registry.all()) {
      if (!(await permissionService.can(user, 'delete', schema.uid))) continue;
      const conditions = await permissionService.conditions(user, 'delete', schema.uid);
      out.push({ schema, creatorId: conditions?.includes('isCreator') ? user.id : null });
    }
    return out;
  },

  /**
   * Overview for the Trash page: counts per type + the most recent trashed items
   * across every type the user can manage.
   */
  async overview(user, { type = '', q = '', limit = 200 } = {}) {
    const types = await this.visibleTypes(user);
    const counts = [];
    const items = [];
    for (const { schema, creatorId } of types) {
      const res = await entryService.findTrash(schema.uid, { q: type && type !== schema.uid ? '' : q, pageSize: 100, creatorId });
      const total = res.meta.pagination.total;
      counts.push({ uid: schema.uid, displayName: schema.displayName, kind: schema.kind, icon: schema.icon, total });
      if (type && type !== schema.uid) continue;
      if (type === 'media') continue;
      const field = displayField(schema);
      for (const e of res.data) {
        items.push({
          uid: schema.uid,
          typeName: schema.displayName,
          kind: schema.kind,
          icon: schema.icon,
          id: e.id,
          label: (field && e[field]) || `${schema.displayName} #${e.id}`,
          status: schema.draftAndPublish ? e.status : null,
          deletedAt: e.deletedAt,
          deletedById: e.deletedById,
        });
      }
    }
    items.sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt));
    const userIds = [...new Set(items.map((i) => i.deletedById).filter(Boolean))];
    const users = new Map((await User.findAll({ where: { id: userIds } })).map((u) => [u.id, u.fullName]));
    items.forEach((i) => { i.deletedBy = users.get(i.deletedById) || null; });
    const media = (await permissionService.can(user, 'delete', 'media')) ? await mediaService.trashStats() : null;
    return {
      counts,
      items: items.slice(0, limit),
      totalItems: counts.filter((c) => !type || c.uid === type).reduce((t, c) => t + c.total, 0),
      media,
    };
  },

  /** Total trashed entries + files the user can see (sidebar / dashboard badge). */
  async totalFor(user) {
    let total = 0;
    for (const { schema, creatorId } of await this.visibleTypes(user)) {
      total += creatorId ? (await entryService.findTrash(schema.uid, { pageSize: 1, creatorId })).meta.pagination.total : await entryService.trashCount(schema.uid);
    }
    if (await permissionService.can(user, 'delete', 'media')) total += (await mediaService.trashStats()).files;
    return total;
  },

  /** Permanently delete everything in the Trash (optionally one content type, or 'media'). */
  async empty(user, { type = '' } = {}) {
    this.assertCanDeletePermanently(user);
    let removed = 0;
    for (const schema of registry.all()) {
      if (type && type !== schema.uid) continue;
      for (const id of await entryService.trashedIds(schema.uid)) {
        await entryService.destroyPermanently(schema.uid, id, { user, meta: { source: 'admin', emptyTrash: true } });
        removed += 1;
      }
    }
    if (!type || type === 'media') {
      for (const id of await mediaService.trashedIds()) {
        await mediaService.destroyPermanently(id);
        removed += 1;
      }
    }
    badgeCache.clear();
    return removed;
  },

  /** Auto-empty items trashed more than N days ago (only when TRASH_AUTO_EMPTY_DAYS > 0). */
  async purgeExpired() {
    const days = this.autoEmptyDays();
    if (!days) return 0;
    const olderThan = new Date(Date.now() - days * 86_400_000);
    let removed = 0;
    for (const schema of registry.all()) {
      for (const id of await entryService.trashedIds(schema.uid, { olderThan })) {
        await entryService.destroyPermanently(schema.uid, id, { meta: { source: 'auto-empty-trash' } }).catch((err) => console.error(`[trash] ${schema.uid} #${id}: ${err.message}`));
        removed += 1;
      }
    }
    for (const id of await mediaService.trashedIds({ olderThan })) {
      await mediaService.destroyPermanently(id).catch((err) => console.error(`[trash] media #${id}: ${err.message}`));
      removed += 1;
    }
    badgeCache.clear();
    if (removed) console.log(`[trash] auto-emptied ${removed} item(s) older than ${days} day(s)`);
    return removed;
  },

  /** Run the auto-empty sweep at boot and every 6 hours (no-op when disabled). */
  startScheduler() {
    if (timer || !this.autoEmptyDays()) return;
    const run = () => this.purgeExpired().catch((err) => console.error('[trash] auto-empty failed:', err.message));
    run();
    timer = setInterval(run, 6 * 3_600_000);
    timer.unref();
  },
};

export default trashService;
