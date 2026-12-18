/**
 * /api/:version/staff — back-office endpoints for the team's own tools (Bearer JWT of a team member).
 *
 * The guard has already checked the admin permission of each endpoint (Roles & Permissions, same as the
 * admin screens). Here the finer rules of those screens apply too:
 *   - assigned hotels / packages (Users → "Hotels & packages this user manages"),
 *   - Sensitive data: without "See prices…" every amount is null and meta.moneyHidden = true;
 *     without "See customer phone & email" phone numbers and emails are masked,
 *   - Users: only accounts below the caller's role level.
 */
import { Op } from 'sequelize';
import { User, Role } from '../../models/index.js';
import permissionService from '../../services/permissionService.js';
import mediaService from '../../services/mediaService.js';
import mediaController from '../../controllers/mediaController.js';
import { HttpError, ValidationError, forbidden, notFound } from '../../services/errors.js';
import { maskContactsDeep } from '../woocommerce/access.js';
import { orderWhere } from '../woocommerce/dataTransfer.js';
import { idOrNumber } from './account.js';

const MONEY_KEYS = new Set(['opening', 'credits', 'debits', 'closing', 'credit', 'debit', 'walletsTotal', 'remaining', 'byKind', 'kinds', 'subtotal', 'discountTotal', 'taxTotal', 'tcsTotal', 'total', 'refundedTotal', 'amountPaid', 'payNow', 'cancellationFee', 'amount', 'balance', 'spent', 'price', 'unitPrice', 'discount', 'tax', 'sum', 'earned', 'referrerReward', 'refereeReward', 'qualifyingAmount', 'minSpend', 'maxSpend', 'totals', 'payments', 'refunds', 'taxLines', 'nightly', 'schedule']);
/** Replace every amount with null (in place) for users without "See prices, revenue & payments". */
export function maskMoneyDeep(data, depth = 0) {
  if (!data || typeof data !== 'object' || depth > 6) return data;
  if (Array.isArray(data)) { data.forEach((x) => maskMoneyDeep(x, depth + 1)); return data; }
  for (const [k, v] of Object.entries(data)) {
    if (MONEY_KEYS.has(k)) data[k] = null;
    else if (v && typeof v === 'object' && !(v instanceof Date)) maskMoneyDeep(v, depth + 1);
  }
  return data;
}
/** One customer's wallet statement as JSON (rupees). Also used by My account. */
export function statementJson(r) {
  const rs = (minor) => Math.round(minor) / 100;
  return {
    customer: { id: r.customer.id, name: r.name, phone: r.customer.phone || null, email: r.customer.email || null },
    wallet: r.wallet ? { status: r.wallet.status, currency: r.wallet.currency, balance: rs(r.wallet.balance) } : null,
    opening: rs(r.opening), credits: rs(r.credits), debits: rs(r.debits), closing: rs(r.closing), entries: r.entries,
    lines: r.lines.map((l) => ({ id: l.id, at: l.at, type: l.type, kind: l.kind, label: l.label, details: l.reason || null, credit: rs(l.credit), debit: rs(l.debit), balance: rs(l.balance), reference: l.ref ? { kind: l.ref.kind, label: l.ref.label } : null, expiresAt: l.expiresAt || null })),
    kinds: r.kinds.map((x) => ({ type: x.type, kind: x.kind, label: x.label, count: x.count, amount: rs(x.amount) })),
  };
}
const plain = (r) => (r && typeof r.get === 'function' ? r.get({ plain: true }) : r);
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const pageOf = (q) => {
  const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(q.pageSize ?? q.perPage, 10) || 25));
  return { page, pageSize, offset: (page - 1) * pageSize };
};
const paged = (page, pageSize, total) => ({ pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } });
const like = (s) => ({ [Op.like]: `%${s}%` });
const qOf = (req) => String(req.query.q || '').trim().slice(0, 100);
const bodyOf = (req) => (req.body && typeof req.body === 'object' ? (req.body.data && typeof req.body.data === 'object' ? req.body.data : req.body) : {});

