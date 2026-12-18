/** Hotel — fixed lists (statuses, meal plans, amenities…). */

/**
 * Content types whose entries are bookable properties. Both use the same booking engine
 * (rooms, rate plans, inventory, bookings, payments, reviews); the engine row remembers which one (Hotel.entryUid).
 */
export const HOTEL_UID = 'hotel-property';
export const HOMESTAY_UID = 'homestay-villa';
/** Each kind has its own Category and Location content types (mirrored into the engine's category / location tables). */
export const PROPERTY_KINDS = {
  [HOTEL_UID]: { key: 'hotel', label: 'Hotel', plural: 'Hotels', categoryUid: 'hotel-category', locationUid: 'hotel-location', locationField: 'hotel_location' },
  [HOMESTAY_UID]: { key: 'homestay-villa', label: 'Homestay & Villa', plural: 'Homestays & Villas', categoryUid: 'homestay-category', locationUid: 'homestay-location', locationField: 'homestay_location' },
};
/** Category / location content type → the property kind it belongs to. */
export const kindOfTaxonomy = (uid) => PROPERTY_UIDS_OF_TAXONOMY[uid] || null;
const PROPERTY_UIDS_OF_TAXONOMY = Object.fromEntries(Object.entries(PROPERTY_KINDS).flatMap(([uid, k]) => [[k.categoryUid, uid], [k.locationUid, uid]]));
export const PROPERTY_UIDS = Object.keys(PROPERTY_KINDS);
export const isPropertyUid = (uid) => PROPERTY_UIDS.includes(uid);
/** Property kind of an engine hotel row → { uid, key, label, plural } */
export const kindOf = (h) => { const uid = isPropertyUid(h?.entryUid) ? h.entryUid : HOTEL_UID; return { uid, ...PROPERTY_KINDS[uid] }; };
/** API value (hotel / homestay-villa) → content type uid; null when unknown. */
export const uidForKind = (key) => PROPERTY_UIDS.find((u) => PROPERTY_KINDS[u].key === String(key || '').trim().toLowerCase()) || null;

export const HOTEL_STATUSES = { draft: 'Draft', published: 'Published', closed: 'Temporarily closed' };

export const BOOKING_STATUSES = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  checked_out: 'Checked out',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};
/** Bookings in these statuses hold rooms in the inventory. */
export const HOLDING_STATUSES = ['pending', 'confirmed', 'checked_in'];
/** Count as sold (reports). */
export const SOLD_STATUSES = ['confirmed', 'checked_in', 'checked_out'];

export const PAYMENT_STATUSES = {
  unpaid: 'Unpaid',
  partially_paid: 'Partially paid',
  paid: 'Paid',
  partially_refunded: 'Partially refunded',
  refunded: 'Refunded',
};

export const MEAL_PLANS = {
  EP: 'Room only (EP)',
  CP: 'Breakfast included (CP)',
  MAP: 'Breakfast + lunch or dinner (MAP)',
  AP: 'All meals (AP)',
  AI: 'All inclusive',
};

/** Room type of a rate plan: air-conditioned or not. */
export const AC_TYPES = { ac: 'AC', non_ac: 'Non AC' };

export const PAYMENT_RULES = { full: 'Pay in full when booking', deposit: 'Pay a deposit, rest at the hotel', at_hotel: 'Pay at the hotel (no prepayment)' };

export const BED_TYPES = { king: 'King bed', queen: 'Queen bed', double: 'Double bed', twin: 'Twin beds', single: 'Single bed', bunk: 'Bunk beds', sofa: 'Sofa bed' };

export const ROOM_CATEGORIES = {
  standard: 'Standard', deluxe: 'Deluxe', 'super-deluxe': 'Super Deluxe', premium: 'Premium', executive: 'Executive', club: 'Club',
  suite: 'Suite', 'family-room': 'Family Room', cottage: 'Cottage', villa: 'Villa', tent: 'Luxury Tent', dormitory: 'Dormitory',
};

export const SOURCES = { website: 'Website', app: 'Mobile app', admin: 'Admin panel', phone: 'Phone', walk_in: 'Walk-in', email: 'Email', agent: 'Travel agent', ota: 'OTA / channel' };

export const LOCATION_KINDS = { country: 'Country', state: 'State', region: 'Region', city: 'City', area: 'Area / locality' };
export const CATEGORY_KINDS = { class: 'Hotel class', type: 'Property type', theme: 'Theme' };

/** Starter categories (created once). */
export const DEFAULT_CATEGORIES = [
  ['Budget', 'class'], ['Standard', 'class'], ['Deluxe', 'class'], ['Super Deluxe', 'class'], ['Premium', 'class'], ['Luxury', 'class'],
  ['Hotel', 'type'], ['Resort', 'type'], ['Boutique Hotel', 'type'], ['Heritage Hotel', 'type'], ['Homestay', 'type'], ['Villa', 'type'], ['Camp / Tents', 'type'], ['Hostel', 'type'], ['Houseboat', 'type'],
  ['Beach', 'theme'], ['Hill Station', 'theme'], ['Wildlife', 'theme'], ['Honeymoon', 'theme'], ['Family', 'theme'], ['Business', 'theme'], ['Pilgrimage', 'theme'],
];

