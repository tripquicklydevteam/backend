/**
 * Settings → Demo data (Super Admin only). Same code as "npm run demo:*" (app/seeders/demo):
 *   Import / reset to the demo data · Clear all content & business data · Save the current data as the demo data.
 * Import and clear work in every environment; on Production only while the database holds no real customers or bookings,
 * and with a longer word to type. Saving writes files of the codebase, so only on Development.
 * Each import / clear first copies the replaced rows (and removed images) to backups/.
 */
import config from '../config/index.js';
import { forbidden, HttpError } from '../services/errors.js';
import { demoStatus, importDemo, clearData, saveSnapshot } from '../seeders/demo/index.js';

let running = false;
const isSuper = (u) => u?.role?.code === 'super-admin';
const WORDS = config.isProd ? { import: 'IMPORT PRODUCTION', clear: 'CLEAR PRODUCTION', save: 'SAVE' } : { import: 'IMPORT', clear: 'CLEAR', save: 'SAVE' };

async function render(res, extra = {}) {
  res.set('Cache-Control', 'no-store'); // the demo password is shown once
  res.render('settings/demo-data', { title: 'Demo data', st: await demoStatus(), words: WORDS, envLabel: config.envInfo.label, isProd: config.isProd, isDev: config.isDev, done: null, error: null, ...extra });
}

async function run(req, res, action, fn) {
  if (!isSuper(req.user)) throw forbidden('Only a Super Admin can manage the demo data.');
  if (String(req.body?.confirm || '').trim().toUpperCase() !== WORDS[action]) {
    return render(res.status(422), { error: `Type ${WORDS[action]} in the box to confirm.` });
  }
  if (running) throw new HttpError(409, 'Another demo data action is running — please wait.');
  running = true;
  try {
    const out = await fn();
    return render(res, { done: { action, ...out } });
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) return render(res.status(err.status), { error: err.message });
    throw err;
  } finally { running = false; }
}

export const demoDataController = {
  async page(req, res) {
    if (!isSuper(req.user)) throw forbidden('Only a Super Admin can manage the demo data.');
    return render(res);
  },
  import: (req, res) => run(req, res, 'import', () => importDemo({ password: String(req.body?.password || '').trim() || null, user: req.user })),
  clear: (req, res) => run(req, res, 'clear', () => clearData({ user: req.user })),
  save: (req, res) => run(req, res, 'save', () => {
    if (!config.isDev) throw new HttpError(409, 'The demo data can only be saved on Development — it writes files of the codebase.');
    return saveSnapshot({ user: req.user });
  }),
};

export default demoDataController;
