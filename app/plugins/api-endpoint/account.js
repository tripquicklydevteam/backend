/**
 * /api/:version/account — the signed-in customer's own data (Bearer JWT).
 * Orders and hotel bookings are found by the account that placed them (apiUserId), never by email,
 * so registering with somebody else's email does not reveal their bookings.
 * The guard has already checked Roles & Permissions → API Endpoint → My account.
 */
import { Op } from 'sequelize';
import { User } from '../../models/index.js';
import { HttpError, ValidationError, notFound } from '../../services/errors.js';
import { statementJson } from './staff.js';

const pageOf = (q) => {
  const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(q.pageSize, 10) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
};
/** where-part for "12" (id) or "TQ-1042" (number). */
export const idOrNumber = (v, field = 'number') => (/^\d+$/.test(String(v)) ? { id: Number(v) } : { [field]: String(v ?? '').slice(0, 60) });
const meOf = (req) => {
  const u = req.apiAuth?.kind === 'user' ? req.apiAuth.user : null;
  if (!u) throw new HttpError(401, 'Sign in first.');
  return u;
};

export function accountRoutes(router, ctx) {
  const plugin = (name) => (ctx.manager?.isEnabled?.(name) ? ctx.manager.get(name)?.ctx || null : null);
  const store = () => { const c = plugin('woocommerce'); if (!c?.service) throw new HttpError(503, 'The store is switched off.'); return c; };
  const hotel = () => { const c = plugin('hotel'); if (!c?.service) throw new HttpError(503, 'Hotel booking is switched off.'); return c; };

  router.get('/profile', async (req, res) => {
    const me = await User.findByPk(meOf(req).id);
    if (!me) throw new HttpError(401, 'This account no longer exists.');
    res.json({ data: me.toSafeJSON() });
  });

  router.put('/profile', async (req, res) => {
    const me = await User.findByPk(meOf(req).id);
    if (!me) throw new HttpError(401, 'This account no longer exists.');
    const b = req.body && typeof req.body === 'object' ? (req.body.data && typeof req.body.data === 'object' ? req.body.data : req.body) : {};
    const errors = {};
    const patch = {};
    for (const k of ['firstname', 'lastname']) {
      if (b[k] === undefined) continue;
      const v = String(b[k] ?? '').trim();
      if (v.length > 120) errors[k] = 'At most 120 characters.';
      else if (/[<>]/.test(v)) errors[k] = 'Use letters only — no < or >.';
      else patch[k] = v || null;
    }
    if (b.username !== undefined) {
      const v = String(b.username ?? '').trim();
      if (v && !/^[a-zA-Z0-9._-]{3,60}$/.test(v)) errors.username = '3–60 letters, digits, dot, dash or underscore.';
      else if (v && (await User.count({ where: { username: v, id: { [Op.ne]: me.id } } }))) errors.username = 'This username is taken.';
      else patch.username = v || null;
    }
    for (const k of ['email', 'password', 'roleId', 'isActive']) if (b[k] !== undefined) errors[k] = k === 'email' ? 'The email cannot be changed here.' : k === 'password' ? 'Use POST /auth/change-password.' : 'Not allowed.';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const before = { firstname: me.firstname, lastname: me.lastname, username: me.username };
    await me.update(patch);
    await ctx.hooks.run('audit.event', { action: 'user.profile.update', category: 'user', status: 'success', user: me, entityType: 'user', entityId: me.id, entityLabel: me.email, before, after: patch, meta: { via: 'api' } }).catch(() => {});
    res.json({ data: me.toSafeJSON() });
  });

  router.get('/orders', async (req, res) => {
    const me = meOf(req);
    const { WcOrder } = store().models;
    const { page, pageSize, offset } = pageOf(req.query);
    const where = { apiUserId: me.id };
    if (req.query.status) where.status = String(req.query.status).slice(0, 30);
    const { rows, count } = await WcOrder.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset });
    res.json({
      data: rows.map((o) => ({ id: o.id, number: o.number, key: o.orderKey, status: o.status, total: Number(o.total), amountPaid: Number(o.amountPaid || 0), currency: o.currency, travelDate: o.travelDate, createdAt: o.createdAt })),
      meta: { pagination: { page, pageSize, total: count, pageCount: Math.ceil(count / pageSize) } },
    });
  });

  // By id or number: /account/orders/42 or /account/orders/TQ-1042 (only my own).
  router.get('/orders/:idOrNumber', async (req, res) => {
    const me = meOf(req);
    const c = store();
    const order = await c.models.WcOrder.findOne({ where: { ...idOrNumber(req.params.idOrNumber), apiUserId: me.id } });
    if (!order) throw notFound('Order');
    res.json({ data: await c.service.publicOrder(order, { withNotes: true }) });
  });

  router.get('/bookings', async (req, res) => {
    const me = meOf(req);
    const { HotelBooking } = hotel().models;
    const { page, pageSize, offset } = pageOf(req.query);
    const where = { apiUserId: me.id };
    if (req.query.status) where.status = String(req.query.status).slice(0, 20);
    const { rows, count } = await HotelBooking.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset });
    res.json({
      data: rows.map((b) => ({ id: b.id, number: b.number, key: b.bookingKey, status: b.status, paymentStatus: b.paymentStatus, hotel: b.hotelName, hotelId: b.hotelId, checkIn: b.checkIn, checkOut: b.checkOut, nights: b.nights, total: Number(b.total), currency: b.currency, createdAt: b.createdAt })),
      meta: { pagination: { page, pageSize, total: count, pageCount: Math.ceil(count / pageSize) } },
    });
  });

  // By id or number: /account/bookings/12 or /account/bookings/HB-1012 (only my own).
  router.get('/bookings/:idOrNumber', async (req, res) => {
    const me = meOf(req);
    const c = hotel();
    const b = await c.models.HotelBooking.findOne({ where: { ...idOrNumber(req.params.idOrNumber), apiUserId: me.id } });
    if (!b) throw notFound('Booking');
    res.json({ data: await c.service.publicBooking(b) });
  });

  /** The store customer record behind this account (its latest order / booking), or null. */
  async function myCustomerId(me) {
    const s = plugin('woocommerce');
    const lastOrder = await s.models.WcOrder.findOne({ where: { apiUserId: me.id, customerId: { [Op.ne]: null } }, order: [['createdAt', 'DESC']] });
    const H = plugin('hotel')?.models?.HotelBooking;
    const lastBooking = H ? await H.findOne({ where: { apiUserId: me.id, customerId: { [Op.ne]: null } }, order: [['createdAt', 'DESC']] }) : null;
    return [lastOrder, lastBooking].filter(Boolean).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0]?.customerId || null;
  }

  // My wallet balance sheet for a period (?period=fy|last-fy|month|last-month|quarter|all|custom&from&to).
  router.get('/wallet/balance-sheet', async (req, res) => {
    const me = meOf(req);
    const s = plugin('woocommerce');
    if (!s?.walletSheet) throw new HttpError(503, 'The wallet is switched off.');
    const customerId = await myCustomerId(me);
    if (!customerId) return res.json({ data: null, meta: { message: 'No wallet yet — it is created with the first order or booking.' } });
    const r = await s.walletSheet.forCustomer(customerId, req.query);
    const out = statementJson(r);
    delete out.customer.phone; delete out.customer.email;
    res.json({ data: out, meta: { period: { period: r.period.period, label: r.period.label, from: r.period.from, to: r.period.to, timezone: r.period.timezone } } });
  });

  router.get('/wallet', async (req, res) => {
    const me = meOf(req);
    const s = plugin('woocommerce');
    if (!s?.wallet) throw new HttpError(503, 'The wallet is switched off.');
    // The customer record behind this account's latest order / booking.
    const lastOrder = await s.models.WcOrder.findOne({ where: { apiUserId: me.id, customerId: { [Op.ne]: null } }, order: [['createdAt', 'DESC']] });
    const H = plugin('hotel')?.models?.HotelBooking;
    const lastBooking = H ? await H.findOne({ where: { apiUserId: me.id, customerId: { [Op.ne]: null } }, order: [['createdAt', 'DESC']] }) : null;
    const pick = [lastOrder, lastBooking].filter(Boolean).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
    if (!pick) return res.json({ data: null, meta: { message: 'No wallet yet — it is created with the first order or booking.' } });
    const w = await s.wallet.walletOf(pick.customerId, { create: false });
    if (!w) return res.json({ data: null, meta: { message: 'No wallet yet.' } });
    res.json({ data: await s.wallet.publicWallet(w.walletKey) });
  });
}

export default accountRoutes;
