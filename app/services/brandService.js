/**
 * Brand assets for the admin UI. Text comes from .env (BRAND_MARK / NAME /
 * TAGLINE); the favicon image comes from the "Site Settings" single type and,
 * when set, replaces the text brand mark and the browser-tab icon.
 */
import config from '../config/index.js';
import registry from '../models/registry.js';
import { Media } from '../models/index.js';
import hooks from './hooks.js';

export const SITE_SETTINGS_UID = 'site-setting';
const TTL_MS = 60_000;
let cache = null;
let cachedAt = 0;

async function load() {
  const entry = registry.get(SITE_SETTINGS_UID);
  if (!entry || !entry.schema.attributes.favicon) return { favicon: null };
  const row = await entry.model.findOne({ order: [['id', 'ASC']] });
  const id = row?.get('favicon');
  if (!id) return { favicon: null };
  const media = await Media.findByPk(id);
  if (!media || !media.mime.startsWith('image/')) return { favicon: null };
  return { favicon: { id: media.id, url: media.url, thumbnailUrl: media.thumbnailUrl || media.url, mime: media.mime } };
}

export const brandService = {
  /** { mark, name, tagline, favicon|null } */
  async get() {
    if (!cache || Date.now() - cachedAt > TTL_MS) {
      try {
        cache = await load();
      } catch (err) {
        console.warn('[brand] could not load site settings:', err.message);
        cache = { favicon: null };
      }
      cachedAt = Date.now();
    }
    return { ...config.brand, ...cache };
  },

  invalidate() {
    cache = null;
  },

  /** Keep the cache fresh when Site Settings or media change. */
  registerHooks() {
    const onEntry = ({ uid }) => { if (uid === SITE_SETTINGS_UID) this.invalidate(); };
    for (const name of ['entry.afterCreate', 'entry.afterUpdate', 'entry.afterDelete', 'entry.afterTrash', 'entry.afterRestore', 'entry.afterPublish', 'entry.afterUnpublish', 'entry.afterSchedule', 'entry.afterUnschedule']) {
      hooks.register(name, onEntry, { plugin: 'core', priority: 50 });
    }
    hooks.register('schema.changed', () => this.invalidate(), { plugin: 'core', priority: 50 });
  },
};

export default brandService;
