/**
 * The people in the demo data are invented, but a phone number could belong to somebody.
 * On Production nothing is sent to them: their numbers are remembered at the demo import (until the data is cleared),
 * and the e-mail domains reserved for examples (example.com …) never get mail.
 */
import settingsService from './settingsService.js';

const KEY = 'demo.phones';
const last10 = (v) => String(v ?? '').replace(/\D/g, '').slice(-10);

export const isExampleEmail = (addr) => /@([a-z0-9-]+\.)*(example\.(com|net|org)|example|test|invalid)>?\s*$/i.test(String(addr || '').trim());

export async function isDemoPhone(phone) {
  const n = last10(phone);
  return n.length === 10 && ((await settingsService.get(KEY)) || []).includes(n);
}

/** Every phone number of the snapshot tables ({ name: { columns, rows } }). */
export function phonesOf(tables) {
  const out = new Set();
  for (const t of Object.values(tables)) {
    const cols = t.columns.map((c, i) => (/(^|_)(phone|whatsapp|mobile)(_|$)/i.test(c) ? i : -1)).filter((i) => i >= 0);
    for (const r of t.rows) for (const i of cols) { const n = last10(r[i]); if (n.length === 10) out.add(n); }
  }
  return [...out];
}
export const rememberPhones = (list) => settingsService.set(KEY, list);
