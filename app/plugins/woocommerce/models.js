/**
 * WooCommerce (Packages) — data models.
 * Tables get the global DB_TABLE_PREFIX automatically (e.g. tq_wc_orders).
 */
import { DataTypes, Model } from 'sequelize';

const money = (allowNull = true) => ({ type: DataTypes.DECIMAL(12, 2), allowNull });

export function defineModels(sequelize) {
  /** Commerce data for one Group / Personal Package (WooCommerce "Product data" box). */
  class WcPackage extends Model {}
  WcPackage.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    contentTypeUid: { type: DataTypes.STRING(120), allowNull: false },
    entryId: { type: DataTypes.INTEGER, allowNull: false },
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    sku: { type: DataTypes.STRING(64), allowNull: true },
    overbookSeats: { type: DataTypes.INTEGER, allowNull: true }, // staff may sell this many seats over capacity per travel date
    ratingAvg: { type: DataTypes.DECIMAL(3, 2), allowNull: true }, // approved reviews
    ratingCount: { type: DataTypes.INTEGER, allowNull: true },
    regularPrice: money(),
    salePrice: money(),
    saleFrom: { type: DataTypes.DATEONLY, allowNull: true },
    saleTo: { type: DataTypes.DATEONLY, allowNull: true },
    taxClass: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'standard' }, // standard | reduced | zero
    manageStock: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    stockQty: { type: DataTypes.INTEGER, allowNull: true },
    lowStockThreshold: { type: DataTypes.INTEGER, allowNull: true },
    minPersons: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    maxPersons: { type: DataTypes.INTEGER, allowNull: true },
    seatsPerDate: { type: DataTypes.INTEGER, allowNull: true }, // Personal Package: total vacancy (persons) on each travel date — null = no limit
    travelDate: { type: DataTypes.DATEONLY, allowNull: true }, // (older single travel date — now travelDates)
    travelDates: { type: DataTypes.JSON, allowNull: true }, // Group Package: [{ date, sales: [{ price, startDate, endDate }] }]
    sales: { type: DataTypes.JSON, allowNull: true }, // [{ price, startDate, endDate }, …] — multiple sales, no overlap
    dateSalePrices: { type: DataTypes.JSON, allowNull: true }, // Group Package: { "2026-12-20": 18999, … } sale price per fixed date
    purchaseNote: { type: DataTypes.TEXT, allowNull: true },
    tripScope: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'national' }, // national | international (TCS on international)
    variants: { type: DataTypes.JSON, allowNull: true }, // price tiers: [{ key, name, price, hotelCategory, description, isDefault, active }]
  }, {
    sequelize, modelName: 'WcPackage', tableName: 'wc_packages',
    indexes: [{ unique: true, fields: ['content_type_uid', 'entry_id'] }, { fields: ['sku'] }],
    underscored: true,
  });

  /** Server-side cart (Store API, identified by the Cart-Token header). */
  class WcCart extends Model {}
  WcCart.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    token: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    items: { type: DataTypes.JSON, allowNull: true },
    coupons: { type: DataTypes.JSON, allowNull: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
  }, { sequelize, modelName: 'WcCart', tableName: 'wc_carts', underscored: true });

  class WcOrder extends Model {}
  WcOrder.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    number: { type: DataTypes.STRING(40), allowNull: true, unique: true },
    orderKey: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
    currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'INR' },
    subtotal: money(false),
    discountTotal: money(false),
    taxTotal: money(false),
    tcsTotal: { ...money(true), defaultValue: 0 }, // TCS on international packages (part of total)
    total: money(false),
    refundedTotal: { ...money(false), defaultValue: 0 },
    amountPaid: { ...money(true), defaultValue: 0 }, // sum of received payments (installments)
    travelDate: { type: DataTypes.DATEONLY, allowNull: true }, // first travel date of the order (payment schedule anchor)
    paymentPlan: { type: DataTypes.STRING(20), allowNull: true }, // installments | full | null (older orders: one payment)
    schedule: { type: DataTypes.JSON, allowNull: true }, // [{ no, label, percent, dueDate, amount, reminders: [] }]
    cancellation: { type: DataTypes.JSON, allowNull: true }, // { by, at, days, percent, paid, charge, refund, refundTo, reason }
    pricesIncludeTax: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    paymentMethod: { type: DataTypes.STRING(40), allowNull: true },
    paymentMethodTitle: { type: DataTypes.STRING(120), allowNull: true },
    transactionId: { type: DataTypes.STRING(120), allowNull: true },
    gatewayRef: { type: DataTypes.STRING(120), allowNull: true }, // e.g. Razorpay order id
    paidAt: { type: DataTypes.DATE, allowNull: true },
    completedAt: { type: DataTypes.DATE, allowNull: true },
    customerEmail: { type: DataTypes.STRING(190), allowNull: false, defaultValue: '' }, // optional — '' when none
    customerName: { type: DataTypes.STRING(190), allowNull: true },
    customerPhone: { type: DataTypes.STRING(40), allowNull: true },
    billing: { type: DataTypes.JSON, allowNull: true },
    travellers: { type: DataTypes.JSON, allowNull: true },
    customerNote: { type: DataTypes.TEXT, allowNull: true },
    couponLines: { type: DataTypes.JSON, allowNull: true },
    refunds: { type: DataTypes.JSON, allowNull: true },
    gateway: { type: DataTypes.JSON, allowNull: true },
    customerIp: { type: DataTypes.STRING(64), allowNull: true },
    userAgent: { type: DataTypes.STRING(300), allowNull: true },
    createdVia: { type: DataTypes.STRING(30), allowNull: true },
    stockReduced: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    couponsCounted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    customerId: { type: DataTypes.INTEGER, allowNull: true }, // WcCustomer
    createdById: { type: DataTypes.INTEGER, allowNull: true }, // admin user for manual orders
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, {
    sequelize, modelName: 'WcOrder', tableName: 'wc_orders', underscored: true, paranoid: true, // delete = move to Trash
    indexes: [{ fields: ['status'] }, { fields: ['customer_email'] }, { fields: ['created_at'] }, { fields: ['gateway_ref'] }, { fields: ['customer_id'] }],
  });

  class WcOrderItem extends Model {}
  WcOrderItem.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    orderId: { type: DataTypes.INTEGER, allowNull: false },
    contentTypeUid: { type: DataTypes.STRING(120), allowNull: false },
    entryId: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(255), allowNull: false },
    sku: { type: DataTypes.STRING(64), allowNull: true },
    allotmentId: { type: DataTypes.INTEGER, allowNull: true }, // sold from an allotment (Inventory → Allotments)
    travelDate: { type: DataTypes.DATEONLY, allowNull: true },
    quantity: { type: DataTypes.INTEGER, allowNull: false },
    unitPrice: money(false),
    subtotal: money(false),
    discount: money(false),
    tax: money(false),
    total: money(false),
    offerKey: { type: DataTypes.STRING(40), allowNull: true }, // package time offer slot used ("ruleId:slotIndex")
    meta: { type: DataTypes.JSON, allowNull: true },
  }, { sequelize, modelName: 'WcOrderItem', tableName: 'wc_order_items', underscored: true, indexes: [{ fields: ['order_id'] }, { fields: ['content_type_uid', 'entry_id'] }] });

  class WcOrderNote extends Model {}
  WcOrderNote.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    orderId: { type: DataTypes.INTEGER, allowNull: false },
    note: { type: DataTypes.TEXT, allowNull: false },
    isCustomerNote: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    author: { type: DataTypes.STRING(190), allowNull: true },
  }, { sequelize, modelName: 'WcOrderNote', tableName: 'wc_order_notes', underscored: true, indexes: [{ fields: ['order_id'] }] });

  class WcCoupon extends Model {}
  WcCoupon.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    description: { type: DataTypes.STRING(300), allowNull: true },
    discountType: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'percent' }, // percent | fixed_cart | fixed_package
    amount: money(false),
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    expiresAt: { type: DataTypes.DATEONLY, allowNull: true },
    minSpend: money(),
    maxSpend: money(),
    usageLimit: { type: DataTypes.INTEGER, allowNull: true },
    usageLimitPerUser: { type: DataTypes.INTEGER, allowNull: true },
    usageCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    individualUse: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    appliesTo: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'all' }, // all | packages | hotels
    packages: { type: DataTypes.JSON, allowNull: true }, // ["group-package:12", …] — empty = all
    excludePackages: { type: DataTypes.JSON, allowNull: true },
    allowedEmails: { type: DataTypes.JSON, allowNull: true },
    // Hotel rules (used when the coupon applies to hotels)
    hotelIds: { type: DataTypes.JSON, allowNull: true }, // [3, 7] — empty = every hotel
    roomTypeIds: { type: DataTypes.JSON, allowNull: true }, // only these room types get the discount — empty = all rooms
    minNights: { type: DataTypes.INTEGER, allowNull: true },
    stayFrom: { type: DataTypes.DATEONLY, allowNull: true }, // every night of the stay must fall in this window
    stayTo: { type: DataTypes.DATEONLY, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'WcCoupon', tableName: 'wc_coupons', underscored: true, paranoid: true });

  /** A customer (created by an admin, or automatically at checkout). Orders link by email / customerId. */
  class WcCustomer extends Model {}
  WcCustomer.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    email: { type: DataTypes.STRING(190), allowNull: false, defaultValue: '' }, // optional — '' when the customer gave none
    firstName: { type: DataTypes.STRING(100), allowNull: true },
    lastName: { type: DataTypes.STRING(100), allowNull: true },
    phone: { type: DataTypes.STRING(40), allowNull: true }, // required for new / edited customers
    phoneE164: { type: DataTypes.STRING(20), allowNull: true }, // +919876543210 — used to find the customer
    whatsappSame: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }, // the phone number is on WhatsApp
    whatsapp: { type: DataTypes.STRING(40), allowNull: true }, // another WhatsApp number (optional) when it is not
    company: { type: DataTypes.STRING(150), allowNull: true },
    billing: { type: DataTypes.JSON, allowNull: true }, // { address1, address2, city, state, postcode, country }
    notes: { type: DataTypes.TEXT, allowNull: true },
    source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual' }, // manual | checkout | import
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    updatedById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, {
    sequelize, modelName: 'WcCustomer', tableName: 'wc_customers', underscored: true, paranoid: true,
    indexes: [{ fields: ['email'] }, { fields: ['phone'] }],
  });

  /**
   * Package festival prices & time offers (same idea as the Hotel's): for all packages, one type, or chosen packages.
   *  festival — a different price for travel dates (fixed / ± % / ± ₹), highest priority wins;
   *  offer    — sale prices for bookings made on sale days, in several time slots per day, each with an optional persons limit.
   */
  class WcPriceRule extends Model {}
  WcPriceRule.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    kind: { type: DataTypes.STRING(10), allowNull: false }, // festival | offer
    name: { type: DataTypes.STRING(120), allowNull: false },
    badge: { type: DataTypes.STRING(40), allowNull: true },
    packageTypes: { type: DataTypes.JSON, allowNull: true }, // ["group-package"] — null / [] = both
    packageKeys: { type: DataTypes.JSON, allowNull: true }, // ["group-package:12", …] — null / [] = every package (of those types)
    stayFrom: { type: DataTypes.DATEONLY, allowNull: true }, // travel dates (festival: required; offer: optional)
    stayTo: { type: DataTypes.DATEONLY, allowNull: true },
    weekdays: { type: DataTypes.JSON, allowNull: true },
    mode: { type: DataTypes.STRING(20), allowNull: true },
    value: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
    priority: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    saleFrom: { type: DataTypes.DATEONLY, allowNull: true },
    saleTo: { type: DataTypes.DATEONLY, allowNull: true },
    slots: { type: DataTypes.JSON, allowNull: true }, // [{ from, to, mode, value, maxPersons, label }]
    minPersons: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'WcPriceRule', tableName: 'wc_price_rules', underscored: true, paranoid: true, indexes: [{ fields: ['kind', 'active'] }] });

  /** Seats held back on a travel date (inventory): count as taken until released — never deleted. */
  class WcSeatBlock extends Model {}
  WcSeatBlock.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    contentTypeUid: { type: DataTypes.STRING(120), allowNull: false },
    entryId: { type: DataTypes.INTEGER, allowNull: false },
    travelDate: { type: DataTypes.DATEONLY, allowNull: false },
    seats: { type: DataTypes.INTEGER, allowNull: false },
    reason: { type: DataTypes.STRING(200), allowNull: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    createdByEmail: { type: DataTypes.STRING(190), allowNull: true },
    releasedAt: { type: DataTypes.DATE, allowNull: true },
    releasedByEmail: { type: DataTypes.STRING(190), allowNull: true },
  }, { sequelize, modelName: 'WcSeatBlock', tableName: 'wc_seat_blocks', underscored: true, indexes: [{ fields: ['content_type_uid', 'entry_id', 'travel_date'] }] });

  /**
   * Reviews of packages AND hotels (one place). subjectType = 'hotel' or a package type uid ('group-package', 'personal-package').
   * Verified = written from a real order / stay. Never deleted (Trash).
   */
  class WcReview extends Model {}
  WcReview.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    subjectType: { type: DataTypes.STRING(120), allowNull: false },
    subjectId: { type: DataTypes.INTEGER, allowNull: false },
    orderId: { type: DataTypes.INTEGER, allowNull: true }, // package order
    bookingId: { type: DataTypes.INTEGER, allowNull: true }, // hotel booking
    customerId: { type: DataTypes.INTEGER, allowNull: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    email: { type: DataTypes.STRING(254), allowNull: true },
    phone: { type: DataTypes.STRING(40), allowNull: true },
    rating: { type: DataTypes.INTEGER, allowNull: false }, // 1–5
    ratings: { type: DataTypes.JSON, allowNull: true }, // { value: 4, service: 5, … } (optional parts)
    title: { type: DataTypes.STRING(150), allowNull: true },
    body: { type: DataTypes.TEXT, allowNull: true },
    tripType: { type: DataTypes.STRING(20), allowNull: true }, // family | couple | solo | business | friends
    travelDate: { type: DataTypes.DATEONLY, allowNull: true }, // travel date / check-in
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' }, // pending | approved | rejected | spam
    verified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    source: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'website' }, // website | app | team | import
    reply: { type: DataTypes.TEXT, allowNull: true }, // public reply from the business
    repliedAt: { type: DataTypes.DATE, allowNull: true },
    repliedByEmail: { type: DataTypes.STRING(190), allowNull: true },
    legacyHotelReviewId: { type: DataTypes.INTEGER, allowNull: true }, // copied from the old hotel_reviews table
    createdByEmail: { type: DataTypes.STRING(190), allowNull: true },
  }, { sequelize, modelName: 'WcReview', tableName: 'wc_reviews', underscored: true, paranoid: true, indexes: [{ fields: ['subject_type', 'subject_id', 'status'] }, { fields: ['status'] }, { fields: ['order_id'] }, { fields: ['booking_id'] }] });

  /** Hotels / packages assigned to a user (empty = all). One row per user. */
  class WcAccess extends Model {}
  WcAccess.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    hotelIds: { type: DataTypes.JSON, allowNull: true }, // [3, 7]
    packageKeys: { type: DataTypes.JSON, allowNull: true }, // ["group-package:12", "personal-package:4"]
    updatedByEmail: { type: DataTypes.STRING(190), allowNull: true },
  }, { sequelize, modelName: 'WcAccess', tableName: 'wc_access', underscored: true });

  /**
   * Inventory ledger (packages and hotels): every change of stock with who / when / why. Never deleted.
   * subjectType: package type uid ('group-package', 'personal-package') or 'hotel-room'; subjectId: entry id / room type id.
   */
  class WcInventoryLog extends Model {}
  WcInventoryLog.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    subjectType: { type: DataTypes.STRING(120), allowNull: false },
    subjectId: { type: DataTypes.INTEGER, allowNull: false },
    hotelId: { type: DataTypes.INTEGER, allowNull: true },
    date: { type: DataTypes.DATEONLY, allowNull: true }, // travel date / first night
    dateTo: { type: DataTypes.DATEONLY, allowNull: true }, // last night (hotels)
    change: { type: DataTypes.INTEGER, allowNull: true }, // +taken / −freed (persons or rooms per night)
    kind: { type: DataTypes.STRING(24), allowNull: false }, // booking | cancel | reinstate | modify | hold-expired | block | release | allotment | allotment-release | out-of-order | capacity | stop-sell | overbook | waitlist-offer | alert
    ref: { type: DataTypes.STRING(60), allowNull: true }, // order / booking number, allotment code
    note: { type: DataTypes.STRING(300), allowNull: true },
    byEmail: { type: DataTypes.STRING(190), allowNull: true },
    meta: { type: DataTypes.JSON, allowNull: true },
  }, { sequelize, modelName: 'WcInventoryLog', tableName: 'wc_inventory_log', underscored: true, indexes: [{ fields: ['subject_type', 'subject_id', 'date'] }, { fields: ['kind'] }, { fields: ['created_at'] }] });

  /**
   * Allotments: stock held for an agent / corporate / channel. It counts as taken until its release
   * (release days before each travel date / night); then the unused part returns to everyone.
   * Bookings made "from the allotment" use it first.
   */
  class WcAllotment extends Model {}
  WcAllotment.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    subjectType: { type: DataTypes.STRING(120), allowNull: false }, // package type uid | 'hotel-room'
    subjectId: { type: DataTypes.INTEGER, allowNull: false }, // entry id | room type id
    hotelId: { type: DataTypes.INTEGER, allowNull: true },
    partner: { type: DataTypes.STRING(120), allowNull: false }, // agent / company name
    code: { type: DataTypes.STRING(40), allowNull: true },
    dateFrom: { type: DataTypes.DATEONLY, allowNull: false },
    dateTo: { type: DataTypes.DATEONLY, allowNull: false }, // packages: a single travel date → same as dateFrom
    quantity: { type: DataTypes.INTEGER, allowNull: false }, // seats per travel date / rooms per night
    releaseDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 7 },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'active' }, // active | released | cancelled
    note: { type: DataTypes.STRING(300), allowNull: true },
    createdByEmail: { type: DataTypes.STRING(190), allowNull: true },
    releasedAt: { type: DataTypes.DATE, allowNull: true },
    releasedByEmail: { type: DataTypes.STRING(190), allowNull: true },
  }, { sequelize, modelName: 'WcAllotment', tableName: 'wc_allotments', underscored: true, indexes: [{ fields: ['subject_type', 'subject_id', 'status'] }] });

  /** Waitlist: customers who asked for a sold-out date; offered first when seats / rooms free up. */
  class WcWaitlist extends Model {}
  WcWaitlist.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    subjectType: { type: DataTypes.STRING(120), allowNull: false }, // package type uid | 'hotel-room'
    subjectId: { type: DataTypes.INTEGER, allowNull: false },
    hotelId: { type: DataTypes.INTEGER, allowNull: true },
    date: { type: DataTypes.DATEONLY, allowNull: false }, // travel date / check-in
    dateTo: { type: DataTypes.DATEONLY, allowNull: true }, // check-out (hotels)
    quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 }, // persons / rooms
    name: { type: DataTypes.STRING(120), allowNull: false },
    phone: { type: DataTypes.STRING(40), allowNull: true },
    email: { type: DataTypes.STRING(254), allowNull: true },
    note: { type: DataTypes.STRING(300), allowNull: true },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'waiting' }, // waiting | offered | booked | expired | cancelled
    offeredAt: { type: DataTypes.DATE, allowNull: true },
    offerExpiresAt: { type: DataTypes.DATE, allowNull: true },
    source: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'website' },
    createdByEmail: { type: DataTypes.STRING(190), allowNull: true },
  }, { sequelize, modelName: 'WcWaitlist', tableName: 'wc_waitlist', underscored: true, paranoid: true, indexes: [{ fields: ['subject_type', 'subject_id', 'date', 'status'] }] });

  /** One payment received (or started) for an order — installments, office cash deposits, Razorpay links. */
  class WcPayment extends Model {}
  WcPayment.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    orderId: { type: DataTypes.INTEGER, allowNull: false },
    amount: money(false),
    method: { type: DataTypes.STRING(30), allowNull: false }, // razorpay | cash
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'created' }, // created | paid | failed | cancelled
    kind: { type: DataTypes.STRING(20), allowNull: true }, // checkout | link | office
    gatewayRef: { type: DataTypes.STRING(120), allowNull: true }, // Razorpay order id
    linkId: { type: DataTypes.STRING(120), allowNull: true }, // Razorpay payment link id
    linkUrl: { type: DataTypes.STRING(300), allowNull: true },
    transactionId: { type: DataTypes.STRING(120), allowNull: true }, // Razorpay payment id / receipt number
    receiptNo: { type: DataTypes.STRING(60), allowNull: true },
    note: { type: DataTypes.STRING(500), allowNull: true },
    receivedById: { type: DataTypes.INTEGER, allowNull: true },
    paidAt: { type: DataTypes.DATE, allowNull: true },
  }, { sequelize, modelName: 'WcPayment', tableName: 'wc_payments', underscored: true, indexes: [{ fields: ['order_id'] }, { fields: ['gateway_ref'] }, { fields: ['link_id'] }] });

  /**
   * Customer wallet — one per customer. The balance is the sum of the ledger (WcWalletTxn); entries are never edited
   * or deleted. Credits keep what is left of them (`remaining`) so the oldest / soonest-expiring credit is used first
   * and expired credit can be taken off exactly.
   */
  class WcWallet extends Model {}
  WcWallet.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    customerId: { type: DataTypes.INTEGER, allowNull: false },
    balance: { ...money(false), defaultValue: 0 },
    currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'INR' },
    walletKey: { type: DataTypes.STRING(64), allowNull: false }, // secret: the customer's wallet link (Store API)
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' }, // active | frozen
  }, { sequelize, modelName: 'WcWallet', tableName: 'wc_wallets', underscored: true, indexes: [{ unique: true, fields: ['customer_id'] }, { unique: true, fields: ['wallet_key'] }] });

  class WcWalletTxn extends Model {}
  WcWalletTxn.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    walletId: { type: DataTypes.INTEGER, allowNull: false },
    customerId: { type: DataTypes.INTEGER, allowNull: false },
    type: { type: DataTypes.STRING(10), allowNull: false }, // credit | debit
    kind: { type: DataTypes.STRING(30), allowNull: false }, // cancellation | refund | adjustment | payment | expiry | withdrawal | withdrawal-reversal | promo
    amount: money(false), // always positive
    balanceAfter: money(false),
    remaining: { ...money(true), defaultValue: null }, // credits: not used yet
    expiresAt: { type: DataTypes.DATE, allowNull: true }, // credits
    expiryWarnedAt: { type: DataTypes.DATE, allowNull: true },
    orderId: { type: DataTypes.INTEGER, allowNull: true },
    bookingId: { type: DataTypes.INTEGER, allowNull: true }, // hotel booking
    withdrawalId: { type: DataTypes.INTEGER, allowNull: true },
    reason: { type: DataTypes.STRING(500), allowNull: true },
    ref: { type: DataTypes.STRING(120), allowNull: true }, // idempotency key (e.g. cancel:order:12)
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    meta: { type: DataTypes.JSON, allowNull: true },
  }, { sequelize, modelName: 'WcWalletTxn', tableName: 'wc_wallet_txns', underscored: true, indexes: [{ fields: ['wallet_id'] }, { fields: ['customer_id'] }, { unique: true, fields: ['ref'] }, { fields: ['expires_at'] }] });

  /** A customer's request to take wallet money out (to UPI / bank). The amount is held (debited) when requested. */
  class WcWithdrawal extends Model {}
  WcWithdrawal.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    walletId: { type: DataTypes.INTEGER, allowNull: false },
    customerId: { type: DataTypes.INTEGER, allowNull: false },
    amount: money(false),
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'requested' }, // requested | approved | paid | rejected | cancelled
    method: { type: DataTypes.STRING(20), allowNull: false }, // upi | bank
    payout: { type: DataTypes.JSON, allowNull: true }, // { upiId } | { accountName, accountNumber, ifsc, bankName }
    note: { type: DataTypes.STRING(500), allowNull: true },
    payoutRef: { type: DataTypes.STRING(120), allowNull: true }, // UTR of the transfer
    decidedById: { type: DataTypes.INTEGER, allowNull: true },
    decidedAt: { type: DataTypes.DATE, allowNull: true },
    paidAt: { type: DataTypes.DATE, allowNull: true },
  }, { sequelize, modelName: 'WcWithdrawal', tableName: 'wc_withdrawals', underscored: true, indexes: [{ fields: ['customer_id'] }, { fields: ['status'] }] });

  /**
   * Invoice numbers (packages and hotel bookings). A number is given the first time an invoice is made and kept for
   * good — the PDF is drawn from the booking each time, so payments and refunds made later show on it. Never deleted.
   */
  class WcInvoice extends Model {}
  WcInvoice.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    number: { type: DataTypes.STRING(60), allowNull: false, unique: true }, // INV/2026-27/0001
    kind: { type: DataTypes.STRING(10), allowNull: false }, // package | hotel
    sourceId: { type: DataTypes.INTEGER, allowNull: false }, // WcOrder.id / HotelBooking.id
    sourceNumber: { type: DataTypes.STRING(40), allowNull: true }, // TQ-1001 / HB-1001
    prefix: { type: DataTypes.STRING(20), allowNull: false },
    fy: { type: DataTypes.STRING(7), allowNull: false }, // Indian financial year (April–March): 2026-27
    seq: { type: DataTypes.INTEGER, allowNull: false },
    issuedAt: { type: DataTypes.DATE, allowNull: false },
    customerId: { type: DataTypes.INTEGER, allowNull: true },
    // Section (packages | hotels | homestays) — its own number series, title, footer and terms (WooCommerce → <section> → Invoices).
    area: { type: DataTypes.STRING(20), allowNull: true },
    customerName: { type: DataTypes.STRING(190), allowNull: true },
    total: { type: DataTypes.DECIMAL(12, 2), allowNull: true }, // booking total when the invoice was issued
    currency: { type: DataTypes.STRING(3), allowNull: true },
    issuedBy: { type: DataTypes.STRING(190), allowNull: true }, // team member who issued it (empty = customer download / automatic)
    downloads: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lastDownloadedAt: { type: DataTypes.DATE, allowNull: true },
  }, { sequelize, modelName: 'WcInvoice', tableName: 'wc_invoices', underscored: true, indexes: [{ unique: true, fields: ['kind', 'source_id'] }, { fields: ['prefix', 'fy', 'seq'] }] });

  return { WcInvoice, WcWallet, WcWalletTxn, WcWithdrawal, WcPayment, WcPackage, WcCart, WcOrder, WcOrderItem, WcOrderNote, WcCoupon, WcCustomer, WcPriceRule, WcSeatBlock, WcReview, WcAccess, WcInventoryLog, WcAllotment, WcWaitlist };
}
