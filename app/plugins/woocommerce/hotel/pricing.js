/**
 * Hotel price rules
 * ─────────────────
 * Order for one room-night:
 *   1. rate plan price (weekday / weekend)
 *   2. festival price for that night (highest priority wins when festivals overlap)
 *   3. a price typed for that date in Inventory (always wins — it is the most specific)
 *   4. time offer live at the moment of booking (sale price for the room rate; extra guests are not discounted)
 *
 * Offers: one offer covers booking days (saleFrom–saleTo) and has one or more time slots per day,
 * each with its own sale price and optional room limit, e.g.
 *   10:00–12:00  ₹3,999 a night (first 5 rooms)
 *   15:00–17:00  25% off
 *   21:00–23:59  ₹500 off
 * Slots of one offer — and of different offers for the same rooms — must not overlap.
 * Times use the app time zone (APP_TIMEZONE).
 */
import { Op } from 'sequelize';
import { ValidationError, notFound } from '../../../services/errors.js';
import { ROOM_CATEGORIES, MEAL_PLANS, PROPERTY_KINDS, HOTEL_UID } from './catalog.js';

export const FESTIVAL_MODES = {
  fixed: 'Set the price to',
  increase_percent: 'Increase by %',
  increase_amount: 'Increase by ₹',
  decrease_percent: 'Decrease by %',
  decrease_amount: 'Decrease by ₹',
};
export const OFFER_MODES = { fixed: 'Sale price ₹ / night', percent_off: '% off', amount_off: '₹ off / night' };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toMinor = (v) => Math.round(Number(v || 0) * 100);
const weekday = (s) => new Date(`${s}T00:00:00Z`).getUTCDay();
const ids = (v) => [...new Set((Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : String(v).split(',')).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const validDate = (s) => DATE_RE.test(String(s || '')) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
/** Hotels a rule covers: [] = all hotels. (Rules made before "all hotels" have only hotelId.) */
export const hotelsOf = (rule) => ((rule.hotelIds || []).length ? rule.hotelIds.map(Number) : rule.hotelIds === null && Number(rule.hotelId) > 0 ? [Number(rule.hotelId)] : []);
/** Hotels and Homestays & Villas have separate rules: a rule only touches properties of its own kind (hotelUid). */
export const appliesToHotel = (rule, hotelId, hotelUid = HOTEL_UID) => { if ((rule.propertyUid || HOTEL_UID) !== hotelUid) return false; const h = hotelsOf(rule); return !h.length || h.includes(Number(hotelId)); };
const ruleUid = (body, existing) => existing?.propertyUid || (PROPERTY_KINDS[body?.propertyUid] ? body.propertyUid : HOTEL_UID);
/** Does the rule cover this room & rate? room = { id, category }, plan = { id, mealPlan }. */
const inScope = (rule, room, plan) => {
  const has = (list, v) => !(list || []).length || list.includes(v);
  return has(rule.roomTypeIds, room.id) && has(rule.ratePlanIds, plan.id) && has(rule.roomCategories, room.category) && has(rule.mealPlans, plan.mealPlan);
};
const slotLabel = (s) => `${s.from}–${s.to}`;

/** Apply a festival rule to a price (paise). */
export function applyFestival(rule, price) {
  const v = Number(rule.value || 0);
  switch (rule.mode) {
    case 'fixed': return toMinor(v);
    case 'increase_percent': return Math.round(price * (1 + v / 100));
    case 'increase_amount': return price + toMinor(v);
    case 'decrease_percent': return Math.max(0, Math.round(price * (1 - v / 100)));
    case 'decrease_amount': return Math.max(0, price - toMinor(v));
    default: return price;
  }
}

/** Apply an offer slot to a price (paise). A sale never raises the price. */
export function applyOffer(slot, price) {
  const v = Number(slot.value || 0);
  if (slot.mode === 'fixed') return Math.min(price, toMinor(v));
  if (slot.mode === 'percent_off') return Math.max(0, Math.round(price * (1 - v / 100)));
  if (slot.mode === 'amount_off') return Math.max(0, price - toMinor(v));
  return price;
}

/** Live / upcoming / ended for the admin list. */
export function ruleStatus(rule, now = new Date()) {
  if (!rule.active) return { key: 'off', label: 'Switched off' };
  const today = localDate(now);
  if (rule.kind === 'festival') {
    if (rule.stayTo < today) return { key: 'ended', label: 'Ended' };
    if (rule.stayFrom > today) return { key: 'upcoming', label: 'Upcoming' };
    return { key: 'live', label: 'In season now' };
  }
  if (rule.saleTo < today) return { key: 'ended', label: 'Ended' };
  if (rule.saleFrom > today) return { key: 'upcoming', label: 'Upcoming' };
  const t = localTime(now);
  const slot = (rule.slots || []).find((s) => s.from <= t && t < s.to);
  if (slot) return { key: 'live', label: `Live now · until ${slot.to}`, slot };
  const next = (rule.slots || []).filter((s) => s.from > t).sort((a, b) => a.from.localeCompare(b.from))[0];
  return next ? { key: 'today', label: `Today · next ${slotLabel(next)}` } : { key: 'done-today', label: 'Done for today' };
}

export function createPricing({ models, audit }) {
  const { HotelPriceRule, RoomType, RatePlan, HotelBookingRoom, Hotel } = models;
  const ORDER = [['priority', 'DESC'], ['id', 'DESC']];

  /** Kind of each hotel (hotel-property | homestay-villa); a hotel never changes kind, so it is kept once read. */
  const kinds = new Map();
  async function uidOf(hotelId) {
    const id = Number(hotelId);
    if (!kinds.has(id)) { const h = await Hotel.findByPk(id, { paranoid: false, attributes: ['id', 'entryUid'] }); kinds.set(id, h?.entryUid || HOTEL_UID); }
    return kinds.get(id);
  }
  /** Kind of a hotel without waiting: from memory (filled at start-up and when a hotel is made), else Hotel. */
  const kindNow = (hotelId) => kinds.get(Number(hotelId)) || HOTEL_UID;
  /** Read the kind of every hotel once (start-up), so kindNow() is always right. */
  async function warmKinds() { for (const h of await Hotel.findAll({ attributes: ['id', 'entryUid'], paranoid: false })) kinds.set(h.id, h.entryUid || HOTEL_UID); }
  Hotel.addHook('afterCreate', 'tq-kind-cache', (h) => { kinds.set(h.id, h.entryUid || HOTEL_UID); });
  async function hotelIdsOfKind(uid) { return (await Hotel.findAll({ where: { entryUid: uid }, attributes: ['id', 'entryUid'], paranoid: false })).map((h) => { kinds.set(h.id, h.entryUid); return h.id; }); }
  /** Active rules for one hotel (its own + those for all / several hotels of its kind). */
  const loadRules = async (hotelId) => { const uid = await uidOf(hotelId); return (await HotelPriceRule.findAll({ where: { active: true }, order: ORDER })).filter((r) => appliesToHotel(r, hotelId, uid)); };
  /** Every rule shown for a hotel filter in the admin (null = all rules); propertyUid = only that kind's rules. */
  const rulesFor = async (hotelId, { kind = null, propertyUid = null } = {}) => {
    const uid = hotelId ? await uidOf(hotelId) : null;
    return (await HotelPriceRule.findAll({ where: { ...(kind ? { kind } : {}), ...(propertyUid ? { propertyUid } : {}) }, order: ORDER })).filter((r) => !hotelId || appliesToHotel(r, hotelId, uid));
  };

  /** Festival that sets the price of this night (or null). */
  function festivalFor(rules, room, plan, date) {
    return rules.find((r) => r.kind === 'festival' && r.stayFrom <= date && date <= r.stayTo
      && (!(r.weekdays || []).length || r.weekdays.includes(weekday(date))) && inScope(r, room, plan)) || null;
  }

  /** Offer slot live at `at` for this room/plan (or null). */
  function liveOffer(rules, room, plan, at = new Date()) {
    const d = localDate(at);
    const t = localTime(at);
    for (const r of rules) {
      if (r.kind !== 'offer' || r.saleFrom > d || d > r.saleTo || !inScope(r, room, plan)) continue;
      const i = (r.slots || []).findIndex((s) => s.from <= t && t < s.to);
      if (i >= 0) return { rule: r, slot: r.slots[i], key: `${r.id}:${i}`, endsAt: `${d}T${r.slots[i].to}` };
    }
    return null;
  }

  /** Rooms already sold under each offer slot (cancelled bookings free their rooms). */
  async function soldByOffer(keys, { excludeBookingId = null } = {}) {
    if (!keys.length) return new Map();
    const rows = await HotelBookingRoom.findAll({ where: { offerKey: keys, active: true, ...(excludeBookingId ? { bookingId: { [Op.ne]: excludeBookingId } } : {}) }, attributes: ['offerKey'] });
    const m = new Map();
    rows.forEach((r) => m.set(r.offerKey, (m.get(r.offerKey) || 0) + 1));
    return m;
  }

  // ── Admin: save / delete ──
  /** Room-type and rate-plan ids a rule really covers (for overlap checks across hotels). */
  async function coverage(rule, cache) {
    const hotels = hotelsOf(rule);
    const rooms = cache.rooms.filter((r) => (!hotels.length || hotels.includes(r.hotelId)) && (!(rule.roomTypeIds || []).length || rule.roomTypeIds.includes(r.id)) && (!(rule.roomCategories || []).length || rule.roomCategories.includes(r.category)));
    const roomIds = new Set(rooms.map((r) => r.id));
    return new Set(cache.plans.filter((p) => roomIds.has(p.roomTypeId) && (!(rule.ratePlanIds || []).length || rule.ratePlanIds.includes(p.id)) && (!(rule.mealPlans || []).length || rule.mealPlans.includes(p.mealPlan))).map((p) => p.id));
  }

  async function ruleInput(body, existing = null) {
    const errors = {};
    const kind = existing?.kind || (body.kind === 'offer' ? 'offer' : 'festival');
    const v = { kind, propertyUid: ruleUid(body, existing) };
    const kindLabel = PROPERTY_KINDS[v.propertyUid].plural.toLowerCase();
    // Hotels: all (default) or chosen ones — of the rule's kind only (Hotels or Homestays & Villas)
    const allHotels = await Hotel.findAll({ where: { entryUid: v.propertyUid }, attributes: ['id', 'name'], paranoid: false });
    v.hotelIds = body.hotelScope === 'chosen' || (body.hotelScope === undefined && (body.hotelIds || []).length) ? ids(body.hotelIds).filter((id) => allHotels.some((h) => h.id === id)) : [];
    if (body.hotelScope === 'chosen' && !v.hotelIds.length) errors.hotelIds = `Choose at least one of the ${kindLabel}, or apply it to all ${kindLabel}.`;
    v.hotelId = v.hotelIds.length === 1 ? v.hotelIds[0] : 0;
    v.name = clean(body.name, 120);
    if (!v.name) errors.name = kind === 'festival' ? 'Enter a name, e.g. Diwali 2026.' : 'Enter a name, e.g. Weekend flash sale.';
    v.badge = clean(body.badge, 40) || null;
    const ofKind = new Set(allHotels.map((h) => h.id));
    const rooms = (await RoomType.findAll({ attributes: ['id', 'hotelId', 'category'] })).filter((r) => ofKind.has(r.hotelId));
    const plans = (await RatePlan.findAll({ attributes: ['id', 'roomTypeId', 'hotelId', 'mealPlan'] })).filter((p) => ofKind.has(p.hotelId));
    const inHotels = (hid) => !v.hotelIds.length || v.hotelIds.includes(hid);
    v.roomTypeIds = ids(body.roomTypeIds).filter((id) => rooms.some((r) => r.id === id && inHotels(r.hotelId)));
    v.ratePlanIds = ids(body.ratePlanIds).filter((id) => plans.some((p) => p.id === id && inHotels(p.hotelId)));
    v.roomCategories = [...new Set([].concat(body.roomCategories || []).map(String).filter((c) => ROOM_CATEGORIES[c]))];
    v.mealPlans = [...new Set([].concat(body.mealPlans || []).map(String).filter((m) => MEAL_PLANS[m]))];
    const covered = await coverage(v, { rooms, plans });
    if (!covered.size) errors.ratePlanIds = 'No room rate matches these hotels, room types, categories and meal plans — widen the choice.';
    v.active = body.active === undefined ? true : ['on', 'true', '1', true].includes(body.active);
    const stayFrom = String(body.stayFrom || '');
    const stayTo = String(body.stayTo || '');
    if (kind === 'festival') {
      if (!validDate(stayFrom)) errors.stayFrom = 'Choose the first night.';
      if (!validDate(stayTo)) errors.stayTo = 'Choose the last night.';
      if (!errors.stayFrom && !errors.stayTo && stayTo < stayFrom) errors.stayTo = 'Must be on or after the first night.';
      v.stayFrom = stayFrom; v.stayTo = stayTo;
      v.weekdays = [...new Set([].concat(body.weekdays ?? []).filter((d) => d !== '' && d !== null).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
      v.mode = FESTIVAL_MODES[body.mode] ? body.mode : 'increase_percent';
      const val = Number(body.value);
      if (!Number.isFinite(val) || val <= 0) errors.value = v.mode === 'fixed' ? 'Enter the festival price per night.' : 'Enter a number above 0.';
      else if (v.mode.endsWith('percent') && val > (v.mode.startsWith('decrease') ? 90 : 500)) errors.value = v.mode.startsWith('decrease') ? 'At most 90%.' : 'At most 500%.';
      else if (val > 1e7) errors.value = 'Too large.';
      v.value = Number.isFinite(val) ? val.toFixed(2) : null;
      const pr = Number(body.priority || 0);
      v.priority = Number.isInteger(pr) && pr >= -100 && pr <= 100 ? pr : 0;
      v.saleFrom = null; v.saleTo = null; v.slots = null; v.minNights = 1;
    } else {
      const saleFrom = String(body.saleFrom || '');
      const saleTo = String(body.saleTo || body.saleFrom || '');
      if (!validDate(saleFrom)) errors.saleFrom = 'Choose the sale day.';
      if (!validDate(saleTo)) errors.saleTo = 'Choose the last sale day.';
      if (!errors.saleFrom && !errors.saleTo && saleTo < saleFrom) errors.saleTo = 'Must be on or after the first sale day.';
      if (!errors.saleTo && !existing && saleTo < localDate(new Date())) errors.saleTo = 'The sale cannot end in the past.';
      v.saleFrom = saleFrom; v.saleTo = saleTo;
      // Optional: which nights the sale price is for (empty = any night)
      v.stayFrom = validDate(stayFrom) ? stayFrom : null;
      v.stayTo = validDate(stayTo) ? stayTo : null;
      if (stayFrom && !v.stayFrom) errors.stayFrom = 'Use a valid date or leave empty.';
      if (stayTo && !v.stayTo) errors.stayTo = 'Use a valid date or leave empty.';
      if (v.stayFrom && v.stayTo && v.stayTo < v.stayFrom) errors.stayTo = 'Must be on or after the first night.';
      const mn = Number(body.minNights || 1);
      if (!Number.isInteger(mn) || mn < 1 || mn > 30) errors.minNights = '1 to 30.'; else v.minNights = mn;
      // Time slots
      const raw = Array.isArray(body.slots) ? body.slots : Object.values(body.slots || {});
      const slots = [];
      raw.forEach((s, i) => {
        if (!s || (!s.from && !s.to && !s.value)) return; // empty row
        const e = [];
        const from = String(s.from || '').slice(0, 5);
        let to = String(s.to || '').slice(0, 5);
        if (to === '24:00') to = '23:59';
        if (!TIME_RE.test(from)) e.push('start time (HH:MM)');
        if (!TIME_RE.test(to)) e.push('end time (HH:MM)');
        if (TIME_RE.test(from) && TIME_RE.test(to) && to <= from) e.push('end after start (same day)');
        const mode = OFFER_MODES[s.mode] ? s.mode : 'fixed';
        const val = Number(s.value);
        if (!Number.isFinite(val) || val <= 0) e.push(mode === 'fixed' ? 'sale price' : 'discount');
        else if (mode === 'percent_off' && val > 90) e.push('at most 90% off');
        let maxRooms = null;
        if (s.maxRooms !== undefined && s.maxRooms !== null && s.maxRooms !== '') {
          const m = Number(s.maxRooms);
          if (!Number.isInteger(m) || m < 1 || m > 10000) e.push('room limit (whole number)'); else maxRooms = m;
        }
        if (e.length) errors[`slots.${i}`] = `Time slot ${i + 1}: check ${e.join(', ')}.`;
        else slots.push({ from, to, mode, value: Number(val.toFixed(2)), maxRooms, label: clean(s.label, 40) || null });
      });
      if (!slots.length && !Object.keys(errors).some((k) => k.startsWith('slots.'))) errors.slots = 'Add at least one time slot with its sale price.';
      slots.sort((a, b) => a.from.localeCompare(b.from));
      for (let i = 1; i < slots.length; i += 1) if (slots[i].from < slots[i - 1].to) errors.slots = `Time slots ${slotLabel(slots[i - 1])} and ${slotLabel(slots[i])} overlap — each time of day can have only one sale price.`;
      v.slots = slots;
      v.mode = null; v.value = null; v.weekdays = null; v.priority = 0;
      // Other offers for the same rooms must not run at the same time.
      if (!Object.keys(errors).length && v.active) {
        const others = await HotelPriceRule.findAll({ where: { kind: 'offer', active: true, propertyUid: v.propertyUid, ...(existing ? { id: { [Op.ne]: existing.id } } : {}) } });
        for (const o of others) {
          if (o.saleTo < v.saleFrom || o.saleFrom > v.saleTo) continue;
          const theirs = await coverage(o, { rooms, plans });
          if (![...theirs].some((pid) => covered.has(pid))) continue; // different rooms / hotels
          for (const a of slots) for (const b of o.slots || []) {
            if (a.from < b.to && b.from < a.to) errors.slots = `${slotLabel(a)} overlaps “${o.name}” (${slotLabel(b)}, ${o.saleFrom === o.saleTo ? o.saleFrom : `${o.saleFrom} – ${o.saleTo}`}) for the same rooms. Change the time or the rooms.`;
          }
        }
      }
    }
    return { values: v, errors };
  }

  async function saveRule(id, body, user) {
    const row = id ? await HotelPriceRule.findByPk(id) : null;
    if (id && !row) throw notFound('Price rule');
    const { values, errors } = await ruleInput(body, row);
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the highlighted fields.');
    const before = row ? row.get({ plain: true }) : null;
    const saved = row ? await row.update(values) : await HotelPriceRule.create({ ...values, createdById: user?.id || null });
    if (row) { for (const k of ['slots', 'weekdays', 'hotelIds', 'roomTypeIds', 'ratePlanIds', 'roomCategories', 'mealPlans']) saved.changed(k, true); await saved.save(); }
    const snap = (r) => r && ({ name: r.name, active: r.active, hotels: hotelsOf(r).length ? hotelsOf(r) : 'all', stayFrom: r.stayFrom, stayTo: r.stayTo, mode: r.mode, value: r.value, saleFrom: r.saleFrom, saleTo: r.saleTo, slots: r.slots, roomTypeIds: r.roomTypeIds, ratePlanIds: r.ratePlanIds, roomCategories: r.roomCategories, mealPlans: r.mealPlans });
    await audit({ action: `${saved.kind}.${row ? 'update' : 'create'}`, user, entityType: 'hotel-price-rule', entityId: saved.id, entityLabel: `${hotelsOf(saved).length ? `${hotelsOf(saved).length} hotel(s)` : 'All hotels'} · ${saved.name}`, before: snap(before), after: snap(saved) });
    return saved;
  }

  async function deleteRule(id, user) {
    const row = await HotelPriceRule.findByPk(id);
    if (!row) throw notFound('Price rule');
    await row.destroy();
    await audit({ action: `${row.kind}.delete`, user, entityType: 'hotel-price-rule', entityId: row.id, entityLabel: row.name });
    return row;
  }

  return { loadRules, rulesFor, uidOf, kindNow, warmKinds, hotelIdsOfKind, hotelsOf, appliesToHotel, festivalFor, liveOffer, inScope, soldByOffer, ruleInput, saveRule, deleteRule, ruleStatus, applyFestival, applyOffer };
}
