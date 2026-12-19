/**
 * WooCommerce (Packages) — WordPress WooCommerce for Trip Quickly.
 * Products are replaced by Group Package and Personal Package.
 *  - Both: Regular price, Sale price (with sale start & end date), minimum & maximum persons.
 *  - Group Package: multiple fixed Travel Dates (the only bookable dates); each date has its own sales ending before it.
 *  - Personal Package: the customer chooses any travel date.
 *
 * Admin:      /admin/plugins/woocommerce/{orders,packages,coupons,customers,reports,settings}
 * Store API:  /api/store/{packages,cart,checkout,orders,payments,webhooks}  (headless — React / Flutter)
 */
import cors from 'cors';
import { Op } from 'sequelize';
import config from '../../config/index.js';
import { apiLimiter, authLimiter } from '../../config/security.js';
import { apiHeaders } from '../../middlewares/securityHeaders.js';
import { apiAuthenticate } from '../../middlewares/apiAuth.js';
import { clientIp } from '../../services/requestContext.js';
import { forbidden, notFound, HttpError, ValidationError } from '../../services/errors.js';
import { defineModels } from './models.js';
import { User, Role } from '../../models/index.js';
import { FESTIVAL_MODES, PACKAGE_OFFER_MODES } from './packagePricing.js';
import { packageStatus } from './packageStatus.js';
import { createInventory, SEAT_STATUSES } from './inventory.js';
import { registerWcDatasets, orderWhere } from './dataTransfer.js';
import hotelModule from './hotel/index.js';
import { createReviews, REVIEW_STATUSES, TRIP_TYPES, PART_RATINGS, kindOf } from './reviews.js';
import { createAccess } from './access.js';
import { createStock, LOG_KINDS, WAITLIST_STATUSES, ALLOTMENT_STATUSES } from './stock.js';
import { createPackageData } from './packageData.js';
import { createPayments, PAYMENT_MODES, DEFAULT_PLAN } from './payments.js';
import { createWallet, WALLET_KINDS, WITHDRAWAL_STATUSES, DEFAULT_WALLET } from './wallet.js';
import { createWalletSheet, registerWalletSheetDatasets, PERIODS as SHEET_PERIODS, SHOW as SHEET_SHOW, SORTS as SHEET_SORTS, periodText } from './walletSheet.js';
import { createCancellation, DEFAULT_PACKAGE_SLABS, slabText } from './cancellation.js';
import { createValidation, FORMS, MESSAGES, PATTERNS, RULE_MESSAGES } from './validation.js';
import { createPackageFrontDesk } from './frontDesk.js';
import { createInvoices, DEFAULT_INVOICE, sendPdf, INVOICE_AREAS, PACKAGE_INVOICE_STATUSES } from './invoices.js';
import { splitShown, splitPrice, rateOf } from './totals.js';
import chartSvg from '../../services/chartSvg.js';
/** Order statuses whose travellers keep their seats (as in the commerce engine). */
const SEAT_ORDER_STATUSES = ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing', 'completed'];

/** Role-based access: one permission subject per WooCommerce section (Roles & Permissions → WooCommerce). */
export const SECTIONS = {
  'wc-orders': {
    label: 'Orders', description: 'Create (manual orders), view, edit details / notes, move to Trash — plus the rights on the right',
    actions: ['create', 'read', 'update', 'delete', 'cancel', 'payment', 'refund', 'price', 'export'],
    actionLabels: { cancel: 'Cancel orders', payment: 'Record payment / mark paid', refund: 'Refund', price: 'Change price (increase / decrease)', export: 'Export' },
  },
  'wc-customers': { label: 'Customers', description: 'Create, view, edit, move to Trash', actions: ['create', 'read', 'update', 'delete', 'export'], actionLabels: { export: 'Export' } },
  'wc-sensitive': {
    label: 'Sensitive data', description: 'Without these, amounts show as •••• and phone numbers / emails are masked everywhere in WooCommerce and Hotel pages.',
    actions: ['money', 'contact'], actionLabels: { money: 'See prices, revenue & payments', contact: 'See customer phone & email' },
  },
  'wc-packages': { label: 'Packages', description: 'View packages; edit prices, sales, travel dates & persons', actions: ['read', 'update'] },
  'wc-pricing': { label: 'Package festival & offers', description: 'Festival prices for travel dates and time-slot sale offers of packages (all, by type or chosen packages).', actions: ['create', 'read', 'update', 'delete'] },
  'wc-inventory': { label: 'Package inventory', description: 'Seats per travel date of every package, allotments, waitlist and the inventory ledger. Update = block / release seats, allotments, waitlist.', actions: ['read', 'update'] },
  'wc-reviews': { label: 'Reviews', description: 'Reviews of packages and hotels: view, add (phone / email feedback), approve / reject (edit), reply, move to Trash', actions: ['create', 'read', 'update', 'delete', 'reply'], actionLabels: { reply: 'Reply publicly' } },
  'wc-wallet': {
    label: 'TripQuickly Wallet', description: 'See TripQuickly Wallet balances and statements. Update = add / deduct money (with a reason).',
    actions: ['read', 'update', 'payout'], actionLabels: { payout: 'Approve & pay withdrawals' },
  },
  'wc-coupons': { label: 'Coupons', description: 'Create, view, edit, move to Trash', actions: ['create', 'read', 'update', 'delete'] },
  'wc-reports': { label: 'Reports', description: 'Sales reports & dashboard widget', actions: ['read'] },
  'wc-taxes': { label: 'Taxes', description: 'View / change tax rates of every section (packages & hotels)', actions: ['read', 'update'] },
  'wc-settings': { label: 'Store settings', description: 'View / change store, tax & payment settings', actions: ['read', 'update'] },
};
import {
  createCommerce, LIVE_ORDER_STATUSES, ORDER_STATUSES, PAYMENT_METHODS, COUPON_TYPES, COUPON_FOR, couponFor, TAX_CLASSES, TAX_SECTIONS, AREAS, toMinor, fromMinor, todayStr, sealSecret, openSecret, MANUAL_PAYMENT_METHODS, MANUAL_ORDER_STATUSES,
} from './service.js';

let models = {};
let wc = null;

/** Reports period from the query (?range=today|7d|30d|month|year|custom&from&to) → { range, from, to (exclusive) }. */
function reportRange(query = {}) {
  const range = ['today', '7d', '30d', 'month', 'year', 'custom'].includes(query.range) ? query.range : '30d';
  const now = new Date();
  const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  let from;
  let to = new Date(startOfDay(now).getTime() + 86_400_000);
  if (range === 'today') from = startOfDay(now);
  else if (range === '7d') from = new Date(to.getTime() - 7 * 86_400_000);
  else if (range === 'month') from = new Date(now.getFullYear(), now.getMonth(), 1);
  else if (range === 'year') from = new Date(now.getFullYear(), 0, 1);
  else if (range === 'custom') {
    from = parseDate(query.from, new Date(to.getTime() - 30 * 86_400_000));
    to = new Date(parseDate(query.to, now).getTime() + 86_400_000);
    if (to - from > 366 * 86_400_000) from = new Date(to.getTime() - 366 * 86_400_000);
    if (from >= to) from = new Date(to.getTime() - 86_400_000);
  } else from = new Date(to.getTime() - 30 * 86_400_000);
  return { range, from, to };
}
const parseDate = (s, fallback) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? new Date(`${s}T00:00:00`) : fallback);

