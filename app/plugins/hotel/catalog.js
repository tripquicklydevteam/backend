/** Hotel — fixed lists (statuses, meal plans, amenities…). */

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
