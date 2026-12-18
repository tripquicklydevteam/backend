/**
 * Rooms as Content-Type Builder components
 * ────────────────────────────────────────
 * The Hotel content type has a repeatable "Rooms" field (component hotel.room). Each room holds:
 *   • Inventory & occupancy (hotel.room-inventory) — rooms to sell, room numbers, guests, extra-guest prices, overbooking
 *   • Photos & amenities (hotel.room-media)
 *   • Rate plans (hotel.rate-plan, repeatable) with their special date prices (hotel.date-price, repeatable)
 *
 * The booking engine keeps its own tables (room types, rate plans) because availability, bookings and the
 * calendar point at them. On every save of a Hotel entry the Rooms field is checked (entry.beforeSave) and
 * then copied to those tables; the ids the engine gives each room and rate are written back into the entry,
 * so the next save updates the same room. Changes made elsewhere (old room pages, imports) are copied back
 * into the entry the same way.
 *
 * The fields are normal builder items: an admin can rename the descriptions, add fields or remove fields in the
 * Content-Type Builder. A field that is removed is simply no longer copied (the engine keeps its value).
 */
import { Op } from 'sequelize';
import { ValidationError } from '../../../services/errors.js';
import { addDays } from './service.js';
import { ROOM_CATEGORIES, BED_TYPES, ROOM_VIEWS, ROOM_AMENITIES, MEAL_PLANS, AC_TYPES, PAYMENT_RULES, HOTEL_UID, isPropertyUid } from './catalog.js';

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const ROOM_UID = 'hotel.room';
const C = { room: 'hotel.room', inv: 'hotel.room-inventory', media: 'hotel.room-media', plan: 'hotel.rate-plan', date: 'hotel.date-price' };

/** Enumeration fields that follow a Room options list (Hotels → Room options). */
const ENUM_LISTS = [
  { comp: C.room, field: 'category', list: 'roomCategories', obj: ROOM_CATEGORIES },
  { comp: C.room, field: 'bed_type', list: 'bedTypes', obj: BED_TYPES },
  { comp: C.room, field: 'view', list: 'roomViews', obj: ROOM_VIEWS },
  { comp: C.media, field: 'amenities', list: 'roomAmenities', obj: ROOM_AMENITIES },
  { comp: C.plan, field: 'meal_plan', list: 'mealPlans', obj: MEAL_PLANS },
];

