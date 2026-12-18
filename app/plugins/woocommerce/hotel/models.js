/**
 * Hotel — data models (tables get the DB prefix, e.g. tq_hotels).
 * Money is stored as DECIMAL(12,2) rupees and computed in paise.
 */
import { DataTypes, Model } from 'sequelize';

const money = (allowNull = true, defaultValue = undefined) => ({ type: DataTypes.DECIMAL(12, 2), allowNull, ...(defaultValue !== undefined ? { defaultValue } : {}) });
const str = (n, allowNull = true) => ({ type: DataTypes.STRING(n), allowNull });

export function defineModels(sequelize) {
  const opts = (modelName, tableName, extra = {}) => ({ sequelize, modelName, tableName, underscored: true, ...extra });

  /** Hotel class / type: Deluxe, Super Deluxe, Luxury, Resort, Boutique, Heritage… (star rating is a hotel field). */
  class HotelCategory extends Model {}
  HotelCategory.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: str(80, false),
    slug: str(90, false),
    kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'class' }, // class | type | theme
    description: str(300),
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    entryId: { type: DataTypes.INTEGER, allowNull: true }, // the "Hotel Category" entry (Content-Type Builder) this row mirrors
    entryUid: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'hotel-category' }, // hotel-category | homestay-category
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }, // false = entry unpublished / in the Trash
  }, opts('HotelCategory', 'hotel_engine_categories' /* own table: "hotel_categories" is the Hotel Category content type's */, { indexes: [{ unique: true, fields: ['slug'] }] }));

  /** Location tree: Country > State > City > Area (any depth). */
  class HotelLocation extends Model {}
  HotelLocation.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: str(100, false),
    slug: str(120, false),
    parentId: { type: DataTypes.INTEGER, allowNull: true },
    kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'city' }, // country | state | region | city | area
    level: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    fullPath: str(500),
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    entryId: { type: DataTypes.INTEGER, allowNull: true }, // the "Hotel Location" entry this row mirrors
    entryUid: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'hotel-location' }, // hotel-location | homestay-location
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  }, opts('HotelLocation', 'hotel_engine_locations' /* own table: "hotel_locations" is the Hotel Location content type's */, { indexes: [{ unique: true, fields: ['slug'] }, { fields: ['parent_id'] }] }));

  class Hotel extends Model {}
  Hotel.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    entryId: { type: DataTypes.INTEGER, allowNull: true }, // the Hotel entry (Content Manager) this hotel is synced from
    entryUid: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'hotel-property' }, // its content type: hotel-property | homestay-villa
    name: str(160, false),
    slug: str(180, false),
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' }, // draft | published | closed
    starRating: { type: DataTypes.INTEGER, allowNull: true }, // 1–5 (null = unrated)
    categoryIds: { type: DataTypes.JSON, allowNull: true },
    locationId: { type: DataTypes.INTEGER, allowNull: true },
    address: str(300),
    city: str(100),
    state: str(100),
    postcode: str(20),
    country: { type: DataTypes.STRING(2), allowNull: true, defaultValue: 'IN' },
    latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
    longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
    phone: str(30),
    email: str(254),
    shortDescription: str(300),
    description: { type: DataTypes.TEXT, allowNull: true },
    highlights: { type: DataTypes.JSON, allowNull: true }, // ["Lake view", "5 min from Mall Road"]
    stayPackages: { type: DataTypes.JSON, allowNull: true }, // extras guests can add: [{ key, name, price, charge, maxQty, taxRate, active }] (stayPackages.js)
    coverImageId: { type: DataTypes.INTEGER, allowNull: true },
    galleryIds: { type: DataTypes.JSON, allowNull: true },
    amenities: { type: DataTypes.JSON, allowNull: true }, // keys from AMENITIES + custom text
    checkInTime: { type: DataTypes.STRING(5), allowNull: false, defaultValue: '14:00' },
    checkOutTime: { type: DataTypes.STRING(5), allowNull: false, defaultValue: '11:00' },
    policies: { type: DataTypes.JSON, allowNull: true }, // { cancellation, children, pets, smoking, idProof, coupleFriendly, extraBed, other }
    childMaxAge: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 12 }, // older = adult
    gstin: str(20),
    featured: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ratingAvg: { type: DataTypes.DECIMAL(3, 2), allowNull: true },
    ratingCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, opts('Hotel', 'hotels', { paranoid: true, indexes: [{ unique: true, fields: ['slug'] }, { fields: ['status'] }, { fields: ['location_id'] }, { fields: ['star_rating'] }, { fields: ['entry_id'] }] }));

  class RoomType extends Model {}
  RoomType.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    hotelId: { type: DataTypes.INTEGER, allowNull: false },
    name: str(120, false), // "Deluxe Room", "Super Deluxe Lake View"
    category: str(40), // standard | deluxe | super-deluxe | premium | suite | villa | dormitory …
    description: { type: DataTypes.TEXT, allowNull: true },
    bedType: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'double' },
    beds: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    sizeSqft: { type: DataTypes.INTEGER, allowNull: true },
    view: str(60),
    baseOccupancy: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 2 }, // adults included in the room rate
    maxAdults: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 2 },
    maxChildren: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    maxOccupancy: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 3 },
    extraAdultPrice: money(false, 0), // per night
    extraChildPrice: money(false, 0), // per night
    overbookLimit: { type: DataTypes.INTEGER, allowNull: true }, // rooms the team may sell over capacity per night (0 / empty = none)
    totalRooms: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 }, // inventory
    roomNumbers: { type: DataTypes.JSON, allowNull: true }, // ["101", "102"] for room assignment
    amenities: { type: DataTypes.JSON, allowNull: true },
    imageIds: { type: DataTypes.JSON, allowNull: true },
    smoking: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, opts('RoomType', 'hotel_room_types', { paranoid: true, indexes: [{ fields: ['hotel_id'] }] }));

  /** Rate plan of a room type: meal plan + price + cancellation & stay rules. */
  class RatePlan extends Model {}
  RatePlan.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    hotelId: { type: DataTypes.INTEGER, allowNull: false },
    roomTypeId: { type: DataTypes.INTEGER, allowNull: false },
    name: str(120, false), // "Room with breakfast — free cancellation"
    mealPlan: { type: DataTypes.STRING(4), allowNull: false, defaultValue: 'EP' }, // EP | CP | MAP | AP | AI
    acType: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'ac' }, // ac | non_ac
    baseRate: money(false), // per room per night
    weekendRate: money(), // optional (nights in weekendDays)
    weekendDays: { type: DataTypes.JSON, allowNull: true }, // [5, 6] = Friday & Saturday nights
    datePrices: { type: DataTypes.JSON, allowNull: true }, // [{ from, to, price, label }] — special prices for some dates / date ranges
    refundable: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    freeCancelDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 2 }, // free until N days before check-in
    cancelFeePercent: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100 }, // after the free period (of the booking total)
    payment: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'full' }, // full | deposit | at_hotel
    depositPercent: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 25 },
    minStay: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    maxStay: { type: DataTypes.INTEGER, allowNull: true },
    minAdvanceDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    maxAdvanceDays: { type: DataTypes.INTEGER, allowNull: true },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  }, opts('RatePlan', 'hotel_rate_plans', { indexes: [{ fields: ['room_type_id'] }, { fields: ['hotel_id'] }] }));

  /** Calendar per room type & night: inventory, price overrides, restrictions. */
  class RoomDay extends Model {}
  RoomDay.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    roomTypeId: { type: DataTypes.INTEGER, allowNull: false },
    hotelId: { type: DataTypes.INTEGER, allowNull: false },
    date: { type: DataTypes.DATEONLY, allowNull: false },
    rooms: { type: DataTypes.INTEGER, allowNull: true }, // rooms to sell (null = room type total)
    closed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // stop sell
    rates: { type: DataTypes.JSON, allowNull: true }, // { [ratePlanId]: price }
    minStay: { type: DataTypes.INTEGER, allowNull: true },
    closedToArrival: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    closedToDeparture: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    outOfOrder: { type: DataTypes.INTEGER, allowNull: true }, // rooms out of service (repairs) — not sold
    oooReason: { type: DataTypes.STRING(200), allowNull: true },
    overbook: { type: DataTypes.INTEGER, allowNull: true }, // rooms the team may sell over capacity on this date (null = room type's limit)
  }, opts('RoomDay', 'hotel_room_days', { indexes: [{ unique: true, fields: ['room_type_id', 'date'] }, { fields: ['hotel_id', 'date'] }] }));

  class HotelBooking extends Model {}
  HotelBooking.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    allotmentId: { type: DataTypes.INTEGER, allowNull: true }, // booked from an allotment (Inventory → Allotments)
    number: { type: DataTypes.STRING(40), allowNull: true, unique: true },
    bookingKey: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    hotelId: { type: DataTypes.INTEGER, allowNull: false },
    hotelName: str(160),
    customerId: { type: DataTypes.INTEGER, allowNull: true }, // WooCommerce customer (shared)
    customerName: str(160),
    customerEmail: str(254), // optional
    customerPhone: str(30), // required
    customerWhatsapp: str(30), // another WhatsApp number when the phone is not on WhatsApp (optional)
    checkIn: { type: DataTypes.DATEONLY, allowNull: false },
    checkOut: { type: DataTypes.DATEONLY, allowNull: false },
    nights: { type: DataTypes.INTEGER, allowNull: false },
    roomsCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    adults: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    children: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' }, // pending | confirmed | checked_in | checked_out | cancelled | no_show
    paymentStatus: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'unpaid' }, // unpaid | partially_paid | paid | refunded | partially_refunded
    paymentMethod: str(30),
    paymentMethodTitle: str(120),
    transactionId: str(120),
    gatewayRef: str(120),
    currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'INR' },
    subtotal: money(false, 0),
    discountTotal: money(false, 0),
    taxTotal: money(false, 0),
    total: money(false, 0),
    amountPaid: money(false, 0),
    payNow: money(false, 0), // amount due at booking (full / deposit / 0 pay at hotel)
    refundedTotal: money(false, 0),
    cancellationFee: money(),
    couponCode: str(64),
    taxLines: { type: DataTypes.JSON, allowNull: true },
    extras: { type: DataTypes.JSON, allowNull: true }, // stay packages booked (snapshot): [{ key, name, charge, price, qty, units, amount, tax, total }]
    payments: { type: DataTypes.JSON, allowNull: true }, // [{ amount, method, ref, at, by }]
    refunds: { type: DataTypes.JSON, allowNull: true },
    guests: { type: DataTypes.JSON, allowNull: true }, // [{ name, age }]
    specialRequests: { type: DataTypes.TEXT, allowNull: true },
    arrivalTime: str(20),
    notes: { type: DataTypes.JSON, allowNull: true }, // timeline [{ at, by, text, customer }]
    policy: { type: DataTypes.JSON, allowNull: true }, // cancellation policy snapshot at booking time
    source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'website' }, // website | app | admin | phone | walk_in | email | agent | ota
    holdExpiresAt: { type: DataTypes.DATE, allowNull: true },
    confirmedAt: { type: DataTypes.DATE, allowNull: true },
    checkedInAt: { type: DataTypes.DATE, allowNull: true },
    checkedOutAt: { type: DataTypes.DATE, allowNull: true },
    cancelledAt: { type: DataTypes.DATE, allowNull: true },
    cancelReason: str(500),
    paidAt: { type: DataTypes.DATE, allowNull: true },
    reviewRequestedAt: { type: DataTypes.DATE, allowNull: true },
    ip: str(64),
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, opts('HotelBooking', 'hotel_bookings', {
    paranoid: true,
    indexes: [{ fields: ['hotel_id', 'check_in'] }, { fields: ['status'] }, { fields: ['customer_email'] }, { fields: ['customer_id'] }, { fields: ['check_out'] }, { fields: ['gateway_ref'] }],
  }));

  class HotelBookingRoom extends Model {}
  HotelBookingRoom.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    bookingId: { type: DataTypes.INTEGER, allowNull: false },
    hotelId: { type: DataTypes.INTEGER, allowNull: false },
    roomTypeId: { type: DataTypes.INTEGER, allowNull: false },
    ratePlanId: { type: DataTypes.INTEGER, allowNull: true },
    roomTypeName: str(120),
    ratePlanName: str(120),
    mealPlan: str(4),
    checkIn: { type: DataTypes.DATEONLY, allowNull: false },
    checkOut: { type: DataTypes.DATEONLY, allowNull: false },
    adults: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    children: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    childAges: { type: DataTypes.JSON, allowNull: true },
    nightly: { type: DataTypes.JSON, allowNull: true }, // [{ date, rate, extra, total }]
    subtotal: money(false, 0),
    discount: money(false, 0),
    tax: money(false, 0),
    total: money(false, 0),
    offerKey: str(40), // "<ruleId>:<slot>" of the time offer used when booking (counts toward its room limit)
    offerName: str(160),
    priceChange: { type: DataTypes.JSON, allowNull: true }, // staff price change: { mode, value, from, to } — nights from…to (inclusive)
    roomNumber: str(20), // assigned at the front desk
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }, // false when the booking no longer holds inventory
  }, opts('HotelBookingRoom', 'hotel_booking_rooms', { indexes: [{ fields: ['booking_id'] }, { fields: ['room_type_id', 'check_in', 'check_out'] }] }));

  /**
   * Price rules of a hotel:
   *   festival — stay dates (e.g. Diwali 29 Oct – 3 Nov) change the nightly price: fixed price, or ± % / ± amount.
   *   offer    — a sale on booking days with one or more time slots per day (e.g. 10:00–12:00 ₹3,999, 18:00–20:00 20% off),
   *              each slot with its own sale price and optional room limit.
   */
  class HotelPriceRule extends Model {}
  HotelPriceRule.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    hotelId: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // the only hotel, or 0 = see hotelIds
    hotelIds: { type: DataTypes.JSON, allowNull: true }, // null / [] = ALL hotels (also hotels added later)
    propertyUid: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'hotel-property' }, // hotel-property | homestay-villa — the rule only touches that kind
    kind: { type: DataTypes.STRING(10), allowNull: false }, // festival | offer
    name: str(120, false),
    badge: str(40), // short label for the website, e.g. "Diwali Special", "Flash sale"
    roomTypeIds: { type: DataTypes.JSON, allowNull: true }, // null / [] = every room type
    ratePlanIds: { type: DataTypes.JSON, allowNull: true }, // null / [] = every rate plan
    roomCategories: { type: DataTypes.JSON, allowNull: true }, // e.g. ["deluxe", "super-deluxe"] — works across hotels
    mealPlans: { type: DataTypes.JSON, allowNull: true }, // e.g. ["CP", "MAP"] — works across hotels
    stayFrom: { type: DataTypes.DATEONLY, allowNull: true }, // festival: nights covered · offer: optional stay window
    stayTo: { type: DataTypes.DATEONLY, allowNull: true },
    weekdays: { type: DataTypes.JSON, allowNull: true }, // festival: limit to these nights (0 = Sunday)
    mode: str(20), // festival: fixed | increase_percent | increase_amount | decrease_percent | decrease_amount
    value: money(), // festival value
    priority: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // overlapping festivals: higher wins
    saleFrom: { type: DataTypes.DATEONLY, allowNull: true }, // offer: booking days
    saleTo: { type: DataTypes.DATEONLY, allowNull: true },
    slots: { type: DataTypes.JSON, allowNull: true }, // offer: [{ from: "10:00", to: "12:00", mode: fixed|percent_off|amount_off, value, maxRooms }]
    minNights: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
  }, opts('HotelPriceRule', 'hotel_price_rules', { indexes: [{ fields: ['hotel_id', 'kind'] }] }));

  class HotelReview extends Model {}
  HotelReview.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    hotelId: { type: DataTypes.INTEGER, allowNull: false },
    bookingId: { type: DataTypes.INTEGER, allowNull: true },
    name: str(100, false),
    email: str(254),
    rating: { type: DataTypes.INTEGER, allowNull: false },
    title: str(150),
    body: { type: DataTypes.TEXT, allowNull: true },
    tripType: str(20), // family | couple | solo | business | friends
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' }, // pending | approved | rejected
    verified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // from a completed stay
    reply: { type: DataTypes.TEXT, allowNull: true }, // hotel's public reply
    repliedAt: { type: DataTypes.DATE, allowNull: true },
  }, opts('HotelReview', 'hotel_reviews', { paranoid: true, indexes: [{ fields: ['hotel_id', 'status'] }, { unique: true, fields: ['booking_id'] }] }));

  /** Online payments started after booking (the rest of a booking paid later with Razorpay). Never deleted. */
  class HotelPaymentOrder extends Model {}
  HotelPaymentOrder.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    bookingId: { type: DataTypes.INTEGER, allowNull: false },
    kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'balance' }, // balance (paid later)
    rpOrderId: str(120, false), // Razorpay order id
    amount: money(false), // ₹
    currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'INR' },
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'created' }, // created | paid | failed
    paymentId: str(120), // Razorpay payment id
    source: str(20), // api | customer | app
    note: str(300),
    paidAt: { type: DataTypes.DATE, allowNull: true },
  }, opts('HotelPaymentOrder', 'hotel_payment_orders', { indexes: [{ unique: true, fields: ['rp_order_id'] }, { fields: ['booking_id'] }] }));

  return { HotelCategory, HotelLocation, Hotel, RoomType, RatePlan, RoomDay, HotelBooking, HotelBookingRoom, HotelReview, HotelPriceRule, HotelPaymentOrder };
}