const ORDER_FIELDS = ['id', 'number', 'status', 'currency', 'subtotal', 'discountTotal', 'taxTotal', 'tcsTotal', 'total', 'amountPaid', 'refundedTotal', 'paymentMethod', 'paymentMethodTitle', 'paymentPlan', 'travelDate', 'customerId', 'customerName', 'customerEmail', 'customerPhone', 'createdVia', 'paidAt', 'completedAt', 'createdAt', 'updatedAt', 'deletedAt'];
const BOOKING_FIELDS = ['id', 'number', 'hotelId', 'hotelName', 'status', 'paymentStatus', 'paymentMethod', 'paymentMethodTitle', 'checkIn', 'checkOut', 'nights', 'roomsCount', 'adults', 'children', 'customerId', 'customerName', 'customerEmail', 'customerPhone', 'currency', 'subtotal', 'discountTotal', 'taxTotal', 'total', 'amountPaid', 'payNow', 'refundedTotal', 'couponCode', 'source', 'confirmedAt', 'checkedInAt', 'checkedOutAt', 'cancelledAt', 'createdAt', 'deletedAt'];
const ORDER_STATUS_RIGHT = { cancelled: 'cancel', refunded: 'refund' };
const BOOKING_STATUS_RIGHT = { checked_in: 'checkin', checked_out: 'checkin', no_show: 'checkin', cancelled: 'cancel' };
const CONTACT_STATUSES = ['new', 'read', 'replied', 'spam'];

