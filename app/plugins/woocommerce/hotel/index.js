import { createHash } from 'node:crypto';
/**
 * Hotel — hotel booking plugin.
 *   Admin  /admin/plugins/hotel/*  (Front desk, Bookings, Inventory, Hotels & rooms,
 *          Categories & locations, Reviews, Reports, Settings) — every section has its own role permission.
 *   API    /api/hotels/*  (search, hotel page, quote, book, pay, manage booking, reviews).
 * Customers are WooCommerce customers; payments use the WooCommerce gateways (+ Pay at hotel).
 */
import cors from 'cors';
import { readSlabs } from '../cancellation.js';
import { Op } from 'sequelize';
import config from '../../../config/index.js';
import { apiLimiter, authLimiter } from '../../../config/security.js';
import { apiHeaders } from '../../../middlewares/securityHeaders.js';
import { apiAuthenticate } from '../../../middlewares/apiAuth.js';
import { clientIp } from '../../../services/requestContext.js';
import { HttpError, ValidationError, forbidden, notFound } from '../../../services/errors.js';
import { defineModels } from './models.js';
import { createTaxonomySync } from './taxonomySync.js';
import { createHotelService, addDays, validDate, fromMinor, toMinor, nightsBetween } from './service.js';
import { COUPON_TYPES } from '../service.js';
import { HOTEL_INVOICE_STATUSES } from '../invoices.js';
import { registerHotelDatasets } from './dataTransfer.js';
import { ensureStayPackagesField } from './stayPackages.js';
import { createContentSync, HOTEL_UID } from './contentSync.js';
import { FESTIVAL_MODES, OFFER_MODES } from './pricing.js';
import chartSvg from '../../../services/chartSvg.js';
import taxonomyTree from '../../../services/taxonomyTree.js';
import { saleFields } from '../totals.js';
import { walletDisplayName } from '../wallet.js';
import {
  BOOKING_STATUSES, PAYMENT_STATUSES, HOTEL_STATUSES, MEAL_PLANS, AC_TYPES, PAYMENT_RULES, BED_TYPES, ROOM_CATEGORIES, SOURCES,
  HOTEL_AMENITIES, ROOM_AMENITIES, LOCATION_KINDS, CATEGORY_KINDS, ROOM_VIEWS, ROOM_OPTION_LISTS,
  PROPERTY_KINDS, PROPERTY_UIDS, kindOf, kindOfTaxonomy, uidForKind, HOMESTAY_UID,
} from './catalog.js';

export const SECTIONS = {
  'hotel-bookings': {
    label: 'Bookings', description: 'Front desk and reservations: view, create, change dates / guests / rooms, move to Trash — plus the rights on the right.',
    actions: ['read', 'create', 'update', 'delete', 'checkin', 'cancel', 'payment', 'refund', 'price', 'export'],
    actionLabels: { checkin: 'Check in / out, no-show', cancel: 'Cancel bookings', payment: 'Record payments', refund: 'Refund', price: 'Change room price (date range)', export: 'Export' },
  },
  'hotel-properties': { label: 'Hotels & rooms', description: 'Room types, rate plans and opening / closing a hotel for booking. Hotel details (name, address, photos, policies…) use the “Hotel” and “Homestays & Villas” content type permissions.', actions: ['read', 'create', 'update', 'delete'] },
  'hotel-availability': { label: 'Inventory', description: 'Calendar: rooms to sell, prices per date, stop sell, minimum stay. Delete = reset dates back to the standard rates.', actions: ['read', 'update', 'delete'] },
  'hotel-pricing': { label: 'Festival prices & offers', description: 'Festival / season prices for stay dates, and time-slot sale offers (several sale prices on the same day at different times).', actions: ['read', 'create', 'update', 'delete'] },
  'hotel-reports': { label: 'Reports', description: 'Occupancy, ADR, RevPAR, revenue and booking reports.', actions: ['read'] },
  'hotel-settings': { label: 'Settings', description: 'Hotel booking settings (taxes, holds, emails…).', actions: ['read', 'update'] },
};
const BASE = '/admin/plugins/hotel';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

let models = null;
let svc = null;