export default {
  name: 'woocommerce',
  displayName: 'WooCommerce (Packages)',
  description: 'Sell Group Packages (fixed travel dates), Personal Packages (any date) and Hotel bookings like WooCommerce: regular & sale prices, festival prices & time offers, seats & inventory, cart, coupons, taxes, Razorpay / bank transfer / pay at office, orders, customers and reports — with Store and Hotel APIs for React & Flutter apps.',
  version: '1.0.0',
  icon: '🛒',
  settingsUrl: '/admin/plugins/woocommerce/settings',
  apiMount: '/store',
  apiSection: 'store', // also at /api/:version/store (API Endpoint Management)
  // Hotel booking is part of this plugin (app/plugins/woocommerce/hotel): same switch, shared customers, payments, coupons & taxes.
  // It keeps its own pages (/admin/plugins/hotel/…), API (/api/hotels), settings and permissions.
  modules: [hotelModule],
  // The menu is split into three areas (Packages, Hotels, Homestays & Villas — see app/middlewares/locals.js), each with
  // its own pages; "Shared by all" keeps what is one for the whole store. Hotel pages pick the area with ?type=…,
  // shared pages with ?for=… (activeQuery / notQuery light up the right item). links = first page the user may open.
  nav: [
    { label: 'All customers', url: '/admin/plugins/woocommerce/customers', notQuery: ['for=packages', 'for=hotels', 'for=homestays'], iconName: 'users', group: 'WooCommerce', heading: 'Shared by all', perm: ['read', 'wc-customers'] },
    { label: 'TripQuickly Wallet', url: '/admin/plugins/woocommerce/wallets', iconName: 'wallet', group: 'WooCommerce', heading: 'Shared by all', perm: ['read', 'wc-wallet'] },
    { label: 'Validation & messages', url: '/admin/plugins/woocommerce/validation', iconName: 'shield', group: 'WooCommerce', heading: 'Shared by all', perm: ['read', 'wc-settings'] },
    { label: 'Store settings', url: '/admin/plugins/woocommerce/settings', notQuery: 'for=packages', iconName: 'settings', group: 'WooCommerce', heading: 'Shared by all', perm: ['read', 'wc-settings'] },
    // Packages
    { label: 'Front desk', url: '/admin/plugins/woocommerce/front-desk', iconName: 'desk', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-orders'] },
    { label: 'Packages', url: '/admin/plugins/woocommerce/packages', iconName: 'package', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-packages'] },
    { label: 'Orders', url: '/admin/plugins/woocommerce/orders', iconName: 'cart', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-orders'] },
    { label: 'Customers', url: '/admin/plugins/woocommerce/customers?for=packages', activeQuery: 'for=packages', iconName: 'users', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-customers'] },
    { label: 'Invoices', url: '/admin/plugins/woocommerce/invoices?for=packages', activeQuery: 'for=packages', iconName: 'invoice', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-orders'] },
    { label: 'Inventory', url: '/admin/plugins/woocommerce/inventory', notQuery: ['for=hotels', 'for=homestays'], iconName: 'database', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-inventory'] },
    { label: 'Festival & offers', url: '/admin/plugins/woocommerce/pricing', iconName: 'tag', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-pricing'] },
    { label: 'Coupons', url: '/admin/plugins/woocommerce/coupons?for=packages', activeQuery: 'for=packages', iconName: 'percent', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-coupons'] },
    { label: 'Reviews', url: '/admin/plugins/woocommerce/reviews?for=packages', activeQuery: 'for=packages', iconName: 'star', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-reviews'] },
    { label: 'Reports', url: '/admin/plugins/woocommerce/reports', iconName: 'chart', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-reports'] },
    { label: 'Taxes', url: '/admin/plugins/woocommerce/taxes?for=packages', activeQuery: 'for=packages', iconName: 'tax', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-taxes'] },
    { label: 'Settings', url: '/admin/plugins/woocommerce/settings?for=packages', activeQuery: 'for=packages', iconName: 'settings', group: 'WooCommerce', heading: 'Packages', perm: ['read', 'wc-settings'] },
    // Hotels
    { label: 'Front desk', url: '/admin/plugins/hotel?type=hotel-property', notQuery: 'type=homestay-villa', exact: true, iconName: 'desk', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-bookings'] },
    { label: 'Hotels & rooms', url: '/admin/plugins/hotel/hotels?type=hotel-property', notQuery: 'type=homestay-villa', match: ['/admin/plugins/hotel/room-options'], iconName: 'hotel', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-properties'] },
    { label: 'Bookings', url: '/admin/plugins/hotel/bookings?type=hotel-property', notQuery: 'type=homestay-villa', iconName: 'cart', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-bookings'] },
    { label: 'Customers', url: '/admin/plugins/woocommerce/customers?for=hotels', activeQuery: 'for=hotels', iconName: 'users', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'wc-customers'] },
    { label: 'Invoices', url: '/admin/plugins/woocommerce/invoices?for=hotels', activeQuery: 'for=hotels', iconName: 'invoice', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-bookings'] },
    { label: 'Inventory', url: '/admin/plugins/hotel/calendar?type=hotel-property', notQuery: 'type=homestay-villa', also: [['/admin/plugins/woocommerce/inventory', 'for=hotels']], iconName: 'calendar', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-availability'] },
    { label: 'Festival & offers', url: '/admin/plugins/hotel/pricing?type=hotel-property', notQuery: 'type=homestay-villa', iconName: 'tag', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-pricing'] },
    { label: 'Coupons', url: '/admin/plugins/woocommerce/coupons?for=hotels', activeQuery: 'for=hotels', iconName: 'percent', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'wc-coupons'] },
    { label: 'Reviews', url: '/admin/plugins/woocommerce/reviews?for=hotels', activeQuery: 'for=hotels', match: ['/admin/plugins/hotel/reviews'], iconName: 'star', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'wc-reviews'] },
    { label: 'Reports', url: '/admin/plugins/hotel/reports?type=hotel-property', notQuery: 'type=homestay-villa', iconName: 'chart', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-reports'] },
    { label: 'Taxes', url: '/admin/plugins/woocommerce/taxes?for=hotels', activeQuery: 'for=hotels', iconName: 'tax', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'wc-taxes'] },
    { label: 'Settings', url: '/admin/plugins/hotel/settings?type=hotel-property', notQuery: 'type=homestay-villa', iconName: 'settings', group: 'WooCommerce', heading: 'Hotels', perm: ['read', 'hotel-settings'] },
    // Homestays & Villas
    { label: 'Front desk', url: '/admin/plugins/hotel?type=homestay-villa', activeQuery: 'type=homestay-villa', exact: true, iconName: 'desk', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-bookings'] },
    { label: 'Homestays & rooms', url: '/admin/plugins/hotel/hotels?type=homestay-villa', activeQuery: 'type=homestay-villa', iconName: 'home', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-properties'] },
    { label: 'Bookings', url: '/admin/plugins/hotel/bookings?type=homestay-villa', activeQuery: 'type=homestay-villa', iconName: 'cart', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-bookings'] },
    { label: 'Customers', url: '/admin/plugins/woocommerce/customers?for=homestays', activeQuery: 'for=homestays', iconName: 'users', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'wc-customers'] },
    { label: 'Invoices', url: '/admin/plugins/woocommerce/invoices?for=homestays', activeQuery: 'for=homestays', iconName: 'invoice', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-bookings'] },
    { label: 'Inventory', url: '/admin/plugins/hotel/calendar?type=homestay-villa', activeQuery: 'type=homestay-villa', also: [['/admin/plugins/woocommerce/inventory', 'for=homestays']], iconName: 'calendar', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-availability'] },
    { label: 'Festival & offers', url: '/admin/plugins/hotel/pricing?type=homestay-villa', activeQuery: 'type=homestay-villa', iconName: 'tag', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-pricing'] },
    { label: 'Coupons', url: '/admin/plugins/woocommerce/coupons?for=homestays', activeQuery: 'for=homestays', iconName: 'percent', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'wc-coupons'] },
    { label: 'Reviews', url: '/admin/plugins/woocommerce/reviews?for=homestays', activeQuery: 'for=homestays', match: ['/admin/plugins/hotel/reviews'], iconName: 'star', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'wc-reviews'] },
    { label: 'Reports', url: '/admin/plugins/hotel/reports?type=homestay-villa', activeQuery: 'type=homestay-villa', iconName: 'chart', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-reports'] },
    { label: 'Taxes', url: '/admin/plugins/woocommerce/taxes?for=homestays', activeQuery: 'for=homestays', iconName: 'tax', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'wc-taxes'] },
    { label: 'Settings', url: '/admin/plugins/hotel/settings?type=homestay-villa', activeQuery: 'type=homestay-villa', iconName: 'settings', group: 'WooCommerce', heading: 'Homestays & Villas', perm: ['read', 'hotel-settings'] },
  ],
  defaultConfig: {
    storeName: '',
    adminEmail: '',
    currency: 'INR',
    taxEnabled: true,
    pricesIncludeTax: true,
    taxLabel: 'GST',
    standardRate: 5,
    reducedRate: 0,
    orderPrefix: 'TQ-',
    holdStockMinutes: 60,
    enableCoupons: true,
    sendEmails: true,
    requirePhone: true,
    requireTravellerNames: false,
    autoApproveReviews: false,
    termsUrl: '',
    payments: {
      razorpay: { enabled: false, title: 'Razorpay (UPI, cards, netbanking, wallets)', keyId: '', keySecret: '', webhookSecret: '' },
      bacs: { enabled: true, title: 'Direct bank transfer', instructions: '', accountName: '', accountNumber: '', bankName: '', ifsc: '', branch: '' },
      pay_at_office: { enabled: true, title: 'Cash deposit at our office', instructions: '' },
    },
    // Website / app booking closes this many days before travel (the team can still book).
    bookingCutoffDays: { 'group-package': 60, 'personal-package': 7 },
    paymentPlan: DEFAULT_PLAN,
    wallet: DEFAULT_WALLET,
    // Package cancellation: charge (% of the money paid) by days before travel; the rest goes to the customer's wallet.
    cancellation: { slabs: DEFAULT_PACKAGE_SLABS, customerCanCancel: true, refundTo: 'wallet' },
    // Invoices (PDF): business details, GSTIN, number prefix (Settings → Invoices).
    invoice: DEFAULT_INVOICE,
  },

  register(ctx) {
    models = defineModels(ctx.sequelize);
    Object.assign(ctx.models, models);
    for (const [subject, d] of Object.entries(SECTIONS)) {
      ctx.permissionService.registerSubject({ subject, label: `WooCommerce · ${d.label}`, description: d.description, actions: d.actions, actionLabels: d.actionLabels, group: 'WooCommerce' });
    }
  },

  async bootstrap(ctx) {
    wc = createCommerce(ctx, models);
    ctx.service = wc;
    ctx.inventory = createInventory({ ctx, models, wc });
    ctx.reviews = createReviews({ ctx, models, wc });
    wc.reviews = ctx.reviews;
    ctx.access = createAccess({ ctx, models });
    wc.access = ctx.access;
    wc.viewMoney = ctx.access.viewMoney(wc.money);
    ctx.stock = createStock({ ctx, models });
    wc.stock = ctx.stock;
    // Package data (price, persons, seats, sales) as a Content-Type Builder component on both package types.
    ctx.packageData = createPackageData(ctx, wc, models);
    wc.packageData = ctx.packageData;
    ctx.packageData.register();
    // Installments, payment ledger and automatic payment requests.
    // Admin-driven form rules and customer-facing messages (Store → Validation).
    ctx.validation = createValidation({ ctx, wc });
    wc.messages = ctx.validation;
    ctx.payments = createPayments({ ctx, models, wc });
    ctx.frontDesk = createPackageFrontDesk({ ctx, models, wc });
    wc.payments = ctx.payments;
    // Customer wallet + cancellation policy (refunds to the wallet).
    ctx.wallet = createWallet({ ctx, models, wc });
    ctx.walletSheet = createWalletSheet({ ctx, models }); // balance sheet (all customers / one customer)
    wc.wallet = ctx.wallet;
    ctx.cancellation = createCancellation({ ctx, models, wc });
    wc.cancellation = ctx.cancellation;
    // Invoices (PDF) for package orders and hotel bookings (numbers per financial year).
    ctx.invoices = createInvoices({ ctx, models, wc });
    wc.invoices = ctx.invoices;
    wc.sendPdf = sendPdf;
    // Packages in the inventory system (allotments, waitlist, ledger, alerts).
    const liveSeatItems = async (where) => {
      const items = await models.WcOrderItem.findAll({ where, attributes: ['orderId', 'quantity', 'travelDate'] });
      if (!items.length) return [];
      const live = new Set((await models.WcOrder.findAll({ where: { id: { [Op.in]: [...new Set(items.map((i) => i.orderId))] }, status: { [Op.in]: SEAT_ORDER_STATUSES } }, attributes: ['id'] })).map((o) => o.id));
      return items.filter((i) => live.has(i.orderId));
    };
    for (const uid of ['group-package', 'personal-package']) {
      ctx.stock.registerKind(uid, {
        label: uid === 'group-package' ? 'Group Package' : 'Personal Package',
        name: async (id) => (await wc.packageChoices()).find((c) => c.uid === uid && c.id === Number(id))?.name || `#${id}`,
        /** Free seats on a travel date (null = no seat limit). */
        available: async (id, date) => {
          const meta = await wc.getMeta(uid, Number(id));
          const cap = wc.seatsCap(meta, date);
          if (cap == null) return null;
          return Math.max(0, cap - ((await wc.seatsTaken(uid, Number(id))).get(date) || 0));
        },
        validateDate: async (id, date) => {
          if (uid !== 'group-package') return null;
          const meta = await wc.getMeta(uid, Number(id));
          return (meta.travelDates || []).some((t) => t.date === date) ? null : `${date} is not a travel date of this package.`;
        },
        allotmentUsed: async (a) => (await liveSeatItems({ allotmentId: a.id })).reduce((t, i) => t + i.quantity, 0),
      });
    }
    // Ledger + alerts + waitlist from orders.
    const seatLines = async (order) => (await models.WcOrderItem.findAll({ where: { orderId: order.id } })).filter((i) => i.travelDate && wc.isPackageType(i.contentTypeUid));
    const afterTaken = async (i) => {
      const meta = await wc.getMeta(i.contentTypeUid, i.entryId);
      const cap = wc.seatsCap(meta, i.travelDate);
      if (cap == null) return;
      const taken = (await wc.seatsTaken(i.contentTypeUid, i.entryId)).get(i.travelDate) || 0;
      await ctx.stock.checkAlert(i.contentTypeUid, i.entryId, i.travelDate, { cap, taken });
    };
    // Content API (GET /api/v1/group-packages …): each package entry gets the same price block as the package list.
    ctx.hooks.register('api.contentPricing', () => (ctx.enabled() ? { uids: wc.packageTypes(), priceOf: (uid, ids) => wc.pricingFor(uid, ids) } : null), { plugin: 'woocommerce' });
    ctx.hooks.register('wc.orderCreated', async ({ order, user }) => {
      if (!SEAT_ORDER_STATUSES.includes(order.status)) return;
      for (const i of await seatLines(order)) {
        await ctx.stock.log({ subjectType: i.contentTypeUid, subjectId: i.entryId, date: i.travelDate, change: i.quantity, kind: 'booking', ref: order.number, note: i.allotmentId ? `From allotment #${i.allotmentId}` : (order.createdVia === 'admin' ? 'Manual order' : 'Website / app'), user });
        await afterTaken(i);
      }
    }, { plugin: 'woocommerce' });
    ctx.hooks.register('wc.orderStatusChanged', async ({ order, from, to, user }) => {
      const was = SEAT_ORDER_STATUSES.includes(from); const now = SEAT_ORDER_STATUSES.includes(to);
      if (was === now) return;
      for (const i of await seatLines(order)) {
        await ctx.stock.log({ subjectType: i.contentTypeUid, subjectId: i.entryId, date: i.travelDate, change: now ? i.quantity : -i.quantity, kind: now ? 'reinstate' : (to === 'cancelled' && !user ? 'hold-expired' : 'cancel'), ref: order.number, note: `${from} → ${to}`, user });
        if (now) await afterTaken(i); else await ctx.stock.offerWaitlist(i.contentTypeUid, i.entryId, i.travelDate);
      }
    }, { plugin: 'woocommerce' });
    const { hooks, permissionService } = ctx;

    // One-time upgrades: old single "commerce" permission → per-section permissions; customers from past orders.
    const upgrade = async () => {
      const c = ctx.config();
      const next = { ...c };
      if (!c.permissionsMigrated) {
        const { Permission } = ctx.models;
        const old = Permission ? await Permission.findAll({ where: { subject: 'commerce' } }) : [];
        for (const p of old) {
          for (const [subject, d] of Object.entries(SECTIONS)) {
            const actions = p.action === 'manage' ? d.actions : d.actions.filter((a) => a === 'read');
            for (const action of actions) {
              if (!(await Permission.findOne({ where: { roleId: p.roleId, subject, action } }))) await Permission.create({ roleId: p.roleId, subject, action, conditions: null });
            }
          }
        }
        if (old.length) { permissionService.invalidate(); console.log(`[woocommerce] moved ${old.length} WooCommerce permission(s) to the new per-section permissions`); }
        next.permissionsMigrated = true;
      }
      if (!c.customersImported) {
        const n = await wc.importCustomersFromOrders();
        if (n) console.log(`[woocommerce] created ${n} customer record(s) from existing orders`);
        next.customersImported = true;
      }
      if (!c.taxesPermMigrated) {
        // New "Taxes" section: roles that could see / change store settings get the same on Taxes.
        const { Permission } = ctx.models;
        const old = Permission ? await Permission.findAll({ where: { subject: 'wc-settings' } }) : [];
        for (const p of old) {
          if (!(await Permission.findOne({ where: { roleId: p.roleId, subject: 'wc-taxes', action: p.action } }))) await Permission.create({ roleId: p.roleId, subject: 'wc-taxes', action: p.action, conditions: null });
        }
        if (old.length) permissionService.invalidate();
        next.taxesPermMigrated = true;
      }
      if (!c.packagePermsMigrated) {
        // New sections: roles that could see packages get read on Inventory & Festival offers; those that could change packages get the rest.
        const { Permission } = ctx.models;
        const old = Permission ? await Permission.findAll({ where: { subject: 'wc-packages' } }) : [];
        const grant = async (roleId, subject, action) => { if (!(await Permission.findOne({ where: { roleId, subject, action } }))) await Permission.create({ roleId, subject, action, conditions: null }); };
        for (const p of old) {
          if (p.action === 'read') { await grant(p.roleId, 'wc-inventory', 'read'); await grant(p.roleId, 'wc-pricing', 'read'); }
          if (p.action === 'update') { await grant(p.roleId, 'wc-inventory', 'update'); for (const a of ['create', 'update', 'delete']) await grant(p.roleId, 'wc-pricing', a); }
        }
        if (old.length) permissionService.invalidate();
        next.packagePermsMigrated = true;
      }
      if (!c.reviewPermsMigrated) {
        // One Reviews page for packages and hotels: roles with hotel review rights get the same on Reviews (+ reply with update).
        const { Permission } = ctx.models;
        const old = Permission ? await Permission.findAll({ where: { subject: 'hotel-reviews' } }) : [];
        const grant = async (roleId, action) => { if (!(await Permission.findOne({ where: { roleId, subject: 'wc-reviews', action } }))) await Permission.create({ roleId, subject: 'wc-reviews', action, conditions: null }); };
        for (const p of old) { await grant(p.roleId, p.action); if (p.action === 'update') await grant(p.roleId, 'reply'); }
        if (old.length) permissionService.invalidate();
        next.reviewPermsMigrated = true;
      }
      if (!c.actionRightsMigrated) {
        // New per-action rights: roles keep what they could do before (update → cancel / payment / refund / price; read → export),
        // and every role with any WooCommerce or Hotel right keeps seeing prices and contact details.
        const { Permission } = ctx.models;
        if (Permission) {
          const grant = async (roleId, subject, action) => { if (!(await Permission.findOne({ where: { roleId, subject, action } }))) await Permission.create({ roleId, subject, action, conditions: null }); };
          const all = await Permission.findAll({});
          const roles = new Set();
          for (const p of all) {
            if (String(p.subject).startsWith('wc-') || String(p.subject).startsWith('hotel-')) roles.add(p.roleId);
            if (p.subject === 'wc-orders' && p.action === 'update') for (const a of ['cancel', 'payment', 'refund', 'price']) await grant(p.roleId, 'wc-orders', a);
            if (p.subject === 'wc-orders' && p.action === 'read') await grant(p.roleId, 'wc-orders', 'export');
            if (p.subject === 'wc-customers' && p.action === 'read') await grant(p.roleId, 'wc-customers', 'export');
            if (p.subject === 'hotel-bookings' && p.action === 'update') for (const a of ['cancel', 'payment', 'refund', 'checkin', 'price']) await grant(p.roleId, 'hotel-bookings', a);
            if (p.subject === 'hotel-bookings' && p.action === 'read') await grant(p.roleId, 'hotel-bookings', 'export');
          }
          for (const roleId of roles) { await grant(roleId, 'wc-sensitive', 'money'); await grant(roleId, 'wc-sensitive', 'contact'); }
          permissionService.invalidate();
        }
        next.actionRightsMigrated = true;
      }
      if (!c.walletPermsMigrated) {
        // Wallet rights: who sees customers sees wallets; who can refund orders can adjust wallets and pay withdrawals.
        const { Permission } = ctx.models;
        if (Permission) {
          const grant = async (roleId, action) => { if (!(await Permission.findOne({ where: { roleId, subject: 'wc-wallet', action } }))) await Permission.create({ roleId, subject: 'wc-wallet', action, conditions: null }); };
          for (const p of await Permission.findAll({ where: { subject: 'wc-customers', action: 'read' } })) await grant(p.roleId, 'read');
          for (const p of await Permission.findAll({ where: { subject: 'wc-orders', action: 'refund' } })) { await grant(p.roleId, 'update'); await grant(p.roleId, 'payout'); }
          permissionService.invalidate();
        }
        next.walletPermsMigrated = true;
      }
      if (['permissionsMigrated', 'customersImported', 'taxesPermMigrated', 'packagePermsMigrated', 'reviewPermsMigrated', 'actionRightsMigrated', 'walletPermsMigrated'].some((k) => next[k] !== c[k])) await ctx.setConfig(next);
    };
    await upgrade().catch((err) => console.error('[woocommerce] upgrade failed:', err.message));

    // Content Manager lists of packages: Regular price and Sale price columns.
    hooks.register('entry.listPrices', async ({ uid, ids, user }) => {
      if (!ctx.enabled() || !wc.isPackageType(uid) || !(await permissionService.can(user, 'read', 'wc-packages'))) return null;
      const scope = await ctx.access.scopeFor(user);
      await ctx.access.markVisibility(user);
      return { unit: 'per person', money: wc.viewMoney, prices: await wc.tablePrices(uid, ids.filter((id) => ctx.access.packageAllowed(scope, uid, id))) };
    }, { plugin: 'woocommerce' });

    // "Package data" box in the entry editor (WooCommerce "Product data").
    hooks.register('entry.editorPanels', async ({ uid, id, user }) => {
      if (!ctx.enabled() || !wc.isPackageType(uid) || !(await permissionService.can(user, 'read', 'wc-packages'))) return null;
      if (!ctx.access.packageAllowed(await ctx.access.scopeFor(user), uid, id)) return null; // not one of this user's packages
      await ctx.access.markVisibility(user);
      const t = ctx.registry.get(uid);
      const meta = await wc.getMeta(uid, id);
      if (wc.bookingStyle(uid) === 'fixed-dates') meta.seatsTaken = await wc.seatsTaken(uid, id);
      const raw = await ctx.entryService.getRaw(uid, id);
      const dynField = null;
      const deps = wc.bookingStyle(uid) === 'fixed-dates' ? wc.departures(meta) : [];
      const sold = await models.WcOrderItem.sum('quantity', { where: { contentTypeUid: uid, entryId: id } }).catch(() => 0);
      return {
        id: 'wc-package', placement: 'main', partial: 'plugins/woocommerce/package-panel',
        data: {
          wcUid: uid, wcId: id, wcMeta: meta, wcDynField: dynField, wcDepartures: deps, wcSold: sold || 0, wcCurrency: ctx.config().currency || 'INR',
          // Package data field in use → the box edits the same data (saved at once; the field on the page follows).
          wcInFields: ctx.packageData.enabled(uid),
          wcCanEdit: (await permissionService.can(user, 'update', uid)) && (await permissionService.can(user, 'update', 'wc-packages')) && !ctx.access.moneyHidden(), wcMoney: wc.viewMoney, wcFromMinor: fromMinor,
          wcFixed: wc.bookingStyle(uid) === 'fixed-dates', wcTypeName: t.schema.displayName, wcToday: todayStr(), wcGross: (minor) => wc.grossPrice(uid, minor, meta.taxClass), wcTaxLabel: wc.taxSettings().label,
        },
      };
    }, { plugin: 'woocommerce' });

    // Users → edit: "Hotels & packages this user manages" (empty = all).
    hooks.register('user.adminSections', async ({ user, actor }) => {
      if (!ctx.enabled() || !user || user.role?.code === 'super-admin') return null;
      const editable = (await permissionService.can(actor, 'update', 'users')) && (actor.role?.code === 'super-admin' || permissionService.outranks(actor, user.role));
      const a = await ctx.access.getAssignment(user.id);
      const packages = [];
      for (const c of await wc.packageChoices()) packages.push({ key: `${c.uid}:${c.id}`, name: c.name, type: c.type });
      const hotels = await hooks.collect('wc.couponHotels', {});
      return { id: 'wc-access', partial: 'plugins/woocommerce/user-access', data: { accUserId: user.id, accHotels: hotels, accPackages: packages, accAssigned: a, accEditable: editable } };
    }, { plugin: 'woocommerce' });
    hooks.register('user.deleted', async ({ user }) => { await models.WcAccess.destroy({ where: { userId: user.id } }); }, { plugin: 'woocommerce' });

    hooks.register('dashboard.widgets', async ({ user }) => {
      if (!ctx.enabled() || !(await permissionService.can(user, 'read', 'wc-reports'))) return null;
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const r30 = await wc.report({ from: new Date(Date.now() - 30 * 86_400_000), to: new Date(Date.now() + 60_000) });
      const today = await wc.report({ from: start, to: new Date(Date.now() + 60_000) });
      const waiting = await models.WcOrder.count({ where: { status: { [Op.in]: ['processing', 'on-hold', 'partially-paid', 'payment-overdue'] } } });
      await ctx.access.markVisibility(user);
      return { id: 'woocommerce', partial: 'plugins/woocommerce/widget', data: { wcToday: today, wc30: r30, wcWaiting: waiting, wcMoney: wc.viewMoney } };
    }, { plugin: 'woocommerce' });

    // Hold stock: cancel unpaid online orders after N minutes (every 5 minutes).
    const sweep = async () => {
      if (!ctx.enabled()) return;
      await wc.cancelUnpaid().catch((err) => console.error('[woocommerce] cancel unpaid failed:', err.message));
      await ctx.payments.sweep().catch((err) => console.error('[woocommerce] payment requests failed:', err.message)); // runs at most hourly
      await ctx.wallet.sweep().catch((err) => console.error('[woocommerce] wallet expiry failed:', err.message)); // hourly: expire credits, warn customers
    };
    if (config.jobsEnabled) { // JOBS_ENABLED=false on extra servers (one server runs the jobs)
      setTimeout(sweep, 30_000).unref();
      setInterval(sweep, 5 * 60_000).unref();
    }
  },

  // ── Admin ───────────────────────────────────────────────────────────────────
  routes(router, ctx) {
    const { permissionService, registry } = ctx;
    /** Route guard: need('wc-orders', 'update') */
    const need = (subject, action) => async (req, res, next) => ((await permissionService.can(req.user, action, subject)) ? next() : next(forbidden(`You do not have permission to ${action === 'read' ? 'view' : action} ${SECTIONS[subject].label.toLowerCase()}.`)));
    /** What the signed-in user may do in every section (for buttons / links). */
    const permsFor = async (user) => {
      const out = {};
      for (const [subject, d] of Object.entries(SECTIONS)) {
        const key = subject.replace(/^wc-/, '');
        out[key] = {};
        for (const a of new Set(['create', 'read', 'update', 'delete', ...d.actions])) out[key][a] = d.actions.includes(a) && (await permissionService.can(user, a, subject));
      }
      return out;
    };
    const wantsJson = (req) => req.get('x-requested-with') === 'fetch' || req.is('application/json');
    // Per-request permissions (never shared between requests).
    router.use(async (req, res, next) => {
      // Section of the page (breadcrumb / heading): ?for=packages | hotels | homestays, else the shared pages, else Packages.
      const shared = /^\/(customers|wallets|validation|settings)(\/|$)/.test(req.path) || (/^\/(coupons|reviews|taxes)\/?$/.test(req.path) && !AREAS[req.query.for]);
      res.locals.areaLabel = AREAS[req.query.for] || (req.path.startsWith('/settings') ? 'Shared by all' : shared ? 'WooCommerce' : 'Packages');
      res.locals.wcPerms = req.user ? await permsFor(req.user) : {};
      // Sensitive data + assigned hotels / packages (Users → "Hotels & packages this user manages").
      const vis = await ctx.access.markVisibility(req.user);
      const scope = await ctx.access.scopeFor(req.user);
      res.locals.wcVisible = vis;
      res.locals.wcScope = { ...scope, reviews: ctx.access.reviewScope(scope) };
      res.locals.wcContact = ctx.access.viewContact;
      res.locals.walletName = ctx.wallet.name(); // "TripQuickly Wallet" (Settings → Wallet → Name)
      ctx.access.maskRender(res);
      next();
    });
    // Editing names, phones and emails needs "See customer phone & email" (otherwise the masked values would be saved).
    const needContact = (req, res, next) => (ctx.access.contactHidden() ? next(forbidden('You cannot see customer phone numbers and emails, so you cannot edit them.')) : next());
    router.get(['/customers/new', '/customers/:id/edit'], needContact);
    router.post(['/customers', '/orders', '/orders/:id/details'], needContact);
    router.post('/customers/:id', (req, res, next) => (/^\d+$/.test(req.params.id) ? needContact(req, res, next) : next()));
    const scopeOf = (res) => res.locals.wcScope || { hotels: null, packages: null };
    /** Can this user act on this order (it holds one of their packages)? */
    const orderInScope = async (res, order) => {
      const sc = scopeOf(res);
      if (!sc.packages) return true;
      const items = await models.WcOrderItem.findAll({ where: { orderId: order.id }, attributes: ['contentTypeUid', 'entryId'] });
      return items.some((i) => sc.packages.has(`${i.contentTypeUid}:${i.entryId}`));
    };
    const common = () => ({ splitShown, splitPrice, rateOf, wcMoney: wc.viewMoney, wcContact: ctx.access.viewContact, moneyHidden: ctx.access.moneyHidden(), contactHidden: ctx.access.contactHidden(), ORDER_STATUSES, PAYMENT_METHODS: MANUAL_PAYMENT_METHODS, COUPON_TYPES, COUPON_FOR, couponFor, fromMinor, toMinor, wcCurrency: ctx.config().currency || 'INR' });
    const say = (req, kind, msg) => req.flash && req.flash(kind, msg);
    const ensure = (req, res, next) => (wc ? next() : next(new HttpError(503, 'WooCommerce is starting…')));
    router.use(ensure);

    // Orders list
    // ── Package front desk (today's departures, next 2 weeks, seats, money to collect — with charts) ──
    router.get('/front-desk', need('wc-orders', 'read'), async (req, res) => {
      const types = wc.packageTypes().map((uid) => ({ uid, name: registry.getSchema(uid)?.displayName || uid }));
      const type = types.some((x) => x.uid === req.query.type) ? req.query.type : '';
      const fd = await ctx.frontDesk.build({ scope: scopeOf(res), type });
      res.render(ctx.view('front-desk'), { title: 'Package front desk', ...common(), fd, types, type, viz: chartSvg, perms: res.locals.wcPerms, pageScripts: ['/js/viz.js'] });
    });

    router.get('/orders', need('wc-orders', 'read'), async (req, res) => {
      const { WcOrder } = models;
      const { where, trash } = orderWhere(req.query); // same filters as the export
      const scopedIds = await ctx.access.orderIdsFor(scopeOf(res)); // only orders with this user's packages
      if (scopedIds) where.id = { [Op.in]: scopedIds };
      const status = ORDER_STATUSES[req.query.status] ? req.query.status : trash ? 'trash' : '';
      const q = String(req.query.q || '').trim().slice(0, 100);
      const pageSize = [10, 20, 50, 100].includes(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 20;
      const page = Math.max(1, Number(req.query.page) || 1);
      const { rows, count } = await WcOrder.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize, paranoid: !trash });
      const counts = {};
      const inScope = scopedIds ? { id: { [Op.in]: scopedIds } } : {};
      for (const s of Object.keys(ORDER_STATUSES)) counts[s] = await WcOrder.count({ where: { ...inScope, status: s } });
      counts.trash = await WcOrder.count({ where: { ...inScope, deletedAt: { [Op.ne]: null } }, paranoid: false });
      const itemCounts = new Map();
      if (rows.length) for (const it of await models.WcOrderItem.findAll({ where: { orderId: rows.map((r) => r.id) }, attributes: ['orderId', 'quantity', 'name'] })) {
        const c = itemCounts.get(it.orderId) || { travellers: 0, names: [] }; c.travellers += it.quantity; c.names.push(it.name); itemCounts.set(it.orderId, c);
      }
      const hotelRead = ctx.manager?.isEnabled?.('hotel') && (await permissionService.can(req.user, 'read', 'hotel-bookings'));
      res.render(ctx.view('orders'), {
        title: 'Orders', ...common(), hotelRead, hotelCount: hotelRead ? await ctx.manager.get('hotel')?.models?.HotelBooking?.count?.() || 0 : 0, orders: rows, itemCounts, counts, status, q, method: req.query.method || '', from: req.query.from || '', to: req.query.to || '',
        pagination: { page, pageSize, total: count, pageCount: Math.ceil(count / pageSize) }, pageSize, pageSizes: [10, 20, 50, 100],
        listQueryString: new URLSearchParams(Object.entries({ status, q, method: req.query.method || '', via: req.query.via || '', from: req.query.from || '', to: req.query.to || '', pageSize: pageSize !== 20 ? pageSize : '' }).filter(([, v]) => v)).toString(),
        via: req.query.via || '', trash, perms: res.locals.wcPerms,
      });
    });

    router.get('/orders/export.csv', need('wc-orders', 'export'), async (req, res) => {
      const orders = await models.WcOrder.findAll({ order: [['createdAt', 'DESC']], limit: 20_000 });
      const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [['Order', 'Date', 'Status', 'Customer', 'Email', 'Phone', 'Payment', 'Transaction', 'Subtotal (before tax)', 'Discount (before tax)', 'Tax', 'TCS', 'Total', 'Refunded', 'Currency'].map(csv).join(',')];
      // Subtotal − Discount + Tax + TCS = Total (prices that include GST are shown before GST).
      for (const o of orders) { const t = wc.shownOrderTotals(o); lines.push([o.number, new Date(o.createdAt).toISOString(), ORDER_STATUSES[o.status], o.customerName, o.customerEmail, o.customerPhone, o.paymentMethodTitle, o.transactionId, fromMinor(t.subtotal), fromMinor(t.discount), fromMinor(t.tax), fromMinor(t.tcs), o.total, o.refundedTotal, o.currency].map(csv).join(',')); }
      res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="orders-${todayStr()}.csv"`).send(`﻿${lines.join('\n')}`);
    });

    const loadOrder = async (req, res = req.res) => {
      const order = await models.WcOrder.findByPk(req.params.id);
      if (!order) throw notFound('Order');
      if (res && !(await orderInScope(res, order))) throw forbidden('This order is not for one of your packages.');
      return order;
    };

    // ── Manual orders ──
    const orderForm = async (res, { values = {}, errors = {}, customer = null, preset = null, allotment = null } = {}) => {
      const sc = scopeOf(res);
      const choices = (await wc.packageChoices()).filter((c) => ctx.access.packageAllowed(sc, c.uid, c.id)); // only the user's assigned packages
      const enabled = wc.enabledPayments().map((m) => m.id);
      res.render(ctx.view('order-form'), {
        title: 'New order', ...common(), values, errors, customer, choices, enabledMethods: enabled, preset, taxLabel: wc.taxSettings().label,
        MANUAL_ORDER_STATUSES, perms: res.locals.wcPerms, today: todayStr(), allotment,
      });
    };
    router.get('/orders/new', need('wc-orders', 'create'), async (req, res) => {
      const customer = req.query.customer ? await models.WcCustomer.findByPk(req.query.customer) : null;
      // ?package=group-package:12&date=2027-01-10&persons=2 — from "Book for this customer" on the customer page.
      const m = /^([a-z0-9-]+):(\d+)$/.exec(String(req.query.package || ''));
      const preset = m ? { key: `${m[1]}:${m[2]}`, date: /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? req.query.date : '', persons: Math.max(1, Math.min(500, Number(req.query.persons) || 0)) || null } : null;
      // ?allotment=ID — "Book from allotment" (Inventory → Allotments): the package, travel date and partner are preset.
      let allotment = null;
      if (req.query.allotment) {
        const a = await models.WcAllotment.findByPk(Number(req.query.allotment));
        if (a && a.status === 'active' && a.subjectType !== 'hotel-room') allotment = { id: a.id, partner: a.partner, code: a.code, key: `${a.subjectType}:${a.subjectId}`, date: a.dateFrom, left: await wc.allotmentLeft(a, a.dateFrom) };
      }
      await orderForm(res, { customer, values: customer ? { customerId: customer.id } : {}, preset: allotment ? { key: allotment.key, date: allotment.date, persons: 1 } : preset, allotment });
    });
    router.post('/orders', need('wc-orders', 'create'), async (req, res) => {
      const input = typeof req.body.payload === 'string' ? JSON.parse(req.body.payload || '{}') : req.body;
      const sc = scopeOf(res);
      for (const l of [].concat(input.lines || [])) {
        if (l && !ctx.access.packageAllowed(sc, l.type, l.id)) throw forbidden('One of the packages is not assigned to you.');
        // Increase / decrease of the price needs the "Change price" right.
        if (l && ((l.adjustMode && Number(l.adjustValue || 0)) || (l.unitPrice !== undefined && l.unitPrice !== null && l.unitPrice !== '')) && !(await permissionService.can(req.user, 'price', 'wc-orders'))) throw forbidden('You cannot change prices on orders.');
      }
      try {
        const order = await wc.createManualOrder(input, req.user);
        if (wantsJson(req)) return res.json({ ok: true, id: order.id, number: order.number, url: `/admin/plugins/woocommerce/orders/${order.id}` });
        say(req, 'success', `Order ${order.number} created.`);
        return res.redirect(`/admin/plugins/woocommerce/orders/${order.id}`);
      } catch (err) {
        if (err instanceof ValidationError && wantsJson(req)) return res.status(422).json({ error: { status: 422, name: 'ValidationError', message: err.message, details: err.details } });
        throw err;
      }
    });
    // Customer lookup for the order form.
    router.get('/customers/search.json', need('wc-orders', 'create'), async (req, res) => {
      const r = await wc.customers({ q: String(req.query.q || '').slice(0, 100), pageSize: 10 });
      const m = ctx.access.viewContact;
      res.json({ data: r.data.map((c) => ({ id: c.id, name: c.name, email: m(c.email), phone: m(c.phone), whatsappSame: c.whatsappSame !== false, whatsapp: m(c.whatsapp) || null, firstName: c.firstName, lastName: c.lastName, billing: ctx.access.contactHidden() ? {} : c.billing || {}, contactHidden: ctx.access.contactHidden() })) });
    });

    router.get('/orders/:id', need('wc-orders', 'read'), async (req, res) => {
      const order = await models.WcOrder.findByPk(req.params.id, { paranoid: false });
      if (!order) throw notFound('Order');
      if (!(await orderInScope(res, order))) throw forbidden('This order is not for one of your packages.');
      const items = await wc.orderItems(order);
      const notes = await models.WcOrderNote.findAll({ where: { orderId: order.id }, order: [['id', 'DESC']] });
      const history = order.customerId ? await models.WcOrder.count({ where: { customerId: order.customerId } }) : order.customerEmail ? await models.WcOrder.count({ where: { customerEmail: order.customerEmail } }) : 1;
      res.render(ctx.view('order'), {
        title: `Order ${order.number}`, ...common(), order, items, notes, history, perms: res.locals.wcPerms,
        canManage: res.locals.wcPerms.orders?.update && !order.deletedAt, customer: order.customerId ? await models.WcCustomer.findByPk(order.customerId, { paranoid: false }) : null,
        refundable: (order.schedule ? toMinor(order.amountPaid || 0) : toMinor(order.total)) - toMinor(order.refundedTotal || 0),
        payState: order.schedule ? ctx.payments.state(order) : null, payments: await ctx.payments.list(order.id), PAYMENT_MODES, payOnline: ctx.payments.rpReady(),
        cancelPreview: await ctx.cancellation.preview(order), walletBalance: order.customerId ? toMinor((await ctx.wallet.walletOf(order.customerId, { create: false }))?.balance || 0) : 0,
        tcsLabel: wc.taxSettings().tcs.label, taxLabel: wc.taxSettings().label, shown: wc.shownOrderTotals(order),
        invoice: { can: (await ctx.invoices.canInvoiceOrder(order)).ok && !order.deletedAt, number: (await ctx.invoices.find('package', order.id))?.number || null },
      });
    });

    // Invoice (PDF) of an order — the number is given the first time. ?inline=1 opens it in the browser tab.
    router.get('/orders/:id/invoice', need('wc-orders', 'read'), async (req, res) => {
      const order = await models.WcOrder.findByPk(req.params.id, { paranoid: false });
      if (!order) throw notFound('Order');
      if (!(await orderInScope(res, order))) throw forbidden('This order is not for one of your packages.');
      const out = await ctx.invoices.packageInvoice(order, { by: req.user });
      await wc.audit({ action: 'order.invoice', user: req.user, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, meta: { invoice: out.invoice.number } });
      sendPdf(res, out, { inline: req.query.inline === '1' });
    });

    // Installments: record a payment received (cash at office / online) and send a payment request now.
    router.post('/orders/:id/payments', need('wc-orders', 'payment'), async (req, res) => {
      const order = await loadOrder(req);
      const b = req.body || {};
      if (String(b.method) === 'wallet') {
        if (!order.customerId) throw new ValidationError({ method: `This order has no customer, so there is no ${ctx.wallet.name()} to use.` }, `This order has no customer, so there is no ${ctx.wallet.name()} to use.`);
        await wc.payFromWallet(order, order.customerId, toMinor(b.amount), req.user);
        req.flash('success', `Paid ${wc.money(toMinor(b.amount), order.currency)} from the customer's ${ctx.wallet.name()}.`);
        return res.redirect(back(req, order));
      }
      await ctx.payments.record(order, { amount: toMinor(b.amount), method: String(b.method || ''), transactionId: String(b.transactionId || '').trim() || null, receiptNo: String(b.receiptNo || '').trim() || null, note: String(b.note || '').trim().slice(0, 300), actor: req.user });
      req.flash('success', `Payment recorded for order ${order.number}.`);
      res.redirect(back(req, order));
    });
    router.post('/orders/:id/payment-request', need('wc-orders', 'payment'), async (req, res) => {
      const order = await loadOrder(req);
      const r = await ctx.payments.sendRequest(order, { actor: req.user, reason: order.status === 'payment-overdue' ? 'overdue' : 'request' });
      req.flash('success', `Payment request for ${wc.money(r.amount, order.currency)} ${r.link?.linkUrl ? 'sent with a Razorpay link' : 'noted'}${r.emailed ? ' and emailed' : ''}.`);
      res.redirect(back(req, order));
    });

    const back = (req, order) => `/admin/plugins/woocommerce/orders/${order.id}`;
    router.post('/orders/:id/status', need('wc-orders', 'update'), async (req, res) => {
      const order = await loadOrder(req);
      if (['cancelled', 'refunded'].includes(String(req.body.status)) && !(await permissionService.can(req.user, String(req.body.status) === 'refunded' ? 'refund' : 'cancel', 'wc-orders'))) throw forbidden(`You cannot ${String(req.body.status) === 'refunded' ? 'refund' : 'cancel'} orders.`);
      // Cancelling an order with money on it follows the cancellation policy (refund to the wallet).
      if (String(req.body.status) === 'cancelled' && ctx.cancellation.netPaid(order) > 0 && ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing'].includes(order.status)) await ctx.cancellation.cancel(order, { actor: req.user, by: 'team', reason: String(req.body.note || '') });
      else await wc.setStatus(order, String(req.body.status), { actor: req.user, note: String(req.body.note || '').slice(0, 500), restock: req.body.restock !== 'false' });
      if (wantsJson(req)) return res.json({ ok: true, status: order.status });
      req.flash('success', `Order ${order.number} is now “${ORDER_STATUSES[order.status]}”.`);
      res.redirect(back(req, order));
    });

    // Cancel under the policy (or a charge % chosen by the team); the refund goes to the customer's wallet.
    router.post('/orders/:id/cancel', need('wc-orders', 'cancel'), async (req, res) => {
      const order = await loadOrder(req);
      const pct = req.body.percent === undefined || req.body.percent === '' ? null : Number(req.body.percent);
      if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) throw new ValidationError({ percent: 'Charge must be 0–100%.' }, 'Charge must be 0–100%.');
      const x = await ctx.cancellation.cancel(order, { actor: req.user, by: 'team', reason: String(req.body.reason || ''), percent: pct });
      req.flash('success', `Order ${order.number} cancelled: ${wc.money(x.charge, order.currency)} charge, ${wc.money(x.refund, order.currency)} to the customer's ${ctx.wallet.name()}.`);
      res.redirect(back(req, order));
    });

    router.post('/orders/:id/paid', need('wc-orders', 'payment'), async (req, res) => {
      const order = await loadOrder(req);
      await wc.markPaid(order, { transactionId: String(req.body.transactionId || '').trim() || null, actor: req.user, note: 'Marked as paid by an admin.' });
      await wc.audit({ action: 'order.paid', user: req.user, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: { transactionId: order.transactionId } });
      req.flash('success', `Order ${order.number} marked as paid.`);
      res.redirect(back(req, order));
    });

    router.post('/orders/:id/note', need('wc-orders', 'update'), async (req, res) => {
      const order = await loadOrder(req);
      const note = String(req.body.note || '').trim();
      if (!note) throw new ValidationError({ note: 'Write a note.' }, 'Write a note.');
      const customer = req.body.type === 'customer';
      await wc.addNote(order, note, { customer, author: req.user.email });
      await wc.audit({ action: customer ? 'order.customer-note' : 'order.note', user: req.user, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: { note: note.slice(0, 500) } });
      if (customer) {
        const { default: mailService } = await import('../../services/mailService.js');
        await mailService.send({ to: order.customerEmail, subject: `A note about your booking ${order.number}`, text: `Hi ${order.billing?.firstName || ''},\n\n${note}\n\n${ctx.config().storeName || config.brand?.name || ''}` }).catch(() => {});
      }
      req.flash('success', customer ? 'Note added and emailed to the customer.' : 'Private note added.');
      res.redirect(back(req, order));
    });

    router.post('/orders/:id/refund', need('wc-orders', 'refund'), async (req, res) => {
      const order = await loadOrder(req);
      await wc.refund(order, req.body.amount, { reason: req.body.reason, viaGateway: req.body.viaGateway === 'on' && req.body.toWallet !== 'on', toWallet: req.body.toWallet === 'on', restock: req.body.restock === 'on', actor: req.user });
      req.flash('success', `Refund recorded for order ${order.number}.`);
      res.redirect(back(req, order));
    });

    router.post('/orders/:id/details', need('wc-orders', 'update'), async (req, res) => {
      const order = await loadOrder(req);
      const input = typeof req.body.payload === 'string' ? JSON.parse(req.body.payload || '{}') : { ...req.body };
      if (typeof input.travellersText === 'string') {
        input.travellers = input.travellersText.split(/\r?\n/).map((line) => {
          const m = /^(.*?)(?:,\s*(\d{1,3}))?\s*$/.exec(line.trim());
          return m && m[1] ? { name: m[1].trim(), age: m[2] ? Number(m[2]) : null } : null;
        }).filter(Boolean);
      }
      try {
        await wc.updateOrderDetails(order, input, req.user);
      } catch (err) {
        if (err instanceof ValidationError) { say(req, 'error', err.message); return res.redirect(back(req, order)); }
        throw err;
      }
      say(req, 'success', `Order ${order.number} updated.`);
      res.redirect(back(req, order));
    });
    router.post('/orders/:id/trash', need('wc-orders', 'delete'), async (req, res) => {
      const order = await loadOrder(req);
      await wc.trashOrder(order, req.user);
      say(req, 'success', `Order ${order.number} moved to the Trash.`);
      res.redirect('/admin/plugins/woocommerce/orders');
    });
    router.post('/orders/:id/restore', need('wc-orders', 'delete'), async (req, res) => {
      const order = await wc.restoreOrder(req.params.id, req.user);
      say(req, 'success', `Order ${order.number} restored.`);
      res.redirect(back(req, order));
    });

    // Packages overview
    router.get('/packages', need('wc-packages', 'read'), async (req, res) => {
      const types = wc.packageTypes();
      const type = types.includes(req.query.type) ? req.query.type : types[0];
      let rows = [];
      let pagination = { page: 1, pageSize: 20, total: 0, pageCount: 0 };
      if (type) {
        const schema = registry.getSchema(type);
        const result = await ctx.entryService.findMany(type, { page: req.query.page, pageSize: 20, q: req.query.q, sort: 'updatedAt:desc' }, { includePrivate: true });
        const metas = await wc.metasFor(type, result.data.map((e) => e.id));
        const prices = await wc.tablePrices(type, result.data.map((e) => e.id));
        for (const e of result.data) {
          if (!ctx.access.packageAllowed(scopeOf(res), type, e.id)) continue; // not one of this user's packages
          const meta = metas.get(e.id) || wc.metaDefaults(type, e.id);
          const raw = await ctx.entryService.getRaw(type, e.id);
          if (wc.bookingStyle(type) === 'fixed-dates') meta.seatsTaken = await wc.seatsTaken(type, e.id); // sold-out dates
          const info = wc.packageInfo(type, schema, { ...(raw?.data || {}), id: e.id }, meta);
          rows.push({ entry: e, meta, px: prices.get(e.id), info, status: packageStatus({ info, meta, entryStatus: e.status || null }) });
        }
        pagination = result.meta.pagination;
      }
      res.render(ctx.view('packages'), {
        title: 'Packages', ...common(), types: types.map((uid) => registry.getSchema(uid)), type, rows, q: req.query.q || '', pagination,
        listQueryString: new URLSearchParams(Object.entries({ type, q: req.query.q || '' }).filter(([, v]) => v)).toString(), perms: res.locals.wcPerms,
      });
    });

    router.post('/package/:uid/:id', need('wc-packages', 'update'), async (req, res) => {
      const { uid } = req.params;
      const id = Number(req.params.id);
      if (!registry.has(uid)) throw notFound('Content type');
      const row = await ctx.entryService.findRow(uid, id);
      if (!row) throw notFound('Entry');
      if (!(await permissionService.can(req.user, 'update', uid, row))) throw forbidden();
      const before = await wc.getMeta(uid, id);
      if (!ctx.access.packageAllowed(scopeOf(res), uid, id)) throw forbidden('This package is not assigned to you.');
      if (ctx.access.moneyHidden()) throw forbidden('You cannot see prices, so you cannot change package data.');
      const meta = await wc.saveMeta(uid, id, req.body || {});
      await ctx.hooks.run('wc.packageSaved', { uid, id, meta, user: req.user });
      const pick = (m) => ({ enabled: m.enabled, regularPrice: m.regularPrice, minPersons: m.minPersons, maxPersons: m.maxPersons, sales: m.sales, travelDates: m.travelDates });
      const raw = await ctx.entryService.getRaw(uid, id);
      await wc.audit({ action: 'package.update', user: req.user, entityType: uid, entityId: id, entityLabel: wc.labelOf(registry.getSchema(uid), { ...(raw?.data || {}), id }, id), before: pick(before), after: pick(meta) });
      // The Package data field of the entry was updated too (wc.packageSaved) — its new value, for the editor on the page.
      const fresh = ctx.packageData.enabled(uid) ? await ctx.entryService.findOne(uid, id, { populate: '*' }, { includePrivate: true }) : null;
      res.json({ ok: true, message: 'Package data saved.', meta, packageData: fresh ? fresh.package_data ?? ctx.packageData.toData(uid, meta) : null });
    });

    // Coupons
    // ── Assigned hotels & packages (from Users → edit) ──
    router.post('/access/:userId', async (req, res) => {
      const target = await User.findByPk(Number(req.params.userId), { include: [{ model: Role, as: 'role' }] });
      if (!target) throw notFound('User');
      if (!(await permissionService.can(req.user, 'update', 'users')) || !(req.user.role?.code === 'super-admin' || permissionService.outranks(req.user, target.role))) throw forbidden('You can only change users below your own level.');
      // You can only hand out hotels / packages you have yourself.
      const mine = await ctx.access.scopeFor(req.user);
      // hotelsMode / packagesMode: all | chosen | none. Someone limited themselves cannot give "all".
      const pick = (mode, list, own) => {
        if (mode === 'none') return [];
        if (mode === 'all') return own ? [...own] : null;
        return list.filter((x) => !own || own.has(x));
      };
      const hotelIds = pick(req.body.hotelsMode, [].concat(req.body.hotelIds || []).map(Number), mine.hotels);
      const packageKeys = pick(req.body.packagesMode, [].concat(req.body.packageKeys || []).map(String), mine.packages);
      await ctx.access.setAssignment(target.id, { hotelIds, packageKeys }, req.user);
      const word = (v, one) => (v === null ? `all ${one}s` : v.length ? `${v.length} ${one}${v.length === 1 ? '' : 's'}` : `no ${one}s`);
      say(req, 'success', `Access saved: ${word(hotelIds, 'hotel')}, ${word(packageKeys, 'package')}.`);
      res.redirect(`/admin/users/${target.id}#wc-access`);
    });

    // ── Reviews (packages + hotels) ──
    const reviewsBack = (req) => `/admin/plugins/woocommerce/reviews?${new URLSearchParams(Object.entries({ for: req.body.for || req.query.for || '', status: req.body.back || '' }).filter(([, v]) => v)).toString()}`;
    // "Add a review" choices: only the section shown (?for=…) and only the user's assigned packages / properties.
    const reviewSubjects = async (forWhat = '', sc = { hotels: null, packages: null }) => {
      const out = [];
      if (!forWhat || forWhat === 'packages') {
        for (const uid of wc.packageTypes()) {
          const schema = registry.getSchema(uid);
          const list = await ctx.entryService.findMany(uid, { pageSize: 200, sort: 'updatedAt:desc' }, { includePrivate: true });
          list.data.filter((e) => ctx.access.packageAllowed(sc, uid, e.id)).forEach((e) => out.push({ value: `${uid}:${e.id}`, label: wc.labelOf(schema, e, e.id), group: schema.displayName }));
        }
      }
      for (const h of await ctx.hooks.collect('wc.couponHotels', {})) {
        const area = h.area || 'hotels';
        if ((forWhat && forWhat !== area) || forWhat === 'packages' || !ctx.access.hotelAllowed(sc, h.id)) continue;
        out.push({ value: `hotel:${h.id}`, label: h.name, group: AREAS[area] });
      }
      return out;
    };
    const reviewsPage = async (req, res, { errors = {}, values = {} } = {}) => {
      const forWhat = ['packages', 'hotels', 'homestays'].includes(req.query.for) ? req.query.for : '';
      const trash = req.query.status === 'trash';
      const status = trash ? 'trash' : REVIEW_STATUSES[req.query.status] ? req.query.status : (req.query.status === 'all' ? 'all' : 'pending');
      const scope = res.locals.wcScope?.reviews || null;
      const page = Math.max(1, Number(req.query.page) || 1);
      const { rows, count, names } = await ctx.reviews.list({ status, for: forWhat, subject: req.query.subject || '', rating: req.query.rating || '', q: String(req.query.q || '').trim(), trash, page, scope });
      res.render(ctx.view('reviews'), {
        title: 'Reviews', reviews: rows, total: count, names, page, pageCount: Math.ceil(count / 50), counts: await ctx.reviews.counts({ for: forWhat, scope }), forWhat, status, trash,
        q: String(req.query.q || ''), rating: req.query.rating || '', subject: req.query.subject || '', REVIEW_STATUSES, TRIP_TYPES, PART_RATINGS, kindOf, typeLabel: ctx.reviews.typeLabel,
        subjects: res.locals.wcPerms.reviews?.create ? await reviewSubjects(forWhat, scopeOf(res)) : [], errors, values, autoApprove: Boolean(ctx.config().autoApproveReviews),
      });
    };
    router.get('/reviews', need('wc-reviews', 'read'), async (req, res) => reviewsPage(req, res));
    router.post('/reviews', need('wc-reviews', 'create'), async (req, res) => {
      try {
        const r = await ctx.reviews.addByTeam(req.body, req.user);
        say(req, 'success', `Review added${r.status === 'approved' ? ' and published' : ' (pending)'}.`);
        return res.redirect(`/admin/plugins/woocommerce/reviews?status=${r.status}${r.subjectType === 'hotel' ? '&for=hotels' : ''}`);
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
        req.query.status = 'all';
        return reviewsPage(req, res.status(422), { errors: err.details?.errors || {}, values: req.body });
      }
    });
    router.post('/reviews/bulk', need('wc-reviews', 'update'), async (req, res) => {
      const ids = [].concat(req.body.ids || []);
      if (!ids.length) { say(req, 'error', 'Tick at least one review.'); return res.redirect(reviewsBack(req)); }
      const n = await ctx.reviews.bulk(ids, req.body.status, req.user);
      say(req, 'success', `${n} review${n === 1 ? '' : 's'} marked “${REVIEW_STATUSES[req.body.status]}”.`);
      res.redirect(reviewsBack(req));
    });
    router.post('/reviews/:id', need('wc-reviews', 'read'), async (req, res) => {
      const body = {};
      if (req.body.status !== undefined) {
        if (!(await permissionService.can(req.user, 'update', 'wc-reviews'))) throw forbidden('You cannot approve or reject reviews.');
        body.status = req.body.status;
      }
      if (req.body.reply !== undefined) {
        if (!(await permissionService.can(req.user, 'reply', 'wc-reviews'))) throw forbidden('You cannot reply to reviews.');
        body.reply = req.body.reply;
      }
      try { await ctx.reviews.update(Number(req.params.id), body, req.user); say(req, 'success', 'Review saved.'); } catch (err) { if (!(err instanceof ValidationError)) throw err; say(req, 'error', Object.values(err.details?.errors || {})[0] || err.message); }
      res.redirect(reviewsBack(req));
    });
    router.post('/reviews/:id/trash', need('wc-reviews', 'delete'), async (req, res) => { await ctx.reviews.trash(Number(req.params.id), req.user); say(req, 'success', 'Review moved to the Trash.'); res.redirect(reviewsBack(req)); });
    router.post('/reviews/:id/restore', need('wc-reviews', 'delete'), async (req, res) => { await ctx.reviews.restore(Number(req.params.id), req.user); say(req, 'success', 'Review restored.'); res.redirect(reviewsBack(req)); });

    router.get('/coupons', need('wc-coupons', 'read'), async (req, res) => {
      const trash = req.query.status === 'trash';
      // ?for=packages | hotels | homestays — each area's Coupons page (coupons for "Everywhere" are listed in each).
      const forWhat = ['packages', 'hotels', 'homestays'].includes(req.query.for) ? req.query.for : '';
      const all = await models.WcCoupon.findAll({ where: trash ? { deletedAt: { [Op.ne]: null } } : {}, order: [['createdAt', 'DESC']], paranoid: !trash });
      const coupons = forWhat ? all.filter((c) => ['all', forWhat].includes(couponFor(c))) : all;
      const counts = { all: all.length, ...Object.fromEntries(['packages', 'hotels', 'homestays'].map((a) => [a, all.filter((c) => ['all', a].includes(couponFor(c))).length])) };
      const trashCount = await models.WcCoupon.count({ where: { deletedAt: { [Op.ne]: null } }, paranoid: false });
      const hotelNames = new Map((await ctx.hooks.collect('wc.couponHotels', {})).map((h) => [h.id, h.name]));
      res.render(ctx.view('coupons'), { title: 'Coupons', ...common(), coupons, counts, forWhat, hotelNames, today: todayStr(), trash, trashCount, perms: res.locals.wcPerms, canManage: res.locals.wcPerms.coupons?.update });
    });

    const couponForm = async (res, coupon, errors = {}, values = null) => {
      const packageOptions = [];
      for (const uid of wc.packageTypes()) {
        const schema = registry.getSchema(uid);
        const list = await ctx.entryService.findMany(uid, { pageSize: 100, sort: 'updatedAt:desc' }, { includePrivate: true });
        list.data.forEach((e) => packageOptions.push({ value: `${uid}:${e.id}`, label: `${schema.displayName}: ${wc.labelOf(schema, e, e.id)}` }));
      }
      // Hotels with their room types, for the "Hotel rules" box: [{ id, name, rooms: [{ id, name }] }]
      const hotels = await ctx.hooks.collect('wc.couponHotels', {});
      let v = values || (coupon ? coupon.get({ plain: true }) : { discountType: 'percent', enabled: true, appliesTo: res.locals.couponPreset || 'all' });
      // Older coupons kept hotels as "hotel:<id>" in Packages — show them as chosen hotels.
      const legacy = [].concat(v.packages || []).filter((x) => String(x).startsWith('hotel:'));
      if (legacy.length) v = { ...v, packages: [].concat(v.packages).filter((x) => !String(x).startsWith('hotel:')), hotelIds: [...new Set([...(v.hotelIds || []).map(Number), ...legacy.map((x) => Number(String(x).split(':')[1]))])] };
      res.render(ctx.view('coupon-form'), { title: coupon ? `Coupon ${coupon.code}` : 'New coupon', ...common(), coupon, values: v, errors, packageOptions, hotels, canSave: coupon ? res.locals.wcPerms.coupons?.update : res.locals.wcPerms.coupons?.create });
    };

    router.get('/coupons/new', need('wc-coupons', 'create'), async (req, res) => { res.locals.couponPreset = COUPON_FOR[req.query.for] ? req.query.for : 'all'; return couponForm(res, null); });
    router.get('/coupons/:id', need('wc-coupons', 'read'), async (req, res) => {
      const coupon = await models.WcCoupon.findByPk(req.params.id);
      if (!coupon) throw notFound('Coupon');
      return couponForm(res, coupon);
    });

    function couponInput(body) {
      const errors = {};
      const n = (v) => (v === '' || v === undefined || v === null ? null : Number(v));
      const list = (v) => [].concat(v || []).flatMap((x) => String(x).split(/[\n,]/)).map((s) => s.trim()).filter(Boolean);
      const values = {
        code: wc.normCode(body.code),
        description: String(body.description || '').slice(0, 300) || null,
        discountType: COUPON_TYPES[body.discountType] ? body.discountType : 'percent',
        amount: n(body.amount),
        enabled: body.enabled === 'on',
        expiresAt: /^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt || '') ? body.expiresAt : null,
        minSpend: n(body.minSpend), maxSpend: n(body.maxSpend),
        usageLimit: n(body.usageLimit), usageLimitPerUser: n(body.usageLimitPerUser),
        individualUse: body.individualUse === 'on',
        appliesTo: COUPON_FOR[body.appliesTo] ? body.appliesTo : 'all',
        packages: list(body.packages), excludePackages: list(body.excludePackages),
        allowedEmails: list(body.allowedEmails).map((e) => e.toLowerCase()),
        hotelIds: [...new Set(list(body.hotelIds).map(Number).filter((x) => Number.isInteger(x) && x > 0))],
        roomTypeIds: [...new Set(list(body.roomTypeIds).map(Number).filter((x) => Number.isInteger(x) && x > 0))],
        minNights: n(body.minNights),
        stayFrom: /^\d{4}-\d{2}-\d{2}$/.test(body.stayFrom || '') ? body.stayFrom : null,
        stayTo: /^\d{4}-\d{2}-\d{2}$/.test(body.stayTo || '') ? body.stayTo : null,
      };
      // Hotels picked the old way ("hotel:<id>" in Packages) become chosen hotels.
      for (const k of values.packages.filter((x) => x.startsWith('hotel:'))) { const id = Number(k.split(':')[1]); if (id && !values.hotelIds.includes(id)) values.hotelIds.push(id); }
      values.packages = values.packages.filter((x) => !x.startsWith('hotel:'));
      // Rules of the part the coupon is not for are cleared, so nothing hidden keeps working.
      if (values.appliesTo === 'packages') Object.assign(values, { hotelIds: [], roomTypeIds: [], minNights: null, stayFrom: null, stayTo: null });
      const stays = ['hotels', 'homestays'].includes(values.appliesTo);
      if (stays) Object.assign(values, { packages: [], excludePackages: values.excludePackages.filter((x) => x.startsWith('hotel:')) });
      if (values.discountType === 'fixed_night' && !stays) errors.discountType = 'A discount per room-night is for stay coupons — set “Applies to” to Hotels only or Homestays & Villas only.';
      if (values.minNights !== null && (!Number.isInteger(values.minNights) || values.minNights < 1 || values.minNights > 365)) errors.minNights = 'Enter 1 to 365 nights.';
      if (values.stayFrom && values.stayTo && values.stayTo < values.stayFrom) errors.stayTo = 'The last night must be on or after the first night.';
      if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(values.code)) errors.code = 'Use 2–64 letters, numbers, - or _.';
      if (values.amount === null || !Number.isFinite(values.amount) || values.amount <= 0) errors.amount = 'Enter an amount greater than 0.';
      if (values.discountType === 'percent' && values.amount > 100) errors.amount = 'A percentage cannot exceed 100.';
      for (const k of ['minSpend', 'maxSpend', 'usageLimit', 'usageLimitPerUser']) if (values[k] !== null && (!Number.isFinite(values[k]) || values[k] < 0)) errors[k] = 'Enter a positive number.';
      for (const k of ['usageLimit', 'usageLimitPerUser']) if (values[k] !== null && !Number.isInteger(values[k])) errors[k] = 'Enter a whole number.';
      if (values.minSpend !== null && values.maxSpend !== null && values.minSpend > values.maxSpend) errors.maxSpend = 'Maximum spend must be ≥ minimum spend.';
      if (values.allowedEmails.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) errors.allowedEmails = 'One of the emails is not valid.';
      return { values, errors };
    }

    const codeTaken = async (code, exceptId = null) => {
      const hit = await models.WcCoupon.findOne({ where: { code }, paranoid: false });
      if (!hit || Number(hit.id) === Number(exceptId)) return null;
      return hit.deletedAt ? 'A coupon with this code is in the Trash — restore it instead.' : 'This coupon code already exists.';
    };
    const couponSnap = (c) => ({ code: c.code, discountType: c.discountType, amount: c.amount, enabled: c.enabled, expiresAt: c.expiresAt, minSpend: c.minSpend, maxSpend: c.maxSpend, usageLimit: c.usageLimit, usageLimitPerUser: c.usageLimitPerUser, individualUse: c.individualUse, appliesTo: couponFor(c), packages: c.packages, excludePackages: c.excludePackages, allowedEmails: c.allowedEmails, hotelIds: c.hotelIds || [], roomTypeIds: c.roomTypeIds || [], minNights: c.minNights ?? null, stayFrom: c.stayFrom || null, stayTo: c.stayTo || null });

    // Import / Export for every WooCommerce section (wc / models are read when used — bootstrap may run later).
    registerWcDatasets({
      ctx,
      models: new Proxy({}, { get: (_, k) => models[k] }),
      wc: new Proxy({}, { get: (_, k) => wc[k] }),
      reportRange, couponInput, codeTaken, couponSnap,
    });
    registerWalletSheetDatasets({ ctx, sheet: new Proxy({}, { get: (_, k) => ctx.walletSheet[k] }), walletName: () => (ctx.wallet ? ctx.wallet.name() : 'TripQuickly Wallet') });
    router.post('/coupons', need('wc-coupons', 'create'), async (req, res) => {
      const { values, errors } = couponInput(req.body);
      if (!errors.code) { const t = await codeTaken(values.code); if (t) errors.code = t; }
      if (Object.keys(errors).length) return couponForm(res.status(422), null, errors, values);
      const coupon = await models.WcCoupon.create(values);
      await ctx.hooks.run('wc.couponSaved', { coupon, user: req.user });
      await wc.audit({ action: 'coupon.create', user: req.user, entityType: 'wc-coupon', entityId: coupon.id, entityLabel: coupon.code, after: couponSnap(coupon) });
      req.flash('success', `Coupon “${coupon.code}” created.`);
      res.redirect(`/admin/plugins/woocommerce/coupons${couponFor(coupon) !== 'all' ? `?for=${couponFor(coupon)}` : ''}`);
    });

    router.post('/coupons/:id', need('wc-coupons', 'update'), async (req, res) => {
      const coupon = await models.WcCoupon.findByPk(req.params.id);
      if (!coupon) throw notFound('Coupon');
      const { values, errors } = couponInput(req.body);
      if (!errors.code && values.code !== coupon.code) { const t = await codeTaken(values.code, coupon.id); if (t) errors.code = t; }
      const beforeSnap = couponSnap(coupon);
      if (Object.keys(errors).length) return couponForm(res.status(422), coupon, errors, { ...values, usageCount: coupon.usageCount });
      await coupon.update(values);
      await ctx.hooks.run('wc.couponSaved', { coupon, user: req.user });
      await wc.audit({ action: 'coupon.update', user: req.user, entityType: 'wc-coupon', entityId: coupon.id, entityLabel: coupon.code, before: beforeSnap, after: couponSnap(coupon) });
      req.flash('success', `Coupon “${coupon.code}” saved.`);
      res.redirect(`/admin/plugins/woocommerce/coupons${couponFor(coupon) !== 'all' ? `?for=${couponFor(coupon)}` : ''}`);
    });

    // Delete = move to the Trash (orders keep referring to the code); restore any time.
    router.post('/coupons/:id/delete', need('wc-coupons', 'delete'), async (req, res) => {
      const coupon = await models.WcCoupon.findByPk(req.params.id);
      if (!coupon) throw notFound('Coupon');
      await coupon.update({ deletedById: req.user?.id || null, enabled: false });
      await coupon.destroy();
      await wc.audit({ action: 'coupon.trash', user: req.user, entityType: 'wc-coupon', entityId: coupon.id, entityLabel: coupon.code });
      say(req, 'success', `Coupon “${coupon.code}” moved to the Trash.`);
      res.redirect('/admin/plugins/woocommerce/coupons');
    });
    router.post('/coupons/:id/restore', need('wc-coupons', 'delete'), async (req, res) => {
      const coupon = await models.WcCoupon.findByPk(req.params.id, { paranoid: false });
      if (!coupon) throw notFound('Coupon');
      if (coupon.deletedAt) { await coupon.restore(); await coupon.update({ deletedById: null }); }
      await wc.audit({ action: 'coupon.restore', user: req.user, entityType: 'wc-coupon', entityId: coupon.id, entityLabel: coupon.code });
      say(req, 'success', `Coupon “${coupon.code}” restored (still disabled — enable it when ready).`);
      res.redirect('/admin/plugins/woocommerce/coupons');
    });

    // ── Customers ──
    // Customers per section (?for=packages | hotels | homestays): customers who booked there — only the packages /
    // properties assigned to this user. Without ?for = all customers (shared).
    const CUSTOMER_AREAS = { packages: null, hotels: 'hotel-property', homestays: 'homestay-villa' };
    const areaCustomerIds = async (area, req, res) => {
      let ids = []; let emails = [];
      if (area === 'packages') {
        if (!res.locals.wcPerms.orders?.read) return [];
        const only = await ctx.access.orderIdsFor(scopeOf(res));
        const rows = await models.WcOrder.findAll({ where: only ? { id: { [Op.in]: only.length ? only : [0] } } : {}, attributes: ['customerId', 'customerEmail'], raw: true, paranoid: false });
        ids = rows.map((r) => r.customerId); emails = rows.map((r) => r.customerEmail);
      } else {
        for (const r of (await ctx.hooks.collect('wc.areaCustomers', { uid: CUSTOMER_AREAS[area], user: req.user })).filter(Boolean)) { ids.push(...r.ids); emails.push(...r.emails); }
      }
      const out = new Set(ids.filter(Boolean).map(Number));
      const mails = [...new Set(emails.filter(Boolean).map((e) => String(e).toLowerCase()))];
      if (mails.length) for (const c of await models.WcCustomer.findAll({ where: { email: { [Op.in]: mails } }, attributes: ['id'], paranoid: false })) out.add(c.id);
      return [...out];
    };
    /** Which "+ … booking" buttons this user gets: permission AND at least one assigned package / property there. */
    const bookRights = async (req, res) => {
      const sc = scopeOf(res);
      const packageBook = !!res.locals.wcPerms.orders?.create && (await wc.packageChoices()).some((c) => ctx.access.packageAllowed(sc, c.uid, c.id));
      const can = async (uid) => (await ctx.hooks.collect('wc.areaCanBook', { uid, user: req.user })).some(Boolean);
      return { packageBook, hotelBook: await can('hotel-property'), homestayBook: await can('homestay-villa') };
    };
    router.get('/customers', need('wc-customers', 'read'), async (req, res) => {
      const trash = req.query.status === 'trash';
      const area = Object.hasOwn(CUSTOMER_AREAS, req.query.for) ? req.query.for : '';
      const sort = ['recent', 'oldest', 'name'].includes(req.query.sort) ? req.query.sort : 'recent';
      const ids = area ? await areaCustomerIds(area, req, res) : null;
      const result = await wc.customers({ q: String(req.query.q || '').slice(0, 100), page: Number(req.query.page) || 1, pageSize: 25, trashed: trash, sort, ids });
      const trashCount = await models.WcCustomer.count({ where: { deletedAt: { [Op.ne]: null }, ...(ids ? { id: { [Op.in]: ids.length ? ids : [0] } } : {}) }, paranoid: false });
      const rights = await bookRights(req, res);
      // On a section's list only that section's booking button.
      if (area === 'packages') { rights.hotelBook = false; rights.homestayBook = false; }
      if (area === 'hotels') { rights.packageBook = false; rights.homestayBook = false; }
      if (area === 'homestays') { rights.packageBook = false; rights.hotelBook = false; }
      res.render(ctx.view('customers'), { title: area ? `${AREAS[area]} customers` : 'Customers', ...common(), ...rights, area, customers: result.data, pagination: result.pagination, q: req.query.q || '', trash, trashCount, sort, perms: res.locals.wcPerms });
    });
    const customerForm = (res, { customer = null, values = {}, errors = {} } = {}) => res.render(ctx.view('customer-form'), {
      title: customer ? `Customer ${customer.email || customer.phone}` : 'New customer', ...common(), customer, values: { ...(customer ? customer.get({ plain: true }) : {}), ...(customer?.billing || {}), ...values }, errors,
      canSave: customer ? res.locals.wcPerms.customers?.update : res.locals.wcPerms.customers?.create,
    });
    router.get('/customers/new', need('wc-customers', 'create'), async (req, res) => customerForm(res));
    router.post('/customers', need('wc-customers', 'create'), async (req, res) => {
      try {
        const c = await wc.saveCustomer(null, req.body, req.user);
        say(req, 'success', `Customer ${c.email || c.phone} created.`);
        return res.redirect(`/admin/plugins/woocommerce/customers/${c.id}`);
      } catch (err) {
        if (err instanceof ValidationError) return customerForm(res.status(422), { values: req.body, errors: err.details?.errors || {} });
        throw err;
      }
    });
    router.get('/customers/:id', need('wc-customers', 'read'), async (req, res) => {
      const customer = await wc.getCustomer(req.params.id, { trashed: true });
      const orders = await models.WcOrder.findAll({ where: { [Op.or]: [{ customerId: customer.id }, ...(customer.email ? [{ customerEmail: customer.email }] : [])] }, order: [['createdAt', 'DESC']], limit: 100 });
      const stats = (await wc.statsForCustomers([customer])).get(customer.id) || { orders: 0, spent: 0 };
      const panels = (await ctx.hooks.collect('wc.customerPanels', { customer, user: req.user })).flat().filter(Boolean); // e.g. hotel and homestay bookings
      // "Book for this customer": packages (here) + other bookables from plugins (e.g. hotels), priced with tax.
      const canBook = !customer.deletedAt;
      const sc = scopeOf(res);
      const pkgChoices = canBook && res.locals.wcPerms.orders?.create ? (await wc.packageChoices()).filter((c) => ctx.access.packageAllowed(sc, c.uid, c.id)) : [];
      const bookables = canBook ? (await ctx.hooks.collect('wc.customerBookables', { customer, user: req.user })).flat().filter(Boolean) : [];
      const wallet = res.locals.wcPerms.wallet?.read ? await ctx.wallet.summary(customer.id, { limit: 15 }) : null;
      const bookFirst = { packages: 'package', hotels: 'hotel', homestays: 'homestay' }[req.query.for] || '';
      res.render(ctx.view('customer'), { title: customer.email || customer.phone, ...common(), bookFirst, customer, orders, stats, perms: res.locals.wcPerms, panels, pkgChoices, bookables, taxLabel: wc.taxSettings().label, wallet, WALLET_KINDS, WITHDRAWAL_STATUSES, walletCfg: ctx.wallet.settings() });
    });
    // Wallet: team credit / debit with a reason; hold / release.
    router.post('/customers/:id/wallet', need('wc-wallet', 'update'), async (req, res) => {
      const customer = await wc.getCustomer(req.params.id);
      const b = req.body || {};
      if (b.status) { await ctx.wallet.setStatus(customer.id, String(b.status), req.user); say(req, 'success', b.status === 'frozen' ? 'Wallet put on hold.' : 'Wallet active again.'); return res.redirect(`/admin/plugins/woocommerce/customers/${customer.id}#wallet`); }
      try {
        const t = await ctx.wallet.adjust(customer.id, { type: String(b.type || ''), amount: b.amount, reason: b.reason, expiresInDays: b.expiresInDays, kind: b.kind }, req.user);
        say(req, 'success', `${t.type === 'credit' ? 'Added' : 'Deducted'} ${wc.money(toMinor(t.amount))}. Balance: ${wc.money(toMinor(t.balanceAfter))}.`);
      } catch (err) { if (!(err instanceof ValidationError)) throw err; say(req, 'error', Object.values(err.details?.errors || {})[0] || err.message); }
      res.redirect(`/admin/plugins/woocommerce/customers/${customer.id}#wallet`);
    });
    // All wallets: balances, statement of every entry, withdrawal requests.
    router.get('/wallets', need('wc-wallet', 'read'), async (req, res) => {
      const tab = ['transactions', 'withdrawals'].includes(req.query.tab) ? req.query.tab : 'balances';
      const page = Math.max(1, Number(req.query.page) || 1);
      const data = tab === 'balances' ? await ctx.wallet.listWallets({ q: String(req.query.q || ''), page })
        : tab === 'transactions' ? await ctx.wallet.listTxns({ page, kind: WALLET_KINDS[req.query.kind] ? req.query.kind : '' })
          : { withdrawals: await ctx.wallet.listWithdrawals({ status: WITHDRAWAL_STATUSES[req.query.status] ? req.query.status : '' }) };
      res.render(ctx.view('wallets'), { title: ctx.wallet.name(), ...common(), tab, data, page, query: req.query, WALLET_KINDS, WITHDRAWAL_STATUSES, perms: res.locals.wcPerms, walletCfg: ctx.wallet.settings(), maskPayout: ctx.wallet.maskPayout });
    });
    // Balance sheet: opening + credits − debits = closing, for every customer or one customer, for a period.
    const sheetQuery = (q) => { const keep = {}; for (const k of ['period', 'from', 'to', 'q', 'show', 'sort']) if (q[k]) keep[k] = String(q[k]).slice(0, 100); return keep; };
    const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
    router.get('/wallets/balance-sheet', need('wc-wallet', 'read'), async (req, res) => {
      const query = sheetQuery(req.query);
      // "Open one customer": phone / email / name / #id → straight to their sheet when it is one customer.
      const find = String(req.query.find || '').trim().slice(0, 100);
      if (find) {
        const idMatch = /^#?(\d+)$/.exec(find);
        const hits = idMatch ? [{ id: Number(idMatch[1]) }] : (await wc.customers({ q: find, page: 1, pageSize: 2 })).data || [];
        if (hits.length === 1) return res.redirect(`/admin/plugins/woocommerce/wallets/balance-sheet/${hits[0].id}?${qs({ period: query.period, from: query.from, to: query.to })}`);
        query.q = find;
      }
      const data = await ctx.walletSheet.allCustomers(query);
      const perPage = 50;
      const pages = Math.max(1, Math.ceil(data.rows.length / perPage));
      const page = Math.min(pages, Math.max(1, Number(req.query.page) || 1));
      res.render(ctx.view('wallet-sheet'), {
        title: `${ctx.wallet.name()} — balance sheet`, ...common(), mode: 'all', data, rows: data.rows.slice((page - 1) * perPage, page * perPage), page, pages,
        query, qs, PERIODS: SHEET_PERIODS, SHOW: SHEET_SHOW, SORTS: SHEET_SORTS, periodText, walletName: ctx.wallet.name(), canExport: !ctx.access.moneyHidden(),
      });
    });
    router.get('/wallets/balance-sheet/:customerId', need('wc-wallet', 'read'), async (req, res) => {
      const query = sheetQuery(req.query);
      const data = await ctx.walletSheet.forCustomer(req.params.customerId, query);
      res.render(ctx.view('wallet-sheet'), {
        title: `${ctx.wallet.name()} — ${ctx.access.contactHidden() ? `Customer #${data.customer.id}` : data.name}`, ...common(), mode: 'one', data, query, qs,
        PERIODS: SHEET_PERIODS, SHOW: SHEET_SHOW, SORTS: SHEET_SORTS, periodText, walletName: ctx.wallet.name(), canExport: !ctx.access.moneyHidden(), WALLET_KINDS,
      });
    });
    router.post('/wallets/withdrawals/:id', need('wc-wallet', 'payout'), async (req, res) => {
      try {
        const x = await ctx.wallet.decideWithdrawal(req.params.id, { action: String(req.body.action || ''), payoutRef: req.body.payoutRef, note: req.body.note }, req.user);
        say(req, 'success', `Withdrawal #${x.id}: ${WITHDRAWAL_STATUSES[x.status]}.`);
      } catch (err) { if (!(err instanceof ValidationError) && !err.status) throw err; say(req, 'error', Object.values(err.details?.errors || {})[0] || err.message); }
      res.redirect('/admin/plugins/woocommerce/wallets?tab=withdrawals');
    });
    router.get('/customers/:id/edit', need('wc-customers', 'update'), async (req, res) => customerForm(res, { customer: await wc.getCustomer(req.params.id) }));
    router.post('/customers/:id', need('wc-customers', 'update'), async (req, res) => {
      const customer = await wc.getCustomer(req.params.id);
      try {
        await wc.saveCustomer(customer.id, req.body, req.user);
      } catch (err) {
        if (err instanceof ValidationError) return customerForm(res.status(422), { customer, values: req.body, errors: err.details?.errors || {} });
        throw err;
      }
      say(req, 'success', 'Customer saved.');
      res.redirect(`/admin/plugins/woocommerce/customers/${customer.id}`);
    });
    router.post('/customers/:id/trash', need('wc-customers', 'delete'), async (req, res) => {
      const c = await wc.trashCustomer(req.params.id, req.user);
      say(req, 'success', `Customer ${c.email || c.phone} moved to the Trash. Their orders are kept.`);
      res.redirect('/admin/plugins/woocommerce/customers');
    });
    router.post('/customers/:id/restore', need('wc-customers', 'delete'), async (req, res) => {
      const c = await wc.restoreCustomer(req.params.id, req.user);
      say(req, 'success', `Customer ${c.email || c.phone} restored.`);
      res.redirect(`/admin/plugins/woocommerce/customers/${c.id}`);
    });

    router.get('/reports', need('wc-reports', 'read'), async (req, res) => {
      const { range, from, to } = reportRange(req.query);
      const data = await wc.report({ from, to });
      res.render(ctx.view('reports'), { title: 'Reports', ...common(), data, range, fromStr: todayStr(from), toStr: todayStr(new Date(to.getTime() - 1)) });
    });

    // ── Package inventory (seats per travel date) ──
    const inv = () => ctx.inventory;
    const invQuery = (q) => ({ type: wc.packageTypes().includes(q.type) ? q.type : '', packageKey: /^[a-z0-9-]+:\d+$/.test(String(q.package || '')) ? q.package : '', from: q.from || null, to: q.to || null, status: SEAT_STATUSES[q.status] ? q.status : '', q: String(q.q || '').slice(0, 100) });
    router.get('/inventory', need('wc-inventory', 'read'), async (req, res) => {
      const query = invQuery(req.query);
      const r = await inv().list({ ...query, scope: scopeOf(res) });
      const choices = await wc.packageChoices();
      // Regular and sale price per person (GST included, like "Price today"); Group Packages per travel date.
      const prices = new Map();
      for (const uid of wc.packageTypes()) {
        const ids = [...new Set([...r.rows, ...r.personal].map((x) => x.key.split(':')).filter(([t]) => t === uid).map(([, id]) => Number(id)))];
        for (const [id, p] of await wc.tablePrices(uid, ids, { gross: true })) prices.set(`${uid}:${id}`, p);
      }
      for (const x of r.personal) x.px = prices.get(x.key);
      for (const x of r.rows) x.px = x.fixed ? prices.get(x.key)?.dates.get(x.date) : prices.get(x.key);
      res.render(ctx.view('inventory'), {
        title: 'Package inventory', ...common(), ...r, query: { ...query, from: r.from, to: r.to }, types: wc.packageTypes().map((uid) => ({ uid, name: registry.getSchema(uid)?.displayName || uid })),
        packages: choices.filter((c) => ctx.access.packageAllowed(scopeOf(res), c.uid, c.id)).map((c) => ({ key: `${c.uid}:${c.id}`, name: c.name, type: c.type, fixed: c.fixed, dates: c.dates.map((d) => d.date) })), SEAT_STATUSES, perms: res.locals.wcPerms, errors: {}, form: {},
        offerHours: ctx.config().waitlistOfferHours || 24, alertEmail: ctx.config().stockAlertEmail || '',
        exportQs: new URLSearchParams(Object.entries({ type: query.type, package: query.packageKey, from: r.from, to: r.to, status: query.status, q: query.q }).filter(([, v]) => v)).toString(),
      });
    });
    router.get('/inventory/:uid/:id/:date', need('wc-inventory', 'read'), async (req, res) => {
      const d = await inv().day(req.params.uid, Number(req.params.id), req.params.date);
      res.render(ctx.view('inventory-day'), { title: `${d.name} · ${d.date}`, ...common(), d, SEAT_STATUSES, perms: res.locals.wcPerms, errors: {}, form: {} });
    });
    router.post('/inventory/block', need('wc-inventory', 'update'), async (req, res) => {
      try {
        const { day: d, block: b } = await inv().block({ packageKey: req.body.packageKey, date: req.body.date, seats: req.body.seats, reason: req.body.reason }, req.user);
        say(req, 'success', `${b.seats} seat${b.seats === 1 ? '' : 's'} blocked on ${b.travelDate} for ${d.name}.`);
        return res.redirect(`/admin/plugins/woocommerce/inventory/${b.contentTypeUid}/${b.entryId}/${b.travelDate}`);
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
        say(req, 'error', err.message);
        return res.redirect(req.body.back && String(req.body.back).startsWith('/admin/plugins/woocommerce/inventory') ? req.body.back : '/admin/plugins/woocommerce/inventory');
      }
    });
    router.post('/inventory/blocks/:bid/release', need('wc-inventory', 'update'), async (req, res) => {
      const b = await inv().release(Number(req.params.bid), req.user);
      say(req, 'success', `${b.seats} seat${b.seats === 1 ? '' : 's'} released — they can be booked again.`);
      res.redirect(`/admin/plugins/woocommerce/inventory/${b.contentTypeUid}/${b.entryId}/${b.travelDate}`);
    });
    router.post('/inventory/settings', async (req, res) => {
      const canP = await permissionService.can(req.user, 'update', 'wc-inventory');
      const canH = await permissionService.can(req.user, 'update', 'hotel-availability');
      if (!canP && !canH) throw forbidden('You cannot change inventory settings.');
      const c = { ...ctx.config() };
      const num = (k, min, max) => { if (req.body[k] === undefined || req.body[k] === '') return true; const n = Number(req.body[k]); if (!Number.isInteger(n) || n < min || n > max) return false; c[k] = n; return true; };
      const bad = [];
      if (canP && !num('lowSeats', 1, 1000)) bad.push('“Few seats left”: 1 to 1000');
      if (canH && !num('lowRooms', 1, 1000)) bad.push('“Few rooms left”: 1 to 1000');
      if (!num('waitlistOfferHours', 1, 168)) bad.push('Waitlist offer: 1 to 168 hours');
      if (req.body.stockAlertEmail !== undefined) {
        const e = String(req.body.stockAlertEmail || '').trim().toLowerCase();
        if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) bad.push('Alert email is not valid'); else c.stockAlertEmail = e;
      }
      if (bad.length) say(req, 'error', bad.join(' · ')); else { await ctx.setConfig(c); say(req, 'success', 'Inventory settings saved.'); }
      res.redirect(req.body.back === 'hotels' ? '/admin/plugins/hotel/calendar?tab=overview' : '/admin/plugins/woocommerce/inventory');
    });

    // ── Inventory: allotments, waitlist, ledger (packages and hotels; ?for=packages | hotels) ──
    // Inventory areas: packages | hotels | homestays. Hotels and Homestays & Villas share the room engine (for = 'hotels'),
    // each limited to its own properties (the user's hotel scope is narrowed for this request).
    const AREA_UID = { hotels: 'hotel-property', homestays: 'homestay-villa' };
    const invFor = async (req) => {
      const canP = await permissionService.can(req.user, 'read', 'wc-inventory');
      const canH = await permissionService.can(req.user, 'read', 'hotel-availability');
      const asked = req.query.for || req.body?.for;
      const area = ['packages', 'hotels', 'homestays'].includes(asked) ? asked : (canP ? 'packages' : 'hotels');
      const f = area === 'packages' ? 'packages' : 'hotels';
      if ((f === 'packages' && !canP) || (f === 'hotels' && !canH)) throw forbidden(`You cannot see ${f === 'hotels' ? 'hotel' : 'package'} inventory.`);
      const canUpdate = await permissionService.can(req.user, 'update', f === 'hotels' ? 'hotel-availability' : 'wc-inventory');
      if (AREA_UID[area]) {
        const ids = new Set((await ctx.hooks.collect('wc.propertyIds', { uid: AREA_UID[area] })).flat().map(Number));
        const sc = scopeOf(req.res);
        req.res.locals.wcScope = { ...sc, hotels: new Set([...ids].filter((id) => !sc.hotels || sc.hotels.has(id))) };
      }
      req.res.locals.areaLabel = AREAS[area];
      return { for: f, area, canP, canH, canUpdate };
    };
    const subjectsFor = async (f, res) => {
      const sc = scopeOf(res);
      if (f === 'hotels') return (await ctx.hooks.collect('wc.inventoryRooms', {})).filter((r) => !sc.hotels || sc.hotels.has(r.hotelId));
      return (await wc.packageChoices()).filter((c) => !sc.packages || sc.packages.has(`${c.uid}:${c.id}`)).map((c) => ({ value: `${c.uid}:${c.id}`, label: c.name, group: c.type, dates: c.fixed ? c.dates.map((d) => d.date) : null }));
    };
    const invPage = async (req, res, view, data) => res.render(ctx.view(view), {
      title: 'Inventory', ...common(), ...data, LOG_KINDS, WAITLIST_STATUSES, ALLOTMENT_STATUSES, perms: res.locals.wcPerms, offerHours: ctx.config().waitlistOfferHours || 24,
    });
    const assertSubject = (res, subject) => {
      const [t, id] = String(subject || '').split(':');
      const sc = scopeOf(res);
      if (t === 'hotel-room') return; // checked by the hotel adapter's list (scoped) below
      if (t && id && !ctx.access.packageAllowed(sc, t, id)) throw forbidden('This package is not assigned to you.');
    };
    router.get('/inventory/allotments', async (req, res) => {
      const f = await invFor(req);
      const status = ALLOTMENT_STATUSES[req.query.status] ? req.query.status : 'active';
      const rows = await ctx.stock.allotments({ for: f.for, status, scope: scopeOf(res) });
      await invPage(req, res, 'inventory-allotments', { inv: f, rows, status, subjects: f.canUpdate ? await subjectsFor(f.for, res) : [], errors: {}, form: {} });
    });
    router.post('/inventory/allotments', async (req, res) => {
      const f = await invFor(req);
      if (!f.canUpdate) throw forbidden('You cannot add allotments.');
      assertSubject(res, req.body.subject);
      if (String(req.body.subject).startsWith('hotel-room:') && !(await subjectsFor('hotels', res)).some((r) => r.value === req.body.subject)) throw forbidden('This room type is not in your hotels.');
      try {
        const a = await ctx.stock.createAllotment(req.body, req.user);
        say(req, 'success', `Allotment for ${a.partner} added.`);
        return res.redirect(`/admin/plugins/woocommerce/inventory/allotments?for=${f.area}`);
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
        const rows = await ctx.stock.allotments({ for: f.for, status: 'active', scope: scopeOf(res) });
        return invPage(req, res.status(422), 'inventory-allotments', { inv: f, rows, status: 'active', subjects: await subjectsFor(f.for, res), errors: err.details?.errors || {}, form: req.body });
      }
    });
    router.post('/inventory/allotments/:id/release', async (req, res) => {
      const a = await models.WcAllotment.findByPk(Number(req.params.id));
      if (!a) throw notFound('Allotment');
      const subject = a.subjectType === 'hotel-room' ? 'hotel-availability' : 'wc-inventory';
      if (!(await permissionService.can(req.user, 'update', subject))) throw forbidden('You cannot release allotments.');
      const sc = scopeOf(res);
      if (a.subjectType === 'hotel-room' ? !ctx.access.hotelAllowed(sc, a.hotelId) : !ctx.access.packageAllowed(sc, a.subjectType, a.subjectId)) throw forbidden('Not one of yours.');
      await ctx.stock.releaseAllotment(a.id, req.user, { cancel: req.body.cancel === '1' });
      say(req, 'success', req.body.cancel === '1' ? 'Allotment cancelled.' : 'Unused stock released to everyone.');
      res.redirect(`/admin/plugins/woocommerce/inventory/allotments?for=${AREAS[req.body.for] ? req.body.for : a.subjectType === 'hotel-room' ? 'hotels' : 'packages'}`);
    });
    router.get('/inventory/waitlist', async (req, res) => {
      const f = await invFor(req);
      await ctx.stock.expireOffers();
      const status = WAITLIST_STATUSES[req.query.status] ? req.query.status : (req.query.status === 'all' ? 'all' : 'waiting');
      const r = await ctx.stock.waitlist({ for: f.for, status, scope: scopeOf(res) });
      await invPage(req, res, 'inventory-waitlist', { inv: f, rows: r.rows, counts: r.counts, status, subjects: f.canUpdate ? await subjectsFor(f.for, res) : [], errors: {}, form: {} });
    });
    router.post('/inventory/waitlist', async (req, res) => {
      const f = await invFor(req);
      if (!f.canUpdate) throw forbidden('You cannot add waitlist requests.');
      const [type, id] = String(req.body.subject || '').split(':');
      assertSubject(res, req.body.subject);
      try {
        await ctx.stock.joinWaitlist({ ...req.body, type, id }, { user: req.user, source: 'team' });
        say(req, 'success', 'Added to the waitlist.');
        return res.redirect(`/admin/plugins/woocommerce/inventory/waitlist?for=${f.area}`);
      } catch (err) {
        if (!(err instanceof ValidationError) && !(err instanceof HttpError)) throw err;
        const r = await ctx.stock.waitlist({ for: f.for, status: 'waiting', scope: scopeOf(res) });
        return invPage(req, res.status(422), 'inventory-waitlist', { inv: f, rows: r.rows, counts: r.counts, status: 'waiting', subjects: await subjectsFor(f.for, res), errors: err.details?.errors || { subject: err.message }, form: req.body });
      }
    });
    router.post('/inventory/waitlist/:id/status', async (req, res) => {
      const w = await models.WcWaitlist.findByPk(Number(req.params.id));
      if (!w) throw notFound('Waitlist request');
      if (!(await permissionService.can(req.user, 'update', w.subjectType === 'hotel-room' ? 'hotel-availability' : 'wc-inventory'))) throw forbidden('You cannot change the waitlist.');
      await ctx.stock.setWaitlistStatus(w.id, String(req.body.status), req.user);
      say(req, 'success', `${w.name}: ${WAITLIST_STATUSES[req.body.status]}.`);
      res.redirect(`/admin/plugins/woocommerce/inventory/waitlist?for=${AREAS[req.body.for] ? req.body.for : w.subjectType === 'hotel-room' ? 'hotels' : 'packages'}&status=${req.body.back || 'waiting'}`);
    });
    router.get('/inventory/ledger', async (req, res) => {
      const f = await invFor(req);
      const sc = scopeOf(res);
      const page = Math.max(1, Number(req.query.page) || 1);
      const [subjectType, subjectId] = String(req.query.subject || '').split(':');
      const r = await ctx.stock.ledger({ for: f.for, subjectType: subjectType || '', subjectId: Number(subjectId) || null, kind: req.query.kind || '', from: req.query.from || '', to: req.query.to || '', page, hotelIds: sc.hotels, packageKeys: sc.packages });
      await invPage(req, res, 'inventory-ledger', { inv: f, rows: r.rows, names: r.names, total: r.count, page, pageCount: Math.ceil(r.count / 50), q: { kind: req.query.kind || '', from: req.query.from || '', to: req.query.to || '', subject: req.query.subject || '' }, subjects: await subjectsFor(f.for, res) });
    });

    // ── Package festival prices & time offers ──
    const typeList = () => wc.packageTypes().map((uid) => ({ uid, name: registry.getSchema(uid)?.displayName || uid }));
    const packageList = async () => (await wc.packageChoices()).map((c) => ({ key: `${c.uid}:${c.id}`, name: c.name, type: c.type }));
    router.get('/pricing', need('wc-pricing', 'read'), async (req, res) => {
      const { WcPriceRule } = models;
      const trash = req.query.trash === '1';
      const kind = req.query.kind === 'offer' ? 'offer' : 'festival';
      const type = wc.packageTypes().includes(req.query.type) ? req.query.type : '';
      const all = await WcPriceRule.findAll({ where: trash ? { deletedAt: { [Op.ne]: null } } : {}, paranoid: !trash, order: [['id', 'DESC']] });
      const byType = (r) => !type || ((r.packageKeys || []).length ? r.packageKeys.some((k) => k.startsWith(`${type}:`)) : !(r.packageTypes || []).length || r.packageTypes.includes(type));
      const rules = all.filter((r) => (trash || r.kind === kind) && byType(r)).sort((a, b) => String(kind === 'festival' ? b.stayFrom : b.saleFrom).localeCompare(String(kind === 'festival' ? a.stayFrom : a.saleFrom)));
      const live = trash ? await WcPriceRule.findAll() : all;
      const counts = { festival: live.filter((r) => r.kind === 'festival').length, offer: live.filter((r) => r.kind === 'offer').length, trash: await WcPriceRule.count({ where: { deletedAt: { [Op.ne]: null } }, paranoid: false }) };
      const sold = await wc.pricing.soldByOffer(rules.filter((r) => r.kind === 'offer').flatMap((r) => (r.slots || []).map((_, i) => `${r.id}:${i}`)));
      const names = new Map((await packageList()).map((p) => [p.key, p.name]));
      res.render(ctx.view('pricing'), { title: 'Package festival prices & offers', ...common(), rules, counts, kind, type, trash, types: typeList(), sold, names, status: wc.pricing.ruleStatus, scopeText: wc.pricing.scopeText, perms: res.locals.wcPerms });
    });
    const pricingForm = async (res, { rule = null, kind, values = null, errors = {} }) => {
      const t = todayStr();
      const v = values || (rule ? { ...rule.get({ plain: true }), packageScope: (rule.packageKeys || []).length ? 'chosen' : 'all' } : kind === 'offer'
        ? { kind, saleFrom: t, saleTo: t, minPersons: 1, active: true, packageScope: 'all', slots: [{ from: '10:00', to: '12:00', mode: 'amount_off', value: '' }, { from: '18:00', to: '20:00', mode: 'percent_off', value: '' }] }
        : { kind, mode: 'increase_percent', active: true, priority: 0, weekdays: [], packageScope: 'all' });
      res.render(ctx.view('pricing-form'), {
        title: rule ? rule.name : kind === 'offer' ? 'New time offer' : 'New festival price', ...common(), rule, kind: rule?.kind || kind, v, errors,
        typeList: typeList(), packages: await packageList(), FESTIVAL_MODES, OFFER_MODES: PACKAGE_OFFER_MODES, canSave: rule ? res.locals.wcPerms.pricing?.update : res.locals.wcPerms.pricing?.create,
      });
    };
    const arr = (x) => [].concat(x ?? []).filter((y) => y !== '');
    const ruleBody = (b) => ({ ...b, packageScope: b.packageScope === 'chosen' ? 'chosen' : 'all', packageTypes: arr(b.packageTypes), packageKeys: b.packageScope === 'chosen' ? arr(b.packageKeys) : [], weekdays: arr(b.weekdays), active: b.active === 'on' });
    router.get('/pricing/new', need('wc-pricing', 'create'), async (req, res) => pricingForm(res, { kind: req.query.kind === 'offer' ? 'offer' : 'festival' }));
    router.post('/pricing', need('wc-pricing', 'create'), async (req, res) => {
      try {
        const r = await wc.pricing.saveRule(null, ruleBody(req.body), req.user);
        say(req, 'success', `${r.name} saved — applies to ${wc.pricing.scopeText(r).toLowerCase()}.`);
        return res.redirect(`/admin/plugins/woocommerce/pricing?kind=${r.kind}`);
      } catch (err) { if (!(err instanceof ValidationError)) throw err; return pricingForm(res.status(422), { kind: req.body.kind, values: ruleBody(req.body), errors: err.details?.errors || {} }); }
    });
    const loadPriceRule = async (req) => { const r = await models.WcPriceRule.findByPk(Number(req.params.rid) || 0); if (!r) throw notFound('Price rule'); return r; };
    router.get('/pricing/:rid', need('wc-pricing', 'read'), async (req, res) => { const r = await loadPriceRule(req); return pricingForm(res, { rule: r, kind: r.kind }); });
    router.post('/pricing/:rid', need('wc-pricing', 'update'), async (req, res) => {
      const r = await loadPriceRule(req);
      try { await wc.pricing.saveRule(r.id, ruleBody(req.body), req.user); } catch (err) { if (!(err instanceof ValidationError)) throw err; return pricingForm(res.status(422), { rule: r, kind: r.kind, values: { ...r.get({ plain: true }), ...ruleBody(req.body) }, errors: err.details?.errors || {} }); }
      say(req, 'success', 'Saved.');
      res.redirect(`/admin/plugins/woocommerce/pricing?kind=${r.kind}`);
    });
    router.post('/pricing/:rid/toggle', need('wc-pricing', 'update'), async (req, res) => {
      const r = await loadPriceRule(req);
      try {
        await wc.pricing.saveRule(r.id, { ...r.get({ plain: true }), packageScope: (r.packageKeys || []).length ? 'chosen' : 'all', active: !r.active }, req.user);
        say(req, 'success', `${r.name} ${r.active ? 'switched off' : 'switched on'}.`);
      } catch (err) { if (!(err instanceof ValidationError)) throw err; say(req, 'error', Object.values(err.details?.errors || {})[0] || err.message); }
      res.redirect(`/admin/plugins/woocommerce/pricing?kind=${r.kind}`);
    });
    router.post('/pricing/:rid/duplicate', need('wc-pricing', 'create'), async (req, res) => {
      const r = await loadPriceRule(req);
      const copy = await models.WcPriceRule.create({ ...r.get({ plain: true }), id: undefined, name: `${r.name} (copy)`.slice(0, 120), active: false, createdById: req.user.id, createdAt: undefined, updatedAt: undefined, deletedAt: null });
      await wc.audit({ action: `package-${r.kind}.create`, user: req.user, entityType: 'wc-price-rule', entityId: copy.id, entityLabel: copy.name, meta: { copyOf: r.id } });
      say(req, 'success', 'Copied (switched off) — change the dates, times or packages, then switch it on.');
      res.redirect(`/admin/plugins/woocommerce/pricing/${copy.id}`);
    });
    router.post('/pricing/:rid/trash', need('wc-pricing', 'delete'), async (req, res) => {
      const r = await wc.pricing.trashRule(Number(req.params.rid), req.user);
      say(req, 'success', `${r.name} moved to the Trash. Bookings already made keep their price.`);
      res.redirect(`/admin/plugins/woocommerce/pricing?kind=${r.kind}`);
    });
    router.post('/pricing/:rid/restore', need('wc-pricing', 'delete'), async (req, res) => {
      const r = await wc.pricing.restoreRule(Number(req.params.rid), req.user);
      say(req, 'success', `${r.name} restored (switched off — switch it on when ready).`);
      res.redirect(`/admin/plugins/woocommerce/pricing?kind=${r.kind}`);
    });

    // Taxes (every section: Group Package, Personal Package, Hotel booking)
    // ?for=packages | hotels | homestays → only that area's taxes (each area has its own Taxes menu item).
    const areaOf = (v) => (AREAS[v] ? v : '');
    const taxesPage = (res, { form = null, errors = {}, area = '' } = {}) => res.render(ctx.view('taxes'), {
      title: area ? `Taxes — ${AREAS[area]}` : 'Taxes', ...common(), area, AREAS, taxes: form || wc.taxSettings(),
      sections: Object.entries(TAX_SECTIONS).filter(([, d]) => (d.plugin !== 'hotel' || ctx.manager?.isEnabled?.('hotel')) && (!area || d.area === area)),
      errors, canSave: res.locals.wcPerms.taxes?.update, money: wc.money, grossExample: (uid, amount) => wc.grossPrice(uid, toMinor(amount)),
    });
    // ── Invoices, one page per section (?for=packages | hotels | homestays) ──────────────────────────────────────
    //  Issued: every invoice of the section (search, financial year, dates, PDF, CSV for the accountant).
    //  To invoice: confirmed / paid bookings without an invoice yet — the team issues them (one or many at once).
    //  Settings: the section's own number series, title, footer, terms and switches (business details stay shared).
    const INV_PERM = { packages: ['wc-orders', 'read'], hotels: ['hotel-bookings', 'read'], homestays: ['hotel-bookings', 'read'] };
    const invArea = (req) => (INVOICE_AREAS[req.query.for || req.body?.for] ? (req.query.for || req.body.for) : 'packages');
    const needInv = async (req, res, next) => {
      const [subject, action] = INV_PERM[invArea(req)];
      return (await permissionService.can(req.user, action, subject)) ? next() : next(forbidden('You do not have permission to see these invoices.'));
    };
    /** Package orders the user may see (null = all). */
    const pkgScopeIds = async (res) => ctx.access.orderIdsFor(scopeOf(res));
    /** Source rows (orders / bookings) for invoice ids → { [sourceId]: { number, customerName, property, url, … } }. */
    const invoiceSources = async (area, ids) => {
      if (!ids.length) return new Map();
      if (area === 'packages') {
        const orders = await models.WcOrder.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
        const items = await models.WcOrderItem.findAll({ where: { orderId: { [Op.in]: ids } }, attributes: ['orderId', 'name'] });
        return new Map(orders.map((o) => [o.id, { id: o.id, number: o.number, customerName: o.customerName || [o.billing?.firstName, o.billing?.lastName].filter(Boolean).join(' '), customerEmail: o.customerEmail, property: items.filter((i) => i.orderId === o.id).map((i) => i.name).join(', '), date: o.travelDate, total: o.total, currency: o.currency || 'INR', status: o.status, url: `/admin/plugins/woocommerce/orders/${o.id}` }]));
      }
      return new Map((await ctx.hooks.collect('wc.invoiceSourceInfo', { area, ids })).flat().filter(Boolean).map((x) => [x.id, x]));
    };
    /** Invoices of the section the user may see: { where-ready list options }. */
    const invListOptions = async (req, res, area) => {
      const o = { area, q: String(req.query.q || '').trim().slice(0, 80), fy: /^\d{4}-\d{2}$/.test(req.query.fy || '') ? req.query.fy : '', from: validDay(req.query.from), to: validDay(req.query.to) };
      if (area === 'packages') { const ids = await pkgScopeIds(res); if (ids) o.sourceIds = ids; }
      // Hotel invoices of a user with assigned properties: only bookings of those properties.
      else if (scopeOf(res).hotels) o.sourceIds = (await ctx.hooks.collect('wc.areaBookingIds', { area, user: req.user })).flat().filter(Boolean);
      return o;
    };
    const validDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');

    // ── Payments (Invoices → Payments): every payment and refund of the section, part or full ──
    const TXN_TYPES = { full: 'Full payment', part: 'Part payment', final: 'Final payment (balance)', refund: 'Refund' };
    const PAY_METHOD = { razorpay: 'Online (Razorpay)', cash: 'Cash at office', wallet: 'TripQuickly Wallet', bacs: 'Bank transfer', pay_at_office: 'Pay at office', pay_at_hotel: 'Pay at the property', upi: 'UPI', card: 'Card', cheque: 'Cheque' };
    /** Package orders: paid WcPayment rows (an order paid before payments were recorded one by one: one row) + refunds. */
    const packageTransactions = async (res) => {
      const only = await pkgScopeIds(res);
      const scope = only ? { id: { [Op.in]: only.length ? only : [0] } } : {};
      const pays = await models.WcPayment.findAll({ where: { status: 'paid', ...(only ? { orderId: { [Op.in]: only.length ? only : [0] } } : {}) }, raw: true });
      const orders = await models.WcOrder.findAll({ where: { ...scope, [Op.or]: [{ id: { [Op.in]: [...new Set(pays.map((p) => p.orderId))].concat(0) } }, { amountPaid: { [Op.gt]: 0 } }, { paidAt: { [Op.ne]: null } }] }, paranoid: false });
      const info = await invoiceSources('packages', orders.map((o) => o.id));
      const out = [];
      for (const o of orders) {
        const x = info.get(o.id) || {};
        const base = { sourceId: o.id, number: o.number, url: x.url, customerName: x.customerName, customerEmail: o.customerEmail, property: x.property, total: Number(o.total) || 0, currency: o.currency || 'INR', status: o.status };
        const mine = pays.filter((p) => p.orderId === o.id);
        for (const p of mine) out.push({ ...base, kind: 'payment', at: p.paidAt || p.createdAt, amount: Number(p.amount) || 0, method: p.method, methodTitle: PAY_METHOD[p.method] || p.method, ref: p.transactionId || p.gatewayRef || null, receipt: p.receiptNo || null, note: p.note || null });
        if (!mine.length) {
          const paid = o.schedule ? Number(o.amountPaid) || 0 : (['processing', 'completed', 'refunded'].includes(o.status) || o.paidAt ? Number(o.total) || 0 : Number(o.amountPaid) || 0);
          if (paid > 0) out.push({ ...base, kind: 'payment', at: o.paidAt || o.updatedAt, amount: paid, method: o.paymentMethod, methodTitle: o.paymentMethodTitle || PAY_METHOD[o.paymentMethod] || o.paymentMethod || '—', ref: o.transactionId || null });
        }
        for (const r of o.refunds || []) out.push({ ...base, kind: 'refund', at: r.at, amount: -(Number(r.amount) || 0), method: r.method || null, methodTitle: 'Refund', ref: r.ref || null, note: r.reason || null, by: r.by || null });
      }
      return out;
    };
    /**
     * All transactions of a section, oldest first per booking, each with its type:
     *   full   — one payment covered the whole booking
     *   part   — the booking was not fully paid after it (advance, installment, deposit)
     *   final  — it completed the payment of a booking that had earlier part payments
     *   refund — money returned (negative amount)
     */
    const sectionTransactions = async (area, req, res) => {
      const rows = area === 'packages' ? await packageTransactions(res) : (await ctx.hooks.collect('wc.paymentTransactions', { area, user: req.user })).flat().filter(Boolean);
      const bySource = new Map();
      for (const r of rows) (bySource.get(r.sourceId) || bySource.set(r.sourceId, []).get(r.sourceId)).push(r);
      for (const list of bySource.values()) {
        list.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
        const payments = list.filter((r) => r.kind === 'payment');
        let sum = 0;
        payments.forEach((r, i) => {
          sum += r.amount;
          r.paidSoFar = Math.round(sum * 100) / 100;
          r.balance = Math.max(0, Math.round((r.total - sum) * 100) / 100);
          r.type = sum + 0.005 < r.total ? 'part' : payments.length === 1 || i === 0 ? 'full' : 'final';
          r.no = i + 1;
          r.of = payments.length;
        });
        for (const r of list) if (r.kind === 'refund') r.type = 'refund';
      }
      // Invoice of each booking (when one was issued).
      const ids = [...bySource.keys()];
      const inv = ids.length ? await models.WcInvoice.findAll({ where: { kind: area === 'packages' ? 'package' : 'hotel', sourceId: { [Op.in]: ids } }, attributes: ['id', 'number', 'sourceId'], raw: true }) : [];
      const invOf = new Map(inv.map((i) => [i.sourceId, i]));
      return rows.map((r) => ({ ...r, invoice: invOf.get(r.sourceId) || null }));
    };
    const txnFilters = (q) => ({
      q: String(q.q || '').trim().slice(0, 80), from: validDay(q.from), to: validDay(q.to),
      type: TXN_TYPES[q.type] ? q.type : '', method: String(q.method || '').slice(0, 30),
    });
    const filterTransactions = (rows, f) => {
      const qq = f.q.toLowerCase();
      return rows.filter((r) => {
        const day = r.at ? new Date(r.at).toISOString().slice(0, 10) : '';
        if (f.from && day < f.from) return false;
        if (f.to && day > f.to) return false;
        if (f.type && r.type !== f.type) return false;
        if (f.method && r.method !== f.method) return false;
        if (qq && ![r.number, r.customerName, r.customerEmail, r.ref, r.receipt, r.invoice?.number, r.property].some((v) => v && String(v).toLowerCase().includes(qq))) return false;
        return true;
      }).sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
    };

    const invoicesPage = async (req, res, { errors = {}, values = null, tab: forceTab = null } = {}) => {
      const area = invArea(req);
      const tab = forceTab || (['issued', 'pending', 'payments', 'settings'].includes(req.query.tab) ? req.query.tab : 'issued');
      const s = ctx.invoices.settings(area);
      const canSettings = await permissionService.can(req.user, 'update', 'wc-settings');
      const page = Math.max(1, Number(req.query.page) || 1);
      const opts = await invListOptions(req, res, area);
      const { rows, count } = await ctx.invoices.list({ ...opts, page, perPage: 50 });
      const src = await invoiceSources(area, rows.map((r) => r.sourceId));
      // To invoice: eligible bookings without an invoice (the user's own packages / properties).
      let pending = [];
      if (tab === 'pending') {
        const issued = (await models.WcInvoice.findAll({ where: { kind: area === 'packages' ? 'package' : 'hotel' }, attributes: ['sourceId'], raw: true })).map((r) => r.sourceId);
        if (area === 'packages') {
          const only = await pkgScopeIds(res);
          const where = { id: { [Op.notIn]: issued.length ? issued : [0], ...(only ? { [Op.in]: only.length ? only : [0] } : {}) }, status: { [Op.in]: [...PACKAGE_INVOICE_STATUSES, 'cancelled'] } };
          const qq = opts.q;
          if (qq) where[Op.or] = [{ number: { [Op.like]: `%${qq}%` } }, { customerEmail: { [Op.like]: `%${qq}%` } }];
          const orders = (await models.WcOrder.findAll({ where, order: [['createdAt', 'DESC']], limit: 200 }));
          const ok = [];
          for (const o of orders) if ((await ctx.invoices.canInvoiceOrder(o)).ok) ok.push(o.id);
          pending = [...(await invoiceSources('packages', ok)).values()];
        } else {
          pending = (await ctx.hooks.collect('wc.invoiceSources', { area, user: req.user, q: opts.q, invoicedIds: issued })).flat().filter(Boolean);
        }
      }
      // Payments tab: every payment / refund of the section (filters, totals, 50 a page).
      let txn = null;
      if (tab === 'payments') {
        const f = txnFilters(req.query);
        const all = await sectionTransactions(area, req, res);
        const rows2 = filterTransactions(all, f);
        const sum = (list) => Math.round(list.reduce((n, r) => n + r.amount, 0) * 100) / 100;
        const tp = Math.max(1, Number(req.query.page) || 1);
        txn = {
          f, TXN_TYPES, rows: rows2.slice((tp - 1) * 50, tp * 50), total: rows2.length, page: tp, pageCount: Math.max(1, Math.ceil(rows2.length / 50)),
          methods: [...new Map(all.filter((r) => r.method).map((r) => [r.method, r.methodTitle])).entries()],
          totals: { received: sum(rows2.filter((r) => r.kind === 'payment')), refunded: -sum(rows2.filter((r) => r.kind === 'refund')), net: sum(rows2), bookings: new Set(rows2.map((r) => r.sourceId)).size, ...Object.fromEntries(Object.keys(TXN_TYPES).map((k) => [k, rows2.filter((r) => r.type === k).length])) },
        };
      }
      const fys = (await models.WcInvoice.findAll({ attributes: ['fy'], group: ['fy'], raw: true })).map((r) => r.fy).sort().reverse();
      res.render(ctx.view('invoices'), {
        title: `${INVOICE_AREAS[area]} invoices`, ...common(), area, areaName: INVOICE_AREAS[area], tab, s, canSettings, rows, total: count, page, pageCount: Math.ceil(count / 50), src, pending, fys, opts,
        errors, values: values || s, takenBy: ctx.invoices.prefixTakenBy(area, s.prefix), shared: ctx.invoices.settings(), txn,
      });
    };
    // Invoices issued before sections had their own: fill in section, customer and total once.
    let invBackfilled = false;
    const backfillInvoices = async () => {
      if (invBackfilled) return;
      invBackfilled = true;
      const todo = await models.WcInvoice.findAll({ where: { [Op.or]: [{ area: null }, { customerName: null }] } });
      if (!todo.length) return;
      const pk = await invoiceSources('packages', todo.filter((i) => i.kind === 'package').map((i) => i.sourceId));
      const ht = new Map((await ctx.hooks.collect('wc.invoiceSourceInfo', { area: 'hotels', ids: todo.filter((i) => i.kind === 'hotel').map((i) => i.sourceId) })).flat().filter(Boolean).map((x) => [x.id, x]));
      for (const i of todo) {
        const x = i.kind === 'package' ? pk.get(i.sourceId) : ht.get(i.sourceId);
        const area = i.area || (i.kind === 'package' ? 'packages' : x?.area || 'hotels');
        await i.update({ area, customerName: i.customerName || x?.customerName || null, total: i.total ?? x?.total ?? null, currency: i.currency || x?.currency || 'INR' }).catch(() => {});
      }
    };
    router.get('/invoices', needInv, async (req, res) => { await backfillInvoices(); return invoicesPage(req, res); });
    // Payments of the section as CSV (same filters as the Payments tab).
    router.get('/invoices/payments.csv', needInv, async (req, res) => {
      const area = invArea(req);
      const rows = filterTransactions(await sectionTransactions(area, req, res), txnFilters(req.query));
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [['date', 'booking', 'customer', 'email', area === 'packages' ? 'package' : 'property', 'type', 'payment_no', 'method', 'reference', 'receipt', 'amount', 'paid_so_far', 'balance', 'booking_total', 'currency', 'invoice', 'booking_status'].join(',')];
      for (const r of rows) lines.push([r.at ? new Date(r.at).toISOString() : '', r.number, r.customerName, r.customerEmail, r.property, TXN_TYPES[r.type] || r.type, r.no ? `${r.no} of ${r.of}` : '', r.methodTitle, r.ref, r.receipt, r.amount.toFixed(2), r.paidSoFar ?? '', r.balance ?? '', Number(r.total).toFixed(2), r.currency, r.invoice?.number, r.status].map(esc).join(','));
      res.set('Content-Disposition', `attachment; filename="${area}-payments-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.type('text/csv').send(lines.join('\n'));
    });
    // The PDF of one invoice (?inline=1 opens it in the tab).
    router.get('/invoices/:id/pdf', async (req, res) => {
      const inv = await models.WcInvoice.findByPk(req.params.id);
      if (!inv) throw notFound('Invoice');
      const area = inv.area || (inv.kind === 'package' ? 'packages' : 'hotels');
      const [subject, action] = INV_PERM[area];
      if (!(await permissionService.can(req.user, action, subject))) throw forbidden('You do not have permission to see these invoices.');
      let out;
      if (inv.kind === 'package') {
        const order = await models.WcOrder.findByPk(inv.sourceId, { paranoid: false });
        if (!order) throw notFound('Order');
        if (!(await orderInScope(res, order))) throw forbidden('This order is not for one of your packages.');
        out = await ctx.invoices.packageInvoice(order);
      } else {
        out = (await ctx.hooks.collect('wc.invoiceBooking', { area, id: inv.sourceId, user: req.user, count: true })).find(Boolean);
        if (!out) throw new HttpError(400, 'Hotel invoices need the Hotel booking module.');
      }
      await wc.audit({ action: 'invoice.download', user: req.user, entityType: 'wc-invoice', entityId: inv.id, entityLabel: inv.number, meta: { area } });
      sendPdf(res, out, { inline: req.query.inline === '1' });
    });
    // Issue invoices for chosen bookings (To invoice tab) — gives the next numbers of the section's series.
    router.post('/invoices/issue', needInv, async (req, res) => {
      const area = invArea(req);
      const ids = [...new Set([].concat(req.body.ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
      const back = `/admin/plugins/woocommerce/invoices?for=${area}&tab=pending`;
      if (!ids.length) { say(req, 'warning', 'Tick at least one booking to invoice.'); return res.redirect(back); }
      const made = []; const failed = [];
      for (const id of ids) {
        try {
          let out;
          if (area === 'packages') {
            const order = await models.WcOrder.findByPk(id, { paranoid: false });
            if (!order) throw notFound('Order');
            if (!(await orderInScope(res, order))) throw forbidden('This order is not for one of your packages.');
            out = await ctx.invoices.packageInvoice(order, { count: false, by: req.user });
          } else {
            out = (await ctx.hooks.collect('wc.invoiceBooking', { area, id, user: req.user, count: false })).find(Boolean);
            if (!out) throw new HttpError(400, 'Hotel invoices need the Hotel booking module.');
          }
          made.push(out.invoice.number);
          await wc.audit({ action: 'invoice.issue', user: req.user, entityType: 'wc-invoice', entityId: out.invoice.id, entityLabel: out.invoice.number, meta: { area, source: out.invoice.sourceNumber } });
        } catch (err) { failed.push(`#${id}: ${err.message}`); }
      }
      if (made.length) say(req, 'success', `Issued ${made.length} invoice${made.length === 1 ? '' : 's'}: ${made.slice(0, 5).join(', ')}${made.length > 5 ? ' …' : ''}.`);
      if (failed.length) say(req, 'error', `Not issued: ${failed.slice(0, 3).join(' · ')}${failed.length > 3 ? ' …' : ''}`);
      res.redirect(made.length ? `/admin/plugins/woocommerce/invoices?for=${area}` : back);
    });
    // CSV of the section's invoices (same filters as the list) — for the accountant.
    router.get('/invoices/export.csv', needInv, async (req, res) => {
      const area = invArea(req);
      const { rows } = await ctx.invoices.list({ ...(await invListOptions(req, res, area)), all: true });
      const src = await invoiceSources(area, rows.map((r) => r.sourceId));
      const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const hide = ctx.access.moneyHidden(); const hideContact = ctx.access.contactHidden();
      const lines = [['Invoice no.', 'Invoice date', 'Financial year', 'Section', 'Booking no.', 'Customer', 'Customer email', area === 'packages' ? 'Package' : 'Property', 'Booking status', 'Total', 'Currency', 'Issued by', 'Downloads'].map(csv).join(',')];
      for (const r of rows) {
        const x = src.get(r.sourceId) || {};
        lines.push([r.number, r.issuedAt?.toISOString().slice(0, 10), r.fy, INVOICE_AREAS[area], r.sourceNumber || x.number, r.customerName || x.customerName, hideContact ? '' : x.customerEmail, x.property, x.status, hide ? '' : (r.total ?? x.total), r.currency || x.currency, r.issuedBy || 'customer / automatic', r.downloads].map(csv).join(','));
      }
      await wc.audit({ action: 'invoice.export', user: req.user, entityType: 'wc-invoice', entityLabel: `${INVOICE_AREAS[area]} invoices`, meta: { area, count: rows.length } });
      res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="invoices-${area}-${todayStr()}.csv"`).send(`\ufeff${lines.join('\r\n')}`);
    });
    // The section's own invoice settings.
    router.post('/invoices/settings', need('wc-settings', 'update'), async (req, res) => {
      const area = invArea(req);
      const r = ctx.invoices.readAreaSettings(req.body || {});
      const other = !r.errors.prefix && ctx.invoices.prefixTakenBy(area, r.value.prefix);
      if (other) r.errors.prefix = `${INVOICE_AREAS[other]} already use ${r.value.prefix} — give each section its own prefix so the numbers don't mix.`;
      if (Object.keys(r.errors).length) return invoicesPage(req, res.status(422), { errors: r.errors, values: r.value, tab: 'settings' });
      const c = ctx.config();
      const inv = { ...DEFAULT_INVOICE, ...(c.invoice || {}) };
      await ctx.setConfig({ ...c, invoice: { ...inv, areas: { ...(inv.areas || {}), [area]: r.value } } });
      await wc.audit({ action: 'invoice.settings', user: req.user, entityType: 'wc-settings', entityLabel: `${INVOICE_AREAS[area]} invoices`, meta: { area, prefix: r.value.prefix, enabled: r.value.enabled } });
      say(req, 'success', `${INVOICE_AREAS[area]} invoice settings saved.`);
      res.redirect(`/admin/plugins/woocommerce/invoices?for=${area}&tab=settings`);
    });
    router.get('/taxes', need('wc-taxes', 'read'), async (req, res) => taxesPage(res, { area: areaOf(req.query.for) }));
    router.post('/taxes', need('wc-taxes', 'update'), async (req, res) => {
      try {
        await wc.saveTaxes(req.body, req.user);
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
        const b = req.body;
        const form = { label: b.label, tcs: { enabled: b.tcs?.enabled === 'on', rate: b.tcs?.rate, label: b.tcs?.label }, sections: Object.fromEntries(Object.keys(TAX_SECTIONS).map((k) => { const x = b.sections?.[k] || {}; return [k, { ...x, enabled: x.enabled === 'on', inclusive: x.inclusive === 'on', slabs: Array.isArray(x.slabs) ? x.slabs : Object.values(x.slabs || {}) }]; })) };
        const now = wc.taxSettings(); // sections not on this page stay as saved
        return taxesPage(res.status(422), { form: { ...now, ...form, sections: { ...now.sections, ...Object.fromEntries(Object.entries(form.sections).filter(([k]) => b.sections?.[k])) } }, errors: err.details?.errors || {}, area: areaOf(b.for) });
      }
      const area = areaOf(req.body.for);
      req.flash('success', `${area ? `${AREAS[area]} taxes` : 'Taxes'} saved — new bookings use these rates.`);
      res.redirect(`/admin/plugins/woocommerce/taxes${area ? `?for=${area}` : ''}`);
    });

    // Settings
    // Validation & messages: form rules (booking / customer forms) and the texts customers see.
    router.get('/validation', need('wc-settings', 'read'), async (req, res) => {
      res.render(ctx.view('validation'), { title: 'Validation & messages', ...common(), forms: Object.fromEntries(Object.keys(FORMS).map((f) => [f, ctx.validation.rules(f)])), FORMS, MESSAGES, PATTERNS, RULE_MESSAGES, own: ctx.config().validation?.messages || {}, errors: {}, canSave: res.locals.wcPerms.settings?.update });
    });
    router.post('/validation', need('wc-settings', 'update'), async (req, res) => {
      try { await ctx.validation.save(req.body || {}, req.user); } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
        req.flash('error', Object.values(err.details?.errors || {}).slice(0, 3).join(' '));
        return res.redirect('/admin/plugins/woocommerce/validation');
      }
      req.flash('success', 'Validation rules and messages saved.');
      res.redirect('/admin/plugins/woocommerce/validation');
    });

    router.get('/settings', need('wc-settings', 'read'), async (req, res) => {
      const types = wc.PACKAGE_TYPES.map((uid) => ({ uid, schema: registry.getSchema(uid) }));
      const c = ctx.config();
      // Two pages: the shared store settings, and ?for=packages (booking window, cancellation, payment plan).
      const part = req.query.for === 'packages' ? 'packages' : 'store';
      res.render(ctx.view('settings'), {
        title: part === 'packages' ? 'Package settings' : 'Store settings', part, ...common(), cfg: c, types, enabled: ctx.enabled(), canSave: res.locals.wcPerms.settings?.update, plan: ctx.payments.plan(), walletCfg: ctx.wallet.settings(), cancelPolicy: ctx.cancellation.policy(),
        hasSecret: { keySecret: Boolean(openSecret(c.payments?.razorpay?.keySecret)), webhookSecret: Boolean(openSecret(c.payments?.razorpay?.webhookSecret)) },
        webhookUrl: `${(process.env.PUBLIC_URL || config.appUrl).replace(/\/$/, "")}/api/store/webhooks/razorpay`,
        invoiceCfg: ctx.invoices.settings(), lastInvoices: await models.WcInvoice.findAll({ order: [['id', 'DESC']], limit: 5 }), invoiceFy: ctx.invoices.financialYear(),
      });
    });

    router.post('/settings', need('wc-settings', 'update'), async (req, res) => {
      const b = req.body;
      const c = ctx.config();
      const part = b.part === 'packages' ? 'packages' : 'store';
      const back = `/admin/plugins/woocommerce/settings${part === 'packages' ? '?for=packages' : ''}`;
      const num = (v, d, min = 0, max = 100) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
      const on = (k) => b[k] === 'on';
      const p = (k) => (b.payments && b.payments[k]) || {};
      const rp = p('razorpay');
      const keep = (newVal, oldVal) => (String(newVal || '').trim() ? sealSecret(String(newVal).trim()) : oldVal || '');
      const next = {
        ...c, // keep upgrade flags and settings of other pages
        storeName: String(b.storeName || '').slice(0, 120),
        adminEmail: String(b.adminEmail || '').trim().slice(0, 190),
        currency: /^[A-Z]{3}$/.test(String(b.currency || '').toUpperCase()) ? String(b.currency).toUpperCase() : 'INR',
        // Tax is set on the Taxes page — keep it as it is.
        taxes: c.taxes, taxEnabled: c.taxEnabled, pricesIncludeTax: c.pricesIncludeTax, taxLabel: c.taxLabel, standardRate: c.standardRate, reducedRate: c.reducedRate,
        orderPrefix: String(b.orderPrefix ?? 'TQ-').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 10),
        holdStockMinutes: num(b.holdStockMinutes, 60, 0, 10_080),
        enableCoupons: on('enableCoupons'),
        sendEmails: on('sendEmails'),
        requirePhone: on('requirePhone'),
        requireTravellerNames: on('requireTravellerNames'),
        autoApproveReviews: on('autoApproveReviews'),
        termsUrl: String(b.termsUrl || '').trim().slice(0, 300),
        payments: {
          razorpay: {
            enabled: rp.enabled === 'on', title: String(rp.title || 'Razorpay').slice(0, 120), keyId: String(rp.keyId || '').trim().slice(0, 80),
            keySecret: keep(rp.keySecret, c.payments?.razorpay?.keySecret), webhookSecret: keep(rp.webhookSecret, c.payments?.razorpay?.webhookSecret),
          },
          bacs: { enabled: p('bacs').enabled === 'on', ...Object.fromEntries(['title', 'instructions', 'accountName', 'accountNumber', 'bankName', 'ifsc', 'branch'].map((k) => [k, String(p('bacs')[k] || '').slice(0, k === 'instructions' ? 2000 : 120)])) },
          pay_at_office: { enabled: p('pay_at_office').enabled === 'on', title: String(p('pay_at_office').title || 'Cash deposit at our office').slice(0, 120), instructions: String(p('pay_at_office').instructions || '').slice(0, 2000) },
        },
        bookingCutoffDays: {
          'group-package': Math.round(num(b.cutoff?.['group-package'], c.bookingCutoffDays?.['group-package'] ?? 60, 0, 365)),
          'personal-package': Math.round(num(b.cutoff?.['personal-package'], c.bookingCutoffDays?.['personal-package'] ?? 7, 0, 365)),
        },
      };
      // Each page changes only its own settings.
      if (part === 'packages') { const cut = next.bookingCutoffDays; Object.keys(next).forEach((k) => delete next[k]); Object.assign(next, c, { bookingCutoffDays: cut }); }
      else next.bookingCutoffDays = c.bookingCutoffDays;
      if (b.invoice) {
        const r = ctx.invoices.readSettings(b.invoice);
        if (Object.keys(r.errors).length) { req.flash('error', `Invoices not saved: ${Object.values(r.errors).join(' ')}`); return res.redirect(`${back}#invoices`); }
        next.invoice = r.value;
      }
      if (part === 'store' && next.adminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.adminEmail)) { req.flash('error', 'The admin notification email is not valid.'); return res.redirect(back); }
      if (part === 'store' && next.payments.razorpay.enabled && (!next.payments.razorpay.keyId || !openSecret(next.payments.razorpay.keySecret))) {
        req.flash('warning', 'Razorpay needs a Key ID and Key secret before customers can use it.');
      }
      await ctx.setConfig(next);
      for (const [part, save] of [['wallet', (x) => ctx.wallet.saveSettings(x, req.user)], ['cancel', (x) => ctx.cancellation.savePolicy(x, req.user)]]) {
        if (!b[part]) continue;
        try { await save(b[part]); } catch (err) {
          if (!(err instanceof ValidationError)) throw err;
          req.flash('error', `${part === 'wallet' ? 'Wallet' : 'Cancellation policy'} not saved: ${Object.values(err.details?.errors || {}).join(' ')}`);
          return res.redirect(`${back}#${part === 'wallet' ? 'wallet' : 'cancellation'}`);
        }
      }
      if (b.plan) {
        try { await ctx.payments.savePlan(b.plan, req.user); } catch (err) {
          if (!(err instanceof ValidationError)) throw err;
          req.flash('error', `Payment plan not saved: ${Object.values(err.details?.errors || {}).join(' ')}`);
          return res.redirect(`${back}#payment-plan`);
        }
      }
      const hide = (x) => ({ ...x, payments: Object.fromEntries(Object.entries(x.payments || {}).map(([k, v]) => [k, { ...v, keySecret: v.keySecret ? '[set]' : '', webhookSecret: v.webhookSecret ? '[set]' : '' }])) });
      const diff = Object.fromEntries(Object.keys(next).filter((k) => JSON.stringify(c[k]) !== JSON.stringify(next[k])).map((k) => [k, true]));
      await wc.audit({ action: 'settings.update', user: req.user, entityType: 'wc-settings', entityLabel: 'Store settings', before: Object.fromEntries(Object.keys(diff).map((k) => [k, hide(c)[k]])), after: Object.fromEntries(Object.keys(diff).map((k) => [k, hide(next)[k]])) });
      req.flash('success', part === 'packages' ? 'Package settings saved.' : 'Store settings saved.');
      res.redirect(back);
    });
  },

  // ── Store API (public, headless) ────────────────────────────────────────────
  apiRoutes(router, ctx) {
    const origins = config.security.corsOrigins;
    router.use(cors({
      origin(origin, cb) { if (!origin || origins.includes('*') || origins.includes(origin)) return cb(null, true); return cb(null, false); },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-secret', 'Cart-Token', 'X-Razorpay-Signature', 'Idempotency-Key'],
      exposedHeaders: ['Cart-Token', 'Idempotency-Key', 'Idempotent-Replayed', 'X-API-Endpoint', 'Retry-After'],
      maxAge: 600,
    }));
    router.use(apiHeaders);
    router.use((req, res, next) => (wc ? next() : next(new HttpError(503, 'Store is starting…'))));

    // Webhooks come from Razorpay (no API secret) — verified by signature instead.
    router.post('/webhooks/razorpay', async (req, res) => {
      const result = await wc.razorpayWebhook(req.rawBody, req.get('x-razorpay-signature'));
      res.json(result);
    });

    router.use(apiLimiter);
    router.use(apiAuthenticate);

    const token = (req) => req.get('cart-token') || req.query.cart_token || req.body?.cartToken;
    const sendCart = (res, cart) => res.set('Cart-Token', cart.token).json({ data: cart });

    router.get('/', (req, res) => res.json({
      data: {
        name: ctx.config().storeName || config.brand?.name || config.appName,
        currency: ctx.config().currency || 'INR',
        pricesIncludeTax: wc.isInclusive('group-package'),
        taxLabel: wc.taxSettings().label,
        taxes: Object.fromEntries(Object.entries(wc.taxSettings().sections).map(([k, t]) => [k, { enabled: t.enabled, pricesIncludeTax: t.inclusive, rate: t.mode === 'flat' ? t.rate : null, slabs: t.mode === 'slabs' ? t.slabs : null }])),
        packageTypes: wc.packageTypes(),
        paymentMethods: wc.enabledPayments().map(({ id, title }) => ({ id, title })),
        couponsEnabled: ctx.config().enableCoupons !== false,
        requireTravellerNames: Boolean(ctx.config().requireTravellerNames),
        termsUrl: ctx.config().termsUrl || null,
        endpoints: ['GET /packages', 'GET /packages/:type/:idOrSlug', 'GET /packages/by-slug/:slug', 'GET /offers', 'POST /cart', 'GET /cart', 'POST /cart/items', 'PATCH /cart/items/:key', 'DELETE /cart/items/:key', 'POST /cart/coupons', 'DELETE /cart/coupons/:code', 'POST /checkout', 'POST /payments/razorpay/verify', 'GET /orders/:key', 'GET /orders/:key/invoice', 'POST /orders/:key/pay', 'GET /orders/:key/cancellation', 'POST /orders/:key/cancel', 'GET /wallet/:key', 'POST /wallet/:key/withdrawals', 'GET /packages/:type/:idOrSlug/reviews', 'POST /orders/:key/reviews', 'POST /waitlist'],
      },
    }));

    router.get('/packages', async (req, res) => {
      const result = await wc.listPackages({
        type: req.query.type, page: Number(req.query.page) || 1, pageSize: Number(req.query.pageSize) || 20, q: String(req.query.q || '').slice(0, 100), featured: req.query.featured === 'true' || req.query.featured === true,
        category: req.query.category, destination: req.query.destination, // ids or slugs, comma lists; each includes everything below it
        ...Object.fromEntries(['minPrice', 'maxPrice', 'minDays', 'maxDays', 'minNights', 'maxNights', 'hotelRating', 'hotelCategory', 'tripType', 'trainIncluded', 'flightIncluded', 'onSale', 'minRating', 'sort'].map((k) => [k, req.query[k]])),
      });
      res.json(result);
    });
    /** Filter lists for one package type: Package Categories + Destinations (trees, with package counts). */
    router.get('/packages/meta', async (req, res) => res.json({ data: await wc.packageFilters({ type: req.query.type, level: req.query.level }) }));
    /** Package festival prices & time offers (current and upcoming) — for banners and countdowns. */
    router.get('/offers', async (req, res) => {
      const t = todayStr();
      const now = new Date();
      const rules = (await wc.pricing.loadRules()).filter((r) => (r.kind === 'festival' ? r.stayTo >= t : r.saleTo >= t));
      const sold = await wc.pricing.soldByOffer(rules.filter((r) => r.kind === 'offer').flatMap((r) => (r.slots || []).map((_, i) => `${r.id}:${i}`)));
      res.json({
        data: rules.map((r) => {
          const st = wc.pricing.ruleStatus(r, now);
          const base = { id: r.id, kind: r.kind, name: r.name, badge: r.badge, packages: (r.packageKeys || []).length ? r.packageKeys : null, packageTypes: (r.packageTypes || []).length ? r.packageTypes : null, status: st.key };
          if (r.kind === 'festival') return { ...base, travelFrom: r.stayFrom, travelTo: r.stayTo, weekdays: r.weekdays || [], change: { mode: r.mode, value: Number(r.value) } };
          return {
            ...base, saleFrom: r.saleFrom, saleTo: r.saleTo, travelFrom: r.stayFrom, travelTo: r.stayTo, minPersons: r.minPersons,
            slots: (r.slots || []).map((sl, i) => ({ from: sl.from, to: sl.to, mode: sl.mode, value: sl.value, label: sl.label, personsLeft: sl.maxPersons ? Math.max(0, sl.maxPersons - (sold.get(`${r.id}:${i}`) || 0)) : null, liveNow: st.key === 'live' && st.slot?.from === sl.from })),
          };
        }),
        meta: { now: now.toISOString(), timezone: process.env.APP_TIMEZONE || process.env.TZ || null },
      });
    });
    // One package by slug only (any package type) — for website addresses such as /tour/kerala-backwaters.
    router.get('/packages/by-slug/:slug', async (req, res) => res.json({ data: await wc.packageBySlug(req.params.slug) }));
    // One package by id or slug: /packages/group-package/12 or /packages/group-package/kerala-backwaters
    router.get('/packages/:type/:idOrSlug', async (req, res) => res.json({ data: await wc.getPackage(req.params.type, req.params.idOrSlug) }));
    // Reviews (approved): ?page=&perPage=&sort=newest|highest|lowest → { data, meta: { summary, pagination } }
    router.get('/packages/:type/:idOrSlug/reviews', async (req, res) => {
      const id = await wc.packageIdOf(req.params.type, req.params.idOrSlug);
      if (!id) throw notFound('Package');
      res.json(await ctx.reviews.publicList(req.params.type, id, req.query));
    });
    // Waitlist for a sold-out travel date: { type, id, travelDate, persons, name, phone, email }
    router.post('/waitlist', async (req, res) => {
      const b = req.body || {};
      if (!wc.isPackageType(b.type)) throw new ValidationError({ type: 'Choose a package type.' });
      const w = await ctx.stock.joinWaitlist({ ...b, date: b.travelDate || b.date, quantity: b.persons ?? b.quantity }, { source: b.source === 'app' ? 'app' : 'website' });
      res.status(201).json({ data: { id: w.id, status: w.status, message: 'You are on the waitlist. We will contact you as soon as seats free up.' } });
    });
    // Review a package from an order (after the trip): { type, id, rating, ratings: { itinerary, guide, stay, transport, value }, title, body, tripType, name }
    router.post('/orders/:key/reviews', async (req, res) => {
      const r = await ctx.reviews.submitForOrder(req.params.key, req.body || {});
      res.status(201).json({ data: { id: r.id, status: r.status, message: r.status === 'approved' ? 'Thank you for your review!' : 'Thank you! Your review will appear after a quick check.' } });
    });

    router.post('/cart', async (req, res) => {
      const cart = await wc.cartFor(token(req), { create: true }).catch(() => wc.cartFor(null, { create: true }));
      sendCart(res.status(201), await wc.cartView(cart));
    });
    router.get('/cart', async (req, res) => sendCart(res, await wc.cartView(await wc.cartFor(token(req)))));
    router.delete('/cart', async (req, res) => {
      const cart = await wc.cartFor(token(req));
      cart.items = []; cart.coupons = []; cart.changed('items', true); cart.changed('coupons', true); await cart.save();
      sendCart(res, await wc.cartView(cart));
    });
    router.post('/cart/items', async (req, res) => {
      const cart = await wc.cartFor(token(req), { create: true }).catch(() => wc.cartFor(null, { create: true }));
      const b = req.body || {};
      sendCart(res, await wc.addItem(cart, { type: b.type, id: b.id, quantity: b.quantity ?? 1, travelDate: b.travelDate, variant: b.variant ?? null }));
    });
    router.patch('/cart/items/:key', async (req, res) => sendCart(res, await wc.updateItem(await wc.cartFor(token(req)), req.params.key, req.body || {})));
    router.delete('/cart/items/:key', async (req, res) => sendCart(res, await wc.removeItem(await wc.cartFor(token(req)), req.params.key)));
    router.post('/cart/coupons', async (req, res) => sendCart(res, await wc.applyCoupon(await wc.cartFor(token(req)), req.body?.code)));
    router.delete('/cart/coupons/:code', async (req, res) => sendCart(res, await wc.removeCoupon(await wc.cartFor(token(req)), req.params.code)));

    // One checkout per cart at a time: a double-tap / retry while the first is running gets 409 instead of a second order.
    const checkingOut = new Set();
    router.post('/checkout', authLimiter, async (req, res) => {
      const cartToken = String(token(req) || '');
      if (cartToken && checkingOut.has(cartToken)) { res.set('Retry-After', '2'); throw new HttpError(409, 'This cart is already being checked out. Please wait a moment.'); }
      if (cartToken) checkingOut.add(cartToken);
      try { await checkoutNow(req, res); } finally { checkingOut.delete(cartToken); }
    });
    const checkoutNow = async (req, res) => {
      // Signed-in customer (Bearer access token): the order is theirs, and { wallet: { amount } } uses their own wallet.
      const linkedId = req.apiAuth?.kind === 'customer' ? req.customer?.wcCustomerId || null : null;
      const body = { ...(req.body || {}) };
      if (linkedId && body.wallet && !body.wallet.key && ctx.wallet) body.wallet = { ...body.wallet, key: (await ctx.wallet.walletOf(linkedId)).walletKey };
      const result = await wc.checkout(token(req), body, { ip: clientIp(req), userAgent: req.get('user-agent'), createdVia: 'store-api', customerId: linkedId });
      res.status(201).json({ data: result });
    };

    router.post('/payments/razorpay/verify', authLimiter, async (req, res) => res.json({ data: await wc.verifyRazorpay(req.body || {}) }));

    // Cancellation: preview (GET) and cancel ({ confirm: true, reason }) under the policy — the refund goes to the wallet.
    router.get('/orders/:key/cancellation', async (req, res) => {
      const order = await models.WcOrder.findOne({ where: { orderKey: String(req.params.key).slice(0, 64) } });
      if (!order) throw notFound('Order');
      const x = await ctx.cancellation.preview(order);
      res.json({ data: { ...ctx.cancellation.publicPreview(x, order.currency), canCancel: x.canCancel && ctx.cancellation.policy().customerCanCancel } });
    });
    router.post('/orders/:key/cancel', authLimiter, async (req, res) => {
      const order = await models.WcOrder.findOne({ where: { orderKey: String(req.params.key).slice(0, 64) } });
      if (!order) throw notFound('Order');
      if (req.body?.confirm !== true && req.body?.confirm !== 'true') {
        const x = await ctx.cancellation.preview(order);
        return res.json({ data: { preview: ctx.cancellation.publicPreview(x, order.currency), message: 'Send { "confirm": true } to cancel.' } });
      }
      const x = await ctx.cancellation.cancel(order, { by: 'customer', reason: String(req.body?.reason || '') });
      res.json({ data: { cancellation: ctx.cancellation.publicPreview(x, order.currency), order: await wc.publicOrder(order) } });
    });
    // Wallet (secret key from the order / booking): balance, statement, withdrawals.
    router.get('/wallet/:key', async (req, res) => res.json({ data: await ctx.wallet.publicWallet(req.params.key) }));
    router.post('/wallet/:key/withdrawals', authLimiter, async (req, res) => {
      const b = req.body || {};
      const x = await ctx.wallet.requestWithdrawal({ key: req.params.key, amount: b.amount, method: b.method, upiId: b.upiId, accountName: b.accountName, accountNumber: b.accountNumber, ifsc: b.ifsc, bankName: b.bankName, note: b.note });
      res.status(201).json({ data: { id: x.id, status: x.status, amount: Number(x.amount), wallet: await ctx.wallet.publicWallet(req.params.key) } });
    });

    // Pay the next installment (or everything) online: { which: 'due' | 'full' } → Razorpay Checkout payload.
    router.post('/orders/:key/pay', authLimiter, async (req, res) => {
      const order = await models.WcOrder.findOne({ where: { orderKey: String(req.params.key).slice(0, 64) } });
      if (!order) throw notFound('Order');
      if (!order.schedule) throw new HttpError(409, 'This order is paid in one payment.');
      const payment = await ctx.payments.startOnline(order, { which: req.body?.which === 'full' ? 'full' : 'due', kind: 'pay-now' });
      res.json({ data: { payment, order: await wc.publicOrder(order) } });
    });

    // Invoice (PDF) — the secret order key is required. Customers can download it when Settings → Invoices allows it.
    router.get('/orders/:key/invoice', async (req, res) => {
      const order = await models.WcOrder.findOne({ where: { orderKey: String(req.params.key).slice(0, 64) } });
      if (!order) throw notFound('Order');
      if (ctx.invoices.settings('packages').customerCanDownload === false) throw new HttpError(403, 'Invoices can be downloaded from our office. Please contact us.');
      sendPdf(res, await ctx.invoices.packageInvoice(order), { inline: ['1', 'true'].includes(String(req.query.inline)) });
    });

    // Order lookup for the "Thank you" / "My booking" screen — the secret order key is required.
    router.get('/orders/:key', async (req, res) => {
      const order = await models.WcOrder.findOne({ where: { orderKey: String(req.params.key).slice(0, 64) } });
      if (!order) throw notFound('Order');
      res.json({ data: await wc.publicOrder(order, { withNotes: true }) });
    });
  },
};
