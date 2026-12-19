/**
 * WooCommerce (Packages) — commerce engine.
 * Products are Packages: entries of the collection types chosen in settings.
 *
 * Money is computed in integer minor units (paise) and stored as DECIMAL(12,2).
 */
import { Op } from 'sequelize';
import config from '../../config/index.js';
import { encrypt, decrypt, randomToken } from '../../services/crypto.js';
import { HttpError, ValidationError, notFound } from '../../services/errors.js';
import mailService from '../../services/mailService.js';
import razorpay from './razorpay.js';
import { createPackagePricing } from './packagePricing.js';
import { contactInput } from './contact.js';
import taxonomyTree from '../../services/taxonomyTree.js';
import { presentTotals, totalsJson, splitPrice, splitJson, saleFields, uniqueSales, splitText, rateOf } from './totals.js';

export const ORDER_STATUSES = {
  pending: 'Pending payment',
  processing: 'Processing',
  'on-hold': 'On hold',
  'partially-paid': 'Partly paid', // installments: some paid, nothing overdue
  'payment-overdue': 'Payment overdue', // an installment date passed without payment
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  failed: 'Failed',
};
export const SALES_STATUSES = ['processing', 'completed', 'on-hold', 'partially-paid', 'payment-overdue'];
/** Statuses that hold seats (booking alive). */
export const LIVE_ORDER_STATUSES = ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing', 'completed'];
export const PAID_STATUSES = ['processing', 'completed'];
export const PAYMENT_METHODS = {
  razorpay: 'Razorpay (UPI, cards, netbanking, wallets)',
  bacs: 'Direct bank transfer',
  pay_at_office: 'Cash deposit at our office',
};
/** Package bookings are paid online (Razorpay) or by a cash deposit at the office only. */
export const PACKAGE_PAYMENT_METHODS = ['razorpay', 'pay_at_office'];
/** Payment modes an admin can choose on a manual order. */
export const MANUAL_PAYMENT_METHODS = {
  razorpay: 'Online (Razorpay)',
  pay_at_office: 'Cash deposit at our office',
};
/** Statuses an admin can choose when creating an order by hand. */
export const MANUAL_ORDER_STATUSES = ['pending', 'on-hold', 'processing', 'completed'];
export const COUPON_TYPES = { percent: 'Percentage discount', fixed_cart: 'Fixed cart discount', fixed_package: 'Fixed discount per traveller / guest', fixed_night: 'Fixed discount per room-night (hotels)' };
/** Where a coupon can be used. */
export const COUPON_FOR = { all: 'Everywhere', packages: 'Packages only', hotels: 'Hotels only', homestays: 'Homestays & Villas only' };
/** Area of a cart / booking line for coupons: packages, hotels or homestays (hotel lines carry kind = the property type). */
const lineArea = (line) => (line.uid !== 'hotel' ? 'packages' : line.kind === 'homestay-villa' ? 'homestays' : 'hotels');
export const couponFor = (c) => (COUPON_FOR[c?.appliesTo] ? c.appliesTo : 'all');
/** Manual order line: increase / decrease the price per person. */
export const ADJUST_MODES = { inc_pct: 'Increase by %', dec_pct: 'Decrease by %', inc_amt: 'Increase by ₹', dec_amt: 'Decrease by ₹' };
export const TAX_CLASSES = { standard: 'Standard rate', reduced: 'Reduced rate', zero: 'Zero rate' };
/** Sections that charge tax (Taxes page). Hotel uses per-night tariff slabs (Indian GST) or one flat rate. */
// area: the admin section the tax belongs to (Packages / Hotels / Homestays & Villas — WooCommerce → Taxes?for=…).
export const TAX_SECTIONS = {
  'group-package': { label: 'Group Package', plugin: 'woocommerce', unit: 'per person', area: 'packages' },
  'personal-package': { label: 'Personal Package', plugin: 'woocommerce', unit: 'per person', area: 'packages' },
  hotel: { label: 'Hotel booking', plugin: 'hotel', unit: 'per room-night', slabs: true, area: 'hotels' },
  'homestay-villa': { label: 'Homestays & Villas booking', plugin: 'hotel', unit: 'per room-night', slabs: true, area: 'homestays' },
};
/** The three admin areas (Packages / Hotels / Homestays & Villas). */
export const AREAS = { packages: 'Packages', hotels: 'Hotels', homestays: 'Homestays & Villas' };
export const DEFAULT_HOTEL_SLABS = [{ upTo: 1000, rate: 0 }, { upTo: 7500, rate: 5 }, { upTo: null, rate: 18 }];

const SECRET_KEY = () => config.mfa?.encryptionKey || config.security?.jwtSecret || config.security?.apiSecret || 'trip-quickly';
export const sealSecret = (v) => (v ? `enc:${encrypt(v, SECRET_KEY())}` : '');
export const openSecret = (v) => {
  if (!v) return '';
  if (!String(v).startsWith('enc:')) return String(v);
  try { return decrypt(String(v).slice(4), SECRET_KEY()); } catch { return ''; }
};

export const toMinor = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 100));
export const fromMinor = (p) => Math.round(Number(p || 0)) / 100;
const dec = (p) => fromMinor(p).toFixed(2);
const pad = (n) => String(n).padStart(2, '0');
/** Today as YYYY-MM-DD in the app time zone (process TZ = APP_TIMEZONE). */
export const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const addDaysStr = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const clean = (v, max = 200) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));