export function staffRoutes(router, ctx) {
  const plugin = (name) => (ctx.manager?.isEnabled?.(name) ? ctx.manager.get(name)?.ctx || null : null);
  const need = (name, label) => { const c = plugin(name); if (!c) throw new HttpError(404, `${label} is switched off.`); return c; };

  // Every staff call: the signed-in team member is req.user (as on the admin screens), visibility is worked out once.
  router.use(async (req, res, next) => {
    req.user = req.apiAuth?.user || null;
    if (!req.user) return next(new HttpError(401, 'Sign in first.'));
    const wc = plugin('woocommerce');
    req.staffVis = wc?.access ? await wc.access.markVisibility(req.user) : { money: true, contact: true };
    req.staffScope = wc?.access ? await wc.access.scopeFor(req.user) : { hotels: null, packages: null };
    // Mask before sending — one place for every endpoint below.
    const json = res.json.bind(res);
    res.json = (body) => {
      if (body && typeof body === 'object') {
        if (!req.staffVis.contact) maskContactsDeep(body);
        if (!req.staffVis.money && body.data) {
          maskMoneyDeep(body.data);
          // Totals / sums in meta too — but not the pagination counts.
          const meta = { ...(body.meta || {}) };
          for (const k of Object.keys(meta)) if (k !== 'pagination') { const box = { [k]: meta[k] }; maskMoneyDeep(box); meta[k] = box[k]; }
          body.meta = { ...meta, moneyHidden: true };
        }
      }
      return json(body);
    };
    next();
  });
  const can = (req, action, subject) => permissionService.can(req.user, action, subject);

  // ── Package orders ──
  const orderInScope = async (req, wc, order) => {
    if (!req.staffScope.packages) return true;
    const items = await wc.models.WcOrderItem.findAll({ where: { orderId: order.id }, attributes: ['contentTypeUid', 'entryId'] });
    return items.some((i) => req.staffScope.packages.has(`${i.contentTypeUid}:${i.entryId}`));
  };
  const loadOrder = async (req, wc, { trashed = false } = {}) => {
    const order = await wc.models.WcOrder.findOne({ where: idOrNumber(req.params.idOrNumber), paranoid: !trashed });
    if (!order) throw notFound('Order');
    if (!(await orderInScope(req, wc, order))) throw forbidden('This order has none of your packages.');
    return order;
  };

  router.get('/orders', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const { where, trash } = orderWhere(req.query);
    const scopedIds = await wc.access.orderIdsFor(req.staffScope);
    if (scopedIds) where.id = { [Op.in]: scopedIds };
    const { page, pageSize, offset } = pageOf(req.query);
    const { rows, count } = await wc.models.WcOrder.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset, paranoid: !trash });
    res.json({ data: rows.map((o) => pick(plain(o), ORDER_FIELDS)), meta: paged(page, pageSize, count) });
  });

  router.get('/orders/:idOrNumber', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const order = await loadOrder(req, wc, { trashed: true });
    const [items, notes, payments] = await Promise.all([
      wc.models.WcOrderItem.findAll({ where: { orderId: order.id }, order: [['id', 'ASC']] }),
      wc.models.WcOrderNote.findAll({ where: { orderId: order.id }, order: [['id', 'ASC']] }),
      wc.models.WcPayment ? wc.models.WcPayment.findAll({ where: { orderId: order.id }, order: [['id', 'ASC']] }) : [],
    ]);
    const o = plain(order);
    res.json({
      data: {
        ...pick(o, ORDER_FIELDS), key: o.orderKey, billing: o.billing, travellers: o.travellers, customerNote: o.customerNote, coupons: o.couponLines || [], schedule: o.schedule, cancellation: o.cancellation, refunds: o.refunds || [],
        items: items.map((i) => pick(plain(i), ['id', 'contentTypeUid', 'entryId', 'name', 'sku', 'travelDate', 'quantity', 'unitPrice', 'subtotal', 'discount', 'tax', 'total', 'meta'])),
        payments: payments.map((p) => pick(plain(p), ['id', 'amount', 'method', 'status', 'kind', 'transactionId', 'receiptNo', 'createdAt'])),
        notes: notes.map((n) => ({ id: n.id, note: n.note, customer: n.isCustomerNote, author: n.author, at: n.createdAt })),
      },
    });
  });

  router.post('/orders/:idOrNumber/status', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const order = await loadOrder(req, wc);
    const b = bodyOf(req);
    const to = String(b.status || '');
    if (!to) throw new ValidationError({ status: 'Give the new status.' }, 'Give the new status.');
    const right = ORDER_STATUS_RIGHT[to];
    if (right && !(await can(req, right, 'wc-orders'))) throw forbidden(right === 'refund' ? 'You cannot refund orders.' : 'You cannot cancel orders.');
    if (to === 'cancelled' && wc.cancellation?.netPaid(order) > 0 && ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing'].includes(order.status)) {
      await wc.cancellation.cancel(order, { by: 'team', actor: req.user, reason: String(b.note || b.reason || '').slice(0, 300) });
    } else {
      await wc.service.setStatus(order, to, { actor: req.user, note: String(b.note || '').slice(0, 500), restock: b.restock !== false && b.restock !== 'false' });
    }
    res.json({ ok: true, data: { id: order.id, number: order.number, status: order.status } });
  });

  router.post('/orders/:idOrNumber/notes', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const order = await loadOrder(req, wc);
    const b = bodyOf(req);
    const note = String(b.note || '').trim().slice(0, 4000);
    if (!note) throw new ValidationError({ note: 'Write a note.' }, 'Write a note.');
    const customer = b.type === 'customer';
    await wc.service.addNote(order, note, { customer, author: req.user.email });
    await wc.service.audit?.({ action: customer ? 'order.customer-note' : 'order.note', user: req.user, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: { note: note.slice(0, 500) }, meta: { via: 'api' } });
    if (customer && order.customerEmail) {
      const { default: mailService } = await import('../../services/mailService.js');
      await mailService.send({ to: order.customerEmail, subject: `A note about your booking ${order.number}`, text: `Hi ${order.billing?.firstName || ''},\n\n${note}\n\n${wc.config?.().storeName || ''}` }).catch(() => {});
    }
    res.status(201).json({ ok: true, data: { orderId: order.id, customer } });
  });

  // ── Customers, coupons, wallets ──
  router.get('/customers', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const { page, pageSize } = pageOf(req.query);
    const out = await wc.service.customers({ q: qOf(req), page, pageSize });
    res.json({ data: (out.data || []).map((c) => pick(plain(c), ['id', 'name', 'firstName', 'lastName', 'email', 'phone', 'company', 'source', 'orders', 'spent', 'lastOrder', 'createdAt'])), meta: { pagination: out.pagination } });
  });
  router.get('/customers/:id', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const c = await wc.service.getCustomer(Number(req.params.id) || 0).catch(() => null);
    if (!c) throw notFound('Customer');
    res.json({ data: pick(plain(c), ['id', 'firstName', 'lastName', 'email', 'phone', 'phoneE164', 'whatsappSame', 'whatsapp', 'company', 'billing', 'notes', 'source', 'createdAt', 'updatedAt']) });
  });

  router.get('/coupons', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const { page, pageSize, offset } = pageOf(req.query);
    const q = qOf(req);
    const where = q ? { [Op.or]: [{ code: like(q.toUpperCase()) }, { code: like(q) }, { description: like(q) }] } : {};
    const { rows, count } = await wc.models.WcCoupon.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset });
    res.json({ data: rows.map((r) => pick(plain(r), ['id', 'code', 'description', 'discountType', 'amount', 'enabled', 'expiresAt', 'usageCount', 'usageLimit', 'appliesTo', 'createdAt'])), meta: paged(page, pageSize, count) });
  });
  // By id or code: /staff/coupons/3 or /staff/coupons/WELCOME10
  router.get('/coupons/:idOrCode', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const v = String(req.params.idOrCode);
    const c = await wc.models.WcCoupon.findOne({ where: /^\d+$/.test(v) ? { id: Number(v) } : { code: v.trim().toUpperCase().slice(0, 60) } });
    if (!c) throw notFound('Coupon');
    const o = plain(c); delete o.deletedById;
    res.json({ data: o });
  });

  router.get('/wallets', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const { page, pageSize } = pageOf(req.query);
    const out = await wc.wallet.listWallets({ q: qOf(req), page, perPage: pageSize });
    res.json({ data: out.list.map(({ w, c }) => ({ customerId: w.customerId, customer: c ? [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email : null, email: c?.email || null, phone: c?.phone || null, balance: Number(w.balance), status: w.status })), meta: { ...paged(page, pageSize, out.total), sum: out.sum / 100 } });
  });

  // ── Wallet balance sheet (all customers / one customer) ──
  const rs = (minor) => Math.round(minor) / 100;
  const periodJson = (p) => ({ period: p.period, label: p.label, from: p.from, to: p.to, timezone: p.timezone });
  const kindsJson = (k) => k.map((x) => ({ type: x.type, kind: x.kind, label: x.label, count: x.count, amount: rs(x.amount) }));
  router.get('/wallets/balance-sheet', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const r = await wc.walletSheet.allCustomers(req.query);
    const { page, pageSize, offset } = pageOf(req.query);
    res.json({
      data: r.rows.slice(offset, offset + pageSize).map((x) => ({
        customerId: x.customerId, name: x.name, phone: x.customer?.phone || null, email: x.customer?.email || null, walletStatus: x.walletStatus,
        opening: rs(x.opening), credits: rs(x.credits), debits: rs(x.debits), closing: rs(x.closing), entries: x.entries, lastEntryAt: x.lastAt,
        byKind: Object.fromEntries(Object.entries(x.byKind).map(([k, v]) => [k, rs(v)])),
      })),
      meta: {
        ...paged(page, pageSize, r.rows.length), period: periodJson(r.period), show: r.show, sort: r.sort,
        totals: { opening: rs(r.totals.opening), credits: rs(r.totals.credits), debits: rs(r.totals.debits), closing: rs(r.totals.closing), entries: r.totals.entries, customers: r.customers },
        kinds: kindsJson(r.kinds), check: { ok: r.check.ok, walletsTotal: rs(r.check.walletsTotal), mismatches: r.check.mismatches },
      },
    });
  });
  router.get('/wallets/balance-sheet/:customerId', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    if (!/^\d+$/.test(String(req.params.customerId))) throw notFound('Customer');
    const r = await wc.walletSheet.forCustomer(req.params.customerId, req.query);
    res.json({ data: statementJson(r), meta: { period: periodJson(r.period), check: r.check } });
  });

  // ── Reviews ──
  const reviewInScope = (req, wc, r) => (r.subjectType === 'hotel' ? wc.access.hotelAllowed(req.staffScope, r.subjectId) : wc.access.packageAllowed(req.staffScope, r.subjectType, r.subjectId));
  router.get('/reviews', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const { page, pageSize } = pageOf(req.query);
    const status = ['pending', 'approved', 'rejected', 'spam'].includes(req.query.status) ? req.query.status : req.query.status === 'all' ? '' : 'pending';
    const out = await wc.reviews.list({ status, for: req.query.for || '', rating: req.query.rating || '', q: qOf(req), page, perPage: pageSize, scope: wc.access.reviewScope(req.staffScope) });
    res.json({
      data: out.rows.map((r) => ({ ...pick(plain(r), ['id', 'subjectType', 'subjectId', 'orderId', 'bookingId', 'name', 'email', 'phone', 'rating', 'ratings', 'title', 'body', 'tripType', 'travelDate', 'status', 'verified', 'source', 'reply', 'repliedAt', 'createdAt']), subject: out.names?.get?.(`${r.subjectType}:${r.subjectId}`) || null })),
      meta: paged(page, pageSize, out.count),
    });
  });
  router.post('/reviews/:id', async (req, res) => {
    const wc = need('woocommerce', 'The store');
    const r = await wc.reviews.get(Number(req.params.id) || 0);
    if (!reviewInScope(req, wc, r)) throw forbidden('This review is not about one of your hotels / packages.');
    const b = bodyOf(req);
    if (b.reply !== undefined && !(await can(req, 'reply', 'wc-reviews'))) throw forbidden('You cannot reply to reviews.');
    const out = await wc.reviews.update(r.id, { status: b.status, reply: b.reply }, req.user);
    res.json({ data: pick(plain(out), ['id', 'status', 'reply', 'repliedAt']) });
  });

  // ── Hotel bookings ──
  const hotelOk = (req, id) => !req.staffScope.hotels || req.staffScope.hotels.has(Number(id));
  const loadBooking = async (req, h, { trashed = false } = {}) => {
    const b = await h.models.HotelBooking.findOne({ where: idOrNumber(req.params.idOrNumber), paranoid: !trashed });
    if (!b) throw notFound('Booking');
    if (!hotelOk(req, b.hotelId)) throw forbidden('This hotel is not assigned to you.');
    return b;
  };
  router.get('/hotel-bookings', async (req, res) => {
    const h = need('hotel', 'Hotel booking');
    const q = req.query;
    const where = {};
    const trash = q.status === 'trash';
    if (trash) where.deletedAt = { [Op.ne]: null };
    else if (q.status === 'upcoming') { where.status = { [Op.in]: ['pending', 'confirmed'] }; where.checkIn = { [Op.gte]: h.service.today() }; } else if (q.status) where.status = String(q.status).slice(0, 20);
    if (Number(q.hotel)) {
      if (!hotelOk(req, q.hotel)) throw forbidden('This hotel is not assigned to you.');
      where.hotelId = Number(q.hotel);
    } else if (req.staffScope.hotels) where.hotelId = { [Op.in]: [...req.staffScope.hotels] };
    const s = qOf(req);
    if (s) where[Op.or] = [{ number: like(s) }, { customerName: like(s) }, { customerEmail: like(s.toLowerCase()) }, { customerPhone: like(s) }];
    const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
    if (okDate(q.to)) where.checkIn = { ...(where.checkIn || {}), [Op.lte]: q.to };
    if (okDate(q.from)) where.checkOut = { [Op.gt]: q.from };
    const { page, pageSize, offset } = pageOf(q);
    const { rows, count } = await h.models.HotelBooking.findAndCountAll({ where, order: q.sort === 'checkin' ? [['checkIn', 'ASC']] : [['createdAt', 'DESC']], limit: pageSize, offset, paranoid: !trash });
    res.json({ data: rows.map((b) => pick(plain(b), BOOKING_FIELDS)), meta: paged(page, pageSize, count) });
  });
  router.get('/hotel-bookings/:idOrNumber', async (req, res) => {
    const h = need('hotel', 'Hotel booking');
    const b = await loadBooking(req, h, { trashed: true });
    const rooms = await h.models.HotelBookingRoom.findAll({ where: { bookingId: b.id }, order: [['id', 'ASC']] });
    const o = plain(b);
    res.json({
      data: {
        ...pick(o, BOOKING_FIELDS), key: o.bookingKey, customerWhatsapp: o.customerWhatsapp, guests: o.guests, specialRequests: o.specialRequests, arrivalTime: o.arrivalTime, extras: o.extras, taxLines: o.taxLines, payments: o.payments || [], refunds: o.refunds || [], policy: o.policy, notes: o.notes || [],
        rooms: rooms.map((r) => pick(plain(r), ['id', 'roomTypeId', 'ratePlanId', 'roomTypeName', 'ratePlanName', 'mealPlan', 'roomNumber', 'adults', 'children', 'childAges', 'subtotal', 'discount', 'tax', 'total', 'active'])),
      },
    });
  });
  router.post('/hotel-bookings/:idOrNumber/status', async (req, res) => {
    const h = need('hotel', 'Hotel booking');
    const b = await loadBooking(req, h);
    const body = bodyOf(req);
    const to = String(body.status || '');
    if (!to) throw new ValidationError({ status: 'Give the new status.' }, 'Give the new status.');
    const right = BOOKING_STATUS_RIGHT[to];
    if (right && !(await can(req, right, 'hotel-bookings'))) throw forbidden(right === 'cancel' ? 'You cannot cancel bookings.' : 'You cannot check guests in or out.');
    await h.service.setStatus(b, to, { user: req.user, note: body.note, reason: body.reason, fee: body.fee !== undefined && body.fee !== '' ? Number(body.fee) : undefined });
    res.json({ ok: true, data: { id: b.id, number: b.number, status: b.status } });
  });
  router.post('/hotel-bookings/:idOrNumber/notes', async (req, res) => {
    const h = need('hotel', 'Hotel booking');
    const b = await loadBooking(req, h, { trashed: true });
    const note = String(bodyOf(req).note || '').trim().slice(0, 4000);
    if (!note) throw new ValidationError({ note: 'Write a note.' }, 'Write a note.');
    await h.service.addNote(b, note, { by: req.user.email });
    res.status(201).json({ ok: true, data: { bookingId: b.id } });
  });

  // ── Contact messages ──
  const contactModel = () => need('contact-form', 'The Contact form').models.ContactMessage;
  const CONTACT_FIELDS = ['id', 'reference', 'name', 'email', 'phone', 'phoneDisplay', 'place', 'message', 'status', 'note', 'source', 'device', 'spamReason', 'readAt', 'repliedAt', 'createdAt'];
  router.get('/contact-messages', async (req, res) => {
    const M = contactModel();
    const { page, pageSize, offset } = pageOf(req.query);
    const where = {};
    if (CONTACT_STATUSES.includes(req.query.status)) where.status = req.query.status;
    else where.status = { [Op.ne]: 'spam' };
    const s = qOf(req);
    if (s) where[Op.or] = [{ reference: like(s) }, { name: like(s) }, { email: like(s.toLowerCase()) }, { phone: like(s) }, { message: like(s) }];
    const { rows, count } = await M.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset });
    res.json({ data: rows.map((m) => pick(plain(m), CONTACT_FIELDS)), meta: paged(page, pageSize, count) });
  });
  const findMessage = (v) => contactModel().findOne({ where: idOrNumber(v, 'reference') });
  // By id or reference: /staff/contact-messages/5 or /staff/contact-messages/CQ-000005
  router.get('/contact-messages/:idOrReference', async (req, res) => {
    const m = await findMessage(req.params.idOrReference);
    if (!m) throw notFound('Message');
    res.json({ data: pick(plain(m), CONTACT_FIELDS) });
  });
  router.post('/contact-messages/:idOrReference/status', async (req, res) => {
    const m = await findMessage(req.params.idOrReference);
    if (!m) throw notFound('Message');
    const to = String(bodyOf(req).status || '');
    if (!CONTACT_STATUSES.includes(to)) throw new ValidationError({ status: `One of ${CONTACT_STATUSES.join(', ')}.` }, 'Unknown status.');
    const from = m.status;
    await m.update({ status: to, repliedAt: to === 'replied' ? new Date() : m.repliedAt, readAt: m.readAt || new Date(), handledById: req.user.id, spamReason: to === 'spam' ? 'Marked by team' : m.spamReason });
    await ctx.hooks.run('audit.event', { action: 'contact.status', category: 'contact', status: 'success', user: req.user, entityType: 'contact-message', entityId: m.id, entityLabel: `${m.reference} · ${m.name}`, before: { status: from }, after: { status: to }, meta: { via: 'api' } }).catch(() => {});
    res.json({ data: pick(plain(m), ['id', 'reference', 'status', 'readAt', 'repliedAt']) });
  });

  // ── Agents & referrals (read) ──
  router.get('/agents', async (req, res) => {
    const A = need('agents', 'Agents').models.Agent;
    const { page, pageSize, offset } = pageOf(req.query);
    const where = {};
    if (req.query.status) where.status = String(req.query.status).slice(0, 20);
    const s = qOf(req);
    if (s) where[Op.or] = [{ code: like(s.toUpperCase()) }, { name: like(s) }, { company: like(s) }, { email: like(s.toLowerCase()) }, { phone: like(s) }, { city: like(s) }];
    const { rows, count } = await A.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset });
    // Never bank / payout details or PAN here.
    res.json({ data: rows.map((a) => pick(plain(a), ['id', 'code', 'name', 'company', 'email', 'phone', 'city', 'state', 'status', 'tier', 'packagesRate', 'hotelsRate', 'canCreateCoupons', 'source', 'approvedAt', 'createdAt'])), meta: paged(page, pageSize, count) });
  });
  const AGENT_FIELDS = ['id', 'code', 'name', 'company', 'email', 'phone', 'city', 'state', 'gstin', 'status', 'statusReason', 'tier', 'packagesRate', 'hotelsRate', 'canCreateCoupons', 'source', 'approvedAt', 'createdAt'];
  // By id or agent code: /staff/agents/2 or /staff/agents/AG1024 — never bank / payout details or PAN.
  router.get('/agents/:idOrCode', async (req, res) => {
    const A = need('agents', 'Agents').models.Agent;
    const v = String(req.params.idOrCode);
    const a = await A.findOne({ where: /^\d+$/.test(v) ? { id: Number(v) } : { code: v.trim().toUpperCase().slice(0, 24) } });
    if (!a) throw notFound('Agent');
    res.json({ data: pick(plain(a), AGENT_FIELDS) });
  });
  const REFERRAL_FIELDS = ['id', 'code', 'referrerId', 'refereeId', 'refereeName', 'refereeEmail', 'refereePhone', 'status', 'source', 'orderId', 'bookingId', 'qualifyingType', 'qualifyingNumber', 'qualifyingAmount', 'referrerReward', 'refereeReward', 'qualifiedAt', 'rewardedAt', 'reversedAt', 'closedReason', 'expiresAt', 'createdAt'];
  router.get('/referrals/:id', async (req, res) => {
    const Rf = need('referral', 'Refer a friend').models.Referral;
    const r = /^\d+$/.test(String(req.params.id)) ? await Rf.findByPk(Number(req.params.id)) : null;
    if (!r) throw notFound('Referral');
    res.json({ data: pick(plain(r), REFERRAL_FIELDS) });
  });

  router.get('/referrals', async (req, res) => {
    const Rf = need('referral', 'Refer a friend').models.Referral;
    const { page, pageSize, offset } = pageOf(req.query);
    const where = {};
    if (req.query.status) where.status = String(req.query.status).slice(0, 20);
    const s = qOf(req);
    if (s) where[Op.or] = [{ code: like(s.toUpperCase()) }, { refereeName: like(s) }, { refereeEmail: like(s.toLowerCase()) }, { refereePhone: like(s) }, { qualifyingNumber: like(s) }];
    const { rows, count } = await Rf.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset });
    res.json({ data: rows.map((r) => pick(plain(r), ['id', 'code', 'referrerId', 'refereeName', 'refereeEmail', 'refereePhone', 'status', 'source', 'qualifyingType', 'qualifyingNumber', 'qualifyingAmount', 'referrerReward', 'refereeReward', 'qualifiedAt', 'rewardedAt', 'reversedAt', 'expiresAt', 'createdAt'])), meta: paged(page, pageSize, count) });
  });

  // ── Users (only below the caller's level, as in Users) ──
  router.get('/users', async (req, res) => {
    const { page, pageSize, offset } = pageOf(req.query);
    const where = { ...(await permissionService.visibleUsersWhere(req.user)) };
    const s = qOf(req);
    if (s) where[Op.or] = [{ email: like(s.toLowerCase()) }, { firstname: like(s) }, { lastname: like(s) }, { username: like(s) }];
    const { rows, count } = await User.findAndCountAll({ where, include: [{ model: Role, as: 'role' }], order: [['id', 'ASC']], limit: pageSize, offset });
    res.json({ data: rows.map((u) => ({ ...u.toSafeJSON(), role: u.role ? { code: u.role.code, name: u.role.name } : null })), meta: paged(page, pageSize, count) });
  });
  router.get('/users/:id', async (req, res) => {
    const u = await User.findByPk(Number(req.params.id) || 0, { include: [{ model: Role, as: 'role' }] });
    if (!u || !permissionService.canSeeUser(req.user, u)) throw notFound('User');
    res.json({ data: { ...u.toSafeJSON(), role: u.role ? { code: u.role.code, name: u.role.name } : null } });
  });

  // ── Media ──
  router.post('/media', (req, res, next) => mediaController.upload(req, res, next));
  router.delete('/media/:id', async (req, res) => {
    const m = await mediaService.trash(req.params.id, { user: req.user });
    res.json({ data: { id: m?.id ?? Number(req.params.id), trashed: true } });
  });
}

export default staffRoutes;
