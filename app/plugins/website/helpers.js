/** Helpers of the website views (`h` in every template of app/views/website). */
import { ICONS, LOGOS } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const NETWORKS = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', whatsapp: 'WhatsApp' };

/** Amenities of the hotel list: filter key, label and icon. Matching ignores case, spaces and dashes. */
export const AMENITIES = [
  { key: 'pool', label: 'Swimming Pool', icon: 'pool' },
  { key: 'wifi', label: 'Wi-Fi', icon: 'wifi' },
  { key: 'restaurant', label: 'Restaurant', icon: 'food' },
  { key: 'room-service', label: 'Room Service', icon: 'bell' },
  { key: 'parking', label: 'Parking', icon: 'parking' },
];
const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

export const lines = (text) => String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const split = (text) => String(text ?? '').split('|').map((x) => x.trim());
/** "South Goa | 4N" per line → [['South Goa', '4N'], …] */
export const pairs = (text) => lines(text).map((l) => { const i = l.indexOf('|'); return i < 0 ? [l, ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; });
export const num = (n) => Number(n || 0).toLocaleString('en-IN');
export const inr = (n, space = '') => `₹${space}${num(n)}`;

/** Only addresses a website link may have; anything else (javascript:, data: …) becomes "#". */
export function safeUrl(url) {
  const u = String(url ?? '').trim();
  return /^(https?:\/\/|\/(?![/\\])|#|\?|tel:|mailto:)/i.test(u) ? u : '#';
}

/** Discount text of a card: the editor's own text, otherwise worked out from the two prices. */
export function discount(c) {
  if (c.discount) return c.discount;
  const off = c.old_price > c.price ? Math.round((1 - c.price / c.old_price) * 100) : 0;
  return off ? `${off}% OFF` : '';
}

/** "9547142736" or "+880 1911-694826" → tel: link (10 digits = Indian number). */
export function telHref(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '#';
  return `tel:+${digits.length === 10 ? `91${digits}` : digits}`;
}

export const ratingWord = (r) => (r >= 4.5 ? 'Excellent' : r >= 4 ? 'Very Good' : r >= 3.5 ? 'Good' : r >= 3 ? 'Average' : '');

/**
 * Helpers of one page. `used` collects the icons drawn on it, so only those are sent;
 * `id()` keeps element ids unique when a block is used twice.
 */
export function pageHelpers({ path = '/', under = null } = {}) {
  const used = new Set();
  const ids = new Map();
  const pathOf = (url) => (String(url ?? '').split(/[?#]/)[0].replace(/\/+$/, '') || '/home').toLowerCase();
  const here = pathOf(path);
  const isPath = (url) => /^\/(?!\/)/.test(String(url ?? ''));
  return {
    used, esc, lines, split, pairs, num, inr, url: safeUrl, off: discount, tel: telHref, word: ratingWord, AMENITIES,
    /** Text with the editor's line breaks, as safe HTML. */
    br: (text) => lines(text).map(esc).join(' <br>'),
    slug: (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    src: (media, fallback = '') => media?.url || fallback,
    /** Smaller copy of a photo (Settings → Image sizes), for thumbnails. */
    small: (media) => media?.formats?.small?.url || media?.url || '',
    /** Attributes of a link that leaves the website. */
    ext: (url) => (/^https?:\/\//i.test(String(url ?? '')) ? ' target="_blank" rel="noopener"' : ''),
    network: (n) => NETWORKS[n] || n,
    social: (n) => LOGOS[n] || '',
    icon(name, style = '') {
      if (!ICONS[name]) return '';
      used.add(name);
      return `<svg class="${name === 'google' ? 'g-logo' : 'ic'}" aria-hidden="true"${style ? ` style="${esc(style)}"` : ''}><use href="#i-${name}"/></svg>`;
    },
    id(name) {
      const n = (ids.get(name) || 0) + 1;
      ids.set(name, n);
      return n === 1 ? name : `${name}-${n}`;
    },
    isHere: (url) => isPath(url) && pathOf(url) === here,
    isUnder: (url) => Boolean(under) && isPath(url) && pathOf(url) === under,
    /** "Curio’s, Srinagar": name + town for the description of a photo. */
    named(c) {
      const town = String(c.location || '').split(',').pop().trim();
      return town && !String(c.name).includes(town) ? `${c.name}, ${town}` : c.name;
    },
    /** 4.4 → "4-5" (class of the star rating, half stars). */
    half: (r) => String(Math.round(Number(r || 0) * 2) / 2).replace('.', '-'),
    amenities: (text) => lines(text).map((l) => AMENITIES.find((a) => plain(a.label) === plain(l)) || { key: '', label: l, icon: '' }),
  };
}