export const HOTEL_AMENITIES = {
  wifi: 'Free Wi-Fi', parking: 'Free parking', pool: 'Swimming pool', restaurant: 'Restaurant', bar: 'Bar', room_service: '24-hour room service',
  front_desk_24h: '24-hour front desk', power_backup: 'Power backup', lift: 'Lift', ac: 'Air conditioning', spa: 'Spa', gym: 'Fitness centre',
  airport_shuttle: 'Airport transfer', laundry: 'Laundry', doctor_on_call: 'Doctor on call', travel_desk: 'Travel desk', kids_play: 'Kids play area',
  banquet: 'Banquet hall', conference: 'Conference room', garden: 'Garden', bonfire: 'Bonfire', beach_access: 'Beach access', pet_friendly: 'Pets allowed',
  wheelchair: 'Wheelchair accessible', ev_charging: 'EV charging', cctv: 'CCTV', breakfast: 'Breakfast available', veg_only: 'Pure veg kitchen',
};

export const ROOM_AMENITIES = {
  ac: 'Air conditioning', tv: 'TV', wifi: 'Wi-Fi', kettle: 'Tea / coffee maker', minibar: 'Minibar', safe: 'In-room safe', heater: 'Room heater',
  geyser: 'Hot water', bathtub: 'Bathtub', balcony: 'Balcony', work_desk: 'Work desk', wardrobe: 'Wardrobe', toiletries: 'Toiletries', hair_dryer: 'Hair dryer',
  iron: 'Iron', fridge: 'Fridge', sofa: 'Sofa', kitchenette: 'Kitchenette', private_pool: 'Private pool', jacuzzi: 'Jacuzzi', sound_proof: 'Soundproof',
};

/** Room views (a list you manage, like the others below). */
export const ROOM_VIEWS = {
  valley: 'Valley view', mountain: 'Mountain view', sea: 'Sea view', lake: 'Lake view', river: 'River view', garden: 'Garden view',
  pool: 'Pool view', city: 'City view', forest: 'Forest view', courtyard: 'Courtyard view', none: 'No view',
};

/**
 * Room option lists managed in the dashboard (Hotels & rooms → Room options). The objects above are LIVE:
 * applyRoomOptions() refills them from the saved settings, so every form, filter, API and export uses the same list.
 * Keys never change once created (rooms store the key); only labels are edited.
 */
const DEFAULT_ROOM_OPTIONS = {
  roomCategories: { ...ROOM_CATEGORIES }, bedTypes: { ...BED_TYPES }, roomViews: { ...ROOM_VIEWS }, mealPlans: { ...MEAL_PLANS }, roomAmenities: { ...ROOM_AMENITIES },
};
export const ROOM_OPTION_LISTS = {
  roomCategories: { label: 'Room categories', target: ROOM_CATEGORIES, hint: 'Deluxe, Suite, Cottage… — used on room types and to target festival prices.' },
  bedTypes: { label: 'Bed types', target: BED_TYPES, hint: 'King bed, Twin beds…' },
  roomViews: { label: 'Room views', target: ROOM_VIEWS, hint: 'Valley view, Sea view…' },
  mealPlans: { label: 'Meal plans', target: MEAL_PLANS, hint: 'Used by rate plans, e.g. “Breakfast included (CP)”.' },
  roomAmenities: { label: 'Room amenities', target: ROOM_AMENITIES, hint: 'Ticked on each room type; you can also add one from the room form.' },
};
export function defaultRoomOptions() { return JSON.parse(JSON.stringify(DEFAULT_ROOM_OPTIONS)); }
/** Option key from a label: "Pool Villa view" → "pool-villa-view". */
export function optionKey(label, taken = {}) {
  const base = String(label || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40) || 'option';
  let k = base; let i = 2;
  while (taken[k]) k = `${base}-${i++}`;
  return k;
}
/** cfg.roomOptions = { roomCategories: { key: label }, … } (missing lists = defaults). */
export function applyRoomOptions(saved) {
  for (const [name, def] of Object.entries(ROOM_OPTION_LISTS)) {
    const src = saved && saved[name] && typeof saved[name] === 'object' && Object.keys(saved[name]).length ? saved[name] : DEFAULT_ROOM_OPTIONS[name];
    for (const k of Object.keys(def.target)) delete def.target[k];
    for (const [k, l] of Object.entries(src)) if (k && l) def.target[String(k).slice(0, 40)] = String(l).slice(0, 80);
  }
}
/** Label for a stored key, also when the option was removed later. */
export function optionLabel(list, key) { return (list && list[key]) || DEFAULT_ROOM_OPTIONS.roomAmenities[key] || DEFAULT_ROOM_OPTIONS.roomCategories[key] || (key ? String(key).replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase()) : ''); }
