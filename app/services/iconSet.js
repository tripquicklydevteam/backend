/**
 * Icons for content types & components. A schema's `icon` is stored as:
 *   "i:<name>"            built-in line icon (Lucide-style, 24×24, below)
 *   "fa:<style>:<name>"   Font Awesome Free icon (style: solid | regular | brands)
 *   anything else         a short emoji (e.g. "✈️", "👨‍👩‍👧", "🇮🇳")
 * Used server-side (EJS) and sent to the builder. The Font Awesome font and its
 * picker index live in /public/vendor/fontawesome (icons.json lists every free icon).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ICON_GROUPS = {
  Travel: {
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    'map-pin': '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
    compass: '<circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3z"/>',
    mountain: '<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
    palm: '<path d="M13 8c0-2.8-2.2-5-5-5H6v1a5 5 0 0 0 5 5"/><path d="M13 8c0-2.8 2.2-5 5-5h1v1a5 5 0 0 1-5 5"/><path d="M13 8a5 5 0 0 0-5 5v1h1a5 5 0 0 0 4-2M13 8a5 5 0 0 1 5 5v1h-1a5 5 0 0 1-4-2M13 8v14M9 22h8"/>',
    hotel: '<path d="M2 20V8a2 2 0 0 1 2-2h7v14M11 10h9a2 2 0 0 1 2 2v8M2 16h20M6 10h2M6 13h2"/>',
    bed: '<path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/>',
    car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2.7-3.6A2 2 0 0 0 13.7 6H8.3a2 2 0 0 0-1.6.8L4 10l-2.5 1.1A2 2 0 0 0 0 13v3c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M9 17h6"/>',
    bus: '<rect x="4" y="3" width="16" height="16" rx="2"/><path d="M4 11h16M8 19v2M16 19v2M8 15h.01M16 15h.01"/>',
    train: '<rect x="4" y="3" width="16" height="14" rx="2"/><path d="M4 11h16M12 3v8M8 21l2-4M16 21l-2-4M8 14h.01M16 14h.01"/>',
    ship: '<path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.4 18 22 12l-10-4-10 4 2.6 6M12 2v6M8 5h8l1 5"/>',
    ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
    luggage: '<rect x="6" y="7" width="12" height="13" rx="2"/><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3M10 20v2M14 20v2M10 11v5M14 11v5"/>',
    passport: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M8 17h8"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/>',
    tent: '<path d="M3.5 21 14 3M20.5 21 10 3M15.5 21 12 15l-3.5 6M2 21h20"/>',
  },
  Content: {
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
    newspaper: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8M15 18h-5M10 6h8v4h-8z"/>',
    book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
    pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    video: '<path d="m22 8-6 4 6 4V8z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    megaphone: '<path d="m3 11 18-5v12L3 14v-3zM11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    'message-circle': '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>',
    quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.3-.8-2-2-2H4c-1.3 0-2 .7-2 2v6c0 1.3.7 2 2 2h3c0 4-1 5-4 5zM15 21c3 0 7-1 7-8V5c0-1.3-.8-2-2-2h-4c-1.3 0-2 .7-2 2v6c0 1.3.7 2 2 2h3c0 4-1 5-4 5z"/>',
    'help-circle': '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    'layout-grid': '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
    blocks: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
    star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
    tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  },
  Business: {
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    'credit-card': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    wallet: '<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
    'shopping-bag': '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0"/>',
    gift: '<path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
    percent: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    award: '<circle cx="12" cy="8" r="6"/><path d="M15.5 12.9 17 22l-5-3-5 3 1.5-9.1"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  },
  System: {
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    navigation: '<path d="m3 11 19-9-9 19-2-8z"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  },
};

/** Flat name → svg inner markup. */
export const ICONS = Object.fromEntries(Object.values(ICON_GROUPS).flatMap((g) => Object.entries(g)));

// ── Font Awesome Free (names validated against the bundled index) ───────────
const FA_STYLES = { s: 'solid', r: 'regular', b: 'brands' };
const FA_INDEX_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/vendor/fontawesome/icons.json');
/** name → Set of styles ("solid" | "regular" | "brands"). Empty if the index is missing. */
export const FA_ICONS = (() => {
  const map = new Map();
  try {
    const idx = JSON.parse(fs.readFileSync(FA_INDEX_FILE, 'utf8'));
    for (const [name, , styles] of idx.icons || []) map.set(name, new Set([...styles].map((c) => FA_STYLES[c]).filter(Boolean)));
  } catch { /* index missing → Font Awesome values are rejected, other icons still work */ }
  return map;
})();
const FA_RE = /^fa:(solid|regular|brands):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** Parse "fa:<style>:<name>" → { style, name } when it is a real Font Awesome Free icon. */
export function parseFa(value) {
  const m = FA_RE.exec(String(value ?? '').trim());
  if (!m || !FA_ICONS.get(m[2])?.has(m[1])) return null;
  return { style: m[1], name: m[2] };
}

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
const graphemes = (s) => (segmenter ? [...segmenter.segment(s)].map((x) => x.segment) : [...s]);

