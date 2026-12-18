/**
 * Endpoint switches: is an endpoint enabled for an API version?
 * Read on every API request → cached per version for a few seconds, cleared on every change.
 */
import { ENDPOINTS } from './registry.js';

const KNOWN = new Set(ENDPOINTS.map((e) => e.id));

export function createSwitches({ models, hooks }) {
  const { ApiEndpointSetting } = models;
  // versionId → { at, rows: Map(endpointId → row) }. Kept a few seconds only: when more than one server process
  // uses the same database (PM2 cluster, a second server, UAT + a local copy), a change saved in one process
  // is seen by the others within TTL_MS instead of only after their restart.
  const TTL_MS = 3000;
  const cache = new Map();

  async function rowsFor(versionId, { fresh = false } = {}) {
    const key = Number(versionId);
    const hit = cache.get(key);
    if (fresh || !hit || Date.now() - hit.at > TTL_MS) {
      const rows = await ApiEndpointSetting.findAll({ where: { versionId: key } });
      cache.set(key, { at: Date.now(), rows: new Map(rows.map((r) => [r.endpointId, r])) });
    }
    return cache.get(key).rows;
  }

  return {
    invalidate() { cache.clear(); },

    /** true unless the Super Admin switched it off for this version. */
    async isEnabled(versionId, endpointId) {
      if (!versionId) return true;
      const row = (await rowsFor(versionId)).get(endpointId);
      return row ? Boolean(row.enabled) : true;
    },

    /** Map(endpointId → { enabled, note, updatedById, updatedAt }) for the admin page. */
    async stateFor(versionId) {
      const rows = await rowsFor(versionId, { fresh: true });
      return new Map(ENDPOINTS.map((e) => {
        const r = rows.get(e.id);
        return [e.id, { enabled: r ? Boolean(r.enabled) : true, note: r?.note || '', updatedById: r?.updatedById || null, updatedAt: r?.updatedAt || null }];
      }));
    },

    /**
     * Save switches for one version. changes: { [endpointId]: { enabled, note } }.
     * Returns the endpoints that changed ({ id, from, to }). Unknown ids are ignored.
     */
    async save(version, changes, { user = null } = {}) {
      const rows = await rowsFor(version.id, { fresh: true });
      const changed = [];
      for (const [id, want] of Object.entries(changes || {})) {
        if (!KNOWN.has(id)) continue;
        const enabled = Boolean(want.enabled);
        const note = String(want.note ?? '').trim().slice(0, 300) || null;
        const row = rows.get(id);
        const was = row ? Boolean(row.enabled) : true;
        if (row) {
          if (row.enabled === enabled && (row.note || null) === note) continue;
          await row.update({ enabled, note, updatedById: user?.id || null });
        } else {
          if (enabled && !note) continue; // nothing to store: enabled is the default
          await ApiEndpointSetting.create({ versionId: version.id, endpointId: id, enabled, note, updatedById: user?.id || null });
        }
        if (was !== enabled) changed.push({ id, from: was, to: enabled });
      }
      cache.delete(Number(version.id));
      if (changed.length) {
        await hooks.run('audit.event', {
          action: 'api.endpoints.update', category: 'api', status: 'success', user, entityType: 'api-version', entityId: version.id, entityLabel: `API ${version.name}`,
          before: Object.fromEntries(changed.map((c) => [c.id, c.from ? 'enabled' : 'disabled'])),
          after: Object.fromEntries(changed.map((c) => [c.id, c.to ? 'enabled' : 'disabled'])),
          meta: { version: version.name, disabled: changed.filter((c) => !c.to).map((c) => c.id), enabled: changed.filter((c) => c.to).map((c) => c.id) },
        }).catch(() => {});
      }
      return changed;
    },

    /** Copy every switch of one version to another (e.g. when a new version is created). */
    async copy(fromVersion, toVersion, { user = null } = {}) {
      const from = await this.stateFor(fromVersion.id);
      return this.save(toVersion, Object.fromEntries([...from].map(([id, s]) => [id, { enabled: s.enabled, note: s.note }])), { user });
    },
  };
}

export default createSwitches;
