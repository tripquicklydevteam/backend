/**
 * Hotel — booking engine.
 *   Inventory per room type & night (RoomDay overrides the room type total), rates per rate plan
 *   (base / weekend / date override), restrictions (min/max stay, advance window, closed to arrival /
 *   departure, stop sell), occupancy pricing (extra adult / child), GST slabs per room-night, coupons,
 *   cancellation policies, deposits, payments through WooCommerce (Razorpay, bank transfer, office)
 *   plus Pay at hotel, shared WooCommerce customers.
 * Money is computed in paise (integers) and stored as DECIMAL rupees.
 */
import { Op } from 'sequelize';
import config from '../../../config/index.js';
import { randomToken } from '../../../services/crypto.js';
import { HttpError, ValidationError, notFound } from '../../../services/errors.js';
import mailService from '../../../services/mailService.js';
import razorpay from '../razorpay.js';
import { openSecret, toMinor, fromMinor, todayStr, COUPON_TYPES } from '../service.js';
import { DEFAULT_HOTEL_SLABS, chargePercent, slabText, readSlabs } from '../cancellation.js';
import { parsePhone, checkEmail } from '../../contact-form/validate.js';
import { contactInput } from '../contact.js';
import { presentTotals, splitJson, saleFields, uniqueSales } from '../totals.js';
import taxonomyTree from '../../../services/taxonomyTree.js';
import registry from '../../../models/registry.js';
import { createPricing, ruleStatus } from './pricing.js';
import { priceStayPackages, snapshot as toExtrasSnapshot, offeredFromSnapshot, CHARGE_TYPES } from './stayPackages.js';
import {
  BOOKING_STATUSES, HOLDING_STATUSES, SOLD_STATUSES, MEAL_PLANS, AC_TYPES, PAYMENT_RULES, BED_TYPES, ROOM_CATEGORIES, SOURCES, HOTEL_STATUSES,
  HOTEL_AMENITIES, ROOM_AMENITIES, DEFAULT_CATEGORIES, LOCATION_KINDS, CATEGORY_KINDS, ROOM_VIEWS, ROOM_OPTION_LISTS,
  applyRoomOptions, optionKey, defaultRoomOptions, kindOf, uidForKind, HOTEL_UID, HOMESTAY_UID, PROPERTY_KINDS, PROPERTY_UIDS,
} from './catalog.js';

