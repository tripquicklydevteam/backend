/**
 * Hotel sections in Import / Export.
 *   Bookings, Hotels, Room types, Reviews → export
 *   Rates & availability (per room type & date) → export + import (like a channel-manager upload)
 *   Categories, Locations → export + import
 */
import { Op } from 'sequelize';
import dataTransferService from '../../services/dataTransferService.js';
import { ValidationError, forbidden } from '../../services/errors.js';
import { BOOKING_STATUSES, PAYMENT_STATUSES, SOURCES, MEAL_PLANS, LOCATION_KINDS, CATEGORY_KINDS, HOTEL_STATUSES, ROOM_CATEGORIES } from './catalog.js';
import { validDate, addDays, nightsBetween } from './service.js';

const cols = (pairs) => pairs.map(([key, label]) => ({ key, label: label || key }));
const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const yes = (v) => ['true', '1', 'yes', 'y', 'on'].includes(String(v ?? '').toLowerCase().trim()) || v === true || v === 1;

export function registerHotelDatasets({ ctx, models, svc }) {
  const { permissionService } = ctx;
  const enabled = () => ctx.enabled();
  const can = (subject, action) => (user) => permissionService.can(user, action, subject);
  const group = 'Hotel';
  const BASE = '/admin/plugins/hotel';
  const hotelNames = async () => new Map((await models.Hotel.findAll({ paranoid: false, attributes: ['id', 'name'] })).map((h) => [h.id, h.name]));

  // Bookings
  const BOOK = cols([['number', 'Booking'], ['created', 'Booked on'], ['hotel', 'Hotel'], ['check_in', 'Check-in'], ['check_out', 'Check-out'], ['nights', 'Nights'], ['rooms', 'Rooms'], ['room_types', 'Room types'],
    ['adults', 'Adults'], ['children', 'Children'], ['status', 'Status'], ['payment_status', 'Payment'], ['guest', 'Guest'], ['email', 'Email'], ['phone', 'Phone'], ['source', 'Source'],
    ['subtotal', 'Subtotal'], ['discount', 'Discount'], ['tax', 'Tax'], ['total', 'Total'], ['paid', 'Paid'], ['refunded', 'Refunded'], ['balance', 'Balance'], ['cancellation_fee', 'Cancellation fee'],
    ['payment_method', 'Payment method'], ['coupon', 'Coupon'], ['room_numbers', 'Room numbers'], ['special_requests', 'Special requests']]);
  dataTransferService.register({
    key: 'hotel-bookings', label: 'Hotel bookings', group, url: `${BASE}/bookings`, enabled,
    description: 'Reservations with stay dates, rooms, guests, totals and payments (the list’s filters are kept). Export only.',
    canExport: can('hotel-bookings', 'read'), canImport: async () => false,
    columns: () => BOOK,
    pdfColumns: () => ['number', 'hotel', 'check_in', 'check_out', 'rooms', 'guest', 'status', 'payment_status', 'total', 'balance'].map((k) => BOOK.find((c) => c.key === k)),
    async rows({ query = {}, limit }) {
      const where = {};
      const trash = query.status === 'trash';
      if (BOOKING_STATUSES[query.status]) where.status = query.status;
      if (query.status === 'upcoming') { where.status = { [Op.in]: ['pending', 'confirmed'] }; where.checkIn = { [Op.gte]: svc.today() }; }
      if (trash) where.deletedAt = { [Op.ne]: null };
      if (Number(query.hotel)) where.hotelId = Number(query.hotel);
      if (SOURCES[query.source]) where.source = query.source;
      if (PAYMENT_STATUSES[query.payment]) where.paymentStatus = query.payment;
      const s = String(query.q || '').trim().slice(0, 100);
      if (s) where[Op.or] = [{ number: { [Op.like]: `%${s}%` } }, { customerName: { [Op.like]: `%${s}%` } }, { customerEmail: { [Op.like]: `%${s.toLowerCase()}%` } }, { customerPhone: { [Op.like]: `%${s}%` } }];
      if (validDate(query.from) || validDate(query.to)) {
        if (query.by === 'created') where.createdAt = { ...(validDate(query.from) ? { [Op.gte]: new Date(`${query.from}T00:00:00`) } : {}), ...(validDate(query.to) ? { [Op.lt]: new Date(`${addDays(query.to, 1)}T00:00:00`) } : {}) };
        else { if (validDate(query.to)) where.checkIn = { ...(where.checkIn || {}), [Op.lte]: query.to }; if (validDate(query.from)) where.checkOut = { [Op.gt]: query.from }; }
      }
      const rows = await models.HotelBooking.findAll({ where, order: [[query.sort === 'checkin' ? 'checkIn' : 'createdAt', query.sort === 'checkin' ? 'ASC' : 'DESC']], limit, paranoid: !trash });
      const rooms = rows.length ? await models.HotelBookingRoom.findAll({ where: { bookingId: rows.map((b) => b.id) } }) : [];
      return rows.map((b) => {
        const rs = rooms.filter((r) => r.bookingId === b.id);
        const n = (v) => Number(v || 0);
        return {
          number: b.number, created: b.createdAt, hotel: b.hotelName, check_in: b.checkIn, check_out: b.checkOut, nights: b.nights, rooms: b.roomsCount,
          room_types: rs.map((r) => `${r.roomTypeName} (${r.mealPlan})`).join('; '), adults: b.adults, children: b.children, status: BOOKING_STATUSES[b.status], payment_status: PAYMENT_STATUSES[b.paymentStatus],
          guest: b.customerName, email: b.customerEmail, phone: b.customerPhone, source: SOURCES[b.source] || b.source,
          subtotal: n(b.subtotal), discount: n(b.discountTotal), tax: n(b.taxTotal), total: n(b.total), paid: n(b.amountPaid), refunded: n(b.refundedTotal),
          balance: b.status === 'cancelled' || b.status === 'no_show' ? Math.max(0, n(b.cancellationFee) - n(b.amountPaid) + n(b.refundedTotal)) : Math.max(0, Math.round((n(b.total) - n(b.amountPaid)) * 100) / 100),
          cancellation_fee: b.cancellationFee === null ? null : n(b.cancellationFee), payment_method: b.paymentMethodTitle, coupon: b.couponCode,
          room_numbers: rs.map((r) => r.roomNumber).filter(Boolean).join(', '), special_requests: b.specialRequests,
        };
      });
    },
  });

  // Hotels
  const HOT = cols([['id'], ['name'], ['status'], ['star_rating'], ['categories'], ['location'], ['address'], ['city'], ['state'], ['postcode'], ['phone'], ['email'], ['room_types'], ['rooms'], ['from_price'], ['rating'], ['reviews'], ['check_in_time'], ['check_out_time'], ['gstin']]);
  dataTransferService.register({
    key: 'hotels', label: 'Hotels', group, url: `${BASE}/hotels`, enabled,
    description: 'Hotels with star rating, categories, location, rooms and starting price. Export only (edit hotels on their page).',
    canExport: can('hotel-properties', 'read'), canImport: async () => false,
    columns: () => HOT,
    pdfColumns: () => ['name', 'status', 'star_rating', 'categories', 'city', 'room_types', 'rooms', 'from_price', 'rating'].map((k) => HOT.find((c) => c.key === k)),
    async rows({ limit }) {
      const hotels = await models.Hotel.findAll({ order: [['name', 'ASC']], limit });
      const cats = new Map((await models.HotelCategory.findAll()).map((c) => [c.id, c.name]));
      const locs = new Map((await models.HotelLocation.findAll()).map((l) => [l.id, l.fullPath || l.name]));
      const rooms = hotels.length ? await models.RoomType.findAll({ where: { hotelId: hotels.map((h) => h.id), active: true } }) : [];
      const plans = rooms.length ? await models.RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id), active: true } }) : [];
      return hotels.map((h) => {
        const rs = rooms.filter((r) => r.hotelId === h.id);
        const prices = plans.filter((p) => rs.some((r) => r.id === p.roomTypeId)).map((p) => Number(p.baseRate)).filter((p) => p > 0);
        return {
          id: h.id, name: h.name, status: HOTEL_STATUSES[h.status], star_rating: h.starRating, categories: (h.categoryIds || []).map((id) => cats.get(id)).filter(Boolean).join(', '),
          location: locs.get(h.locationId) || '', address: h.address, city: h.city, state: h.state, postcode: h.postcode, phone: h.phone, email: h.email,
          room_types: rs.length, rooms: rs.reduce((t, r) => t + r.totalRooms, 0), from_price: prices.length ? Math.min(...prices) : null,
          rating: h.ratingCount ? Number(h.ratingAvg) : null, reviews: h.ratingCount, check_in_time: h.checkInTime, check_out_time: h.checkOutTime, gstin: h.gstin,
        };
      });
    },
  });

  // Room types & rate plans
  const RT = cols([['hotel'], ['room_type_id'], ['room_type'], ['category'], ['total_rooms'], ['max_adults'], ['max_children'], ['max_occupancy'], ['rate_plan_id'], ['rate_plan'], ['meal_plan'], ['base_rate'], ['weekend_rate'], ['refundable'], ['free_cancel_days'], ['payment'], ['min_stay'], ['active']]);
  dataTransferService.register({
    key: 'hotel-room-types', label: 'Room types & rate plans', group, url: `${BASE}/hotels`, enabled,
    description: 'Every room type with its rate plans and base prices (IDs used by the rates import). Export only.',
    canExport: can('hotel-properties', 'read'), canImport: async () => false,
    columns: () => RT,
    async rows({ limit }) {
      const names = await hotelNames();
      const rooms = await models.RoomType.findAll({ order: [['hotelId', 'ASC'], ['sortOrder', 'ASC'], ['id', 'ASC']] });
      const plans = rooms.length ? await models.RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const out = [];
      for (const r of rooms) {
        const base = { hotel: names.get(r.hotelId), room_type_id: r.id, room_type: r.name, category: ROOM_CATEGORIES[r.category] || r.category, total_rooms: r.totalRooms, max_adults: r.maxAdults, max_children: r.maxChildren, max_occupancy: r.maxOccupancy };
        const ps = plans.filter((p) => p.roomTypeId === r.id);
        if (!ps.length) out.push({ ...base, active: r.active });
        for (const p of ps) out.push({ ...base, rate_plan_id: p.id, rate_plan: p.name, meal_plan: MEAL_PLANS[p.mealPlan], base_rate: Number(p.baseRate), weekend_rate: p.weekendRate === null ? null : Number(p.weekendRate), refundable: p.refundable, free_cancel_days: p.refundable ? p.freeCancelDays : 0, payment: p.payment, min_stay: p.minStay, active: r.active && p.active });
      }
      return out.slice(0, limit);
    },
  });

  // Rates & availability calendar (export + import)
  const CAL = cols([['date'], ['hotel_id'], ['hotel'], ['room_type_id'], ['room_type'], ['rate_plan_id'], ['rate_plan'], ['price'], ['rooms'], ['booked'], ['closed'], ['min_stay'], ['closed_to_arrival'], ['closed_to_departure']]);
  dataTransferService.register({
    key: 'hotel-rates', label: 'Rates & availability', group, url: `${BASE}/calendar`, enabled,
    description: 'Price per rate plan and rooms to sell for every date (next 60 days, or ?from&to&hotel). Import to update many dates at once.',
    canExport: can('hotel-availability', 'read'), canImport: can('hotel-availability', 'update'),
    columns: () => CAL,
    pdfColumns: () => ['date', 'hotel', 'room_type', 'rate_plan', 'price', 'rooms', 'booked', 'closed', 'min_stay'].map((k) => CAL.find((c) => c.key === k)),
    async rows({ query = {}, limit }) {
      const from = validDate(query.from) ? query.from : svc.today();
      const to = validDate(query.to) && query.to >= from ? addDays(query.to, 1) : addDays(from, Math.min(366, Number(query.days) || 60));
      const hotels = await models.Hotel.findAll({ where: Number(query.hotel) ? { id: Number(query.hotel) } : {}, order: [['name', 'ASC']] });
      const out = [];
      for (const h of hotels) {
        const cal = await svc.calendar(h.id, from, Math.min(366, nightsBetween(from, to)));
        for (const row of cal.rows) {
          for (const c of row.cells) {
            const base = { date: c.date, hotel_id: h.id, hotel: h.name, room_type_id: row.room.id, room_type: row.room.name, rooms: c.total, booked: c.booked, closed: c.closed, min_stay: c.minStay, closed_to_arrival: c.cta, closed_to_departure: c.ctd };
            if (!row.plans.length) out.push(base);
            row.plans.forEach((p, i) => out.push({ ...base, rate_plan_id: p.id, rate_plan: p.name, price: c.prices[i]?.price ?? null }));
            if (out.length >= limit) return out;
          }
        }
      }
      return out;
    },
    import: {
      modes: ['update'],
      matchFields: [],
      notes: [
        'Each row: date + room_type_id. Add rate_plan_id + price to set that night’s price; rooms to set rooms to sell; closed = yes to stop selling.',
        'Leave a cell empty to keep it. hotel, room_type, rate_plan and booked are for reading only.',
        'Tip: export first (Room types & rate plans gives all IDs), change prices in Excel, import back.',
      ],
      async prepare(c) {
        c.rooms = new Map((await models.RoomType.findAll()).map((r) => [r.id, r]));
        c.plans = new Map((await models.RatePlan.findAll()).map((p) => [p.id, p]));
        c.rules = await models.HotelPriceRule.findAll({ where: { active: true }, order: [['priority', 'DESC'], ['id', 'DESC']] });
        c.today = svc.today();
      },
      async plan(record, c) {
        const errors = {};
        const date = String(record.date || '').slice(0, 10);
        if (!validDate(date)) errors.date = 'Use YYYY-MM-DD.';
        else if (date < c.today) errors.date = 'Past dates cannot be changed.';
        const room = c.rooms.get(Number(record.room_type_id));
        if (!room) errors.room_type_id = 'Unknown room type ID.';
        if (Object.keys(errors).length) throw new ValidationError(errors);
        const change = {};
        let planId = null;
        let price;
        if (!blank(record.price)) {
          const plan = c.plans.get(Number(record.rate_plan_id));
          if (!plan || plan.roomTypeId !== room.id) errors.rate_plan_id = 'Give the rate_plan_id of this room type to set a price.';
          const p = Number(record.price);
          if (!Number.isFinite(p) || p < 0 || p > 1e7) errors.price = 'Enter a valid price.';
          planId = plan?.id;
          price = p.toFixed(2);
        }
        if (!blank(record.rooms)) {
          const n = Number(record.rooms);
          if (!Number.isInteger(n) || n < 0 || n > 5000) errors.rooms = 'Whole number, 0 or more.';
          else change.rooms = n;
        }
        if (!blank(record.closed)) change.closed = yes(record.closed);
        if (!blank(record.min_stay)) { const n = Number(record.min_stay); if (!Number.isInteger(n) || n < 1 || n > 90) errors.min_stay = '1 to 90.'; else change.minStay = n; }
        if (!blank(record.closed_to_arrival)) change.closedToArrival = yes(record.closed_to_arrival);
        if (!blank(record.closed_to_departure)) change.closedToDeparture = yes(record.closed_to_departure);
        if (change.rooms !== undefined && !errors.rooms) {
          const booked = (await svc.bookedMap([room.id], date, addDays(date, 1))).get(`${room.id}|${date}`) || 0;
          if (booked > change.rooms) errors.rooms = `${booked} rooms are already booked on ${date}.`;
        }
        if (Object.keys(errors).length) throw new ValidationError(errors);
        const existing = await models.RoomDay.findOne({ where: { roomTypeId: room.id, date } });
        const effective = planId ? (svc.nightRate(c.plans.get(planId), existing, date, c.rules.filter((r) => svc.pricing.appliesToHotel(r, room.hotelId)), room) / 100).toFixed(2) : null;
        const priceSame = !planId || effective === price;
        if (priceSame) planId = null; // nothing to override
        const same = priceSame
          && Object.entries(change).every(([k, v]) => (existing ? existing[k] === v : (k === 'rooms' ? v === room.totalRooms : k === 'minStay' ? false : v === false)));
        const label = `${room.name} · ${date}`;
        if (same && (planId || Object.keys(change).length)) return { action: 'skip', label, reason: 'Nothing to change.' };
        if (!planId && !Object.keys(change).length) return { action: 'skip', label, reason: 'No price or availability in this row.' };
        return { action: 'update', id: room.id, label, room, date, planId, price, change, matchValue: `${room.id}|${date}|${planId || ''}` };
      },
      async save(p, c) {
        const row = await models.RoomDay.findOne({ where: { roomTypeId: p.room.id, date: p.date } });
        const rates = { ...(row?.rates || {}) };
        if (p.planId) rates[p.planId] = p.price;
        if (row) { row.set({ ...p.change, rates }); row.changed('rates', true); await row.save(); } else await models.RoomDay.create({ roomTypeId: p.room.id, hotelId: p.room.hotelId, date: p.date, ...p.change, rates: Object.keys(rates).length ? rates : null });
        if (!c.audited) { c.audited = true; await svc.audit({ action: 'calendar.import', user: c.user, entityType: 'hotel', entityLabel: 'Rates & availability import' }); }
        return { id: p.room.id, label: p.label };
      },
    },
  });

  // Festival prices & time offers
  dataTransferService.register({
    key: 'hotel-price-rules', label: 'Festival prices & offers', group, url: `${BASE}/pricing`, enabled,
    description: 'Festival / season prices and time-slot sale offers of every hotel. Export only.',
    canExport: can('hotel-pricing', 'read'), canImport: async () => false,
    columns: () => cols([['hotel'], ['kind'], ['name'], ['badge'], ['active'], ['stay_from'], ['stay_to'], ['weekdays'], ['price_change'], ['sale_from'], ['sale_to'], ['time_slots'], ['min_nights'], ['room_types'], ['room_categories'], ['rate_plans'], ['meal_plans']]),
    async rows({ limit }) {
      const names = await hotelNames();
      const rooms = new Map((await models.RoomType.findAll({ paranoid: false })).map((r) => [r.id, r.name]));
      const plans = new Map((await models.RatePlan.findAll()).map((p) => [p.id, p.name]));
      const rows = await models.HotelPriceRule.findAll({ order: [['kind', 'ASC'], ['id', 'ASC']], limit });
      const W = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return rows.map((r) => ({
        hotel: svc.pricing.hotelsOf(r).length ? svc.pricing.hotelsOf(r).map((id) => names.get(id) || `#${id}`).join(', ') : 'All hotels', kind: r.kind === 'offer' ? 'Time offer' : 'Festival price', name: r.name, badge: r.badge, active: r.active,
        stay_from: r.stayFrom, stay_to: r.stayTo, weekdays: (r.weekdays || []).map((d) => W[d]).join(', '),
        price_change: r.kind === 'festival' ? `${r.mode} ${Number(r.value)}` : null, sale_from: r.saleFrom, sale_to: r.saleTo,
        time_slots: (r.slots || []).map((sl) => `${sl.from}-${sl.to} ${sl.mode} ${sl.value}${sl.maxRooms ? ` (max ${sl.maxRooms})` : ''}`).join('; '), min_nights: r.minNights,
        room_types: (r.roomTypeIds || []).map((id) => rooms.get(id)).filter(Boolean).join(', ') || 'All', rate_plans: (r.ratePlanIds || []).map((id) => plans.get(id)).filter(Boolean).join(', ') || 'All',
        room_categories: (r.roomCategories || []).join(', ') || 'All', meal_plans: (r.mealPlans || []).join(', ') || 'All',
      }));
    },
  });

  // Categories
  dataTransferService.register({
    key: 'hotel-categories', label: 'Hotel categories', group, url: `${BASE}/categories`, enabled,
    description: 'Hotel classes, property types and themes. Import adds or updates them by name.',
    canExport: can('hotel-catalog', 'read'), canImport: async (u) => (await permissionService.can(u, 'create', 'hotel-catalog')) || (await permissionService.can(u, 'update', 'hotel-catalog')),
    columns: () => cols([['id'], ['name'], ['kind'], ['description'], ['sort_order']]),
    async rows() { return (await svc.categories()).map((c) => ({ id: c.id, name: c.name, kind: c.kind, description: c.description, sort_order: c.sortOrder })); },
    import: {
      modes: ['create', 'update', 'upsert'], matchFields: [{ key: 'name', label: 'Name' }, { key: 'id', label: 'ID' }], defaultMatch: 'name',
      notes: [`kind: ${Object.keys(CATEGORY_KINDS).join(', ')}.`],
      async plan(record, c) {
        const all = await models.HotelCategory.findAll();
        const v = c.match === 'id' ? Number(record.id) : String(record.name || '').trim().toLowerCase();
        const row = c.mode === 'create' || blank(c.match === 'id' ? record.id : record.name) ? null : all.find((x) => (c.match === 'id' ? x.id === v : x.name.toLowerCase() === v)) || null;
        if (!row && c.mode === 'update') throw new ValidationError({ [c.match]: 'No category matches.' });
        const action = row ? 'update' : 'create';
        if (!(await permissionService.can(c.user, action, 'hotel-catalog'))) throw forbidden(`You cannot ${action} categories.`);
        const body = { name: record.name ?? row?.name, kind: record.kind ?? row?.kind, description: record.description ?? row?.description, sortOrder: record.sort_order ?? row?.sortOrder };
        if (!blank(record.kind) && !CATEGORY_KINDS[record.kind]) throw new ValidationError({ kind: `Use ${Object.keys(CATEGORY_KINDS).join(', ')}.` });
        if (!body.name) throw new ValidationError({ name: 'Name is required.' });
        const dup = all.find((x) => x.name.toLowerCase() === String(body.name).trim().toLowerCase() && x.id !== row?.id);
        if (dup) throw new ValidationError({ name: 'A category with this name exists.' });
        if (row && row.name === body.name && row.kind === body.kind && (row.description || null) === (body.description || null) && Number(row.sortOrder) === Number(body.sortOrder || 0)) return { action: 'skip', label: row.name, reason: 'Nothing to change.' };
        return { action, id: row?.id ?? null, label: body.name, body, matchValue: v };
      },
      async save(p) { const r = await svc.saveCategory(p.id, p.body); return { id: r.id, label: r.name }; },
    },
  });

  // Locations
  dataTransferService.register({
    key: 'hotel-locations', label: 'Hotel locations', group, url: `${BASE}/categories?tab=locations`, enabled,
    description: 'Location tree (country › state › city › area). Import adds or updates locations by slug; parent = parent slug.',
    canExport: can('hotel-catalog', 'read'), canImport: async (u) => (await permissionService.can(u, 'create', 'hotel-catalog')) || (await permissionService.can(u, 'update', 'hotel-catalog')),
    columns: () => cols([['id'], ['name'], ['slug'], ['kind'], ['parent'], ['path'], ['sort_order']]),
    async rows() {
      const tree = await svc.locationTree();
      const byId = new Map(tree.map(({ row }) => [row.id, row]));
      return tree.map(({ row }) => ({ id: row.id, name: row.name, slug: row.slug, kind: row.kind, parent: row.parentId ? byId.get(row.parentId)?.slug : null, path: row.fullPath, sort_order: row.sortOrder }));
    },
    import: {
      modes: ['create', 'update', 'upsert'], matchFields: [{ key: 'slug', label: 'Slug' }, { key: 'id', label: 'ID' }], defaultMatch: 'slug',
      notes: [`kind: ${Object.keys(LOCATION_KINDS).join(', ')}. parent = the parent's slug (put parents above their children in the file). path is for reading only.`],
      async plan(record, c) {
        const v = c.match === 'id' ? Number(record.id) : String(record.slug || '').trim();
        const row = c.mode === 'create' || blank(v) ? null : await models.HotelLocation.findOne({ where: c.match === 'id' ? { id: v } : { slug: v } });
        if (!row && c.mode === 'update') throw new ValidationError({ [c.match]: 'No location matches.' });
        const action = row ? 'update' : 'create';
        if (!(await permissionService.can(c.user, action, 'hotel-catalog'))) throw forbidden(`You cannot ${action} locations.`);
        if (!blank(record.kind) && !LOCATION_KINDS[record.kind]) throw new ValidationError({ kind: `Use ${Object.keys(LOCATION_KINDS).join(', ')}.` });
        let parentId = row?.parentId ?? null;
        if ('parent' in record) {
          if (blank(record.parent)) parentId = null;
          else {
            const parent = await models.HotelLocation.findOne({ where: { slug: String(record.parent).trim() } });
            const planned = (c.plannedSlugs || new Set()).has(String(record.parent).trim());
            if (!parent && !planned) throw new ValidationError({ parent: `No location with slug “${record.parent}” (parents must come first).` });
            parentId = parent?.id ?? `slug:${String(record.parent).trim()}`;
          }
        }
        const body = { name: record.name ?? row?.name, slug: record.slug ?? row?.slug, kind: record.kind ?? row?.kind, parentId, sortOrder: record.sort_order ?? row?.sortOrder };
        if (!body.name) throw new ValidationError({ name: 'Name is required.' });
        c.plannedSlugs = c.plannedSlugs || new Set();
        c.plannedSlugs.add(String(body.slug || '').trim() || String(body.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'));
        if (row && row.name === body.name && row.kind === body.kind && row.parentId === body.parentId && Number(row.sortOrder) === Number(body.sortOrder || 0) && (!record.slug || record.slug === row.slug)) return { action: 'skip', label: row.name, reason: 'Nothing to change.' };
        return { action, id: row?.id ?? null, label: body.name, body, matchValue: v || body.name };
      },
      async save(p) {
        const body = { ...p.body };
        if (typeof body.parentId === 'string' && body.parentId.startsWith('slug:')) body.parentId = (await models.HotelLocation.findOne({ where: { slug: body.parentId.slice(5) } }))?.id || null;
        const r = await svc.saveLocation(p.id, body);
        return { id: r.id, label: r.name };
      },
    },
  });

  // Reviews
  dataTransferService.register({
    key: 'hotel-reviews', label: 'Hotel reviews', group, url: `${BASE}/reviews`, enabled,
    description: 'Guest reviews with rating, text, status and your replies. Export only.',
    canExport: can('hotel-reviews', 'read'), canImport: async () => false,
    columns: () => cols([['date'], ['hotel'], ['name'], ['rating'], ['title'], ['review'], ['trip_type'], ['verified'], ['status'], ['reply']]),
    async rows({ limit }) {
      const names = await hotelNames();
      const rows = await models.HotelReview.findAll({ order: [['createdAt', 'DESC']], limit });
      return rows.map((r) => ({ date: r.createdAt, hotel: names.get(r.hotelId), name: r.name, rating: r.rating, title: r.title, review: r.body, trip_type: r.tripType, verified: r.verified, status: r.status, reply: r.reply }));
    },
  });

}
