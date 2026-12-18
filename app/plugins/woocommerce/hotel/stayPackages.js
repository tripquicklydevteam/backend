/**
 * Stay packages (hotel "variants")
 * ────────────────────────────────
 * Bundles a guest can add to a hotel booking — e.g. Honeymoon package (cake, flowers, candle-light
 * dinner), Airport pickup, Sightseeing tour, Extra breakfast. Each hotel lists its own in the Hotel
 * entry (field "Stay packages"), mirrored to the booking engine (Hotel.stayPackages).
 *
 *   price × units × quantity, where units depend on how it is charged:
 *     Per stay · Per night · Per guest · Per guest per night · Per room per night
 *   GST: the package's own rate (default 18%), or 0 when hotel GST is switched off. When hotel prices
 *   include tax, the package price includes it too.
 *
 * Coupons do not discount stay packages. Payment: the same pay-now share as the rooms
 * (full / part / at the hotel). The booking keeps a snapshot (HotelBooking.extras), so later price
 * changes never alter a booking; date changes re-count the nights and guests with the snapshot prices.
 */
export const STAY_PACKAGE_COMPONENT = 'hotel.stay-package';
export const STAY_PACKAGES_FIELD = 'stay_packages';

export const CHARGE_TYPES = {
  per_stay: 'Per stay',
  per_night: 'Per night',
  per_guest: 'Per guest',
  per_guest_night: 'Per guest per night',
  per_room_night: 'Per room per night',
};
const CHARGE_KEY = Object.fromEntries(Object.entries(CHARGE_TYPES).map(([k, l]) => [l.toLowerCase(), k]));

export function stayPackageComponentDef() {
  return {
    category: 'hotel', name: 'stay-package', displayName: 'Stay package', icon: 'i:gift',
    description: 'An extra a guest can add to a booking, e.g. Honeymoon package or Airport pickup.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 80, description: 'Shown to guests, e.g. “Honeymoon package”.' },
      { name: 'description', type: 'text', maxLength: 600, description: 'What is included, e.g. “Cake, flower bed decoration and candle-light dinner”.' },
      { name: 'price', type: 'decimal', required: true, min: 0, description: 'In ₹, charged as set below.' },
      { name: 'charge', type: 'enumeration', enum: Object.values(CHARGE_TYPES), default: 'Per stay', allowNewValues: false, description: 'How the price is counted.' },
      { name: 'max_quantity', type: 'integer', min: 1, max: 20, default: 1, description: 'How many a guest can add (e.g. 2 airport pickups). 1 = add or not.' },
      { name: 'gst_percent', type: 'decimal', min: 0, max: 28, default: 18, description: 'GST on this package (services usually 18%). Not charged when hotel GST is off.' },
      { name: 'image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'active', type: 'boolean', default: true, description: 'Switch off to stop offering it (bookings keep it).' },
    ],
  };
}

const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'package';
const num = (v, d = null) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));

/** Entry field value → engine list [{ key, name, description, price, charge, maxQty, taxRate, imageId, active }]. */
export function stayPackagesFromEntry(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list.slice(0, 30) : []) {
    const x = raw && typeof raw === 'object' ? raw : {};
    const name = String(x.name || '').trim().slice(0, 80);
    const price = num(x.price);
    if (!name || price === null || price < 0) continue;
    let key = slug(name);
    for (let i = 2; seen.has(key); i += 1) key = `${slug(name)}-${i}`;
    seen.add(key);
    out.push({
      key, name, description: String(x.description || '').trim().slice(0, 600) || null, price: Math.round(price * 100) / 100,
      charge: CHARGE_KEY[String(x.charge || '').toLowerCase()] || (CHARGE_TYPES[x.charge] ? x.charge : 'per_stay'),
      maxQty: Math.min(20, Math.max(1, Math.round(num(x.max_quantity, 1)))), taxRate: Math.min(28, Math.max(0, num(x.gst_percent, 18))),
      imageId: num(x.image), active: x.active !== false,
    });
  }
  return out;
}

/** Units for one package on this stay. */
export function unitsFor(charge, { nights, guests, rooms }) {
  return { per_stay: 1, per_night: nights, per_guest: guests, per_guest_night: guests * nights, per_room_night: rooms * nights }[charge] ?? 1;
}