export { toMinor, fromMinor, todayStr };
const dec = (p) => fromMinor(p).toFixed(2);
const DAY = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v, max = 200) => (v === undefined || v === null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const text = (v, max = 5000) => (v === undefined || v === null ? '' : String(v).replace(/\r\n?/g, '\n').trim().slice(0, max));
const int = (v, { min = 0, max = 1e9, fallback = null } = {}) => {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
};
const bool = (v) => v === true || v === 1 || ['on', 'true', '1', 'yes'].includes(String(v ?? '').toLowerCase());
const list = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : String(v).split(/[,\n]/)).map((s) => String(s).trim()).filter(Boolean);
const ids = (v) => [...new Set(list(v).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
export const validDate = (s) => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const addDays = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
export const nightsBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / DAY);
export const nightsOf = (a, b) => Array.from({ length: Math.max(0, nightsBetween(a, b)) }, (_, i) => addDays(a, i));
const weekday = (s) => new Date(`${s}T00:00:00Z`).getUTCDay(); // 0 = Sunday
const COMBINING = new RegExp('[\\u0300-\\u036f]', 'g');
export const slugify = (s) => String(s || '').normalize('NFKD').replace(COMBINING, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'item';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (s) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

export function createHotelService(ctx, models) {
  const { HotelCategory, HotelLocation, Hotel, RoomType, RatePlan, RoomDay, HotelBooking, HotelBookingRoom, HotelReview, HotelPaymentOrder } = models;
  const { sequelize, hooks } = ctx;
  const cfg = () => ctx.config();
  /**
   * Settings for one kind of property. Homestays & Villas may override these Hotel settings (Hotel settings →
   * Homestays & Villas, saved in config.kinds['homestay-villa']); an empty value = the Hotel setting.
   */
  const KIND_SETTINGS = ['bookingPrefix', 'maxNights', 'maxRoomsPerBooking', 'bookingWindowDays', 'childFreeAge', 'holdMinutes', 'offlineHoldHours', 'autoConfirm', 'payAtHotelTitle', 'notifyEmails', 'manageBookingUrl', 'autoApproveReviews',
    'payModes', 'payAtHotel', 'partPercent', 'payLaterOnline', 'sendEmails', 'cancellation'];
  function cfgFor(uid) {
    const base = cfg();
    if (!uid || uid === HOTEL_UID) return base;
    const o = base.kinds?.[uid] || {};
    const out = { ...base };
    // A saved value wins (an empty text too, e.g. no team emails); a key never saved = the Hotel setting.
    for (const k of KIND_SETTINGS) if (Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined && o[k] !== null) out[k] = o[k];
    return out;
  }
  /** Settings of the property a booking / hotel id belongs to. */
  const cfgOfHotel = async (hotelId) => cfgFor(await pricing.uidOf(hotelId));
  /** Same, without waiting (the kind of every hotel is kept in memory from start-up). */
  const cfgOfHotelNow = (hotelId) => cfgFor(pricing.kindNow(hotelId));
  /** WooCommerce (shared customers, payments, coupons) — read at call time. */
  const wcEnabled = () => Boolean(ctx.manager?.isEnabled?.('woocommerce'));
  const wc = () => (wcEnabled() ? ctx.manager.get('woocommerce')?.ctx?.service || null : null);
  /**
   * Hotel tax rule: WooCommerce → Taxes (one page for every section) when WooCommerce is on,
   * otherwise this plugin's own GST settings. → { enabled, inclusive, mode: 'slabs'|'flat', rate, slabs, label }
   * uid: the property type — Homestays & Villas have their own section on the Taxes page.
   */
  const taxCfg = (uid = HOTEL_UID) => {
    const t = wc()?.taxFor?.(uid === HOMESTAY_UID ? HOMESTAY_UID : 'hotel');
    if (t) return t;
    const c = cfg();
    return { enabled: c.taxEnabled !== false, inclusive: Boolean(c.pricesIncludeTax), mode: 'slabs', rate: 0, slabs: c.taxSlabs, label: 'GST' };
  };
  const wcCfg = () => (ctx.manager?.getConfig ? ctx.manager.getConfig('woocommerce') || {} : {});
  const wcModels = () => ctx.manager?.get?.('woocommerce')?.models || ctx.models;
  const currency = () => wcCfg().currency || 'INR';
  const money = (p, cur = currency()) => {
    const v = fromMinor(p);
    try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, maximumFractionDigits: v % 1 ? 2 : 0 }).format(v); } catch { return `${cur} ${v.toFixed(2)}`; }
  };
  const today = () => todayStr();

  const audit = (p) => hooks.run('audit.event', { category: 'hotel', ...p, action: `hotel.${p.action}` }).catch((err) => console.error('[hotel] audit failed:', err.message));
  const pricing = createPricing({ models, audit: (p) => audit(p) });
  const bookingSnap = (b) => (b ? { number: b.number, status: b.status, paymentStatus: b.paymentStatus, checkIn: b.checkIn, checkOut: b.checkOut, total: b.total, amountPaid: b.amountPaid, refundedTotal: b.refundedTotal, customerName: b.customerName, customerEmail: b.customerEmail, customerPhone: b.customerPhone } : null);

  async function uniqueSlug(Model, base, exceptId = null) {
    const root = slugify(base);
    for (let i = 0; i < 500; i += 1) {
      const s = i ? `${root}-${i + 1}` : root;
      const hit = await Model.findOne({ where: { slug: s }, paranoid: false });
      if (!hit || hit.id === exceptId) return s;
    }
    return `${root}-${randomToken(4).toLowerCase()}`;
  }

  // ── Categories ───────────────────────────────────────────────────────────────
  async function seedCategories() {
    if (await HotelCategory.count()) return 0;
    let order = 0;
    for (const [name, kind] of DEFAULT_CATEGORIES) await HotelCategory.create({ name, slug: slugify(name), kind, sortOrder: (order += 10) });
    return DEFAULT_CATEGORIES.length;
  }
  /** Live categories (their Hotel Category entry is published and not in the Trash). */
  const categories = () => HotelCategory.findAll({ where: { active: { [Op.ne]: false } }, order: [['kind', 'ASC'], ['sortOrder', 'ASC'], ['name', 'ASC']] });
  async function saveCategory(id, body) {
    const row = id ? await HotelCategory.findByPk(id) : null;
    if (id && !row) throw notFound('Category');
    const errors = {};
    const name = clean(body.name, 80);
    if (!name) errors.name = 'Enter a name.';
    const kind = CATEGORY_KINDS[body.kind] ? body.kind : 'class';
    const sortOrder = int(body.sortOrder, { min: -9999, max: 9999, fallback: 0 });
    if (Number.isNaN(sortOrder)) errors.sortOrder = 'Whole number.';
    const dup = name ? await HotelCategory.findOne({ where: { slug: slugify(name) } }) : null;
    if (dup && dup.id !== row?.id) errors.name = 'A category with this name exists.';
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the category.');
    const values = { name, slug: slugify(name), kind, description: clean(body.description, 300) || null, sortOrder };
    return row ? row.update(values) : HotelCategory.create(values);
  }

  // ── Locations (tree) ─────────────────────────────────────────────────────────
  async function locationTree() {
    const rows = await HotelLocation.findAll({ where: { active: { [Op.ne]: false } }, order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
    const kids = new Map();
    rows.forEach((r) => { const k = r.parentId || 0; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(r); });
    const out = [];
    const walk = (pid, depth) => (kids.get(pid) || []).forEach((r) => { out.push({ row: r, depth }); walk(r.id, depth + 1); });
    walk(0, 0);
    // Orphans (parent removed) at the end
    const seen = new Set(out.map((o) => o.row.id));
    rows.filter((r) => !seen.has(r.id)).forEach((r) => out.push({ row: r, depth: 0 }));
    return out;
  }
  /** "<uid>:<entry id>" → slug of the content entry, for these tree types. */
  async function taxonomySlugs(uids) {
    const out = new Map();
    for (const uid of [...new Set(uids)]) for (const r of await taxonomyTree.rows(uid)) out.set(`${uid}:${r.id}`, r.slug);
    return out;
  }
  /** Engine category ids of a category and of every category below it (from the Hotel / Homestays & Villas Category entries). */
  async function categorySubtree(cat, cats = null) {
    const out = new Set([cat.id]);
    if (!cat.entryId) return out;
    const all = cats || (await categories());
    const sub = taxonomyTree.descendants(await taxonomyTree.rows(cat.entryUid || 'hotel-category'), cat.entryId);
    for (const c of all) if ((c.entryUid || 'hotel-category') === (cat.entryUid || 'hotel-category') && c.entryId && sub.has(c.entryId)) out.add(c.id);
    return out;
  }
  /** Engine category id → engine id of its parent category (null at the top). */
  async function categoryParents(cats = null) {
    const all = cats || (await categories());
    const out = new Map();
    const trees = new Map();
    for (const c of all) {
      const uid = c.entryUid || 'hotel-category';
      if (!trees.has(uid)) trees.set(uid, new Map((await taxonomyTree.rows(uid)).map((r) => [r.id, r.parentId])));
      const parentEntry = c.entryId ? trees.get(uid).get(c.entryId) : null;
      out.set(c.id, parentEntry ? all.find((x) => (x.entryUid || 'hotel-category') === uid && x.entryId === parentEntry)?.id ?? null : null);
    }
    return out;
  }
  async function descendantIds(id) {
    const rows = await HotelLocation.findAll({ attributes: ['id', 'parentId'] });
    const out = new Set([Number(id)]);
    let grew = true;
    while (grew) { grew = false; for (const r of rows) if (r.parentId && out.has(r.parentId) && !out.has(r.id)) { out.add(r.id); grew = true; } }
    return [...out];
  }
  async function refreshPaths() {
    const rows = await HotelLocation.findAll();
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const r of rows) {
      const names = [];
      let cur = r;
      let guard = 0;
      while (cur && guard++ < 20) { names.unshift(cur.name); cur = cur.parentId ? byId.get(cur.parentId) : null; }
      const fullPath = names.join(' › ');
      const level = names.length - 1;
      if (r.fullPath !== fullPath || r.level !== level) await r.update({ fullPath, level });
    }
  }
  async function saveLocation(id, body) {
    const row = id ? await HotelLocation.findByPk(id) : null;
    if (id && !row) throw notFound('Location');
    const errors = {};
    const name = clean(body.name, 100);
    if (!name) errors.name = 'Enter a name.';
    const parentId = body.parentId ? Number(body.parentId) : null;
    if (parentId) {
      if (!(await HotelLocation.findByPk(parentId))) errors.parentId = 'Parent not found.';
      else if (row && (await descendantIds(row.id)).includes(parentId)) errors.parentId = 'A location cannot be inside itself.';
    }
    const kind = LOCATION_KINDS[body.kind] ? body.kind : 'city';
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the location.');
    const slug = await uniqueSlug(HotelLocation, body.slug || name, row?.id);
    const values = { name, slug, parentId, kind, sortOrder: int(body.sortOrder, { min: -9999, max: 9999, fallback: 0 }) || 0 };
    const saved = row ? await row.update(values) : await HotelLocation.create(values);
    await refreshPaths();
    return saved;
  }
  async function deleteLocation(id) {
    const row = await HotelLocation.findByPk(id);
    if (!row) throw notFound('Location');
    if (await HotelLocation.count({ where: { parentId: row.id } })) throw new HttpError(409, 'Move or delete the locations inside it first.');
    if (await Hotel.count({ where: { locationId: row.id }, paranoid: false })) throw new HttpError(409, 'Hotels use this location — change them first.');
    await row.destroy();
    return row;
  }

  // ── Hotels ───────────────────────────────────────────────────────────────────
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  async function hotelInput(body, row = null) {
    const errors = {};
    const v = {};
    v.name = clean(body.name, 160);
    if (!v.name) errors.name = 'Enter the hotel name.';
    v.status = HOTEL_STATUSES[body.status] ? body.status : 'draft';
    v.starRating = body.starRating === '' || body.starRating === undefined || body.starRating === null ? null : int(body.starRating, { min: 1, max: 5 });
    if (Number.isNaN(v.starRating)) errors.starRating = 'Choose 1 to 5 stars.';
    v.categoryIds = ids(body.categoryIds);
    if (v.categoryIds.length && (await HotelCategory.count({ where: { id: v.categoryIds } })) !== v.categoryIds.length) errors.categoryIds = 'Unknown category.';
    v.locationId = body.locationId ? Number(body.locationId) : null;
    if (v.locationId && !(await HotelLocation.findByPk(v.locationId))) errors.locationId = 'Unknown location.';
    for (const [k, max] of [['address', 300], ['city', 100], ['state', 100], ['postcode', 20], ['shortDescription', 300], ['gstin', 20]]) v[k] = clean(body[k], max) || null;
    v.country = /^[A-Za-z]{2}$/.test(String(body.country || '')) ? String(body.country).toUpperCase() : 'IN';
    v.description = text(body.description, 20000) || null;
    if (v.postcode && v.country === 'IN' && !/^[1-9]\d{5}$/.test(v.postcode)) errors.postcode = 'Indian PIN codes have 6 digits.';
    if (v.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v.gstin.toUpperCase())) errors.gstin = 'Enter a valid 15-character GSTIN.'; else if (v.gstin) v.gstin = v.gstin.toUpperCase();
    for (const [k, lo, hi] of [['latitude', -90, 90], ['longitude', -180, 180]]) {
      if (body[k] === '' || body[k] === undefined || body[k] === null) v[k] = null;
      else if (!Number.isFinite(Number(body[k])) || Number(body[k]) < lo || Number(body[k]) > hi) errors[k] = `Between ${lo} and ${hi}.`;
      else v[k] = Number(Number(body[k]).toFixed(7));
    }
    if (body.phone) { const p = parsePhone(body.phone); if (p?.error) errors.phone = p.error; else v.phone = p?.display || null; } else v.phone = null;
    if (body.email) { const e = checkEmail(body.email); if (e.error) errors.email = e.error; else v.email = e.value; } else v.email = null;
    v.highlights = (Array.isArray(body.highlights) ? body.highlights : String(body.highlights || '').split('\n')).map((s) => String(s).trim().slice(0, 120)).filter(Boolean).slice(0, 12);
    v.amenities = list(body.amenities).map((s) => s.slice(0, 60)).slice(0, 80);
    v.coverImageId = body.coverImageId ? Number(body.coverImageId) || null : null;
    v.galleryIds = ids(body.galleryIds).slice(0, 60);
    for (const k of ['checkInTime', 'checkOutTime']) {
      const t = clean(body[k], 5) || (k === 'checkInTime' ? '14:00' : '11:00');
      if (!TIME_RE.test(t)) errors[k] = 'Use 24-hour time, e.g. 14:00.'; else v[k] = t;
    }
    v.childMaxAge = int(body.childMaxAge, { min: 0, max: 17, fallback: 12 });
    if (Number.isNaN(v.childMaxAge)) errors.childMaxAge = '0 to 17.';
    const pol = body.policies && typeof body.policies === 'object' ? body.policies : {};
    v.policies = {
      cancellation: text(body.policyCancellation ?? pol.cancellation, 2000) || null,
      children: text(body.policyChildren ?? pol.children, 1000) || null,
      pets: text(body.policyPets ?? pol.pets, 500) || null,
      idProof: text(body.policyIdProof ?? pol.idProof, 500) || null,
      other: text(body.policyOther ?? pol.other, 2000) || null,
      coupleFriendly: bool(body.coupleFriendly ?? pol.coupleFriendly),
      smokingAllowed: bool(body.smokingAllowed ?? pol.smokingAllowed),
      localIdAllowed: bool(body.localIdAllowed ?? pol.localIdAllowed),
    };
    v.featured = bool(body.featured);
    v.sortOrder = int(body.sortOrder, { min: -9999, max: 9999, fallback: 0 }) || 0;
    if (v.status === 'published' && row) {
      const rooms = await RoomType.count({ where: { hotelId: row.id, active: true } });
      if (!rooms) errors.status = 'Add at least one active room type with a rate plan before publishing.';
    } else if (v.status === 'published' && !row) errors.status = 'Save the hotel and add rooms first, then publish.';
    return { values: v, errors };
  }
  async function saveHotel(id, body, user) {
    const row = id ? await Hotel.findByPk(id) : null;
    if (id && !row) throw notFound('Hotel');
    const { values, errors } = await hotelInput(body, row);
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the highlighted fields.');
    values.slug = await uniqueSlug(Hotel, body.slug || values.name, row?.id);
    const before = row ? row.get({ plain: true }) : null;
    const saved = row ? await row.update(values) : await Hotel.create({ ...values, createdById: user?.id || null });
    await audit({ action: row ? 'hotel.update' : 'hotel.create', user, entityType: 'hotel', entityId: saved.id, entityLabel: saved.name, before: before && { name: before.name, status: before.status, starRating: before.starRating }, after: { name: saved.name, status: saved.status, starRating: saved.starRating } });
    return saved;
  }
  async function getHotel(id, { trashed = false } = {}) {
    const h = await Hotel.findByPk(Number(id) || 0, { paranoid: !trashed });
    if (!h) throw notFound('Hotel');
    return h;
  }
  async function trashHotel(id, user) {
    const h = await getHotel(id);
    const upcoming = await HotelBooking.count({ where: { hotelId: h.id, status: { [Op.in]: HOLDING_STATUSES }, checkOut: { [Op.gte]: today() } } });
    if (upcoming) throw new HttpError(409, `${h.name} has ${upcoming} upcoming booking(s). Cancel or move them first, or set the hotel to “Temporarily closed”.`);
    await h.update({ deletedById: user?.id || null, status: h.status === 'published' ? 'closed' : h.status });
    await h.destroy();
    await audit({ action: 'hotel.trash', user, entityType: 'hotel', entityId: h.id, entityLabel: h.name });
    return h;
  }
  async function restoreHotel(id, user) {
    const h = await getHotel(id, { trashed: true });
    await h.restore();
    await h.update({ deletedById: null });
    await audit({ action: 'hotel.restore', user, entityType: 'hotel', entityId: h.id, entityLabel: h.name });
    return h;
  }

  // ── Room types ───────────────────────────────────────────────────────────────
  /** Rooms or rates changed outside the Hotel editor → the Rooms field of the entry is refreshed. */
  const roomsChanged = (hotelId) => hooks.run('hotel.roomsChanged', { hotelId: Number(hotelId) }).catch((err) => console.error('[hotel] rooms field not refreshed:', err.message));
  /** A key from a managed list (or the value the room already has, if that option was removed later). */
  const pick = (listObj, val, keep, fallback) => (listObj[val] || (val && val === keep) ? val : listObj[fallback] ? fallback : Object.keys(listObj)[0] || fallback);
  function roomTypeInput(body, row = null) {
    const errors = {};
    const v = {};
    v.name = clean(body.name, 120);
    if (!v.name) errors.name = 'Enter the room name, e.g. Deluxe Room.';
    v.category = pick(ROOM_CATEGORIES, body.category, row?.category, 'standard');
    v.description = text(body.description, 5000) || null;
    v.bedType = pick(BED_TYPES, body.bedType, row?.bedType, 'double');
    const n = (k, min, max, fallback) => { const x = int(body[k], { min, max, fallback }); if (Number.isNaN(x)) errors[k] = `${min} to ${max}.`; return x; };
    v.beds = n('beds', 1, 20, 1);
    v.sizeSqft = n('sizeSqft', 50, 20000, null);
    // View: a key from Room views (older rooms may have typed text — kept as it is).
    // Overbooking: rooms the team may sell over capacity per night (expected no-shows). Website bookings never overbook.
    if (body.overbookLimit === '' || body.overbookLimit === undefined || body.overbookLimit === null) v.overbookLimit = null;
    else { const n = Number(body.overbookLimit); if (!Number.isInteger(n) || n < 0 || n > 100) errors.overbookLimit = '0 to 100 rooms.'; else v.overbookLimit = n || null; }
    v.view = body.view === '' || body.view === undefined || body.view === null ? null : (ROOM_VIEWS[body.view] || body.view === row?.view ? clean(body.view, 60) : null);
    v.baseOccupancy = n('baseOccupancy', 1, 20, 2);
    v.maxAdults = n('maxAdults', 1, 20, 2);
    v.maxChildren = n('maxChildren', 0, 20, 1);
    v.maxOccupancy = n('maxOccupancy', 1, 40, 3);
    v.totalRooms = n('totalRooms', 0, 5000, 1);
    for (const k of ['extraAdultPrice', 'extraChildPrice']) {
      const p = body[k] === '' || body[k] === undefined || body[k] === null ? 0 : Number(body[k]);
      if (!Number.isFinite(p) || p < 0 || p > 1e7) errors[k] = 'Enter an amount (0 or more).'; else v[k] = p.toFixed(2);
    }
    if (!errors.baseOccupancy && !errors.maxAdults && v.baseOccupancy > v.maxAdults) errors.baseOccupancy = 'Cannot be more than the maximum adults.';
    if (!errors.maxOccupancy && v.maxOccupancy < v.maxAdults) errors.maxOccupancy = 'Must be at least the maximum adults.';
    v.roomNumbers = [...new Set(list(body.roomNumbers).map((s) => s.slice(0, 20)))].slice(0, 2000);
    if (v.roomNumbers.length && !errors.totalRooms && v.roomNumbers.length !== v.totalRooms) errors.roomNumbers = `You listed ${v.roomNumbers.length} room numbers for ${v.totalRooms} rooms — make them match, or leave numbers empty.`;
    const keepAms = new Set(row?.amenities || []);
    v.amenities = [...new Set(list(body.amenities).map((s) => s.slice(0, 60)).filter((a) => ROOM_AMENITIES[a] || keepAms.has(a)))].slice(0, 80);
    v.imageIds = ids(body.imageIds).slice(0, 30);
    v.smoking = bool(body.smoking);
    v.active = body.active === undefined ? true : bool(body.active);
    v.sortOrder = int(body.sortOrder, { min: -9999, max: 9999, fallback: 0 }) || 0;
    return { values: v, errors };
  }
  async function saveRoomType(hotelId, id, body, user) {
    const hotel = await getHotel(hotelId);
    const row = id ? await RoomType.findOne({ where: { id, hotelId: hotel.id } }) : null;
    if (id && !row) throw notFound('Room type');
    const { values, errors } = roomTypeInput(body, row);
    // "Add amenity" on the room form: new names join Room options → Room amenities and are ticked on this room.
    const newAms = list(body.newAmenities).map((s) => clean(s, 80)).filter(Boolean).slice(0, 20);
    if (newAms.length && !Object.keys(errors).length) {
      const keys = await addRoomOptions('roomAmenities', newAms, user);
      values.amenities = [...new Set([...values.amenities, ...keys])].slice(0, 80);
    }
    if (row && !errors.totalRooms && values.totalRooms < row.totalRooms) {
      const peak = await peakBooked(row.id, today(), addDays(today(), 400));
      if (peak > values.totalRooms) errors.totalRooms = `${peak} rooms are already booked on some nights — you cannot go below that.`;
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the room type.');
    const saved = row ? await row.update(values) : await RoomType.create({ ...values, hotelId: hotel.id });
    if (!row) {
      // Every room starts with a simple flexible rate: room only, pay at the hotel, free cancellation until 2 days before.
      const { values: plan } = ratePlanInput({ name: 'Room only — pay at hotel', mealPlan: 'EP', baseRate: Number(body.baseRate) > 0 ? Number(body.baseRate) : 0, payment: 'at_hotel', refundable: true, freeCancelDays: 2, cancelFeePercent: 100 });
      await RatePlan.create({ ...plan, hotelId: hotel.id, roomTypeId: saved.id, active: Number(body.baseRate) > 0 });
    }
    await audit({ action: row ? 'room.update' : 'room.create', user, entityType: 'hotel-room-type', entityId: saved.id, entityLabel: `${hotel.name} · ${saved.name}`, after: { totalRooms: saved.totalRooms, active: saved.active } });
    await roomsChanged(hotel.id);
    return saved;
  }
  async function trashRoomType(hotelId, id, user) {
    const row = await RoomType.findOne({ where: { id, hotelId } });
    if (!row) throw notFound('Room type');
    const upcoming = await HotelBookingRoom.count({ where: { roomTypeId: row.id, active: true, checkOut: { [Op.gt]: today() } } });
    if (upcoming) throw new HttpError(409, `This room type has ${upcoming} upcoming booking(s). Set it inactive instead.`);
    await row.update({ deletedById: user?.id || null, active: false });
    await row.destroy();
    await audit({ action: 'room.trash', user, entityType: 'hotel-room-type', entityId: row.id, entityLabel: row.name });
    await roomsChanged(hotelId);
    return row;
  }

  // ── Room options (managed lists: categories, beds, views, meal plans, amenities) ──
  function roomOptions() {
    const out = {};
    for (const [name, d] of Object.entries(ROOM_OPTION_LISTS)) out[name] = { ...d.target };
    return out;
  }
  /** Re-read the saved lists into the live catalog objects (call after any config change). */
  function loadRoomOptions() { applyRoomOptions(cfg().roomOptions || null); }
  async function storeRoomOptions(next, user, meta = {}) {
    const before = roomOptions();
    await ctx.setConfig({ ...cfg(), roomOptions: next });
    applyRoomOptions(next);
    await hooks.run('hotel.roomOptionsChanged', { user }).catch((err) => console.error('[hotel] room fields not updated:', err.message));
    await audit({ action: 'room.options', user, entityType: 'hotel-settings', entityLabel: 'Room options', before, after: next, meta });
  }
  /** Add labels to one list (e.g. a new amenity typed on the room form) → their keys. Existing labels are reused. */
  async function addRoomOptions(listName, labels, user) {
    if (!ROOM_OPTION_LISTS[listName]) throw new HttpError(400, 'Unknown list.');
    const all = roomOptions();
    const cur = all[listName];
    const keys = [];
    let changed = false;
    for (const label of labels) {
      const hit = Object.entries(cur).find(([, l]) => l.toLowerCase() === label.toLowerCase());
      if (hit) { keys.push(hit[0]); continue; }
      const k = optionKey(label, cur);
      cur[k] = label; keys.push(k); changed = true;
    }
    if (changed) await storeRoomOptions(all, user, { added: { [listName]: labels } });
    return keys;
  }
  /**
   * Save the Room options page. body.opt[list] = { key: label, … } (blank label = remove);
   * body.optNew[list] = ['New label', …]. Removed options stay readable on rooms that use them.
   */
  async function saveRoomOptions(body, user) {
    const errors = {};
    const next = {};
    for (const name of Object.keys(ROOM_OPTION_LISTS)) {
      const cur = {};
      const given = (body.opt && body.opt[name]) || {};
      for (const [k, l] of Object.entries(given)) { const label = clean(l, 80); if (label) cur[String(k).slice(0, 40)] = label; }
      for (const l of [].concat((body.optNew && body.optNew[name]) || [])) {
        const label = clean(l, 80);
        if (!label) continue;
        if (Object.values(cur).some((x) => x.toLowerCase() === label.toLowerCase())) continue;
        cur[optionKey(label, cur)] = label;
      }
      if (!Object.keys(cur).length) errors[name] = `Keep at least one option in ${ROOM_OPTION_LISTS[name].label}.`;
      const seen = new Set();
      for (const l of Object.values(cur)) { const x = l.toLowerCase(); if (seen.has(x)) { errors[name] = `“${l}” is listed twice.`; break; } seen.add(x); }
      next[name] = cur;
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the room options.');
    await storeRoomOptions(next, user);
    return next;
  }
  /** How many room types / rate plans use each key (shown next to options on the Room options page). */
  async function roomOptionUsage() {
    const rooms = await RoomType.findAll({ attributes: ['category', 'bedType', 'view', 'amenities'] });
    const plans = await RatePlan.findAll({ attributes: ['mealPlan'] });
    const u = { roomCategories: {}, bedTypes: {}, roomViews: {}, mealPlans: {}, roomAmenities: {} };
    const add = (l, k) => { if (k) u[l][k] = (u[l][k] || 0) + 1; };
    rooms.forEach((r) => { add('roomCategories', r.category); add('bedTypes', r.bedType); add('roomViews', r.view); (r.amenities || []).forEach((a) => add('roomAmenities', a)); });
    plans.forEach((p) => add('mealPlans', p.mealPlan));
    return u;
  }

  // ── Rate plans ───────────────────────────────────────────────────────────────
  function ratePlanInput(body, row = null) {
    const errors = {};
    const v = {};
    v.name = clean(body.name, 120);
    if (!v.name) errors.name = 'Enter a name, e.g. Room with breakfast.';
    v.mealPlan = pick(MEAL_PLANS, body.mealPlan, row?.mealPlan, 'EP');
    { // key (ac / non_ac) or label (AC / Non AC)
      const a = String(body.acType ?? '').trim();
      const hit = AC_TYPES[a] ? a : Object.keys(AC_TYPES).find((k) => AC_TYPES[k].toLowerCase() === a.toLowerCase());
      v.acType = hit || row?.acType || 'ac';
    }
    const price = (k, required) => {
      if (body[k] === '' || body[k] === undefined || body[k] === null) { if (required) errors[k] = 'Enter the price per night.'; return null; }
      const p = Number(body[k]);
      if (!Number.isFinite(p) || p < 0 || p > 1e7) { errors[k] = 'Enter a valid amount.'; return null; }
      return p.toFixed(2);
    };
    v.baseRate = price('baseRate', true);
    v.weekendRate = price('weekendRate', false);
    v.weekendDays = list(body.weekendDays).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (!v.weekendDays.length) v.weekendDays = [5, 6];
    // 3rd price option: a different price for some dates or date ranges (Diwali week, New Year…).
    const dp = datePricesInput(body);
    v.datePrices = dp.rows;
    Object.assign(errors, dp.errors);
    v.refundable = body.refundable === undefined ? true : bool(body.refundable);
    const n = (k, min, max, fallback) => { const x = int(body[k], { min, max, fallback }); if (Number.isNaN(x)) errors[k] = `${min} to ${max}.`; return x; };
    v.freeCancelDays = v.refundable ? n('freeCancelDays', 0, 365, 2) : 0;
    v.cancelFeePercent = v.refundable ? n('cancelFeePercent', 0, 100, 100) : 100;
    v.payment = PAYMENT_RULES[body.payment] ? body.payment : 'full';
    v.depositPercent = v.payment === 'deposit' ? n('depositPercent', 1, 99, 25) : 25;
    v.minStay = n('minStay', 1, 90, 1);
    v.maxStay = n('maxStay', 1, 365, null);
    v.minAdvanceDays = n('minAdvanceDays', 0, 365, 0);
    v.maxAdvanceDays = n('maxAdvanceDays', 1, 730, null);
    if (v.maxStay && v.minStay && v.maxStay < v.minStay) errors.maxStay = 'Must be at least the minimum stay.';
    if (v.maxAdvanceDays !== null && v.maxAdvanceDays < v.minAdvanceDays) errors.maxAdvanceDays = 'Must be after the minimum.';
    if (!v.refundable && v.payment === 'at_hotel') errors.payment = 'Non-refundable rates must be prepaid.';
    v.active = body.active === undefined ? true : bool(body.active);
    v.sortOrder = int(body.sortOrder, { min: -9999, max: 9999, fallback: 0 }) || 0;
    return { values: v, errors };
  }
  /**
   * Special date prices of a rate plan: [{ from, to, price, label }] — from the form (dpFrom[], dpTo[], dpPrice[], dpLabel[])
   * or as JSON (API / import). Empty "to" = one night. Ranges may not overlap.
   */
  function datePricesInput(body) {
    const errors = {};
    let raw = body.datePrices;
    if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = []; } }
    if (!Array.isArray(raw)) {
      const col = (k) => [].concat(body[k] ?? []);
      const f = col('dpFrom'); const t = col('dpTo'); const pr = col('dpPrice'); const lb = col('dpLabel');
      raw = f.map((from, i) => ({ from, to: t[i], price: pr[i], label: lb[i] }));
    }
    const rows = [];
    raw.slice(0, 100).forEach((r, i) => {
      if (!r || (!r.from && !r.to && (r.price === '' || r.price === undefined || r.price === null))) return; // empty row
      const from = String(r.from || '').trim(); const to = String(r.to || '').trim() || from;
      const price = Number(r.price);
      const k = `datePrices.${i}`;
      if (!validDate(from)) errors[k] = 'Choose the first night.';
      else if (!validDate(to) || to < from) errors[k] = 'The last night must be on or after the first night.';
      else if (r.price === '' || r.price === undefined || r.price === null || !Number.isFinite(price) || price < 0 || price > 1e7) errors[k] = 'Enter the price per night for these dates.';
      else rows.push({ from, to, price: price.toFixed(2), label: clean(r.label, 80) || null });
    });
    rows.sort((a, b) => (a.from < b.from ? -1 : 1));
    for (let i = 1; i < rows.length; i++) if (rows[i].from <= rows[i - 1].to) { errors.datePrices = `${fmtDate(rows[i].from)} is in two date ranges — make the ranges separate.`; break; }
    return { rows, errors };
  }
  /** The special date price of a plan for a night, if any → { price, label } */
  function datePriceFor(plan, date) {
    const r = (plan.datePrices || []).find((x) => x.from <= date && date <= x.to);
    return r ? { price: toMinor(r.price), label: r.label || null } : null;
  }
  async function saveRatePlan(hotelId, roomTypeId, id, body, user) {
    const room = await RoomType.findOne({ where: { id: roomTypeId, hotelId } });
    if (!room) throw notFound('Room type');
    const row = id ? await RatePlan.findOne({ where: { id, roomTypeId: room.id } }) : null;
    if (id && !row) throw notFound('Rate plan');
    const { values, errors } = ratePlanInput(body, row);
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the rate plan.');
    const saved = row ? await row.update(values) : await RatePlan.create({ ...values, hotelId: room.hotelId, roomTypeId: room.id });
    await audit({ action: row ? 'rate.update' : 'rate.create', user, entityType: 'hotel-rate-plan', entityId: saved.id, entityLabel: `${room.name} · ${saved.name}`, after: { acType: saved.acType, baseRate: saved.baseRate, weekendRate: saved.weekendRate, datePrices: saved.datePrices, mealPlan: saved.mealPlan, refundable: saved.refundable, payment: saved.payment } });
    await roomsChanged(room.hotelId);
    return saved;
  }
  async function deleteRatePlan(hotelId, roomTypeId, id, user) {
    const row = await RatePlan.findOne({ where: { id, roomTypeId, hotelId } });
    if (!row) throw notFound('Rate plan');
    const used = await HotelBookingRoom.count({ where: { ratePlanId: row.id } });
    if (used) { await row.update({ active: false }); await roomsChanged(hotelId); return { deactivated: true, row }; }
    await row.destroy();
    await audit({ action: 'rate.delete', user, entityType: 'hotel-rate-plan', entityId: row.id, entityLabel: row.name });
    await roomsChanged(hotelId);
    return { deleted: true, row };
  }

  // ── Inventory & calendar ─────────────────────────────────────────────────────
  /** Rooms booked per night for a room type: Map(date → count). */
  async function bookedMap(roomTypeIds, from, to, { excludeBookingId = null } = {}) {
    const rows = await HotelBookingRoom.findAll({
      where: { roomTypeId: roomTypeIds, active: true, checkIn: { [Op.lt]: to }, checkOut: { [Op.gt]: from }, ...(excludeBookingId ? { bookingId: { [Op.ne]: excludeBookingId } } : {}) },
    });
    const out = new Map(); // `${roomTypeId}|${date}` → n
    for (const r of rows) {
      for (const d of nightsOf(r.checkIn < from ? from : r.checkIn, r.checkOut > to ? to : r.checkOut)) {
        const k = `${r.roomTypeId}|${d}`;
        out.set(k, (out.get(k) || 0) + 1);
      }
    }
    return out;
  }
  async function peakBooked(roomTypeId, from, to) {
    const m = await bookedMap([roomTypeId], from, to);
    return Math.max(0, ...m.values());
  }
  /**
   * Allotments (WooCommerce → Inventory → Allotments) still holding rooms: Map("roomTypeId|date" → rooms held, unused part).
   * exceptId = the allotment a booking is made from (its rooms are free for that booking).
   */
  async function allottedMap(roomTypeIds, from, to, { exceptId = null } = {}) {
    const out = new Map();
    const W = wc()?.models || ctx.manager?.get?.('woocommerce')?.models;
    const A = W?.WcAllotment;
    if (!A || !roomTypeIds.length) return out;
    const list = await A.findAll({ where: { subjectType: 'hotel-room', subjectId: roomTypeIds, status: 'active', dateFrom: { [Op.lt]: to }, dateTo: { [Op.gte]: from } } });
    if (!list.length) return out;
    const t = today();
    const used = await allotmentNightsUsed(list.map((a) => a.id));
    for (const a of list) {
      if (a.id === Number(exceptId)) continue;
      for (const d of nightsOf(a.dateFrom < from ? from : a.dateFrom, addDays(a.dateTo < addDays(to, -1) ? a.dateTo : addDays(to, -1), 1))) {
        if (addDays(d, -(a.releaseDays || 0)) <= t) continue; // released for this night
        const held = Math.max(0, a.quantity - (used.get(`${a.id}|${d}`) || 0));
        if (held) out.set(`${a.subjectId}|${d}`, (out.get(`${a.subjectId}|${d}`) || 0) + held);
      }
    }
    return out;
  }
  /** Rooms used per allotment and night: Map("allotmentId|date" → rooms). */
  async function allotmentNightsUsed(allotmentIds) {
    const out = new Map();
    if (!allotmentIds.length) return out;
    const bookings = await HotelBooking.findAll({ where: { allotmentId: allotmentIds, status: { [Op.in]: ['pending', 'confirmed', 'checked_in'] } }, attributes: ['id', 'allotmentId'] });
    if (!bookings.length) return out;
    const byId = new Map(bookings.map((b) => [b.id, b.allotmentId]));
    const rooms = await HotelBookingRoom.findAll({ where: { bookingId: [...byId.keys()], active: true } });
    for (const r of rooms) for (const d of nightsOf(r.checkIn, r.checkOut)) { const k = `${byId.get(r.bookingId)}|${d}`; out.set(k, (out.get(k) || 0) + 1); }
    return out;
  }
  /** Rooms the hotel can sell on a night: rooms to sell (date or room type) − out of order; 0 when stop-sell. */
  const sellableOn = (rt, day) => (day?.closed ? 0 : Math.max(0, (day?.rooms ?? rt.totalRooms) - (day?.outOfOrder || 0)));
  /** Extra rooms the team may sell over capacity on a night (date override, else the room type's limit). */
  const overbookOn = (rt, day) => Math.max(0, day?.overbook ?? rt.overbookLimit ?? 0);
  async function dayMap(roomTypeIds, from, to) {
    const rows = await RoomDay.findAll({ where: { roomTypeId: roomTypeIds, date: { [Op.gte]: from, [Op.lt]: to } } });
    return new Map(rows.map((r) => [`${r.roomTypeId}|${r.date}`, r]));
  }
  /**
   * Price of one room for one night under a plan (paise), before any time offer:
   * plan price (special dates / weekend / normal day) → festival price → price typed for that date in the calendar.
   */
  /** room = the room type ({ id, category }) — rules can target room categories across hotels. */
  function nightRate(plan, day, date, rules = [], room = { id: plan.roomTypeId }) {
    return nightPrice(plan, day, date, rules, room).price;
  }
  function nightPrice(plan, day, date, rules = [], room = { id: plan.roomTypeId }) {
    if (typeof room === 'number') room = { id: room };
    const o = day?.rates?.[plan.id] ?? day?.rates?.[String(plan.id)];
    if (o !== undefined && o !== null && o !== '') return { price: toMinor(o), source: 'date' };
    // Rate plan price: special dates → weekend → normal day.
    const special = datePriceFor(plan, date);
    const weekend = !special && (plan.weekendDays && plan.weekendDays.length ? plan.weekendDays : [5, 6]).includes(weekday(date)) && plan.weekendRate !== null && plan.weekendRate !== undefined;
    const base = special ? special.price : weekend ? toMinor(plan.weekendRate) : toMinor(plan.baseRate);
    const kind = special ? 'special' : weekend ? 'weekend' : 'base';
    const fest = rules.length ? pricing.festivalFor(rules, room, plan, date) : null;
    return fest ? { price: pricing.applyFestival(fest, base), source: 'festival', festival: fest, base, planPrice: kind } : { price: base, source: kind, specialLabel: special?.label || null };
  }

  /** Calendar grid for the admin: room types × dates with available rooms, price of the first plan, restrictions. */
  async function calendar(hotelId, from, days = 14) {
    const hotel = await getHotel(hotelId);
    const to = addDays(from, days);
    const rooms = await RoomType.findAll({ where: { hotelId: hotel.id }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
    const plans = await RatePlan.findAll({ where: { hotelId: hotel.id }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
    const rIds = rooms.map((r) => r.id);
    const [booked, daysMap, allotted] = rIds.length ? await Promise.all([bookedMap(rIds, from, to), dayMap(rIds, from, to), allottedMap(rIds, from, to)]) : [new Map(), new Map(), new Map()];
    const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
    const rules = await pricing.loadRules(hotel.id);
    const festivals = rules.filter((r) => r.kind === 'festival' && r.stayTo >= from && r.stayFrom < to);
    return {
      hotel, dates, from, to, festivals,
      rows: rooms.map((r) => {
        const rp = plans.filter((p) => p.roomTypeId === r.id);
        return {
          room: r, plans: rp,
          cells: dates.map((d) => {
            const day = daysMap.get(`${r.id}|${d}`);
            const total = day?.rooms ?? r.totalRooms;
            const b = booked.get(`${r.id}|${d}`) || 0;
            const al = allotted.get(`${r.id}|${d}`) || 0;
            const ooo = day?.outOfOrder || 0;
            const sell = sellableOn(r, day);
            return {
              date: d, total, booked: b, allotted: al, outOfOrder: ooo, oooReason: day?.oooReason || null, overbook: overbookOn(r, day), overbooked: Math.max(0, b + al - sell),
              available: Math.max(0, sell - b - al), closed: Boolean(day?.closed), override: Boolean(day),
              minStay: day?.minStay || null, cta: Boolean(day?.closedToArrival), ctd: Boolean(day?.closedToDeparture),
              prices: rp.map((p) => { const np = nightPrice(p, day, d, rules, r); return { planId: p.id, price: fromMinor(np.price), custom: np.source === 'date', special: np.source === 'special' || np.planPrice === 'special', festival: np.festival?.name || null }; }),
            };
          }),
        };
      }),
    };
  }

  /** Bulk update a date range (rates & availability), like a channel manager. */
  async function bulkUpdate(hotelId, body, user) {
    const hotel = await getHotel(hotelId);
    const errors = {};
    const from = String(body.from || '');
    const to = String(body.to || '');
    if (!validDate(from)) errors.from = 'Choose a start date.';
    if (!validDate(to)) errors.to = 'Choose an end date.';
    if (!errors.from && !errors.to && to < from) errors.to = 'End must be on or after the start.';
    if (!errors.from && !errors.to && nightsBetween(from, to) > 730) errors.to = 'At most 2 years at a time.';
    const roomIds = ids(body.roomTypeIds);
    const rooms = roomIds.length ? await RoomType.findAll({ where: { id: roomIds, hotelId: hotel.id } }) : [];
    if (!rooms.length) errors.roomTypeIds = 'Choose at least one room type.';
    const weekdays = list(body.weekdays).map(Number).filter((d) => d >= 0 && d <= 6);
    const days = weekdays.length ? weekdays : [0, 1, 2, 3, 4, 5, 6];
    const change = {};
    if (body.rooms !== undefined && body.rooms !== '') { const n = int(body.rooms, { min: 0, max: 5000 }); if (Number.isNaN(n)) errors.rooms = '0 or more.'; else change.rooms = n; }
    if (body.resetRooms === 'on' || body.resetRooms === true) change.rooms = null;
    if (['open', 'close'].includes(body.sell)) change.closed = body.sell === 'close';
    if (body.minStay !== undefined && body.minStay !== '') { const n = int(body.minStay, { min: 1, max: 90 }); if (Number.isNaN(n)) errors.minStay = '1 to 90.'; else change.minStay = n; }
    if (['set', 'clear'].includes(body.cta)) change.closedToArrival = body.cta === 'set';
    if (['set', 'clear'].includes(body.ctd)) change.closedToDeparture = body.ctd === 'set';
    // Out of order (repairs, deep cleaning): rooms not sold on these dates. 0 = all back in service.
    if (body.outOfOrder !== undefined && body.outOfOrder !== '') { const n = int(body.outOfOrder, { min: 0, max: 5000 }); if (Number.isNaN(n)) errors.outOfOrder = '0 or more.'; else { change.outOfOrder = n || null; change.oooReason = n ? clean(body.oooReason, 200) || null : null; } }
    // Overbooking: rooms the team may sell over capacity on these dates (empty = the room type's limit).
    if (body.overbook !== undefined && body.overbook !== '') { const n = int(body.overbook, { min: 0, max: 100 }); if (Number.isNaN(n)) errors.overbook = '0 to 100.'; else change.overbook = n; }
    if (body.resetOverbook === 'on') change.overbook = null;
    const rates = {};
    const planRows = rooms.length ? await RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id) } }) : [];
    const rateInput = body.rates && typeof body.rates === 'object' ? body.rates : {};
    for (const [k, val] of Object.entries(rateInput)) {
      if (val === '' || val === null || val === undefined) continue;
      const plan = planRows.find((p) => p.id === Number(k));
      if (!plan) continue;
      if (val === 'reset') { rates[plan.id] = null; continue; }
      const p = Number(val);
      if (!Number.isFinite(p) || p < 0 || p > 1e7) errors[`rates.${k}`] = 'Enter a valid price.'; else rates[plan.id] = p.toFixed(2);
    }
    if (!Object.keys(change).length && !Object.keys(rates).length && !Object.keys(errors).length) errors.change = 'Choose something to change (price, rooms, open/close, minimum stay…).';
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the update.');
    if (change.rooms !== undefined && change.rooms !== null) {
      const m = await bookedMap(rooms.map((r) => r.id), from, addDays(to, 1));
      for (const [k, n] of m) {
        const [rid, d] = k.split('|');
        if (days.includes(weekday(d)) && n > change.rooms) throw new ValidationError({ rooms: `${n} rooms are already booked on ${fmtDate(d)} (${rooms.find((r) => r.id === Number(rid))?.name}).` }, 'Not enough rooms.');
      }
    }
    let touched = 0;
    const dates = nightsOf(from, addDays(to, 1)).filter((d) => days.includes(weekday(d)));
    for (const room of rooms) {
      const existing = await dayMap([room.id], from, addDays(to, 1));
      const roomPlans = new Set(planRows.filter((p) => p.roomTypeId === room.id).map((p) => p.id));
      for (const d of dates) {
        const row = existing.get(`${room.id}|${d}`);
        const nextRates = { ...(row?.rates || {}) };
        for (const [pid, price] of Object.entries(rates)) if (roomPlans.has(Number(pid))) { if (price === null) delete nextRates[pid]; else nextRates[pid] = price; }
        const values = { ...change, rates: Object.keys(nextRates).length ? nextRates : null };
        if (row) { row.set(values); row.changed('rates', true); await row.save(); } else await RoomDay.create({ roomTypeId: room.id, hotelId: hotel.id, date: d, ...values });
        touched += 1;
      }
    }
    await audit({ action: 'calendar.update', user, entityType: 'hotel', entityId: hotel.id, entityLabel: hotel.name, meta: { from, to, weekdays: weekdays.length ? weekdays : 'all', rooms: rooms.map((r) => r.name), change, rates, nights: touched } });
    // Inventory ledger: stock changes (rooms to sell, out of order, stop sell, overbooking) — prices are not stock.
    const stock = ctx.manager?.get?.('woocommerce')?.ctx?.stock;
    if (stock) {
      const what = [
        change.rooms !== undefined ? ['capacity', change.rooms === null ? 'Rooms to sell back to the room type' : `Rooms to sell: ${change.rooms}`] : null,
        change.outOfOrder !== undefined ? ['out-of-order', change.outOfOrder ? `${change.outOfOrder} out of order${change.oooReason ? ` — ${change.oooReason}` : ''}` : 'Back in service'] : null,
        change.closed !== undefined ? ['stop-sell', change.closed ? 'Stop sell' : 'Open for sale'] : null,
        change.overbook !== undefined ? ['overbook', change.overbook === null ? 'Overbooking: room type limit' : `Overbooking up to ${change.overbook}`] : null,
      ].filter(Boolean);
      for (const room of rooms) for (const [kind, note] of what) await stock.log({ subjectType: 'hotel-room', subjectId: room.id, hotelId: hotel.id, date: from, dateTo: to, kind, note: `${note}${weekdays.length ? ' (chosen weekdays)' : ''}`, user });
      // More rooms to sell / fewer out of order / reopened → offer to the waitlist.
      if ((change.rooms === null || change.rooms > 0) || change.outOfOrder === null || change.closed === false) for (const room of rooms) await stock.offerWaitlist('hotel-room', room.id, from, to);
    }
    return { touched, dates: dates.length, rooms: rooms.length };
  }

  /** Remove date changes (prices, rooms, stop sell, restrictions) → back to the standard rates. */
  async function resetCalendar(hotelId, body, user) {
    const hotel = await getHotel(hotelId);
    const errors = {};
    const from = String(body.from || '');
    const to = String(body.to || '');
    if (!validDate(from)) errors.from = 'Choose a start date.';
    if (!validDate(to)) errors.to = 'Choose an end date.';
    if (!errors.from && !errors.to && to < from) errors.to = 'End must be on or after the start.';
    const roomIds = ids(body.roomTypeIds);
    const rooms = roomIds.length ? await RoomType.findAll({ where: { id: roomIds, hotelId: hotel.id } }) : await RoomType.findAll({ where: { hotelId: hotel.id } });
    if (!rooms.length) errors.roomTypeIds = 'Choose at least one room type.';
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the dates.');
    const weekdays = list(body.weekdays).map(Number).filter((d) => d >= 0 && d <= 6);
    const rows = await RoomDay.findAll({ where: { roomTypeId: rooms.map((r) => r.id), date: { [Op.gte]: from, [Op.lte]: to } } });
    const doomed = rows.filter((r) => !weekdays.length || weekdays.includes(weekday(r.date)));
    // Going back to the room type total must still cover the rooms already booked.
    const booked = await bookedMap(rooms.map((r) => r.id), from, addDays(to, 1));
    for (const r of doomed) {
      const total = rooms.find((x) => x.id === r.roomTypeId)?.totalRooms ?? 0;
      const n = booked.get(`${r.roomTypeId}|${r.date}`) || 0;
      if (n > total) throw new ValidationError({ from: `${n} rooms are booked on ${fmtDate(r.date)} — more than the room type total (${total}). Raise the total first.` }, 'Cannot reset these dates.');
    }
    for (const r of doomed) await r.destroy();
    await audit({ action: 'calendar.reset', user, entityType: 'hotel', entityId: hotel.id, entityLabel: hotel.name, meta: { from, to, rooms: rooms.map((r) => r.name), weekdays: weekdays.length ? weekdays : 'all', dates: doomed.length } });
    return { reset: doomed.length };
  }

  /** A review added by the team → WooCommerce → Reviews (one system for packages and hotels). */
  async function addReview(body, user) {
    try {
      return await wc().reviews.addByTeam({ ...body, subject: `hotel:${Number(body.hotelId) || 0}`, reference: body.bookingNumber }, user);
    } catch (err) {
      // Same field names as before (hotelId / bookingNumber).
      const e = err?.details?.errors;
      if (e) { if (e.subject) { e.hotelId = 'Choose a hotel.'; delete e.subject; } if (e.reference) { e.bookingNumber = e.reference; delete e.reference; } }
      throw err;
    }
  }

  /** Hotel rules of a coupon → error text or null. */
  function couponHotelProblem(cp, { valid, nights, checkIn, checkOut }) {
    const rt = (cp.roomTypeIds || []).map(Number);
    if (rt.length && !valid.some((l) => rt.includes(l.roomType.id))) return `Coupon “${cp.code}” is not valid for the chosen room type.`;
    if (cp.minNights && nights < cp.minNights) return `Coupon “${cp.code}” needs a stay of at least ${cp.minNights} night${cp.minNights === 1 ? '' : 's'}.`;
    const lastNight = addDays(checkOut, -1);
    if (cp.stayFrom && checkIn < cp.stayFrom) return `Coupon “${cp.code}” is for stays from ${fmtDate(cp.stayFrom)}.`;
    if (cp.stayTo && lastNight > cp.stayTo) return `Coupon “${cp.code}” is for stays until the night of ${fmtDate(cp.stayTo)}.`;
    return null;
  }

  // ── Quote (the heart of booking) ─────────────────────────────────────────────
  /**
   * input: { hotelId, checkIn, checkOut, rooms: [{ roomTypeId, ratePlanId, adults, children, childAges }], coupon, email }
   * → { ok, errors: { field: msg }, lines, totals (paise), nights, policy, payNow }
   */
  /** Tax on one room-night tariff (paise) with the hotel tax rule → { rate, tax, gross }. */
  function nightTax(tariff, uid = HOTEL_UID) {
    const tc = taxCfg(uid);
    if (tc.enabled === false || !tariff) return { rate: 0, tax: 0, gross: tariff };
    const slabs = taxSlabs(uid);
    if (tc.inclusive) { const rate = inclusiveRate(slabs, tariff); return { rate, tax: tariff - Math.round(tariff / (1 + rate / 100)), gross: tariff }; }
    const rate = slabRate(slabs, tariff);
    const tax = Math.round(tariff * rate / 100);
    return { rate, tax, gross: tariff + tax };
  }
  /**
   * Price of one night (default tonight) for every active rate plan of these hotels, as a backend user would charge it now:
   * date price, else festival price, else plan price; then a live time offer; then tax.
   * → { plans: Map(planId → { price, gross, taxRate, offer }), hotels: Map(hotelId → lowest gross) }
   */
  /** Lowest Regular price per night (rate plan base rate) of each hotel's active rooms → Map(hotelId → rupees). */
  async function regularFrom(hotelIds) {
    const rooms = await RoomType.findAll({ where: { hotelId: hotelIds, active: true } });
    const plans = rooms.length ? await RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id), active: true } }) : [];
    const out = new Map();
    for (const p of plans) {
      const hid = rooms.find((r) => r.id === p.roomTypeId)?.hotelId;
      const v = Number(p.baseRate);
      if (!hid || !(v > 0)) continue;
      if (!out.has(hid) || v < out.get(hid)) out.set(hid, v);
    }
    return out;
  }
  /** Dropdown name: "Hotel Name (INR 4,000 per night)" — the lowest Regular price per night. */
  const inr = (n) => `INR ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  const hotelLabel = (h, regular) => {
    if (regular === undefined) return `${h.name} (no regular price)`;
    const t = nightTax(toMinor(regular), h.entryUid); // GST slab of the night price — shown separately
    return `${h.name} (${t.tax ? `Price ${inr(fromMinor(t.gross - t.tax))} + ${taxCfg(h.entryUid).label || 'GST'} ${inr(fromMinor(t.tax))}` : inr(regular)} per night)`;
  };

  async function pricesToday(hotelIds, date = today(), at = new Date()) {
    const rooms = await RoomType.findAll({ where: { hotelId: hotelIds, active: true } });
    const plans = rooms.length ? await RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id), active: true } }) : [];
    const days = rooms.length ? await dayMap(rooms.map((r) => r.id), date, addDays(date, 1)) : new Map();
    const out = { plans: new Map(), hotels: new Map() };
    const rulesBy = new Map();
    for (const hid of hotelIds) rulesBy.set(hid, await pricing.loadRules(hid));
    for (const p of plans) {
      const room = rooms.find((r) => r.id === p.roomTypeId);
      const rules = rulesBy.get(room.hotelId) || [];
      const day = days.get(`${room.id}|${date}`);
      if (day?.closed) continue;
      let price = nightPrice(p, day, date, rules, room).price;
      const live = pricing.liveOffer(rules, room, p, at);
      let offer = null;
      if (live && (live.rule.minNights || 1) <= 1 && (!live.rule.stayFrom || date >= live.rule.stayFrom) && (!live.rule.stayTo || date <= live.rule.stayTo)) {
        const sale = pricing.applyOffer(live.slot, price);
        if (sale < price) { price = sale; offer = live.rule.name; }
      }
      if (!(price > 0)) continue;
      const t = nightTax(price, pricing.kindNow(room.hotelId));
      out.plans.set(p.id, { price, gross: t.gross, tax: t.tax, taxRate: t.rate, offer });
      const cur = out.hotels.get(room.hotelId);
      if (cur === undefined || t.gross < cur) out.hotels.set(room.hotelId, t.gross);
    }
    return out;
  }

  /** Staff price change on a room for some nights → { mode, value, from, to } | { error } | null. */
  const CHANGE_MODES = { inc_pct: 'Increase by %', dec_pct: 'Decrease by %', inc_amt: 'Increase by ₹', dec_amt: 'Decrease by ₹' };
  function priceChangeOf(raw, checkIn, checkOut, { strict = true } = {}) {
    if (!raw || typeof raw !== 'object' || !CHANGE_MODES[raw.mode]) return null;
    const value = Number(raw.value);
    if (raw.value === '' || raw.value === null || raw.value === undefined || !Number.isFinite(value) || value < 0) return { error: 'enter the increase / decrease value.' };
    if (raw.mode === 'dec_pct' && value > 100) return { error: 'a decrease can be at most 100%.' };
    if (raw.mode === 'inc_pct' && value > 500) return { error: 'an increase can be at most 500%.' };
    const last = addDays(checkOut, -1);
    const from = validDate(raw.from) ? raw.from : checkIn;
    const to = validDate(raw.to) ? raw.to : last;
    if (to < from) return { error: 'the last night of the price change must be on or after its first night.' };
    if (strict && (from < checkIn || to > last)) return { error: `the price change must be for nights of the stay (${fmtDate(checkIn)} to ${fmtDate(last)}).` };
    return { mode: raw.mode, value, from, to };
  }
  const applyChange = (rate, ch) => {
    const delta = ch.mode.endsWith('_pct') ? Math.round((rate * ch.value) / 100) : toMinor(ch.value);
    return Math.max(0, ch.mode.startsWith('inc') ? rate + delta : rate - delta);
  };

  /** A booking's stay packages as quote input; their snapshot prices go in the quote options (never from a request). */
  const extrasInput = (b) => (Array.isArray(b.extras) && b.extras.length ? { extras: b.extras.map((e) => ({ key: e.key, qty: e.qty })) } : {});

  async function quote(input, { excludeBookingId = null, admin = false, at = new Date(), lenientChange = false, extrasSnapshot = null } = {}) {
    const errors = {};
    const hotel = await Hotel.findByPk(Number(input.hotelId) || 0);
    const c = cfgFor(hotel?.entryUid); // Hotel or Homestays & Villas settings
    if (!hotel || (!admin && hotel.status !== 'published')) return { ok: false, errors: { hotel: 'This hotel is not available for booking.' } };
    if (!admin && hotel.status === 'closed') return { ok: false, errors: { hotel: 'This hotel is temporarily closed.' } };
    const checkIn = String(input.checkIn || '');
    const checkOut = String(input.checkOut || '');
    if (!validDate(checkIn)) errors.checkIn = 'Choose a check-in date.';
    if (!validDate(checkOut)) errors.checkOut = 'Choose a check-out date.';
    if (Object.keys(errors).length) return { ok: false, errors, hotel };
    const nights = nightsBetween(checkIn, checkOut);
    const maxNights = Number(c.maxNights) || 30;
    if (nights < 1) errors.checkOut = 'Check-out must be after check-in.';
    else if (nights > maxNights) errors.checkOut = `Stays can be at most ${maxNights} nights.`;
    if (!admin && checkIn < today()) errors.checkIn = 'Check-in cannot be in the past.';
    if (!admin && nightsBetween(today(), checkIn) > (Number(c.bookingWindowDays) || 365)) errors.checkIn = `Bookings open ${Number(c.bookingWindowDays) || 365} days ahead.`;
    const reqRooms = Array.isArray(input.rooms) ? input.rooms.slice(0, 20) : [];
    if (!reqRooms.length) errors.rooms = 'Choose at least one room.';
    if (Array.isArray(input.rooms) && input.rooms.length > (Number(c.maxRoomsPerBooking) || 10)) errors.rooms = `At most ${Number(c.maxRoomsPerBooking) || 10} rooms per booking.`;
    if (Object.keys(errors).length) return { ok: false, errors, hotel, nights };

    const rtIds = [...new Set(reqRooms.map((r) => Number(r.roomTypeId)).filter(Boolean))];
    const roomTypes = await RoomType.findAll({ where: { id: rtIds, hotelId: hotel.id } });
    const plans = await RatePlan.findAll({ where: { roomTypeId: rtIds } });
    // Booked from an allotment (team only): its held rooms are free for this booking.
    const allotmentId = admin && input.allotmentId ? Number(input.allotmentId) : null;
    const [booked, daysMap, allotted] = rtIds.length ? await Promise.all([bookedMap(rtIds, checkIn, checkOut, { excludeBookingId }), dayMap(rtIds, checkIn, addDays(checkOut, 1)), allottedMap(rtIds, checkIn, checkOut, { exceptId: allotmentId })]) : [new Map(), new Map(), new Map()];
    const dates = nightsOf(checkIn, checkOut);
    const lead = nightsBetween(today(), checkIn);
    const rules = await pricing.loadRules(hotel.id);
    const notices = [];
    const childFree = Number.isInteger(Number(c.childFreeAge)) ? Number(c.childFreeAge) : 5;
    const lines = [];
    const wanted = new Map(); // roomTypeId → rooms requested
    reqRooms.forEach((r, i) => {
      const rt = roomTypes.find((x) => x.id === Number(r.roomTypeId));
      const plan = plans.find((p) => p.id === Number(r.ratePlanId) && p.roomTypeId === rt?.id) || (!r.ratePlanId && rt ? plans.find((p) => p.roomTypeId === rt.id && p.active) : null);
      const e = [];
      if (!rt || (!admin && !rt.active)) { lines.push({ i, errors: ['This room type is not available.'] }); return; }
      if (!plan || (!admin && !plan.active)) { lines.push({ i, roomType: rt, errors: ['Choose a rate for this room.'] }); return; }
      const adults = Number(r.adults ?? 2);
      const children = Number(r.children ?? 0);
      const ages = Array.isArray(r.childAges) ? r.childAges.map(Number) : list(r.childAges).map(Number);
      if (!Number.isInteger(adults) || adults < 1) e.push('At least 1 adult per room.');
      else if (adults > rt.maxAdults) e.push(`${rt.name}: at most ${rt.maxAdults} adults per room.`);
      if (!Number.isInteger(children) || children < 0) e.push('Children must be 0 or more.');
      else if (children > rt.maxChildren) e.push(`${rt.name}: at most ${rt.maxChildren} children per room.`);
      if (Number.isInteger(adults) && Number.isInteger(children) && adults + children > rt.maxOccupancy) e.push(`${rt.name}: at most ${rt.maxOccupancy} guests per room.`);
      if (children > 0 && ages.length && (ages.length !== children || ages.some((a) => !Number.isInteger(a) || a < 0 || a > hotel.childMaxAge))) e.push(`Give the age of each child (0–${hotel.childMaxAge}). Older children count as adults.`);
      // Plan rules
      const minStay = Math.max(plan.minStay || 1, daysMap.get(`${rt.id}|${checkIn}`)?.minStay || 1);
      if (nights < minStay) e.push(`${plan.name}: minimum stay ${minStay} nights from this date.`);
      if (plan.maxStay && nights > plan.maxStay) e.push(`${plan.name}: maximum stay ${plan.maxStay} nights.`);
      if (!admin && lead < (plan.minAdvanceDays || 0)) e.push(`${plan.name}: book at least ${plan.minAdvanceDays} days ahead.`);
      if (!admin && plan.maxAdvanceDays && lead > plan.maxAdvanceDays) e.push(`${plan.name}: book at most ${plan.maxAdvanceDays} days ahead.`);
      if (daysMap.get(`${rt.id}|${checkIn}`)?.closedToArrival) e.push(`${rt.name}: no arrivals on ${fmtDate(checkIn)}.`);
      if (daysMap.get(`${rt.id}|${checkOut}`)?.closedToDeparture) e.push(`${rt.name}: no departures on ${fmtDate(checkOut)}.`);
      const nightly = [];
      let sub = 0;
      // Time offer live right now (booking time) for this room & rate.
      const live = pricing.liveOffer(rules, rt, plan, at);
      const offer = live && nights >= (live.rule.minNights || 1) ? live : null;
      if (live && !offer) notices.push(`${live.rule.name}: book at least ${live.rule.minNights} nights to get the sale price.`);
      let offerUsed = false;
      // Staff only: increase / decrease the room price for a range of nights (tax is worked out afterwards).
      const change = admin ? priceChangeOf(r.priceChange, checkIn, checkOut, { strict: !lenientChange }) : null;
      if (change?.error) e.push(`Room ${i + 1} price change: ${change.error}`);
      const ch = change && !change.error ? change : null;
      for (const d of dates) {
        const day = daysMap.get(`${rt.id}|${d}`);
        if (day?.closed) { e.push(`${rt.name} is sold out on ${fmtDate(d)}.`); break; }
        const np = nightPrice(plan, day, d, rules, rt);
        let rate = np.price;
        const inStay = offer && (!offer.rule.stayFrom || d >= offer.rule.stayFrom) && (!offer.rule.stayTo || d <= offer.rule.stayTo);
        if (inStay) { const sale = pricing.applyOffer(offer.slot, rate); if (sale < rate) { rate = sale; offerUsed = true; } }
        const before = rate;
        if (ch && d >= ch.from && d <= ch.to) rate = applyChange(rate, ch);
        const extraAdults = Math.max(0, adults - rt.baseOccupancy);
        const paidKids = ages.length ? ages.filter((a) => a >= childFree).length : Math.max(0, children);
        const extra = extraAdults * toMinor(rt.extraAdultPrice || 0) + paidKids * toMinor(rt.extraChildPrice || 0);
        nightly.push({ date: d, regular: np.price, rate, extra, total: rate + extra, festival: np.festival?.name || null, offer: offerUsed && before < np.price && inStay ? offer.rule.name : null, changed: rate !== before ? fromMinor(rate - before) : null });
        sub += rate + extra;
      }
      if (!e.length && !nightly.every((n) => n.rate > 0) && !admin) e.push(`${plan.name} has no price for some nights.`);
      wanted.set(rt.id, (wanted.get(rt.id) || 0) + 1);
      lines.push({ i, roomType: rt, plan, adults, children, childAges: ages, nightly, subtotal: sub, discount: 0, tax: 0, total: sub, errors: e, offer: offerUsed ? offer : null, priceChange: ch });
    });
    // Offer room limits: rooms already sold in this slot + rooms in this booking.
    const offerKeys = [...new Set(lines.filter((l) => l.offer?.slot.maxRooms).map((l) => l.offer.key))];
    if (offerKeys.length) {
      const sold = await pricing.soldByOffer(offerKeys, { excludeBookingId });
      const used = new Map();
      for (const l of lines) {
        if (!l.offer?.slot.maxRooms) continue;
        const n = (sold.get(l.offer.key) || 0) + (used.get(l.offer.key) || 0);
        if (n < l.offer.slot.maxRooms) { used.set(l.offer.key, (used.get(l.offer.key) || 0) + 1); continue; }
        // Sold out at the sale price → regular price for this room.
        notices.push(`${l.offer.rule.name}: all ${l.offer.slot.maxRooms} sale rooms are taken — ${l.roomType.name} is at the regular price.`);
        l.nightly.forEach((n2) => { n2.rate = n2.regular; n2.total = n2.rate + n2.extra; n2.offer = null; });
        l.subtotal = l.nightly.reduce((t, n2) => t + n2.total, 0);
        l.total = l.subtotal;
        l.offer = null;
      }
    }
    // Availability (all rooms of the same type together)
    for (const [rtId, n] of wanted) {
      const rt = roomTypes.find((x) => x.id === rtId);
      let minAvail = Infinity;
      let worst = null;
      for (const d of dates) {
        const day = daysMap.get(`${rtId}|${d}`);
        // Sellable (rooms to sell − out of order) − booked − held by allotments; the team may overbook up to the limit.
        const avail = sellableOn(rt, day) - (booked.get(`${rtId}|${d}`) || 0) - (allotted.get(`${rtId}|${d}`) || 0) + (admin && !day?.closed ? overbookOn(rt, day) : 0);
        if (avail < minAvail) { minAvail = avail; worst = d; }
      }
      if (minAvail < n) {
        const msg = minAvail <= 0 ? `${rt.name} is sold out on ${fmtDate(worst)}.` : `Only ${minAvail} ${rt.name} room${minAvail === 1 ? '' : 's'} left on ${fmtDate(worst)}.`;
        lines.filter((l) => l.roomType?.id === rtId).forEach((l) => { if (!l.errors.includes(msg)) l.errors.push(msg); });
      }
    }
    lines.forEach((l) => { if (l.errors.length) errors[`rooms.${l.i}`] = l.errors.join(' '); });
    const valid = lines.filter((l) => !l.errors.length);
    const subtotal = valid.reduce((t, l) => t + l.subtotal, 0);

    // Coupon (WooCommerce coupons: "Applies to" hotels, chosen hotels / room types, minimum nights, stay dates)
    let coupon = null;
    let discount = 0;
    let eligibleLines = valid;
    const code = clean(input.coupon, 64);
    if (code && valid.length) {
      const w = wc();
      if (!w) errors.coupon = 'Coupons are not available.';
      else {
        const cp = await w.findCoupon(code);
        const problem = cp ? await w.couponProblem(cp, { subtotal, lines: [{ uid: 'hotel', id: hotel.id, kind: hotel.entryUid }], email: input.email ? String(input.email).toLowerCase() : null }) : 'Coupon does not exist.';
        const hotelProblem = !problem && cp ? couponHotelProblem(cp, { valid, nights, checkIn, checkOut }) : null;
        if (problem) errors.coupon = problem;
        else if (hotelProblem) errors.coupon = hotelProblem;
        else if (cp.usageLimitPerUser && input.email && (await HotelBooking.count({ where: { couponCode: cp.code, customerEmail: String(input.email).toLowerCase(), status: { [Op.notIn]: ['cancelled'] }, ...(excludeBookingId ? { id: { [Op.ne]: excludeBookingId } } : {}) } })) >= cp.usageLimitPerUser) errors.coupon = `You have already used coupon “${cp.code}”.`;
        else {
          coupon = cp;
          // Only rooms of the chosen room types get the discount (none chosen = every room).
          const rt = (cp.roomTypeIds || []).map(Number);
          eligibleLines = rt.length ? valid.filter((l) => rt.includes(l.roomType.id)) : valid;
          const base = eligibleLines.reduce((t, l) => t + l.subtotal, 0);
          const amt = toMinor(cp.amount);
          if (cp.discountType === 'percent') discount = Math.round(base * Math.min(100, Number(cp.amount)) / 100);
          else if (cp.discountType === 'fixed_package') discount = amt * eligibleLines.reduce((t, l) => t + l.adults + l.children, 0);
          else if (cp.discountType === 'fixed_night') discount = amt * eligibleLines.reduce((t, l) => t + l.nightly.length, 0);
          else discount = amt;
          discount = Math.min(discount, base);
        }
      }
    }
    // Spread the discount over room-nights, then GST per room-night by slab.
    const kc = cfgFor(hotel?.entryUid); // this property type's settings (Hotels / Homestays & Villas)
    const slabs = taxSlabs(hotel?.entryUid);
    const tc = taxCfg(hotel?.entryUid);
    const inclusive = Boolean(tc.inclusive);
    let left = discount;
    const allNights = valid.flatMap((l) => l.nightly.map((n) => ({ l, n })));
    const eligibleSet = new Set(eligibleLines);
    const discNights = allNights.filter(({ l }) => eligibleSet.has(l));
    const discBase = discNights.reduce((t, { n }) => t + n.total, 0);
    const lastDisc = discNights[discNights.length - 1];
    allNights.forEach((item) => {
      const { l, n } = item;
      const on = eligibleSet.has(l);
      const share = !on ? 0 : item === lastDisc ? left : Math.round(discount * (discBase ? n.total / discBase : 0));
      left -= share;
      n.discount = share;
      const value = n.total - share;
      // The GST slab is decided on the room tariff for the night (before tax).
      const rate = tc.enabled === false ? 0 : inclusive ? inclusiveRate(slabs, n.total) : slabRate(slabs, n.total);
      n.taxRate = rate;
      n.tax = inclusive ? value - Math.round(value / (1 + rate / 100)) : Math.round(value * rate / 100);
      l.discount += share;
      l.tax += n.tax;
    });
    valid.forEach((l) => { l.total = l.subtotal - l.discount + (inclusive ? 0 : l.tax); });
    // Stay packages (Honeymoon package, Airport pickup …): input.extras [{ key, qty }]. A booking being
    // changed is re-priced with its own snapshot (options.extrasSnapshot — never from a request), so later price changes never alter it.
    const offered = extrasSnapshot ? offeredFromSnapshot(extrasSnapshot) : (hotel.stayPackages || []);
    const ex = priceStayPackages(offered, input.extras, { nights, guests: valid.reduce((t, l) => t + l.adults + l.children, 0), rooms: valid.length }, { enabled: tc.enabled !== false, inclusive });
    Object.assign(errors, ex.errors);
    const tax = valid.reduce((t, l) => t + l.tax, 0) + ex.tax;
    const total = valid.reduce((t, l) => t + l.total, 0) + ex.total;
    const roomTaxLines = Object.values(allNights.reduce((acc, { n }) => { const k = n.taxRate; acc[k] = acc[k] || { rate: k, amount: 0 }; acc[k].amount += n.tax; return acc; }, {}));
    const taxLines = Object.values([...roomTaxLines, ...ex.taxLines].reduce((acc, t) => { acc[t.rate] = acc[t.rate] || { rate: t.rate, amount: 0 }; acc[t.rate].amount += t.amount; return acc; }, {})).filter((t) => t.amount > 0 || t.rate > 0);

    // Payment modes (admin driven): pay online in full (Razorpay), pay part online + rest at the hotel, or pay at the hotel.
    // Each rate plan sets what it needs (full / deposit % / at hotel); Hotel settings switch modes on or off;
    // the guest may choose a mode that pays at least what the rate needs (input.payMode).
    const modes = payModesFor(valid, hotel?.entryUid);
    const payMode = modes.includes(input.payMode) ? input.payMode : modes[0] || 'online';
    let payNow = 0;
    valid.forEach((l) => {
      const pct = Number(l.plan.depositPercent) || Number(kc.partPercent) || 25;
      l.payNow = payMode === 'hotel' ? 0 : payMode === 'part' ? Math.round((l.total * pct) / 100) : l.total;
      payNow += l.payNow;
    });
    // Stay packages are paid like the rooms: in full online, the part-payment share, or at the hotel.
    if (ex.total) payNow += payMode === 'hotel' ? 0 : payMode === 'part' ? Math.round((ex.total * (Number(kc.partPercent) || 25)) / 100) : ex.total;
    // One cancellation policy per property type (Hotel settings / Homestays & Villas settings → Cancellation); non-refundable rates are charged in full.
    const nonRefundable = valid.some((l) => !l.plan.refundable);
    const cSlabs = cancelSlabs(hotel?.entryUid);
    const freeFrom = [...cSlabs].sort((a, b) => a.fromDays - b.fromDays).find((x) => Number(x.percent) === 0);
    const freeUntil = nonRefundable || !freeFrom ? null : addDays(checkIn, -freeFrom.fromDays);
    const policy = {
      refundable: !nonRefundable,
      slabs: nonRefundable ? [{ fromDays: 0, percent: 100 }] : cSlabs,
      freeCancellationUntil: freeUntil && freeUntil >= today() ? freeUntil : null,
      refundTo: 'wallet',
      text: nonRefundable ? 'Non-refundable: cancellations, changes and no-shows are charged in full.'
        : `${slabText(cSlabs, 'check-in')}. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a future package or hotel booking. No-shows are charged in full.`,
    };
    const ok = !Object.keys(errors).length && valid.length === lines.length;
    return {
      ok, errors, hotel, checkIn, checkOut, nights, lines, valid, coupon, inclusive,
      totals: { subtotal: subtotal + ex.subtotal, discount, tax, total, rooms: subtotal, extras: ex.subtotal }, taxLines, payNow: ok ? payNow : 0, payLater: ok ? total - payNow : 0, payMode, payModes: modes, policy, notices: [...new Set(notices)],
      extras: ex.lines,
      savings: valid.reduce((t, l) => t + l.nightly.reduce((u, n) => u + (n.regular - n.rate), 0), 0),
      adults: valid.reduce((t, l) => t + l.adults, 0), children: valid.reduce((t, l) => t + l.children, 0),
    };
  }

  function taxSlabs(uid = HOTEL_UID) {
    const tc = taxCfg(uid);
    if (tc.mode === 'flat') return [{ upTo: null, rate: Number(tc.rate) || 0 }];
    const s = tc.slabs;
    const arr = Array.isArray(s) && s.length ? s : [{ upTo: 1000, rate: 0 }, { upTo: 7500, rate: 5 }, { upTo: null, rate: 18 }];
    return [...arr].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  }
  /** Prices include tax: find the slab whose pre-tax tariff fits. */
  function inclusiveRate(slabs, gross) {
    for (const s of slabs) {
      const r = Number(s.rate) || 0;
      const pre = Math.round(gross / (1 + r / 100));
      if (s.upTo === null || s.upTo === undefined || pre <= toMinor(s.upTo)) return r;
    }
    return 0;
  }
  /** GST % for a room tariff per night (paise) — Indian slabs by default. */
  function slabRate(slabs, tariff) {
    for (const s of slabs) if (s.upTo === null || s.upTo === undefined || tariff <= toMinor(s.upTo)) return Number(s.rate) || 0;
    return 0;
  }

  /**
   * Totals as shown (minor units): Subtotal − Discount + GST = Total. With "Prices include GST" the subtotal (rooms +
   * stay packages) and the discount are shown before GST. extras: [{ tax, total }] in minor units.
   */
  function shownTotals({ subtotal, discount, tax, total, extras = [] }) {
    const p = presentTotals({ subtotal, discount, tax, total });
    const extraLines = extras.map((x) => (p.taxIncluded ? Math.round(x.total) - Math.round(x.tax) : Math.round(x.amount ?? (x.total - x.tax))));
    const ex = extraLines.reduce((t, v) => t + v, 0);
    return { ...p, rooms: p.subtotal - ex, extras: ex, extraLines };
  }
  /** shownTotals() of a saved booking. */
  const shownBooking = (b) => shownTotals({
    subtotal: toMinor(b.subtotal), discount: toMinor(b.discountTotal), tax: toMinor(b.taxTotal), total: toMinor(b.total),
    extras: (Array.isArray(b.extras) ? b.extras : []).map((x) => ({ amount: Math.round(Number(x.amount || 0) * 100), tax: Math.round(Number(x.tax || 0) * 100), total: Math.round(Number(x.total || 0) * 100) })),
  });
  const shownJson = (t) => ({ subtotal: fromMinor(t.subtotal), discount: fromMinor(t.discount), tax: fromMinor(t.tax), total: fromMinor(t.total), rooms: fromMinor(t.rooms), extras: fromMinor(t.extras), taxIncluded: fromMinor(t.taxIncluded), subtotalInclTax: fromMinor(t.subtotalInclTax), discountInclTax: fromMinor(t.discountInclTax) });

  function quoteJson(q) {
    const cur = currency();
    return {
      ok: q.ok,
      errors: q.errors,
      hotel: q.hotel ? { id: q.hotel.id, name: q.hotel.name, slug: q.hotel.slug, checkInTime: q.hotel.checkInTime, checkOutTime: q.hotel.checkOutTime } : null,
      checkIn: q.checkIn, checkOut: q.checkOut, nights: q.nights, currency: cur, pricesIncludeTax: q.inclusive,
      rooms: (q.lines || []).map((l) => ({
        roomTypeId: l.roomType?.id || null, roomType: l.roomType?.name || null, ratePlanId: l.plan?.id || null, ratePlan: l.plan?.name || null, mealPlan: l.plan?.mealPlan || null,
        adults: l.adults ?? null, children: l.children ?? null,
        nightly: (l.nightly || []).map((n) => ({ date: n.date, regularRate: fromMinor(n.regular ?? n.rate), rate: fromMinor(n.rate), extraGuests: fromMinor(n.extra), total: fromMinor(n.total), totalSplit: n.taxRate === undefined ? null : splitJson(n.total, n.taxRate, q.inclusive), festival: n.festival || null, offer: n.offer || null, priceChange: n.changed ?? null })),
        priceChange: l.priceChange ? { mode: l.priceChange.mode, value: l.priceChange.value, from: l.priceChange.from, to: l.priceChange.to } : null,
        offer: l.offer ? { name: l.offer.rule.name, badge: l.offer.rule.badge, endsAt: l.offer.endsAt, roomsLeft: l.offer.slot.maxRooms ?? null } : null,
        subtotal: fromMinor(l.subtotal || 0), discount: fromMinor(l.discount || 0), tax: fromMinor(l.tax || 0), total: fromMinor(l.total || 0), beforeTax: fromMinor((l.total || 0) - (l.tax || 0)), payNow: fromMinor(l.payNow || 0), errors: l.errors,
      })),
      coupon: q.coupon ? { code: q.coupon.code, type: q.coupon.discountType, typeLabel: COUPON_TYPES[q.coupon.discountType] || q.coupon.discountType, description: q.coupon.description || null, discount: fromMinor(q.totals.discount), roomTypeIds: q.coupon.roomTypeIds || [] } : null,
      // Subtotal − discount + taxes = total (with prices that include GST: rooms, stay packages, subtotal and discount before GST).
      totals: q.totals ? shownJson(shownTotals({ ...q.totals, extras: q.extras || [] })) : null,
      taxes: (q.taxLines || []).map((t) => ({ label: `${taxCfg().label || 'GST'} ${t.rate}%`, rate: t.rate, amount: fromMinor(t.amount) })),
      payNow: fromMinor(q.payNow || 0), payAtHotel: fromMinor(q.payLater || 0), payMode: q.payMode || null, payModes: (q.payModes || []).map((id) => ({ id, label: PAY_MODE_LABELS[id] })), savings: fromMinor(q.savings || 0), notices: q.notices || [],
      cancellationPolicy: q.policy || null,
      stayPackages: (q.extras || []).map((e) => ({ key: e.key, name: e.name, charge: e.charge, chargeLabel: e.chargeLabel, price: e.price, quantity: e.qty, units: e.units, amount: fromMinor(e.amount), amountBeforeTax: fromMinor(e.total - e.tax), taxRate: e.taxRate, tax: fromMinor(e.tax), total: fromMinor(e.total) })),
      availableStayPackages: (q.hotel?.stayPackages || []).filter((p) => p.active !== false).map((p) => ({ key: p.key, name: p.name, description: p.description, price: p.price, priceSplit: splitJson(Math.round(Number(p.price) * 100), taxCfg(q.hotel?.entryUid).enabled === false ? 0 : Number(p.taxRate ?? 18), q.inclusive), charge: p.charge, chargeLabel: CHARGE_TYPES[p.charge] || p.charge, maxQuantity: p.maxQty || 1 })),
    };
  }

  // ── Payments ─────────────────────────────────────────────────────────────────
  /** Payment modes switched on in Hotel settings (online = Razorpay in full, part = part online + rest at hotel, hotel = pay at the hotel). */
  const PAY_MODE_LABELS = { online: 'Pay online now (Razorpay)', part: 'Pay part online now, the rest at the hotel', hotel: 'Pay at the hotel' };
  const modesOn = (uid = HOTEL_UID) => {
    const c = cfgFor(uid);
    const m = c.payModes || {};
    return { online: m.online !== false, part: m.part !== false, hotel: m.hotel !== undefined ? m.hotel !== false : c.payAtHotel !== false };
  };
  /**
   * Modes the guest may choose for these rooms: a rate that must be prepaid only allows online; a deposit rate allows
   * part or online; a pay-at-hotel rate allows all three. The rate's own mode comes first (the default).
   */
  function payModesFor(lines, uid = HOTEL_UID) {
    const on = modesOn(uid);
    const own = { full: ['online'], deposit: ['part', 'online'], at_hotel: ['hotel', 'part', 'online'] };
    let allowed = ['hotel', 'part', 'online'];
    for (const l of lines) allowed = allowed.filter((m) => (own[l.plan.payment] || own.full).includes(m));
    const first = lines.length ? ({ full: 'online', deposit: 'part', at_hotel: 'hotel' }[lines.find((l) => l.plan.payment !== 'at_hotel')?.plan.payment || lines[0].plan.payment] || 'online') : 'online';
    const list = [first, ...allowed.filter((m) => m !== first)].filter((m) => allowed.includes(m) && on[m]);
    return list.length ? list : ['online']; // a rate that needs prepayment is always payable online
  }
  /** Payment methods for hotel bookings: Razorpay for what is paid now, Pay at the hotel when nothing is paid now. */
  function paymentMethods({ payNow, hotel = null }) {
    const out = [];
    const w = wc();
    if (payNow > 0 && w) for (const m of w.enabledPayments().filter((x) => x.id === 'razorpay')) out.push({ id: m.id, title: m.title });
    if (payNow === 0) out.push({ id: 'pay_at_hotel', title: cfgFor(hotel?.entryUid).payAtHotelTitle || 'Pay at the hotel' });
    return out;
  }
  const rpCfg = () => wcCfg().payments?.razorpay || {};
  const PAY_TITLES = { wallet: 'Wallet', razorpay: 'Razorpay', bacs: 'Direct bank transfer', pay_at_office: 'Pay at our office', pay_at_hotel: 'Pay at the hotel', cash: 'Cash', upi: 'UPI', card: 'Card (POS)', cheque: 'Cheque', other: 'Other' };

  function paymentStatusOf(b) {
    const paid = toMinor(b.amountPaid || 0);
    const refunded = toMinor(b.refundedTotal || 0);
    if (refunded > 0) return refunded >= paid ? 'refunded' : 'partially_refunded';
    if (paid <= 0) return 'unpaid';
    return paid >= toMinor(b.total) ? 'paid' : 'partially_paid';
  }

  // ── Bookings ─────────────────────────────────────────────────────────────────
  function guestInput(body) {
    const errors = {};
    const g = body.customer && typeof body.customer === 'object' ? body.customer : body;
    const name = clean(g.name ?? [g.firstName, g.lastName].filter(Boolean).join(' '), 160);
    const V = wc()?.messages;
    if (!V && (!name || name.length < 2)) errors['customer.name'] = 'Enter the guest name.';
    // Phone required, email optional (confirmation by email only when given), WhatsApp: same number or another one.
    const ct = contactInput({ email: g.email, phone: g.phone ?? g.phone_no, whatsappSame: g.whatsappSame, whatsapp: g.whatsapp }, { keys: { email: 'customer.email', phone: 'customer.phone', whatsapp: 'customer.whatsapp' } });
    Object.assign(errors, ct.errors);
    if (V) {
      // Admin rules (Store → Validation → Hotel booking — guest).
      if (errors['customer.phone'] === 'Enter the mobile / phone number.') errors['customer.phone'] = V.text('contact.phoneRequired');
      Object.assign(errors, V.check('hotelGuest', { name, email: ct.values.email, phone: ct.values.phone, specialRequests: body.specialRequests }, { existing: errors, keyOf: (k) => (k === 'specialRequests' ? 'specialRequests' : `customer.${k}`) }));
    }
    const guests = (Array.isArray(body.guests) ? body.guests : []).slice(0, 60).map((x) => ({ name: clean(typeof x === 'string' ? x : x?.name, 120), age: x?.age !== undefined && x?.age !== '' ? Number(x.age) : null })).filter((x) => x.name);
    const arrival = clean(body.arrivalTime, 20);
    if (arrival && !/^([01]\d|2[0-3]):[0-5]\d$/.test(arrival) && !/^(morning|afternoon|evening|night|late night|unknown)$/i.test(arrival)) errors.arrivalTime = 'Use 24-hour time, e.g. 15:30.';
    return {
      errors,
      values: { customerName: name, customerEmail: ct.values.email || null, customerPhone: ct.values.phone, phoneE164: ct.values.phoneE164, whatsappSame: ct.values.whatsappSame, customerWhatsapp: ct.values.whatsappSame ? null : ct.values.whatsapp, guests, specialRequests: text(body.specialRequests, 2000) || null, arrivalTime: arrival || null },
    };
  }

  /**
   * Create a booking (website / app / admin).
   * input: quote fields + customer { name, email, phone } + guests + specialRequests + arrivalTime + paymentMethod
   * opts: { user, admin, source, status, payment: { amount, method, ref }, ip }
   */
  async function createBooking(input, opts = {}) {
    const { user = null, admin = false } = opts;
    const g = guestInput(input);
    const at = opts.at || new Date(); // offers are priced at the moment of booking
    const q = await quote({ ...input, email: g.values.customerEmail }, { admin, at });
    const errors = { ...g.errors, ...q.errors };
    // Booked from an allotment (team): it must be active and for one of the booked room types and nights.
    let allotmentId = null;
    if (admin && input.allotmentId) {
      const A = ctx.manager?.get?.('woocommerce')?.models?.WcAllotment;
      const a = A ? await A.findByPk(Number(input.allotmentId)) : null;
      const rtIds = (input.rooms || []).map((r) => Number(r.roomTypeId));
      if (!a || a.status !== 'active' || a.subjectType !== 'hotel-room') errors.allotmentId = 'This allotment is not active.';
      else if (!rtIds.includes(a.subjectId)) errors.allotmentId = 'Choose the allotment’s room type.';
      else if (input.checkIn < a.dateFrom || addDays(input.checkOut, -1) > a.dateTo) errors.allotmentId = `The allotment covers the nights ${a.dateFrom} → ${a.dateTo}.`;
      else allotmentId = a.id;
    }
    // Wallet: the guest's key ({ wallet: { key, amount | 'max' } }), or the team for the picked customer (walletAmount).
    let walletUse = null;
    const W = wc();
    if (q.ok && W?.wallet && (input.wallet?.key || (admin && Number(input.walletAmount) > 0))) {
      try {
        walletUse = admin && !input.wallet?.key
          ? await W.wallet.usable({ customerId: Number(input.customerId) || null, request: input.walletAmount, totalMinor: q.totals.total, scope: 'hotel' })
          : await W.wallet.usable({ key: input.wallet.key, request: input.wallet.amount, totalMinor: q.totals.total, scope: 'hotel' });
        if (admin && input.walletAmount && walletUse.amount < toMinor(input.walletAmount)) errors.walletAmount = `At most ${money(walletUse.amount)} can be paid from the wallet here.`;
      } catch (err) { if (err instanceof ValidationError || err.status) errors[admin ? 'walletAmount' : 'wallet'] = err.details?.errors?.wallet || err.message; else throw err; }
    }
    const fromWallet = walletUse?.amount || 0;
    if (!q.ok || Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0] || 'Please check the booking.');
    const source = SOURCES[opts.source] ? opts.source : admin ? 'admin' : 'website';
    const onlineDue = Math.max(0, q.payNow - fromWallet); // paid online now (after the wallet)
    const methods = paymentMethods({ payNow: onlineDue, hotel: q.hotel });
    let method = clean(input.paymentMethod, 30);
    if (admin) method = method || (q.payNow > 0 ? 'pay_at_hotel' : 'pay_at_hotel');
    else {
      if (fromWallet > 0 && onlineDue === 0 && (!method || method === 'wallet' || !methods.some((m) => m.id === method))) method = q.payNow > 0 ? 'wallet' : 'pay_at_hotel';
      if (!method && methods.length === 1) method = methods[0].id;
      if (method !== 'wallet' && !methods.some((m) => m.id === method)) throw new ValidationError({ paymentMethod: methods.length ? `Choose a payment method: ${methods.map((m) => m.title).join(', ')}.` : 'Online payment is not set up yet — please contact us to book.' }, 'Choose a payment method.');
    }
    const c = cfgFor(q.hotel?.entryUid); // booking number prefix, holds, auto-confirm of this kind
    let status = 'pending';
    let holdMinutes = 0;
    if (admin) status = ['pending', 'confirmed', 'checked_in'].includes(opts.status) ? opts.status : 'confirmed';
    else if (method === 'razorpay') holdMinutes = Number(c.holdMinutes) || 30;
    else if (method === 'wallet') status = c.autoConfirm === false ? 'pending' : 'confirmed';
    else if (method === 'bacs' || method === 'pay_at_office') holdMinutes = (Number(c.offlineHoldHours) || 24) * 60;
    else status = c.autoConfirm === false ? 'pending' : 'confirmed'; // pay at hotel / nothing to pay now

    const booking = await sequelize.transaction(async (transaction) => {
      // Re-check availability inside the transaction (two guests booking the last room).
      const again = await quote({ ...input, email: g.values.customerEmail }, { admin, at });
      if (!again.ok) throw new ValidationError(again.errors, Object.values(again.errors)[0] || 'Rooms are no longer available.');
      const b = await HotelBooking.create({
        number: null, bookingKey: `hb_${randomToken(24)}`, hotelId: q.hotel.id, hotelName: q.hotel.name, allotmentId,
        customerName: g.values.customerName, customerEmail: g.values.customerEmail, customerPhone: g.values.customerPhone, customerWhatsapp: g.values.customerWhatsapp,
        checkIn: q.checkIn, checkOut: q.checkOut, nights: q.nights, roomsCount: q.valid.length, adults: q.adults, children: q.children,
        status, paymentStatus: 'unpaid', paymentMethod: method, paymentMethodTitle: methods.find((m) => m.id === method)?.title || PAY_TITLES[method] || method,
        currency: currency(), subtotal: dec(q.totals.subtotal), discountTotal: dec(q.totals.discount), taxTotal: dec(q.totals.tax), total: dec(q.totals.total), payNow: dec(q.payNow),
        amountPaid: '0.00', refundedTotal: '0.00', couponCode: q.coupon?.code || null, taxLines: q.taxLines.map((t) => ({ rate: t.rate, amount: fromMinor(t.amount) })),
        extras: q.extras.length ? toExtrasSnapshot(q.extras) : null,
        guests: g.values.guests, specialRequests: g.values.specialRequests, arrivalTime: g.values.arrivalTime, policy: q.policy, source,
        holdExpiresAt: holdMinutes ? new Date(Date.now() + holdMinutes * 60_000) : null, confirmedAt: status === 'confirmed' || status === 'checked_in' ? new Date() : null,
        checkedInAt: status === 'checked_in' ? new Date() : null, ip: opts.ip || null, createdById: user?.id || null, payments: [], refunds: [],
        notes: [{ at: new Date().toISOString(), by: user?.email || 'Guest', text: `Booking created (${SOURCES[source]}).` }],
      }, { transaction });
      b.number = `${clean(c.bookingPrefix, 10) || 'HB-'}${b.id + 1000}`;
      await b.save({ transaction });
      for (const l of q.valid) {
        await HotelBookingRoom.create({
          bookingId: b.id, hotelId: q.hotel.id, roomTypeId: l.roomType.id, ratePlanId: l.plan.id, roomTypeName: l.roomType.name, ratePlanName: l.plan.name, mealPlan: l.plan.mealPlan,
          checkIn: q.checkIn, checkOut: q.checkOut, adults: l.adults, children: l.children, childAges: l.childAges,
          nightly: l.nightly.map((n) => ({ date: n.date, regular: fromMinor(n.regular ?? n.rate), rate: fromMinor(n.rate), extra: fromMinor(n.extra), discount: fromMinor(n.discount || 0), tax: fromMinor(n.tax || 0), taxRate: n.taxRate, festival: n.festival || null, offer: n.offer || null, changed: n.changed ?? null })), priceChange: l.priceChange || null,
          subtotal: dec(l.subtotal), discount: dec(l.discount), tax: dec(l.tax), total: dec(l.total), active: true,
          offerKey: l.offer?.key || null, offerName: l.offer ? `${l.offer.rule.name} (${l.offer.slot.from}–${l.offer.slot.to})` : null,
        }, { transaction });
      }
      if (q.coupon) await wcModels().WcCoupon?.increment('usageCount', { by: 1, where: { id: q.coupon.id }, transaction });
      return b;
    });

    // Shared WooCommerce customer
    const w = wc();
    if (w) {
      const [firstName, ...rest] = booking.customerName.split(' ');
      // A customer picked in the admin form (same customer panel as WooCommerce orders) is linked as it is.
      const Wc = ctx.manager.get('woocommerce')?.models?.WcCustomer;
      // Picked in the admin form, or the signed-in customer (API customer sign-in): linked as it is.
      const pickedId = admin && Number(input.customerId) ? Number(input.customerId) : Number(opts.customerId) || null;
      const picked = pickedId && Wc ? await Wc.findByPk(pickedId).catch(() => null) : null;
      const cust = picked || await w.ensureCustomer({ email: booking.customerEmail, phone: booking.customerPhone, whatsappSame: !booking.customerWhatsapp, whatsapp: booking.customerWhatsapp, billing: { firstName, lastName: rest.join(' ') } }, { source: admin ? 'manual' : 'checkout', actor: user }).catch(() => null);
      if (cust) await booking.update({ customerId: cust.id });
    }
    // Payment recorded by the front desk while booking
    if (admin && opts.payment?.amount) await recordPayment(booking, opts.payment.amount, { method: opts.payment.method || method, ref: opts.payment.ref, user, silent: true });
    // Paid from the wallet (part or all of what is due now).
    if (fromWallet > 0) {
      const t = await W.wallet.debit(walletUse.customerId, fromWallet, { kind: 'payment', bookingId: booking.id, reason: `Paid for hotel booking ${booking.number}`, actor: user, ref: `pay:booking:${booking.id}` });
      if (!booking.customerId) await booking.update({ customerId: walletUse.customerId });
      await recordPayment(booking, fromMinor(fromWallet), { method: 'wallet', ref: `wallet-${t.id}`, user, silent: true });
    }

    let payment = { method, required: onlineDue > 0 && !admin, amount: fromMinor(onlineDue), ...(fromWallet ? { wallet: fromMinor(fromWallet) } : {}) };
    if (!admin && method === 'razorpay' && onlineDue > 0) {
      const rp = rpCfg();
      try {
        const rpOrder = await razorpay.createOrder({ keyId: rp.keyId, keySecret: openSecret(rp.keySecret), amountPaise: onlineDue, currency: booking.currency, receipt: booking.number, notes: { booking_number: booking.number, booking_key: booking.bookingKey, kind: 'hotel' } });
        await booking.update({ gatewayRef: rpOrder.id });
        payment = { ...payment, razorpay: { keyId: rp.keyId, orderId: rpOrder.id, amount: onlineDue, currency: booking.currency, name: wcCfg().storeName || config.brand?.name || config.appName, description: `${booking.hotelName} · ${booking.number}`, prefill: { name: booking.customerName, email: booking.customerEmail, contact: g.values.phoneE164 || '' } } };
      } catch (err) {
        await addNote(booking, `Razorpay order could not be created: ${clean(err.message, 300)}`);
        await setStatus(booking, 'cancelled', { note: 'Payment could not be started.', silent: true, reason: 'payment-error', fee: 0 });
        throw new HttpError(502, 'Payment could not be started. Please try again or choose another payment method.');
      }
    } else if (!admin && ['bacs', 'pay_at_office'].includes(method)) {
      payment = { ...payment, ...(w?.offlineInstructions(method) || {}) };
    }

    await audit({ action: 'booking.create', user, entityType: 'hotel-booking', entityId: booking.id, entityLabel: booking.number, after: bookingSnap(booking), meta: { hotel: booking.hotelName, source, nights: booking.nights, rooms: booking.roomsCount } });
    await hooks.run('hotel.bookingCreated', { booking, user, input: { referralCode: input?.referralCode || null, agentCode: input?.agentCode || null } }).catch(() => {});
    if (booking.status === 'confirmed') await sendGuestEmail(booking, 'confirmed');
    else if (method !== 'razorpay') await sendGuestEmail(booking, 'received');
    await sendAdminEmail(booking, 'new');
    return { booking, payment };
  }

  async function bookingRooms(b) {
    return HotelBookingRoom.findAll({ where: { bookingId: b.id }, order: [['id', 'ASC']] });
  }

  async function addNote(b, note, { by = 'System', customer = false } = {}) {
    b.notes = [...(b.notes || []), { at: new Date().toISOString(), by, text: clean(note, 2000), customer }];
    b.changed('notes', true);
    await b.save();
    return b;
  }

  /** Change status with the right side effects (inventory, timestamps, emails, audit). */
  async function setStatus(b, to, { user = null, note = '', silent = false, reason = '', fee = undefined, walletRefund = true } = {}) {
    if (!BOOKING_STATUSES[to]) throw new HttpError(400, 'Unknown status.');
    const from = b.status;
    if (from === to) return b;
    const allowed = {
      pending: ['confirmed', 'cancelled', 'checked_in'],
      confirmed: ['checked_in', 'cancelled', 'no_show', 'pending'],
      checked_in: ['checked_out', 'confirmed'],
      checked_out: ['checked_in'],
      cancelled: [],
      no_show: ['confirmed'],
    }[from] || [];
    if (!allowed.includes(to)) throw new HttpError(409, `A ${BOOKING_STATUSES[from].toLowerCase()} booking cannot be changed to ${BOOKING_STATUSES[to].toLowerCase()}.`);
    const t = today();
    if (to === 'checked_in' && b.checkIn > t) throw new HttpError(409, `Check-in is on ${fmtDate(b.checkIn)} — guests cannot check in earlier. Change the dates first.`);
    if (to === 'no_show' && b.checkIn > t) throw new HttpError(409, 'A no-show can be marked from the check-in date.');
    if (from === 'no_show' && to === 'confirmed') {
      // Re-open: rooms must still be free.
      const rooms = await bookingRooms(b);
      const q = await quote({ hotelId: b.hotelId, checkIn: b.checkIn, checkOut: b.checkOut, rooms: rooms.map((r) => ({ roomTypeId: r.roomTypeId, ratePlanId: r.ratePlanId, adults: r.adults, children: r.children })), ...extrasInput(b) }, { admin: true, excludeBookingId: b.id, extrasSnapshot: b.extras || null });
      const soldOut = Object.values(q.errors).find((m) => /sold out|left on/.test(m));
      if (soldOut) throw new HttpError(409, `Cannot re-open: ${soldOut}`);
    }
    const now = new Date();
    const patch = { status: to };
    if (to === 'confirmed' && !b.confirmedAt) patch.confirmedAt = now;
    if (to === 'confirmed' || to === 'checked_in') patch.holdExpiresAt = null;
    if (to === 'checked_in') patch.checkedInAt = now;
    if (to === 'checked_out') patch.checkedOutAt = now;
    if (to === 'cancelled' || to === 'no_show') {
      patch.cancelledAt = now;
      patch.cancelReason = clean(reason || note, 500) || null;
      const f = fee !== undefined ? toMinor(fee) : cancellationFee(b, to === 'no_show');
      patch.cancellationFee = dec(Math.max(0, Math.min(f, toMinor(b.total))));
    }
    await b.update(patch);
    // Cancelled: what was paid minus the charge goes to the guest's wallet.
    if (to === 'cancelled' && walletRefund !== false) {
      const back = Math.max(0, toMinor(b.amountPaid) - toMinor(b.refundedTotal) - toMinor(patch.cancellationFee || 0));
      if (back > 0 && wc()?.wallet) await refund(b, fromMinor(back), { reason: `Cancellation refund (${money(toMinor(patch.cancellationFee || 0), b.currency)} charge)`, user, toWallet: true, ref: `cancel:booking:${b.id}` }).catch((err) => addNote(b, `Wallet refund failed: ${err.message} — refund it by hand.`));
    }
    // Inventory: cancelled / no-show release the rooms; early check-out releases the remaining nights.
    if (to === 'cancelled' || to === 'no_show') await HotelBookingRoom.update({ active: false }, { where: { bookingId: b.id } });
    if (from === 'no_show' && to === 'confirmed') await HotelBookingRoom.update({ active: true }, { where: { bookingId: b.id } });
    if (to === 'checked_out' && b.checkOut > t) {
      await HotelBookingRoom.update({ checkOut: t > b.checkIn ? t : addDays(b.checkIn, 1) }, { where: { bookingId: b.id } });
      await addNote(b, `Early check-out — nights after ${fmtDate(t)} released.`, { by: user?.email || 'System' });
    }
    if (to === 'cancelled' && b.couponCode) await wcModels().WcCoupon?.decrement('usageCount', { by: 1, where: { code: b.couponCode, usageCount: { [Op.gt]: 0 } } }).catch(() => {});
    await addNote(b, `${BOOKING_STATUSES[from]} → ${BOOKING_STATUSES[to]}${note ? ` — ${clean(note, 500)}` : ''}${patch.cancellationFee && toMinor(patch.cancellationFee) ? ` (fee ${money(toMinor(patch.cancellationFee), b.currency)})` : ''}.`, { by: user?.email || 'System' });
    await audit({ action: 'booking.status', user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number, before: { status: from }, after: { status: to, cancellationFee: patch.cancellationFee }, meta: note ? { note } : undefined });
    await hooks.run('hotel.bookingStatus', { booking: b, from, to, user }).catch(() => {});
    if (!silent) {
      if (to === 'confirmed' && from === 'pending') await sendGuestEmail(b, 'confirmed');
      if (to === 'cancelled') { await sendGuestEmail(b, 'cancelled'); await sendAdminEmail(b, 'cancelled'); }
    }
    return b;
  }

  /** Hotel cancellation slabs (Hotel settings; default: free until 1 day before check-in, 100% on the day). */
  const cancelSlabs = (uid = HOTEL_UID) => { const c = cfgFor(uid).cancellation; return Array.isArray(c?.slabs) && c.slabs.length ? c.slabs : DEFAULT_HOTEL_SLABS; };
  const daysTo = (d) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000);
  /** % charged if the booking is cancelled today: non-refundable → 100; else the hotel slabs (days before check-in). */
  const cancelPercent = (b) => (b.policy && b.policy.refundable === false ? 100 : chargePercent(cancelSlabs(pricing.kindNow(b.hotelId)), daysTo(b.checkIn)));
  /**
   * Cancellation charge (paise): a % of what the guest has paid (the rest goes to their wallet).
   * No-show: the whole booking.
   */
  function cancellationFee(b, noShow = false) {
    if (noShow) return toMinor(b.total);
    const paid = Math.max(0, toMinor(b.amountPaid) - toMinor(b.refundedTotal));
    return Math.round((paid * cancelPercent(b)) / 100);
  }

  /** What a guest would be charged / get back (to the wallet) if they cancelled now. */
  function cancellationPreview(b) {
    const open = ['pending', 'confirmed'].includes(b.status);
    const fee = open ? cancellationFee(b) : null;
    const paid = Math.max(0, toMinor(b.amountPaid) - toMinor(b.refundedTotal));
    return {
      canCancel: open && b.checkIn >= today() && cfgOfHotelNow(b.hotelId).cancellation?.guestCanCancel !== false, days: daysTo(b.checkIn), percent: open ? cancelPercent(b) : null,
      paid: fromMinor(paid), fee: fee === null ? null : fromMinor(fee), refund: fee === null ? null : fromMinor(Math.max(0, paid - fee)), due: 0, refundTo: 'wallet',
      policy: b.policy, policyText: b.policy?.refundable === false ? b.policy.text : slabText(cancelSlabs(pricing.kindNow(b.hotelId)), 'check-in'),
    };
  }
  async function saveCancellation(body = {}, user = null) {
    const { slabs, errors } = readSlabs(body.slabs);
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const next = { slabs, guestCanCancel: body.guestCanCancel === 'on' || body.guestCanCancel === true };
    await ctx.setConfig({ ...cfg(), cancellation: next });
    await audit({ action: 'hotel.cancellation-policy', user, entityType: 'hotel-settings', entityLabel: 'Cancellation policy', after: next });
    return next;
  }

  async function recordPayment(b, amount, { method = 'cash', ref = '', user = null, silent = false, at = new Date() } = {}) {
    const amt = toMinor(amount);
    if (!amt || amt <= 0) throw new ValidationError({ amount: 'Enter the amount received.' }, 'Enter the amount received.');
    const due = toMinor(b.total) - toMinor(b.amountPaid);
    if (amt > due && !silent) throw new ValidationError({ amount: `Only ${money(due, b.currency)} is due.` }, `Only ${money(due, b.currency)} is due.`);
    b.payments = [...(b.payments || []), { id: randomToken(6), amount: fromMinor(amt), method, title: PAY_TITLES[method] || method, ref: clean(ref, 120) || null, at: new Date(at).toISOString(), by: user?.email || null }];
    b.changed('payments', true);
    b.amountPaid = dec(toMinor(b.amountPaid) + amt);
    b.paymentStatus = paymentStatusOf(b);
    if (!b.paidAt && b.paymentStatus === 'paid') b.paidAt = new Date();
    if (ref && !b.transactionId) b.transactionId = clean(ref, 120);
    await b.save();
    await addNote(b, `Payment received: ${money(amt, b.currency)} (${PAY_TITLES[method] || method}${ref ? `, ref ${clean(ref, 120)}` : ''}).`, { by: user?.email || 'System' });
    await audit({ action: 'booking.payment', user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number, after: { amountPaid: b.amountPaid, paymentStatus: b.paymentStatus }, meta: { amount: fromMinor(amt), method, ref: ref || null } });
    // Pending bookings are confirmed once the amount due at booking is in.
    if (b.status === 'pending' && toMinor(b.amountPaid) >= toMinor(b.payNow)) await setStatus(b, 'confirmed', { user, note: 'Payment received.' });
    return b;
  }

  async function refund(b, amount, { reason = '', viaGateway = false, user = null, toWallet = false, ref = null } = {}) {
    const amt = toMinor(amount);
    const max = toMinor(b.amountPaid) - toMinor(b.refundedTotal);
    if (!amt || amt <= 0) throw new ValidationError({ amount: 'Enter a refund amount.' }, 'Enter a refund amount.');
    if (amt > max) throw new ValidationError({ amount: `At most ${money(max, b.currency)} can be refunded.` }, `At most ${money(max, b.currency)} can be refunded.`);
    let gatewayRefundId = null;
    let walletTxnId = null;
    if (toWallet) {
      // To the guest's wallet (shared with packages).
      const w = wc();
      if (!w?.wallet) throw new HttpError(400, 'The wallet is not available.');
      if (!b.customerId) {
        const [firstName, ...rest] = String(b.customerName || '').split(' ');
        const cust = await w.ensureCustomer({ email: b.customerEmail, phone: b.customerPhone, billing: { firstName, lastName: rest.join(' ') } }, { source: 'checkout', actor: user }).catch(() => null);
        if (cust) await b.update({ customerId: cust.id });
      }
      const t = await w.wallet.credit(b.customerId, amt, { kind: String(ref || '').startsWith('cancel:') ? 'cancellation' : 'refund', reason: `${String(ref || '').startsWith('cancel:') ? 'Cancellation' : 'Refund'} of hotel booking ${b.number}${reason ? ` — ${clean(reason, 200)}` : ''}`, bookingId: b.id, actor: user, ref: ref || `refund:booking:${b.id}:${randomToken(6)}` });
      walletTxnId = t.id;
    } else if (viaGateway) {
      if (b.paymentMethod !== 'razorpay' || !b.transactionId) throw new HttpError(400, 'Only Razorpay payments can be refunded automatically. Record a manual refund instead.');
      const rp = rpCfg();
      const res = await razorpay.refund({ keyId: rp.keyId, keySecret: openSecret(rp.keySecret), paymentId: b.transactionId, amountPaise: amt, notes: { booking_number: b.number, reason: clean(reason, 200) } });
      gatewayRefundId = res.id;
    }
    b.refunds = [...(b.refunds || []), { id: randomToken(6), amount: fromMinor(amt), reason: clean(reason, 500), at: new Date().toISOString(), by: user?.email || null, gatewayRefundId, toWallet: Boolean(walletTxnId), walletTxnId }];
    b.changed('refunds', true);
    b.refundedTotal = dec(toMinor(b.refundedTotal) + amt);
    b.paymentStatus = paymentStatusOf(b);
    await b.save();
    await addNote(b, `Refunded ${money(amt, b.currency)}${walletTxnId ? ' to the guest\'s TripQuickly Wallet' : gatewayRefundId ? ` via Razorpay (${gatewayRefundId})` : ' (manual)'}${reason ? ` — ${clean(reason, 500)}` : ''}.`, { by: user?.email || 'System' });
    await audit({ action: 'booking.refund', user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number, after: { refundedTotal: b.refundedTotal, paymentStatus: b.paymentStatus }, meta: { amount: fromMinor(amt), viaGateway: Boolean(gatewayRefundId), reason: clean(reason, 500) || null } });
    return b;
  }

  async function verifyRazorpay({ bookingKey, razorpay_order_id: rpOrderId, razorpay_payment_id: paymentId, razorpay_signature: signature }) {
    // A payment started later (the rest of the booking) or the one made when booking.
    const po = rpOrderId ? await HotelPaymentOrder.findOne({ where: { rpOrderId: String(rpOrderId) } }) : null;
    const b = po ? await HotelBooking.findByPk(po.bookingId) : await HotelBooking.findOne({ where: { bookingKey: String(bookingKey || '') } });
    if (!b || b.bookingKey !== String(bookingKey || '') || (!po && (!b.gatewayRef || b.gatewayRef !== rpOrderId))) throw notFound('Booking');
    const ok = razorpay.verifyPayment({ razorpayOrderId: rpOrderId, razorpayPaymentId: paymentId, signature, keySecret: openSecret(rpCfg().keySecret) });
    if (!ok) { await addNote(b, `Razorpay signature check failed for payment ${clean(paymentId, 80)}.`); throw new HttpError(400, 'Payment could not be verified.'); }
    if (po) await captureBalance(b, po, paymentId, 'Razorpay payment verified.');
    else await capture(b, paymentId, 'Razorpay payment verified.');
    return b;
  }
  /** Razorpay webhook for hotel bookings (relayed by WooCommerce's webhook). */
  async function razorpayEvent({ event, rpOrderId, payment }) {
    if (!rpOrderId) return false;
    const po = await HotelPaymentOrder.findOne({ where: { rpOrderId: String(rpOrderId) } });
    const b = po ? await HotelBooking.findByPk(po.bookingId) : await HotelBooking.findOne({ where: { gatewayRef: rpOrderId } });
    if (!b) return false;
    if (['payment.captured', 'order.paid'].includes(event)) await (po ? captureBalance(b, po, payment?.id, `Razorpay webhook: ${event}.`) : capture(b, payment?.id, `Razorpay webhook: ${event}.`));
    else if (event === 'payment.failed') await addNote(b, `Razorpay payment failed: ${clean(payment?.error_description || 'unknown reason', 300)}.`);
    return true;
  }
  // The checkout callback and the webhook can arrive together: one capture per Razorpay order at a time.
  const capturing = new Map();
  const once = (key, fn) => {
    const prev = capturing.get(key) || Promise.resolve();
    const run = prev.then(fn, fn);
    capturing.set(key, run.catch(() => {}));
    run.finally(() => { if (capturing.get(key) === run) capturing.delete(key); }).catch(() => {});
    return run;
  };
  function capture(b, paymentId, note) {
    return once(`b:${b.id}`, async () => {
      await b.reload?.();
      if ((b.payments || []).some((p) => p.ref === paymentId)) return b; // already recorded
      if (b.status === 'cancelled') {
        await addNote(b, `Payment ${paymentId} arrived after the booking was cancelled — refund it or re-book.`);
        await sendAdminEmail(b, 'late-payment');
        return b;
      }
      const due = Math.max(0, toMinor(b.payNow) - toMinor(b.amountPaid));
      if (due > 0) await recordPayment(b, fromMinor(due), { method: 'razorpay', ref: paymentId, silent: true });
      await addNote(b, note);
      return b;
    });
  }
  /** A "pay the rest later" payment was paid: record exactly what Razorpay took. */
  function captureBalance(b, po, paymentId, note) {
    return once(`b:${b.id}`, async () => {
      await po.reload?.();
      await b.reload?.();
      if (po.status === 'paid' || (b.payments || []).some((p) => p.ref === paymentId)) return b;
      const amount = toMinor(po.amount);
      if (b.status === 'cancelled') {
        await po.update({ status: 'paid', paymentId: clean(paymentId, 120), paidAt: new Date(), note: 'Arrived after the booking was cancelled' });
        await addNote(b, `Payment ${paymentId} (${money(amount, b.currency)}) arrived after the booking was cancelled — refund it or re-book.`);
        await sendAdminEmail(b, 'late-payment');
        return b;
      }
      const due = Math.max(0, toMinor(b.total) - toMinor(b.amountPaid));
      await recordPayment(b, fromMinor(amount), { method: 'razorpay', ref: paymentId, silent: true });
      await po.update({ status: 'paid', paymentId: clean(paymentId, 120), paidAt: new Date() });
      await addNote(b, `${note} Paid online later: ${money(amount, b.currency)}.${amount > due ? ` That is ${money(amount - due, b.currency)} more than was due — refund the extra.` : ''}`);
      await hooks.run('hotel.bookingPaid', { booking: b, amount: fromMinor(amount), kind: 'balance' }).catch(() => {});
      return b;
    });
  }

  /** Can the guest pay (the rest of) this booking online now? → { ok, balance (paise), message } */
  function balancePayState(b) {
    const balance = Math.max(0, toMinor(b.total) - toMinor(b.amountPaid));
    const W = wc();
    const rpOn = Boolean(W && W.enabledPayments().some((m) => m.id === 'razorpay') && rpCfg().keyId && openSecret(rpCfg().keySecret));
    let message = null;
    if (cfgOfHotelNow(b.hotelId).payLaterOnline === false) message = 'Paying online after booking is switched off. Please pay at the hotel.';
    else if (!rpOn) message = 'Online payment is not set up — please pay at the hotel.';
    else if (!['pending', 'confirmed', 'checked_in'].includes(b.status)) message = 'This booking cannot be paid now.';
    else if (b.status === 'pending' && b.paymentMethod === 'razorpay' && toMinor(b.amountPaid) < toMinor(b.payNow)) message = 'Please finish the payment started when you booked.';
    else if (balance <= 0) message = 'Nothing is due on this booking.';
    return { ok: !message, balance, message };
  }

  /** Start a Razorpay payment for (part of) what is still due. amount in ₹ (optional, default = the whole balance). */
  async function startBalancePayment(b, { amount = null, source = 'api' } = {}) {
    const st = balancePayState(b);
    if (!st.ok) throw new HttpError(st.message.startsWith('Online payment is not set up') || st.message.startsWith('Paying online') ? 400 : 409, st.message);
    let amt = st.balance;
    if (amount !== null && amount !== undefined && amount !== '') {
      const a = toMinor(amount);
      if (!Number.isFinite(a) || a < 100) throw new ValidationError({ amount: `Enter at least ${money(100, b.currency)}.` }, `Enter at least ${money(100, b.currency)}.`);
      if (a > st.balance) throw new ValidationError({ amount: `Only ${money(st.balance, b.currency)} is due.` }, `Only ${money(st.balance, b.currency)} is due.`);
      amt = a;
    }
    const rp = rpCfg();
    const checkout = (po) => ({
      provider: 'razorpay', keyId: rp.keyId, razorpayOrderId: po.rpOrderId, amount: toMinor(po.amount), currency: po.currency,
      name: wcCfg().storeName || config.brand?.name || config.appName, description: `${b.hotelName} · ${b.number} · balance`,
      prefill: { name: b.customerName, email: b.customerEmail || '', contact: b.customerPhone || '' },
      verifyUrl: `/api/hotels/bookings/${b.bookingKey}/razorpay/verify`,
    });
    // Same amount asked again within 30 minutes (retry / double-tap): the same Razorpay order.
    const open = await HotelPaymentOrder.findOne({ where: { bookingId: b.id, status: 'created', amount: dec(amt), createdAt: { [Op.gt]: new Date(Date.now() - 30 * 60_000) } }, order: [['id', 'DESC']] });
    if (open) return checkout(open);
    let rpOrder;
    try {
      rpOrder = await razorpay.createOrder({ keyId: rp.keyId, keySecret: openSecret(rp.keySecret), amountPaise: amt, currency: b.currency, receipt: `${b.number}-B${Date.now().toString(36)}`.slice(0, 40), notes: { booking_number: b.number, booking_key: b.bookingKey, kind: 'hotel-balance' } });
    } catch (err) {
      await addNote(b, `Razorpay order for the balance could not be created: ${clean(err.message, 300)}`);
      throw new HttpError(502, 'Online payment could not be started. Please try again in a moment.');
    }
    const po = await HotelPaymentOrder.create({ bookingId: b.id, kind: 'balance', rpOrderId: rpOrder.id, amount: dec(amt), currency: b.currency, status: 'created', source: clean(source, 20) });
    await addNote(b, `Online payment started for ${money(amt, b.currency)} of the ${money(st.balance, b.currency)} still due (Razorpay ${rpOrder.id}).`);
    return checkout(po);
  }

  /** Invoice PDF of a booking (WooCommerce invoices). */
  /** WooCommerce invoice section of a booking: hotels | homestays. */
  const invoiceArea = (hotelId) => (pricing.kindNow(hotelId) === 'homestay-villa' ? 'homestays' : 'hotels');
  async function invoice(b, { by = null, count = true } = {}) {
    const W = wc();
    if (!W?.invoices) throw new HttpError(400, 'Invoices need the WooCommerce plugin.');
    const rooms = await bookingRooms(b);
    const h = await Hotel.findByPk(b.hotelId, { paranoid: false });
    const area = h?.entryUid === 'homestay-villa' ? 'homestays' : 'hotels';
    return W.invoices.hotelInvoice(b, { rooms, area, by, count, hotel: h ? { name: h.name, address: [h.address, h.city, h.state].filter(Boolean).join(', ') } : null });
  }

  /** Change dates / guests of an existing booking (same room types and plans). */
  async function modifyStay(b, body, user) {
    if (!['pending', 'confirmed'].includes(b.status)) throw new HttpError(409, 'Only pending or confirmed bookings can be changed.');
    const rooms = await bookingRooms(b);
    const req = rooms.map((r, i) => ({
      roomTypeId: r.roomTypeId, ratePlanId: r.ratePlanId,
      adults: body.rooms?.[i]?.adults ?? r.adults, children: body.rooms?.[i]?.children ?? r.children, childAges: r.childAges,
      priceChange: r.priceChange || null, // kept for the nights still inside the stay
    }));
    const checkIn = body.checkIn || b.checkIn;
    const checkOut = body.checkOut || b.checkOut;
    const q = await quote({ hotelId: b.hotelId, checkIn, checkOut, rooms: req, coupon: b.couponCode, email: b.customerEmail, ...extrasInput(b) }, { admin: true, excludeBookingId: b.id, at: new Date(b.createdAt), lenientChange: true, extrasSnapshot: b.extras || null });
    if (!q.ok) throw new ValidationError(q.errors, Object.values(q.errors)[0] || 'These dates are not available.');
    const before = bookingSnap(b);
    await sequelize.transaction(async (transaction) => {
      for (const [i, r] of rooms.entries()) {
        const l = q.valid[i];
        await r.update({
          checkIn, checkOut, adults: l.adults, children: l.children,
          nightly: l.nightly.map((n) => ({ date: n.date, regular: fromMinor(n.regular ?? n.rate), rate: fromMinor(n.rate), extra: fromMinor(n.extra), discount: fromMinor(n.discount || 0), tax: fromMinor(n.tax || 0), taxRate: n.taxRate, festival: n.festival || null, offer: n.offer || null, changed: n.changed ?? null })), priceChange: l.priceChange || null,
          subtotal: dec(l.subtotal), discount: dec(l.discount), tax: dec(l.tax), total: dec(l.total),
          offerKey: l.offer?.key || null, offerName: l.offer ? `${l.offer.rule.name} (${l.offer.slot.from}–${l.offer.slot.to})` : null,
        }, { transaction });
      }
      b.set({ checkIn, checkOut, nights: q.nights, adults: q.adults, children: q.children, subtotal: dec(q.totals.subtotal), discountTotal: dec(q.totals.discount), taxTotal: dec(q.totals.tax), total: dec(q.totals.total), taxLines: q.taxLines.map((t) => ({ rate: t.rate, amount: fromMinor(t.amount) })), payNow: dec(q.payNow), policy: q.policy, extras: q.extras.length ? toExtrasSnapshot(q.extras) : null });
      b.paymentStatus = paymentStatusOf(b);
      await b.save({ transaction });
    });
    await addNote(b, `Stay changed: ${fmtDate(before.checkIn)} – ${fmtDate(before.checkOut)} → ${fmtDate(checkIn)} – ${fmtDate(checkOut)}. New total ${money(toMinor(b.total), b.currency)}.`, { by: user?.email || 'System' });
    await audit({ action: 'booking.modify', user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number, before, after: bookingSnap(b) });
    await hooks.run('hotel.bookingModified', { booking: b, before, user }).catch(() => {});
    await sendGuestEmail(b, 'modified');
    return b;
  }

  async function updateGuest(b, body, user) {
    const g = guestInput(body);
    if (Object.keys(g.errors).length) throw new ValidationError(g.errors, 'Please fix the guest details.');
    const before = bookingSnap(b);
    await b.update({ customerName: g.values.customerName, customerEmail: g.values.customerEmail, customerPhone: g.values.customerPhone, customerWhatsapp: g.values.customerWhatsapp, guests: g.values.guests, specialRequests: g.values.specialRequests, arrivalTime: g.values.arrivalTime });
    const w = wc();
    if (w) { const cust = await w.ensureCustomer({ email: b.customerEmail, phone: b.customerPhone, billing: { firstName: b.customerName } }, { source: 'manual', actor: user }).catch(() => null); if (cust && cust.id !== b.customerId) await b.update({ customerId: cust.id }); }
    await audit({ action: 'booking.guest', user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number, before, after: bookingSnap(b) });
    return b;
  }

  /** Assign a room number at the front desk (no double assignment for overlapping stays). */
  async function assignRoom(b, bookingRoomId, roomNumber, user) {
    const r = await HotelBookingRoom.findOne({ where: { id: bookingRoomId, bookingId: b.id } });
    if (!r) throw notFound('Room');
    const rt = await RoomType.findByPk(r.roomTypeId, { paranoid: false });
    const num = clean(roomNumber, 20) || null;
    if (num && rt?.roomNumbers?.length && !rt.roomNumbers.includes(num)) throw new ValidationError({ roomNumber: `Room ${num} is not a ${rt.name} room (${rt.roomNumbers.join(', ')}).` }, `Room ${num} is not a ${rt.name} room.`);
    if (num) {
      const clash = await HotelBookingRoom.findOne({ where: { id: { [Op.ne]: r.id }, hotelId: r.hotelId, roomNumber: num, active: true, checkIn: { [Op.lt]: r.checkOut }, checkOut: { [Op.gt]: r.checkIn } } });
      if (clash) {
        const other = await HotelBooking.findByPk(clash.bookingId);
        if (other && HOLDING_STATUSES.includes(other.status)) throw new ValidationError({ roomNumber: `Room ${num} is already given to booking ${other.number} for overlapping nights.` }, `Room ${num} is taken.`);
      }
    }
    await r.update({ roomNumber: num });
    await addNote(b, num ? `Room ${num} assigned (${r.roomTypeName}).` : `Room number removed (${r.roomTypeName}).`, { by: user?.email || 'System' });
    return r;
  }

  /** Free rooms for an assignment dropdown. */
  async function freeRoomNumbers(r) {
    const rt = await RoomType.findByPk(r.roomTypeId, { paranoid: false });
    const nums = rt?.roomNumbers || [];
    if (!nums.length) return [];
    const taken = await HotelBookingRoom.findAll({ where: { id: { [Op.ne]: r.id }, hotelId: r.hotelId, roomNumber: nums, active: true, checkIn: { [Op.lt]: r.checkOut }, checkOut: { [Op.gt]: r.checkIn } } });
    const busy = new Set(taken.map((t) => t.roomNumber));
    return nums.filter((n) => !busy.has(n));
  }

  async function trashBooking(b, user) {
    if (HOLDING_STATUSES.includes(b.status)) throw new HttpError(409, 'Cancel the booking before moving it to the Trash.');
    await b.update({ deletedById: user?.id || null });
    await b.destroy();
    await audit({ action: 'booking.trash', user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number, before: bookingSnap(b) });
    return b;
  }
  async function restoreBooking(id, user) {
    const b = await HotelBooking.findByPk(id, { paranoid: false });
    if (!b) throw notFound('Booking');
    await b.restore();
    await b.update({ deletedById: null });
    await audit({ action: 'booking.restore', user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number });
    return b;
  }

  /** Release unpaid online holds (Razorpay / bank transfer) after the time limit. */
  async function releaseExpiredHolds() {
    // Not fully paid in time (a part may have come from the wallet — it goes back in full: fee 0).
    const stale = (await HotelBooking.findAll({ where: { status: 'pending', holdExpiresAt: { [Op.lt]: new Date() } }, limit: 200 })).filter((b) => toMinor(b.amountPaid) < toMinor(b.payNow));
    for (const b of stale) await setStatus(b, 'cancelled', { note: 'Not paid in time — rooms released.', reason: 'payment-timeout', fee: 0 });
    return stale.length;
  }

  // ── Reviews ──────────────────────────────────────────────────────────────────
  async function submitReview(bookingKey, body) {
    const b = await HotelBooking.findOne({ where: { bookingKey: String(bookingKey || '') } });
    if (!b) throw notFound('Booking');
    if (!(b.status === 'checked_out' || (b.status === 'confirmed' && b.checkOut <= today()))) throw new HttpError(409, 'You can review the hotel after your stay.');
    if (await HotelReview.findOne({ where: { bookingId: b.id }, paranoid: false })) throw new HttpError(409, 'You have already reviewed this stay. Thank you!');
    // Saved with the package reviews (WooCommerce → Reviews).
    return wc().reviews.createFromStay(b, body, { autoApprove: Boolean((await cfgOfHotel(b.hotelId)).autoApproveReviews) });
  }
  /** Average of approved reviews → hotel.ratingAvg / ratingCount (reviews live in WooCommerce → Reviews). */
  async function refreshRating(hotelId) {
    return wc().reviews.refreshRating('hotel', hotelId);
  }

  // ── Emails ───────────────────────────────────────────────────────────────────
  const SUBJECTS = {
    received: (b) => `Booking ${b.number} received — ${b.hotelName}`,
    confirmed: (b) => `Booking confirmed: ${b.hotelName}, ${fmtDate(b.checkIn)}`,
    modified: (b) => `Booking ${b.number} updated`,
    cancelled: (b) => `Booking ${b.number} cancelled`,
  };
  const INTROS = {
    received: 'We have received your booking request. We will confirm it as soon as the payment is received.',
    confirmed: 'Your stay is confirmed. Please carry a government photo ID for every adult guest at check-in.',
    modified: 'Your booking has been updated. The new details are below.',
    cancelled: 'Your booking has been cancelled. Any refund due will reach the original payment method within 5–7 working days.',
  };
  async function summary(b) {
    const rooms = await bookingRooms(b);
    const hotel = await Hotel.findByPk(b.hotelId, { paranoid: false });
    const rows = [
      ['Booking', b.number], ['Hotel', b.hotelName], ['Address', hotel ? [hotel.address, hotel.city, hotel.state].filter(Boolean).join(', ') : ''],
      ['Check-in', `${fmtDate(b.checkIn)} from ${hotel?.checkInTime || '14:00'}`], ['Check-out', `${fmtDate(b.checkOut)} by ${hotel?.checkOutTime || '11:00'}`],
      ['Nights', String(b.nights)], ['Guests', `${b.adults} adult${b.adults === 1 ? '' : 's'}${b.children ? `, ${b.children} child${b.children === 1 ? '' : 'ren'}` : ''}`],
      ...rooms.map((r, i) => [`Room ${i + 1}`, `${r.roomTypeName} — ${r.ratePlanName} (${MEAL_PLANS[r.mealPlan] || r.mealPlan})`]),
      ['Total', money(toMinor(b.total), b.currency)], ['Paid', money(toMinor(b.amountPaid), b.currency)],
      ['Balance', money(Math.max(0, toMinor(b.total) - toMinor(b.amountPaid) - (b.status === 'cancelled' ? toMinor(b.total) - toMinor(b.cancellationFee || 0) : 0)), b.currency)],
      ['Cancellation', b.policy?.text || ''],
    ].filter(([, v]) => v);
    return { text: rows.map(([k, v]) => `${k}: ${v}`).join('\n'), html: `<table cellpadding="4">${rows.map(([k, v]) => `<tr><td style="color:#666">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>` };
  }
  async function sendGuestEmail(b, kind) {
    if ((await cfgOfHotel(b.hotelId)).sendEmails === false || !b.customerEmail || !SUBJECTS[kind]) return;
    try {
      const s = await summary(b);
      const brand = wcCfg().storeName || config.brand?.name || config.appName;
      const mb = (await cfgOfHotel(b.hotelId)).manageBookingUrl;
      const link = mb ? `${mb}${mb.includes('?') ? '&' : '?'}key=${b.bookingKey}` : '';
      await mailService.send({
        to: b.customerEmail, subject: `${brand} — ${SUBJECTS[kind](b)}`,
        text: `Hi ${b.customerName},\n\n${INTROS[kind]}\n\n${s.text}${link ? `\n\nManage your booking: ${link}` : ''}\n\n${brand}`,
        html: `<p>Hi ${esc(b.customerName)},</p><p>${esc(INTROS[kind])}</p>${s.html}${link ? `<p><a href="${esc(link)}">Manage your booking</a></p>` : ''}<p>${esc(brand)}</p>`,
      });
    } catch (err) { console.error('[hotel] guest email failed:', err.message); }
  }
  async function sendAdminEmail(b, kind) {
    const to = (await cfgOfHotel(b.hotelId)).notifyEmails || wcCfg().adminEmail;
    if ((await cfgOfHotel(b.hotelId)).sendEmails === false || !to) return;
    try {
      const s = await summary(b);
      const subject = { new: `[New hotel booking] ${b.number} — ${b.hotelName}, ${fmtDate(b.checkIn)}`, cancelled: `[Cancelled] Hotel booking ${b.number}`, 'late-payment': `[Check] Payment after cancellation — ${b.number}` }[kind];
      const url = `${config.appUrl}/admin/plugins/hotel/bookings/${b.id}`;
      await mailService.send({ to, subject, text: `${subject}\n\nGuest: ${b.customerName}${b.customerEmail ? ` <${b.customerEmail}>` : ''} ${b.customerPhone || ''}\nStatus: ${BOOKING_STATUSES[b.status]}\n\n${s.text}\n\n${url}`, html: `<p><strong>${esc(subject)}</strong></p><p>Guest: ${esc(b.customerName)}${b.customerEmail ? ` &lt;${esc(b.customerEmail)}&gt;` : ''} ${esc(b.customerPhone || '')}</p>${s.html}<p><a href="${esc(url)}">Open the booking</a></p>` });
    } catch (err) { console.error('[hotel] admin email failed:', err.message); }
  }

  // ── Front desk & reports ─────────────────────────────────────────────────────
  /** hotelId: one id, a list of ids (a user's hotels) or null (all). */
  const hotelWhere = (hotelId) => (Array.isArray(hotelId) ? { hotelId: { [Op.in]: hotelId } } : hotelId ? { hotelId } : {});
  async function frontDesk(hotelId = null) {
    const t = today();
    const h = hotelWhere(hotelId);
    const [arrivals, departures, inHouse, pending] = await Promise.all([
      HotelBooking.findAll({ where: { ...h, checkIn: t, status: { [Op.in]: ['confirmed', 'pending'] } }, order: [['arrivalTime', 'ASC']] }),
      HotelBooking.findAll({ where: { ...h, checkOut: t, status: 'checked_in' } }),
      HotelBooking.findAll({ where: { ...h, status: 'checked_in' }, order: [['checkOut', 'ASC']] }),
      HotelBooking.findAll({ where: { ...h, status: 'pending' }, order: [['createdAt', 'DESC']], limit: 20 }),
    ]);
    const overdue = await HotelBooking.findAll({ where: { ...h, checkIn: { [Op.lt]: t }, status: 'confirmed' }, limit: 50 }); // no-show candidates
    const occ = await occupancy({ from: t, to: addDays(t, 7), hotelId });
    return { today: t, arrivals, departures, inHouse, pending, overdue, occupancy: occ };
  }

  /**
   * Numbers for the Front desk charts (graphical view): tonight's rooms, 14-night occupancy,
   * arrivals / departures per day, booked vs collected (30 days), payment state and sources of
   * upcoming stays, and a stay timeline. Money values are in minor units (paise).
   */
  async function frontDeskCharts(hotelId = null, { days = 14 } = {}) {
    const t = today();
    const h = hotelWhere(hotelId);
    const next7 = addDays(t, 7);
    const occ = await occupancy({ from: t, to: addDays(t, days), hotelId });
    const live = ['pending', 'confirmed', 'checked_in'];
    const [arrive7, depart7, upcoming, recent] = await Promise.all([
      HotelBooking.findAll({ where: { ...h, checkIn: { [Op.gte]: t, [Op.lt]: next7 }, status: { [Op.in]: ['pending', 'confirmed'] } } }),
      HotelBooking.findAll({ where: { ...h, checkOut: { [Op.gte]: t, [Op.lt]: next7 }, status: { [Op.in]: ['confirmed', 'checked_in'] } } }),
      HotelBooking.findAll({ where: { ...h, checkOut: { [Op.gt]: t }, checkIn: { [Op.lt]: addDays(t, 30) }, status: { [Op.in]: live } }, order: [['checkIn', 'ASC']] }),
      HotelBooking.findAll({ where: { ...h, updatedAt: { [Op.gte]: new Date(`${addDays(t, -30)}T00:00:00`) } } }),
    ]);
    // Tonight: staying on / arriving / free rooms.
    const tonight = occ.days[0] || { available: 0, sold: 0 };
    const arrivingRooms = arrive7.filter((b) => b.checkIn === t && b.status === 'confirmed').reduce((n, b) => n + b.roomsCount, 0);
    const departingRooms = depart7.filter((b) => b.checkOut === t && b.status === 'checked_in').reduce((n, b) => n + b.roomsCount, 0);
    const stayOn = Math.max(0, tonight.sold - arrivingRooms);
    const rooms = { available: tonight.available, sold: tonight.sold, stayOn, arriving: Math.min(arrivingRooms, tonight.sold), free: Math.max(0, tonight.available - tonight.sold), departing: departingRooms };
    // Arrivals / departures per day (rooms), next 7 days.
    const week = Array.from({ length: 7 }, (_, i) => addDays(t, i));
    const flow = week.map((d) => ({
      date: d,
      arrivals: arrive7.filter((b) => b.checkIn === d).reduce((n, b) => n + b.roomsCount, 0),
      departures: depart7.filter((b) => b.checkOut === d).reduce((n, b) => n + b.roomsCount, 0),
    }));
    // Booked (new bookings by day made) vs collected (payments received by day), last 30 days.
    const month = Array.from({ length: 30 }, (_, i) => addDays(t, i - 29));
    const booked = new Map(month.map((d) => [d, 0]));
    const collected = new Map(month.map((d) => [d, 0]));
    for (const b of recent) {
      const made = todayStr(new Date(b.createdAt));
      if (booked.has(made) && b.status !== 'cancelled') booked.set(made, booked.get(made) + toMinor(b.total));
      for (const p of Array.isArray(b.payments) ? b.payments : []) {
        const d = p?.at ? todayStr(new Date(p.at)) : null;
        if (d && collected.has(d) && Number(p.amount) > 0) collected.set(d, collected.get(d) + toMinor(p.amount));
      }
    }
    const money = month.map((d) => ({ date: d, booked: booked.get(d), collected: collected.get(d) }));
    // Upcoming stays (next 30 days): payment state + where they came from.
    const pay = { paid: 0, partially_paid: 0, unpaid: 0 };
    let due = 0;
    const sources = {};
    for (const b of upcoming) {
      const bal = Math.max(0, toMinor(b.total) - toMinor(b.amountPaid));
      due += bal;
      const k = bal <= 0 ? 'paid' : toMinor(b.amountPaid) > 0 ? 'partially_paid' : 'unpaid';
      pay[k] += 1;
      const s = SOURCES[b.source] || b.source || 'Other';
      sources[s] = (sources[s] || 0) + b.nights * b.roomsCount;
    }
    const bySource = Object.entries(sources).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    if (bySource.length > 6) { const rest = bySource.splice(5); bySource.push({ label: 'Other', value: rest.reduce((n, x) => n + x.value, 0) }); }
    // Stay timeline: in house now + arriving in the next 7 days (first 16).
    const stays = upcoming.filter((b) => b.status === 'checked_in' || b.checkIn < next7).slice(0, 16);
    return { today: t, days, occupancy: occ, rooms, flow, money, payment: pay, due, upcomingCount: upcoming.length, bySource, stays };
  }

  /** Occupancy, ADR, RevPAR per day and in total (rooms sold / rooms available). */
  async function occupancy({ from, to, hotelId = null }) {
    const rooms = await RoomType.findAll({ where: hotelWhere(hotelId), paranoid: false });
    const live = rooms.filter((r) => !r.deletedAt);
    const rIds = rooms.map((r) => r.id);
    const dates = nightsOf(from, to);
    const sold = rIds.length ? await HotelBookingRoom.findAll({ where: { roomTypeId: rIds, active: true, checkIn: { [Op.lt]: to }, checkOut: { [Op.gt]: from } } }) : [];
    const bookings = new Map((sold.length ? await HotelBooking.findAll({ where: { id: [...new Set(sold.map((s) => s.bookingId))] }, attributes: ['id', 'status'] }) : []).map((b) => [b.id, b.status]));
    const days = await dayMap(live.map((r) => r.id), from, to);
    const per = dates.map((d) => {
      const available = live.reduce((t, r) => { const day = days.get(`${r.id}|${d}`); return t + (day?.closed ? 0 : (day?.rooms ?? r.totalRooms)); }, 0);
      let soldN = 0;
      let revenue = 0;
      for (const s of sold) {
        if (!(s.checkIn <= d && s.checkOut > d) || !SOLD_STATUSES.includes(bookings.get(s.bookingId))) continue;
        soldN += 1;
        const n = (s.nightly || []).find((x) => x.date === d);
        if (n) revenue += toMinor(n.rate) + toMinor(n.extra) - toMinor(n.discount || 0);
      }
      return { date: d, available, sold: soldN, occupancy: available ? Math.round((soldN / available) * 1000) / 10 : 0, revenue: fromMinor(revenue), adr: soldN ? fromMinor(Math.round(revenue / soldN)) : 0, revpar: available ? fromMinor(Math.round(revenue / available)) : 0 };
    });
    const totalAvail = per.reduce((t, x) => t + x.available, 0);
    const totalSold = per.reduce((t, x) => t + x.sold, 0);
    const totalRev = per.reduce((t, x) => t + toMinor(x.revenue), 0);
    return { days: per, available: totalAvail, sold: totalSold, occupancy: totalAvail ? Math.round((totalSold / totalAvail) * 1000) / 10 : 0, revenue: fromMinor(totalRev), adr: totalSold ? fromMinor(Math.round(totalRev / totalSold)) : 0, revpar: totalAvail ? fromMinor(Math.round(totalRev / totalAvail)) : 0 };
  }

  async function report({ from, to, hotelId = null }) {
    const where = { createdAt: { [Op.gte]: new Date(`${from}T00:00:00`), [Op.lt]: new Date(`${to}T00:00:00`) }, ...hotelWhere(hotelId) };
    const made = await HotelBooking.findAll({ where });
    const sum = (arr, k) => arr.reduce((t, b) => t + toMinor(b[k] || 0), 0);
    const kept = made.filter((b) => b.status !== 'cancelled');
    const cancelled = made.filter((b) => b.status === 'cancelled');
    const by = (arr, key, label = (k) => k) => Object.values(arr.reduce((acc, b) => { const k = b[key] || '—'; acc[k] = acc[k] || { key: k, label: label(k), bookings: 0, revenue: 0, roomNights: 0 }; acc[k].bookings += 1; acc[k].revenue += toMinor(b.total); acc[k].roomNights += b.nights * b.roomsCount; return acc; }, {})).sort((a, b) => b.revenue - a.revenue);
    const leadDays = kept.map((b) => nightsBetween(String(b.createdAt.toISOString?.() || b.createdAt).slice(0, 10), b.checkIn)).filter((n) => n >= 0);
    return {
      from, to,
      bookings: made.length, confirmed: kept.length, cancelled: cancelled.length, cancellationRate: made.length ? Math.round((cancelled.length / made.length) * 1000) / 10 : 0,
      revenue: sum(kept, 'total'), collected: sum(made, 'amountPaid') - sum(made, 'refundedTotal'), tax: sum(kept, 'taxTotal'), discounts: sum(kept, 'discountTotal'), cancellationFees: sum(cancelled, 'cancellationFee'),
      roomNights: kept.reduce((t, b) => t + b.nights * b.roomsCount, 0), avgStay: kept.length ? Math.round((kept.reduce((t, b) => t + b.nights, 0) / kept.length) * 10) / 10 : 0,
      avgLead: leadDays.length ? Math.round(leadDays.reduce((t, n) => t + n, 0) / leadDays.length) : 0,
      byHotel: by(kept, 'hotelName'), bySource: by(kept, 'source', (k) => SOURCES[k] || k), byStatus: by(made, 'status', (k) => BOOKING_STATUSES[k] || k),
      occupancy: await occupancy({ from, to, hotelId }),
    };
  }

  // ── Public (website / apps) ──────────────────────────────────────────────────
  async function imageMap(idList) {
    const want = [...new Set(idList.filter(Boolean).map(Number))];
    if (!want.length) return new Map();
    const { Media } = ctx.models;
    const rows = Media ? await Media.findAll({ where: { id: want } }) : [];
    return new Map(rows.map((m) => [m.id, { id: m.id, url: m.url, alt: m.alternativeText || m.name, width: m.width, height: m.height, formats: m.formats || null }]));
  }
  const amenityList = (keys, catalog) => (keys || []).map((k) => ({ key: k, label: catalog[k] || String(k).replace(/[-_]+/g, ' ') }));

  const priceOnly = (from) => { if (!from) return null; const { sale, ...rest } = from; return rest; }; // eslint-disable-line no-unused-vars
  async function publicHotel(h, { images, categoriesById, locationsById, from = null } = {}) {
    const loc = h.locationId ? locationsById?.get(h.locationId) : null;
    return {
      id: h.id, slug: h.slug, name: h.name, propertyType: kindOf(h).key, propertyTypeLabel: kindOf(h).label, starRating: h.starRating, featured: h.featured,
      categories: (h.categoryIds || []).map((id) => categoriesById?.get(id)).filter(Boolean).map((c) => ({ id: c.id, name: c.name, slug: c.slug, kind: c.kind })),
      location: loc ? { id: loc.id, name: loc.name, slug: loc.slug, path: loc.fullPath } : null,
      address: { line: h.address, city: h.city, state: h.state, postcode: h.postcode, country: h.country }, geo: h.latitude !== null && h.latitude !== undefined ? { lat: Number(h.latitude), lng: Number(h.longitude) } : null,
      shortDescription: h.shortDescription, highlights: h.highlights || [],
      coverImage: images?.get(h.coverImageId) || null,
      rating: h.ratingCount ? { average: Number(h.ratingAvg), count: h.ratingCount } : null,
      amenities: amenityList(h.amenities, HOTEL_AMENITIES),
      checkInTime: h.checkInTime, checkOutTime: h.checkOutTime,
      fromPrice: priceOnly(from),
      ...(from?.sale || noSale()), // onSale, activeSale, sales, percentageOfSales, salesPriceSplit
      // Extras the guest can add when booking: send { extras: [{ key, qty }] } to /quote and /bookings.
      stayPackages: (h.stayPackages || []).filter((p) => p.active !== false).map((p) => ({ key: p.key, name: p.name, description: p.description, price: p.price, charge: p.charge, chargeLabel: CHARGE_TYPES[p.charge] || p.charge, maxQuantity: p.maxQty || 1, gstPercent: p.taxRate ?? 18, image: images?.get(p.imageId) || null })),
    };
  }

  /** Search: ?propertyType (hotel | homestay-villa)&q&location&city&stars&category&amenities&checkIn&checkOut&adults&children&rooms&minPrice&maxPrice&sort&page&pageSize */
  async function search(query = {}) {
    const where = { status: 'published' };
    const q = clean(query.q, 100);
    if (q) where[Op.or] = [{ name: { [Op.like]: `%${q}%` } }, { city: { [Op.like]: `%${q}%` } }, { state: { [Op.like]: `%${q}%` } }];
    if (query.city) where.city = clean(query.city, 100);
    const stars = list(query.stars).map(Number).filter((n) => n >= 1 && n <= 5);
    if (stars.length) where.starRating = stars;
    if (bool(query.featured)) where.featured = true;
    if (query.propertyType) { const uids = list(query.propertyType).map(uidForKind).filter(Boolean); where.entryUid = uids.length ? uids : '-'; } // unknown type → no results
    // The engine keeps slugs unique across Hotels and Homestays & Villas (homestay "india" may be "india-1" here),
    // so a value may be an engine id / slug or the slug of the content entry; limited to the property type when given.
    const kindUids = query.propertyType ? list(query.propertyType).map(uidForKind).filter(Boolean) : PROPERTY_UIDS;
    if (query.location) {
      const v = String(query.location);
      const locUids = kindUids.map((u) => PROPERTY_KINDS[u].locationUid);
      const all = await HotelLocation.findAll({ attributes: ['id', 'slug', 'entryUid', 'entryId'] });
      const contentSlug = await taxonomySlugs(locUids);
      const hits = all.filter((l) => (/^\d+$/.test(v) ? l.id === Number(v) : l.slug === v || (locUids.includes(l.entryUid) && contentSlug.get(`${l.entryUid}:${l.entryId}`) === v)));
      const ids = new Set();
      for (const l of hits) for (const id of await descendantIds(l.id)) ids.add(id);
      where.locationId = ids.size ? [...ids] : -1;
    }
    // Destination (Country › Zone › State › Place, parent logic): properties whose location — or a location above it —
    // is linked to that destination or to one below it (Hotel / Homestays & Villas Location → "destination" field).
    if (taxonomyTree.values(query.destination).length) {
      const dest = new Set();
      for (const set of await taxonomyTree.resolve('destination', query.destination)) set.forEach((id) => dest.add(id));
      const engineIds = new Set();
      for (const uid of kindUids.map((u) => PROPERTY_KINDS[u].locationUid)) {
        const model = registry.getModel(uid);
        if (!model?.rawAttributes?.destination_id) continue;
        const entries = await model.findAll({ attributes: ['id', 'destination_id'], raw: true });
        const tree = await taxonomyTree.rows(uid);
        const hit = new Set();
        for (const e of entries) if (e.destination_id && dest.has(e.destination_id)) taxonomyTree.descendants(tree, e.id).forEach((id) => hit.add(id));
        if (!hit.size) continue;
        for (const l of await HotelLocation.findAll({ where: { entryUid: uid, entryId: [...hit] }, attributes: ['id'] })) engineIds.add(l.id);
      }
      const keep = where.locationId === undefined ? [...engineIds] : [].concat(where.locationId).filter((id) => engineIds.has(id));
      where.locationId = keep.length ? keep : -1;
    }
    const minRating = Number(query.minRating);
    if (query.minRating !== undefined && query.minRating !== '' && Number.isFinite(minRating)) where.ratingAvg = { [Op.gte]: minRating };
    let rows = await Hotel.findAll({ where, order: [['featured', 'DESC'], ['sortOrder', 'ASC'], ['name', 'ASC']], limit: 2000 });
    // Categories: the property must be in EVERY listed category — each one including its sub-categories (parent logic).
    const cats = await categories();
    const wantCats = [];
    const catUids = kindUids.map((u) => PROPERTY_KINDS[u].categoryUid);
    const catSlug = list(query.category).length ? await taxonomySlugs(catUids) : new Map();
    for (const c of list(query.category)) {
      const hits = cats.filter((x) => x.slug === c || String(x.id) === c || (catUids.includes(x.entryUid || 'hotel-category') && catSlug.get(`${x.entryUid || 'hotel-category'}:${x.entryId}`) === c));
      if (!hits.length) continue; // unknown values are ignored (as before)
      const set = new Set();
      for (const hit of hits) for (const id of await categorySubtree(hit, cats)) set.add(id);
      wantCats.push(set);
    }
    if (wantCats.length) rows = rows.filter((h) => wantCats.every((set) => (h.categoryIds || []).some((id) => set.has(id))));
    const wantAm = list(query.amenities);
    if (wantAm.length) rows = rows.filter((h) => wantAm.every((a) => (h.amenities || []).includes(a)));

    // Prices & availability for the dates (or lowest base rate without dates)
    const hasDates = validDate(query.checkIn) && validDate(query.checkOut) && query.checkOut > query.checkIn;
    const adults = Math.max(1, Number(query.adults) || 2);
    const children = Math.max(0, Number(query.children) || 0);
    const roomsWanted = Math.max(1, Math.min(10, Number(query.rooms) || 1));
    const priced = [];
    for (const h of rows) {
      const best = await bestOffer(h, hasDates ? { checkIn: query.checkIn, checkOut: query.checkOut, adults, children, rooms: roomsWanted } : null);
      if (hasDates && !best) continue; // sold out for those dates
      priced.push({ h, best });
    }
    let out = priced;
    const minP = Number(query.minPrice);
    const maxP = Number(query.maxPrice);
    if (Number.isFinite(minP) && query.minPrice !== undefined && query.minPrice !== '') out = out.filter((x) => x.best && x.best.perNight >= minP);
    if (Number.isFinite(maxP) && query.maxPrice !== undefined && query.maxPrice !== '') out = out.filter((x) => x.best && x.best.perNight <= maxP);
    // Same names as the package list work too: price:asc, price:desc, rating:desc, stars:desc, name:asc.
    const sort = { 'price:asc': 'price', 'price:desc': '-price', 'rating:desc': 'rating', 'stars:desc': 'stars' }[String(query.sort || '')] || String(query.sort || '');
    if (sort === 'name:asc') out.sort((a, b) => String(a.h.name).localeCompare(String(b.h.name)));
    if (sort === 'price') out.sort((a, b) => (a.best?.perNight ?? Infinity) - (b.best?.perNight ?? Infinity));
    if (sort === '-price') out.sort((a, b) => (b.best?.perNight ?? -1) - (a.best?.perNight ?? -1));
    if (sort === 'rating') out.sort((a, b) => Number(b.h.ratingAvg || 0) - Number(a.h.ratingAvg || 0));
    if (sort === 'stars') out.sort((a, b) => (b.h.starRating || 0) - (a.h.starRating || 0));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize) || 12));
    const page = Math.max(1, Number(query.page) || 1);
    const slice = out.slice((page - 1) * pageSize, page * pageSize);
    const images = await imageMap(slice.map((x) => x.h.coverImageId));
    const locs = new Map((await HotelLocation.findAll()).map((l) => [l.id, l]));
    const catMap = new Map(cats.map((c) => [c.id, c]));
    const data = [];
    for (const x of slice) data.push(await publicHotel(x.h, { images, categoriesById: catMap, locationsById: locs, from: x.best }));
    return { data, meta: { pagination: { page, pageSize, total: out.length, pageCount: Math.max(1, Math.ceil(out.length / pageSize)) }, dates: hasDates ? { checkIn: query.checkIn, checkOut: query.checkOut, nights: nightsBetween(query.checkIn, query.checkOut) } : null } };
  }

  // ── Sale of a property (same fields as packages) ──
  const noSale = () => ({ onSale: false, activeSale: null, sales: [], ...saleFields(false) });
  const offerDays = (rule, price) => ({ price: fromMinor(price), startDate: rule.saleFrom, endDate: rule.saleTo });
  /** The running sale, with the room and rate it is for. regular / sale: paise per room-night as entered. */
  const activeOf = (offer, room, plan, regular, sale) => ({ ...offerDays(offer.rule, sale), offer: offer.rule.name, badge: offer.rule.badge || null, endsAt: offer.endsAt, minNights: offer.rule.minNights || 1, roomType: room?.name || null, ratePlan: plan?.name || null, regularPrice: fromMinor(regular) });
  /**
   * Time offers of a property on its base rates, lowest sale price first:
   *   live  — live right now [{ offer, room, plan, regular, sale }]; not when the stay dates are over, the sale rooms are taken, or the price is not lower
   *   sales — every offer once: { price, startDate, endDate, status, offer }
   */
  async function salesOfHotel(h, rooms, plans, at = new Date()) {
    const rules = plans.length ? (await pricing.loadRules(h.id)).filter((r) => r.kind === 'offer') : [];
    if (!rules.length) return { live: [], sales: [] };
    const rated = plans.map((plan) => ({ plan, room: rooms.find((r) => r.id === plan.roomTypeId), regular: toMinor(plan.baseRate) })).filter((x) => x.room && x.regular > 0);
    const sold = await pricing.soldByOffer(rules.flatMap((r) => (r.slots || []).map((x, i) => (x.maxRooms ? `${r.id}:${i}` : null)).filter(Boolean)));
    const live = [];
    for (const x of rated) {
      const offer = pricing.liveOffer(rules, x.room, x.plan, at);
      if (!offer || (offer.rule.stayTo && offer.rule.stayTo < today())) continue;
      if (offer.slot.maxRooms && (sold.get(offer.key) || 0) >= offer.slot.maxRooms) continue;
      const sale = pricing.applyOffer(offer.slot, x.regular);
      if (sale > 0 && sale < x.regular) live.push({ ...x, offer, sale });
    }
    live.sort((a, b) => a.sale - b.sale);
    const sales = [];
    for (const r of rules) {
      const now = live.find((x) => x.offer.rule.id === r.id);
      const prices = now ? [now.sale] : rated.filter((x) => pricing.inScope(r, x.room, x.plan)).flatMap((x) => (r.slots || []).map((sl) => pricing.applyOffer(sl, x.regular)).filter((v) => v > 0 && v < x.regular));
      if (!prices.length) continue;
      const st = pricing.ruleStatus(r, at).key;
      const status = now ? 'running' : st === 'upcoming' || st === 'today' || (st === 'done-today' && r.saleTo > today()) ? 'upcoming' : 'ended';
      sales.push({ ...offerDays(r, Math.min(...prices)), status, offer: r.name });
    }
    return { live, sales: uniqueSales(sales) };
  }
  /** Sale fields without dates: price per night of the cheapest rate with a live offer. */
  function saleNow({ live, sales }, uid) {
    const x = live[0];
    if (!x) return { ...noSale(), sales };
    const t = nightTax(x.sale, uid);
    const split = { price: fromMinor(t.gross - t.tax), tax: fromMinor(t.tax), total: fromMinor(t.gross), taxRate: t.rate };
    return { onSale: true, activeSale: activeOf(x.offer, x.room, x.plan, x.regular, x.sale), sales, ...saleFields(true, split, { regular: x.regular, sale: x.sale }) };
  }
  /** Sale fields of a priced stay (quote): per room-night, with the GST that was really worked out for it. */
  function saleOfStay(q, sales, roomsCount) {
    const line = q?.valid.find((l) => l.offer);
    if (!line || !(q.savings > 0)) return { ...noSale(), sales };
    const n = q.nights * roomsCount;
    const total = Math.round(q.totals.total / n);
    const tax = Math.round(q.totals.tax / n);
    const net = q.totals.total - q.totals.tax;
    const rates = [...new Set(q.valid.flatMap((l) => l.nightly.map((x) => x.taxRate)))];
    const split = { price: fromMinor(total - tax), tax: fromMinor(tax), total: fromMinor(total), taxRate: rates.length === 1 ? rates[0] : net > 0 ? Math.round((q.totals.tax / net) * 10000) / 100 : 0 };
    const sale = q.valid.reduce((t, l) => t + l.nightly.reduce((u, x) => u + x.rate, 0), 0);
    return { onSale: true, activeSale: activeOf(line.offer, line.roomType, line.plan, Math.round((sale + q.savings) / n), Math.round(sale / n)), sales, ...saleFields(true, split, { regular: sale + q.savings, sale }) };
  }

  /**
   * Regular price and sale price now for the admin tables (drafts and closed properties too), per night as entered:
   *   hotels Map(hotelId → px) · rooms Map(roomTypeId → px, its cheapest rate) · plans Map(planId → px)
   *   px = { regularPrice, salePrice, onSale, percentageOfSales, activeSale, sales }
   */
  async function tablePrices(hotelList) {
    const out = { hotels: new Map(), rooms: new Map(), plans: new Map() };
    if (!hotelList.length) return out;
    const allRooms = await RoomType.findAll({ where: { hotelId: hotelList.map((h) => h.id) } });
    const allPlans = allRooms.length ? await RatePlan.findAll({ where: { roomTypeId: allRooms.map((r) => r.id) } }) : [];
    for (const h of hotelList) {
      const rooms = allRooms.filter((r) => r.hotelId === h.id);
      const onSell = new Set(rooms.filter((r) => r.active).map((r) => r.id));
      const plans = allPlans.filter((p) => rooms.some((r) => r.id === p.roomTypeId));
      const { live, sales } = await salesOfHotel(h, rooms.filter((r) => r.active), plans.filter((p) => p.active && onSell.has(p.roomTypeId)));
      const px = (list, hits, saleList = []) => {
        const x = hits[0];
        const regular = list.map((p) => toMinor(p.baseRate)).filter((v) => v > 0);
        if (!x) return { regularPrice: regular.length ? fromMinor(Math.min(...regular)) : null, salePrice: null, onSale: false, percentageOfSales: null, activeSale: null, sales: saleList };
        return { regularPrice: fromMinor(x.regular), salePrice: fromMinor(x.sale), onSale: true, percentageOfSales: saleFields(true, {}, { regular: x.regular, sale: x.sale }).percentageOfSales, activeSale: activeOf(x.offer, x.room, x.plan, x.regular, x.sale), sales: saleList };
      };
      out.hotels.set(h.id, px(plans.filter((p) => p.active && onSell.has(p.roomTypeId)), live, sales));
      for (const r of rooms) out.rooms.set(r.id, px(plans.filter((p) => p.roomTypeId === r.id && p.active), live.filter((x) => x.room.id === r.id)));
      for (const p of plans) out.plans.set(p.id, px([p], live.filter((x) => x.plan.id === p.id)));
    }
    return out;
  }

  /** Lowest offer for a hotel: per night price (+ total when dates are given); `sale` = its sale fields. */
  async function bestOffer(h, stay) {
    const rooms = await RoomType.findAll({ where: { hotelId: h.id, active: true } });
    const plans = rooms.length ? await RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id), active: true } }) : [];
    const offers = await salesOfHotel(h, rooms, plans);
    if (!stay) {
      const prices = plans.map((p) => toMinor(p.baseRate)).filter((p) => p > 0);
      if (!prices.length) return null;
      const low = Math.min(...prices);
      const t = nightTax(low, h.entryUid);
      // perNightSplit: { price (before GST), tax (GST), total, taxRate } — "Price ₹x + GST ₹y".
      return { sale: saleNow(offers, h.entryUid), perNight: fromMinor(low), perNightSplit: { price: fromMinor(t.gross - t.tax), tax: fromMinor(t.tax), total: fromMinor(t.gross), taxRate: t.rate }, currency: currency(), taxesIncluded: Boolean(taxCfg(h.entryUid).inclusive) };
    }
    let best = null;
    let onSale = null; // the cheapest stay with a live offer (may be another room than the cheapest one)
    for (const r of rooms) {
      if (stay.adults > r.maxAdults * stay.rooms || stay.adults + stay.children > r.maxOccupancy * stay.rooms) continue;
      for (const p of plans.filter((x) => x.roomTypeId === r.id)) {
        const per = Math.ceil(stay.adults / stay.rooms);
        const kids = Math.ceil(stay.children / stay.rooms);
        const q = await quote({ hotelId: h.id, checkIn: stay.checkIn, checkOut: stay.checkOut, rooms: Array.from({ length: stay.rooms }, () => ({ roomTypeId: r.id, ratePlanId: p.id, adults: Math.min(per, r.maxAdults), children: Math.min(kids, r.maxChildren) })) });
        if (!q.ok) continue;
        if (q.valid.some((l) => l.offer) && (!onSale || q.totals.total < onSale.totals.total)) onSale = q;
        if (!best || q.totals.total < best.total) best = { total: q.totals.total, tax: q.totals.tax, roomType: r.name, ratePlan: p.name, nights: q.nights };
      }
    }
    const per = (v) => Math.round(v / best.nights / stay.rooms);
    return best ? { sale: saleOfStay(onSale, offers.sales, stay.rooms), perNight: fromMinor(per(best.total)), perNightSplit: { price: fromMinor(per(best.total) - per(best.tax)), tax: fromMinor(per(best.tax)), total: fromMinor(per(best.total)) }, total: fromMinor(best.total), totalSplit: { price: fromMinor(best.total - best.tax), tax: fromMinor(best.tax), total: fromMinor(best.total) }, roomType: best.roomType, ratePlan: best.ratePlan, currency: currency(), taxesIncluded: true } : null;
  }

  async function hotelBySlug(slug) {
    const h = await Hotel.findOne({ where: /^\d+$/.test(String(slug)) ? { id: Number(slug), status: 'published' } : { slug: String(slug), status: 'published' } });
    if (!h) throw notFound('Hotel');
    return h;
  }

  /** Full hotel page: photos, rooms, plans, policies, reviews; with dates → live prices & availability per room/plan. */
  async function hotelDetail(slug, query = {}) {
    const h = await hotelBySlug(slug);
    const rooms = await RoomType.findAll({ where: { hotelId: h.id, active: true }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
    const plans = rooms.length ? await RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id), active: true }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
    const images = await imageMap([h.coverImageId, ...(h.galleryIds || []), ...rooms.flatMap((r) => r.imageIds || [])]);
    const cats = new Map((await categories()).map((c) => [c.id, c]));
    const locs = new Map((await HotelLocation.findAll()).map((l) => [l.id, l]));
    const base = await publicHotel(h, { images, categoriesById: cats, locationsById: locs, from: await bestOffer(h, null) });
    const hasDates = validDate(query.checkIn) && validDate(query.checkOut) && query.checkOut > query.checkIn;
    const adults = Math.max(1, Number(query.adults) || 2);
    const children = Math.max(0, Number(query.children) || 0);
    let avail = null;
    if (hasDates) {
      const booked = await bookedMap(rooms.map((r) => r.id), query.checkIn, query.checkOut);
      const days = await dayMap(rooms.map((r) => r.id), query.checkIn, query.checkOut);
      avail = new Map(rooms.map((r) => [r.id, Math.min(...nightsOf(query.checkIn, query.checkOut).map((d) => { const day = days.get(`${r.id}|${d}`); return (day?.closed ? 0 : (day?.rooms ?? r.totalRooms)) - (booked.get(`${r.id}|${d}`) || 0); }))]));
    }
    const roomsOut = [];
    for (const r of rooms) {
      const rp = plans.filter((p) => p.roomTypeId === r.id);
      const offers = [];
      for (const p of rp) {
        const o = {
          ratePlanId: p.id, name: p.name, mealPlan: p.mealPlan, mealPlanLabel: MEAL_PLANS[p.mealPlan], acType: p.acType || 'ac', acTypeLabel: AC_TYPES[p.acType || 'ac'], refundable: p.refundable,
          freeCancelDays: p.refundable ? p.freeCancelDays : 0, payment: p.payment, paymentLabel: PAYMENT_RULES[p.payment], depositPercent: p.payment === 'deposit' ? p.depositPercent : null,
          minStay: p.minStay, fromPerNight: fromMinor(toMinor(p.baseRate)),
        };
        if (hasDates) {
          const q = await quote({ hotelId: h.id, checkIn: query.checkIn, checkOut: query.checkOut, rooms: [{ roomTypeId: r.id, ratePlanId: p.id, adults: Math.min(adults, r.maxAdults), children: Math.min(children, r.maxChildren) }] });
          o.available = q.ok;
          o.reasons = q.ok ? [] : Object.values(q.errors);
          if (q.ok) Object.assign(o, { offer: q.valid[0].offer ? { name: q.valid[0].offer.rule.name, badge: q.valid[0].offer.rule.badge, endsAt: q.valid[0].offer.endsAt } : null, savings: fromMinor(q.savings), festival: q.valid[0].nightly.find((n) => n.festival)?.festival || null, total: fromMinor(q.totals.total), totalSplit: { price: fromMinor(q.totals.total - q.totals.tax), tax: fromMinor(q.totals.tax), total: fromMinor(q.totals.total) }, perNight: fromMinor(Math.round(q.totals.total / q.nights)), perNightSplit: { price: fromMinor(Math.round((q.totals.total - q.totals.tax) / q.nights)), tax: fromMinor(Math.round(q.totals.total / q.nights) - Math.round((q.totals.total - q.totals.tax) / q.nights)), total: fromMinor(Math.round(q.totals.total / q.nights)) }, taxes: fromMinor(q.totals.tax), payNow: fromMinor(q.payNow), cancellationPolicy: q.policy.text, freeCancellationUntil: q.policy.freeCancellationUntil });
        }
        offers.push(o);
      }
      roomsOut.push({
        id: r.id, name: r.name, category: r.category, categoryLabel: ROOM_CATEGORIES[r.category] || r.category, description: r.description, bed: { type: r.bedType, label: BED_TYPES[r.bedType], count: r.beds },
        sizeSqft: r.sizeSqft, view: r.view, viewLabel: r.view ? (ROOM_VIEWS[r.view] || r.view) : null, occupancy: { base: r.baseOccupancy, maxAdults: r.maxAdults, maxChildren: r.maxChildren, max: r.maxOccupancy },
        extraAdultPrice: Number(r.extraAdultPrice), extraChildPrice: Number(r.extraChildPrice), smoking: r.smoking,
        amenities: amenityList(r.amenities, ROOM_AMENITIES), images: (r.imageIds || []).map((id) => images.get(id)).filter(Boolean),
        roomsLeft: avail ? Math.max(0, avail.get(r.id)) : null, offers,
      });
    }
    const reviewPage = wc() ? await wc().reviews.publicList('hotel', h.id, { perPage: 10 }) : { data: [], meta: {} };
    // Every field of the Hotel content entry — including fields added later in the Content-Type Builder.
    let details = null;
    if (h.entryId && ctx.registry?.has?.(kindOf(h).uid)) {
      details = await ctx.entryService.findOne(kindOf(h).uid, h.entryId, { populate: '*' }, { live: true }).catch(() => null);
    }
    return {
      ...base, entryId: h.entryId || null, details, description: h.description, gallery: (h.galleryIds || []).map((id) => images.get(id)).filter(Boolean), contact: { phone: h.phone, email: h.email },
      policies: { ...(h.policies || {}), childMaxAge: h.childMaxAge, childFreeAge: Number(cfgFor(h.entryUid).childFreeAge ?? 5) },
      rooms: roomsOut, dates: hasDates ? { checkIn: query.checkIn, checkOut: query.checkOut, nights: nightsBetween(query.checkIn, query.checkOut), adults, children } : null,
      reviews: reviewPage.data.map((r) => ({ ...r, date: r.createdAt })),
      reviewSummary: reviewPage.meta.summary || null,
    };
  }

  /** hotel | homestay-villa of a property (bookings answer it with the hotel). */
  const propertyOf = (hotelId) => { const k = kindOf({ entryUid: pricing.kindNow(hotelId) }); return { propertyType: k.key, propertyTypeLabel: k.label }; };
  async function publicBooking(b) {
    const rooms = await bookingRooms(b);
    return {
      number: b.number, key: b.bookingKey, status: b.status, statusLabel: BOOKING_STATUSES[b.status], paymentStatus: b.paymentStatus,
      hotel: { id: b.hotelId, name: b.hotelName, ...propertyOf(b.hotelId) }, checkIn: b.checkIn, checkOut: b.checkOut, nights: b.nights, adults: b.adults, children: b.children,
      guest: { name: b.customerName, email: b.customerEmail || null, phone: b.customerPhone, whatsappSame: !b.customerWhatsapp, whatsapp: b.customerWhatsapp || null }, guests: b.guests || [], specialRequests: b.specialRequests, arrivalTime: b.arrivalTime,
      rooms: rooms.map((r) => ({ roomType: r.roomTypeName, ratePlan: r.ratePlanName, mealPlan: r.mealPlan, adults: r.adults, children: r.children, total: Number(r.total), tax: Number(r.tax || 0), beforeTax: fromMinor(toMinor(r.total) - toMinor(r.tax || 0)), roomNumber: b.status === 'checked_in' ? r.roomNumber : null })),
      // Subtotal − discount + tax = total (with prices that include GST, subtotal and discount are shown before GST).
      currency: b.currency, ...(({ subtotal, discount, tax, total, taxIncluded, subtotalInclTax, discountInclTax }) => ({ subtotal, discount, tax, total, taxIncluded, subtotalInclTax, discountInclTax }))(shownJson(shownBooking(b))), amountPaid: Number(b.amountPaid), refunded: Number(b.refundedTotal),
      balance: Math.max(0, fromMinor(toMinor(b.total) - toMinor(b.amountPaid))), payNow: Number(b.payNow), paymentMethod: b.paymentMethodTitle,
      cancellation: cancellationPreview(b), createdAt: b.createdAt,
      // Pay the rest online later: POST /api/hotels/bookings/:key/pay → Razorpay Checkout payload.
      payOnline: (() => { const p = balancePayState(b); return { canPay: p.ok, balance: fromMinor(p.balance), url: p.ok ? `/api/hotels/bookings/${b.bookingKey}/pay` : null, message: p.ok ? null : p.message }; })(),
      invoice: wc()?.invoices ? await wc().invoices.info('hotel', b, `/api/hotels/bookings/${b.bookingKey}/invoice`, invoiceArea(b.hotelId)) : null,
      // The guest's wallet (secret key → GET /api/store/wallet/:key): cancellation refunds go here.
      wallet: b.customerId && wc()?.wallet ? await wc().wallet.walletOf(b.customerId).then((w) => ({ key: w.walletKey, balance: Number(w.balance) })).catch(() => null) : null,
    };
  }

  loadRoomOptions();
  return {
    allottedMap, allotmentNightsUsed, sellableOn, overbookOn, bookedMap, dayMap,
    roomOptions, loadRoomOptions, addRoomOptions, saveRoomOptions, roomOptionUsage, datePricesInput, datePriceFor,
    cfg, money, audit, bookingSnap, today, currency, wc, wcEnabled,
    cfgFor, KIND_SETTINGS, seedCategories, categories, categoryParents, taxonomySlugs, bestOffer, tablePrices, categorySubtree, saveCategory, locationTree, saveLocation, deleteLocation, descendantIds,
    hotelInput, saveHotel, getHotel, trashHotel, restoreHotel,
    saveRoomType, trashRoomType, saveRatePlan, deleteRatePlan, roomTypeInput, ratePlanInput, peakBooked,
    PAY_MODE_LABELS, payModesFor, CHANGE_MODES, taxCfg, nightTax, pricesToday, regularFrom, hotelLabel, pricing, ruleStatus, nightPrice, calendar, bulkUpdate, resetCalendar, addReview, bookedMap, nightRate, quote, quoteJson, taxSlabs, paymentMethods,
    createBooking, bookingRooms, addNote, setStatus, cancellationFee, cancellationPreview, cancelSlabs, saveCancellation, cancelPercent, recordPayment, refund, verifyRazorpay, razorpayEvent, shownBooking, shownTotals, balancePayState, startBalancePayment, invoice, invoiceArea, propertyOf,
    modifyStay, updateGuest, assignRoom, freeRoomNumbers, trashBooking, restoreBooking, releaseExpiredHolds,
    submitReview, refreshRating, sendGuestEmail, frontDesk, frontDeskCharts, occupancy, report,
    search, hotelDetail, hotelBySlug, publicBooking, imageMap, paymentStatusOf,
  };
}
