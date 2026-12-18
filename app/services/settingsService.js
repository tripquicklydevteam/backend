/** Cached key/value system settings. */
import { Setting } from '../models/index.js';

export const SETTING_DEFAULTS = Object.freeze({
  'auth.adminRegistration': false,
  'auth.adminRegistrationRole': 'author',
  'auth.apiRegistration': false,
  'auth.rememberMe': true, // show "Keep me signed in" on the admin login page
  'auth.rememberMeDays': 30, // 1–90
  'auth.resetLinkMinutes': 60, // self-service reset link validity, 10–1440
  'auth.resetAdminLinkHours': 24, // links an admin sends from Users, 1–72
  'auth.passwordChangedEmail': true, // "your password was changed" security email
  'auth.apiResetUrl': '', // front-end page for API resets; blank = <Front-end URL>/reset-password
  'general.siteName': 'Trip Quickly',
  'general.siteUrl': 'https://tripquickly.com',
  'api.defaultPageSize': 25,
  'api.maxPageSize': 100,
  'media.thumbnailWidth': 400,
});

const cache = new Map();
let loaded = false;

async function ensureLoaded() {
  if (loaded) return;
  const rows = await Setting.findAll();
  rows.forEach((r) => cache.set(r.key, r.value));
  loaded = true;
}

export const settingsService = {
  async get(key) {
    await ensureLoaded();
    return cache.has(key) ? cache.get(key) : SETTING_DEFAULTS[key];
  },

  async getAll() {
    await ensureLoaded();
    const out = { ...SETTING_DEFAULTS };
    for (const [k, v] of cache.entries()) out[k] = v;
    return out;
  },

  async set(key, value) {
    await ensureLoaded();
    const row = await Setting.findOne({ where: { key } });
    if (row) {
      row.value = value;
      row.changed('value', true);
      await row.save();
    } else {
      await Setting.create({ key, value });
    }
    cache.set(key, value);
    return value;
  },

  async setMany(obj) {
    for (const [k, v] of Object.entries(obj)) await this.set(k, v);
  },

  invalidate() {
    cache.clear();
    loaded = false;
  },
};

export default settingsService;