/** Normalise a stored icon value: "i:<name>", "fa:<style>:<name>" or a short emoji/text. */
export function normalizeIcon(value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (v.startsWith('i:')) return ICONS[v.slice(2)] ? v : null;
  if (v.startsWith('fa:')) return parseFa(v) ? v : null;
  // Emoji / short text: at most 4 user-perceived characters (a family or flag
  // emoji counts as one), no markup, capped length.
  const clean = v.replace(/[<>"'&\u0000-\u001f]/g, '');
  const chars = graphemes(clean).slice(0, 4);
  let out = '';
  for (const c of chars) { if ((out + c).length > 48) break; out += c; }
  return out || null;
}

/** Server-side render helper → HTML (svg, Font Awesome glyph or escaped emoji span). */

/**
 * Emoji used instead of line icons everywhere in the admin (icon partial + content-type icons).
 * One place: change an emoji here and it changes on every page.
 */
export const EMOJI = Object.freeze({
  // navigation & layout
  home: '🏠', menu: '☰', 'panel-left': '◧', 'panel-left-open': '◨', chevron: '›', down: '⌄', external: '↗️', search: '🔍', grip: '⠿',
  // actions
  plus: '➕', edit: '✏️', trash: '🗑️', 'trash-x': '❌', restore: '♻️', copy: '📋', upload: '⬆️', download: '⬇️', transfer: '🔄', check: '✔️', x: '✖️',
  bug: '🐞', eye: '👁️', filter: '🧹', history: '🕘', logout: '🚪', lock: '🔒', key: '🔑', link: '🔗', archive: '🗄️', audit: '📝', flag: '🚩', zap: '⚡',
  // content
  file: '📄', 'file-text': '📃', single: '🧾', newspaper: '📰', book: '📖', pen: '✍️', image: '🖼️', video: '🎬', megaphone: '📣', 'message-circle': '💬',
  quote: '❝', 'help-circle': '❓', list: '📋', 'layout-grid': '🔲', layout: '📐', blocks: '🧩', layers: '🗂️', folder: '📁', star: '⭐', heart: '❤️',
  tag: '🏷️', bookmark: '🔖', palette: '🎨', sliders: '🎛️', settings: '⚙️', plug: '🔌', git: '🌿', shield: '🛡️', database: '🗃️', bell: '🔔', navigation: '🧭',
  // people & business
  users: '👥', user: '👤', briefcase: '💼', 'credit-card': '💳', wallet: '👛', 'shopping-bag': '🛍️', gift: '🎁', percent: '🎟️', tax: '🧮', building: '🏢', award: '🏆',
  desk: '🛎️', invoice: '🧾',
  cart: '🛒', package: '📦', chart: '📊', calendar: '📅', clock: '⏰', mail: '✉️', phone: '📞',
  // travel
  plane: '✈️', globe: '🌍', 'map-pin': '📍', map: '🗺️', compass: '🧭', mountain: '⛰️', palm: '🌴', hotel: '🏨', bed: '🛏️', car: '🚗', bus: '🚌',
  train: '🚆', ship: '🚢', ticket: '🎫', luggage: '🧳', passport: '🛂', camera: '📷', utensils: '🍽️', tent: '⛺',
  // appearance
  sun: '☀️', moon: '🌙',
});
/** Emoji for an icon name (falls back to 📄). */
export const emojiFor = (name, fallback = 'file') => EMOJI[name] || EMOJI[fallback] || '📄';
/** <span> with the emoji, keeping the "icon" class so existing sizes / spacing apply. */
export const emojiSpan = (name, cls = '', fallback = 'file') => `<span class="icon icon-emoji ${cls}" aria-hidden="true">${emojiFor(name, fallback)}</span>`;
/** Common Font Awesome names → EMOJI keys. */
const FA_EMOJI = { 'plane-departure': 'plane', 'location-dot': 'map-pin', 'map-location-dot': 'map', 'hotel': 'hotel', 'bed': 'bed', 'user-group': 'users', 'people-group': 'users', 'person': 'user', 'umbrella-beach': 'palm', 'mountain-sun': 'mountain', 'house': 'home', 'gear': 'settings', 'file-lines': 'file-text', 'newspaper': 'newspaper', 'blog': 'pen', 'pen-nib': 'pen', 'tags': 'tag', 'layer-group': 'layers', 'cube': 'blocks', 'cubes': 'blocks', 'suitcase-rolling': 'luggage', 'utensils': 'utensils', 'camera': 'camera', 'star': 'star', 'heart': 'heart', 'globe': 'globe', 'route': 'navigation', 'compass': 'compass', 'ticket': 'ticket', 'bus': 'bus', 'train': 'train', 'car': 'car', 'ship': 'ship' };

export function renderIcon(value, fallback = 'file', cls = '') {
  const v = normalizeIcon(value);
  const fa = v && v.startsWith('fa:') ? parseFa(v) : null;
  if (fa) return emojiSpan(FA_EMOJI[fa.name] || fa.name, cls, fallback); // Font Awesome picks show as emoji too (unknown names: the fallback emoji)
  const name = v && v.startsWith('i:') ? v.slice(2) : !v ? fallback : null;
  if (name && (ICONS[name] || EMOJI[name])) return emojiSpan(name, cls, fallback);
  return `<span class="emoji-icon ${cls}" aria-hidden="true">${v}</span>`;
}