export default {
  name: 'hotel',
  displayName: 'Hotel',
  description: 'Hotel booking like the big booking sites: hotels with star rating, categories (Deluxe, Super Deluxe, Resort…) and locations; room types, rate plans with meal plans, cancellation & deposit rules; availability calendar; front desk (check-in / out, room assignment, payments, refunds); reviews; occupancy reports; and a Hotel API for React & Flutter. Customers and payments are shared with WooCommerce.',
  version: '1.0.0',
  icon: '🏨',
  settingsUrl: `${BASE}/settings`,
  apiMount: '/hotels',
  apiSection: 'hotels', // also at /api/:version/hotels (API Endpoint Management)
  // Menu: part of the one WooCommerce menu (see ../index.js → nav, heading "Hotels").
  nav: [],
  defaultConfig: {
    bookingPrefix: 'HB-',
    holdMinutes: 30, // unpaid Razorpay bookings are released after this
    offlineHoldHours: 24, // bank transfer / pay at office
    autoConfirm: true, // pay-at-hotel bookings are confirmed at once
    payAtHotel: true,
    payAtHotelTitle: 'Pay at the hotel',
    payModes: { online: true, part: true, hotel: true }, // guests' payment modes (Razorpay in full / part online / at the hotel)
    partPercent: 25, // part online when the rate has no deposit % of its own
    payLaterOnline: true, // guests can pay the rest of a booking online later (POST /api/hotels/bookings/:key/pay)
    requirePhone: true,
    maxNights: 30,
    maxRoomsPerBooking: 10,
    bookingWindowDays: 365,
    childFreeAge: 5, // children younger than this stay free
    taxEnabled: true,
    pricesIncludeTax: false,
    taxSlabs: [{ upTo: 1000, rate: 0 }, { upTo: 7500, rate: 5 }, { upTo: null, rate: 18 }],
    sendEmails: true,
    notifyEmails: '',
    manageBookingUrl: '', // e.g. https://tripquickly.com/my-booking → ?key=…
    autoApproveReviews: false,
  },

  register(ctx) {
    models = defineModels(ctx.sequelize);
    Object.assign(ctx.models, models);
    for (const [subject, d] of Object.entries(SECTIONS)) {
      ctx.permissionService.registerSubject({ subject, label: `Hotel · ${d.label}`, description: d.description, actions: d.actions, actionLabels: d.actionLabels, group: 'WooCommerce' });
    }
  },

  async bootstrap(ctx) {
    svc = createHotelService(ctx, models);
    ctx.service = svc;
    const { hooks, permissionService } = ctx;
    // No starter categories here: Hotel Category entries come from the demo data (Settings → Demo data, npm run demo:import) or the admin.
    // One-time: hotel reviews join the common reviews (WooCommerce → Reviews). The old table is kept as it is.
    if (!ctx.config().reviewsMoved) {
      try {
        const wcs = ctx.manager.get('woocommerce')?.ctx;
        if (wcs?.reviews) {
          const n = await wcs.reviews.importHotelReviews(models.HotelReview);
          if (n) console.log(`[hotel] copied ${n} review(s) to WooCommerce → Reviews`);
          await ctx.setConfig({ ...ctx.config(), reviewsMoved: true });
        }
      } catch (err) { console.error('[hotel] moving reviews failed:', err.message); }
    }

    hooks.register('dashboard.widgets', async ({ user }) => {
      if (!ctx.enabled() || !(await permissionService.can(user, 'read', 'hotel-bookings'))) return null;
      const own = (await svc.wc()?.access?.scopeFor(user))?.hotels || null;
      const fd = await svc.frontDesk(own ? [...own] : null);
      return { id: 'hotel', partial: 'plugins/hotel/widget', data: { hdArrivals: fd.arrivals.length, hdDepartures: fd.departures.length, hdInHouse: fd.inHouse.length, hdPending: fd.pending.length, hdOcc: fd.occupancy.occupancy } };
    }, { plugin: 'hotel' });

    // Razorpay webhooks arrive at WooCommerce; hotel bookings are handled here.
    hooks.register('razorpay.webhook', async (p) => (ctx.enabled() ? svc.razorpayEvent(p) : null), { plugin: 'hotel' });

    // Shared customers: hotel bookings on the WooCommerce customer page.
    hooks.register('wc.customerPanels', async ({ customer, user }) => {
      if (!ctx.enabled() || !(await permissionService.can(user, 'read', 'hotel-bookings'))) return null;
      const own = (await svc.wc()?.access?.scopeFor(user))?.hotels || null;
      const bookings = (await models.HotelBooking.findAll({ where: { [Op.or]: [{ customerId: customer.id }, ...(customer.email ? [{ customerEmail: customer.email }] : [])] }, order: [['checkIn', 'DESC']], limit: 100 })).filter((b) => !own || own.has(b.hotelId));
      const hMoney = svc.wc()?.access ? svc.wc().access.viewMoney(svc.money) : svc.money;
      // One list per section: Hotel bookings, Homestay & villa bookings.
      return PROPERTY_UIDS.map((uid) => ({
        partial: 'plugins/hotel/customer-panel',
        data: { hBookings: bookings.filter((b) => svc.pricing.kindNow(b.hotelId) === uid).slice(0, 50), hMoney, BOOKING_STATUSES, hKind: PROPERTY_KINDS[uid], hUid: uid },
      }));
    }, { plugin: 'hotel' });
    // WooCommerce customer page → "Book for this customer" → Hotel: "Hotel name (₹price tonight incl. tax)".
    hooks.register('wc.customerBookables', async ({ customer, user }) => {
      if (!ctx.enabled() || !(await permissionService.can(user, 'create', 'hotel-bookings'))) return null;
      const mine = (await svc.wc()?.access?.scopeFor(user))?.hotels || null; // only the properties assigned to this user
      const all = (await models.Hotel.findAll({ where: { status: { [Op.notIn]: ['draft', 'closed'] } }, order: [['name', 'ASC']], limit: 500 })).filter((h) => !mine || mine.has(h.id));
      if (!all.length) return null;
      const regular = await svc.regularFrom(all.map((h) => h.id));
      // One tab per section: Hotel booking, Homestay & villa booking (each with its own properties, prices and rules).
      return PROPERTY_UIDS.map((uid) => {
        const hotels = all.filter((h) => (h.entryUid || 'hotel-property') === uid);
        if (!hotels.length) return null;
        const HV = uid === HOMESTAY_UID;
        return {
          key: HV ? 'homestay' : 'hotel', title: HV ? 'Homestay & villa booking' : 'Hotel booking', button: HV ? 'Continue to homestay booking' : 'Continue to hotel booking',
          action: '/admin/plugins/hotel/bookings/new', param: 'hotel', hidden: { customer: customer.id, type: uid },
          hint: 'Price shown = the lowest Regular price per night. The booking charges the sale / festival / offer price when one is running, else the regular price, plus tax — choose dates and rooms on the next page.',
          options: hotels.map((h) => ({ value: h.id, label: svc.hotelLabel(h, regular.get(h.id)) })),
        };
      });
    }, { plugin: 'hotel' });
    // Common reviews (WooCommerce → Reviews): hotel names, the hotel's rating, finding a booking by number.
    hooks.register('wc.reviewHotels', async ({ ids }) => (ctx.enabled() ? (await models.Hotel.findAll({ where: { id: ids }, attributes: ['id', 'name', 'entryUid'], paranoid: false })).map((h) => ({ id: h.id, name: kindOf(h).key === 'hotel' ? h.name : `${h.name} · ${kindOf(h).label}` })) : null), { plugin: 'hotel' });
    // WooCommerce → Customers per section: who booked a hotel / a homestay (only the user's assigned properties),
    // and whether this user may add a booking there (permission + at least one bookable property assigned).
    hooks.register('wc.areaCustomers', async ({ uid, user } = {}) => {
      if (!ctx.enabled() || !PROPERTY_UIDS.includes(uid) || !(await permissionService.can(user, 'read', 'hotel-bookings'))) return null;
      const mine = (await svc.wc()?.access?.scopeFor(user))?.hotels || null;
      const ids = (await models.Hotel.findAll({ where: { entryUid: uid }, attributes: ['id'], paranoid: false })).map((h) => h.id).filter((id) => !mine || mine.has(id));
      if (!ids.length) return { ids: [], emails: [] };
      const rows = await models.HotelBooking.findAll({ where: { hotelId: { [Op.in]: ids } }, attributes: ['customerId', 'customerEmail'], raw: true, paranoid: false }); // like package orders: trashed bookings count too
      return { ids: rows.map((r) => r.customerId).filter(Boolean), emails: rows.map((r) => r.customerEmail).filter(Boolean) };
    }, { plugin: 'hotel' });
    hooks.register('wc.areaCanBook', async ({ uid, user } = {}) => {
      if (!ctx.enabled() || !PROPERTY_UIDS.includes(uid) || !(await permissionService.can(user, 'create', 'hotel-bookings'))) return false;
      const mine = (await svc.wc()?.access?.scopeFor(user))?.hotels || null;
      const ids = (await models.Hotel.findAll({ where: { entryUid: uid, status: { [Op.notIn]: ['draft', 'closed'] } }, attributes: ['id'] })).map((h) => h.id);
      return ids.some((id) => !mine || mine.has(id));
    }, { plugin: 'hotel' });
    // ── WooCommerce → <section> → Invoices (hotels / homestays): bookings to invoice, booking details, issue / open the PDF ──
    const AREA_UID = { hotels: 'hotel-property', homestays: HOMESTAY_UID };
    const areaHotelIds = async (area, user) => {
      const mine = (await svc.wc()?.access?.scopeFor(user))?.hotels || null;
      return (await models.Hotel.findAll({ where: { entryUid: AREA_UID[area] }, attributes: ['id', 'name'], paranoid: false })).filter((h) => !mine || mine.has(h.id));
    };
    const bookingRow = (b, names) => ({ id: b.id, number: b.number, customerName: b.customerName, customerEmail: b.customerEmail, property: names.get(b.hotelId) || '', date: b.checkIn, until: b.checkOut, total: b.total, currency: b.currency || 'INR', status: b.status, url: `/admin/plugins/hotel/bookings/${b.id}` });
    hooks.register('wc.invoiceSources', async ({ area, user, q = '', invoicedIds = [], limit = 200 } = {}) => {
      if (!ctx.enabled() || !AREA_UID[area] || !(await permissionService.can(user, 'read', 'hotel-bookings'))) return null;
      const W = svc.wc();
      const hotels = await areaHotelIds(area, user);
      if (!hotels.length || !W?.invoices) return [];
      const names = new Map(hotels.map((h) => [h.id, h.name]));
      const s = String(q || '').trim();
      const where = { hotelId: { [Op.in]: [...names.keys()] }, id: { [Op.notIn]: invoicedIds.length ? invoicedIds : [0] }, status: { [Op.in]: [...HOTEL_INVOICE_STATUSES, 'cancelled'] } };
      if (s) where[Op.or] = [{ number: { [Op.like]: `%${s}%` } }, { customerName: { [Op.like]: `%${s}%` } }, { customerEmail: { [Op.like]: `%${s}%` } }];
      const rows = await models.HotelBooking.findAll({ where, order: [['checkIn', 'DESC']], limit });
      return rows.filter((b) => W.invoices.canInvoiceBooking(b, area).ok).map((b) => bookingRow(b, names));
    }, { plugin: 'hotel' });
    // Content API (GET /api/v1/hotel-properties, /homestays-villas …): the same "from" price as the hotel search, per entry.
    hooks.register('api.contentPricing', () => (ctx.enabled() ? {
      uids: PROPERTY_UIDS,
      async priceOf(uid, entryIds) {
        const out = new Map();
        if (!entryIds.length) return out;
        for (const h of await models.Hotel.findAll({ where: { entryUid: uid, entryId: { [Op.in]: entryIds } } })) {
          const best = h.status === 'published' ? await svc.bestOffer(h, null) : null;
          out.set(h.entryId, {
            per: 'night', bookable: Boolean(best) && h.status === 'published', price: best ? best.perNight : null, priceSplit: best?.perNightSplit || null,
            ...(best?.sale || { onSale: false, activeSale: null, sales: [], ...saleFields(false) }),
            currency: best?.currency || svc.currency(), pricesIncludeTax: best ? best.taxesIncluded : Boolean(svc.taxCfg(uid).inclusive),
            starRating: h.starRating || null, rating: h.ratingCount ? { average: Number(h.ratingAvg), count: h.ratingCount } : null, propertyId: h.id, slug: h.slug,
          });
        }
        return out;
      },
    } : null), { plugin: 'hotel' });
    // Content Manager lists of hotels / homestays: Regular price and Sale price columns.
    hooks.register('entry.listPrices', async ({ uid, ids, user }) => {
      if (!ctx.enabled() || !PROPERTY_UIDS.includes(uid) || !(await permissionService.can(user, 'read', 'hotel-properties'))) return null;
      const acc = svc.wc()?.access;
      const scope = acc ? await acc.scopeFor(user) : null;
      if (acc) await acc.markVisibility(user);
      const list = (await models.Hotel.findAll({ where: { entryUid: uid, entryId: { [Op.in]: ids.length ? ids : [0] } } })).filter((h) => !acc || acc.hotelAllowed(scope, h.id));
      const { hotels } = await svc.tablePrices(list);
      return { unit: 'per night', money: acc ? acc.viewMoney(svc.money) : svc.money, prices: new Map(list.map((h) => [h.entryId, hotels.get(h.id)])) };
    }, { plugin: 'hotel' });
    // Every payment and refund of the section's bookings (the user's own properties) — WooCommerce → Invoices → Payments.
    hooks.register('wc.paymentTransactions', async ({ area, user } = {}) => {
      if (!ctx.enabled() || !AREA_UID[area] || !(await permissionService.can(user, 'read', 'hotel-bookings'))) return null;
      const hotels = await areaHotelIds(area, user);
      if (!hotels.length) return [];
      const names = new Map(hotels.map((h) => [h.id, h.name]));
      const out = [];
      for (const b of await models.HotelBooking.findAll({ where: { hotelId: { [Op.in]: [...names.keys()] } }, paranoid: false, order: [['id', 'ASC']] })) {
        if (!(b.payments || []).length && !(b.refunds || []).length) continue;
        const info = bookingRow(b, names);
        const base = { sourceId: b.id, number: b.number, url: info.url, customerName: b.customerName, customerEmail: b.customerEmail, property: info.property, total: Number(b.total) || 0, currency: b.currency || 'INR', status: b.status };
        for (const p of b.payments || []) out.push({ ...base, kind: 'payment', at: p.at, amount: Number(p.amount) || 0, method: p.method || null, methodTitle: p.title || p.method || '—', ref: p.ref || null, receipt: p.receipt || null, by: p.by || null });
        for (const r of b.refunds || []) out.push({ ...base, kind: 'refund', at: r.at, amount: -(Number(r.amount) || 0), method: r.method || null, methodTitle: r.method ? r.method : 'Refund', ref: r.ref || null, note: r.reason || null, by: r.by || null });
      }
      return out;
    }, { plugin: 'hotel' });
    hooks.register('wc.areaBookingIds', async ({ area, user } = {}) => {
      if (!ctx.enabled() || !AREA_UID[area]) return null;
      const ids = (await areaHotelIds(area, user)).map((h) => h.id);
      if (!ids.length) return [];
      return (await models.HotelBooking.findAll({ where: { hotelId: { [Op.in]: ids } }, attributes: ['id'], paranoid: false, raw: true })).map((r) => r.id);
    }, { plugin: 'hotel' });
    hooks.register('wc.invoiceSourceInfo', async ({ area, ids = [] } = {}) => {
      if (!ctx.enabled() || !AREA_UID[area] || !ids.length) return null;
      const rows = await models.HotelBooking.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
      const names = new Map((await models.Hotel.findAll({ where: { id: { [Op.in]: [...new Set(rows.map((b) => b.hotelId))] } }, attributes: ['id', 'name'], paranoid: false })).map((h) => [h.id, h.name]));
      return rows.map((b) => ({ ...bookingRow(b, names), hotelId: b.hotelId, area: svc.invoiceArea(b.hotelId) }));
    }, { plugin: 'hotel' });
    // Issue (count: false) or open the invoice of a booking — only the user's own properties of that section.
    hooks.register('wc.invoiceBooking', async ({ area, id, user, count = false } = {}) => {
      if (!ctx.enabled() || !AREA_UID[area]) return null;
      const b = await models.HotelBooking.findByPk(Number(id), { paranoid: false });
      if (!b) throw new HttpError(404, 'Booking not found.');
      const allowed = new Set((await areaHotelIds(area, user)).map((h) => h.id));
      if (!allowed.has(b.hotelId)) throw new HttpError(403, 'This booking is not in this section or not assigned to you.');
      return svc.invoice(b, { by: count ? null : user, count });
    }, { plugin: 'hotel' });
    hooks.register('wc.propertyIds', async ({ uid } = {}) => (ctx.enabled() ? (await models.Hotel.findAll({ where: { entryUid: uid }, attributes: ['id'], paranoid: false })).map((x) => x.id) : null), { plugin: 'hotel' });
    hooks.register('wc.homestayHotelIds', async () => (ctx.enabled() ? (await models.Hotel.findAll({ where: { entryUid: HOMESTAY_UID }, attributes: ['id'], paranoid: false })).map((h) => h.id) : []), { plugin: 'hotel' });
    hooks.register('wc.reviewRating', async ({ hotelId, ratingAvg, ratingCount }) => { await models.Hotel.update({ ratingAvg, ratingCount }, { where: { id: hotelId }, paranoid: false }); }, { plugin: 'hotel' });
    hooks.register('wc.reviewFindBooking', async ({ number }) => {
      const b = await models.HotelBooking.findOne({ where: { number: String(number) } });
      return b ? { id: b.id, hotelId: b.hotelId, checkIn: b.checkIn } : null;
    }, { plugin: 'hotel' });
    // ── Inventory (WooCommerce → Inventory): hotel rooms as a stock kind, ledger + waitlist from bookings ──
    const W = ctx.manager.get('woocommerce')?.ctx;
    if (W?.stock) {
      const roomName = async (id) => { const r = await models.RoomType.findByPk(Number(id), { paranoid: false }); if (!r) return `#${id}`; const h = await models.Hotel.findByPk(r.hotelId, { paranoid: false }); return `${h?.name || 'Hotel'} · ${r.name}`; };
      W.stock.registerKind('hotel-room', {
        label: 'Hotel room',
        name: roomName,
        hotelId: async (id) => (await models.RoomType.findByPk(Number(id), { paranoid: false }))?.hotelId || null,
        nights: (a) => Math.max(1, Math.round((new Date(`${a.dateTo}T00:00:00Z`) - new Date(`${a.dateFrom}T00:00:00Z`)) / 86_400_000) + 1),
        /** Fewest rooms free over the nights date … lastNight (public availability). */
        available: async (id, date, lastNight = date) => {
          const rt = await models.RoomType.findByPk(Number(id));
          if (!rt) return 0;
          const to = addDays(lastNight || date, 1);
          const [booked, days, allotted] = await Promise.all([svc.bookedMap([rt.id], date, to), svc.dayMap([rt.id], date, to), svc.allottedMap([rt.id], date, to)]);
          let min = Infinity;
          for (let d = date; d < to; d = addDays(d, 1)) { const k = `${rt.id}|${d}`; min = Math.min(min, svc.sellableOn(rt, days.get(k)) - (booked.get(k) || 0) - (allotted.get(k) || 0)); }
          return Math.max(0, min === Infinity ? 0 : min);
        },
        allotmentUsed: async (a) => [...(await svc.allotmentNightsUsed([a.id])).values()].reduce((t, n) => t + n, 0),
      });
      hooks.register('wc.inventoryRooms', async () => {
        const hotels = await models.Hotel.findAll({ attributes: ['id', 'name'], order: [['name', 'ASC']] });
        const rooms = hotels.length ? await models.RoomType.findAll({ where: { hotelId: hotels.map((h) => h.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
        return rooms.map((r) => ({ value: `hotel-room:${r.id}`, label: r.name, group: hotels.find((h) => h.id === r.hotelId)?.name || 'Hotel', hotelId: r.hotelId }));
      }, { plugin: 'hotel' });
      const roomsOf = (b) => models.HotelBookingRoom.findAll({ where: { bookingId: b.id } });
      const LIVE = ['pending', 'confirmed', 'checked_in'];
      const afterBooked = async (b, rooms) => {
        const lowRooms = Number(ctx.manager.getConfig?.('woocommerce')?.lowRooms) || 2;
        for (const r of rooms) {
          const rt = await models.RoomType.findByPk(r.roomTypeId);
          if (!rt) continue;
          const [booked, days, allotted] = await Promise.all([svc.bookedMap([rt.id], r.checkIn, r.checkOut), svc.dayMap([rt.id], r.checkIn, r.checkOut), svc.allottedMap([rt.id], r.checkIn, r.checkOut)]);
          for (let d = r.checkIn; d < r.checkOut; d = addDays(d, 1)) {
            const k = `${rt.id}|${d}`;
            const cap = svc.sellableOn(rt, days.get(k));
            const taken = (booked.get(k) || 0) + (allotted.get(k) || 0);
            if (cap - taken <= lowRooms || taken > cap) await W.stock.checkAlert('hotel-room', rt.id, d, { cap, taken, hotelId: b.hotelId });
          }
        }
      };
      hooks.register('hotel.bookingCreated', async ({ booking: b, user }) => {
        if (!LIVE.includes(b.status)) return;
        const rooms = await roomsOf(b);
        for (const r of rooms) await W.stock.log({ subjectType: 'hotel-room', subjectId: r.roomTypeId, hotelId: b.hotelId, date: r.checkIn, dateTo: addDays(r.checkOut, -1), change: 1, kind: 'booking', ref: b.number, note: b.allotmentId ? `From allotment #${b.allotmentId}` : b.source, user });
        await afterBooked(b, rooms);
      }, { plugin: 'hotel' });
      hooks.register('hotel.bookingStatus', async ({ booking: b, from, to, user }) => {
        const was = LIVE.includes(from); const now = LIVE.includes(to);
        if (was === now) return;
        const rooms = await roomsOf(b);
        for (const r of rooms) {
          await W.stock.log({ subjectType: 'hotel-room', subjectId: r.roomTypeId, hotelId: b.hotelId, date: r.checkIn, dateTo: addDays(r.checkOut, -1), change: now ? 1 : -1, kind: now ? 'reinstate' : (!user && to === 'cancelled' ? 'hold-expired' : 'cancel'), ref: b.number, note: `${from} → ${to}`, user });
          if (!now) await W.stock.offerWaitlist('hotel-room', r.roomTypeId, r.checkIn, addDays(r.checkOut, -1));
        }
        if (now) await afterBooked(b, rooms);
      }, { plugin: 'hotel' });
      hooks.register('hotel.bookingModified', async ({ booking: b, before, user }) => {
        const rooms = await roomsOf(b);
        for (const r of rooms.filter((x) => x.active)) await W.stock.log({ subjectType: 'hotel-room', subjectId: r.roomTypeId, hotelId: b.hotelId, date: r.checkIn, dateTo: addDays(r.checkOut, -1), change: null, kind: 'modify', ref: b.number, note: `Was ${before?.checkIn} → ${before?.checkOut}`, user });
        if (before?.checkIn && before?.checkOut) for (const r of rooms) await W.stock.offerWaitlist('hotel-room', r.roomTypeId, before.checkIn, addDays(before.checkOut, -1));
        await afterBooked(b, rooms.filter((x) => x.active));
      }, { plugin: 'hotel' });
    }
    // Coupon form → "Hotel rules": hotels with their room types.
    hooks.register('wc.couponHotels', async () => {
      if (!ctx.enabled()) return null;
      const hotels = await models.Hotel.findAll({ order: [['name', 'ASC']], limit: 500, attributes: ['id', 'name', 'city', 'status', 'entryUid'] });
      const rooms = hotels.length ? await models.RoomType.findAll({ where: { hotelId: hotels.map((h) => h.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']], attributes: ['id', 'hotelId', 'name'] }) : [];
      return hotels.map((h) => ({ id: h.id, name: h.name, city: h.city, area: h.entryUid === HOMESTAY_UID ? 'homestays' : 'hotels', rooms: rooms.filter((r) => r.hotelId === h.id).map((r) => ({ id: r.id, name: r.name })) }));
    }, { plugin: 'hotel' });
    // (older) Hotels as "hotel:<id>" package targets — still read by coupons saved before "Applies to".
    hooks.register('wc.couponTargets', async () => {
      if (!ctx.enabled()) return null;
      const hotels = await models.Hotel.findAll({ order: [['name', 'ASC']], limit: 500 });
      return hotels.map((h) => ({ value: `hotel:${h.id}`, label: `Hotel: ${h.name}` }));
    }, { plugin: 'hotel' });

    registerHotelDatasets({ ctx, models, svc });

    // Hotel details live in the "Hotel" content type (Content-Type Builder → Collection types).
    const sync = createContentSync(ctx, models, svc);
    ctx.contentSync = sync;
    sync.register();
    // Hotel categories & locations are content types (Content-Type Builder), like Destination and Package Category.
    const taxonomy = createTaxonomySync(ctx, models, svc, { hotelUid: HOTEL_UID });
    ctx.taxonomy = taxonomy;
    taxonomy.register();
    // Settings → Demo data replaced the rows: refresh what is kept in memory (property kinds, room options).
    /** The engine's own category / location tables: when empty (first start, after a demo import) build them and re-link every hotel and homestay. */
    const rebuildTaxonomy = async () => {
      try {
        const built = await taxonomy.rebuildEngine();
        if (!built) return;
        let n = 0;
        for (const h of await models.Hotel.findAll({ paranoid: false })) if (h.entryUid && h.entryId && (await sync.syncEntry(h.entryId, { uid: h.entryUid }))) n += 1;
        console.log(`[hotel] booking engine: ${built.categories} categories and ${built.locations} locations rebuilt from the content types; ${n} hotel(s) / homestay(s) re-linked`);
      } catch (err) { console.error('[hotel] rebuilding categories / locations failed:', err.details ? JSON.stringify(err.details) : err.message); }
    };
    hooks.register('demo.imported', async () => { svc.loadRoomOptions(); await svc.pricing.warmKinds(); await rebuildTaxonomy(); await taxonomy.normalizeKinds().catch(() => {}); }, { plugin: 'hotel' });
    hooks.register('system.ready', async () => {
      await taxonomy.ensureTypes();
      await sync.ensureContentType();
      svc.loadRoomOptions();
      // Stay packages (hotel variants) join the Hotel content type once; an admin may remove the field later.
      try {
        if (!ctx.config().stayPackagesField) {
          await ensureStayPackagesField(ctx.registry, HOTEL_UID);
          await ctx.setConfig({ ...ctx.config(), stayPackagesField: true });
        }
      } catch (err) { console.error('[hotel] Stay packages field setup failed:', err.details ? JSON.stringify(err.details) : err.message); }
      // Rooms move into the Hotel content type as components (once; an admin may remove the field later).
      try {
        if (!ctx.config().roomsComponent) {
          await sync.rooms.ensureField();
          const n = await sync.rooms.pushAll();
          if (n) console.log(`[hotel] rooms and rates of ${n} hotel(s) copied into the Rooms field`);
          await ctx.setConfig({ ...ctx.config(), roomsComponent: true });
        }
        await sync.rooms.refreshEnums();
      } catch (err) { console.error('[hotel] Rooms field setup failed:', err.details ? JSON.stringify(err.details) : err.message); }
      // Homestays & Villas: a copy of the Hotel type on the same booking engine (created once).
      try { await svc.pricing.warmKinds(); } catch (err) { console.error('[hotel] reading property types failed:', err.message); }
      try { await sync.ensureHomestayType(); } catch (err) { console.error('[hotel] Homestays & Villas setup failed:', err.details ? JSON.stringify(err.details) : err.message); }
      await rebuildTaxonomy();
      try { await taxonomy.normalizeKinds(); } catch (err) { console.error('[hotel] fixing category / location kinds failed:', err.message); }
      if (!ctx.config().taxonomyMigrated) {
        const r = await taxonomy.migrate();
        if (r.categories || r.locations || r.hotels) console.log(`[hotel] moved ${r.categories} categories and ${r.locations} locations to the Content-Type Builder; ${r.hotels} hotel(s) linked`);
        // Roles that managed "Categories & locations" get the same rights on the two content types.
        const { Permission } = ctx.models;
        if (Permission) {
          const map = { read: ['read'], create: ['create', 'publish'], update: ['update', 'publish'], delete: ['delete'] };
          for (const p of await Permission.findAll({ where: { subject: 'hotel-catalog' } })) {
            for (const uid of ['hotel-category', 'hotel-location']) for (const action of map[p.action] || []) {
              if (!(await Permission.findOne({ where: { roleId: p.roleId, subject: uid, action } }))) await Permission.create({ roleId: p.roleId, subject: uid, action, conditions: null });
            }
          }
          ctx.permissionService.invalidate?.();
        }
        await ctx.setConfig({ ...ctx.config(), taxonomyMigrated: true });
      }
      if (!ctx.config().contentMigrated) {
        const n = await sync.migrateLegacyHotels();
        if (n) console.log(`[hotel] ${n} hotel(s) moved to the Hotel content type`);
        await ctx.setConfig({ ...ctx.config(), contentMigrated: true });
      }
      // Entries created while the plugin was off get their booking record now.
      for (const uid of PROPERTY_UIDS) {
        if (!ctx.registry.has(uid)) continue;
        const rows = await ctx.registry.getModel(uid).findAll({ attributes: ['id'], paranoid: false });
        const linked = new Set((await models.Hotel.findAll({ where: { entryUid: uid }, attributes: ['entryId'], paranoid: false })).map((h) => h.entryId));
        for (const r of rows) if (!linked.has(r.id)) await sync.syncEntry(r.id, { uid });
      }
    }, { plugin: 'hotel' });

    const sweep = () => (ctx.enabled() ? svc.releaseExpiredHolds().catch((err) => console.error('[hotel] hold release failed:', err.message)) : null);
    if (config.jobsEnabled) {
      setTimeout(sweep, 40_000).unref();
      setInterval(sweep, 5 * 60_000).unref();
    }
  },

  // ── Admin ───────────────────────────────────────────────────────────────────
  routes(router, ctx) {
    const { permissionService } = ctx;
    const need = (subject, action) => async (req, res, next) => ((await permissionService.can(req.user, action, subject)) ? next() : next(forbidden(`You do not have permission to ${action === 'read' ? 'view' : action} ${SECTIONS[subject].label.toLowerCase()}.`)));
    const say = (req, kind, msg) => req.flash && req.flash(kind, msg);
    const wantsJson = (req) => req.get('x-requested-with') === 'fetch' || req.is('application/json');
    router.use((req, res, next) => (svc ? next() : next(new HttpError(503, 'Hotel is starting…'))));
    router.use(async (req, res, next) => {
      res.locals.walletName = walletDisplayName(); // "TripQuickly Wallet" (WooCommerce settings)
      const perms = {};
      for (const [subject, d] of Object.entries(SECTIONS)) {
        perms[subject.replace('hotel-', '')] = {};
        for (const a of d.actions) perms[subject.replace('hotel-', '')][a] = req.user ? await permissionService.can(req.user, a, subject) : false;
      }
      // Sensitive data + the hotels assigned to this user (WooCommerce access).
      const acc = svc.wc()?.access;
      if (acc) {
        await acc.markVisibility(req.user);
        req.hotelScope = (await acc.scopeFor(req.user)).hotels; // null = all
        acc.maskRender(res);
      }
      res.locals.hotelScope = req.hotelScope || null;
      res.locals.moneyHidden = Boolean(acc?.moneyHidden());
      Object.assign(res.locals, {
        hp: perms, hMoney: acc ? acc.viewMoney(svc.money) : svc.money, fromMinor, toMinor, BOOKING_STATUSES, PAYMENT_STATUSES, HOTEL_STATUSES, MEAL_PLANS, AC_TYPES, PAYMENT_RULES, BED_TYPES, ROOM_CATEGORIES, ROOM_VIEWS,
        SOURCES, HOTEL_AMENITIES, ROOM_AMENITIES, LOCATION_KINDS, CATEGORY_KINDS, WEEKDAYS, taxLabel: svc.taxCfg().label || 'GST', hToday: svc.today(), hDate: (s) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''),
      });
      next();
    });
    const errorsOf = (err) => (err instanceof ValidationError ? err.details?.errors || {} : null);
    /** Hotels this user works on (assigned hotels; all when none are assigned). */
    const hotelOptions = (req) => models.Hotel.findAll({ where: req?.hotelScope ? { id: { [Op.in]: [...req.hotelScope] } } : {}, order: [['name', 'ASC']], attributes: ['id', 'name', 'status', 'city', 'entryUid'] });
    const scopeIds = (req) => (req.hotelScope ? [...req.hotelScope] : null);
    // A hotel / booking that is not one of this user's hotels → 403 (addresses, form posts and ?hotel=).
    router.use(async (req, res, next) => {
      if (!req.hotelScope) return next();
      let hid = null;
      const m1 = req.path.match(/^\/hotels\/(\d+)/);
      const m2 = req.path.match(/^\/bookings\/(\d+)/);
      if (m1) hid = Number(m1[1]);
      else if (m2) { const b = await models.HotelBooking.findByPk(Number(m2[1]), { paranoid: false, attributes: ['id', 'hotelId'] }); if (b) hid = b.hotelId; }
      const asked = [hid, Number(req.query?.hotel) || null, Number(req.body?.hotelId) || null].filter(Boolean);
      if (asked.some((id) => !req.hotelScope.has(id))) return next(forbidden('This hotel is not assigned to you.'));
      next();
    });

    // Hotels | Homestays & Villas: Front desk, Bookings, Inventory and the property list show one kind
    // (?type=hotel-property | homestay-villa | all, kept in a cookie). Only narrows lists; it never blocks a page.
    const KIND_COOKIE = 'tq_hotel_kind';
    const KIND_PAGES = /^\/(bookings(\/new)?|calendar|hotels|pricing(\/new|\/\d+)?|reports)?\/?$/;
    router.use(async (req, res, next) => {
      let kind = PROPERTY_KINDS[req.cookies?.[KIND_COOKIE]] ? req.cookies[KIND_COOKIE] : null;
      const asked = req.query?.type;
      if (asked === 'all') { kind = null; res.clearCookie(KIND_COOKIE, { path: '/admin' }); }
      else if (PROPERTY_KINDS[asked]) { kind = asked; res.cookie(KIND_COOKIE, asked, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/admin' }); }
      // Every section page belongs to one section (Hotels or Homestays & Villas): no choice = Hotels.
      if (!kind && (KIND_PAGES.test(req.path) || /^\/settings\/?$/.test(req.path))) kind = 'hotel-property';
      // pw = the section's word for a property on hotel pages ("hotel" / "homestay").
      const pw = kind === 'homestay-villa' ? { one: 'homestay', many: 'homestays', One: 'Homestay', Many: 'Homestays' } : { one: 'hotel', many: 'hotels', One: 'Hotel', Many: 'Hotels' };
      Object.assign(res.locals, { hotelKind: kind, PROPERTY_KINDS, kindOf, pw, areaLabel: kind ? PROPERTY_KINDS[kind].plural : 'Hotels & Homestays' });
      req.accessScope = req.hotelScope || null; // the user's assigned hotels, before the kind filter
      if (kind && req.method === 'GET' && KIND_PAGES.test(req.path)) {
        const ids = (await models.Hotel.findAll({ where: { entryUid: kind }, attributes: ['id'], paranoid: false })).map((h) => h.id);
        req.hotelScope = new Set(req.hotelScope ? ids.filter((id) => req.hotelScope.has(id)) : ids);
      }
      // Menu: the Hotels or the Homestays & Villas items light up.
      if (kind && !String(res.locals.currentQuery || '').split('&').includes(`type=${kind}`)) res.locals.currentQuery = [res.locals.currentQuery, `type=${kind}`].filter(Boolean).join('&');
      next();
    });

    // ── Front desk ──
    router.get('/', need('hotel-bookings', 'read'), async (req, res) => {
      const hotels = await hotelOptions(req);
      let hotelId = Number(req.query.hotel) || null;
      if (hotelId && req.hotelScope && !new Set(req.hotelScope).has(hotelId)) hotelId = null; // only the user's assigned hotels
      const where = hotelId || scopeIds(req);
      const [fd, charts] = await Promise.all([svc.frontDesk(where), svc.frontDeskCharts(where)]);
      res.render(ctx.view('dashboard'), { title: 'Front desk', fd, charts, viz: chartSvg, hotels, hotelId, pageScripts: ['/js/viz.js'] });
    });

    // ── Bookings ──
    const bookingWhere = (q) => {
      const where = {};
      const trash = q.status === 'trash';
      if (BOOKING_STATUSES[q.status]) where.status = q.status;
      if (trash) where.deletedAt = { [Op.ne]: null };
      if (q.status === 'upcoming') { where.status = { [Op.in]: ['pending', 'confirmed'] }; where.checkIn = { [Op.gte]: svc.today() }; }
      if (Number(q.hotel)) where.hotelId = Number(q.hotel);
      if (SOURCES[q.source]) where.source = q.source;
      if (PAYMENT_STATUSES[q.payment]) where.paymentStatus = q.payment;
      const s = String(q.q || '').trim().slice(0, 100);
      if (s) where[Op.or] = [{ number: { [Op.like]: `%${s}%` } }, { customerName: { [Op.like]: `%${s}%` } }, { customerEmail: { [Op.like]: `%${s.toLowerCase()}%` } }, { customerPhone: { [Op.like]: `%${s}%` } }];
      const from = validDate(q.from) ? q.from : null;
      const to = validDate(q.to) ? q.to : null;
      if (from || to) {
        if (q.by === 'created') where.createdAt = { ...(from ? { [Op.gte]: new Date(`${from}T00:00:00`) } : {}), ...(to ? { [Op.lt]: new Date(`${addDays(to, 1)}T00:00:00`) } : {}) };
        else { if (to) where.checkIn = { ...(where.checkIn || {}), [Op.lte]: to }; if (from) where.checkOut = { [Op.gt]: from }; } // stays overlapping the period
      }
      return { where, trash };
    };
    router.get('/bookings', need('hotel-bookings', 'read'), async (req, res) => {
      const { where, trash } = bookingWhere(req.query);
      if (req.hotelScope && !where.hotelId) where.hotelId = { [Op.in]: scopeIds(req) };
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = 25;
      const sort = req.query.sort === 'checkin' ? [['checkIn', 'ASC']] : [['createdAt', 'DESC']];
      const { rows, count } = await models.HotelBooking.findAndCountAll({ where, order: sort, limit: pageSize, offset: (page - 1) * pageSize, paranoid: !trash });
      const counts = {};
      const inScope = req.hotelScope ? { hotelId: { [Op.in]: scopeIds(req) } } : {};
      for (const s of Object.keys(BOOKING_STATUSES)) counts[s] = await models.HotelBooking.count({ where: { ...inScope, status: s } });
      counts.trash = await models.HotelBooking.count({ where: { ...inScope, deletedAt: { [Op.ne]: null } }, paranoid: false });
      const keep = ['status', 'hotel', 'source', 'payment', 'q', 'from', 'to', 'by', 'sort'];
      const query = Object.fromEntries(keep.map((k) => [k, req.query[k] || '']));
      const listQueryString = new URLSearchParams(Object.entries({ ...query, ...(res.locals.hotelKind && !query.hotel ? { type: res.locals.hotelKind } : {}) }).filter(([, v]) => v)).toString(); // export keeps the Hotels / Homestays choice
      res.render(ctx.view('bookings'), { title: 'Hotel bookings', bookings: rows, counts, query, trash, listQueryString, hotels: await hotelOptions(req), pagination: { page, pageSize, total: count, pageCount: Math.max(1, Math.ceil(count / pageSize)) } });
    });

    router.get('/bookings/new', need('hotel-bookings', 'create'), async (req, res, next) => {
      // ?allotment=ID — "Book from allotment" (Inventory → Allotments).
      res.locals.hAllotment = null;
      if (req.query.allotment) {
        const A = ctx.manager.get('woocommerce')?.models?.WcAllotment;
        const a = A ? await A.findByPk(Number(req.query.allotment)) : null;
        if (a && a.status === 'active' && a.subjectType === 'hotel-room') {
          const rt = await models.RoomType.findByPk(a.subjectId);
          res.locals.hAllotment = { id: a.id, partner: a.partner, code: a.code, hotelId: a.hotelId, roomTypeId: a.subjectId, roomName: rt?.name, from: a.dateFrom, to: a.dateTo };
        }
      }
      next();
    });
    router.get('/bookings/new', need('hotel-bookings', 'create'), async (req, res) => {
      const hotels = await models.Hotel.findAll({ where: { status: { [Op.ne]: 'draft' } }, order: [['name', 'ASC']] });
      const rooms = hotels.length ? await models.RoomType.findAll({ where: { hotelId: hotels.map((h) => h.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const plans = rooms.length ? await models.RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      // Tonight's price as charged now (sale / festival / offer, else the plan price) + tax — shown in the pick lists.
      const now = hotels.length ? await svc.pricesToday(hotels.map((h) => h.id)) : { plans: new Map(), hotels: new Map() };
      const regular = hotels.length ? await svc.regularFrom(hotels.map((h) => h.id)) : new Map();
      const data = hotels.map((h) => {
        const from = now.hotels.get(h.id);
        return {
          id: h.id, name: h.name, city: h.city, status: h.status, fromPrice: from === undefined ? null : fromMinor(from),
          label: svc.hotelLabel(h, regular.get(h.id)), // "Hotel Name (INR 4,000 per night)" — lowest Regular price
          rooms: rooms.filter((r) => r.hotelId === h.id).map((r) => ({
            id: r.id, name: r.name, active: r.active, maxAdults: r.maxAdults, maxChildren: r.maxChildren, maxOccupancy: r.maxOccupancy,
            plans: plans.filter((p) => p.roomTypeId === r.id).map((p) => { const t = now.plans.get(p.id); return { id: p.id, name: p.name, mealPlan: p.mealPlan, active: p.active, baseRate: Number(p.baseRate), today: t ? { price: fromMinor(t.price), gross: fromMinor(t.gross), beforeTax: fromMinor(t.gross - (t.tax || 0)), tax: fromMinor(t.tax || 0), taxRate: t.taxRate, offer: t.offer } : null }; }),
          })),
        };
      });
      const customer = req.query.customer && svc.wc() ? await ctx.manager.get('woocommerce').models.WcCustomer?.findByPk(Number(req.query.customer)) : null;
      const al = res.locals.hAllotment || null;
      res.render(ctx.view('booking-new'), { title: 'New hotel booking', formData: { allotment: al, hotels: data, hotelId: al?.hotelId || Number(req.query.hotel) || data[0]?.id || null, checkIn: al ? (al.from > svc.today() ? al.from : svc.today()) : validDate(req.query.checkIn) ? req.query.checkIn : svc.today(), customer: customer ? { id: customer.id, name: [customer.firstName, customer.lastName].filter(Boolean).join(' '), email: customer.email, phone: customer.phone, whatsappSame: customer.whatsappSame !== false, whatsapp: customer.whatsapp || null } : null, wcOn: Boolean(svc.wc()), taxLabel: svc.taxCfg().label || 'GST', sources: SOURCES, mealPlans: MEAL_PLANS, payMethods: { pay_at_hotel: 'Pay at the hotel', cash: 'Cash', upi: 'UPI', card: 'Card (POS)', bacs: 'Bank transfer', razorpay: 'Razorpay link (paid separately)', other: 'Other' } } });
    });
    // Same customer search as WooCommerce → New order (shared customers).
    router.get('/customers/search.json', need('hotel-bookings', 'create'), async (req, res) => {
      const w = svc.wc();
      if (!w) return res.json({ data: [] });
      const r = await w.customers({ q: String(req.query.q || '').slice(0, 100), pageSize: 10 });
      res.json({ data: r.data.map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone, whatsappSame: c.whatsappSame !== false, whatsapp: c.whatsapp || null })) });
    });
    router.post('/bookings/quote', need('hotel-bookings', 'create'), async (req, res) => {
      const q = await svc.quote({ ...req.body, email: req.body.customer?.email }, { admin: true, excludeBookingId: Number(req.body.excludeBookingId) || null });
      res.json({ data: svc.quoteJson(q) });
    });
    const priceChanged = (rooms) => [].concat(rooms || []).some((r) => r && r.priceChange && r.priceChange.mode);
    router.post('/bookings', need('hotel-bookings', 'create'), async (req, res) => {
      const b = req.body || {};
      if (priceChanged(b.rooms) && !(await permissionService.can(req.user, 'price', 'hotel-bookings'))) throw forbidden('You cannot change room prices.');
      if ((Number(b.paymentAmount) > 0 || Number(b.walletAmount) > 0) && !(await permissionService.can(req.user, 'payment', 'hotel-bookings'))) throw forbidden('You cannot record payments.');
      const { booking } = await svc.createBooking(b, {
        user: req.user, admin: true, source: b.source, status: b.status, ip: clientIp(req),
        payment: Number(b.paymentAmount) > 0 ? { amount: Number(b.paymentAmount), method: b.paymentReceivedMethod || 'cash', ref: b.paymentRef } : null,
      });
      say(req, 'success', `Booking ${booking.number} created.`);
      res.status(201).json({ data: { id: booking.id, number: booking.number, url: `${BASE}/bookings/${booking.id}` } });
    });

    const loadBooking = async (req, { trashed = false } = {}) => {
      const b = await models.HotelBooking.findByPk(Number(req.params.id) || 0, { paranoid: !trashed });
      if (!b) throw notFound('Booking');
      return b;
    };
    router.get('/bookings/:id', need('hotel-bookings', 'read'), async (req, res) => {
      const b = await loadBooking(req, { trashed: true });
      const rooms = await svc.bookingRooms(b);
      const free = {};
      for (const r of rooms) free[r.id] = await svc.freeRoomNumbers(r);
      const hotel = await models.Hotel.findByPk(b.hotelId, { paranoid: false });
      const others = b.customerEmail ? await models.HotelBooking.findAll({ where: { customerEmail: b.customerEmail, id: { [Op.ne]: b.id } }, order: [['checkIn', 'DESC']], limit: 10 }) : [];
      const inv = svc.wc()?.invoices;
      const invoice = inv && !b.deletedAt ? { can: inv.canInvoiceBooking(b, svc.invoiceArea(b.hotelId)).ok, number: (await inv.find('hotel', b.id))?.number || null } : null;
      res.render(ctx.view('booking'), { title: `Booking ${b.number}`, b, rooms, free, hotel, others, preview: svc.cancellationPreview(b), errors: {}, wcOn: Boolean(svc.wc()), invoice, shown: svc.shownBooking(b) });
    });
    // Invoice (PDF) of a booking — the number is given the first time. ?inline=1 opens it in the browser tab.
    router.get('/bookings/:id/invoice', need('hotel-bookings', 'read'), async (req, res) => {
      const b = await loadBooking(req);
      const W = svc.wc();
      if (!W?.invoices) throw new HttpError(400, 'Invoices need the WooCommerce plugin.');
      const out = await svc.invoice(b, { by: req.user });
      await svc.audit?.({ action: 'booking.invoice', user: req.user, entityType: 'hotel-booking', entityId: b.id, entityLabel: b.number, meta: { invoice: out.invoice.number } });
      W.sendPdf(res, out, { inline: req.query.inline === '1' });
    });
    const back = (res, b, msg, req) => { say(req, 'success', msg); res.redirect(`${BASE}/bookings/${b.id}`); };
    const formFail = async (req, res, b, err) => {
      if (wantsJson(req)) throw err;
      if (err instanceof HttpError) { say(req, 'error', Object.values(err.details?.errors || {})[0] || err.message); return res.redirect(`${BASE}/bookings/${b.id}`); }
      throw err;
    };
    // Status → the right it needs: check-in / out / no-show, cancel.
    const STATUS_RIGHT = { checked_in: 'checkin', checked_out: 'checkin', no_show: 'checkin', cancelled: 'cancel' };
    router.post('/bookings/:id/status', need('hotel-bookings', 'update'), async (req, res) => {
      const b = await loadBooking(req);
      const right = STATUS_RIGHT[String(req.body.status || '')];
      if (right && !(await permissionService.can(req.user, right, 'hotel-bookings'))) throw forbidden(right === 'cancel' ? 'You cannot cancel bookings.' : 'You cannot check guests in or out.');
      try {
        await svc.setStatus(b, String(req.body.status || ''), { user: req.user, note: req.body.note, reason: req.body.reason, fee: req.body.fee !== undefined && req.body.fee !== '' ? Number(req.body.fee) : undefined });
      } catch (err) { return formFail(req, res, b, err); }
      back(res, b, `Booking ${b.number}: ${BOOKING_STATUSES[b.status]}.`, req);
    });
    router.post('/bookings/:id/payment', need('hotel-bookings', 'payment'), async (req, res) => {
      const b = await loadBooking(req);
      try { await svc.recordPayment(b, req.body.amount, { method: req.body.method || 'cash', ref: req.body.ref, user: req.user }); } catch (err) { return formFail(req, res, b, err); }
      back(res, b, 'Payment recorded.', req);
    });
    router.post('/bookings/:id/refund', need('hotel-bookings', 'refund'), async (req, res) => {
      const b = await loadBooking(req, { trashed: true });
      try { await svc.refund(b, req.body.amount, { reason: req.body.reason, viaGateway: req.body.viaGateway === 'on', toWallet: req.body.toWallet === 'on', user: req.user }); } catch (err) { return formFail(req, res, b, err); }
      back(res, b, 'Refund recorded.', req);
    });
    router.post('/bookings/:id/note', need('hotel-bookings', 'update'), async (req, res) => {
      const b = await loadBooking(req, { trashed: true });
      const note = String(req.body.note || '').trim();
      if (note) await svc.addNote(b, note, { by: req.user.email });
      back(res, b, 'Note added.', req);
    });
    router.post('/bookings/:id/guest', need('hotel-bookings', 'update'), async (req, res) => {
      const b = await loadBooking(req);
      const guests = String(req.body.guestsText || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = /^(.*?)(?:[,(]\s*(\d{1,3})\s*\)?)?$/.exec(l); return { name: m[1].trim(), age: m[2] ? Number(m[2]) : null }; });
      try { await svc.updateGuest(b, { ...req.body, customer: { name: req.body.name, email: req.body.email, phone: req.body.phone, whatsappSame: req.body.whatsappSame, whatsapp: req.body.whatsapp }, guests }, req.user); } catch (err) { return formFail(req, res, b, err); }
      back(res, b, 'Guest details saved.', req);
    });
    router.post('/bookings/:id/modify', need('hotel-bookings', 'update'), async (req, res) => {
      const b = await loadBooking(req);
      try { await svc.modifyStay(b, { checkIn: req.body.checkIn, checkOut: req.body.checkOut }, req.user); } catch (err) { return formFail(req, res, b, err); }
      back(res, b, `Stay changed — new total ${svc.money(toMinor(b.total), b.currency)}.`, req);
    });
    router.post('/bookings/:id/assign', need('hotel-bookings', 'update'), async (req, res) => {
      const b = await loadBooking(req);
      try { await svc.assignRoom(b, Number(req.body.bookingRoomId), req.body.roomNumber, req.user); } catch (err) { return formFail(req, res, b, err); }
      back(res, b, 'Room assignment saved.', req);
    });
    router.post('/bookings/:id/email', need('hotel-bookings', 'update'), async (req, res) => {
      const b = await loadBooking(req);
      await svc.sendGuestEmail(b, b.status === 'cancelled' ? 'cancelled' : b.status === 'pending' ? 'received' : 'confirmed');
      await svc.addNote(b, `Booking email sent to ${b.customerEmail}.`, { by: req.user.email });
      back(res, b, `Email sent to ${b.customerEmail}.`, req);
    });
    router.post('/bookings/:id/trash', need('hotel-bookings', 'delete'), async (req, res) => {
      const b = await loadBooking(req);
      try { await svc.trashBooking(b, req.user); } catch (err) { return formFail(req, res, b, err); }
      say(req, 'success', `Booking ${b.number} moved to the Trash.`);
      res.redirect(`${BASE}/bookings`);
    });
    router.post('/bookings/:id/restore', need('hotel-bookings', 'delete'), async (req, res) => {
      const b = await svc.restoreBooking(Number(req.params.id), req.user);
      back(res, b, `Booking ${b.number} restored.`, req);
    });

    // ── Inventory ──
    // ── Inventory overview: next 30 days per room type (sold, held, allotted, out of order, available), alerts, pickup ──
    const overview = async (req, hotels, from, days) => {
      const to = addDays(from, days);
      const W = ctx.manager.get('woocommerce')?.ctx;
      const waiting = W?.stock ? await W.stock.waitingMap('hotel-room') : new Map();
      const lowRooms = Number(ctx.manager.getConfig?.('woocommerce')?.lowRooms) || 2;
      const ids = hotels.map((h) => h.id);
      const rooms = ids.length ? await models.RoomType.findAll({ where: { hotelId: ids, active: true }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const rIds = rooms.map((r) => r.id);
      const [booked, daysMap, allotted] = rIds.length ? await Promise.all([svc.bookedMap(rIds, from, to), svc.dayMap(rIds, from, to), svc.allottedMap(rIds, from, to)]) : [new Map(), new Map(), new Map()];
      // Unpaid online bookings hold rooms until they expire; pickup = room-nights booked in the last 7 days.
      const heldMap = new Map(); const pickup = new Map();
      const live = rIds.length ? await models.HotelBookingRoom.findAll({ where: { roomTypeId: rIds, active: true, checkIn: { [Op.lt]: to }, checkOut: { [Op.gt]: from } } }) : [];
      const bIds = [...new Set(live.map((r) => r.bookingId))];
      const bookings = new Map((bIds.length ? await models.HotelBooking.findAll({ where: { id: bIds }, attributes: ['id', 'status', 'createdAt'] }) : []).map((b) => [b.id, b]));
      const weekAgo = new Date(Date.now() - 7 * 86_400_000);
      for (const r of live) {
        const b = bookings.get(r.bookingId);
        for (let d = r.checkIn < from ? from : r.checkIn; d < r.checkOut && d < to; d = addDays(d, 1)) {
          const k = `${r.roomTypeId}|${d}`;
          if (b?.status === 'pending') heldMap.set(k, (heldMap.get(k) || 0) + 1);
          if (b && new Date(b.createdAt) >= weekAgo) pickup.set(k, (pickup.get(k) || 0) + 1);
        }
      }
      const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
      const tot = { sellable: 0, sold: 0, held: 0, allotted: 0, ooo: 0, available: 0, pickup: 0, waiting: 0, overbooked: 0, soldOut: 0, low: 0 };
      const alerts = [];
      const rows = rooms.map((rt) => {
        const cells = dates.map((d) => {
          const k = `${rt.id}|${d}`; const day = daysMap.get(k);
          const sell = svc.sellableOn(rt, day); const sold = booked.get(k) || 0; const al = allotted.get(k) || 0; const ooo = day?.outOfOrder || 0;
          const avail = Math.max(0, sell - sold - al); const over = Math.max(0, sold + al - sell);
          const st = over ? 'overbooked' : day?.closed ? 'closed' : avail === 0 ? 'sold-out' : avail <= lowRooms ? 'low' : 'open';
          const w = waiting.get(`hotel-room:${rt.id}|${d}`) || 0;
          tot.sellable += sell; tot.sold += sold; tot.held += heldMap.get(k) || 0; tot.allotted += al; tot.ooo += ooo; tot.available += avail; tot.pickup += pickup.get(k) || 0; tot.waiting += w;
          if (st === 'overbooked') tot.overbooked += 1; if (st === 'sold-out') tot.soldOut += 1; if (st === 'low') tot.low += 1;
          if (['overbooked', 'sold-out', 'low'].includes(st) && alerts.length < 60) alerts.push({ hotel: hotels.find((h) => h.id === rt.hotelId)?.name, room: rt.name, date: d, st, avail, over, waiting: w });
          return { date: d, sell, sold, held: heldMap.get(k) || 0, allotted: al, ooo, avail, over, st, occ: sell ? Math.round((sold / sell) * 100) : 0, waiting: w };
        });
        return { rt, hotel: hotels.find((h) => h.id === rt.hotelId), cells };
      });
      tot.occupancy = tot.sellable ? Math.round((tot.sold / tot.sellable) * 1000) / 10 : 0;
      return { rows, dates, tot, alerts, lowRooms, from, days };
    };
    router.get('/calendar', need('hotel-availability', 'read'), async (req, res) => {
      if (req.query.tab === 'overview') {
        const hotels = await hotelOptions(req);
        const hotelId = Number(req.query.hotel) || null;
        const from = validDate(req.query.from) ? req.query.from : svc.today();
        const days = [7, 14, 30, 60].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
        const ov = await overview(req, hotelId ? hotels.filter((h) => h.id === hotelId) : hotels, from, days);
        const wcfg = ctx.manager.getConfig?.('woocommerce') || {};
        return res.render(ctx.view('inventory-overview'), { title: 'Hotel inventory', roomPrices: (await svc.tablePrices([...new Map(ov.rows.filter((x) => x.hotel).map((x) => [x.hotel.id, x.hotel])).values()])).rooms, hotels, hotelId, ov, alertEmail: wcfg.stockAlertEmail || '', offerHours: wcfg.waitlistOfferHours || 24 });
      }
      const hotels = await hotelOptions(req);
      const hotelId = Number(req.query.hotel) || hotels[0]?.id || null;
      const from = validDate(req.query.from) ? req.query.from : svc.today();
      const days = [7, 14, 21, 31].includes(Number(req.query.days)) ? Number(req.query.days) : 14;
      const cal = hotelId ? await svc.calendar(hotelId, from, days) : null;
      res.render(ctx.view('calendar'), { title: 'Inventory', hotels, hotelId, cal, from, days, errors: {}, form: {} });
    });
    router.post('/calendar/bulk', need('hotel-availability', 'update'), async (req, res) => {
      const hotelId = Number(req.body.hotelId);
      try {
        const r = await svc.bulkUpdate(hotelId, req.body, req.user);
        say(req, 'success', `Updated ${r.dates} date${r.dates === 1 ? '' : 's'} for ${r.rooms} room type${r.rooms === 1 ? '' : 's'}.`);
      } catch (err) {
        const e = errorsOf(err);
        if (!e) throw err;
        const hotels = await hotelOptions(req);
        const from = validDate(req.body.from) ? req.body.from : svc.today();
        return res.status(422).render(ctx.view('calendar'), { title: 'Inventory', hotels, hotelId, cal: await svc.calendar(hotelId, from, 14), from, days: 14, errors: e, form: req.body });
      }
      res.redirect(`${BASE}/calendar?hotel=${hotelId}&from=${validDate(req.body.from) ? req.body.from : ''}`);
    });

    router.post('/calendar/reset', need('hotel-availability', 'delete'), async (req, res) => {
      const hotelId = Number(req.body.hotelId);
      try {
        const r = await svc.resetCalendar(hotelId, req.body, req.user);
        say(req, 'success', r.reset ? `${r.reset} date change${r.reset === 1 ? '' : 's'} removed — those dates use the standard rates again.` : 'Those dates already use the standard rates.');
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        say(req, 'error', Object.values(err.details?.errors || {})[0] || err.message);
      }
      res.redirect(`${BASE}/calendar?hotel=${hotelId}${validDate(req.body.from) ? `&from=${req.body.from}` : ''}`);
    });

    // ── Festival prices & time offers (for all hotels, chosen hotels or one hotel) ──
    const pricingPage = async (req, res) => {
      const hotels = await hotelOptions(req);
      const hotelId = Number(req.query.hotel) || null; // empty = every rule
      const kind = req.query.kind === 'offer' ? 'offer' : 'festival';
      const all = await svc.pricing.rulesFor(hotelId, { propertyUid: res.locals.hotelKind || null }); // Hotels or Homestays & Villas (switch on the page)
      const rules = all.filter((r) => r.kind === kind).sort((a, b) => String(kind === 'festival' ? b.stayFrom : b.saleFrom).localeCompare(String(kind === 'festival' ? a.stayFrom : a.saleFrom)));
      const counts = { festival: all.filter((r) => r.kind === 'festival').length, offer: all.filter((r) => r.kind === 'offer').length };
      const rooms = await models.RoomType.findAll({ paranoid: false, attributes: ['id', 'name', 'hotelId'] });
      const plans = await models.RatePlan.findAll({ attributes: ['id', 'name', 'hotelId'] });
      const sold = await svc.pricing.soldByOffer(rules.filter((r) => r.kind === 'offer').flatMap((r) => (r.slots || []).map((_, i) => `${r.id}:${i}`)));
      res.render(ctx.view('pricing'), { title: 'Festival prices & offers', hotels, hotelId, kind, rules, kindOfRule: (r) => PROPERTY_KINDS[r.propertyUid] || PROPERTY_KINDS[HOTEL_UID], counts, rooms, plans, sold, status: svc.ruleStatus, hotelsOf: svc.pricing.hotelsOf, FESTIVAL_MODES, OFFER_MODES });
    };
    router.get('/pricing', need('hotel-pricing', 'read'), pricingPage);
    const ruleForm = async (res, { hotelId = null, rule = null, kind, values = null, errors = {}, back = '' }) => {
      // Hotels or Homestays & Villas: a rule belongs to one kind (new rules: the kind chosen with the switch, else Hotels).
      const ruleUid = rule?.propertyUid || values?.propertyUid || res.locals.hotelKind || HOTEL_UID;
      const hotels = (await hotelOptions({ hotelScope: res.req.accessScope })).filter((h) => (h.entryUid || HOTEL_UID) === ruleUid);
      const rooms = await models.RoomType.findAll({ order: [['hotelId', 'ASC'], ['sortOrder', 'ASC'], ['id', 'ASC']] });
      const plans = await models.RatePlan.findAll({ order: [['hotelId', 'ASC'], ['sortOrder', 'ASC'], ['id', 'ASC']] });
      const t = svc.today();
      const start = hotelId && hotels.some((h) => h.id === hotelId) ? { hotelScope: 'chosen', hotelIds: [hotelId] } : { hotelScope: 'all', hotelIds: [] };
      const v = values || (rule ? { ...rule.get({ plain: true }), hotelIds: svc.pricing.hotelsOf(rule), hotelScope: svc.pricing.hotelsOf(rule).length ? 'chosen' : 'all' } : kind === 'offer'
        ? { ...start, kind, saleFrom: t, saleTo: t, minNights: 1, active: true, slots: [{ from: '10:00', to: '12:00', mode: 'fixed', value: '' }, { from: '18:00', to: '20:00', mode: 'percent_off', value: '' }] }
        : { ...start, kind, mode: 'increase_percent', active: true, priority: 0, weekdays: [] });
      res.render(ctx.view('pricing-form'), { title: rule ? rule.name : kind === 'offer' ? 'New time offer' : 'New festival price', hotels, ruleUid, ruleKindLabel: PROPERTY_KINDS[ruleUid].plural, rule, kind: rule?.kind || kind, v, errors, rooms, plans, back, FESTIVAL_MODES, OFFER_MODES, canSave: rule ? res.locals.hp.pricing.update : res.locals.hp.pricing.create });
    };
    const arr = (x) => [].concat(x ?? []).filter((y) => y !== '');
    const ruleBody = (b) => ({
      ...b, hotelScope: b.hotelScope === 'chosen' ? 'chosen' : 'all', hotelIds: b.hotelScope === 'chosen' ? arr(b.hotelIds) : [],
      roomTypeIds: arr(b.roomTypeIds), ratePlanIds: arr(b.ratePlanIds), roomCategories: arr(b.roomCategories), mealPlans: arr(b.mealPlans), weekdays: arr(b.weekdays), active: b.active === 'on',
    });
    // Back to the list the user came from (a hotel filter or all rules)
    const listUrl = (kind, back) => `${BASE}/pricing?kind=${kind}${Number(back) ? `&hotel=${Number(back)}` : ''}`;
    router.get('/pricing/new', need('hotel-pricing', 'create'), async (req, res) => ruleForm(res, { hotelId: Number(req.query.hotel) || null, back: req.query.hotel || '', kind: req.query.kind === 'offer' ? 'offer' : 'festival' }));
    router.post('/pricing', need('hotel-pricing', 'create'), async (req, res) => {
      try {
        const r = await svc.pricing.saveRule(null, ruleBody(req.body), req.user);
        const n = svc.pricing.hotelsOf(r).length;
        const kl = PROPERTY_KINDS[r.propertyUid]?.plural.toLowerCase() || 'hotels';
        say(req, 'success', `${r.name} saved — applies to ${n ? `${n} of the ${kl}` : `all ${kl}`}.`);
        return res.redirect(listUrl(r.kind, req.body.back));
      } catch (err) { const e = errorsOf(err); if (!e) throw err; return ruleForm(res.status(422), { kind: req.body.kind, values: ruleBody(req.body), errors: e, back: req.body.back }); }
    });
    const loadRule = async (req) => { const r = await models.HotelPriceRule.findByPk(Number(req.params.rid) || 0); if (!r) throw notFound('Price rule'); return r; };
    router.get('/pricing/:rid', need('hotel-pricing', 'read'), async (req, res) => { const r = await loadRule(req); return ruleForm(res, { rule: r, kind: r.kind, back: req.query.back || '' }); });
    router.post('/pricing/:rid', need('hotel-pricing', 'update'), async (req, res) => {
      const r = await loadRule(req);
      try { await svc.pricing.saveRule(r.id, ruleBody(req.body), req.user); } catch (err) { const e = errorsOf(err); if (!e) throw err; return ruleForm(res.status(422), { rule: r, kind: r.kind, values: { ...r.get({ plain: true }), ...ruleBody(req.body) }, errors: e, back: req.body.back }); }
      say(req, 'success', 'Saved.');
      res.redirect(listUrl(r.kind, req.body.back));
    });
    router.post('/pricing/:rid/toggle', need('hotel-pricing', 'update'), async (req, res) => {
      const r = await loadRule(req);
      const plain = r.get({ plain: true });
      const h = svc.pricing.hotelsOf(r);
      try {
        await svc.pricing.saveRule(r.id, { ...plain, hotelScope: h.length ? 'chosen' : 'all', hotelIds: h, active: !r.active }, req.user);
        say(req, 'success', `${r.name} ${r.active ? 'switched off' : 'switched on'}.`);
      } catch (err) { if (!(err instanceof ValidationError)) throw err; say(req, 'error', Object.values(err.details?.errors || {})[0] || err.message); }
      res.redirect(listUrl(r.kind, req.body.back));
    });
    router.post('/pricing/:rid/duplicate', need('hotel-pricing', 'create'), async (req, res) => {
      const r = await loadRule(req);
      const copy = await models.HotelPriceRule.create({ ...r.get({ plain: true }), id: undefined, name: `${r.name} (copy)`.slice(0, 120), active: false, createdById: req.user.id, createdAt: undefined, updatedAt: undefined });
      await svc.audit({ action: `${r.kind}.create`, user: req.user, entityType: 'hotel-price-rule', entityId: copy.id, entityLabel: copy.name, meta: { copyOf: r.id } });
      say(req, 'success', 'Copied (switched off) — change the dates, times or hotels, then switch it on.');
      res.redirect(`${BASE}/pricing/${copy.id}${Number(req.body.back) ? `?back=${Number(req.body.back)}` : ''}`);
    });
    router.post('/pricing/:rid/delete', need('hotel-pricing', 'delete'), async (req, res) => {
      const r = await loadRule(req);
      await svc.pricing.deleteRule(r.id, req.user);
      say(req, 'success', `${r.name} deleted. Bookings already made keep their price.`);
      res.redirect(listUrl(r.kind, req.body.back));
    });

    // ── Hotels ──
    router.get('/hotels', need('hotel-properties', 'read'), async (req, res) => {
      const trash = req.query.status === 'trash';
      const where = {};
      if (req.hotelScope) where.id = { [Op.in]: scopeIds(req) };
      if (HOTEL_STATUSES[req.query.status]) where.status = req.query.status;
      if (trash) where.deletedAt = { [Op.ne]: null };
      const q = String(req.query.q || '').trim().slice(0, 100);
      if (q) where[Op.or] = [{ name: { [Op.like]: `%${q}%` } }, { city: { [Op.like]: `%${q}%` } }];
      if (Number(req.query.stars)) where.starRating = Number(req.query.stars);
      const hotels = await models.Hotel.findAll({ where, order: [['name', 'ASC']], paranoid: !trash });
      const rooms = hotels.length ? await models.RoomType.findAll({ where: { hotelId: hotels.map((h) => h.id) } }) : [];
      const plans = rooms.length ? await models.RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id), active: true } }) : [];
      const stats = new Map(hotels.map((h) => {
        const rs = rooms.filter((r) => r.hotelId === h.id && r.active);
        const prices = plans.filter((p) => rs.some((r) => r.id === p.roomTypeId)).map((p) => Number(p.baseRate)).filter((p) => p > 0);
        return [h.id, { roomTypes: rs.length, rooms: rs.reduce((t, r) => t + r.totalRooms, 0), from: prices.length ? Math.min(...prices) : null }];
      }));
      const cats = new Map((await svc.categories()).map((c) => [c.id, c]));
      const locs = new Map((await models.HotelLocation.findAll()).map((l) => [l.id, l]));
      const trashCount = await models.Hotel.count({ where: { deletedAt: { [Op.ne]: null } }, paranoid: false });
      const images = await svc.imageMap(hotels.map((h) => h.coverImageId));
      const prices = (await svc.tablePrices(hotels)).hotels;
      res.render(ctx.view('hotels'), { title: 'Hotels', prices, PROPERTY_KINDS, kindOf, hotels, stats, cats, locs, images, trash, trashCount, q, query: req.query });
    });
    const contentUrl = (h) => (h?.entryId ? `/admin/content/${kindOf(h).uid}/${h.entryId}` : `/admin/content/${kindOf(h).uid}/new`);
    /** Hotel overview: details come from the Hotel content type; rooms, rates and booking status from here. */
    router.get('/hotels/new', need('hotel-properties', 'read'), (req, res) => res.redirect(`/admin/content/${PROPERTY_KINDS[req.query.type] ? req.query.type : HOTEL_UID}/new`));
    router.get('/hotels/:id', need('hotel-properties', 'read'), async (req, res) => {
      const hotel = await svc.getHotel(req.params.id, { trashed: true });
      const rooms = await models.RoomType.findAll({ where: { hotelId: hotel.id }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
      const plans = rooms.length ? await models.RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const images = await svc.imageMap([hotel.coverImageId]);
      const cats = new Map((await svc.categories()).map((c) => [c.id, c]));
      const loc = hotel.locationId ? await models.HotelLocation.findByPk(hotel.locationId) : null;
      const upcoming = await models.HotelBooking.count({ where: { hotelId: hotel.id, status: { [Op.in]: ['pending', 'confirmed', 'checked_in'] }, checkOut: { [Op.gte]: svc.today() } } });
      res.render(ctx.view('hotel-form'), {
        title: hotel.name, hotel, rooms, plans, planPrices: (await svc.tablePrices([hotel])).plans, images, cats, loc, upcoming, contentUrl: contentUrl(hotel),
        canEditDetails: await permissionService.can(req.user, 'update', kindOf(hotel).uid), canCreateEntry: await permissionService.can(req.user, 'create', kindOf(hotel).uid), canReadEntry: await permissionService.can(req.user, 'read', kindOf(hotel).uid),
      });
    });
    /** Open or temporarily close a published hotel for new bookings. */
    router.post('/hotels/:id/booking', need('hotel-properties', 'update'), async (req, res) => {
      const hotel = await svc.getHotel(req.params.id);
      const open = req.body.open === '1';
      if (hotel.status === 'draft') { say(req, 'error', 'Publish the hotel in Content Manager first.'); return res.redirect(`${BASE}/hotels/${hotel.id}`); }
      if (open && !(await models.RoomType.count({ where: { hotelId: hotel.id, active: true } }))) { say(req, 'error', 'Add an active room type before opening the hotel for booking.'); return res.redirect(`${BASE}/hotels/${hotel.id}`); }
      const before = hotel.status;
      await hotel.update({ status: open ? 'published' : 'closed' });
      await svc.audit({ action: 'hotel.booking', user: req.user, entityType: 'hotel', entityId: hotel.id, entityLabel: hotel.name, before: { status: before }, after: { status: hotel.status } });
      say(req, 'success', open ? `${hotel.name} is open for booking.` : `${hotel.name} is closed for new bookings (existing bookings are kept).`);
      res.redirect(req.body.back === 'editor' && hotel.entryId ? contentUrl(hotel) : `${BASE}/hotels/${hotel.id}`);
    });

    // Room types & rate plans
    /** Forms on the Hotel edit page (tab "Rooms & rates") send back=editor → return there. */
    const editorBack = (req, hotel, anchor = 'rooms') => (req.body?.back === 'editor' && hotel.entryId ? `${contentUrl(hotel)}#${anchor}` : null);
    const roomForm = async (res, hotel, { room = null, values = null, errors = {}, planErrors = {}, planValues = null, back = '' } = {}) => {
      const plans = room ? await models.RatePlan.findAll({ where: { roomTypeId: room.id }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const v = values || (room ? room.get({ plain: true }) : { bedType: 'double', beds: 1, baseOccupancy: 2, maxAdults: 2, maxChildren: 1, maxOccupancy: 3, totalRooms: 1, extraAdultPrice: 0, extraChildPrice: 0, category: 'deluxe', active: true });
      const images = await svc.imageMap((Array.isArray(v.imageIds) ? v.imageIds : String(v.imageIds || '').split(',')).map(Number).filter(Boolean));
      res.render(ctx.view('room-form'), { title: room ? room.name : 'New room type', hotel, room, v, errors, plans, planErrors, planValues, images, canSave: room ? res.locals.hp.properties.update : res.locals.hp.properties.create, back: back === 'editor' ? 'editor' : '', editorUrl: hotel.entryId ? contentUrl(hotel) : null });
    };
    const roomBody = (b) => ({ ...b, amenities: [].concat(b.amenities || []), active: b.active === 'on', smoking: b.smoking === 'on' });

    // ── Room options: the lists behind room types (categories, beds, views, meal plans, amenities) ──
    const optionsPage = async (res, { errors = {}, values = null } = {}) => res.render(ctx.view('room-options'), {
      title: 'Room options', lists: ROOM_OPTION_LISTS, values: values || svc.roomOptions(), usage: await svc.roomOptionUsage(), errors,
    });
    router.get('/room-options', need('hotel-properties', 'read'), async (req, res) => optionsPage(res));
    router.post('/room-options', need('hotel-properties', 'update'), async (req, res) => {
      try { await svc.saveRoomOptions(req.body, req.user); } catch (err) { const e = errorsOf(err); if (!e) throw err; return optionsPage(res.status(422), { errors: e, values: req.body.opt || null }); }
      say(req, 'success', 'Room options saved.');
      res.redirect(`${BASE}/room-options`);
    });
    router.get('/hotels/:id/rooms/new', need('hotel-properties', 'create'), async (req, res) => roomForm(res, await svc.getHotel(req.params.id), { back: req.query.back }));
    router.post('/hotels/:id/rooms', need('hotel-properties', 'create'), async (req, res) => {
      const hotel = await svc.getHotel(req.params.id);
      try {
        const r = await svc.saveRoomType(hotel.id, null, roomBody(req.body), req.user);
        say(req, 'success', `${r.name} added with a “Room only” rate. Add weekend / date prices and more rate plans below.`);
        res.redirect(editorBack(req, hotel, `room-${r.id}`) || `${BASE}/hotels/${hotel.id}/rooms/${r.id}#rates-${r.id}`);
      } catch (err) { const e = errorsOf(err); if (!e) throw err; return roomForm(res.status(422), hotel, { values: roomBody(req.body), errors: e, back: req.body.back }); }
    });
    /**
     * Rooms & booking box in the hotel / homestay editor: quick edits saved at once —
     *   { rooms: [{ id, totalRooms, active }], plans: [{ id, roomTypeId, baseRate, weekendRate, active }] }
     * Each room / plan keeps every other setting (the same checks as its full form). Answers the new value of the
     * Rooms field, so the editor on the page shows it and its next Save keeps these changes.
     */
    router.post('/hotels/:id/quick-rooms', need('hotel-properties', 'update'), async (req, res) => {
      const hotel = await svc.getHotel(req.params.id);
      const why = await ctx.contentSync.rooms.restriction(req.user, hotel);
      if (why && why !== 'money') throw new HttpError(403, why);
      const body = req.body || {};
      const errors = {};
      let changed = 0;
      for (const r of [].concat(body.rooms || []).slice(0, 200)) {
        const row = await models.RoomType.findOne({ where: { id: Number(r?.id) || 0, hotelId: hotel.id } });
        if (!row) continue;
        const next = { ...row.get({ plain: true }), ...(r.totalRooms !== undefined ? { totalRooms: r.totalRooms } : {}), ...(r.active !== undefined ? { active: r.active === true || r.active === 'true' || r.active === 'on' } : {}) };
        if (String(next.totalRooms) === String(row.totalRooms) && Boolean(next.active) === Boolean(row.active)) continue;
        try { await svc.saveRoomType(hotel.id, row.id, next, req.user); changed += 1; } catch (err) { const e = errorsOf(err); if (!e) throw err; for (const [k, m] of Object.entries(e)) errors[`room.${row.id}.${k}`] = m; }
      }
      if (why !== 'money') {
        for (const p of [].concat(body.plans || []).slice(0, 500)) {
          const row = await models.RatePlan.findOne({ where: { id: Number(p?.id) || 0, hotelId: hotel.id } });
          if (!row) continue;
          const next = { ...row.get({ plain: true }), ...(p.baseRate !== undefined ? { baseRate: p.baseRate } : {}), ...(p.weekendRate !== undefined ? { weekendRate: p.weekendRate } : {}), ...(p.active !== undefined ? { active: p.active === true || p.active === 'true' || p.active === 'on' } : {}) };
          const same = (a, b) => (a === null || a === undefined || a === '' ? '' : Number(a).toFixed(2)) === (b === null || b === undefined || b === '' ? '' : Number(b).toFixed(2));
          if (same(next.baseRate, row.baseRate) && same(next.weekendRate, row.weekendRate) && Boolean(next.active) === Boolean(row.active)) continue;
          try { await svc.saveRatePlan(hotel.id, row.roomTypeId, row.id, next, req.user); changed += 1; } catch (err) { const e = errorsOf(err); if (!e) throw err; for (const [k, m] of Object.entries(e)) errors[`plan.${row.id}.${k}`] = m; }
        }
      }
      // The Rooms field as the editor loads it (photos as media records, not ids).
      const rooms = hotel.entryId && ctx.contentSync.rooms.enabled(hotel.entryUid || HOTEL_UID)
        ? (await ctx.entryService.findOne(hotel.entryUid || HOTEL_UID, hotel.entryId, { populate: '*' }, { includePrivate: true }))?.rooms ?? null
        : null;
      if (Object.keys(errors).length) return res.status(422).json({ data: null, error: { status: 422, name: 'ValidationError', message: `${changed ? `${changed} change${changed === 1 ? '' : 's'} saved; ` : ''}please fix the highlighted values.`, details: { errors } }, rooms });
      res.json({ ok: true, message: changed ? `${changed} room / rate change${changed === 1 ? '' : 's'} saved.` : 'Nothing changed.', rooms });
    });
    const loadRoom = async (req) => {
      const hotel = await svc.getHotel(req.params.id);
      const room = await models.RoomType.findOne({ where: { id: Number(req.params.rid) || 0, hotelId: hotel.id } });
      if (!room) throw notFound('Room type');
      return { hotel, room };
    };
    router.get('/hotels/:id/rooms/:rid', need('hotel-properties', 'read'), async (req, res) => { const { hotel, room } = await loadRoom(req); return roomForm(res, hotel, { room, back: req.query.back }); });
    router.post('/hotels/:id/rooms/:rid', need('hotel-properties', 'update'), async (req, res) => {
      const { hotel, room } = await loadRoom(req);
      try { await svc.saveRoomType(hotel.id, room.id, roomBody(req.body), req.user); } catch (err) { const e = errorsOf(err); if (!e) throw err; return roomForm(res.status(422), hotel, { room, values: { ...room.get({ plain: true }), ...roomBody(req.body) }, errors: e, back: req.body.back }); }
      say(req, 'success', 'Room type saved.');
      res.redirect(editorBack(req, hotel, `room-${room.id}`) || `${BASE}/hotels/${hotel.id}/rooms/${room.id}`);
    });
    router.post('/hotels/:id/rooms/:rid/trash', need('hotel-properties', 'delete'), async (req, res) => {
      const { hotel, room } = await loadRoom(req);
      try { await svc.trashRoomType(hotel.id, room.id, req.user); say(req, 'success', `${room.name} removed.`); } catch (err) { if (!(err instanceof HttpError)) throw err; say(req, 'error', err.message); return res.redirect(editorBack(req, hotel, `room-${room.id}`) || `${BASE}/hotels/${hotel.id}/rooms/${room.id}`); }
      res.redirect(editorBack(req, hotel) || `${BASE}/hotels/${hotel.id}#rooms`);
    });
    // Weekend price only when "Different weekend price" is on; special dates come as dpFrom[] / dpTo[] / dpPrice[] / dpLabel[].
    const planBody = (b) => {
      const out = { ...b, refundable: b.refundable === 'on', active: b.active === 'on', weekendDays: [].concat(b.weekendDays || []) };
      if (b.weekendOn !== undefined || b.dpFrom !== undefined || b.baseRate !== undefined) out.weekendRate = b.weekendOn === 'on' ? b.weekendRate : '';
      out.weekendOn = b.weekendOn === 'on';
      if (b.dpFrom !== undefined) {
        const col = (k) => [].concat(b[k] ?? []);
        const f = col('dpFrom'); const t = col('dpTo'); const pr = col('dpPrice'); const lb = col('dpLabel');
        out.datePrices = f.map((from, i) => ({ from, to: t[i], price: pr[i], label: lb[i] }));
      }
      return out;
    };
    router.post('/hotels/:id/rooms/:rid/rates', need('hotel-properties', 'update'), async (req, res) => {
      const { hotel, room } = await loadRoom(req);
      try { await svc.saveRatePlan(hotel.id, room.id, null, planBody(req.body), req.user); } catch (err) { const e = errorsOf(err); if (!e) throw err; return roomForm(res.status(422), hotel, { room, planErrors: { new: e }, planValues: { new: planBody(req.body) }, back: req.body.back }); }
      say(req, 'success', 'Rate plan added.');
      res.redirect(editorBack(req, hotel, `room-${room.id}`) || `${BASE}/hotels/${hotel.id}/rooms/${room.id}#rates-${room.id}`);
    });
    router.post('/hotels/:id/rooms/:rid/rates/:pid', need('hotel-properties', 'update'), async (req, res) => {
      const { hotel, room } = await loadRoom(req);
      const pid = Number(req.params.pid);
      try { await svc.saveRatePlan(hotel.id, room.id, pid, planBody(req.body), req.user); } catch (err) { const e = errorsOf(err); if (!e) throw err; return roomForm(res.status(422), hotel, { room, planErrors: { [pid]: e }, planValues: { [pid]: planBody(req.body) }, back: req.body.back }); }
      say(req, 'success', 'Rate plan saved.');
      res.redirect(editorBack(req, hotel, `rate-${pid}`) || `${BASE}/hotels/${hotel.id}/rooms/${room.id}#rate-${pid}`);
    });
    router.post('/hotels/:id/rooms/:rid/rates/:pid/delete', need('hotel-properties', 'update'), async (req, res) => {
      const { hotel, room } = await loadRoom(req);
      const r = await svc.deleteRatePlan(hotel.id, room.id, Number(req.params.pid), req.user);
      say(req, 'success', r.deactivated ? 'This rate has bookings, so it was switched off instead of deleted.' : 'Rate plan deleted.');
      res.redirect(editorBack(req, hotel, `room-${room.id}`) || `${BASE}/hotels/${hotel.id}/rooms/${room.id}#rates-${room.id}`);
    });

    // ── Categories & locations: now content types (Content Manager › Hotel Category / Hotel Location) ──
    // Old addresses → the Category / Location content types of the kind in use (Hotels or Homestays & Villas).
    const taxUid = (res, what) => (PROPERTY_KINDS[res.locals.hotelKind] || PROPERTY_KINDS[HOTEL_UID])[what];
    router.get('/categories', (req, res) => res.redirect(`/admin/content/${taxUid(res, req.query.tab === 'locations' ? 'locationUid' : 'categoryUid')}`));
    router.get('/locations', (req, res) => res.redirect(`/admin/content/${taxUid(res, 'locationUid')}`));

    // ── Reviews: one page for packages and hotels (WooCommerce → Reviews) ──
    router.get('/reviews', (req, res) => res.redirect(`/admin/plugins/woocommerce/reviews?for=hotels${req.query.status ? `&status=${encodeURIComponent(req.query.status)}` : ''}${Number(req.query.hotel) ? `&subject=hotel:${Number(req.query.hotel)}` : ''}`));

    // ── Reports ──
    router.get('/reports', need('hotel-reports', 'read'), async (req, res) => {
      const t = svc.today();
      const range = ['7d', '30d', 'month', 'next30', 'custom'].includes(req.query.range) ? req.query.range : '30d';
      let from = addDays(t, -29);
      let to = addDays(t, 1);
      if (range === '7d') from = addDays(t, -6);
      if (range === 'month') from = `${t.slice(0, 8)}01`;
      if (range === 'next30') { from = t; to = addDays(t, 30); }
      if (range === 'custom' && validDate(req.query.from) && validDate(req.query.to) && req.query.to >= req.query.from && nightsBetween(req.query.from, req.query.to) <= 366) { from = req.query.from; to = addDays(req.query.to, 1); }
      const hotelId = Number(req.query.hotel) || null;
      const r = await svc.report({ from, to, hotelId: hotelId || scopeIds(req) });
      res.render(ctx.view('reports'), { title: 'Hotel reports', r, range, from, to: addDays(to, -1), hotels: await hotelOptions(req), hotelId });
    });

    // ── Settings ──
    // One settings page per property type (?type=hotel-property | homestay-villa): Homestays & Villas keep their own values in config.kinds.
    const settingsKind = (req) => (PROPERTY_KINDS[req.body?.kind] ? req.body.kind : res0(req));
    const res0 = (req) => (req.res?.locals?.hotelKind === HOMESTAY_UID ? HOMESTAY_UID : 'hotel-property');
    const settingsPage = (res, skind, cfg, errors = {}) => res.render(ctx.view('settings'), {
      title: skind === HOMESTAY_UID ? 'Homestays & Villas settings' : 'Hotel settings', skind, cfg, errors,
      wcOn: Boolean(svc.wc()), wcPayments: svc.wc() ? svc.wc().enabledPayments().map((m) => m.title) : [],
    });
    router.get('/settings', need('hotel-settings', 'read'), async (req, res) => { const k = res0(req); return settingsPage(res, k, svc.cfgFor(k)); });
    router.post('/settings', need('hotel-settings', 'update'), async (req, res) => {
      const b = req.body;
      const before = ctx.config();
      const skind = settingsKind(req);
      const isHV = skind === HOMESTAY_UID;
      const cur = svc.cfgFor(skind); // the values shown on this page
      const errors = {};
      const num = (k, min, max) => { const n = Number(b[k]); if (!Number.isInteger(n) || n < min || n > max) { errors[k] = `${min} to ${max}.`; return cur[k]; } return n; };
      const slabs = [];
      const taxPosted = !isHV && b.slabRate0 !== undefined; // the GST card is hidden when WooCommerce → Taxes sets hotel tax
      for (let i = 0; i < 6 && taxPosted; i += 1) {
        const rate = b[`slabRate${i}`];
        if (rate === undefined || rate === '') continue;
        const upTo = b[`slabUpTo${i}`] === '' || b[`slabUpTo${i}`] === undefined ? null : Number(b[`slabUpTo${i}`]);
        if (!Number.isFinite(Number(rate)) || Number(rate) < 0 || Number(rate) > 40) errors.taxSlabs = 'Tax rates must be between 0 and 40%.';
        if (upTo !== null && (!Number.isFinite(upTo) || upTo <= 0)) errors.taxSlabs = 'Enter the “up to” amount per night, or leave the last one empty.';
        slabs.push({ upTo, rate: Number(rate) });
      }
      if (taxPosted && (!slabs.length || slabs.filter((s) => s.upTo === null).length !== 1)) errors.taxSlabs = errors.taxSlabs || 'Keep exactly one slab without an “up to” amount (the highest).';
      const emails = String(b.notifyEmails || '').split(/[\s,;]+/).filter(Boolean);
      if (emails.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e))) errors.notifyEmails = 'Enter valid email addresses separated by commas.';
      if (b.manageBookingUrl && !/^https?:\/\/\S+$/.test(b.manageBookingUrl)) errors.manageBookingUrl = 'Enter a full URL (https://…).';
      const prefix = String(b.bookingPrefix || '').trim();
      if (!/^[A-Za-z0-9-]{1,10}$/.test(prefix)) errors.bookingPrefix = 'Letters, numbers and - only (max 10).';
      const next = {
        ...before,
        bookingPrefix: prefix, holdMinutes: num('holdMinutes', 5, 1440), offlineHoldHours: num('offlineHoldHours', 1, 168), maxNights: num('maxNights', 1, 365),
        maxRoomsPerBooking: num('maxRoomsPerBooking', 1, 50), bookingWindowDays: num('bookingWindowDays', 30, 730), childFreeAge: num('childFreeAge', 0, 17),
        payModes: { online: b.payModeOnline === 'on', part: b.payModePart === 'on', hotel: b.payModeHotel === 'on' }, partPercent: num('partPercent', 1, 99),
        payLaterOnline: b.payLaterOnline === 'on',
        autoConfirm: b.autoConfirm === 'on', payAtHotel: b.payModeHotel === 'on', payAtHotelTitle: String(b.payAtHotelTitle || 'Pay at the hotel').trim().slice(0, 80),
        requirePhone: b.requirePhone === 'on', ...(taxPosted ? { taxEnabled: b.taxEnabled === 'on', pricesIncludeTax: b.pricesIncludeTax === 'on', taxSlabs: slabs.sort((x, y) => (x.upTo ?? Infinity) - (y.upTo ?? Infinity)) } : {}),
        sendEmails: b.sendEmails === 'on', notifyEmails: emails.join(', '), manageBookingUrl: String(b.manageBookingUrl || '').trim(), autoApproveReviews: b.autoApproveReviews === 'on',
      };
      // The other property type may not use the same booking number prefix.
      const otherPrefix = svc.cfgFor(isHV ? 'hotel-property' : HOMESTAY_UID).bookingPrefix;
      if (!errors.bookingPrefix && prefix === otherPrefix && (isHV || before.kinds?.[HOMESTAY_UID]?.bookingPrefix)) errors.bookingPrefix = `Use a different prefix from ${isHV ? 'hotels' : 'homestays & villas'} (${otherPrefix}).`;
      if (b.cancelSlabs) {
        const r = readSlabs(b.cancelSlabs, 'cancelSlabs');
        if (Object.keys(r.errors).length) errors.cancelSlabs = Object.values(r.errors)[0];
        else next.cancellation = { slabs: r.slabs, guestCanCancel: b.guestCanCancel === 'on' };
      }
      if (Object.keys(errors).length) return settingsPage(res.status(422), skind, next, errors);
      let saved = next;
      if (isHV) {
        // Homestays & Villas: only their own settings change (GST is on the Taxes page).
        const own = {};
        for (const k of svc.KIND_SETTINGS) if (next[k] !== undefined) own[k] = next[k];
        saved = { ...before, kinds: { ...(before.kinds || {}), [HOMESTAY_UID]: own } };
      }
      await ctx.setConfig(saved);
      await svc.audit({ action: 'settings', category: 'settings', user: req.user, entityType: 'hotel', entityLabel: isHV ? 'Homestays & Villas settings' : 'Hotel settings', before, after: saved });
      say(req, 'success', `${isHV ? 'Homestays & Villas' : 'Hotel'} settings saved.`);
      res.redirect(`${BASE}/settings?type=${skind}`);
    });
  },

  // ── Public API: /api/hotels ──────────────────────────────────────────────────
  apiRoutes(router, ctx) {
    const origins = config.security.corsOrigins;
    router.use(cors({
      origin(origin, cb) { if (!origin || origins.includes('*') || origins.includes(origin)) return cb(null, true); return cb(null, false); },
      methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'x-api-secret', 'Accept-Version', 'Idempotency-Key'], exposedHeaders: ['Idempotency-Key', 'Idempotent-Replayed', 'X-API-Endpoint', 'Retry-After'], maxAge: 600,
    }));
    router.use(apiHeaders);
    router.use((req, res, next) => (svc ? next() : next(new HttpError(503, 'Hotel is starting…'))));
    router.use(apiLimiter);
    router.use(apiAuthenticate);

    router.get('/meta', async (req, res) => {
      // Categories & locations of Hotels and of Homestays & Villas (?propertyType=hotel | homestay-villa → only that kind).
      const typeOf = (row) => PROPERTY_KINDS[kindOfTaxonomy(row.entryUid) || 'hotel-property'].key;
      const want = req.query.propertyType ? String(req.query.propertyType).split(',').map(uidForKind).filter(Boolean).map((u) => PROPERTY_KINDS[u].key) : null;
      const keep = (row) => !want || want.includes(typeOf(row));
      const levels = taxonomyTree.parseLevels(req.query.level); // ?level=1 → main categories and countries only
      const onLevel = (n) => !levels || levels.has(n);
      const allCats = await svc.categories();
      const parents = await svc.categoryParents(allCats); // nested categories: parentId → the category one level up
      const catLevel = (id) => { let n = 1; let p = parents.get(id); while (p && n < 50) { n += 1; p = parents.get(p); } return n; };
      const cats = allCats.filter((c) => keep(c) && onLevel(catLevel(c.id)));
      // The slug of the content entry (what editors see); the engine may have added "-1" to keep hotel and homestay slugs apart. Search accepts both.
      const slugs = await svc.taxonomySlugs(Object.values(PROPERTY_KINDS).flatMap((k) => [k.categoryUid, k.locationUid]));
      const slugOf = (row, fallbackUid) => (row.entryId && slugs.get(`${row.entryUid || fallbackUid}:${row.entryId}`)) || row.slug;
      const tree = (await svc.locationTree()).filter(({ row, depth }) => keep(row) && onLevel(depth + 1));
      res.json({
        data: {
          currency: svc.currency(), pricesIncludeTax: Boolean(svc.taxCfg().inclusive), childFreeAge: ctx.config().childFreeAge, maxNights: ctx.config().maxNights, maxRooms: ctx.config().maxRoomsPerBooking,
          propertyTypes: Object.values(PROPERTY_KINDS).map((k) => ({ key: k.key, label: k.label, plural: k.plural })),
          categories: cats.map((c) => ({ id: c.id, name: c.name, slug: slugOf(c, 'hotel-category'), kind: c.kind, parentId: parents.get(c.id) ?? null, level: catLevel(c.id), propertyType: typeOf(c) })),
          locations: tree.map(({ row, depth }) => ({ id: row.id, name: row.name, slug: slugOf(row, 'hotel-location'), kind: row.kind, parentId: row.parentId, level: depth + 1, depth, path: row.fullPath, propertyType: typeOf(row) })),
          amenities: { hotel: HOTEL_AMENITIES, room: ROOM_AMENITIES }, mealPlans: MEAL_PLANS, roomCategories: ROOM_CATEGORIES, bedTypes: BED_TYPES, roomViews: ROOM_VIEWS, starRatings: [1, 2, 3, 4, 5],
          // Coupons: send { coupon: 'CODE' } with POST /quote and /bookings — errors.coupon explains why a code does not apply.
          coupons: { enabled: Boolean(svc.wc()), types: COUPON_TYPES },
        },
      });
    });
    router.get('/', async (req, res) => res.json(await svc.search(req.query)));
    router.post('/quote', async (req, res) => {
      const q = await svc.quote(req.body || {});
      res.json({ data: { ...svc.quoteJson(q), paymentMethods: q.ok ? svc.paymentMethods({ payNow: q.payNow, hotel: q.hotel }) : [] } });
    });
    // The same booking sent twice at the same moment (double-tap / retry): the second gets 409 instead of a second booking.
    const booking = new Set();
    router.post('/bookings', async (req, res, next) => {
      const sig = createHash('sha256').update(`${req.get('authorization') || ''}|${JSON.stringify(req.body || {})}`).digest('hex');
      if (booking.has(sig)) { res.set('Retry-After', '2'); throw new HttpError(409, 'This booking is already being made. Please wait a moment.'); }
      booking.add(sig);
      try { await bookNow(req, res, next); } finally { booking.delete(sig); }
    });
    const bookNow = async (req, res) => {
      // Signed-in customer (Bearer access token): the booking is theirs, and { wallet: { amount } } uses their own wallet.
      const linkedId = req.apiAuth?.kind === 'customer' ? req.customer?.wcCustomerId || null : null;
      const body = { ...(req.body || {}) };
      const W = svc.wc();
      if (linkedId && body.wallet && !body.wallet.key && W?.wallet) body.wallet = { ...body.wallet, key: (await W.wallet.walletOf(linkedId)).walletKey };
      const { booking: made, payment } = await svc.createBooking(body, { source: body.source === 'app' ? 'app' : 'website', ip: clientIp(req), customerId: linkedId });
      res.status(201).json({ data: { booking: await svc.publicBooking(made), payment } });
    };
    router.get('/bookings/:key', async (req, res) => {
      const b = await ctx.models.HotelBooking.findOne({ where: { bookingKey: String(req.params.key).slice(0, 64) } });
      if (!b) throw notFound('Booking');
      res.json({ data: await svc.publicBooking(b) });
    });
    router.post('/bookings/:key/razorpay/verify', async (req, res) => {
      const b = await svc.verifyRazorpay({ ...req.body, bookingKey: req.params.key });
      res.json({ data: await svc.publicBooking(b) });
    });
    // Invoice (PDF) — the secret booking key is required.
    router.get('/bookings/:key/invoice', async (req, res) => {
      const b = await ctx.models.HotelBooking.findOne({ where: { bookingKey: String(req.params.key).slice(0, 64) } });
      if (!b) throw notFound('Booking');
      const W = svc.wc();
      if (!W?.invoices) throw notFound('Invoice');
      if (W.invoices.settings(svc.invoiceArea(b.hotelId)).customerCanDownload === false) throw new HttpError(403, 'Invoices can be downloaded from our office. Please contact us.');
      W.sendPdf(res, await svc.invoice(b), { inline: ['1', 'true'].includes(String(req.query.inline)) });
    });
    // Pay the rest of a booking online later (Razorpay): { amount? } — the whole balance when no amount is sent.
    router.post('/bookings/:key/pay', authLimiter, async (req, res) => {
      const b = await ctx.models.HotelBooking.findOne({ where: { bookingKey: String(req.params.key).slice(0, 64) } });
      if (!b) throw notFound('Booking');
      const payment = await svc.startBalancePayment(b, { amount: req.body?.amount });
      res.json({ data: { payment, booking: await svc.publicBooking(b) } });
    });
    router.post('/bookings/:key/cancel', async (req, res) => {
      const b = await ctx.models.HotelBooking.findOne({ where: { bookingKey: String(req.params.key).slice(0, 64) } });
      if (!b) throw notFound('Booking');
      const p = svc.cancellationPreview(b);
      if (!p.canCancel) throw new HttpError(409, svc.wc()?.messages?.text('hotel.cancelNotOnline') || 'This booking can no longer be cancelled online. Please contact us.');
      if (req.body?.confirm !== true && req.body?.confirm !== 'true') return res.json({ data: { preview: p, message: 'Send { "confirm": true } to cancel.' } });
      await svc.setStatus(b, 'cancelled', { note: 'Cancelled by the guest online.', reason: String(req.body?.reason || '').slice(0, 300) || 'guest' });
      res.json({ data: await svc.publicBooking(b) });
    });
    router.post('/bookings/:key/review', async (req, res) => {
      const r = await svc.submitReview(req.params.key, req.body || {});
      res.status(201).json({ data: { id: r.id, status: r.status, message: r.status === 'approved' ? 'Thank you for your review!' : 'Thank you! Your review will appear after a quick check.' } });
    });
    // Hotel by id or slug: /api/hotels/3 or /api/hotels/pine-view-resort
    router.get('/:idOrSlug', async (req, res) => res.json({ data: await svc.hotelDetail(req.params.idOrSlug, req.query) }));
    router.get('/:idOrSlug/availability', async (req, res) => {
      if (!validDate(req.query.checkIn) || !validDate(req.query.checkOut)) throw new ValidationError({ checkIn: 'Give checkIn and checkOut (YYYY-MM-DD).' }, 'Dates are required.');
      const d = await svc.hotelDetail(req.params.idOrSlug, req.query);
      res.json({ data: { hotel: { id: d.id, slug: d.slug, name: d.name }, dates: d.dates, rooms: d.rooms.map((r) => ({ id: r.id, name: r.name, roomsLeft: r.roomsLeft, occupancy: r.occupancy, offers: r.offers })) } });
    });
    /** Festival prices and sale offers (with today's time slots) for banners and countdowns. */
    router.get('/:idOrSlug/offers', async (req, res) => {
      const h = await svc.hotelBySlug(req.params.idOrSlug);
      const t = svc.today();
      const rules = (await svc.pricing.loadRules(h.id))
        .filter((r) => (r.kind === 'festival' ? r.stayTo >= t : r.saleTo >= t));
      const sold = await svc.pricing.soldByOffer(rules.filter((r) => r.kind === 'offer').flatMap((r) => (r.slots || []).map((_, i) => `${r.id}:${i}`)));
      const now = new Date();
      res.json({
        data: rules.map((r) => {
          const st = svc.ruleStatus(r, now);
          const base = { id: r.id, kind: r.kind, name: r.name, badge: r.badge, allHotels: !svc.pricing.hotelsOf(r).length, roomTypeIds: r.roomTypeIds || [], ratePlanIds: r.ratePlanIds || [], roomCategories: r.roomCategories || [], mealPlans: r.mealPlans || [], status: st.key };
          if (r.kind === 'festival') return { ...base, stayFrom: r.stayFrom, stayTo: r.stayTo, weekdays: r.weekdays || [], change: { mode: r.mode, value: Number(r.value) } };
          return {
            ...base, saleFrom: r.saleFrom, saleTo: r.saleTo, stayFrom: r.stayFrom, stayTo: r.stayTo, minNights: r.minNights,
            slots: (r.slots || []).map((sl, i) => ({ from: sl.from, to: sl.to, mode: sl.mode, value: sl.value, label: sl.label, roomsLeft: sl.maxRooms ? Math.max(0, sl.maxRooms - (sold.get(`${r.id}:${i}`) || 0)) : null, liveNow: st.key === 'live' && st.slot?.from === sl.from })),
          };
        }),
        meta: { now: now.toISOString(), timezone: process.env.APP_TIMEZONE || process.env.TZ || null },
      });
    });
    // Waitlist for a sold-out stay: { roomTypeId, checkIn, checkOut, rooms, name, phone, email }
    router.post('/waitlist', async (req, res) => {
      const b = req.body || {};
      const W2 = ctx.manager.get('woocommerce')?.ctx;
      if (!W2?.stock) throw new HttpError(503, 'Waitlist is not available.');
      const rt = await models.RoomType.findByPk(Number(b.roomTypeId) || 0);
      const h = rt ? await models.Hotel.findByPk(rt.hotelId) : null;
      if (!rt || !rt.active || !h || h.status !== 'published') throw new ValidationError({ roomTypeId: 'Choose a room type of an open hotel.' });
      const w = await W2.stock.joinWaitlist({ ...b, type: 'hotel-room', id: rt.id, date: b.checkIn, dateTo: b.checkOut, quantity: b.rooms ?? b.quantity }, { source: b.source === 'app' ? 'app' : 'website' });
      res.status(201).json({ data: { id: w.id, status: w.status, message: 'You are on the waitlist. We will contact you as soon as a room frees up.' } });
    });
    router.get('/:idOrSlug/reviews', async (req, res) => {
      const h = await svc.hotelBySlug(req.params.idOrSlug);
      const page = Math.max(1, Number(req.query.page) || 1);
      // Common reviews (WooCommerce → Reviews): ?page=&perPage=&sort=newest|highest|lowest
      const out = await svc.wc().reviews.publicList('hotel', h.id, { page, perPage: req.query.perPage || 20, sort: req.query.sort });
      res.json({ data: out.data.map((r) => ({ ...r, date: r.createdAt })), meta: { ...out.meta, rating: h.ratingCount ? { average: Number(h.ratingAvg), count: h.ratingCount } : null } });
    });
  },
};