/** Component definitions (in creation order: a component must exist before another one uses it). */
export function roomComponentDefs() {
  const labels = (o) => Object.values(o);
  const first = (o, k) => o[k] || Object.values(o)[0];
  return [
    {
      category: 'hotel', name: 'date-price', displayName: 'Special date price', icon: 'i:calendar',
      description: 'A different price per night for some dates (Diwali week, New Year…). Date ranges of one rate may not overlap.',
      attributes: [
        { name: 'label', type: 'string', maxLength: 80, description: 'e.g. Diwali week (shown to the team).' },
        { name: 'from', type: 'date', required: true, description: 'First night.' },
        { name: 'to', type: 'date', afterField: 'from', description: 'Last night. Empty = one night.' },
        { name: 'price', type: 'decimal', required: true, min: 0, description: 'Price per night for these dates.' },
      ],
    },
    {
      category: 'hotel', name: 'rate-plan', displayName: 'Rate plan', icon: 'i:tag',
      description: 'A way to sell the room: meals, price (normal / weekend / special dates), payment and cancellation.',
      attributes: [
        { name: 'name', type: 'string', required: true, maxLength: 120, description: 'e.g. Room with breakfast' },
        { name: 'meal_plan', type: 'enumeration', enum: labels(MEAL_PLANS), default: first(MEAL_PLANS, 'EP'), description: 'The list is managed in Hotels → Room options.' },
        { name: 'ac_type', type: 'enumeration', enum: labels(AC_TYPES), default: AC_TYPES.ac, allowNewValues: false, description: 'AC or Non AC room.' },
        { name: 'base_rate', type: 'decimal', required: true, min: 0, description: 'Normal price per night.' },
        { name: 'weekend_rate', type: 'decimal', min: 0, description: 'Price per night on weekend days. Empty = the normal price.' },
        { name: 'weekend_days', type: 'enumeration', multiple: true, enum: WEEKDAY_LABELS, default: ['Fri', 'Sat'], allowNewValues: false, description: 'Nights that use the weekend price.' },
        { name: 'date_prices', type: 'component', component: C.date, repeatable: true, max: 100, description: 'Special date price — wins over the normal and weekend price.' },
        { name: 'payment', type: 'enumeration', enum: labels(PAYMENT_RULES), default: PAYMENT_RULES.full, allowNewValues: false },
        { name: 'deposit_percent', type: 'integer', min: 1, max: 99, description: 'Only for “Pay a deposit”. Default 25.' },
        { name: 'refundable', type: 'boolean', default: true, description: 'Off = non-refundable (must be prepaid).' },
        { name: 'free_cancel_days', type: 'integer', min: 0, max: 365, default: 2, description: 'Free cancellation until this many days before check-in.' },
        { name: 'cancel_fee_percent', type: 'integer', min: 0, max: 100, default: 100, description: 'Fee after that, in % of the booking.' },
        { name: 'min_stay', type: 'integer', min: 1, max: 90, default: 1, description: 'Minimum nights.' },
        { name: 'max_stay', type: 'integer', min: 1, max: 365, description: 'Maximum nights. Empty = no limit.' },
        { name: 'min_advance_days', type: 'integer', min: 0, max: 365, default: 0, description: 'Book at least this many days ahead.' },
        { name: 'max_advance_days', type: 'integer', min: 1, max: 730, description: 'Book at most this many days ahead. Empty = no limit.' },
        { name: 'active', type: 'boolean', default: true, description: 'Off = not sold (kept for existing bookings).' },
        { name: 'rate_plan_id', type: 'integer', systemKey: true, description: 'Set by the system — links this rate to its bookings.' },
      ],
    },
    {
      category: 'hotel', name: 'room-inventory', displayName: 'Inventory & occupancy', icon: 'i:layers',
      description: 'How many rooms of this type you sell, room numbers, guests per room and extra-guest prices.',
      attributes: [
        { name: 'total_rooms', type: 'integer', min: 0, max: 5000, default: 1, description: 'Rooms of this type you sell each night. Day-by-day changes (stop-sell, out of order): Inventory calendar.' },
        { name: 'room_numbers', type: 'text', maxLength: 10000, description: 'Optional, comma-separated (101, 102, 103) — as many as the total rooms.' },
        { name: 'base_occupancy', type: 'integer', min: 1, max: 20, default: 2, description: 'Guests included in the price.' },
        { name: 'max_adults', type: 'integer', min: 1, max: 20, default: 2 },
        { name: 'max_children', type: 'integer', min: 0, max: 20, default: 1 },
        { name: 'max_occupancy', type: 'integer', min: 1, max: 40, default: 3, description: 'Adults + children together.' },
        { name: 'extra_adult_price', type: 'decimal', min: 0, default: 0, description: 'Per night, per adult above the included guests.' },
        { name: 'extra_child_price', type: 'decimal', min: 0, default: 0, description: 'Per night, per child above the included guests.' },
        { name: 'overbook_limit', type: 'integer', min: 0, max: 100, description: 'Rooms your team may sell over capacity per night (expected no-shows). Website bookings never overbook.' },
      ],
    },
    {
      category: 'hotel', name: 'room-media', displayName: 'Photos & amenities', icon: 'i:image',
      description: 'Photos of the room and what is in it.',
      attributes: [
        { name: 'photos', type: 'media', multiple: true, allowedTypes: ['images'] },
        { name: 'amenities', type: 'enumeration', multiple: true, enum: labels(ROOM_AMENITIES), description: 'The list is managed in Hotels → Room options; a new value added here joins it.' },
      ],
    },
    {
      category: 'hotel', name: 'room', displayName: 'Room', icon: 'i:bed',
      description: 'A room type of the hotel (Deluxe Room, Family Suite…) with its inventory, photos and rate plans.',
      attributes: [
        { name: 'name', type: 'string', required: true, maxLength: 120, description: 'e.g. Deluxe Room' },
        { name: 'category', type: 'enumeration', enum: labels(ROOM_CATEGORIES), default: first(ROOM_CATEGORIES, 'deluxe') },
        { name: 'bed_type', type: 'enumeration', enum: labels(BED_TYPES), default: first(BED_TYPES, 'double') },
        { name: 'beds', type: 'integer', min: 1, max: 20, default: 1 },
        { name: 'view', type: 'enumeration', enum: labels(ROOM_VIEWS) },
        { name: 'size_sqft', type: 'integer', min: 50, max: 20000, description: 'Room size in sq ft.' },
        { name: 'description', type: 'text', maxLength: 5000 },
        { name: 'smoking', type: 'boolean', default: false, description: 'Smoking allowed in this room.' },
        { name: 'active', type: 'boolean', default: true, description: 'Off = not sold (existing bookings stay).' },
        { name: 'inventory', type: 'component', component: C.inv, repeatable: false },
        { name: 'media', type: 'component', component: C.media, repeatable: false },
        { name: 'rate_plans', type: 'component', component: C.plan, repeatable: true, max: 30 },
        { name: 'room_id', type: 'integer', systemKey: true, description: 'Set by the system — links this room to its bookings and calendar.' },
      ],
    },
  ];
}