export function createCommerce(ctx, models) {
  const { WcPackage, WcCart, WcOrder, WcOrderItem, WcOrderNote, WcCoupon, WcCustomer, WcSeatBlock, WcAllotment } = models;
  const { registry, entryService, hooks, sequelize } = ctx;
  const cfg = () => ctx.config();

  // ── Audit Log ───────────────────────────────────────────────────────────────
  /** Send a WooCommerce activity to the Audit Log plugin (category "commerce"); never throws. */
  const audit = async ({ action, user = null, entityType, entityId, entityLabel, before, after, meta, status }) => {
    try {
      await hooks.run('audit.event', { action: `commerce.${action}`, category: 'commerce', status: status || 'success', user, entityType, entityId, entityLabel, before, after, meta });
    } catch (err) {
      console.error('[woocommerce] audit failed:', err.message);
    }
  };
  const orderSnap = (o) => (o ? { number: o.number, status: o.status, total: o.total, refundedTotal: o.refundedTotal, customerName: o.customerName, customerEmail: o.customerEmail, customerPhone: o.customerPhone, paymentMethod: o.paymentMethod, transactionId: o.transactionId, billing: o.billing, travellers: o.travellers, customerNote: o.customerNote } : null);

  // ── Formatting ──────────────────────────────────────────────────────────────
  /** "INR 24,999" / "INR 24,999.50" — used in backend dropdown names. */
  const inr = (n) => `INR ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  const money = (minor, currency = cfg().currency || 'INR') => {
    try {
      return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(fromMinor(minor));
    } catch {
      return `${currency} ${dec(minor)}`;
    }
  };

  // ── Packages ────────────────────────────────────────────────────────────────
  /**
   * WooCommerce "Products" are fixed: Group Package and Personal Package.
   *  - Group Package:    multiple fixed Travel Dates (set in the Package data box) — the only dates customers can book.
   *                      Each travel date has its own sales (date ranges that must end before that travel date).
   *  - Personal Package: the customer chooses any travel date.
   * Both: Regular price, multiple Sales (each: price, start date, end date), minimum & maximum persons.
   * Price = the sale running today (today within its start–end dates), otherwise the Regular price.
   */
  const PACKAGE_TYPES = ['group-package', 'personal-package'];
  const FIXED_DATE_TYPES = ['group-package'];
  const packageTypes = () => PACKAGE_TYPES.filter((uid) => registry.has(uid) && registry.getSchema(uid)?.kind === 'collectionType');
  const isPackageType = (uid) => packageTypes().includes(uid);
  /** Package festival prices & time offers (WooCommerce → Package festival & offers). */
  const pricing = createPackagePricing({ models, audit: (p) => audit(p), packageTypes: () => packageTypes(), labelFor: (uid) => registry.getSchema(uid)?.displayName || uid });

  /** Group Package's fixed-date field (component travel.dynamic-pricing, or any repeatable component with package_booking_date). */
  function dynamicField(schema) {
    if (!schema || !FIXED_DATE_TYPES.includes(schema.uid)) return null;
    const attrs = Object.entries(schema.attributes);
    const hit = attrs.find(([, a]) => a.type === 'component' && a.repeatable && a.component === 'travel.dynamic-pricing');
    if (hit) return hit[0];
    for (const [name, a] of attrs) {
      if (a.type !== 'component' || !a.repeatable) continue;
      if (registry.getComponent(a.component)?.attributes?.package_booking_date) return name;
    }
    return null;
  }

  /** Website / app booking closes this many days before travel (Settings; the team can still book). */
  const cutoffDays = (uid) => {
    const v = cfg().bookingCutoffDays?.[uid];
    const n = v === undefined || v === null || v === '' ? (FIXED_DATE_TYPES.includes(uid) ? 60 : 7) : Number(v);
    return Number.isInteger(n) && n >= 0 ? n : FIXED_DATE_TYPES.includes(uid) ? 60 : 7;
  };
  /** "fixed-dates" (Group Package) or "any-date" (Personal Package). */
  const bookingStyle = (uid) => (FIXED_DATE_TYPES.includes(uid) ? 'fixed-dates' : 'any-date');

  const metaDefaults = (uid, entryId) => ({
    contentTypeUid: uid, entryId, enabled: true, sku: null, regularPrice: null, salePrice: null, saleFrom: null, saleTo: null,
    taxClass: 'standard', manageStock: false, stockQty: null, lowStockThreshold: null, minPersons: 1, maxPersons: null, seatsPerDate: null, overbookSeats: null, purchaseNote: null,
    dateSalePrices: {}, sales: [], travelDate: null, travelDates: [], tripScope: 'national',
  });
  /** Sales list; an older single sale (salePrice + saleFrom/saleTo) becomes the first entry. */
  const salesOf = (m) => {
    if (Array.isArray(m.sales) && m.sales.length) return m.sales;
    if (m.salePrice !== null && m.salePrice !== undefined) return [{ price: Number(m.salePrice), startDate: m.saleFrom || null, endDate: m.saleTo || null }];
    return [];
  };
  /** Group Package travel dates [{ date, sales }]; an older single travel date (+ its sales) becomes the first entry. */
  const travelDatesOf = (m) => {
    if (Array.isArray(m.travelDates) && m.travelDates.length) {
      return m.travelDates.map((t) => ({ date: t.date, sales: Array.isArray(t.sales) ? t.sales : [], minPersons: t.minPersons ?? null, maxPersons: t.maxPersons ?? null, seats: t.seats ?? null }));
    }
    if (m.travelDate) return [{ date: m.travelDate, sales: salesOf(m) }];
    return [];
  };
  const normalizeMeta = (m) => {
    const group = FIXED_DATE_TYPES.includes(m.contentTypeUid);
    return { ...m, sales: group ? [] : salesOf(m), travelDates: group ? travelDatesOf(m) : [], dateSalePrices: {}, variants: variantsOf(m) };
  };

  // ── Variants (price tiers) ──────────────────────────────────────────────────
  // A package may have tiers such as Standard / Deluxe / Premium. Each tier has its own price per
  // person; the Regular price is the base. Sales, festival prices and time offers work on the base
  // price, and the tier adds its difference (tier price − Regular price) on top. Seats are shared.
  const variantKey = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'variant';
  function variantsOf(m) {
    return (Array.isArray(m?.variants) ? m.variants : []).filter((v) => v && v.name).map((v) => ({
      key: v.key || variantKey(v.name), name: String(v.name), price: v.price === null || v.price === undefined ? null : Number(v.price),
      hotelCategory: v.hotelCategory || null, description: v.description || null, isDefault: Boolean(v.isDefault), active: v.active !== false,
    }));
  }
  const activeVariants = (meta) => (meta.variants || variantsOf(meta)).filter((v) => v.active && v.price !== null);
  /** Price difference of a tier to the Regular price (minor units; may be negative). */
  const variantExtra = (meta, v) => (v ? toMinor(v.price) - (toMinor(meta.regularPrice) || 0) : 0);
  /**
   * The tier a booking uses → { variant } (null when the package has no tiers) or { error }.
   * Nothing chosen → the default tier (or the first). Matches the key or the name.
   */
  function pickVariant(meta, wanted) {
    const list = activeVariants(meta);
    if (!list.length) return { variant: null };
    const w = String(wanted ?? '').trim().toLowerCase();
    if (!w) return { variant: list.find((v) => v.isDefault) || list[0] };
    const v = list.find((x) => x.key === w || x.name.toLowerCase() === w);
    return v ? { variant: v } : { error: `Choose one of the options: ${list.map((x) => x.name).join(', ')}.` };
  }
  const withVariant = (unit, meta, v) => (unit === null || unit === undefined ? unit : Math.max(0, unit + variantExtra(meta, v)));

  /** Order statuses that keep their travellers' seats on a Group Package travel date. */
  const SEAT_STATUSES = LIVE_ORDER_STATUSES;
  /**
   * Seats already booked on each travel date of a package: Map("YYYY-MM-DD" → persons).
   * Counts orders that are pending, on hold, processing or completed (not cancelled, failed, refunded or in the Trash).
   */
  /** Is an allotment still holding stock for this date? Until `releaseDays` before the date (then it returns to everyone). */
  const allotmentHolds = (a, date, today = todayStr()) => a.status === 'active' && date >= a.dateFrom && date <= a.dateTo && addDaysStr(date, -(a.releaseDays || 0)) > today;
  async function seatsTaken(uid, entryId, { excludeOrderId = null, transaction, allotmentId = null } = {}) {
    const out = new Map();
    // Seats held back in Inventory count as taken until they are released.
    if (WcSeatBlock) for (const b of await WcSeatBlock.findAll({ where: { contentTypeUid: uid, entryId, releasedAt: null }, attributes: ['travelDate', 'seats'], transaction })) out.set(b.travelDate, (out.get(b.travelDate) || 0) + b.seats);
    const items = await WcOrderItem.findAll({ where: { contentTypeUid: uid, entryId, travelDate: { [Op.ne]: null } }, attributes: ['orderId', 'travelDate', 'quantity', 'allotmentId'], transaction });
    const orderIds = [...new Set(items.map((i) => i.orderId))].filter((id) => id !== excludeOrderId);
    const live = orderIds.length ? new Set((await WcOrder.findAll({ where: { id: { [Op.in]: orderIds }, status: { [Op.in]: SEAT_STATUSES } }, attributes: ['id'], transaction })).map((o) => o.id)) : new Set();
    for (const i of items) if (live.has(i.orderId)) out.set(i.travelDate, (out.get(i.travelDate) || 0) + i.quantity);
    // Allotments (agents / corporates): their unused seats count as taken until the release date.
    // A booking made from an allotment (allotmentId) may use that allotment's unused seats.
    if (WcAllotment) {
      const today = todayStr();
      for (const a of await WcAllotment.findAll({ where: { subjectType: uid, subjectId: entryId, status: 'active' }, transaction })) {
        if (a.id === Number(allotmentId)) continue;
        for (const d of [...new Set([a.dateFrom, a.dateTo])]) {
          if (!allotmentHolds(a, d, today)) continue;
          const used = items.filter((i) => i.allotmentId === a.id && i.travelDate === d && live.has(i.orderId)).reduce((t, i) => t + i.quantity, 0);
          const held = Math.max(0, a.quantity - used);
          if (held) out.set(d, (out.get(d) || 0) + held);
        }
      }
    }
    return out;
  }
  /** Unused seats of an allotment on a date (0 once released). */
  async function allotmentLeft(a, date) {
    if (!a || !allotmentHolds(a, date)) return 0;
    const items = await WcOrderItem.findAll({ where: { allotmentId: a.id, travelDate: date }, attributes: ['orderId', 'quantity'] });
    const live = items.length ? new Set((await WcOrder.findAll({ where: { id: { [Op.in]: [...new Set(items.map((i) => i.orderId))] }, status: { [Op.in]: SEAT_STATUSES } }, attributes: ['id'] })).map((o) => o.id)) : new Set();
    return Math.max(0, a.quantity - items.filter((i) => live.has(i.orderId)).reduce((t, i) => t + i.quantity, 0));
  }
  /** Seats of a travel date: Group Package = the date's total vacancy; Personal Package = its vacancy per travel date. */
  const seatsCap = (meta, date) => (FIXED_DATE_TYPES.includes(meta.contentTypeUid) ? (meta.travelDates || []).find((t) => t.date === date)?.seats ?? null : meta.seatsPerDate ?? null);
  /** Persons rule for one travel date: the date's own min / max, else the package's. */
  const personsFor = (meta, dateRow) => ({
    min: dateRow?.minPersons ?? meta.minPersons ?? 1,
    max: dateRow?.maxPersons ?? meta.maxPersons ?? null,
  });

  async function getMeta(uid, entryId) {
    const row = await WcPackage.findOne({ where: { contentTypeUid: uid, entryId } });
    return normalizeMeta(row ? row.get({ plain: true }) : metaDefaults(uid, entryId));
  }

  async function metasFor(uid, ids) {
    if (!ids.length) return new Map();
    const rows = await WcPackage.findAll({ where: { contentTypeUid: uid, entryId: ids } });
    return new Map(rows.map((r) => [r.entryId, normalizeMeta(r.get({ plain: true }))]));
  }

  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const blank = (x) => x === '' || x === null || x === undefined;

  /**
   * Validate a sales list: each sale needs a price (< regular), a start & end date; ranges may not
   * overlap; with `before` (a Group travel date) every sale must end before it.
   */
  function checkSales(rawSales, { regular, before = null, key, label, num, errors }) {
    const list = [];
    (Array.isArray(rawSales) ? rawSales.slice(0, 50) : []).forEach((r, i) => {
      if ([r?.price, r?.startDate, r?.endDate].every(blank)) return;
      const sale = { price: num(r.price), startDate: isDate(r.startDate) ? r.startDate : null, endDate: isDate(r.endDate) ? r.endDate : null };
      const k = `${key}.${i}`;
      const n = `${label}sale ${i + 1}`;
      const N = n.charAt(0).toUpperCase() + n.slice(1);
      if (sale.price === null || Number.isNaN(sale.price)) errors[`${k}.price`] = `${N}: enter the sale price.`;
      else if (regular !== null && sale.price >= regular) errors[`${k}.price`] = `${N}: sale price must be lower than the regular price.`;
      if (!sale.startDate) errors[`${k}.startDate`] = `${N}: enter the start date.`;
      if (!sale.endDate) errors[`${k}.endDate`] = `${N}: enter the end date.`;
      if (sale.startDate && sale.endDate && sale.startDate > sale.endDate) errors[`${k}.endDate`] = `${N}: end date must be on or after the start date.`;
      else if (before && sale.endDate && sale.endDate >= before) errors[`${k}.endDate`] = `${N}: must end before the travel date (${before}).`;
      list.push({ ...sale, _i: i });
    });
    const ok = list.filter((x) => x.startDate && x.endDate && x.startDate <= x.endDate).sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (let z = 1; z < ok.length; z += 1) {
      if (ok[z].startDate <= ok[z - 1].endDate) errors[`${key}.${ok[z]._i}.startDate`] = `${label ? label.charAt(0).toUpperCase() + label.slice(1) : ''}${label ? 's' : 'S'}ale ${ok[z]._i + 1} overlaps sale ${ok[z - 1]._i + 1} (${ok[z - 1].startDate} → ${ok[z - 1].endDate}). Sales cannot overlap.`;
    }
    return list.map(({ _i, ...x }) => x).sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
  }

  /** Save the "Package data" box: regular price, sales, min/max persons; Group Package: travel dates, each with its own sales. */
  async function saveMeta(uid, entryId, input, { validateOnly = false } = {}) {
    if (!isPackageType(uid)) throw new HttpError(400, 'Only Group Package and Personal Package are sold.');
    const num = (v, { int = false, min = 0 } = {}) => {
      if (blank(v)) return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || (int && !Number.isInteger(n))) return NaN;
      return int ? n : Math.round(n * 100) / 100;
    };
    const group = FIXED_DATE_TYPES.includes(uid);
    const errors = {};
    const out = {
      enabled: input.enabled === true || input.enabled === 'true' || input.enabled === 'on',
      regularPrice: num(input.regularPrice),
      sales: [],
      salePrice: null, saleFrom: null, saleTo: null, // replaced by the sales lists
      minPersons: num(input.minPersons, { int: true, min: 1 }) ?? 1,
      maxPersons: num(input.maxPersons, { int: true, min: 1 }),
      seatsPerDate: group ? null : num(input.seatsPerDate, { int: true, min: 1 }),
      overbookSeats: num(input.overbookSeats, { int: true, min: 0 }), // the team may sell this many over capacity
      dateSalePrices: {}, // (no longer used)
      travelDate: null, // replaced by travelDates
      travelDates: [],
      manageStock: false, // seats are not used
      // international → TCS; not sent (older forms / imports) → unchanged
      tripScope: input.tripScope === undefined || input.tripScope === null ? undefined : String(input.tripScope).toLowerCase() === 'international' ? 'international' : 'national',
    };
    for (const k of ['regularPrice', 'minPersons', 'maxPersons', 'seatsPerDate', 'overbookSeats']) if (Number.isNaN(out[k])) errors[k] = 'Enter a valid number.';
    if (!group && out.seatsPerDate && !Number.isNaN(out.seatsPerDate) && out.seatsPerDate < (out.minPersons || 1)) errors.seatsPerDate = `Total vacancy per travel date (${out.seatsPerDate}) is less than the minimum persons per booking (${out.minPersons}).`;
    if (!group && out.seatsPerDate && !Number.isNaN(out.seatsPerDate)) {
      const taken = await seatsTaken(uid, entryId);
      const worst = [...taken.entries()].filter(([d]) => d >= todayStr()).sort((a, b) => b[1] - a[1])[0];
      if (worst && worst[1] > out.seatsPerDate) errors.seatsPerDate = `${worst[1]} persons are already booked on ${worst[0]} — total vacancy per travel date cannot be less than ${worst[1]}.`;
    }
    if (out.enabled && out.regularPrice === null) errors.regularPrice = 'Enter the regular price per person.';
    const regular = Number.isNaN(out.regularPrice) ? null : out.regularPrice;
    if (group) {
      // Multiple fixed travel dates, each with its own sales (all ending before that date).
      const seen = new Map();
      (Array.isArray(input.travelDates) ? input.travelDates.slice(0, 100) : []).forEach((t, i) => {
        const hasSales = Array.isArray(t?.sales) && t.sales.some((r) => ![r?.price, r?.startDate, r?.endDate].every(blank));
        if (blank(t?.date) && !hasSales) return; // empty card
        const key = `travelDates.${i}`;
        const date = isDate(t?.date) ? t.date : null;
        if (!date) errors[`${key}.date`] = `Travel date ${i + 1}: enter the date.`;
        else if (seen.has(date)) errors[`${key}.date`] = `Travel date ${i + 1}: ${date} is already listed (travel date ${seen.get(date) + 1}).`;
        else seen.set(date, i);
        const sales = checkSales(t?.sales, { regular, before: date, key: `${key}.sales`, label: `travel date ${date || i + 1} — `, num, errors });
        const lbl = `Travel date ${date || i + 1}`;
        const minP = num(t?.minPersons, { int: true, min: 1 });
        const maxP = num(t?.maxPersons, { int: true, min: 1 });
        const seats = num(t?.seats, { int: true, min: 1 });
        if (Number.isNaN(minP)) errors[`${key}.minPersons`] = `${lbl}: minimum persons must be a whole number of 1 or more.`;
        if (Number.isNaN(maxP)) errors[`${key}.maxPersons`] = `${lbl}: maximum persons must be a whole number of 1 or more.`;
        if (Number.isNaN(seats)) errors[`${key}.seats`] = `${lbl}: total vacancy must be a whole number of 1 or more.`;
        if (!Number.isNaN(minP) && !Number.isNaN(maxP) && minP !== null && maxP !== null && maxP < minP) errors[`${key}.maxPersons`] = `${lbl}: maximum persons must be at least the minimum (${minP}).`;
        if (!Number.isNaN(seats) && seats !== null && !Number.isNaN(minP) && minP !== null && seats < minP) errors[`${key}.seats`] = `${lbl}: total vacancy (${seats}) is less than the minimum persons per booking (${minP}).`;
        if (date) out.travelDates.push({ date, sales, minPersons: Number.isNaN(minP) ? null : minP, maxPersons: Number.isNaN(maxP) ? null : maxP, seats: Number.isNaN(seats) ? null : seats, _i: i });
      });
      if (out.enabled && !out.travelDates.length && !Object.keys(errors).some((k) => k.startsWith('travelDates.'))) errors.travelDates = 'Add at least one travel date.';
      // Total vacancy cannot go below the seats already booked on that date.
      if (out.travelDates.some((t) => t.seats !== null)) {
        const taken = await seatsTaken(uid, entryId);
        for (const t of out.travelDates) {
          const n = taken.get(t.date) || 0;
          if (t.seats !== null && t.seats < n) errors[`travelDates.${t._i}.seats`] = `Travel date ${t.date}: ${n} seat${n === 1 ? ' is' : 's are'} already booked — total vacancy cannot be less than ${n}.`;
        }
      }
      out.travelDates = out.travelDates.map(({ _i, ...t }) => t).sort((a, b) => a.date.localeCompare(b.date));
    } else {
      out.sales = checkSales(input.sales, { regular, key: 'sales', label: '', num, errors });
    }
    if (out.maxPersons !== null && out.maxPersons < out.minPersons) errors.maxPersons = 'Maximum persons must be at least the minimum.';
    // Variants (price tiers): not sent (older forms / imports) → unchanged.
    if (input.variants !== undefined && input.variants !== null) {
      const list = [];
      const names = new Map();
      (Array.isArray(input.variants) ? input.variants.slice(0, 12) : []).forEach((v, i) => {
        const k = `variants.${i}`;
        const name = String(v?.name ?? '').trim().slice(0, 60);
        const price = num(v?.price);
        if (!name && blank(v?.price)) return; // empty card
        if (!name) errors[`${k}.name`] = `Variant ${i + 1}: enter a name (e.g. Deluxe).`;
        else if (names.has(variantKey(name))) errors[`${k}.name`] = `Variant ${i + 1}: “${name}” is already used (variant ${names.get(variantKey(name)) + 1}).`;
        else names.set(variantKey(name), i);
        if (price === null || Number.isNaN(price)) errors[`${k}.price`] = `Variant ${i + 1}: enter the price per person.`;
        list.push({ key: variantKey(name), name, price: Number.isNaN(price) ? null : price, hotelCategory: String(v?.hotelCategory ?? '').trim().slice(0, 60) || null, description: String(v?.description ?? '').trim().slice(0, 1000) || null, isDefault: v?.isDefault === true || v?.isDefault === 'true' || v?.isDefault === 'on', active: !(v?.active === false || v?.active === 'false'), _i: i });
      });
      const defaults = list.filter((v) => v.isDefault);
      if (defaults.length > 1) errors[`variants.${defaults[1]._i}.isDefault`] = `Only one variant can be the default (variant ${defaults[0]._i + 1} already is).`;
      if (list.length && !list.some((v) => v.active)) errors[`variants.${list[0]._i}.active`] = 'At least one variant must be active — or remove the variants.';
      if (out.enabled && list.length && out.regularPrice === null) errors.regularPrice = 'Enter the regular price (the base the variant prices are compared with).';
      out.variants = list.map(({ _i, ...v }) => v);
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the package data.');
    if (out.tripScope === undefined) delete out.tripScope;
    if (validateOnly) return out;
    const existing = await WcPackage.findOne({ where: { contentTypeUid: uid, entryId } });
    if (existing) await existing.update(out);
    else await WcPackage.create({ contentTypeUid: uid, entryId, ...out });
    return getMeta(uid, entryId);
  }

  /** The sale running today in a sales list (today within its start & end date, inclusive), or null. */
  function runningSale(sales, regular, today = todayStr()) {
    return (sales || []).find((x) => (!x.startDate || today >= x.startDate) && (!x.endDate || today <= x.endDate) && (regular === null || toMinor(x.price) < regular)) || null;
  }
  /** Personal Package: the sale running today. */
  function activeSale(meta, today = todayStr()) {
    return runningSale(meta.sales || salesOf(meta), toMinor(meta.regularPrice), today);
  }

  /** Price per person today from a sales list: the running sale's price, otherwise the Regular price. */
  function priceWith(regularPrice, sales, today = todayStr()) {
    const regular = toMinor(regularPrice);
    if (regular === null) return { unit: null, regular: null, onSale: false, sale: null };
    const sale = runningSale(sales, regular, today);
    return { unit: sale ? toMinor(sale.price) : regular, regular, onSale: Boolean(sale), sale };
  }
  const boxPrice = (meta, today = todayStr()) => priceWith(meta.regularPrice, meta.sales || salesOf(meta), today);

  /**
   * Group Package: its fixed travel dates (Package data box) that are today or later.
   * Each date's price = the sale of that date running today, otherwise the Regular price.
   */
  function departures(meta = {}, today = todayStr()) {
    return (meta.travelDates || travelDatesOf(meta))
      .filter((t) => isDate(t.date) && t.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((t) => {
        const p0 = priceWith(meta.regularPrice, t.sales, today);
        const r = pricing.apply(meta.priceRules || [], p0.unit, { uid: meta.contentTypeUid, id: meta.entryId, date: t.date, at: meta.priceAt || new Date() });
        const p = { ...p0, unit: r.unit ?? p0.unit, packagePrice: p0.unit, festival: r.festival || null, offer: r.offer || null, beforeOffer: r.festivalPrice ?? p0.unit };
        const persons = personsFor(meta, t);
        const booked = meta.seatsTaken instanceof Map ? meta.seatsTaken.get(t.date) || 0 : 0;
        const seats = t.seats ?? null;
        const seatsLeft = seats === null ? null : Math.max(0, seats - booked);
        const full = seatsLeft !== null && seatsLeft < persons.min;
        return {
          date: t.date, bookable: p.unit !== null && !full, soldOut: full, price: p.unit, regularPrice: p.regular, onSale: p.onSale || Boolean(p.offer), sale: p.sale, saleEndsOn: p.sale?.endDate || null, sales: t.sales || [],
          packagePrice: p.packagePrice, beforeOffer: p.beforeOffer, festival: p.festival ? { id: p.festival.id, name: p.festival.name, badge: p.festival.badge } : null,
          offer: p.offer ? { id: p.offer.rule.id, name: p.offer.rule.name, badge: p.offer.rule.badge, key: p.offer.key, endsAt: p.offer.endsAt, minPersons: p.offer.rule.minPersons || 1, maxPersons: p.offer.slot.maxPersons ?? null } : null,
          minPersons: persons.min, maxPersons: persons.max, seats, booked, seatsLeft,
        };
      });
  }

  /**
   * Unit price (per person) for an entry.
   * travelDate: undefined = listing (no date checks); null/'YYYY-MM-DD' = a cart line.
   */
  function resolvePrice(schema, data, meta, travelDate, today = todayStr()) {
    const cut = cutoffDays(schema.uid);
    const earliest = addDaysStr(today, cut);
    if (FIXED_DATE_TYPES.includes(schema.uid)) {
      // Online booking closes `cut` days before each travel date (the team can still book).
      const deps = departures(meta, today).map((d) => (d.date < earliest ? { ...d, bookingClosed: true, bookable: false } : d));
      const regular = toMinor(meta.regularPrice);
      if (regular === null) return { error: 'This package has no price yet.', fixedDates: true, departures: deps };
      if (travelDate === undefined) {
        const open = deps.filter((d) => d.bookable);
        const from = open.length ? open.reduce((m, d) => (d.price < m.price ? d : m)) : null;
        // The "from" price is a date's price: say which date, and its festival / offer (an offer may need a minimum of persons).
        return {
          unit: from ? from.price : regular, regular, onSale: from ? from.onSale : false, sale: from?.sale || null, fixedDates: true, departures: deps, varies: new Set(open.map((d) => d.price)).size > 1,
          fromDate: from?.date || null, festival: from?.festival || null, offer: from?.offer || null, beforeOffer: from ? from.beforeOffer : regular, packagePrice: from ? from.packagePrice : regular,
        };
      }
      const list = deps.map((d) => d.date).join(', ');
      if (!deps.length) return { error: (meta.travelDates || []).length ? "This package's travel dates have passed." : 'This package has no travel dates yet.', fixedDates: true, departures: deps };
      if (!travelDate) return { error: `Choose one of the travel dates: ${list}.`, fixedDates: true, departures: deps };
      const dep = deps.find((d) => d.date === travelDate);
      if (!dep) return { error: `${travelDate} is not a travel date of this Group Package. Choose: ${list}.`, fixedDates: true, departures: deps };
      if (dep.bookingClosed) return { error: msgText('booking.closedGroup', { date: travelDate, days: cut }, `Online booking for ${travelDate} has closed (it closes ${cut} days before travel). Please contact us to book.`), fixedDates: true, departures: deps, dep };
      if (dep.soldOut) return { error: ownMsg('booking.soldOut', { date: travelDate, left: dep.seatsLeft || 0 }) || `${travelDate} is sold out${dep.seatsLeft ? ` (only ${dep.seatsLeft} seat${dep.seatsLeft === 1 ? '' : 's'} left, minimum ${dep.minPersons} per booking)` : ''}.`, fixedDates: true, departures: deps, dep };
      return { unit: dep.price, regular, onSale: dep.onSale, sale: dep.sale, fixedDates: true, departures: deps, dep, festival: dep.festival, offer: dep.offer, beforeOffer: dep.beforeOffer };
    }
    // Personal Package: any travel date from today.
    const base = boxPrice(meta, today);
    if (base.regular === null) return { error: 'This package has no price yet.' };
    if (travelDate !== undefined) {
      if (!travelDate) return { error: 'Choose a travel date.' };
      if (!isDate(travelDate)) return { error: 'Enter the travel date as YYYY-MM-DD.' };
      if (travelDate < today) return { error: 'Choose a travel date from today onwards.' };
      if (travelDate < earliest) return { error: msgText('booking.closedPersonal', { days: cut, earliest }, `Online booking closes ${cut} days before travel — choose a travel date from ${earliest}, or contact us to book.`), earliest };
      // Total vacancy per travel date
      if (meta.seatsPerDate) {
        const left = Math.max(0, meta.seatsPerDate - (meta.seatsTaken instanceof Map ? meta.seatsTaken.get(travelDate) || 0 : 0));
        if (left < (meta.minPersons || 1)) return { error: ownMsg('booking.soldOut', { date: travelDate, left }) || `${travelDate} is sold out${left ? ` (only ${left} seat${left === 1 ? '' : 's'} left, minimum ${meta.minPersons} per booking)` : ''}.`, seatsLeft: left };
      }
    }
    const r = pricing.apply(meta.priceRules || [], base.unit, { uid: meta.contentTypeUid, id: meta.entryId, date: travelDate || null, at: meta.priceAt || new Date() });
    const fest = r.festival ? { id: r.festival.id, name: r.festival.name, badge: r.festival.badge } : null;
    const offer = r.offer ? { id: r.offer.rule.id, name: r.offer.rule.name, badge: r.offer.rule.badge, key: r.offer.key, endsAt: r.offer.endsAt, minPersons: r.offer.rule.minPersons || 1, maxPersons: r.offer.slot.maxPersons ?? null } : null;
    return { ...base, unit: r.unit ?? base.unit, onSale: base.onSale || Boolean(offer), packagePrice: base.unit, festival: fest, offer, beforeOffer: r.festivalPrice ?? base.unit, fixedDates: false };
  }

  /**
   * Price per person a backend user charges now for a travel date (manual orders):
   * package sale / Regular → festival → live offer (when the persons and the slot's limit allow). Tax is added later.
   */
  async function unitPriceNow(uid, id, meta, travelDate, { today = todayStr(), at = new Date(), quantity = null, excludeOrderId = null } = {}) {
    const m = { ...meta, priceRules: await pricing.loadRules(), priceAt: at, seatsTaken: new Map() };
    const fixed = FIXED_DATE_TYPES.includes(uid);
    const base = fixed ? priceWith(meta.regularPrice, (meta.travelDates || []).find((x) => x.date === travelDate)?.sales || [], today) : boxPrice(meta, today);
    if (base.unit === null) return { unit: null };
    const r = pricing.apply(m.priceRules, base.unit, { uid, id, date: travelDate, at });
    let unit = r.unit;
    let offer = r.offer;
    const notes = [];
    if (offer && quantity !== null) {
      const sold = (await pricing.soldByOffer([offer.key], { excludeOrderId })).get(offer.key) || 0;
      if (quantity < (offer.rule.minPersons || 1)) { notes.push(`${offer.rule.name}: at least ${offer.rule.minPersons} persons for the sale price.`); offer = null; unit = r.festivalPrice; }
      else if (offer.slot.maxPersons && sold + quantity > offer.slot.maxPersons) { notes.push(`${offer.rule.name}: the sale seats of this time slot are taken.`); offer = null; unit = r.festivalPrice; }
    }
    return {
      unit, regular: base.regular, packagePrice: base.unit, notes,
      festival: r.festival ? { id: r.festival.id, name: r.festival.name } : null,
      offer: offer ? { id: offer.rule.id, name: offer.rule.name, key: offer.key, slot: `${offer.slot.from}–${offer.slot.to}` } : null,
      rule: [r.festival?.name, offer ? `${offer.rule.name} (${offer.slot.from}–${offer.slot.to})` : null].filter(Boolean).join(' · ') || null,
    };
  }

  function stockStatus(meta) {
    if (!meta.manageStock) return 'instock';
    if ((meta.stockQty ?? 0) <= 0) return 'outofstock';
    if (meta.lowStockThreshold !== null && meta.stockQty <= meta.lowStockThreshold) return 'lowstock';
    return 'instock';
  }

  /** Published entry raw data (or null). */
  async function liveEntry(uid, id) {
    const t = registry.get(uid);
    if (!t) return null;
    const row = await t.model.findByPk(id);
    if (!row) return null;
    if (t.schema.draftAndPublish && row.status !== 'published') return null;
    const raw = await entryService.getRaw(uid, id);
    return raw ? { schema: t.schema, data: raw.data, row } : null;
  }

  const labelOf = (schema, data, id) => {
    const f = entryService.displayField(schema);
    return (f && data?.[f]) || `${schema.displayName} #${id}`;
  };

  /** Store API representation of a package. */
  const saleOut = (x, today) => ({ price: Number(x.price), startDate: x.startDate, endDate: x.endDate, status: x.endDate && x.endDate < today ? 'ended' : x.startDate && x.startDate > today ? 'upcoming' : 'running' });

  /**
   * The sale of a package today → { on, unit, before, activeSale, sales }.
   *   Personal Package: its sale running today, else a live time offer.
   *   Group Package: every upcoming travel date (fixedDates) is checked; on sale when today is inside a sale range of one
   *   of them (or an offer is live). Dates open for online booking come first, then dates only the team can still book;
   *   the lowest sale price wins. Sold-out dates do not count.
   */
  function saleToday(p, meta, price, today) {
    const offerSale = (offer, unit) => {
      const r = (meta.priceRules || []).find((x) => x.id === offer.id);
      return { price: fromMinor(unit), startDate: r?.saleFrom || null, endDate: r?.saleTo || null };
    };
    const ownSale = (x) => ({ price: Number(x.price), startDate: x.startDate, endDate: x.endDate });
    const withOffer = (list, offer, unit, more = {}) => uniqueSales(offer ? [...list, { ...offerSale(offer, unit), status: 'running', offer: offer.name, ...more }] : list);
    if (!p.fixedDates) {
      const on = Boolean(p.onSale) && price !== null;
      const list = (meta.sales || []).map((x) => saleOut(x, today));
      return { on, unit: on ? price : null, before: p.beforeOffer, activeSale: !on ? null : p.sale ? ownSale(p.sale) : p.offer ? offerSale(p.offer, price) : null, sales: withOffer(list, on ? p.offer : null, price) };
    }
    const deps = p.departures || [];
    const onSale = deps.filter((d) => d.onSale && !d.soldOut && d.price !== null);
    const open = onSale.filter((d) => d.bookable);
    const d = (open.length ? open : onSale).reduce((m, x) => (!m || x.price < m.price ? x : m), null);
    const list = deps.flatMap((x) => x.sales.map((y) => ({ ...saleOut(y, today), travelDates: [x.date] })));
    return {
      on: Boolean(d), unit: d ? d.price : null, before: d?.beforeOffer,
      activeSale: d ? { ...(d.sale ? ownSale(d.sale) : offerSale(d.offer, d.price)), travelDate: d.date, bookableOnline: Boolean(d.bookable) } : null,
      sales: withOffer(list, d?.offer, d?.price, { travelDates: d ? [d.date] : [] }),
    };
  }

  function packageInfo(uid, schema, entry, meta, today = todayStr()) {
    const p = resolvePrice(schema, entry, meta, undefined, today);
    const deps = p.departures || null;
    const price = p.error ? null : p.unit ?? null; // sale price when on sale, else regular price
    const openDate = !p.fixedDates || (deps || []).some((d) => d.bookable);
    const conv = (v) => (v === null || v === undefined ? null : fromMinor(v));
    // Every price also split: { price (before GST), tax (GST), total, taxRate } — "Price ₹x + GST ₹y".
    const pRate = taxRate(meta.taxClass || 'standard', uid);
    const pIncl = isInclusive(uid);
    const sp = (v) => (v === null || v === undefined ? null : splitJson(v, pRate, pIncl));
    const s = saleToday(p, meta, price, today);
    return {
      type: uid,
      id: entry.id,
      name: labelOf(schema, entry, entry.id),
      currency: cfg().currency || 'INR',
      packageType: schema.displayName,
      rating: meta.ratingCount ? { average: Number(meta.ratingAvg), count: meta.ratingCount } : null, // approved reviews (GET /packages/:type/:id/reviews)
      bookingStyle: bookingStyle(uid), // fixed-dates (Group) | any-date (Personal)
      travelDate: p.fixedDates ? { required: true, choose: 'fixed-date', dates: (deps || []).filter((d) => !d.bookingClosed).map((d) => d.date), closesDaysBefore: cutoffDays(uid) } : { required: true, choose: 'any', earliest: addDaysStr(today, cutoffDays(uid)), closesDaysBefore: cutoffDays(uid) },
      price: conv(price),
      priceHtml: price === null ? null : `${p.varies ? 'From ' : ''}${money(price)}`,
      regularPrice: conv(p.regular),
      salePrice: s.on ? conv(s.unit) : null,
      priceSplit: sp(price), regularPriceSplit: sp(p.regular), pricesIncludeTax: pIncl, taxRate: pRate,
      onSale: s.on,
      activeSale: s.activeSale,
      sales: s.sales,
      ...saleFields(s.on, sp(s.unit), { regular: p.regular, sale: s.unit, before: s.before }),
      fixedDates: p.fixedDates ? (deps || []).map((d) => ({ date: d.date, bookable: d.bookable, price: conv(d.price), priceSplit: sp(d.price), regularPrice: conv(d.regularPrice), onSale: d.onSale, activeSale: d.sale ? saleOut(d.sale, today) : null, sales: d.sales.map((x) => saleOut(x, today)), ...saleFields(d.onSale, sp(d.price), { regular: d.regularPrice, sale: d.price, before: d.beforeOffer }), persons: { min: d.minPersons, max: d.maxPersons }, seats: d.seats, seatsLeft: d.seatsLeft, soldOut: d.soldOut, bookingClosed: Boolean(d.bookingClosed), festival: d.festival, offer: d.offer })) : null,
      persons: { min: meta.minPersons || 1, max: meta.maxPersons, seatsPerTravelDate: p.fixedDates ? null : meta.seatsPerDate ?? null },
      festival: p.festival || null, // Personal Package (listing): a festival needs a travel date — see /packages/:type/:id?travelDate=
      offer: p.offer || null, // an offer may need offer.minPersons persons — fewer pay beforeOffer
      ...(p.fixedDates ? { fromDate: p.fromDate || null, beforeOffer: p.beforeOffer != null ? conv(p.beforeOffer) : null } : {}), // Group Package: the travel date the "from" price is for
      purchasable: meta.enabled !== false && price !== null && openDate,
      // Price tiers: choose one when booking (POST /cart/items { variant: key }). Prices are per person now;
      // `extra` is added to the price of any travel date / sale.
      variants: activeVariants(meta).map((v) => ({
        key: v.key, name: v.name, description: v.description, hotelCategory: v.hotelCategory, default: v === (activeVariants(meta).find((x) => x.isDefault) || activeVariants(meta)[0]),
        price: price === null ? null : conv(withVariant(price, meta, v)), priceSplit: price === null ? null : sp(withVariant(price, meta, v)), regularPrice: conv(withVariant(p.regular ?? null, meta, v)), extra: conv(variantExtra(meta, v)),
      })),
      entry,
    };
  }


  // ── Package Category / Destination filters ("parent logic": a parent also matches everything below it) ──
  /** The many-to-many field of a package type that points at a tree type, e.g. categories → package-category. */
  const taxonomyField = (uid, target) => Object.entries(registry.getSchema(uid)?.attributes || {}).find(([, a]) => a.type === 'relation' && a.target === target)?.[0] || null;
  /** Packages (entry ids) linked to any of these entries. */
  async function linkedPackages(uid, field, targetIds) {
    const link = field ? registry.get(uid)?.links?.[field] : null;
    if (!link || !targetIds.size) return new Set();
    const rows = await link.findAll({ where: { targetId: [...targetIds] }, attributes: ['entityId'], raw: true });
    return new Set(rows.map((r) => r.entityId));
  }
  /**
   * Entry ids allowed by ?category / ?destination, or null when neither is given.
   *   category    — comma list of Package Category ids / slugs: the package must be in EVERY one (each including its sub-categories)
   *   destination — comma list of Destination ids / slugs: the package must go to ANY of them (each including the places below it)
   */
  async function packageIdsFor(uid, { category, destination } = {}) {
    let ids = null;
    const keep = (set) => { ids = ids === null ? set : new Set([...ids].filter((x) => set.has(x))); };
    if (taxonomyTree.values(category).length) {
      const field = taxonomyField(uid, 'package-category');
      for (const set of await taxonomyTree.resolve('package-category', category)) keep(await linkedPackages(uid, field, set));
    }
    if (taxonomyTree.values(destination).length) {
      const all = new Set();
      for (const set of await taxonomyTree.resolve('destination', destination)) set.forEach((id) => all.add(id));
      keep(await linkedPackages(uid, taxonomyField(uid, 'destination'), all));
    }
    return ids;
  }

  // ── More package filters (all combinable; computed on the live list, then paged) ──
  const PACKAGE_SORTS = ['featured', 'price:asc', 'price:desc', 'duration:asc', 'duration:desc', 'rating:desc', 'newest', 'name:asc'];
  const numOr = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const boolOr = (v) => (v === true || v === 'true' || v === '1' || v === 1 ? true : v === false || v === 'false' || v === '0' || v === 0 ? false : null);
  /** "3,4 Star" / ["3 Star"] → ['3 Star', '4 Star'] for hotel_category_rating; other enum lists as typed (case-insensitive match). */
  const starList = (v) => taxonomyTree.values(v).map((x) => (/^\d$/.test(x) ? `${x} Star` : x.replace(/^(\d)\s*star$/i, '$1 Star')));
  function packageFilterInput(q = {}) {
    return {
      minPrice: numOr(q.minPrice), maxPrice: numOr(q.maxPrice), minDays: numOr(q.minDays), maxDays: numOr(q.maxDays), minNights: numOr(q.minNights), maxNights: numOr(q.maxNights),
      hotelRating: starList(q.hotelRating), hotelCategory: taxonomyTree.values(q.hotelCategory), tripType: taxonomyTree.values(q.tripType),
      trainIncluded: boolOr(q.trainIncluded), flightIncluded: boolOr(q.flightIncluded), onSale: boolOr(q.onSale), minRating: numOr(q.minRating),
      sort: PACKAGE_SORTS.includes(String(q.sort || '')) ? String(q.sort) : '',
    };
  }
  const usesExtra = (x) => Object.entries(x).some(([, v]) => (Array.isArray(v) ? v.length : v !== null && v !== ''));
  const inList = (list, value) => !list.length || (value != null && list.some((x) => String(x).toLowerCase() === String(value).toLowerCase()));
  function matchesExtra(info, e, x) {
    const price = Number(info.price);
    if (x.minPrice !== null && !(price >= x.minPrice)) return false;
    if (x.maxPrice !== null && !(price <= x.maxPrice)) return false;
    const days = numOr(e.duration_days); const nights = numOr(e.duration_nights);
    if (x.minDays !== null && !(days >= x.minDays)) return false;
    if (x.maxDays !== null && !(days <= x.maxDays)) return false;
    if (x.minNights !== null && !(nights >= x.minNights)) return false;
    if (x.maxNights !== null && !(nights <= x.maxNights)) return false;
    if (!inList(x.hotelRating, e.hotel_category_rating)) return false;
    if (!inList(x.hotelCategory, e.hotel_category)) return false;
    if (!inList(x.tripType, e.trip_type)) return false;
    if (x.trainIncluded !== null && Boolean(e.train_ticket_included) !== x.trainIncluded) return false;
    if (x.flightIncluded !== null && Boolean(e.flight_ticket_included) !== x.flightIncluded) return false;
    if (x.onSale !== null && Boolean(info.onSale) !== x.onSale) return false;
    if (x.minRating !== null && !((info.rating?.average || 0) >= x.minRating)) return false;
    return true;
  }
  const SORTERS = {
    'price:asc': (a, b) => (Number(a.price) || Infinity) - (Number(b.price) || Infinity),
    'price:desc': (a, b) => (Number(b.price) || 0) - (Number(a.price) || 0),
    'duration:asc': (a, b) => (Number(a.entry.duration_days) || 0) - (Number(b.entry.duration_days) || 0),
    'duration:desc': (a, b) => (Number(b.entry.duration_days) || 0) - (Number(a.entry.duration_days) || 0),
    'rating:desc': (a, b) => (b.rating?.average || 0) - (a.rating?.average || 0) || (b.rating?.count || 0) - (a.rating?.count || 0),
    newest: (a, b) => new Date(b.entry.publishedAt || b.entry.createdAt || 0) - new Date(a.entry.publishedAt || a.entry.createdAt || 0),
    'name:asc': (a, b) => String(a.name).localeCompare(String(b.name)),
    featured: (a, b) => Number(Boolean(b.entry.isFeatured)) - Number(Boolean(a.entry.isFeatured)),
  };

  /** The price block of packages (the same numbers as the package list): Map(entry id → pricing). */
  const PRICE_KEYS = ['price', 'priceHtml', 'regularPrice', 'salePrice', 'onSale', 'priceSplit', 'regularPriceSplit', 'pricesIncludeTax', 'taxRate', 'currency', 'activeSale', 'sales', 'percentageOfSales', 'salesPriceSplit', 'festival', 'offer', 'bookingStyle', 'travelDate', 'persons', 'purchasable', 'rating', 'packageType', 'variants', 'fromDate', 'beforeOffer'];
  async function pricingFor(uid, ids) {
    const out = new Map();
    if (!isPackageType(uid) || !ids.length) return out;
    const schema = registry.getSchema(uid);
    const metas = await metasFor(uid, ids);
    const rules = await pricing.loadRules();
    const today = todayStr();
    for (const id of ids) {
      const meta = metas.get(id) || metaDefaults(uid, id);
      if (meta.enabled === false) { out.set(id, { per: 'person', bookable: false, price: null, onSale: false, activeSale: null, sales: [], ...saleFields(false) }); continue; }
      meta.priceRules = rules;
      if (FIXED_DATE_TYPES.includes(uid) || meta.seatsPerDate) meta.seatsTaken = await seatsTaken(uid, id);
      const raw = await entryService.getRaw(uid, id);
      if (!raw) continue;
      const info = packageInfo(uid, schema, { ...(raw.data || {}), id }, meta, today);
      out.set(id, { per: 'person', bookable: Boolean(info.purchasable), ...Object.fromEntries(PRICE_KEYS.filter((k) => info[k] !== undefined).map((k) => [k, info[k]])) });
    }
    return out;
  }

  /**
   * Regular price and sale price now of packages for the admin tables (drafts and packages not for sale too):
   * Map(entry id → { regularPrice, salePrice, onSale, percentageOfSales, activeSale, sales, dates }). The same numbers as the
   * API. gross = true: GST included. dates (Group Package) = the same per travel date.
   */
  async function tablePrices(uid, ids, { gross = false } = {}) {
    const out = new Map();
    if (!isPackageType(uid) || !ids.length) return out;
    const schema = registry.getSchema(uid);
    const metas = await metasFor(uid, ids);
    const rules = await pricing.loadRules();
    for (const id of ids) {
      const meta = metas.get(id) || metaDefaults(uid, id);
      meta.priceRules = rules;
      if (FIXED_DATE_TYPES.includes(uid) || meta.seatsPerDate) meta.seatsTaken = await seatsTaken(uid, id);
      const i = packageInfo(uid, schema, { id }, meta);
      const regularPrice = gross ? i.regularPriceSplit?.total ?? null : i.regularPrice;
      out.set(id, {
        regularPrice, salePrice: gross ? i.salesPriceSplit?.total ?? null : i.salePrice, onSale: i.onSale, percentageOfSales: i.percentageOfSales, activeSale: i.activeSale, sales: i.sales,
        dates: new Map((i.fixedDates || []).map((d) => [d.date, { regularPrice, salePrice: d.onSale ? (gross ? d.priceSplit?.total : d.price) ?? null : null, onSale: d.onSale, percentageOfSales: d.percentageOfSales, activeSale: d.activeSale ? { endDate: d.activeSale.endDate } : null, sales: [] }])),
      });
    }
    return out;
  }

  async function listPackages({ type, page = 1, pageSize = 20, q = '', featured = false, category, destination, ...more } = {}) {
    const types = packageTypes();
    const uid = type && types.includes(type) ? type : types[0];
    if (!uid) return { data: [], meta: { types, pagination: { page: 1, pageSize, pageCount: 0, total: 0 } } };
    const schema = registry.getSchema(uid);
    const extra = packageFilterInput(more);
    const allowed = await packageIdsFor(uid, { category, destination });
    const and = [];
    if (featured) and.push({ isFeatured: { $eq: true } });
    if (allowed !== null) and.push({ id: { $in: allowed.size ? [...allowed] : [0] } }); // [0] → nothing matches
    const size = Math.min(100, Math.max(1, Number(pageSize) || 20));
    const pg = Math.max(1, Number(page) || 1);
    const today = todayStr();
    const rules = await pricing.loadRules();
    const build = async (list) => {
      const metas = await metasFor(uid, list.map((e) => e.id));
      const out = [];
      for (const e of list) {
        const meta = metas.get(e.id) || metaDefaults(uid, e.id);
        if (meta.enabled === false) continue;
        meta.priceRules = rules;
        if (FIXED_DATE_TYPES.includes(uid) || meta.seatsPerDate) meta.seatsTaken = await seatsTaken(uid, e.id);
        const raw = await entryService.getRaw(uid, e.id);
        const info = packageInfo(uid, schema, { ...(raw?.data || {}), id: e.id }, meta, today);
        out.push({ ...info, entry: e });
      }
      return out;
    };
    const filterOpts = { populate: '*', ...(and.length ? { filters: { $and: and } } : {}) };
    let data;
    let pagination;
    if (!usesExtra(extra)) {
      // Plain list: paged by the database.
      const res = await entryService.findMany(uid, { page: pg, pageSize: size, q, ...filterOpts }, { live: true });
      data = await build(res.data);
      pagination = res.meta.pagination;
    } else {
      // Price, duration, ratings, inclusions, sale and sorting need the computed package: filter the whole list, then page it.
      const all = [];
      for (let p = 1; p <= 20; p += 1) {
        const res = await entryService.findMany(uid, { page: p, pageSize: 100, q, ...filterOpts }, { live: true });
        all.push(...res.data);
        if (p >= (res.meta.pagination.pageCount || 1)) break;
      }
      const list = (await build(all)).filter((x) => matchesExtra(x, x.entry, extra));
      if (extra.sort) list.sort(SORTERS[extra.sort]);
      data = list.slice((pg - 1) * size, pg * size);
      pagination = { page: pg, pageSize: size, pageCount: Math.ceil(list.length / size), total: list.length };
    }
    const used = Object.fromEntries(Object.entries(extra).filter(([, v]) => (Array.isArray(v) ? v.length : v !== null && v !== '')));
    const filters = { ...(taxonomyTree.values(category).length ? { category: taxonomyTree.values(category) } : {}), ...(taxonomyTree.values(destination).length ? { destination: taxonomyTree.values(destination) } : {}), ...used };
    return { data, meta: { types, type: uid, ...(Object.keys(filters).length ? { filters } : {}), pagination } };
  }

  /**
   * Filter lists for one package type: its Package Categories and Destinations as trees (parents first, with depth),
   * each with the number of live packages in it or anywhere below it.
   */
  async function packageFilters({ type, level } = {}) {
    const levels = taxonomyTree.parseLevels(level); // null = every level
    const types = packageTypes();
    const uid = type && types.includes(type) ? type : types[0];
    if (!uid) return { type: null, types, categories: [], destinations: [] };
    // Live (published, switched-on) packages of this type.
    const live = new Set();
    for (let page = 1; page <= 200; page += 1) {
      const res = await entryService.findMany(uid, { page, pageSize: 100 }, { live: true });
      res.data.forEach((e) => live.add(e.id));
      if (page >= (res.meta.pagination.pageCount || 1)) break;
    }
    const metas = await metasFor(uid, [...live]);
    for (const id of [...live]) if (metas.get(id)?.enabled === false) live.delete(id);
    const tree = async (target) => {
      const field = taxonomyField(uid, target);
      const list = await taxonomyTree.rows(target);
      const link = field ? registry.get(uid)?.links?.[field] : null;
      const byTarget = new Map();
      if (link && live.size) {
        for (const r of await link.findAll({ where: { entityId: [...live] }, attributes: ['entityId', 'targetId'], raw: true })) {
          (byTarget.get(r.targetId) || byTarget.set(r.targetId, new Set()).get(r.targetId)).add(r.entityId);
        }
      }
      // Counts always include everything below an entry, also when only one level is listed.
      return taxonomyTree.ordered(list).filter((r) => !levels || levels.has(taxonomyTree.levelOf(r.level))).map((r) => {
        const pk = new Set();
        for (const id of taxonomyTree.descendants(list, r.id)) for (const e of byTarget.get(id) || []) pk.add(e);
        return { ...r, packages: pk.size };
      });
    };
    // Ranges and choices for the other filters (from the live packages of this type).
    const schema = registry.getSchema(uid);
    const enumOf = (field) => (schema?.attributes?.[field]?.type === 'enumeration' ? schema.attributes[field].enum || [] : null);
    const listed = live.size ? (await listPackages({ type: uid, pageSize: 100, sort: 'price:asc' })).data : [];
    const range = (vals) => { const v = vals.filter((x) => Number.isFinite(x)); return v.length ? { min: Math.min(...v), max: Math.max(...v) } : null; };
    const options = {
      price: range(listed.map((p) => Number(p.price))),
      days: range(listed.map((p) => Number(p.entry.duration_days))),
      nights: range(listed.map((p) => Number(p.entry.duration_nights))),
      hotelRating: enumOf('hotel_category_rating'),
      hotelCategory: enumOf('hotel_category'),
      tripType: enumOf('trip_type'),
      trainIncluded: schema?.attributes?.train_ticket_included ? [true, false] : null,
      flightIncluded: schema?.attributes?.flight_ticket_included ? [true, false] : null,
      onSale: listed.filter((p) => p.onSale).length,
      sort: PACKAGE_SORTS,
    };
    return { type: uid, types, categories: await tree('package-category'), destinations: await tree('destination'), filters: Object.fromEntries(Object.entries(options).filter(([, v]) => v !== null)) };
  }

  /** Entry id of a package from its id or slug ("12" or "kerala-backwaters") — null when there is none. */
  async function packageIdOf(uid, idOrSlug) {
    if (!isPackageType(uid)) return null;
    const v = String(idOrSlug ?? '').trim().slice(0, 190);
    if (/^\d+$/.test(v)) return Number(v);
    if (!v) return null;
    const row = await entryService.findRow(uid, v).catch(() => null);
    return row ? row.id : null;
  }
  /** The package with this slug in any package type (website addresses like /tour/kerala-backwaters). */
  async function packageBySlug(slug) {
    const v = String(slug ?? '').trim();
    if (!v || /^\d+$/.test(v)) throw notFound('Package'); // ids need the type: /packages/:type/:id
    for (const uid of packageTypes()) {
      const id = await packageIdOf(uid, v);
      if (id && (await liveEntry(uid, id))) return getPackage(uid, id);
    }
    throw notFound('Package');
  }

  async function getPackage(uid, idOrSlug) {
    if (!isPackageType(uid)) throw notFound('Package');
    const id = await packageIdOf(uid, idOrSlug);
    if (!id) throw notFound('Package');
    const live = await liveEntry(uid, id);
    if (!live) throw notFound('Package');
    const meta = await getMeta(uid, live.row.id);
    if (meta.enabled === false) throw notFound('Package');
    meta.priceRules = await pricing.loadRules();
    if (FIXED_DATE_TYPES.includes(uid) || meta.seatsPerDate) meta.seatsTaken = await seatsTaken(uid, live.row.id);
    const entry = await entryService.findOne(uid, live.row.id, { populate: '*' }, { live: true });
    return { ...packageInfo(uid, live.schema, { ...live.data, id: live.row.id }, meta), entry };
  }

  // ── Coupons ─────────────────────────────────────────────────────────────────
  const normCode = (c) => clean(c, 64).toLowerCase();
  const findCoupon = (code) => WcCoupon.findOne({ where: { code: normCode(code) } });

  async function usageByEmail(coupon, email) {
    if (!email) return 0;
    const orders = await WcOrder.findAll({ where: { customerEmail: email.toLowerCase(), status: { [Op.notIn]: ['cancelled', 'failed'] } }, attributes: ['couponLines'] });
    return orders.filter((o) => (o.couponLines || []).some((c) => c.code === coupon.code)).length;
  }

  /** Why a coupon cannot be used right now (or null). */
  async function couponProblem(coupon, { subtotal, lines, email, others = [] }) {
    if (!coupon || !coupon.enabled) return 'Coupon does not exist or is disabled.';
    if (coupon.expiresAt && coupon.expiresAt < todayStr()) return `Coupon “${coupon.code}” has expired.`;
    if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) return `Coupon “${coupon.code}” has reached its usage limit.`;
    if (coupon.minSpend !== null && coupon.minSpend !== undefined && subtotal < toMinor(coupon.minSpend)) return `The minimum spend for “${coupon.code}” is ${money(toMinor(coupon.minSpend))}.`;
    if (coupon.maxSpend !== null && coupon.maxSpend !== undefined && subtotal > toMinor(coupon.maxSpend)) return `The maximum spend for “${coupon.code}” is ${money(toMinor(coupon.maxSpend))}.`;
    if (!lines.some((l) => couponAppliesTo(coupon, l))) {
      const hotel = lines.some((l) => l.uid === 'hotel');
      const forWhat = couponFor(coupon);
      const only = { packages: 'packages', hotels: 'hotel bookings', homestays: 'homestay & villa bookings' }[forWhat];
      if (only && !lines.some((l) => lineArea(l) === forWhat)) return `Coupon “${coupon.code}” is for ${only} only.`;
      return `Coupon “${coupon.code}” is not valid for ${hotel ? 'this property' : 'these packages'}.`;
    }
    if (coupon.individualUse && others.length) return `Coupon “${coupon.code}” cannot be used with other coupons.`;
    if (others.some((o) => o.individualUse)) return `“${others.find((o) => o.individualUse).code}” cannot be combined with other coupons.`;
    if (!email && (coupon.allowedEmails || []).length) return `Coupon “${coupon.code}” is only for chosen customers — enter the customer’s email.`;
    if (email) {
      const allowed = (coupon.allowedEmails || []).map((e) => String(e).toLowerCase());
      if (allowed.length && !allowed.includes(email.toLowerCase())) return `Coupon “${coupon.code}” is not valid for ${email}.`;
      if (coupon.usageLimitPerUser && (await usageByEmail(coupon, email)) >= coupon.usageLimitPerUser) return `You have already used coupon “${coupon.code}”.`;
    }
    return null;
  }

  /**
   * Can this coupon be used on this line? Packages: "Applies to" + the Packages / Exclude lists (type:id).
   * Hotels ({ uid: 'hotel', id }): "Applies to" + chosen hotels (hotelIds; older coupons kept "hotel:<id>" in Packages).
   */
  function couponAppliesTo(coupon, line) {
    const forWhat = couponFor(coupon);
    const isHotel = line.uid === 'hotel';
    if (forWhat !== 'all' && forWhat !== lineArea(line)) return false;
    const key = `${line.uid}:${line.id}`;
    const deny = coupon.excludePackages || [];
    if (deny.includes(key)) return false;
    if (isHotel) {
      const allow = [...new Set([...(coupon.hotelIds || []).map((x) => `hotel:${x}`), ...(coupon.packages || []).filter((x) => String(x).startsWith('hotel:'))])];
      return !allow.length || allow.includes(key);
    }
    if (coupon.discountType === 'fixed_night') return false; // per room-night = hotels only
    const allow = (coupon.packages || []).filter((x) => !String(x).startsWith('hotel:'));
    return !allow.length || allow.includes(key);
  }

  // ── Cart ────────────────────────────────────────────────────────────────────
  const CART_DAYS = 7;
  async function cartFor(token, { create = false } = {}) {
    let cart = token ? await WcCart.findOne({ where: { token: String(token).slice(0, 64) } }) : null;
    if (cart && new Date(cart.expiresAt) < new Date()) { await cart.destroy(); cart = null; }
    if (!cart && create) cart = await WcCart.create({ token: randomToken(24), items: [], coupons: [], expiresAt: new Date(Date.now() + CART_DAYS * 86_400_000) });
    if (!cart) throw new HttpError(404, 'Cart not found or expired. Create a new cart with POST /api/store/cart.');
    return cart;
  }

  async function touch(cart, changes) {
    cart.set({ ...changes, expiresAt: new Date(Date.now() + CART_DAYS * 86_400_000) });
    if (changes.items) cart.changed('items', true);
    if (changes.coupons) cart.changed('coupons', true);
    await cart.save();
    return cart;
  }

  // ── Taxes (one page for every section) ──────────────────────────────────────
  /**
   * Tax settings for every section (WooCommerce → Taxes). Older stores (before the Taxes page) fall back to
   * the store's single rate for packages and the Hotel plugin's own GST slabs for hotels.
   * → { label, sections: { 'group-package': { enabled, inclusive, mode:'flat', rate }, …, hotel: { enabled, inclusive, mode:'slabs'|'flat', rate, slabs } } }
   */
  function taxSettings() {
    const c = cfg();
    const t = c.taxes || {};
    const h = ctx.manager?.getConfig?.('hotel') || {};
    const pkg = { enabled: c.taxEnabled !== false, inclusive: c.pricesIncludeTax !== false, mode: 'flat', rate: Number(c.standardRate ?? 5) || 0 };
    const sec = t.sections || {};
    const hotelSec = { enabled: h.taxEnabled !== false, inclusive: Boolean(h.pricesIncludeTax), mode: 'slabs', rate: 12, ...(sec.hotel || {}) };
    const slabs = (x) => (Array.isArray(x) && x.length ? [...x] : DEFAULT_HOTEL_SLABS).map((s) => ({ upTo: s.upTo === null || s.upTo === undefined || s.upTo === '' ? null : Number(s.upTo), rate: Number(s.rate) || 0 }))
      .sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
    return {
      label: t.label || c.taxLabel || 'GST',
      configured: Boolean(c.taxes),
      // TCS: collected on International packages, on the package price (regular / running sale), on top of the price.
      tcs: { enabled: t.tcs?.enabled !== false, rate: Number(t.tcs?.rate ?? 2) || 0, label: t.tcs?.label || 'TCS' },
      sections: {
        'group-package': { ...pkg, ...(sec['group-package'] || {}), mode: 'flat' },
        'personal-package': { ...pkg, ...(sec['personal-package'] || {}), mode: 'flat' },
        hotel: { ...hotelSec, slabs: slabs(sec.hotel?.slabs || h.taxSlabs) },
        // Homestays & Villas: their own rule; until it is saved once, the same as hotels.
        'homestay-villa': { ...hotelSec, ...(sec['homestay-villa'] || {}), slabs: slabs(sec['homestay-villa']?.slabs || sec.hotel?.slabs || h.taxSlabs) },
      },
    };
  }
  /** One section's tax rule (label included). */
  const taxFor = (section) => {
    const s = taxSettings();
    return { label: s.label, ...(s.sections[section] || { enabled: false, inclusive: true, mode: 'flat', rate: 0 }) };
  };
  /** Tax % for a package line (a package marked "Zero rate" pays no tax). */
  const taxRate = (cls, uid = 'group-package') => {
    const t = taxFor(uid);
    if (!t.enabled || cls === 'zero') return 0;
    return Number(t.rate) || 0;
  };
  const isInclusive = (uid) => taxFor(uid).inclusive !== false;
  /** TCS % for a package line (International packages only). */
  const tcsFor = (scope) => { const t = taxSettings().tcs; return scope === 'international' && t.enabled ? Number(t.rate) || 0 : 0; };
  /** Stored order totals (minor units) for presentTotals(). */
  const orderTotalsMinor = (o) => ({ subtotal: toMinor(o.subtotal || 0), discount: toMinor(o.discountTotal || 0), tax: toMinor(o.taxTotal || 0), tcs: toMinor(o.tcsTotal || 0), total: toMinor(o.total || 0) });
  /** Tax on an amount (minor units) at a rate → { tax, net, gross }. */
  const taxOn = (amount, rate, inclusive) => {
    const r = (Number(rate) || 0) / 100;
    if (!r) return { tax: 0, net: amount, gross: amount };
    if (inclusive) { const net = Math.round(amount / (1 + r)); return { tax: amount - net, net, gross: amount }; }
    const tax = Math.round(amount * r);
    return { tax, net: amount, gross: amount + tax };
  };
  /** What a customer pays per person for a package price (sale or regular), tax included. */
  const grossPrice = (uid, unit, taxClass = 'standard') => (unit === null || unit === undefined ? null : taxOn(unit, taxRate(taxClass, uid), isInclusive(uid)).gross);

  /** Validate & save the Taxes page. body = { label, sections: { uid: { enabled, inclusive, rate, mode, slabs:[{upTo, rate}] } } } */
  async function saveTaxes(body = {}, actor = null) {
    const errors = {};
    const before = taxSettings();
    const label = body.label === undefined ? before.label : clean(body.label, 30) || 'GST';
    const sections = {};
    for (const [key, def] of Object.entries(TAX_SECTIONS)) {
      // A page for one area (Taxes?for=hotels) sends only its sections — keep the others as they are.
      if (!(body.sections || {})[key]) { sections[key] = before.sections[key]; continue; }
      const b = (body.sections || {})[key] || {};
      const on = (v) => v === true || v === 'on' || v === 'true' || v === 'yes';
      const s = { enabled: on(b.enabled), inclusive: on(b.inclusive), mode: def.slabs && b.mode === 'slabs' ? 'slabs' : 'flat' };
      const rate = Number(b.rate);
      if (s.mode === 'flat') {
        if (b.rate === '' || b.rate === undefined || !Number.isFinite(rate) || rate < 0 || rate > 50) errors[`${key}.rate`] = `${def.label}: enter a tax rate from 0 to 50%.`;
        s.rate = Number.isFinite(rate) ? Math.round(rate * 100) / 100 : 0;
      } else s.rate = Number.isFinite(rate) ? rate : before.sections[key]?.rate ?? 0;
      if (def.slabs) {
        const rows = (Array.isArray(b.slabs) ? b.slabs : Object.values(b.slabs || {})).filter((r) => !(blank(r?.rate) && blank(r?.upTo)));
        const slabs = [];
        rows.forEach((r, i) => {
          const rr = Number(r.rate);
          const up = blank(r.upTo) ? null : Number(r.upTo);
          if (!Number.isFinite(rr) || rr < 0 || rr > 50) errors[`${key}.slabs`] = `${def.label}: slab rates must be from 0 to 50%.`;
          if (up !== null && (!Number.isFinite(up) || up <= 0)) errors[`${key}.slabs`] = `${def.label}: enter the “up to” amount, or leave it empty for the highest slab.`;
          slabs.push({ upTo: up, rate: Number.isFinite(rr) ? rr : 0, _i: i });
        });
        if (s.mode === 'slabs') {
          if (!slabs.length || slabs.filter((x) => x.upTo === null).length !== 1) errors[`${key}.slabs`] = errors[`${key}.slabs`] || `${def.label}: keep exactly one slab without an “up to” amount (the highest).`;
          const ups = slabs.filter((x) => x.upTo !== null).map((x) => x.upTo);
          if (new Set(ups).size !== ups.length) errors[`${key}.slabs`] = errors[`${key}.slabs`] || `${def.label}: two slabs have the same “up to” amount.`;
        }
        s.slabs = (slabs.length ? slabs : before.sections[key].slabs).map(({ _i, ...x }) => x).sort((a, b2) => (a.upTo ?? Infinity) - (b2.upTo ?? Infinity));
      }
      sections[key] = s;
    }
    const tcsRate = Number(body.tcs?.rate ?? before.tcs.rate);
    if (!Number.isFinite(tcsRate) || tcsRate < 0 || tcsRate > 50) errors['tcs.rate'] = 'TCS: enter a rate from 0 to 50%.';
    const on2 = (v) => v === true || v === 'on' || v === 'true' || v === 'yes';
    const tcs = { enabled: body.tcs ? on2(body.tcs.enabled) : before.tcs.enabled, rate: Number.isFinite(tcsRate) ? Math.round(tcsRate * 100) / 100 : before.tcs.rate, label: clean(body.tcs?.label, 20) || before.tcs.label || 'TCS' };
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const next = { label, sections, tcs, updatedAt: new Date().toISOString(), updatedBy: actor?.email || null };
    // Keep the older single-rate keys in step (old API clients read them).
    const p = sections['group-package'];
    await ctx.setConfig({ ...cfg(), taxes: next, taxLabel: label, taxEnabled: p.enabled, pricesIncludeTax: p.inclusive, standardRate: p.rate });
    await audit({ action: 'taxes.update', user: actor, entityType: 'wc-taxes', entityLabel: 'Taxes', before: { label: before.label, sections: before.sections }, after: { label, sections, tcs } });
    await hooks.run('wc.taxesChanged', { taxes: next, user: actor });
    return taxSettings();
  }

  /**
   * Price everything in a cart: lines, coupons, tax, totals.
   * `email` enables per-customer coupon checks (checkout).
   */
  async function computeCart(items, couponCodes, { email = null } = {}) {
    const today = todayStr();
    const lines = [];
    const errors = [];
    const seats = new Map(); // uid:id → requested quantity
    for (const it of items || []) seats.set(`${it.uid}:${it.id}`, (seats.get(`${it.uid}:${it.id}`) || 0) + Number(it.quantity || 0));
    const rules = await pricing.loadRules();
    const priceAt = new Date();
    const notices = [];
    const offerWanted = new Map(); // offer key → persons in this cart
    for (const it of items || []) {
      const line = { key: it.key, uid: it.uid, id: Number(it.id), quantity: Math.max(1, Number(it.quantity) || 1), travelDate: it.travelDate || null, variantWanted: it.variant || null, errors: [] };
      lines.push(line);
      if (!isPackageType(it.uid)) { line.errors.push('This package is no longer sold.'); continue; }
      const live = await liveEntry(it.uid, it.id);
      if (!live) { line.errors.push('This package is no longer available.'); continue; }
      const meta = await getMeta(it.uid, live.row.id);
      const fixed = FIXED_DATE_TYPES.includes(it.uid);
      meta.priceRules = rules;
      meta.priceAt = priceAt;
      if (fixed || meta.seatsPerDate) meta.seatsTaken = await seatsTaken(it.uid, live.row.id);
      line.name = labelOf(live.schema, live.data, live.row.id);
      line.sku = meta.sku;
      line.taxClass = meta.taxClass;
      line.tripScope = meta.tripScope || 'national';
      line.purchaseNote = meta.purchaseNote;
      if (meta.enabled === false) { line.errors.push('This package is not for sale.'); continue; }
      // Persons per booking: the travel date's own limits (Group Package), else the package's.
      const dateRow = fixed ? (meta.travelDates || []).find((t) => t.date === line.travelDate) : null;
      const persons = personsFor(meta, dateRow);
      if (line.quantity < persons.min) line.errors.push(`Minimum ${persons.min} person${persons.min === 1 ? '' : 's'} per booking${dateRow ? ` on ${line.travelDate}` : ''}.`);
      if (persons.max && line.quantity > persons.max) line.errors.push(`Maximum ${persons.max} person${persons.max === 1 ? '' : 's'} per booking${dateRow ? ` on ${line.travelDate}` : ''}.`);
      const cap = line.travelDate ? seatsCap(meta, line.travelDate) : null;
      if (cap != null) {
        const left = Math.max(0, cap - (meta.seatsTaken.get(line.travelDate) || 0));
        const wanted = (items || []).filter((x) => x.uid === it.uid && Number(x.id) === Number(it.id) && x.travelDate === line.travelDate).reduce((t, x) => t + Math.max(1, Number(x.quantity) || 1), 0);
        if (left > 0 && wanted > left) line.errors.push(`Only ${left} seat${left === 1 ? '' : 's'} left on ${line.travelDate}.`);
      }
      if (meta.manageStock) {
        const need = seats.get(`${it.uid}:${it.id}`);
        if ((meta.stockQty ?? 0) <= 0) line.errors.push('Sold out.');
        else if (need > meta.stockQty) line.errors.push(`Only ${meta.stockQty} seat${meta.stockQty === 1 ? '' : 's'} left.`);
      }
      const price = resolvePrice(live.schema, live.data, meta, line.travelDate, today);
      if (price.error) { line.errors.push(price.error); continue; }
      let unit = price.unit;
      // Time offer: minimum persons and the slot's persons limit (all sale days together).
      if (price.offer) {
        const o = price.offer;
        const sold = (await pricing.soldByOffer([o.key])).get(o.key) || 0;
        const already = offerWanted.get(o.key) || 0;
        if (line.quantity < o.minPersons) { notices.push(`${o.name}: book at least ${o.minPersons} persons to get the sale price.`); unit = price.beforeOffer; }
        else if (o.maxPersons && sold + already + line.quantity > o.maxPersons) { notices.push(`${o.name}: the sale seats of this time slot are taken — the price before the sale applies.`); unit = price.beforeOffer; }
        else { offerWanted.set(o.key, already + line.quantity); line.offerKey = o.key; line.offerName = o.name; line.offerEndsAt = o.endsAt; }
      }
      // Variant (price tier): its difference to the Regular price is added on top.
      const pv = pickVariant(meta, line.variantWanted);
      if (pv.error) { line.errors.push(pv.error); continue; }
      if (pv.variant) {
        line.variant = { key: pv.variant.key, name: pv.variant.name, price: pv.variant.price, hotelCategory: pv.variant.hotelCategory };
        unit = withVariant(unit, meta, pv.variant);
      }
      line.festival = price.festival?.name || null;
      line.unit = unit;
      line.regular = withVariant(price.regular, meta, pv.variant);
      line.subtotal = unit * line.quantity;
    }
    const valid = lines.filter((l) => !l.errors.length && l.subtotal !== undefined);
    lines.filter((l) => l.errors.length).forEach((l) => errors.push(`${l.name || 'Package'}: ${l.errors.join(' ')}`));
    valid.forEach((l) => { l.discount = 0; });
    const subtotal = valid.reduce((t, l) => t + l.subtotal, 0);

    // Coupons (discounts on the pre-discount price; a line can never go below 0).
    const applied = [];
    if (cfg().enableCoupons !== false) {
      for (const code of couponCodes || []) {
        const coupon = await findCoupon(code);
        const problem = await couponProblem(coupon, { subtotal, lines: valid, email, others: applied.map((a) => a.coupon) });
        if (problem) { notices.push(problem); continue; }
        const eligible = valid.filter((l) => couponAppliesTo(coupon, l));
        const amount = toMinor(coupon.amount) || 0;
        let total = 0;
        if (coupon.discountType === 'percent') {
          for (const l of eligible) { const d = Math.min(l.subtotal - l.discount, Math.round((l.subtotal * Math.min(100, amount / 100)) / 100)); l.discount += d; total += d; }
        } else if (coupon.discountType === 'fixed_package') {
          for (const l of eligible) { const d = Math.min(l.subtotal - l.discount, amount * l.quantity); l.discount += d; total += d; }
        } else {
          const base = eligible.reduce((t, l) => t + (l.subtotal - l.discount), 0);
          let left = Math.min(amount, base);
          eligible.forEach((l, i) => {
            const share = i === eligible.length - 1 ? left : Math.min(left, Math.round((amount * (l.subtotal - l.discount)) / (base || 1)));
            const d = Math.min(l.subtotal - l.discount, share);
            l.discount += d; total += d; left -= d;
          });
        }
        applied.push({ coupon, code: coupon.code, discount: total });
      }
    }

    // Tax per line — rate & "prices include tax" of the line's section (Taxes page).
    for (const l of valid) {
      l.taxRate = taxRate(l.taxClass, l.uid);
      l.inclusive = isInclusive(l.uid);
      const t = taxOn(l.subtotal - l.discount, l.taxRate, l.inclusive);
      l.tax = t.tax;
      l.total = t.gross;
      // International package: TCS on the price (without the service tax), added on top.
      l.tcsRate = tcsFor(l.tripScope);
      l.tcs = l.tcsRate ? Math.round((t.net * l.tcsRate) / 100) : 0;
      l.total += l.tcs;
    }
    const inclusive = valid.length ? valid.every((l) => l.inclusive) : isInclusive('group-package');
    const totals = {
      subtotal: valid.reduce((t, l) => t + l.subtotal, 0),
      discount: valid.reduce((t, l) => t + l.discount, 0),
      tax: valid.reduce((t, l) => t + l.tax, 0),
      tcs: valid.reduce((t, l) => t + (l.tcs || 0), 0),
      total: valid.reduce((t, l) => t + l.total, 0),
    };
    return { lines, valid, applied, notices, errors, totals, inclusive, travellers: valid.reduce((t, l) => t + l.quantity, 0) };
  }

  /** Store API cart JSON. */
  function cartJson(cart, c) {
    const cur = cfg().currency || 'INR';
    return {
      token: cart.token,
      currency: cur,
      pricesIncludeTax: c.inclusive,
      taxLabel: taxSettings().label,
      items: c.lines.map((l) => ({
        key: l.key, type: l.uid, id: l.id, name: l.name || null, sku: l.sku || null, quantity: l.quantity, travelDate: l.travelDate,
        unitPrice: l.unit === undefined ? null : fromMinor(l.unit), unitPriceSplit: l.unit === undefined ? null : splitJson(l.unit, l.taxRate ?? taxRate(l.taxClass || 'standard', l.uid), l.inclusive ?? isInclusive(l.uid)), regularPrice: l.regular === undefined ? null : fromMinor(l.regular),
        subtotal: l.subtotal === undefined ? null : fromMinor(l.subtotal), discount: fromMinor(l.discount || 0), tax: fromMinor(l.tax || 0), tcs: fromMinor(l.tcs || 0), tripScope: l.tripScope || null, total: l.total === undefined ? null : fromMinor(l.total), beforeTax: l.total === undefined ? null : fromMinor(l.total - (l.tax || 0) - (l.tcs || 0)),
        festival: l.festival || null, offer: l.offerKey ? { name: l.offerName, endsAt: l.offerEndsAt } : null,
        variant: l.variant ? { key: l.variant.key, name: l.variant.name, hotelCategory: l.variant.hotelCategory } : null,
        errors: l.errors,
      })),
      coupons: c.applied.map((a) => ({ code: a.code, discount: fromMinor(a.discount), type: a.coupon.discountType })),
      notices: c.notices,
      errors: c.errors,
      travellers: c.travellers,
      // Subtotal − discount + tax + TCS = total: with prices that include GST, subtotal and discount are shown before GST.
      totals: { ...totalsJson({ subtotal: c.totals.subtotal, discount: c.totals.discount, tax: c.totals.tax, tcs: c.totals.tcs || 0, total: c.totals.total }), totalHtml: money(c.totals.total, cur) },
      tcsLabel: taxSettings().tcs.label,
      needsPayment: c.totals.total > 0,
      // Installment plan this booking would get (pay the first one now, or everything with payInFull).
      paymentPlan: api.payments && c.totals.total > 0 ? api.payments.buildSchedule(c.totals.total, c.valid.map((l) => l.travelDate).filter(Boolean).sort()[0] || null) : null,
      paymentMethods: enabledPayments().map(({ id, title }) => ({ id, title })),
      expiresAt: cart.expiresAt,
    };
  }

  async function cartView(cart) {
    const c = await computeCart(cart.items, cart.coupons);
    // Drop coupons that no longer apply so the cart stays consistent.
    const keep = c.applied.map((a) => a.code);
    if ((cart.coupons || []).length !== keep.length) await touch(cart, { coupons: keep });
    return cartJson(cart, c);
  }

  async function addItem(cart, { type, id, quantity = 1, travelDate = null, variant = null }) {
    if (!isPackageType(type)) throw new HttpError(400, `“${type}” is not a package type.`);
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new ValidationError({ quantity: 'Travellers must be a whole number between 1 and 99.' }, 'Invalid quantity.');
    const live = await liveEntry(type, Number(id));
    if (!live) throw notFound('Package');
    const date = travelDate ? String(travelDate).slice(0, 10) : null;
    // Variant (price tier): stored as its key; nothing chosen → the default tier.
    const pv = pickVariant(await getMeta(type, Number(id)), variant);
    if (pv.error) throw new ValidationError({ variant: pv.error }, pv.error);
    const vkey = pv.variant?.key || null;
    const items = (cart.items || []).map((i) => ({ ...i })); // copy: a rejected add must not change the cart
    const existing = items.find((i) => i.uid === type && Number(i.id) === Number(id) && (i.travelDate || null) === date && (i.variant || null) === vkey);
    if (existing) existing.quantity = Math.min(99, existing.quantity + qty);
    else items.push({ key: randomToken(8), uid: type, id: Number(id), quantity: qty, travelDate: date, ...(vkey ? { variant: vkey } : {}) });
    // Validate this line now so the app gets an immediate error (price, date, seats).
    const check = await computeCart(items, []);
    const line = check.lines.find((l) => l.uid === type && l.id === Number(id) && (l.travelDate || null) === date && (l.variant?.key || null) === vkey);
    if (line?.errors.length) throw new ValidationError({ item: line.errors.join(' ') }, line.errors.join(' '));
    await touch(cart, { items });
    return cartView(cart);
  }

  async function updateItem(cart, key, { quantity, travelDate, variant }) {
    const items = (cart.items || []).map((i) => ({ ...i }));
    const it = items.find((i) => i.key === key);
    if (!it) throw notFound('Cart item');
    if (quantity !== undefined) {
      const qty = Number(quantity);
      if (!Number.isInteger(qty) || qty < 0 || qty > 99) throw new ValidationError({ quantity: 'Travellers must be between 0 and 99.' }, 'Invalid quantity.');
      if (qty === 0) items.splice(items.indexOf(it), 1);
      else it.quantity = qty;
    }
    if (travelDate !== undefined) it.travelDate = travelDate ? String(travelDate).slice(0, 10) : null;
    if (variant !== undefined && items.includes(it)) {
      const pv = pickVariant(await getMeta(it.uid, Number(it.id)), variant);
      if (pv.error) throw new ValidationError({ variant: pv.error }, pv.error);
      if (pv.variant) it.variant = pv.variant.key; else delete it.variant;
    }
    if (items.includes(it)) {
      const check = await computeCart(items, []);
      const line = check.lines.find((l) => l.key === key);
      if (line?.errors.length) throw new ValidationError({ item: line.errors.join(' ') }, line.errors.join(' '));
    }
    await touch(cart, { items });
    return cartView(cart);
  }

  async function removeItem(cart, key) {
    await touch(cart, { items: (cart.items || []).filter((i) => i.key !== key) });
    return cartView(cart);
  }

  async function applyCoupon(cart, code) {
    if (cfg().enableCoupons === false) throw new HttpError(400, 'Coupons are disabled.');
    const coupon = await findCoupon(code);
    if (!coupon) throw new ValidationError({ code: 'Coupon does not exist.' }, `Coupon “${clean(code, 64)}” does not exist.`);
    if ((cart.coupons || []).includes(coupon.code)) throw new ValidationError({ code: 'Already applied.' }, `Coupon “${coupon.code}” is already applied.`);
    const c = await computeCart(cart.items, cart.coupons);
    const problem = await couponProblem(coupon, { subtotal: c.totals.subtotal, lines: c.valid, others: c.applied.map((a) => a.coupon) });
    if (problem) throw new ValidationError({ code: problem }, problem);
    await touch(cart, { coupons: [...(cart.coupons || []), coupon.code] });
    return cartView(cart);
  }

  async function removeCoupon(cart, code) {
    await touch(cart, { coupons: (cart.coupons || []).filter((c) => c !== normCode(code)) });
    return cartView(cart);
  }

  // ── Payments ────────────────────────────────────────────────────────────────
  function enabledPayments() {
    const p = cfg().payments || {};
    return PACKAGE_PAYMENT_METHODS
      .filter((id) => p[id]?.enabled && (id !== 'razorpay' || (p.razorpay.keyId && openSecret(p.razorpay.keySecret))))
      .map((id) => ({ id, title: p[id].title || PAYMENT_METHODS[id], settings: p[id] }));
  }

  function offlineInstructions(id) {
    const p = (cfg().payments || {})[id] || {};
    if (id === 'bacs') {
      return {
        instructions: p.instructions || 'Make your payment directly into our bank account. Use your order number as the payment reference. Your booking will be confirmed once the funds have cleared.',
        bank: { accountName: p.accountName || '', accountNumber: p.accountNumber || '', bankName: p.bankName || '', ifsc: p.ifsc || '', branch: p.branch || '' },
      };
    }
    return { instructions: p.instructions || 'Pay at our office within 48 hours to confirm your booking.' };
  }

  // ── Orders ──────────────────────────────────────────────────────────────────
  async function addNote(order, note, { customer = false, author = 'System' } = {}) {
    return WcOrderNote.create({ orderId: order.id, note: String(note).slice(0, 5000), isCustomerNote: customer, author });
  }

  /** Change seat stock for an order's items (delta: -1 = take seats, +1 = give back). */
  async function adjustStock(order, direction, { transaction, strict = false } = {}) {
    const items = await WcOrderItem.findAll({ where: { orderId: order.id }, transaction });
    const byPkg = new Map();
    for (const it of items) byPkg.set(`${it.contentTypeUid}:${it.entryId}`, (byPkg.get(`${it.contentTypeUid}:${it.entryId}`) || 0) + it.quantity);
    for (const [key, qty] of byPkg) {
      const [uid, id] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))];
      const meta = await WcPackage.findOne({ where: { contentTypeUid: uid, entryId: id }, transaction });
      if (!meta?.manageStock) continue;
      if (direction < 0) {
        const where = { id: meta.id, ...(strict ? { stockQty: { [Op.gte]: qty } } : {}) };
        const [n] = await WcPackage.update({ stockQty: sequelize.literal(`stock_qty - ${Number(qty)}`) }, { where, transaction });
        if (!n && strict) throw new HttpError(409, `Only ${meta.stockQty ?? 0} seat${meta.stockQty === 1 ? '' : 's'} left for this package — please update your cart.`);
      } else {
        await WcPackage.update({ stockQty: sequelize.literal(`stock_qty + ${Number(qty)}`) }, { where: { id: meta.id }, transaction });
      }
    }
  }

  /**
   * Group Package vacancy guard: after an order's items are written (inside its transaction), no travel date
   * may have more persons booked than its total vacancy. Throws 409 (the transaction rolls back).
   */
  async function assertSeats(orderId, { transaction, staff = false } = {}) {
    const items = await WcOrderItem.findAll({ where: { orderId }, transaction });
    const allotmentIds = [...new Set(items.map((i) => i.allotmentId).filter(Boolean))];
    const checked = new Set();
    for (const it of items) {
      if (!it.travelDate || !isPackageType(it.contentTypeUid)) continue;
      const k = `${it.contentTypeUid}:${it.entryId}`;
      if (checked.has(k)) continue;
      checked.add(k);
      const meta = await getMeta(it.contentTypeUid, it.entryId);
      const taken = await seatsTaken(it.contentTypeUid, it.entryId, { transaction, allotmentId: allotmentIds[0] || null });
      const dates = [...new Set(items.filter((x) => `${x.contentTypeUid}:${x.entryId}` === k && x.travelDate).map((x) => x.travelDate))];
      for (const date of dates) {
        const cap0 = seatsCap(meta, date);
        // The team may overbook up to the package's limit (Package data → Overbooking).
        const cap = cap0 == null ? null : cap0 + (staff ? Number(meta.overbookSeats) || 0 : 0);
        if (cap == null) continue;
        const n = taken.get(date) || 0;
        if (n > cap) {
          const left = Math.max(0, cap - (n - items.filter((x) => `${x.contentTypeUid}:${x.entryId}` === k && x.travelDate === date).reduce((a, x) => a + x.quantity, 0)));
          throw new HttpError(409, `${it.name}: only ${left} seat${left === 1 ? '' : 's'} left on ${date}.`);
        }
      }
    }
  }

  async function orderItems(order) {
    return WcOrderItem.findAll({ where: { orderId: order.id }, order: [['id', 'ASC']] });
  }

  async function publicOrder(order, { withNotes = false } = {}) {
    const items = await orderItems(order);
    const paid = PAID_STATUSES.includes(order.status);
    const notes = withNotes ? await WcOrderNote.findAll({ where: { orderId: order.id, isCustomerNote: true }, order: [['id', 'ASC']] }) : [];
    const metas = paid ? await Promise.all(items.map((it) => getMeta(it.contentTypeUid, it.entryId))) : [];
    return {
      number: order.number,
      key: order.orderKey,
      status: order.status,
      statusLabel: ORDER_STATUSES[order.status] || order.status,
      currency: order.currency,
      pricesIncludeTax: order.pricesIncludeTax,
      totals: { ...totalsJson(orderTotalsMinor(order)), refunded: Number(order.refundedTotal || 0) },
      taxLabel: taxSettings().label, tcsLabel: taxSettings().tcs.label,
      payments: api.payments?.publicState(order) || null, // installments: paid, due now, next date, pay online
      // The customer's wallet (secret key → GET /wallet/:key) and what cancelling now would mean.
      wallet: order.customerId && api.wallet ? await api.wallet.walletOf(order.customerId).then((w) => ({ key: w.walletKey, balance: Number(w.balance) })).catch(() => null) : null,
      cancellation: order.cancellation || (api.cancellation ? await api.cancellation.preview(order).then((x) => ({ canCancel: x.canCancel && api.cancellation.policy().customerCanCancel, ...api.cancellation.publicPreview(x, order.currency) })).catch(() => null) : null),
      items: items.map((it, i) => ({
        type: it.contentTypeUid, id: it.entryId, name: it.name, sku: it.sku, travelDate: it.travelDate, quantity: it.quantity,
        unitPrice: Number(it.unitPrice), unitPriceSplit: splitJson(toMinor(it.unitPrice), rateOf(toMinor(it.total) - toMinor(it.tax) - toMinor(it.meta?.tcs || 0), toMinor(it.tax)), order.pricesIncludeTax), subtotal: Number(it.subtotal), discount: Number(it.discount), tax: Number(it.tax), tcs: Number(it.meta?.tcs || 0), total: Number(it.total), beforeTax: fromMinor(toMinor(it.total) - toMinor(it.tax) - toMinor(it.meta?.tcs || 0)),
        ...(paid && metas[i]?.purchaseNote ? { purchaseNote: metas[i].purchaseNote } : {}),
      })),
      coupons: order.couponLines || [],
      billing: order.billing,
      travellers: order.travellers || [],
      customerNote: order.customerNote,
      paymentMethod: order.paymentMethod,
      paymentMethodTitle: order.paymentMethodTitle,
      paid,
      paidAt: order.paidAt,
      createdAt: order.createdAt,
      ...(api.invoices ? { invoice: await api.invoices.info('package', order, `/api/store/orders/${order.orderKey}/invoice`) } : {}),
      ...(['on-hold', 'partially-paid', 'payment-overdue'].includes(order.status) && ['bacs', 'pay_at_office'].includes(order.paymentMethod) ? { paymentInstructions: offlineInstructions(order.paymentMethod) } : {}),
      ...(withNotes ? { notes: notes.map((n) => ({ note: n.note, at: n.createdAt })) } : {}),
    };
  }

  function validateCheckout(input, travellerCount) {
    const b = input.billing || {};
    const billing = {
      firstName: clean(b.firstName, 80), lastName: clean(b.lastName, 80), email: clean(b.email, 190).toLowerCase(), phone: clean(b.phone, 40),
      address1: clean(b.address1, 200), address2: clean(b.address2, 200), city: clean(b.city, 100), state: clean(b.state, 100), postcode: clean(b.postcode, 20), country: clean(b.country, 2).toUpperCase() || 'IN',
    };
    const errors = {};
    if (!api.messages && !billing.firstName) errors['billing.firstName'] = 'First name is required.';
    // Phone required, email optional; WhatsApp = the phone, or another (optional) number.
    const ct = contactInput({ email: b.email, phone: b.phone, whatsappSame: b.whatsappSame, whatsapp: b.whatsapp }, { keys: { email: 'billing.email', phone: 'billing.phone', whatsapp: 'billing.whatsapp' } });
    Object.assign(errors, ct.errors);
    if (api.messages) {
      if (errors['billing.phone'] === 'Enter the mobile / phone number.') errors['billing.phone'] = api.messages.text('contact.phoneRequired');
      Object.assign(errors, api.messages.check('checkout', billing, { keyOf: (k) => `billing.${k}`, existing: errors }));
    }
    Object.assign(billing, { email: ct.values.email, phone: ct.values.phone || billing.phone, whatsappSame: ct.values.whatsappSame, whatsapp: ct.values.whatsapp });
    const travellers = (Array.isArray(input.travellers) ? input.travellers : []).slice(0, 200).map((t) => ({ name: clean(t?.name, 120), age: t?.age === undefined || t?.age === '' ? null : Number(t.age), gender: clean(t?.gender, 20) || null }));
    if (cfg().requireTravellerNames) {
      if (travellers.length !== travellerCount || travellers.some((t) => !t.name)) errors.travellers = msgText('checkout.travellers', { count: travellerCount }, `Enter the names of all ${travellerCount} traveller${travellerCount === 1 ? '' : 's'}.`);
    }
    travellers.forEach((t, i) => { if (t.age !== null && (!Number.isInteger(t.age) || t.age < 0 || t.age > 120)) errors[`travellers[${i}].age`] = 'Enter a valid age.'; });
    if (api.messages) travellers.forEach((t, i) => Object.assign(errors, api.messages.check('traveller', t, { keyOf: (k) => `travellers[${i}].${k}`, existing: errors })));
    if (cfg().termsUrl && !input.acceptTerms) errors.acceptTerms = msgText('checkout.terms', {}, 'Please accept the terms and conditions.');
    return { billing, travellers, errors };
  }

  async function checkout(token, input, reqMeta = {}) {
    const cart = await cartFor(token);
    if (!(cart.items || []).length) throw new HttpError(400, msgText('cart.empty', {}, 'Your cart is empty.'));
    const pre = await computeCart(cart.items, cart.coupons);
    const { billing, travellers, errors } = validateCheckout(input || {}, pre.travellers);
    const c = await computeCart(cart.items, cart.coupons, { email: billing.email });
    if (c.errors.length) throw new ValidationError({ cart: c.errors.join(' ') }, c.errors.join(' '));
    if ((cart.coupons || []).length && c.notices.length) errors.coupons = c.notices.join(' ');
    const methods = enabledPayments();
    const needsPayment = c.totals.total > 0;
    // Wallet: { key, amount | 'max' } — pays part or all of the booking first.
    let walletUse = null;
    if (needsPayment && input?.wallet?.key && api.wallet) {
      try { walletUse = await api.wallet.usable({ key: input.wallet.key, request: input.wallet.amount, totalMinor: c.totals.total, scope: 'package' }); } catch (err) { if (err instanceof ValidationError) Object.assign(errors, err.details?.errors || { wallet: err.message }); else throw err; }
    }
    const coveredByWallet = Boolean(walletUse && walletUse.amount >= c.totals.total);
    let method = methods.find((m) => m.id === input?.paymentMethod);
    if (coveredByWallet && !method) method = { id: 'wallet', title: 'Wallet' };
    if (needsPayment && !method) errors.paymentMethod = msgText('checkout.paymentMethod', { methods: methods.map((m) => m.title).join(', ') }, methods.length ? `Choose a payment method: ${methods.map((m) => m.id).join(', ')}.` : 'No payment method is enabled — contact us to book.');
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);

    const status = !needsPayment ? 'processing' : method.id === 'razorpay' ? 'pending' : 'on-hold';
    // Installments (25% now, then before travel) — or everything now when the customer asks for it.
    const plan = needsPayment && api.payments ? api.payments.attachSchedule({}, c.valid, c.totals.total, { full: input?.payInFull === true || input?.payInFull === 'true' }) : {};
    const order = await sequelize.transaction(async (transaction) => {
      const o = await WcOrder.create({
        orderKey: `wc_order_${randomToken(12)}`,
        status,
        currency: cfg().currency || 'INR',
        ...plan,
        subtotal: dec(c.totals.subtotal), discountTotal: dec(c.totals.discount), taxTotal: dec(c.totals.tax), tcsTotal: dec(c.totals.tcs || 0), total: dec(c.totals.total), refundedTotal: 0,
        pricesIncludeTax: c.inclusive,
        paymentMethod: needsPayment ? method.id : null,
        paymentMethodTitle: needsPayment ? method.title : 'Free',
        paidAt: needsPayment ? null : new Date(),
        customerEmail: billing.email,
        customerName: [billing.firstName, billing.lastName].filter(Boolean).join(' '),
        customerPhone: billing.phone || null,
        billing, travellers,
        customerNote: clean(input.customerNote, 2000) || null,
        couponLines: c.applied.map((a) => ({ code: a.code, discount: fromMinor(a.discount), type: a.coupon.discountType })),
        refunds: [],
        customerIp: reqMeta.ip || null,
        userAgent: clean(reqMeta.userAgent, 300) || null,
        createdVia: reqMeta.createdVia || 'store-api',
      }, { transaction });
      o.number = `${cfg().orderPrefix ?? 'TQ-'}${1000 + o.id}`;
      await o.save({ transaction });
      for (const l of c.valid) {
        await WcOrderItem.create({
          orderId: o.id, contentTypeUid: l.uid, entryId: l.id, name: l.variant ? `${l.name} — ${l.variant.name}` : l.name, sku: l.sku || null, travelDate: l.travelDate, quantity: l.quantity,
          unitPrice: dec(l.unit), subtotal: dec(l.subtotal), discount: dec(l.discount), tax: dec(l.tax), total: dec(l.total), offerKey: l.offerKey || null,
          meta: { taxClass: l.taxClass, taxRate: l.taxRate, tripScope: l.tripScope, tcsRate: l.tcsRate || 0, tcs: fromMinor(l.tcs || 0), regularPrice: fromMinor(l.regular), festival: l.festival || null, offer: l.offerName || null, variant: l.variant || null },
        }, { transaction });
      }
      await assertSeats(o.id, { transaction });
      await adjustStock(o, -1, { transaction, strict: true });
      o.stockReduced = true;
      for (const a of c.applied) await WcCoupon.increment('usageCount', { by: 1, where: { id: a.coupon.id }, transaction });
      o.couponsCounted = c.applied.length > 0;
      await o.save({ transaction });
      return o;
    });
    await cart.destroy();
    // Signed-in customer (API Endpoint Management → customer sign-in): the order belongs to their store customer.
    const signedIn = reqMeta.customerId ? await WcCustomer.findByPk(Number(reqMeta.customerId)).catch(() => null) : null;
    const customer = signedIn || await ensureCustomer({ email: billing.email, billing, phone: billing.phone, whatsappSame: billing.whatsappSame, whatsapp: billing.whatsapp }, { source: 'checkout' });
    if (customer) { order.customerId = customer.id; await order.save(); }
    await addNote(order, `Order created via ${order.createdVia === 'store-api' ? 'the Store API' : order.createdVia}. Status: ${ORDER_STATUSES[status]}.`);
    await audit({ action: 'order.create', entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: orderSnap(order), meta: { via: order.createdVia, total: order.total } });
    if (walletUse?.amount > 0) await payFromWallet(order, walletUse.customerId, walletUse.amount, null);

    let payment = { method: order.paymentMethod, required: needsPayment, ...(walletUse?.amount ? { wallet: fromMinor(walletUse.amount) } : {}) };
    if (needsPayment && method.id === 'razorpay' && api.payments && order.schedule && api.payments.amountToPay(order, 'due') <= 0) {
      payment.required = false; // the wallet paid what is due now
    } else if (needsPayment && method.id === 'razorpay' && api.payments && order.schedule) {
      // First installment (or everything) online now; the rest is requested before travel.
      try {
        payment = { ...payment, ...(await api.payments.startOnline(order, { which: 'due', kind: 'checkout' })), schedule: api.payments.publicState(order) };
      } catch (err) {
        await setStatus(order, 'failed', { note: `Could not start the Razorpay payment: ${err.message}` });
        throw new HttpError(502, 'The payment gateway is not reachable right now. Please try again or choose another payment method.');
      }
    } else if (needsPayment && method.id === 'razorpay') {
      const rp = cfg().payments.razorpay;
      try {
        const rpOrder = await razorpay.createOrder({
          keyId: rp.keyId, keySecret: openSecret(rp.keySecret), amountPaise: c.totals.total, currency: order.currency, receipt: order.number,
          notes: { order_number: order.number, order_key: order.orderKey },
        });
        order.gatewayRef = rpOrder.id;
        order.gateway = { razorpayOrderId: rpOrder.id };
        await order.save();
        payment = {
          ...payment, provider: 'razorpay', keyId: rp.keyId, razorpayOrderId: rpOrder.id, amount: c.totals.total, currency: order.currency,
          name: cfg().storeName || config.brand?.name || config.appName, description: `Order ${order.number}`,
          prefill: { name: order.customerName, email: order.customerEmail, contact: order.customerPhone || '' },
          verifyUrl: '/api/store/payments/razorpay/verify',
        };
      } catch (err) {
        await setStatus(order, 'failed', { note: `Could not start the Razorpay payment: ${err.message}` });
        throw new HttpError(502, 'The payment gateway is not reachable right now. Please try again or choose another payment method.');
      }
    } else if (needsPayment) {
      payment = { ...payment, ...offlineInstructions(method.id) };
      await sendCustomerEmail(order, 'received');
    } else {
      await sendCustomerEmail(order, 'processing');
    }
    await sendAdminEmail(order, 'new');
    await hooks.run('wc.orderCreated', { order, user: null, input: { referralCode: input?.referralCode || null, agentCode: input?.agentCode || null } }); // e.g. Referral / Agents plugins
    return { order: await publicOrder(order), payment };
  }

  /**
   * Status changes with WooCommerce side effects:
   * cancelled / failed / refunded → seats back (and coupon usage back for cancelled/failed);
   * re-opening a cancelled order takes the seats again; processing/completed → paid.
   */
  async function setStatus(order, to, { note = '', actor = null, restock = true, notify = true, autoRefund = true } = {}) {
    if (!ORDER_STATUSES[to]) throw new HttpError(400, `Unknown order status “${to}”.`);
    const from = order.status;
    if (from === to) return order;
    try {
    await sequelize.transaction(async (transaction) => {
      if (['cancelled', 'failed', 'refunded'].includes(to)) {
        if (order.stockReduced && restock) { await adjustStock(order, +1, { transaction }); order.stockReduced = false; }
        if (order.couponsCounted && to !== 'refunded') {
          for (const c of order.couponLines || []) await WcCoupon.decrement('usageCount', { by: 1, where: { code: c.code, usageCount: { [Op.gt]: 0 } }, transaction });
          order.couponsCounted = false;
        }
      } else if (!order.stockReduced) {
        await adjustStock(order, -1, { transaction });
        order.stockReduced = true;
      }
      if (!SEAT_STATUSES.includes(from) && SEAT_STATUSES.includes(to)) {
        order.status = to; // count this order's travellers too
        await order.save({ transaction });
        await assertSeats(order.id, { transaction });
      }
      if (['processing', 'completed'].includes(to) && !order.paidAt) order.paidAt = new Date();
      if (to === 'completed') order.completedAt = new Date();
      order.status = to;
      await order.save({ transaction });
    });
    } catch (err) {
      order.status = from; // the transaction rolled back — nothing was changed
      await order.reload?.().catch(() => {});
      throw err;
    }
    await addNote(order, `Order status changed from ${ORDER_STATUSES[from]} to ${ORDER_STATUSES[to]}.${note ? ` ${note}` : ''}`, { author: actor?.email || actor?.fullName || 'System' });
    // Cancelled by the system (unpaid in time, payment could not start): money already taken (e.g. from the wallet) goes back to the wallet in full.
    if (autoRefund && !actor && ['cancelled', 'failed'].includes(to) && order.schedule && api.wallet) {
      const back = toMinor(order.amountPaid || 0) - toMinor(order.refundedTotal || 0);
      if (back > 0) await refund(order, fromMinor(back), { reason: 'Booking not completed', toWallet: true, ref: `auto:order:${order.id}` }).catch((err) => console.error(`[woocommerce] wallet refund of ${order.number} failed:`, err.message));
    }
    // Installment orders set to Processing / Completed by hand: the rest counts as received (shown in Payments).
    if (['processing', 'completed'].includes(to) && order.schedule && models.WcPayment) {
      const rest = toMinor(order.total) - toMinor(order.amountPaid || 0);
      if (rest > 0) {
        await models.WcPayment.create({ orderId: order.id, amount: dec(rest), method: order.paymentMethod === 'razorpay' ? 'razorpay' : 'cash', status: 'paid', kind: 'office', transactionId: order.transactionId || null, receivedById: actor?.id || null, paidAt: new Date(), note: 'Marked as paid' });
        order.amountPaid = dec(toMinor(order.total));
        await order.save();
        await addNote(order, `${money(rest, order.currency)} recorded as received (order marked as paid).`, { author: actor?.email || 'System' });
      }
    }
    if (notify) {
      if (to === 'processing') await sendCustomerEmail(order, 'processing');
      if (to === 'completed') await sendCustomerEmail(order, 'completed');
      if (to === 'cancelled') { await sendAdminEmail(order, 'cancelled'); if (actor) await sendCustomerEmail(order, 'cancelled'); }
      if (to === 'refunded') await sendCustomerEmail(order, 'refunded');
    }
    await hooks.run('wc.orderStatusChanged', { order, from, to, user: actor });
    await audit({ action: 'order.status', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, before: { status: from }, after: { status: to }, meta: note ? { note } : undefined });
    return order;
  }

  /** Pay (part of) an order from a customer's wallet: wallet debit + payment on the order. amount: minor units. */
  async function payFromWallet(order, customerId, amount, actor) {
    if (!api.wallet || !api.payments || amount <= 0) return null;
    const due = toMinor(order.total) - toMinor(order.amountPaid || 0);
    const amt = Math.min(amount, due);
    if (amt <= 0) return null;
    const t = await api.wallet.debit(customerId, amt, { kind: 'payment', orderId: order.id, reason: `Paid for order ${order.number}`, actor, ref: `pay:order:${order.id}:${toMinor(order.amountPaid || 0)}` });
    await api.payments.record(order, { amount: amt, method: 'wallet', transactionId: `wallet-${t.id}`, actor, kind: 'wallet', note: `From the customer's ${api.wallet.name()}.` });
    return t;
  }

  /** An admin-written system message (Store → Validation), else the default text. */
  const msgText = (key, vars, fallback) => (api.messages ? api.messages.text(key, vars) : fallback);
  /** Only when the admin wrote one (else null → the detailed default). */
  const ownMsg = (key, vars) => (api.messages && String(cfg().validation?.messages?.[key] || '').trim() ? api.messages.text(key, vars) : null);

  async function markPaid(order, { transactionId = null, note = '', actor = null } = {}) {
    if (PAID_STATUSES.includes(order.status)) return order;
    if (transactionId) order.transactionId = String(transactionId).slice(0, 120);
    order.paidAt = new Date();
    await order.save();
    return setStatus(order, 'processing', { note: note || (transactionId ? `Payment received (transaction ${transactionId}).` : 'Payment received.'), actor });
  }

  async function refund(order, amount, { reason = '', viaGateway = false, restock = false, actor = null, toWallet = false, ref = null } = {}) {
    // Installment orders: only what was received can be refunded.
    const received = order.schedule ? toMinor(order.amountPaid || 0) : toMinor(order.total);
    const max = Math.max(0, received - toMinor(order.refundedTotal || 0));
    const amt = toMinor(amount);
    if (!amt || amt <= 0) throw new ValidationError({ amount: 'Enter a refund amount.' }, 'Enter a refund amount.');
    if (amt > max) throw new ValidationError({ amount: `At most ${money(max, order.currency)} can be refunded.` }, `At most ${money(max, order.currency)} can be refunded.`);
    let gatewayRefundId = null;
    let walletTxnId = null;
    if (toWallet) {
      // To the customer's wallet (to use for a future package or hotel booking).
      if (!api.wallet) throw new HttpError(400, 'The wallet is not available.');
      let customerId = order.customerId;
      if (!customerId) {
        const cust = await ensureCustomer({ email: order.customerEmail, phone: order.customerPhone, billing: order.billing || {} }, { source: 'checkout', actor }).catch(() => null);
        if (cust) { customerId = cust.id; order.customerId = cust.id; await order.save(); }
      }
      const t = await api.wallet.credit(customerId, amt, { kind: String(ref || '').startsWith('cancel:') ? 'cancellation' : 'refund', reason: `${String(ref || '').startsWith('cancel:') ? 'Cancellation' : 'Refund'} of order ${order.number}${reason ? ` — ${clean(reason, 200)}` : ''}`, orderId: order.id, actor, ref: ref || `refund:order:${order.id}:${randomToken(6)}` });
      walletTxnId = t.id;
    } else if (viaGateway) {
      // The Razorpay payment to refund: one installment paid online that covers the amount (latest first).
      let paymentId = order.paymentMethod === 'razorpay' ? order.transactionId : null;
      if (models.WcPayment && order.schedule) {
        const rows = await models.WcPayment.findAll({ where: { orderId: order.id, method: 'razorpay', status: 'paid' }, order: [['id', 'DESC']] });
        const hit = rows.find((r) => toMinor(r.amount) >= amt && r.transactionId);
        paymentId = hit?.transactionId || null;
        if (!paymentId && rows.length) throw new HttpError(400, `Razorpay refunds one payment at a time — at most ${money(Math.max(...rows.map((r) => toMinor(r.amount))), order.currency)} here. Refund in parts, or record a manual refund.`);
      }
      if (!paymentId) throw new HttpError(400, 'Only Razorpay payments can be refunded automatically. Record a manual refund instead.');
      const rp = cfg().payments.razorpay;
      const res = await razorpay.refund({ keyId: rp.keyId, keySecret: openSecret(rp.keySecret), paymentId, amountPaise: amt, notes: { order_number: order.number, reason: clean(reason, 200) } });
      gatewayRefundId = res.id;
    }
    const refunds = [...(order.refunds || []), { id: randomToken(6), amount: fromMinor(amt), reason: clean(reason, 500), at: new Date().toISOString(), by: actor?.email || null, gatewayRefundId, toWallet: Boolean(walletTxnId), walletTxnId }];
    order.refunds = refunds;
    order.changed('refunds', true);
    order.refundedTotal = dec(toMinor(order.refundedTotal || 0) + amt);
    await order.save();
    await addNote(order, `Refunded ${money(amt, order.currency)}${walletTxnId ? ` to the customer's ${api.wallet?.name?.() || 'TripQuickly Wallet'}` : gatewayRefundId ? ` via Razorpay (${gatewayRefundId})` : ' (manual)'}${reason ? ` — ${clean(reason, 500)}` : ''}.`, { author: actor?.email || 'System' });
    if (toMinor(order.refundedTotal) >= Math.max(1, received)) await setStatus(order, 'refunded', { actor, restock, note: 'Order fully refunded.' });
    else if (restock && order.stockReduced) { /* partial refund keeps seats unless the admin cancels */ }
    await hooks.run('wc.orderRefunded', { order, amount: fromMinor(amt), user: actor });
    await audit({ action: 'order.refund', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: { refundedTotal: order.refundedTotal }, meta: { amount: fromMinor(amt), reason: clean(reason, 500) || null, viaGateway: Boolean(gatewayRefundId) } });
    return order;
  }

  async function verifyRazorpay({ orderKey, razorpay_order_id: rpOrderId, razorpay_payment_id: paymentId, razorpay_signature: signature }) {
    // Installment payments (checkout, "pay now" on the booking page).
    const pay = api.payments ? await api.payments.byGatewayRef(rpOrderId) : null;
    if (pay) {
      const o = await WcOrder.findByPk(pay.orderId);
      if (!o || (orderKey && o.orderKey !== String(orderKey))) throw notFound('Order');
      if (!razorpay.verifyPayment({ razorpayOrderId: rpOrderId, razorpayPaymentId: paymentId, signature, keySecret: openSecret(cfg().payments?.razorpay?.keySecret) })) {
        await addNote(o, `Razorpay signature check failed for payment ${clean(paymentId, 80)}.`);
        throw new HttpError(400, 'Payment could not be verified.');
      }
      return publicOrder(await api.payments.confirm(pay, { paymentId: clean(paymentId, 80) }));
    }
    const order = await WcOrder.findOne({ where: orderKey ? { orderKey: String(orderKey) } : { gatewayRef: String(rpOrderId || '') } });
    if (!order || order.gatewayRef !== rpOrderId) throw notFound('Order');
    const ok = razorpay.verifyPayment({ razorpayOrderId: rpOrderId, razorpayPaymentId: paymentId, signature, keySecret: openSecret(cfg().payments?.razorpay?.keySecret) });
    if (!ok) {
      await addNote(order, `Razorpay signature check failed for payment ${clean(paymentId, 80)}.`);
      throw new HttpError(400, 'Payment could not be verified.');
    }
    if (['cancelled', 'failed'].includes(order.status)) {
      await addNote(order, `Payment ${paymentId} arrived after the order was ${order.status}. Review and refund or re-open it.`);
      await sendAdminEmail(order, 'late-payment');
      return publicOrder(order);
    }
    await markPaid(order, { transactionId: paymentId, note: `Razorpay payment ${paymentId} verified.` });
    return publicOrder(order);
  }

  async function razorpayWebhook(rawBody, signature) {
    const secret = openSecret(cfg().payments?.razorpay?.webhookSecret);
    if (!razorpay.verifyWebhook({ rawBody, signature, webhookSecret: secret })) throw new HttpError(400, 'Invalid webhook signature.');
    const evt = JSON.parse(rawBody.toString('utf8'));
    const payment = evt?.payload?.payment?.entity;
    // Installments: payment links and "pay now" orders.
    if (api.payments) {
      if (evt.event === 'payment_link.paid') {
        const row = await api.payments.byLinkId(evt?.payload?.payment_link?.entity?.id);
        if (row) { await api.payments.confirm(row, { paymentId: payment?.id || evt.payload.payment_link.entity.id, source: 'webhook' }); return { ok: true }; }
      }
      const row = await api.payments.byGatewayRef(payment?.order_id || evt?.payload?.order?.entity?.id);
      if (row) {
        if (['payment.captured', 'order.paid'].includes(evt.event)) await api.payments.confirm(row, { paymentId: payment?.id, source: 'webhook' });
        else if (evt.event === 'payment.failed') await addNote(await WcOrder.findByPk(row.orderId), `Razorpay payment failed: ${clean(payment?.error_description || payment?.error_reason || 'unknown reason', 300)}.`);
        return { ok: true };
      }
    }
    const rpOrderId = payment?.order_id || evt?.payload?.order?.entity?.id;
    if (!rpOrderId) return { ignored: true };
    const order = await WcOrder.findOne({ where: { gatewayRef: rpOrderId } });
    if (!order) {
      // Not a package order — other plugins (Hotel) may own this Razorpay order.
      const handled = await hooks.collect('razorpay.webhook', { event: evt.event, rpOrderId, payment });
      return handled.some(Boolean) ? { ok: true } : { ignored: true };
    }
    if (['payment.captured', 'order.paid'].includes(evt.event)) {
      if (['cancelled', 'failed'].includes(order.status)) {
        await addNote(order, `Razorpay reports payment ${payment?.id || ''} captured after the order was ${order.status}. Review it.`);
        await sendAdminEmail(order, 'late-payment');
      } else {
        await markPaid(order, { transactionId: payment?.id, note: `Razorpay webhook: ${evt.event}.` });
      }
    } else if (evt.event === 'payment.failed') {
      await addNote(order, `Razorpay payment failed: ${clean(payment?.error_description || payment?.error_reason || 'unknown reason', 300)}.`);
    }
    return { ok: true };
  }

  /** WooCommerce "Hold stock": cancel unpaid online orders after N minutes. */
  async function cancelUnpaid() {
    const minutes = Number(cfg().holdStockMinutes) || 0;
    if (!minutes) return 0;
    const stale = await WcOrder.findAll({ where: { status: 'pending', createdAt: { [Op.lt]: new Date(Date.now() - minutes * 60_000) } }, limit: 200 });
    for (const o of stale) await setStatus(o, 'cancelled', { note: 'Unpaid order cancelled — time limit reached.', notify: false });
    return stale.length;
  }

  // ── Emails ──────────────────────────────────────────────────────────────────
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  async function orderTable(order) {
    const items = await orderItems(order);
    // Each line also as "Price ₹x + GST ₹y" (TCS on top for international packages).
    const tl = taxSettings().label;
    const splitOf = (it) => { const tcs = toMinor(it.meta?.tcs || 0); const tax = toMinor(it.tax); return tax ? `Price ${money(toMinor(it.total) - tax - tcs, order.currency)} + ${tl} ${money(tax, order.currency)}${tcs ? ` + ${taxSettings().tcs.label} ${money(tcs, order.currency)}` : ''}` : ''; };
    const rows = items.map((it) => `<tr><td>${esc(it.name)}${it.travelDate ? `<br><small>Travel date: ${esc(it.travelDate)}</small>` : ''}</td><td align="center">${it.quantity}</td><td align="right">${esc(money(toMinor(it.total), order.currency))}${splitOf(it) ? `<br><small>${esc(splitOf(it))}</small>` : ''}</td></tr>`).join('');
    const text = items.map((it) => `- ${it.name}${it.travelDate ? ` (${it.travelDate})` : ''} × ${it.quantity}: ${money(toMinor(it.total), order.currency)}${splitOf(it) ? ` (${splitOf(it)})` : ''}`).join('\n');
    const sh = presentTotals(orderTotalsMinor(order));
    const totals = `Subtotal${sh.taxIncluded ? ` (before ${taxSettings().label})` : ''}: ${money(sh.subtotal, order.currency)}${sh.discount ? `\nDiscount: −${money(sh.discount, order.currency)}` : ''}${sh.tax ? `\n${taxSettings().label}: ${money(sh.tax, order.currency)}` : ''}${Number(order.tcsTotal) ? `\n${taxSettings().tcs.label} (international): ${money(toMinor(order.tcsTotal), order.currency)}` : ''}\nTotal: ${money(toMinor(order.total), order.currency)}${order.schedule && order.paymentPlan === 'installments' && api.payments ? `\n\nPayment plan:\n${api.payments.state(order).entries.map((x) => `${x.label} — ${x.dueDate}: ${money(toMinor(x.amount), order.currency)}${x.state === 'paid' ? ' (paid)' : ''}`).join('\n')}` : ''}`;
    return {
      html: `<table width="100%" cellpadding="6" style="border-collapse:collapse;border:1px solid #e5e7eb"><tr style="background:#f8fafc"><th align="left">Package</th><th>Travellers</th><th align="right">Total</th></tr>${rows}</table><p>${esc(totals).replace(/\n/g, '<br>')}</p>`,
      text: `${text}\n\n${totals}`,
    };
  }

  const SUBJECTS = {
    received: (o) => `Your booking ${o.number} has been received`,
    processing: (o) => `Your booking ${o.number} is confirmed`,
    completed: (o) => `Your trip ${o.number} is complete — thank you!`,
    cancelled: (o) => `Your booking ${o.number} has been cancelled`,
    refunded: (o) => `Your booking ${o.number} has been refunded`,
  };
  const INTROS = {
    received: 'Thank you for your booking. It is on hold until we receive your payment.',
    processing: 'Your payment has been received and your booking is confirmed. We will be in touch with your travel details.',
    completed: 'Your trip is complete. We hope you had a wonderful time!',
    cancelled: 'Your booking has been cancelled. If you have any questions, reply to this email.',
    refunded: 'Your booking has been refunded. The amount should reach you within a few working days.',
  };

  async function sendCustomerEmail(order, kind) {
    if (cfg().sendEmails === false || !SUBJECTS[kind] || !order.customerEmail) return; // no email given — nothing to send
    try {
      const table = await orderTable(order);
      const extra = kind === 'received' && order.paymentMethod ? offlineInstructions(order.paymentMethod) : null;
      const bank = extra?.bank && Object.values(extra.bank).some(Boolean) ? `\n\nBank details:\n${Object.entries(extra.bank).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n')}` : '';
      const store = cfg().storeName || config.brand?.name || config.appName;
      await mailService.send({
        to: order.customerEmail,
        subject: `${store} — ${SUBJECTS[kind](order)}`,
        text: `Hi ${order.billing?.firstName || ''},\n\n${INTROS[kind]}${extra ? `\n\n${extra.instructions}${bank}` : ''}\n\nOrder ${order.number}\n${table.text}\n\n${store}`,
        html: `<p>Hi ${esc(order.billing?.firstName || '')},</p><p>${esc(INTROS[kind])}</p>${extra ? `<p>${esc(extra.instructions)}</p>${bank ? `<p>${esc(bank).replace(/\n/g, '<br>')}</p>` : ''}` : ''}<h3>Order ${esc(order.number)}</h3>${table.html}<p>${esc(store)}</p>`,
      });
    } catch (err) {
      console.error(`[woocommerce] email (${kind}) failed:`, err.message);
    }
  }

  async function sendAdminEmail(order, kind) {
    const to = cfg().adminEmail || config.mail?.adminEmail;
    if (cfg().sendEmails === false || !to) return;
    try {
      const table = await orderTable(order);
      const subject = { new: `[New order] ${order.number} — ${money(toMinor(order.total), order.currency)}`, cancelled: `[Cancelled] Order ${order.number}`, 'late-payment': `[Check] Payment after cancellation — order ${order.number}` }[kind];
      const url = `${config.appUrl}/admin/plugins/woocommerce/orders/${order.id}`;
      await mailService.send({ to, subject, text: `${subject}\n\nCustomer: ${order.customerName} <${order.customerEmail}> ${order.customerPhone || ''}\nPayment: ${order.paymentMethodTitle}\nStatus: ${ORDER_STATUSES[order.status]}\n\n${table.text}\n\n${url}`, html: `<p><strong>${esc(subject)}</strong></p><p>Customer: ${esc(order.customerName)} &lt;${esc(order.customerEmail)}&gt; ${esc(order.customerPhone || '')}<br>Payment: ${esc(order.paymentMethodTitle)}<br>Status: ${esc(ORDER_STATUSES[order.status])}</p>${table.html}<p><a href="${esc(url)}">Open the order</a></p>` });
    } catch (err) {
      console.error('[woocommerce] admin email failed:', err.message);
    }
  }

  // ── Reports & customers ─────────────────────────────────────────────────────
  async function report({ from, to }) {
    const orders = await WcOrder.findAll({ where: { status: { [Op.in]: SALES_STATUSES }, createdAt: { [Op.gte]: from, [Op.lt]: to } }, order: [['createdAt', 'ASC']] });
    const ids = orders.map((o) => o.id);
    const items = ids.length ? await WcOrderItem.findAll({ where: { orderId: ids } }) : [];
    const sum = (list, f) => list.reduce((t, x) => t + toMinor(x[f] || 0), 0);
    const gross = sum(orders, 'total');
    const refunds = sum(orders, 'refundedTotal');
    const days = new Map();
    for (let d = new Date(from); d < to; d.setDate(d.getDate() + 1)) days.set(todayStr(d), { date: todayStr(d), total: 0, orders: 0 });
    for (const o of orders) { const k = todayStr(new Date(o.createdAt)); const day = days.get(k); if (day) { day.total += toMinor(o.total); day.orders += 1; } }
    const top = new Map();
    for (const it of items) {
      const k = `${it.contentTypeUid}:${it.entryId}`;
      const t = top.get(k) || { uid: it.contentTypeUid, id: it.entryId, name: it.name, travellers: 0, total: 0, orders: new Set() };
      t.travellers += it.quantity; t.total += toMinor(it.total); t.orders.add(it.orderId); top.set(k, t);
    }
    const coupons = new Map();
    for (const o of orders) for (const c of o.couponLines || []) { const x = coupons.get(c.code) || { code: c.code, uses: 0, discount: 0 }; x.uses += 1; x.discount += toMinor(c.discount); coupons.set(c.code, x); }
    return {
      gross, refunds, net: gross - refunds, tax: sum(orders, 'taxTotal'), discount: sum(orders, 'discountTotal'),
      orders: orders.length, travellers: items.reduce((t, i) => t + i.quantity, 0), average: orders.length ? Math.round(gross / orders.length) : 0,
      series: [...days.values()],
      topPackages: [...top.values()].map((t) => ({ ...t, orders: t.orders.size })).sort((a, b) => b.total - a.total).slice(0, 10),
      coupons: [...coupons.values()].sort((a, b) => b.discount - a.discount),
      byMethod: Object.entries(orders.reduce((m, o) => { const k = o.paymentMethodTitle || 'Free'; m[k] = (m[k] || 0) + toMinor(o.total); return m; }, {})).map(([title, total]) => ({ title, total })),
    };
  }

  // ── Customers ───────────────────────────────────────────────────────────────
  const normEmail = (v) => clean(v, 190).toLowerCase();
  const customerName = (c) => [c.firstName, c.lastName].filter(Boolean).join(' ') || null;
  const ADDRESS_KEYS = ['address1', 'address2', 'city', 'state', 'postcode', 'country'];

  /** Order totals per customer email: { orders, spent (paise), lastOrder, firstOrder }. */
  /** Order stats per customer (linked orders, plus orders with the customer's email when it has one) → Map(customerId → stats). */
  async function statsForCustomers(list) {
    const out = new Map(list.map((c) => [c.id, { orders: 0, spent: 0, lastOrder: null, firstOrder: null }]));
    if (!list.length) return out;
    const byEmail = new Map(list.filter((c) => c.email).map((c) => [String(c.email).toLowerCase(), c.id]));
    const or = [{ customerId: { [Op.in]: list.map((c) => c.id) } }];
    if (byEmail.size) or.push({ customerEmail: { [Op.in]: [...byEmail.keys()] } });
    const rows = await WcOrder.findAll({ where: { [Op.or]: or }, attributes: ['id', 'customerId', 'customerEmail', 'status', 'total', 'refundedTotal', 'createdAt'], raw: true });
    for (const r of rows) {
      const id = out.has(r.customerId) ? r.customerId : byEmail.get(String(r.customerEmail || '').toLowerCase());
      const st = out.get(id);
      if (!st) continue;
      st.orders += 1;
      if (SALES_STATUSES.includes(r.status)) st.spent += toMinor(r.total) - toMinor(r.refundedTotal || 0);
      if (!st.lastOrder || new Date(r.createdAt) > new Date(st.lastOrder)) st.lastOrder = r.createdAt;
      if (!st.firstOrder || new Date(r.createdAt) < new Date(st.firstOrder)) st.firstOrder = r.createdAt;
    }
    return out;
  }

  async function customerStats(emails) {
    const list = [...new Set((emails || []).filter(Boolean).map((e) => String(e).toLowerCase()))];
    const map = new Map(list.map((e) => [e, { orders: 0, spent: 0, lastOrder: null, firstOrder: null }]));
    if (!list.length) return map;
    const rows = await WcOrder.findAll({ where: { customerEmail: { [Op.in]: list } }, attributes: ['customerEmail', 'status', 'total', 'refundedTotal', 'createdAt'], raw: true });
    for (const r of rows) {
      const st = map.get(String(r.customerEmail).toLowerCase());
      if (!st) continue;
      st.orders += 1;
      if (SALES_STATUSES.includes(r.status)) st.spent += toMinor(r.total) - toMinor(r.refundedTotal || 0);
      if (!st.lastOrder || new Date(r.createdAt) > new Date(st.lastOrder)) st.lastOrder = r.createdAt;
      if (!st.firstOrder || new Date(r.createdAt) < new Date(st.firstOrder)) st.firstOrder = r.createdAt;
    }
    return map;
  }

  /** Customers list (search, Trash, sort) with order stats. */
  /** ids: only these customers (one section's customers); null = all. */
  async function customers({ q = '', page = 1, pageSize = 25, trashed = false, sort = 'recent', ids = null } = {}) {
    const where = {};
    if (Array.isArray(ids)) where.id = { [Op.in]: ids.length ? ids : [0] };
    const s = clean(q, 100);
    const digits = s.replace(/\D/g, '');
    if (s) where[Op.or] = [{ email: { [Op.like]: `%${s.toLowerCase()}%` } }, { firstName: { [Op.like]: `%${s}%` } }, { lastName: { [Op.like]: `%${s}%` } }, { phone: { [Op.like]: `%${s}%` } }, { company: { [Op.like]: `%${s}%` } },
      ...(digits.length >= 4 ? [{ phoneE164: { [Op.like]: `%${digits}%` } }, { whatsapp: { [Op.like]: `%${s}%` } }] : [])];
    if (trashed) where.deletedAt = { [Op.ne]: null };
    const size = Math.min(100, Math.max(1, pageSize));
    const p = Math.max(1, page);
    const order = sort === 'name' ? [['firstName', 'ASC']] : sort === 'oldest' ? [['createdAt', 'ASC']] : [['createdAt', 'DESC']];
    const { rows, count } = await WcCustomer.findAndCountAll({ where, order, limit: size, offset: (p - 1) * size, paranoid: !trashed });
    const stats = await statsForCustomers(rows);
    const data = rows.map((r) => {
      const c = r.get({ plain: true });
      const st = stats.get(c.id) || { orders: 0, spent: 0, lastOrder: null };
      return { ...c, name: customerName(c), orders: st.orders, spent: st.spent, lastOrder: st.lastOrder };
    });
    return { data, pagination: { page: p, pageSize: size, total: count, pageCount: Math.ceil(count / size) } };
  }

  async function getCustomer(id, { trashed = false } = {}) {
    const c = await WcCustomer.findByPk(id, { paranoid: !trashed });
    if (!c) throw notFound('Customer');
    return c;
  }

  /** Validate customer form input. */
  function customerInput(body = {}) {
    const errors = {};
    const billing = Object.fromEntries(ADDRESS_KEYS.map((k) => [k, clean(body[k] ?? body.billing?.[k], k === 'country' ? 2 : 200) || null]));
    if (billing.country) billing.country = billing.country.toUpperCase();
    // Phone required, email optional, WhatsApp: same number or another one (optional).
    const ct = contactInput(body);
    Object.assign(errors, ct.errors);
    const values = {
      email: ct.values.email,
      firstName: clean(body.firstName, 100) || null,
      lastName: clean(body.lastName, 100) || null,
      phone: ct.values.phone, phoneE164: ct.values.phoneE164, whatsappSame: ct.values.whatsappSame, whatsapp: ct.values.whatsapp,
      company: clean(body.company, 150) || null,
      notes: clean(body.notes, 5000) || null,
      billing,
    };
    if (api.messages) {
      // Admin rules (Store → Validation → Customers); the phone / email format checks above stay.
      if (errors.phone === 'Enter the mobile / phone number.') errors.phone = api.messages.text('contact.phoneRequired');
      Object.assign(errors, api.messages.check('customer', { ...values, firstName: values.firstName, phone: values.phone, postcode: billing?.postcode }, { existing: errors, keyOf: (k) => (k === 'postcode' ? 'billing.postcode' : k) }));
    } else if (!values.firstName) errors.firstName = 'Enter the first name.';
    return { values, errors };
  }

  /** Create (id = null) or update a customer. Email must be unique among customers (Trash included). */
  async function saveCustomer(id, body, actor = null) {
    const { values, errors } = customerInput(body);
    if (!errors.email && values.email) {
      const dup = await WcCustomer.findOne({ where: { email: values.email }, paranoid: false });
      if (dup && Number(dup.id) !== Number(id)) errors.email = dup.deletedAt ? 'A customer with this email is in the Trash — restore it instead.' : 'A customer with this email already exists.';
    }
    if (!errors.phone && values.phoneE164) {
      const dup = await WcCustomer.findOne({ where: { phoneE164: values.phoneE164 }, paranoid: false });
      if (dup && Number(dup.id) !== Number(id)) errors.phone = dup.deletedAt ? 'A customer with this phone number is in the Trash — restore it instead.' : `A customer with this phone number already exists (${customerName(dup) || dup.email || dup.phone}).`;
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    if (!id) {
      const c = await WcCustomer.create({ ...values, source: 'manual', createdById: actor?.id || null, updatedById: actor?.id || null });
      await audit({ action: 'customer.create', user: actor, entityType: 'wc-customer', entityId: c.id, entityLabel: c.email || c.phone, after: values });
      return c;
    }
    const c = await getCustomer(id);
    const before = c.get({ plain: true });
    const oldEmail = before.email;
    await c.update({ ...values, updatedById: actor?.id || null });
    // Keep the customer's orders linked when the email changes.
    if (oldEmail && oldEmail !== values.email) await WcOrder.update({ customerId: c.id }, { where: { customerEmail: oldEmail }, paranoid: false });
    await audit({ action: 'customer.update', user: actor, entityType: 'wc-customer', entityId: c.id, entityLabel: c.email || c.phone, before: Object.fromEntries(Object.keys(values).map((k) => [k, before[k]])), after: values });
    return c;
  }

  async function trashCustomer(id, actor = null) {
    const c = await getCustomer(id);
    await c.update({ deletedById: actor?.id || null });
    await c.destroy();
    await audit({ action: 'customer.trash', user: actor, entityType: 'wc-customer', entityId: c.id, entityLabel: c.email });
    return c;
  }
  async function restoreCustomer(id, actor = null) {
    const c = await getCustomer(id, { trashed: true });
    if (!c.deletedAt) return c;
    await c.restore();
    await c.update({ deletedById: null });
    await audit({ action: 'customer.restore', user: actor, entityType: 'wc-customer', entityId: c.id, entityLabel: c.email });
    return c;
  }

  /** Find a customer by email or create one (checkout / manual orders). Restores nothing; returns null for invalid emails. */
  /**
   * Find the customer by email (when given) or phone number, or create one (checkout, manual orders, hotel bookings).
   * A found customer gets a missing phone / email / WhatsApp filled in. Returns null when there is neither a valid email nor phone.
   */
  async function ensureCustomer({ email, billing = {}, phone = null, whatsappSame, whatsapp }, { source = 'checkout', actor = null } = {}) {
    const e = normEmail(email);
    const em = EMAIL_RE.test(e) ? e : '';
    const ct = contactInput({ email: em, phone: phone || billing.phone, whatsappSame: whatsappSame ?? billing.whatsappSame, whatsapp: whatsapp ?? billing.whatsapp }, { phoneRequired: false });
    if (!em && !ct.values.phoneE164) return null;
    let found = em ? await WcCustomer.findOne({ where: { email: em }, paranoid: false }) : null;
    if (!found && ct.values.phoneE164) found = await WcCustomer.findOne({ where: { phoneE164: ct.values.phoneE164 }, paranoid: false });
    if (!found && ct.values.phone) found = await WcCustomer.findOne({ where: { phone: ct.values.phone }, paranoid: false }); // saved before numbers were normalised
    if (found) {
      const patch = {};
      if (!found.email && em && !(await WcCustomer.findOne({ where: { email: em }, paranoid: false }))) patch.email = em;
      if (!found.phoneE164 && ct.values.phoneE164) Object.assign(patch, { phone: ct.values.phone, phoneE164: ct.values.phoneE164 });
      if (ct.values.whatsappSame === false && ct.values.whatsapp && !found.whatsapp) Object.assign(patch, { whatsappSame: false, whatsapp: ct.values.whatsapp });
      if (Object.keys(patch).length) await found.update(patch);
      return found;
    }
    return WcCustomer.create({
      email: em, firstName: clean(billing.firstName, 100) || null, lastName: clean(billing.lastName, 100) || null,
      phone: ct.values.phone || clean(phone || billing.phone, 40) || null, phoneE164: ct.values.phoneE164, whatsappSame: ct.values.whatsappSame, whatsapp: ct.values.whatsapp,
      billing: Object.fromEntries(ADDRESS_KEYS.map((k) => [k, clean(billing[k], 200) || null])), source, createdById: actor?.id || null,
    });
  }

  /** One-time: create customer records for everyone who already ordered. */
  async function importCustomersFromOrders() {
    const rows = await WcOrder.findAll({ attributes: ['id', 'customerEmail', 'customerPhone', 'billing', 'customerId'], order: [['createdAt', 'DESC']], paranoid: false });
    let created = 0;
    for (const o of rows) {
      const before = o.customerEmail ? await WcCustomer.count({ where: { email: normEmail(o.customerEmail) }, paranoid: false }) : 1;
      const c = await ensureCustomer({ email: o.customerEmail, billing: o.billing || {}, phone: o.customerPhone }, { source: 'import' });
      if (!before && c) created += 1;
      if (c && !o.customerId) await WcOrder.update({ customerId: c.id }, { where: { id: o.id }, paranoid: false });
    }
    return created;
  }

  // ── Manual orders (admin) ───────────────────────────────────────────────────
  /** Package choices for the manual order form. */
  async function packageChoices() {
    const out = [];
    for (const uid of packageTypes()) {
      const schema = registry.getSchema(uid);
      const list = await entryService.findMany(uid, { pageSize: 200, sort: 'updatedAt:desc' }, { includePrivate: true });
      const metas = await metasFor(uid, list.data.map((e) => e.id));
      const rate = taxRate('standard', uid);
      const inclusive = isInclusive(uid);
      const rules = await pricing.loadRules();
      for (const e of list.data) {
        const meta = metas.get(e.id) || metaDefaults(uid, e.id);
        const today = todayStr();
        const fixed = bookingStyle(uid) === 'fixed-dates';
        meta.priceRules = rules;
        if (fixed || meta.seatsPerDate) meta.seatsTaken = await seatsTaken(uid, e.id);
        const r = meta.taxClass === 'zero' ? 0 : rate;
        const gross = (unit) => (unit === null || unit === undefined ? null : fromMinor(taxOn(unit, r, inclusive).gross));
        // Price now = the running sale, else the Regular price (Group Package: of each travel date).
        const dates = fixed ? departures(meta, today).map((d) => ({
          date: d.date, price: d.price === null ? null : fromMinor(d.price), gross: gross(d.price), onSale: d.onSale,
          minPersons: d.minPersons, maxPersons: d.maxPersons, seats: d.seats, seatsLeft: d.seatsLeft, soldOut: d.soldOut,
          beforeOffer: d.beforeOffer === null || d.beforeOffer === undefined ? null : fromMinor(d.beforeOffer), festival: d.festival?.name || null,
          offer: d.offer ? { name: d.offer.name, minPersons: d.offer.minPersons } : null,
        })) : [];
        // Personal Package: the festival prices & live offer that may apply, so the form can preview the price of the date picked.
        const own = fixed ? [] : rules.filter((r) => pricing.covers(r, uid, e.id));
        const festivals = own.filter((r) => r.kind === 'festival').map((r) => ({ name: r.name, stayFrom: r.stayFrom, stayTo: r.stayTo, weekdays: r.weekdays || [], mode: r.mode, value: Number(r.value), priority: r.priority }));
        const lo = fixed ? null : pricing.liveOffer(rules, uid, e.id, null);
        const liveOffer = lo ? { name: lo.rule.name, mode: lo.slot.mode, value: Number(lo.slot.value), minPersons: lo.rule.minPersons || 1, stayFrom: lo.rule.stayFrom, stayTo: lo.rule.stayTo } : null;
        const base = boxPrice(meta, today);
        const open = dates.filter((d) => !d.soldOut && d.price !== null);
        const shown = fixed ? (open.length ? Math.min(...open.map((d) => d.gross)) : null) : gross(base.unit);
        const name = labelOf(schema, e, e.id);
        out.push({
          uid, id: e.id, type: schema.displayName, name, status: e.status || null, fixed, dates, overbookSeats: meta.overbookSeats || 0,
          // Dropdown name: "Package Name (Price INR 23,808.57 + GST INR 1,190.43)" — the Regular price per person, GST shown separately (the order itself charges sale-or-regular + tax).
          label: `${name} (${meta.regularPrice === null || meta.regularPrice === undefined || meta.regularPrice === '' ? 'no regular price' : splitText(splitPrice(toMinor(meta.regularPrice), r, inclusive), (m) => inr(fromMinor(m)), taxSettings().label)})`, fromGross: shown, taxLabel: taxSettings().label,
          price: base.unit === null ? null : fromMinor(base.unit), gross: gross(base.unit), onSale: base.onSale, regularPrice: meta.regularPrice === null ? null : Number(meta.regularPrice),
          taxRate: r, inclusive, minPersons: meta.minPersons || 1, maxPersons: meta.maxPersons || null, seatsPerDate: meta.seatsPerDate ?? null, festivals, liveOffer,
          variants: activeVariants(meta).map((v) => ({ key: v.key, name: v.name, extra: fromMinor(variantExtra(meta, v)), price: v.price, isDefault: v.isDefault })),
        });
      }
    }
    return out;
  }

  /** Backend user's price change on a manual order line → { unit } or { error }. */
  function applyAdjust(unit, mode, value) {
    if (!mode) return { unit };
    if (value === null || !Number.isFinite(value) || value < 0) return { error: 'enter the increase / decrease value.' };
    const pct = mode.endsWith('_pct');
    if (pct && mode.startsWith('dec') && value > 100) return { error: 'a decrease can be at most 100%.' };
    if (pct && value > 500) return { error: 'an increase can be at most 500%.' };
    const delta = pct ? Math.round((unit * value) / 100) : toMinor(value);
    if (mode.startsWith('dec') && delta > unit) return { error: `the decrease (${money(delta)}) is more than the price (${money(unit)}).` };
    return { unit: mode.startsWith('inc') ? unit + delta : unit - delta };
  }

  /**
   * Create an order by hand. input = {
   *   customerId? | billing{firstName,lastName,email,phone,address1…}, lines[{ type, id, travelDate, quantity, unitPrice? }],
   *   discount?, status, paymentMethod, transactionId?, customerNote?, privateNote?, travellers?[{name,age}], notifyCustomer?
   * }
   */
  async function createManualOrder(input = {}, actor = null) {
    const errors = {};
    const today = todayStr();
    // Customer & billing
    let customer = null;
    if (input.customerId) {
      customer = await WcCustomer.findByPk(input.customerId);
      if (!customer) errors.customerId = 'Choose an existing customer.';
    }
    const b = input.billing || {};
    const billing = {
      firstName: clean(b.firstName ?? customer?.firstName, 100), lastName: clean(b.lastName ?? customer?.lastName, 100),
      email: normEmail(b.email ?? customer?.email), phone: clean(b.phone ?? customer?.phone, 40),
      ...Object.fromEntries(ADDRESS_KEYS.map((k) => [k, clean(b[k] ?? customer?.billing?.[k], 200)])),
    };
    if (!billing.firstName) errors['billing.firstName'] = 'Enter the customer’s first name.';
    {
      const ct = contactInput({ email: billing.email, phone: billing.phone, whatsappSame: b.whatsappSame ?? customer?.whatsappSame, whatsapp: b.whatsapp ?? customer?.whatsapp }, { keys: { email: 'billing.email', phone: 'billing.phone', whatsapp: 'billing.whatsapp' } });
      Object.assign(errors, ct.errors);
      Object.assign(billing, { email: ct.values.email, phone: ct.values.phone || billing.phone, whatsappSame: ct.values.whatsappSame, whatsapp: ct.values.whatsapp });
    }
    // Lines
    const lines = [];
    // Keep each line's position in the form (empty rows are skipped but keep their numbers).
    const rawLines = (Array.isArray(input.lines) ? input.lines : []).slice(0, 50).map((l, i) => ({ ...(l || {}), _i: i })).filter((l) => l.type || l.id);
    // Sold from an allotment (Inventory → Allotments → "Book from this allotment").
    let allot = null;
    if (input.allotmentId) {
      allot = WcAllotment ? await WcAllotment.findByPk(Number(input.allotmentId)) : null;
      if (!allot || allot.status !== 'active' || allot.subjectType === 'hotel-room') errors.allotmentId = 'This allotment is not active.';
      else if (!rawLines.some((l) => l.type === allot.subjectType && Number(l.id) === allot.subjectId && l.travelDate === allot.dateFrom)) errors.allotmentId = 'Add a line for the allotment’s package and travel date.';
      else if (!allotmentHolds(allot, allot.dateFrom)) errors.allotmentId = 'This allotment has been released.';
    }
    if (!rawLines.length) errors.lines = 'Add at least one package.';
    rawLines.forEach((l) => {
      lines.push({
        i: l._i, uid: clean(l.type, 60), id: Number(l.id), travelDate: clean(l.travelDate, 10) || null, quantity: Number(l.quantity), variantWanted: clean(l.variant, 60) || null,
        unitPrice: l.unitPrice === '' || l.unitPrice === undefined || l.unitPrice === null ? null : Number(l.unitPrice), // (API only — the form uses an adjustment)
        adjustMode: ADJUST_MODES[l.adjustMode] ? l.adjustMode : '', adjustValue: l.adjustValue === '' || l.adjustValue === undefined || l.adjustValue === null ? null : Number(l.adjustValue),
      });
    });
    for (const l of lines) {
      const k = `lines.${l.i}`;
      if (!isPackageType(l.uid)) { errors[`${k}.id`] = `Line ${l.i + 1}: choose a package.`; continue; }
      const t = registry.get(l.uid);
      const row = l.id ? await t.model.findByPk(l.id) : null;
      if (!row) { errors[`${k}.id`] = `Line ${l.i + 1}: choose a package.`; continue; }
      const raw = await entryService.getRaw(l.uid, l.id);
      const meta = await getMeta(l.uid, l.id);
      l.name = labelOf(t.schema, { ...(raw?.data || {}), id: l.id }, l.id);
      l.sku = meta.sku || null;
      l.taxClass = meta.taxClass || 'standard';
      l.tripScope = meta.tripScope || 'national';
      {
        const pv = pickVariant(meta, l.variantWanted);
        if (pv.error) errors[`${k}.variant`] = `Line ${l.i + 1}: ${pv.error}`;
        l.variant = pv.variant ? { key: pv.variant.key, name: pv.variant.name, price: pv.variant.price, hotelCategory: pv.variant.hotelCategory } : null;
        l.variantExtra = pv.variant ? variantExtra(meta, pv.variant) : 0;
      }
      // Inside the online booking window: the team may still book (noted on the order).
      if (l.travelDate && l.travelDate < addDaysStr(today, cutoffDays(l.uid))) l.lateBooking = cutoffDays(l.uid);
      const dateRow = bookingStyle(l.uid) === 'fixed-dates' ? (meta.travelDates || []).find((x) => x.date === l.travelDate) : null;
      const persons = personsFor(meta, dateRow);
      if (!Number.isInteger(l.quantity) || l.quantity < 1) errors[`${k}.quantity`] = `Line ${l.i + 1}: enter the number of persons.`;
      else if (l.quantity < persons.min) errors[`${k}.quantity`] = `Line ${l.i + 1}: minimum ${persons.min} persons for ${l.name}${dateRow ? ` on ${l.travelDate}` : ''}.`;
      else if (persons.max && l.quantity > persons.max) errors[`${k}.quantity`] = `Line ${l.i + 1}: maximum ${persons.max} persons for ${l.name}${dateRow ? ` on ${l.travelDate}` : ''}.`;
      const cap0 = l.travelDate ? seatsCap(meta, l.travelDate) : null;
      const cap = cap0 == null ? null : cap0 + (Number(meta.overbookSeats) || 0); // the team may overbook up to the limit
      if (allot && allot.subjectType === l.uid && allot.subjectId === l.id && allot.dateFrom === l.travelDate) l.allotmentId = allot.id;
      if (cap != null && Number.isInteger(l.quantity)) {
        const taken = await seatsTaken(l.uid, l.id, { allotmentId: l.allotmentId || null });
        const sameDate = lines.filter((x) => x !== l && x.uid === l.uid && x.id === l.id && x.travelDate === l.travelDate && lines.indexOf(x) < lines.indexOf(l)).reduce((t, x) => t + (x.quantity || 0), 0);
        const left = Math.max(0, cap - (taken.get(l.travelDate) || 0) - sameDate);
        if (l.quantity > left) errors[`${k}.quantity`] = `Line ${l.i + 1}: only ${left} seat${left === 1 ? '' : 's'} left on ${l.travelDate} for ${l.name}.`;
      }
      if (bookingStyle(l.uid) === 'fixed-dates') {
        const dates = (meta.travelDates || []).map((x) => x.date);
        if (!l.travelDate) errors[`${k}.travelDate`] = `Line ${l.i + 1}: choose one of the travel dates of ${l.name}.`;
        else if (!dates.includes(l.travelDate)) errors[`${k}.travelDate`] = `Line ${l.i + 1}: ${l.travelDate} is not a travel date of ${l.name}.`;
      } else if (!/^\d{4}-\d{2}-\d{2}$/.test(l.travelDate || '')) errors[`${k}.travelDate`] = `Line ${l.i + 1}: enter the travel date.`;
      // Price per person: today's price for that date (sale, festival or offer, else Regular), then the backend
      // user's increase / decrease (by % or fixed ₹). Tax is added afterwards.
      let unit = null;
      if (l.unitPrice !== null && !l.adjustMode) {
        if (!Number.isFinite(l.unitPrice) || l.unitPrice < 0) errors[`${k}.unitPrice`] = `Line ${l.i + 1}: enter a valid price.`;
        else unit = toMinor(l.unitPrice);
      } else {
        const p = await unitPriceNow(l.uid, l.id, meta, l.travelDate, { today, quantity: Number.isInteger(l.quantity) ? l.quantity : null });
        unit = p.unit === null ? null : Math.max(0, p.unit + (l.variantExtra || 0)); // the variant's difference, before the team's change
        l.basePrice = p;
        if (unit === null) errors[`${k}.id`] = `Line ${l.i + 1}: ${l.name} has no regular price yet — set it in its Package data box.`;
        else if (l.adjustMode) {
          const a = applyAdjust(unit, l.adjustMode, l.adjustValue);
          if (a.error) errors[`${k}.adjustValue`] = `Line ${l.i + 1}: ${a.error}`;
          else { l.adjusted = { mode: l.adjustMode, value: l.adjustValue, from: fromMinor(unit), to: fromMinor(a.unit) }; unit = a.unit; }
        }
      }
      l.unit = unit;
      l.regular = toMinor(meta.regularPrice) === null ? null : Math.max(0, toMinor(meta.regularPrice) + (l.variantExtra || 0));
    }
    const discountIn = input.discount === '' || input.discount === undefined || input.discount === null ? 0 : Number(input.discount);
    if (!Number.isFinite(discountIn) || discountIn < 0) errors.discount = 'Enter a valid discount.';
    const status = MANUAL_ORDER_STATUSES.includes(input.status) ? input.status : 'on-hold';
    const method = MANUAL_PAYMENT_METHODS[input.paymentMethod] ? input.paymentMethod : null;
    if (!method && ['processing', 'completed'].includes(status)) errors.paymentMethod = 'Choose how the customer paid.';
    const received = blank(input.amountReceived) ? 0 : Number(input.amountReceived);
    if (!Number.isFinite(received) || received < 0) errors.amountReceived = 'Enter the amount received.';
    else if (received > 0 && !method) errors.paymentMethod = 'Choose how the customer paid (online or cash at office).';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);

    // Totals (discount spread over the lines; tax as at checkout)
    lines.forEach((l) => { l.subtotal = l.unit * l.quantity; l.discount = 0; });
    const subtotal = lines.reduce((t, l) => t + l.subtotal, 0);
    let left = Math.min(toMinor(discountIn) || 0, subtotal);
    lines.forEach((l, i) => {
      const share = i === lines.length - 1 ? left : Math.min(left, Math.round(((toMinor(discountIn) || 0) * l.subtotal) / (subtotal || 1)));
      l.discount = Math.min(l.subtotal, share); left -= l.discount;
    });
    for (const l of lines) {
      l.taxRate = taxRate(l.taxClass, l.uid);
      l.inclusive = isInclusive(l.uid);
      const t = taxOn(l.subtotal - l.discount, l.taxRate, l.inclusive);
      l.tax = t.tax;
      l.total = t.gross;
      // International package: TCS on the price (without the service tax), added on top.
      l.tcsRate = tcsFor(l.tripScope);
      l.tcs = l.tcsRate ? Math.round((t.net * l.tcsRate) / 100) : 0;
      l.total += l.tcs;
    }
    const inclusive = lines.every((l) => l.inclusive);
    const totals = { subtotal, discount: lines.reduce((t, l) => t + l.discount, 0), tax: lines.reduce((t, l) => t + l.tax, 0), tcs: lines.reduce((t, l) => t + (l.tcs || 0), 0), total: lines.reduce((t, l) => t + l.total, 0) };
    if (received > 0 && toMinor(received) > totals.total) throw new ValidationError({ amountReceived: `The order total is ${money(totals.total)} — the amount received cannot be more.` }, 'The amount received is more than the order total.');
    const plan = api.payments && totals.total > 0 ? api.payments.attachSchedule({}, lines, totals.total, { today, full: input.payInFull === true || input.payInFull === 'on' }) : {};
    const travellers = (Array.isArray(input.travellers) ? input.travellers : []).map((t) => ({ name: clean(t?.name, 120), age: t?.age === '' || t?.age === undefined ? null : Number(t.age) })).filter((t) => t.name).slice(0, 100);

    if (!customer) customer = await ensureCustomer({ email: billing.email, billing, phone: billing.phone, whatsappSame: billing.whatsappSame, whatsapp: billing.whatsapp }, { source: 'manual', actor });
    // Paid from the customer's wallet (team): checked before the order is made.
    const fromWallet = blank(input.walletAmount) ? 0 : toMinor(input.walletAmount);
    if (fromWallet > 0) {
      if (!api.wallet || !customer) throw new ValidationError({ walletAmount: 'Choose a customer to use their wallet.' }, 'Choose a customer to use their wallet.');
      if (paid) throw new ValidationError({ walletAmount: 'The order is already marked as paid in full.' }, 'The order is already marked as paid in full.');
      const u = await api.wallet.usable({ customerId: customer.id, request: fromMinor(fromWallet), totalMinor: totals.total - toMinor(received || 0), scope: 'package' });
      if (u.amount < fromWallet) throw new ValidationError({ walletAmount: `At most ${money(u.amount)} can be paid from the TripQuickly Wallet here.` }, `At most ${money(u.amount)} can be paid from the TripQuickly Wallet here.`);
    }
    const paid = ['processing', 'completed'].includes(status);
    const order = await sequelize.transaction(async (transaction) => {
      const o = await WcOrder.create({
        orderKey: `wc_order_${randomToken(12)}`, status, currency: cfg().currency || 'INR', ...plan,
        subtotal: dec(totals.subtotal), discountTotal: dec(totals.discount), taxTotal: dec(totals.tax), tcsTotal: dec(totals.tcs), total: dec(totals.total), refundedTotal: 0, pricesIncludeTax: inclusive,
        ...(paid && totals.total > 0 ? { amountPaid: dec(totals.total) } : {}),
        paymentMethod: method, paymentMethodTitle: method ? MANUAL_PAYMENT_METHODS[method] : null, transactionId: clean(input.transactionId, 120) || null,
        paidAt: paid ? new Date() : null, completedAt: status === 'completed' ? new Date() : null,
        customerEmail: billing.email, customerName: [billing.firstName, billing.lastName].filter(Boolean).join(' '), customerPhone: billing.phone || null,
        billing, travellers, customerNote: clean(input.customerNote, 2000) || null,
        couponLines: totals.discount ? [{ code: 'manual-discount', discount: fromMinor(totals.discount), type: 'manual' }] : [],
        refunds: [], createdVia: 'admin', customerId: customer?.id || null, createdById: actor?.id || null,
        stockReduced: false, couponsCounted: false,
      }, { transaction });
      o.number = `${cfg().orderPrefix ?? 'TQ-'}${1000 + o.id}`;
      await o.save({ transaction });
      for (const l of lines) {
        await WcOrderItem.create({
          orderId: o.id, contentTypeUid: l.uid, entryId: l.id, name: l.variant ? `${l.name} — ${l.variant.name}` : l.name, sku: l.sku, travelDate: l.travelDate, quantity: l.quantity, allotmentId: l.allotmentId || null,
          unitPrice: dec(l.unit), subtotal: dec(l.subtotal), discount: dec(l.discount), tax: dec(l.tax), total: dec(l.total), offerKey: l.basePrice?.offer?.key || null,
          meta: { taxClass: l.taxClass, taxRate: l.taxRate, tripScope: l.tripScope, tcsRate: l.tcsRate || 0, tcs: fromMinor(l.tcs || 0), regularPrice: fromMinor(l.regular), manualPrice: l.unitPrice !== null && !l.adjustMode, adjustment: l.adjusted || null, priceRule: l.basePrice?.rule || null, festival: l.basePrice?.festival?.name || null, offer: l.basePrice?.offer?.name || null, variant: l.variant || null },
        }, { transaction });
      }
      await assertSeats(o.id, { transaction, staff: true });
      return o;
    });
    await addNote(order, `Order created manually by ${actor?.email || 'an admin'}. Status: ${ORDER_STATUSES[status]}.`, { author: actor?.email || 'System' });
    for (const l of lines.filter((x) => x.lateBooking)) await addNote(order, `${l.name} on ${l.travelDate}: booked by the team inside the online booking window (online booking closes ${l.lateBooking} days before travel).`, { author: actor?.email || 'System' });
    // Money received: paid in full (status Processing / Completed) or a first installment.
    const mode = method === 'razorpay' ? 'razorpay' : 'cash';
    if (paid && totals.total > 0 && models.WcPayment) await models.WcPayment.create({ orderId: order.id, amount: dec(totals.total), method: mode, status: 'paid', kind: 'office', transactionId: clean(input.transactionId, 120) || null, receivedById: actor?.id || null, paidAt: new Date(), note: 'Paid in full when the order was created' });
    else if (received > 0 && api.payments) await api.payments.record(order, { amount: toMinor(received), method: mode, transactionId: clean(input.transactionId, 120) || null, receiptNo: clean(input.receiptNo, 60) || null, actor, note: 'Received when the order was created.' });
    if (fromWallet > 0) await payFromWallet(order, customer.id, fromWallet, actor);
    if (clean(input.privateNote, 5000)) await addNote(order, clean(input.privateNote, 5000), { author: actor?.email || 'System' });
    if (input.notifyCustomer) await sendCustomerEmail(order, paid ? 'processing' : 'received');
    await hooks.run('wc.orderCreated', { order, user: actor, input: { referralCode: input.referralCode || null, agentCode: input.agentCode || null } });
    await audit({ action: 'order.create', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: orderSnap(order), meta: { via: 'admin', total: order.total, lines: lines.length } });
    return order;
  }

  /** Edit an order's customer details, travellers and note. */
  async function updateOrderDetails(order, input = {}, actor = null) {
    const errors = {};
    const b = input.billing || {};
    const billing = { ...(order.billing || {}) };
    for (const k of ['firstName', 'lastName', 'phone', ...ADDRESS_KEYS]) if (b[k] !== undefined) billing[k] = clean(b[k], k === 'firstName' || k === 'lastName' ? 100 : 200);
    if (b.email !== undefined) billing.email = normEmail(b.email);
    if (b.whatsappSame !== undefined) billing.whatsappSame = b.whatsappSame;
    if (b.whatsapp !== undefined) billing.whatsapp = b.whatsapp;
    if (!billing.firstName) errors['billing.firstName'] = 'Enter the first name.';
    {
      const ct = contactInput({ email: billing.email, phone: billing.phone, whatsappSame: billing.whatsappSame, whatsapp: billing.whatsapp }, { keys: { email: 'billing.email', phone: 'billing.phone', whatsapp: 'billing.whatsapp' } });
      Object.assign(errors, ct.errors);
      Object.assign(billing, { email: ct.values.email, phone: ct.values.phone || billing.phone, whatsappSame: ct.values.whatsappSame, whatsapp: ct.values.whatsapp });
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const before = orderSnap(order);
    order.billing = billing;
    order.changed('billing', true);
    order.customerEmail = billing.email;
    order.customerName = [billing.firstName, billing.lastName].filter(Boolean).join(' ');
    order.customerPhone = billing.phone || null;
    if (input.travellers !== undefined) {
      order.travellers = (Array.isArray(input.travellers) ? input.travellers : []).map((t) => ({ name: clean(t?.name, 120), age: t?.age === '' || t?.age === undefined || t?.age === null ? null : Number(t.age) })).filter((t) => t.name).slice(0, 100);
      order.changed('travellers', true);
    }
    if (input.customerNote !== undefined) order.customerNote = clean(input.customerNote, 2000) || null;
    if (input.transactionId !== undefined) order.transactionId = clean(input.transactionId, 120) || null;
    if (before.customerEmail !== order.customerEmail) {
      const c = await ensureCustomer({ email: order.customerEmail, billing, phone: billing.phone }, { source: 'manual', actor });
      order.customerId = c?.id || null;
    }
    await order.save();
    await addNote(order, `Order details edited by ${actor?.email || 'an admin'}.`, { author: actor?.email || 'System' });
    await audit({ action: 'order.update', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, before, after: orderSnap(order) });
    return order;
  }

  async function trashOrder(order, actor = null) {
    order.deletedById = actor?.id || null;
    await order.save();
    await order.destroy();
    await audit({ action: 'order.trash', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, before: orderSnap(order) });
  }
  async function restoreOrder(id, actor = null) {
    const order = await WcOrder.findByPk(id, { paranoid: false });
    if (!order) throw notFound('Order');
    if (order.deletedAt) {
      await order.restore();
      order.deletedById = null;
      await order.save();
      await addNote(order, `Order restored from the Trash by ${actor?.email || 'an admin'}.`, { author: actor?.email || 'System' });
      await audit({ action: 'order.restore', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number });
    }
    return order;
  }


  const api = {
    shownOrderTotals: (o) => presentTotals(orderTotalsMinor(o)), // Subtotal − Discount + GST + TCS = Total (display)
    cutoffDays, money, PACKAGE_TYPES, packageTypes, packageFilters, packageIdsFor, pricingFor, tablePrices, isPackageType, bookingStyle, dynamicField, boxPrice, activeSale, getMeta, metasFor, saveMeta, departures, resolvePrice, stockStatus, packageInfo, listPackages, getPackage,
    findCoupon, couponProblem, cartFor, cartView, addItem, updateItem, removeItem, applyCoupon, removeCoupon, computeCart,
    enabledPayments, offlineInstructions, checkout, publicOrder, setStatus, markPaid, refund, addNote, verifyRazorpay, razorpayWebhook, cancelUnpaid,
    report, customers, orderItems, sendCustomerEmail, labelOf, liveEntry, normCode, metaDefaults,
    packageIdOf, packageBySlug,
    audit, orderSnap, customerStats, statsForCustomers, getCustomer, customerInput, saveCustomer, trashCustomer, restoreCustomer, ensureCustomer, importCustomersFromOrders,
    packageChoices, createManualOrder, updateOrderDetails, trashOrder, restoreOrder, priceWith, seatsTaken, personsFor, seatsCap, allotmentHolds, allotmentLeft, getMetaRaw: getMeta,
    taxSettings, taxFor, taxRate, taxOn, grossPrice, saveTaxes, isInclusive, contactInput, pricing, unitPriceNow, applyAdjust, seatsCap, inr,
    payments: null, // set by the plugin (payments.js)
    wallet: null, cancellation: null, messages: null, // set by the plugin
    payFromWallet, variantsOf, activeVariants, pickVariant, variantExtra, withVariant,
  };
  return api;
}