/**
 * Price the chosen stay packages.
 * @param {Array} offered   the hotel's packages (or a booking's snapshot)
 * @param {Array} chosen    [{ key, qty }]
 * @param {object} stay     { nights, guests, rooms }
 * @param {object} tax      { enabled, inclusive }
 * @returns {{ lines, errors, subtotal, tax, total, taxLines }}  (money in paise)
 */
export function priceStayPackages(offered, chosen, stay, tax) {
  const errors = {};
  const lines = [];
  const byKey = new Map((offered || []).map((p) => [p.key, p]));
  const want = new Map();
  for (const c of Array.isArray(chosen) ? chosen.slice(0, 30) : []) {
    const key = String(c?.key || '').trim();
    if (!key) continue;
    const qty = c?.qty === undefined || c?.qty === null || c?.qty === '' ? 1 : Number(c.qty);
    want.set(key, (want.get(key) || 0) + (Number.isFinite(qty) ? qty : NaN));
  }
  let i = 0;
  for (const [key, qty] of want) {
    const p = byKey.get(key);
    const k = `extras.${i}`;
    i += 1;
    if (!p || p.active === false) { errors[k] = 'This stay package is no longer offered.'; continue; }
    if (!Number.isInteger(qty) || qty < 1) { errors[k] = `${p.name}: choose a quantity of 1 or more.`; continue; }
    if (qty > (p.maxQty || 1)) { errors[k] = `${p.name}: at most ${p.maxQty || 1}.`; continue; }
    const units = unitsFor(p.charge, stay);
    const amount = Math.round(Number(p.price) * 100) * units * qty;
    const rate = tax.enabled === false ? 0 : Number(p.taxRate ?? 18);
    const t = tax.inclusive ? amount - Math.round(amount / (1 + rate / 100)) : Math.round((amount * rate) / 100);
    lines.push({ key: p.key, name: p.name, description: p.description || null, charge: p.charge, chargeLabel: CHARGE_TYPES[p.charge], price: Number(p.price), qty, units, amount, taxRate: rate, tax: t, total: tax.inclusive ? amount : amount + t, maxQty: p.maxQty, taxRateSet: p.taxRate ?? 18 });
  }
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const taxSum = lines.reduce((s, l) => s + l.tax, 0);
  const total = lines.reduce((s, l) => s + l.total, 0);
  const taxLines = Object.values(lines.reduce((acc, l) => { acc[l.taxRate] = acc[l.taxRate] || { rate: l.taxRate, amount: 0 }; acc[l.taxRate].amount += l.tax; return acc; }, {}));
  return { lines, errors, subtotal, tax: taxSum, total, taxLines };
}

/** Booking snapshot (stored on HotelBooking.extras, money in ₹). */
export const snapshot = (lines) => lines.map((l) => ({
  key: l.key, name: l.name, description: l.description, charge: l.charge, price: l.price, qty: l.qty, units: l.units, maxQty: l.maxQty,
  taxRate: l.taxRate, taxRateSet: l.taxRateSet, amount: l.amount / 100, tax: l.tax / 100, total: l.total / 100,
}));
/** Snapshot → "offered" list, to re-price a booking after a date change with the prices it was sold at. */
export const offeredFromSnapshot = (snap) => (snap || []).map((s) => ({ key: s.key, name: s.name, description: s.description, price: s.price, charge: s.charge, maxQty: Math.max(s.maxQty || 1, s.qty || 1), taxRate: s.taxRateSet ?? s.taxRate, active: true }));

/** Add the field to the Hotel content type once (an admin may remove it later). */
export async function ensureStayPackagesField(registry, hotelUid) {
  const { default: contentTypeService } = await import('../../../services/contentTypeService.js');
  if (!registry.getComponent(STAY_PACKAGE_COMPONENT)) await contentTypeService.createComponent(stayPackageComponentDef());
  const schema = registry.getSchema(hotelUid);
  if (!schema || schema.attributes[STAY_PACKAGES_FIELD]) return false;
  const attributes = [...Object.entries(schema.attributes).map(([name, a]) => ({ name, ...a })), { name: STAY_PACKAGES_FIELD, type: 'component', component: STAY_PACKAGE_COMPONENT, repeatable: true, max: 30, description: 'Extras guests can add when booking — e.g. Honeymoon package, Airport pickup, Sightseeing. Coupons do not discount them.' }];
  await contentTypeService.update(hotelUid, { displayName: schema.displayName, description: schema.description, icon: schema.icon, draftAndPublish: schema.draftAndPublish, attributes });
  return true;
}