/** The "Rooms" field added to the Hotel content type. */
export const ROOMS_FIELD = { name: 'rooms', type: 'component', component: C.room, repeatable: true, max: 100, description: 'Room types with their inventory, photos & amenities and rate plans. Saved with the hotel.' };

// ── helpers ────────────────────────────────────────────────────────────────────
const blank = (v) => v === null || v === undefined || v === '';
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : blank(v) ? [] : [v]);
const num = (v) => (blank(v) || !Number.isFinite(Number(v)) ? null : Number(v));
const labelOf = (o, key) => (blank(key) ? null : o[key] || String(key));
/** Label (or key) → key of a live list; null when unknown. */
function keyOf(o, label) {
  if (blank(label)) return null;
  const s = String(label).trim();
  if (o[s]) return s;
  const hit = Object.entries(o).find(([, l]) => String(l).toLowerCase() === s.toLowerCase());
  return hit ? hit[0] : null;
}

/** Room-type error key → path inside a room item. */
const ROOM_ERR = {
  name: 'name', category: 'category', bedType: 'bed_type', beds: 'beds', sizeSqft: 'size_sqft', view: 'view', description: 'description',
  totalRooms: 'inventory.total_rooms', roomNumbers: 'inventory.room_numbers', baseOccupancy: 'inventory.base_occupancy', maxAdults: 'inventory.max_adults',
  maxChildren: 'inventory.max_children', maxOccupancy: 'inventory.max_occupancy', extraAdultPrice: 'inventory.extra_adult_price', extraChildPrice: 'inventory.extra_child_price',
  overbookLimit: 'inventory.overbook_limit', amenities: 'media.amenities', imageIds: 'media.photos',
};
const PLAN_ERR = {
  name: 'name', mealPlan: 'meal_plan', acType: 'ac_type', baseRate: 'base_rate', weekendRate: 'weekend_rate', weekendDays: 'weekend_days', datePrices: 'date_prices', refundable: 'refundable',
  freeCancelDays: 'free_cancel_days', cancelFeePercent: 'cancel_fee_percent', payment: 'payment', depositPercent: 'deposit_percent', minStay: 'min_stay', maxStay: 'max_stay',
  minAdvanceDays: 'min_advance_days', maxAdvanceDays: 'max_advance_days',
};

export function createRoomComponents(ctx, models, svc) {
  const { registry, hooks } = ctx;
  const { Hotel, RoomType, RatePlan, HotelBookingRoom } = models;
  const has = (comp, field) => Boolean(registry.getComponent(comp)?.attributes?.[field]);
  const enabled = (uid) => Boolean(registry.getSchema(uid)?.attributes?.rooms?.component === C.room);

  // ── engine → entry ──────────────────────────────────────────────────────────
  const planToItem = (p) => ({
    name: p.name, meal_plan: labelOf(MEAL_PLANS, p.mealPlan), ac_type: labelOf(AC_TYPES, p.acType || 'ac'), base_rate: num(p.baseRate), weekend_rate: num(p.weekendRate),
    weekend_days: (p.weekendDays || []).map((d) => WEEKDAY_LABELS[d]).filter(Boolean),
    date_prices: (p.datePrices || []).map((d) => ({ label: d.label || null, from: d.from, to: d.to && d.to !== d.from ? d.to : null, price: num(d.price) })),
    payment: labelOf(PAYMENT_RULES, p.payment), deposit_percent: p.payment === 'deposit' ? p.depositPercent : null, refundable: Boolean(p.refundable),
    free_cancel_days: p.freeCancelDays, cancel_fee_percent: p.cancelFeePercent, min_stay: p.minStay, max_stay: p.maxStay ?? null,
    min_advance_days: p.minAdvanceDays ?? 0, max_advance_days: p.maxAdvanceDays ?? null, active: Boolean(p.active), rate_plan_id: p.id,
  });
  const roomToItem = (r, plans) => ({
    name: r.name, category: labelOf(ROOM_CATEGORIES, r.category), bed_type: labelOf(BED_TYPES, r.bedType), beds: r.beds, view: labelOf(ROOM_VIEWS, r.view),
    size_sqft: r.sizeSqft ?? null, description: r.description || null, smoking: Boolean(r.smoking), active: Boolean(r.active),
    inventory: {
      total_rooms: r.totalRooms, room_numbers: (r.roomNumbers || []).join(', ') || null, base_occupancy: r.baseOccupancy, max_adults: r.maxAdults, max_children: r.maxChildren,
      max_occupancy: r.maxOccupancy, extra_adult_price: num(r.extraAdultPrice) ?? 0, extra_child_price: num(r.extraChildPrice) ?? 0, overbook_limit: r.overbookLimit ?? null,
    },
    media: { photos: (r.imageIds || []).map(Number).filter(Boolean), amenities: (r.amenities || []).map((k) => labelOf(ROOM_AMENITIES, k)) },
    rate_plans: plans.map(planToItem),
    room_id: r.id,
  });

  /** Rooms of a hotel as the value of the entry's Rooms field. */
  async function itemsFor(hotelId) {
    const rooms = await RoomType.findAll({ where: { hotelId }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
    const plans = rooms.length ? await RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
    return rooms.map((r) => roomToItem(r, plans.filter((p) => p.roomTypeId === r.id)));
  }

  /** Copy the engine's rooms into the Hotel entry (no entry hooks, so nothing loops). */
  async function pushRooms(hotelOrId) {
    const hotel = typeof hotelOrId === 'object' ? hotelOrId : await Hotel.findByPk(Number(hotelOrId), { paranoid: false });
    const uid = hotel?.entryUid || HOTEL_UID;
    if (!hotel?.entryId || !enabled(uid)) return false;
    const model = registry.getModel(uid);
    await model.update({ rooms: await itemsFor(hotel.id) }, { where: { id: hotel.entryId }, paranoid: false });
    return true;
  }
  async function pushAll() {
    let n = 0;
    for (const h of await Hotel.findAll({ where: { entryId: { [Op.ne]: null } }, paranoid: false })) if (await pushRooms(h)) n += 1;
    return n;
  }

  // ── entry → engine ──────────────────────────────────────────────────────────
  const roomBody = (r) => (r ? {
    name: r.name, category: r.category, bedType: r.bedType, beds: r.beds, sizeSqft: r.sizeSqft, view: r.view, description: r.description, smoking: r.smoking, active: r.active,
    totalRooms: r.totalRooms, roomNumbers: (r.roomNumbers || []).join(','), baseOccupancy: r.baseOccupancy, maxAdults: r.maxAdults, maxChildren: r.maxChildren, maxOccupancy: r.maxOccupancy,
    extraAdultPrice: r.extraAdultPrice, extraChildPrice: r.extraChildPrice, overbookLimit: r.overbookLimit, amenities: r.amenities || [], imageIds: r.imageIds || [],
  } : {});
  const planBody = (p) => (p ? {
    name: p.name, mealPlan: p.mealPlan, acType: p.acType, baseRate: p.baseRate, weekendRate: p.weekendRate, weekendDays: p.weekendDays, datePrices: p.datePrices || [], payment: p.payment,
    depositPercent: p.depositPercent, refundable: p.refundable, freeCancelDays: p.freeCancelDays, cancelFeePercent: p.cancelFeePercent, minStay: p.minStay, maxStay: p.maxStay,
    minAdvanceDays: p.minAdvanceDays, maxAdvanceDays: p.maxAdvanceDays, active: p.active,
  } : {});

  /**
   * Work out what a save of the Rooms field means for the engine.
   * → { rooms: [{ index, row, body, plans: [{ index, row, body }], removedPlans }], removed, errors, unknown }
   * `unknown`: labels typed in the editor that are not in Room options yet (added on save).
   * `keepMoney`: the user may not see prices → prices are kept as they are.
   */
  async function planSave(hotel, items, { keepMoney = false } = {}) {
    const existing = hotel ? await RoomType.findAll({ where: { hotelId: hotel.id } }) : [];
    const byId = new Map(existing.map((r) => [r.id, r]));
    const allPlans = existing.length ? await RatePlan.findAll({ where: { roomTypeId: existing.map((r) => r.id) } }) : [];
    const errors = {};
    const unknown = [];
    const used = new Set();
    const usedPlans = new Set();
    const out = [];
    const enumKey = (spec, label, path, keep = []) => {
      if (blank(label)) return null;
      const k = keyOf(spec.obj, label);
      if (k) return k;
      if (keep.includes(String(label))) return String(label); // a removed option this room still uses
      unknown.push({ list: spec.list, label: String(label).trim().slice(0, 80), path });
      return null;
    };
    const spec = (field) => ENUM_LISTS.find((e) => e.field === field);
    arr(items).forEach((raw, i) => {
      const item = obj(raw);
      const p = `rooms[${i}]`;
      const id = Number(item.room_id) || null;
      // A room id from another hotel, or a copy (⧉ Duplicate) of a room above → a new room.
      const row = id && byId.has(id) && !used.has(id) ? byId.get(id) : null;
      if (row) used.add(row.id);
      const body = roomBody(row);
      const set = (comp, field, key, val) => { if (has(comp, field)) body[key] = val; };
      set(C.room, 'name', 'name', item.name);
      if (has(C.room, 'category') && !blank(item.category)) body.category = enumKey(spec('category'), item.category, `${p}.category`, [row?.category]) || row?.category;
      if (has(C.room, 'bed_type') && !blank(item.bed_type)) body.bedType = enumKey(spec('bed_type'), item.bed_type, `${p}.bed_type`, [row?.bedType]) || row?.bedType;
      if (has(C.room, 'view')) body.view = blank(item.view) ? null : enumKey(spec('view'), item.view, `${p}.view`, [row?.view]) || row?.view || null;
      set(C.room, 'beds', 'beds', item.beds);
      set(C.room, 'size_sqft', 'sizeSqft', item.size_sqft);
      set(C.room, 'description', 'description', item.description);
      set(C.room, 'smoking', 'smoking', Boolean(item.smoking));
      if (has(C.room, 'active')) body.active = item.active !== false;
      if (has(C.room, 'inventory') && item.inventory) {
        const inv = obj(item.inventory);
        const iset = (field, key, val) => { if (has(C.inv, field)) body[key] = val; };
        iset('total_rooms', 'totalRooms', inv.total_rooms);
        iset('room_numbers', 'roomNumbers', String(inv.room_numbers || '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean).join(','));
        for (const [f, k] of [['base_occupancy', 'baseOccupancy'], ['max_adults', 'maxAdults'], ['max_children', 'maxChildren'], ['max_occupancy', 'maxOccupancy'], ['overbook_limit', 'overbookLimit']]) iset(f, k, inv[f]);
        if (!keepMoney) for (const [f, k] of [['extra_adult_price', 'extraAdultPrice'], ['extra_child_price', 'extraChildPrice']]) iset(f, k, inv[f]);
      }
      if (has(C.room, 'media') && item.media) {
        const m = obj(item.media);
        if (has(C.media, 'photos')) body.imageIds = arr(m.photos).map((x) => Number(obj(x).id || x)).filter(Boolean);
        if (has(C.media, 'amenities')) body.amenities = arr(m.amenities).map((l) => enumKey(spec('amenities'), l, `${p}.media.amenities`, row?.amenities || [])).filter(Boolean);
      }
      body.sortOrder = i;
      const { values, errors: e } = svc.roomTypeInput(body, row);
      for (const [k, msg] of Object.entries(e)) errors[`${p}.${ROOM_ERR[k] || k}`] = msg;
      const rowPlans = row ? allPlans.filter((x) => x.roomTypeId === row.id) : [];
      const plans = [];
      let removedPlans = [];
      if (has(C.room, 'rate_plans')) {
        const planIds = new Map(rowPlans.map((x) => [x.id, x]));
        arr(item.rate_plans).forEach((rawPlan, j) => {
          const it = obj(rawPlan);
          const pp = `${p}.rate_plans[${j}]`;
          const pid = Number(it.rate_plan_id) || null;
          const prow = pid && planIds.has(pid) && !usedPlans.has(pid) ? planIds.get(pid) : null;
          if (prow) usedPlans.add(prow.id);
          const b = planBody(prow);
          const pset = (field, key, val) => { if (has(C.plan, field)) b[key] = val; };
          pset('name', 'name', it.name);
          if (has(C.plan, 'meal_plan') && !blank(it.meal_plan)) b.mealPlan = enumKey(spec('meal_plan'), it.meal_plan, `${pp}.meal_plan`, [prow?.mealPlan]) || prow?.mealPlan;
          if (has(C.plan, 'ac_type') && !blank(it.ac_type)) b.acType = keyOf(AC_TYPES, it.ac_type) || prow?.acType || 'ac';
          if (!keepMoney || !prow) {
            pset('base_rate', 'baseRate', it.base_rate);
            pset('weekend_rate', 'weekendRate', it.weekend_rate);
            if (has(C.plan, 'date_prices')) b.datePrices = arr(it.date_prices).map((d) => ({ from: obj(d).from, to: obj(d).to, price: obj(d).price, label: obj(d).label }));
          }
          if (has(C.plan, 'weekend_days')) b.weekendDays = arr(it.weekend_days).map((l) => WEEKDAY_LABELS.indexOf(String(l))).filter((d) => d >= 0);
          if (has(C.plan, 'payment') && !blank(it.payment)) b.payment = keyOf(PAYMENT_RULES, it.payment) || prow?.payment || 'full';
          for (const [f, k] of [['deposit_percent', 'depositPercent'], ['free_cancel_days', 'freeCancelDays'], ['cancel_fee_percent', 'cancelFeePercent'], ['min_stay', 'minStay'], ['max_stay', 'maxStay'], ['min_advance_days', 'minAdvanceDays'], ['max_advance_days', 'maxAdvanceDays']]) pset(f, k, it[f]);
          if (has(C.plan, 'refundable')) b.refundable = it.refundable !== false;
          if (has(C.plan, 'active')) b.active = it.active !== false;
          b.sortOrder = j;
          const r = svc.ratePlanInput(b, prow);
          for (const [k, msg] of Object.entries(r.errors)) {
            const m = /^datePrices\.(\d+)$/.exec(k);
            errors[`${pp}.${m ? `date_prices[${m[1]}]` : PLAN_ERR[k] || k}`] = msg;
          }
          plans.push({ index: j, row: prow, values: r.values });
        });
        removedPlans = rowPlans.filter((x) => !usedPlans.has(x.id));
      }
      out.push({ index: i, row, values, plans, removedPlans, item });
    });
    const removed = existing.filter((r) => !used.has(r.id));
    // Checks that need the bookings.
    const today = svc.today();
    for (const r of out) {
      if (!r.row || errors[`rooms[${r.index}].inventory.total_rooms`] || r.values.totalRooms >= r.row.totalRooms) continue;
      const peak = await svc.peakBooked(r.row.id, today, addDays(today, 400));
      if (peak > r.values.totalRooms) errors[`rooms[${r.index}].inventory.total_rooms`] = `${peak} rooms are already booked on some nights — you cannot go below that.`;
    }
    for (const r of removed) {
      const upcoming = await HotelBookingRoom.count({ where: { roomTypeId: r.id, active: true, checkOut: { [Op.gt]: today } } });
      if (upcoming) errors.rooms = `“${r.name}” has ${upcoming} upcoming booking(s), so it cannot be removed. Switch “Active” off on that room instead.`;
    }
    return { rooms: out, removed, errors, unknown };
  }

  /** May this user change rooms and rates? → null (yes) or the reason. */
  async function restriction(user, hotel) {
    if (!user) return null;
    const can = (a, s) => ctx.permissionService.can(user, a, s);
    if (!(await can(hotel ? 'update' : 'create', 'hotel-properties'))) return 'You cannot change rooms (Hotels: properties).';
    const acc = svc.wc()?.access;
    if (acc) {
      if (hotel && !acc.hotelAllowed(await acc.scopeFor(user), hotel.id)) return 'This hotel is not assigned to you.';
      if (!(await acc.markVisibility(user)).money) return 'money';
    }
    return null;
  }

  /** entry.beforeSave: check the Rooms field (throws a ValidationError with field paths). */
  async function beforeSave(p) {
    if (!enabled(p.uid) || !Object.prototype.hasOwnProperty.call(p.columns, 'rooms')) return;
    const hotel = p.id ? await Hotel.findOne({ where: { entryUid: p.uid, entryId: Number(p.id) }, paranoid: false }) : null;
    const why = await restriction(p.user, hotel);
    if (why && why !== 'money') {
      // Rooms stay as they are (other fields of the hotel are still saved).
      if (p.id) delete p.columns.rooms; else p.columns.rooms = [];
      return;
    }
    const plan = await planSave(hotel, p.columns.rooms, { keepMoney: why === 'money' });
    if (Object.keys(plan.errors).length) throw new ValidationError(plan.errors, 'Please fix the rooms.');
  }

  /** After the entry is saved: copy the Rooms field to the engine, then write the ids back. */
  async function apply(hotel, items, user) {
    if (!hotel || !enabled(hotel.entryUid || HOTEL_UID)) return null;
    const why = await restriction(user, hotel);
    if (why && why !== 'money') return null;
    let plan = await planSave(hotel, items, { keepMoney: why === 'money' });
    if (plan.unknown.length) {
      // New values typed in the editor join Room options, then the labels resolve to their keys.
      const byList = {};
      for (const u of plan.unknown) (byList[u.list] ||= []).push(u.label);
      for (const [list, labels] of Object.entries(byList)) await svc.addRoomOptions(list, [...new Set(labels)], user);
      plan = await planSave(hotel, items, { keepMoney: why === 'money' });
    }
    if (Object.keys(plan.errors).length) throw new ValidationError(plan.errors, 'Please fix the rooms.');
    const summary = { created: 0, updated: 0, removed: 0, plans: 0 };
    for (const r of plan.rooms) {
      const room = r.row ? await r.row.update(r.values) : await RoomType.create({ ...r.values, hotelId: hotel.id });
      summary[r.row ? 'updated' : 'created'] += 1;
      for (const pl of r.plans) {
        if (pl.row) await pl.row.update(pl.values);
        else await RatePlan.create({ ...pl.values, hotelId: hotel.id, roomTypeId: room.id });
        summary.plans += 1;
      }
      for (const old of r.removedPlans) {
        const usedBy = await HotelBookingRoom.count({ where: { ratePlanId: old.id } });
        if (usedBy) await old.update({ active: false }); // kept for its bookings
        else await old.destroy();
      }
    }
    for (const old of plan.removed) {
      await old.update({ deletedById: user?.id || null, active: false });
      await old.destroy(); // Trash (bookings history keeps working)
      summary.removed += 1;
    }
    await pushRooms(hotel);
    await svc.audit({ action: 'rooms.save', user, entityType: 'hotel', entityId: hotel.id, entityLabel: hotel.name, after: summary });
    return summary;
  }

  /** Keep the enumeration values of the room fields in step with Room options (and values rooms still use). */
  async function refreshEnums() {
    const { default: contentTypeService } = await import('../../../services/contentTypeService.js');
    const rooms = await RoomType.findAll({ attributes: ['category', 'bedType', 'view', 'amenities'], paranoid: false });
    const plans = await RatePlan.findAll({ attributes: ['mealPlan'], paranoid: false });
    const inUse = {
      roomCategories: rooms.map((r) => r.category), bedTypes: rooms.map((r) => r.bedType), roomViews: rooms.map((r) => r.view),
      roomAmenities: rooms.flatMap((r) => r.amenities || []), mealPlans: plans.map((p) => p.mealPlan),
    };
    let changed = 0;
    for (const compUid of [...new Set(ENUM_LISTS.map((e) => e.comp))]) {
      const comp = registry.getComponent(compUid);
      if (!comp) continue;
      let dirty = false;
      const attrs = Object.entries(comp.attributes).map(([name, a]) => {
        const spec = ENUM_LISTS.find((e) => e.comp === compUid && e.field === name);
        if (!spec || a.type !== 'enumeration') return { name, ...a };
        const values = [...new Set([...Object.values(spec.obj), ...inUse[spec.list].filter(Boolean).map((k) => labelOf(spec.obj, k))])].filter((v) => v && String(v).length <= 100);
        if (JSON.stringify(values) === JSON.stringify(a.enum)) return { name, ...a };
        dirty = true;
        const next = { name, ...a, enum: values };
        if (a.default !== undefined) next.default = Array.isArray(a.default) ? a.default.filter((d) => values.includes(d)) : values.includes(a.default) ? a.default : undefined;
        if (next.default === undefined) delete next.default;
        return next;
      });
      if (!dirty) continue;
      await contentTypeService.updateComponent(compUid, { displayName: comp.displayName, description: comp.description, icon: comp.icon, attributes: attrs });
      changed += 1;
    }
    return changed;
  }

  /** Add the Rooms field to an existing Hotel content type (once — an admin may remove it later). */
  async function ensureField(uid = HOTEL_UID) {
    const schema = registry.getSchema(uid);
    if (!schema || !registry.getComponent(C.room) || schema.attributes.rooms) return false;
    const { default: contentTypeService } = await import('../../../services/contentTypeService.js');
    const list = [];
    for (const [name, a] of Object.entries(schema.attributes)) {
      list.push({ name, ...a });
      if (name === 'gallery') list.push(ROOMS_FIELD);
    }
    if (!list.some((a) => a.name === 'rooms')) list.push(ROOMS_FIELD);
    await contentTypeService.update(uid, {
      displayName: schema.displayName, icon: schema.icon, draftAndPublish: schema.draftAndPublish, attributes: list,
      description: uid === HOTEL_UID ? 'Hotels for the Hotel booking plugin. Rooms (inventory, photos & amenities, rate plans) are in the Rooms field; publish a hotel to make it bookable.' : schema.description,
    });
    return true;
  }

  /** Users who may not change rooms see the Rooms field hidden in the editor (the summary box shows them). */
  async function editorData({ uid, entry, user, editorData: data }) {
    if (!enabled(uid)) return;
    const hotel = entry?.id ? await Hotel.findOne({ where: { entryUid: uid, entryId: Number(entry.id) }, paranoid: false }) : null;
    const why = await restriction(user, hotel);
    if (!why) return;
    const { rooms, ...rest } = data.schema.attributes;
    data.schema = { ...data.schema, attributes: rest };
    if (data.entry) { const { rooms: _r, ...e } = data.entry; data.entry = e; }
    data.roomsHidden = why === 'money' ? 'Rooms and rates are hidden because you cannot see prices.' : why;
  }

  function register() {
    hooks.register('entry.beforeSave', async (p) => { if (ctx.enabled() && isPropertyUid(p?.uid)) await beforeSave(p); }, { plugin: 'hotel' });
    hooks.register('entry.editorData', async (p) => { if (ctx.enabled()) await editorData(p); }, { plugin: 'hotel' });
    // Room pages, imports and the Room options page change the engine → copy back into the entry.
    hooks.register('hotel.roomsChanged', async ({ hotelId }) => { if (ctx.enabled()) await pushRooms(hotelId); }, { plugin: 'hotel' });
    hooks.register('hotel.roomOptionsChanged', async () => {
      if (!ctx.enabled()) return;
      await refreshEnums();
      await pushAll(); // labels may have changed
    }, { plugin: 'hotel' });
  }

  return { roomComponentDefs, ensureField, refreshEnums, pushRooms, pushAll, itemsFor, planSave, apply, beforeSave, restriction, register, enabled };
}

