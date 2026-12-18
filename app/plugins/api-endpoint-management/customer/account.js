/**
 * The signed-in customer's own data — /api/:version/customer/me/… (Phase 3).
 * Everything is read and changed through the existing store, hotel, wallet, cancellation and referral services;
 * nothing here re-implements prices, policies or payments.
 *
 * Ownership: a customer sees an order / hotel booking only when it belongs to their store customer
 * (customerId = account.wcCustomerId) or was booked with their phone number (guest bookings).
 * Anything else answers 404 — never 403 — so ids of other customers cannot be probed.
 */
import { Op } from 'sequelize';
import { HttpError, ValidationError, notFound } from '../../../services/errors.js';
import { uidForKind } from '../../woocommerce/hotel/catalog.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const page = (q = {}) => {
  const p = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const size = Math.min(50, Math.max(1, Number.parseInt(q.pageSize, 10) || 10));
  return { page: p, pageSize: size, offset: (p - 1) * size };
};
const todayStr = () => new Date().toISOString().slice(0, 10);

/**
 * @param {object} d  store() → { service, models, wallet, cancellation, payments } | null,
 *                    hotel() → { service, models } | null, referrals() → referral service | null, hooks
 */
export function createCustomerAccount(d) {
  const audit = (action, account, meta = {}) => Promise.resolve(d.hooks?.run?.('audit.event', {
    action, category: 'customer', status: 'success', user: null, entityType: 'customer-account', entityId: account.id, entityLabel: account.phone || account.phoneE164, meta,
  })).catch(() => {});

  function storeOrThrow() {
    const s = d.store();
    if (!s?.service || !s.models?.WcOrder) throw new HttpError(503, 'The store is not available right now.');
    return s;
  }
  function hotelOrThrow() {
    const h = d.hotel();
    if (!h?.service || !h.models?.HotelBooking) throw new HttpError(503, 'Hotel bookings are not available right now.');
    return h;
  }

  /** Where-clause for "my" rows: my store customer, or booked with my phone number. */
  function mine(account, phoneField) {
    const or = [];
    if (account.wcCustomerId) or.push({ customerId: account.wcCustomerId });
    if (account.wcCustomerId && account.phone) or.push({ [phoneField]: account.phone }); // guest bookings (same display format as checkout)
    return or.length ? { [Op.or]: or } : null;
  }
  const byRef = (ref) => (/^\d+$/.test(String(ref)) ? { id: Number(ref) } : { number: String(ref).slice(0, 40) });

  async function myOrder(account, ref) {
    const s = storeOrThrow();
    const w = mine(account, 'customerPhone');
    const o = w ? await s.models.WcOrder.findOne({ where: { [Op.and]: [w, byRef(ref)] } }) : null;
    if (!o) throw notFound('Booking');
    return { s, o };
  }
  async function myHotelBooking(account, ref) {
    const h = hotelOrThrow();
    const w = mine(account, 'customerPhone');
    const b = w ? await h.models.HotelBooking.findOne({ where: { [Op.and]: [w, byRef(ref)] } }) : null;
    if (!b) throw notFound('Booking');
    return { h, b };
  }

  const orderSummary = (o) => ({
    id: o.id, number: o.number, status: o.status, travelDate: o.travelDate || null, currency: o.currency,
    total: Number(o.total), amountPaid: Number(o.amountPaid || 0), refunded: Number(o.refundedTotal || 0), createdAt: o.createdAt,
  });
  const bookingSummary = (b) => ({
    id: b.id, number: b.number, status: b.status, paymentStatus: b.paymentStatus, hotel: { id: b.hotelId, name: b.hotelName, ...(d.hotel?.()?.service?.propertyOf?.(b.hotelId) || {}) },
    checkIn: b.checkIn, checkOut: b.checkOut, nights: b.nights, currency: b.currency, total: Number(b.total), amountPaid: Number(b.amountPaid || 0), createdAt: b.createdAt,
  });

  async function walletKeyOf(account) {
    const s = d.store();
    if (!account.wcCustomerId || !s?.wallet) return null;
    const w = await s.wallet.walletOf(account.wcCustomerId).catch(() => null);
    return w?.walletKey || null;
  }

  return {
    walletKeyOf,

    async updateProfile(account, body = {}) {
      const errors = {}; const patch = {};
      if (body.firstName !== undefined) { patch.firstName = oneLine(body.firstName, 100); if (!patch.firstName) errors.firstName = 'Enter your first name.'; }
      if (body.lastName !== undefined) patch.lastName = oneLine(body.lastName, 100) || null;
      if (body.email !== undefined) {
        const e = oneLine(body.email, 190).toLowerCase();
        if (e && !EMAIL_RE.test(e)) errors.email = 'Enter a valid email address, or leave it empty.';
        patch.email = e || null;
      }
      for (const k of ['phone', 'phoneE164', 'status', 'wcCustomerId', 'passwordHash', 'tokenVersion']) if (body[k] !== undefined) errors[k] = k === 'phone' || k === 'phoneE164' ? 'Change the mobile number with POST /customer/me/phone (it needs a code).' : 'This field cannot be changed.';
      if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
      if (!Object.keys(patch).length) throw new ValidationError({ body: 'Send firstName, lastName or email.' }, 'Nothing to change.');
      account.set(patch);
      await account.save();
      await audit('customer.profile.update', account, { fields: Object.keys(patch) });
      return account;
    },

    // ── package bookings (store orders) ──
    async packageBookings(account, q = {}) {
      const s = storeOrThrow();
      const w = mine(account, 'customerPhone');
      const p = page(q);
      if (!w) return { data: [], meta: { pagination: { page: p.page, pageSize: p.pageSize, total: 0, pageCount: 0 }, linked: false } };
      const where = q.status ? { [Op.and]: [w, { status: String(q.status).slice(0, 20) }] } : w;
      const total = await s.models.WcOrder.count({ where });
      const rows = await s.models.WcOrder.findAll({ where, order: [['id', 'DESC']], offset: p.offset, limit: p.pageSize });
      return { data: rows.map(orderSummary), meta: { pagination: { page: p.page, pageSize: p.pageSize, total, pageCount: Math.ceil(total / p.pageSize) }, linked: true } };
    },
    async packageBooking(account, ref) {
      const { s, o } = await myOrder(account, ref);
      return { id: o.id, ...(await s.service.publicOrder(o, { withNotes: true })) };
    },
    async packageCancellation(account, ref) {
      const { s, o } = await myOrder(account, ref);
      if (!s.cancellation) throw new HttpError(503, 'Cancellation is not available right now.');
      const x = await s.cancellation.preview(o);
      return { ...s.cancellation.publicPreview(x, o.currency), canCancel: x.canCancel && s.cancellation.policy().customerCanCancel };
    },
    async cancelPackageBooking(account, ref, body = {}) {
      const { s, o } = await myOrder(account, ref);
      if (!s.cancellation) throw new HttpError(503, 'Cancellation is not available right now.');
      if (body.confirm !== true && body.confirm !== 'true') {
        const x = await s.cancellation.preview(o);
        return { status: 200, data: { preview: s.cancellation.publicPreview(x, o.currency), message: 'Send { "confirm": true } to cancel.' } };
      }
      const x = await s.cancellation.cancel(o, { by: 'customer', reason: oneLine(body.reason, 300) });
      await audit('customer.booking.cancel', account, { order: o.number });
      return { status: 200, data: { cancellation: s.cancellation.publicPreview(x, o.currency), booking: await s.service.publicOrder(o) } };
    },
    async payPackageBooking(account, ref, body = {}) {
      const { s, o } = await myOrder(account, ref);
      if (!s.payments) throw new HttpError(503, 'Online payment is not available right now.');
      if (!o.schedule) throw new HttpError(409, 'This booking is paid in one payment.');
      const payment = await s.payments.startOnline(o, { which: body.which === 'full' ? 'full' : 'due', kind: 'pay-now' });
      return { status: 200, data: { payment, booking: await s.service.publicOrder(o) } };
    },

    /** Invoice PDF of my package booking → { pdf, fileName, invoice } */
    async packageInvoice(account, ref) {
      const { s, o } = await myOrder(account, ref);
      const inv = s.service.invoices;
      if (!inv) throw new HttpError(503, 'Invoices are not available right now.');
      if (inv.settings('packages').customerCanDownload === false) throw new HttpError(403, 'Invoices can be downloaded from our office. Please contact us.');
      const out = await inv.packageInvoice(o);
      await audit('customer.booking.invoice', account, { order: o.number, invoice: out.invoice.number });
      return out;
    },

    // ── hotel bookings ──
    async hotelInvoice(account, ref) {
      const { h, b } = await myHotelBooking(account, ref);
      const inv = h.service.wc?.()?.invoices;
      if (!inv || !h.service.invoice) throw new HttpError(503, 'Invoices are not available right now.');
      if (inv.settings(h.service.invoiceArea ? h.service.invoiceArea(b.hotelId) : 'hotels').customerCanDownload === false) throw new HttpError(403, 'Invoices can be downloaded from our office. Please contact us.');
      const out = await h.service.invoice(b);
      await audit('customer.hotel-booking.invoice', account, { booking: b.number, invoice: out.invoice.number });
      return out;
    },
    /** Pay (part of) the rest of my hotel booking online now: { amount? } → Razorpay Checkout payload. */
    async payHotelBooking(account, ref, body = {}) {
      const { h, b } = await myHotelBooking(account, ref);
      if (!h.service.startBalancePayment) throw new HttpError(503, 'Online payment is not available right now.');
      const payment = await h.service.startBalancePayment(b, { amount: body.amount, source: 'customer' });
      await audit('customer.hotel-booking.pay', account, { booking: b.number, amount: payment.amount / 100 });
      return { status: 200, data: { payment, booking: { id: b.id, ...(await h.service.publicBooking(b)) } } };
    },
    async hotelBookings(account, q = {}) {
      const h = hotelOrThrow();
      const w = mine(account, 'customerPhone');
      const p = page(q);
      if (!w) return { data: [], meta: { pagination: { page: p.page, pageSize: p.pageSize, total: 0, pageCount: 0 }, linked: false } };
      let where = w;
      if (q.status) where = { [Op.and]: [w, { status: String(q.status).slice(0, 16) }] };
      if (q.when === 'upcoming') where = { [Op.and]: [where, { checkOut: { [Op.gte]: todayStr() } }] };
      if (q.when === 'past') where = { [Op.and]: [where, { checkOut: { [Op.lt]: todayStr() } }] };
      // ?propertyType=hotel | homestay-villa → only stays at Hotels or only at Homestays & Villas.
      if (q.propertyType) {
        const uids = String(q.propertyType).split(',').map((x) => uidForKind(x.trim())).filter(Boolean);
        const ids = uids.length ? (await h.models.Hotel.findAll({ where: { entryUid: { [Op.in]: uids } }, attributes: ['id'], paranoid: false })).map((x) => x.id) : [];
        where = { [Op.and]: [where, { hotelId: { [Op.in]: ids.length ? ids : [0] } }] };
      }
      const total = await h.models.HotelBooking.count({ where });
      const rows = await h.models.HotelBooking.findAll({ where, order: [['id', 'DESC']], offset: p.offset, limit: p.pageSize });
      return { data: rows.map(bookingSummary), meta: { pagination: { page: p.page, pageSize: p.pageSize, total, pageCount: Math.ceil(total / p.pageSize) }, linked: true } };
    },
    async hotelBooking(account, ref) {
      const { h, b } = await myHotelBooking(account, ref);
      return { id: b.id, ...(await h.service.publicBooking(b)) };
    },
    async hotelCancellation(account, ref) {
      const { h, b } = await myHotelBooking(account, ref);
      return h.service.cancellationPreview(b);
    },
    async cancelHotelBooking(account, ref, body = {}) {
      const { h, b } = await myHotelBooking(account, ref);
      const p = h.service.cancellationPreview(b);
      if (!p.canCancel) throw new HttpError(409, 'This booking can no longer be cancelled online. Please contact us.');
      if (body.confirm !== true && body.confirm !== 'true') return { status: 200, data: { preview: p, message: 'Send { "confirm": true } to cancel.' } };
      await h.service.setStatus(b, 'cancelled', { note: 'Cancelled by the guest online (signed in).', reason: oneLine(body.reason, 300) || 'guest' });
      await audit('customer.hotel-booking.cancel', account, { booking: b.number });
      return { status: 200, data: { booking: await h.service.publicBooking(b) } };
    },

    // ── payments (both kinds, newest first) ──
    async payments(account, q = {}) {
      const out = [];
      const s = d.store(); const h = d.hotel();
      const w = mine(account, 'customerPhone');
      if (w && s?.models?.WcOrder && s.models.WcPayment) {
        const orders = await s.models.WcOrder.findAll({ where: w, attributes: ['id', 'number', 'currency'] });
        const byId = new Map(orders.map((o) => [o.id, o]));
        if (orders.length) {
          const rows = await s.models.WcPayment.findAll({ where: { orderId: { [Op.in]: [...byId.keys()] }, status: { [Op.in]: ['paid', 'refunded'] } }, order: [['id', 'DESC']] });
          for (const r of rows) out.push({ type: 'package', booking: byId.get(r.orderId)?.number, amount: Number(r.amount), currency: byId.get(r.orderId)?.currency || 'INR', method: r.method, status: r.status, transactionId: r.transactionId || r.receiptNo || null, at: r.paidAt || r.createdAt });
        }
      }
      if (w && h?.models?.HotelBooking) {
        const rows = await h.models.HotelBooking.findAll({ where: w, attributes: ['id', 'number', 'currency', 'payments', 'refunds'] });
        for (const b of rows) {
          for (const p of b.payments || []) out.push({ type: 'hotel', booking: b.number, amount: Number(p.amount), currency: b.currency, method: p.method, status: 'paid', transactionId: p.ref || null, at: p.at });
          for (const r of b.refunds || []) out.push({ type: 'hotel', booking: b.number, amount: -Math.abs(Number(r.amount)), currency: b.currency, method: r.toWallet ? 'wallet' : r.method || 'refund', status: 'refunded', transactionId: r.gatewayRefundId || r.walletTxnId || null, at: r.at });
        }
      }
      out.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
      const p = page({ ...q, pageSize: q.pageSize || 20 });
      return { data: out.slice(p.offset, p.offset + p.pageSize), meta: { pagination: { page: p.page, pageSize: p.pageSize, total: out.length, pageCount: Math.ceil(out.length / p.pageSize) } } };
    },

    // ── wallet ──
    async wallet(account) {
      const s = d.store();
      if (!s?.wallet) throw new HttpError(503, 'The wallet is not available right now.');
      if (!account.wcCustomerId) return { linked: false, balance: 0, currency: 'INR', transactions: [], message: 'Verify your mobile number to see your wallet.' };
      const key = await walletKeyOf(account);
      return { linked: true, key, ...(await s.wallet.publicWallet(key)) };
    },

    // ── coupons ──
    /** Coupons chosen for this customer (by email in the coupon's "Allowed emails") that can still be used. */
    async coupons(account) {
      const s = d.store();
      const C = s?.models?.WcCoupon;
      if (!C || !account.email) return { data: [], meta: { note: account.email ? null : 'Add your email to your profile to see coupons chosen for you.' } };
      const t = todayStr();
      const rows = await C.findAll({ where: { enabled: true } });
      const email = account.email.toLowerCase();
      const out = [];
      for (const c of rows) {
        const allowed = (c.allowedEmails || []).map((e) => String(e).toLowerCase());
        if (!allowed.includes(email)) continue;
        if (c.expiresAt && c.expiresAt < t) continue;
        if (c.usageLimit && c.usageCount >= c.usageLimit) continue;
        out.push(couponView(c));
      }
      return { data: out, meta: {} };
    },
    /** Is this code usable at all (exists, on, not expired, limits, for this customer)? The cart / quote checks the rest. */
    async validateCoupon(account, body = {}) {
      const s = d.store();
      if (!s?.service?.findCoupon) throw new HttpError(503, 'Coupons are not available right now.');
      const code = oneLine(body.code, 64);
      if (!code) throw new ValidationError({ code: 'Enter a coupon code.' }, 'Enter a coupon code.');
      const c = await s.service.findCoupon(code);
      const t = todayStr();
      let reason = null;
      if (!c || !c.enabled) reason = 'This coupon does not exist or is switched off.';
      else if (c.expiresAt && c.expiresAt < t) reason = 'This coupon has expired.';
      else if (c.usageLimit && c.usageCount >= c.usageLimit) reason = 'This coupon has reached its usage limit.';
      else if ((c.allowedEmails || []).length) {
        const email = account?.email?.toLowerCase();
        if (!email) reason = 'This coupon is only for chosen customers — sign in (with your email in your profile).';
        else if (!(c.allowedEmails || []).map((e) => String(e).toLowerCase()).includes(email)) reason = 'This coupon is not valid for your account.';
      }
      if (reason) return { valid: false, code, reason };
      return { valid: true, ...couponView(c), note: 'Final check (packages / hotels, minimum spend, one per customer) happens in the cart or the hotel quote.' };
    },

    // ── reviews (the existing review rules: after the trip / stay, once per booking) ──
    async reviewPackageBooking(account, ref, body = {}) {
      const { s, o } = await myOrder(account, ref);
      const R = d.store()?.reviews;
      if (!R?.submitForOrder) throw new HttpError(503, 'Reviews are not available right now.');
      const r = await R.submitForOrder(o.orderKey, { ...body, name: oneLine(body.name, 100) || [account.firstName, account.lastName].filter(Boolean).join(' ') || undefined, source: body.source === 'app' ? 'app' : 'website' });
      return { status: 201, data: { id: r.id, status: r.status, message: r.status === 'approved' ? 'Thank you for your review!' : 'Thank you! Your review will appear after a quick check.' } };
    },
    async reviewHotelBooking(account, ref, body = {}) {
      const { h, b } = await myHotelBooking(account, ref);
      const r = await h.service.submitReview(b.bookingKey, { ...body, name: oneLine(body.name, 100) || [account.firstName, account.lastName].filter(Boolean).join(' ') || undefined, source: body.source === 'app' ? 'app' : 'website' });
      return { status: 201, data: { id: r.id, status: r.status, message: r.status === 'approved' ? 'Thank you for your review!' : 'Thank you! Your review will appear after a quick check.' } };
    },
    /** My reviews (packages and hotels) with their status and the team's reply. */
    async reviews(account, q = {}) {
      const s = d.store();
      const Rv = s?.models?.WcReview;
      const p = page({ ...q, pageSize: q.pageSize || 20 });
      const empty = { data: [], meta: { pagination: { page: p.page, pageSize: p.pageSize, total: 0, pageCount: 0 } } };
      if (!Rv || !account.wcCustomerId) return empty;
      const w = mine(account, 'customerPhone');
      const orderIds = s.models.WcOrder ? (await s.models.WcOrder.findAll({ where: w, attributes: ['id', 'number'] })) : [];
      const h = d.hotel();
      const bookings = h?.models?.HotelBooking ? await h.models.HotelBooking.findAll({ where: w, attributes: ['id', 'number'] }) : [];
      const or = [{ customerId: account.wcCustomerId }];
      if (orderIds.length) or.push({ orderId: { [Op.in]: orderIds.map((o) => o.id) } });
      if (bookings.length) or.push({ bookingId: { [Op.in]: bookings.map((b) => b.id) } });
      const where = { [Op.or]: or };
      const total = await Rv.count({ where });
      const rows = await Rv.findAll({ where, order: [['id', 'DESC']], offset: p.offset, limit: p.pageSize });
      const names = s.reviews?.subjectNames ? await s.reviews.subjectNames(rows) : new Map();
      const num = new Map([...orderIds.map((o) => [`o${o.id}`, o.number]), ...bookings.map((b) => [`b${b.id}`, b.number])]);
      const STATUS = { pending: 'Waiting for a check', approved: 'Published', rejected: 'Not published', spam: 'Not published' };
      return {
        data: rows.map((r) => ({
          id: r.id, subject: { type: r.subjectType, id: r.subjectId, name: names.get(`${r.subjectType}:${r.subjectId}`) || null },
          booking: (r.orderId && num.get(`o${r.orderId}`)) || (r.bookingId && num.get(`b${r.bookingId}`)) || null,
          rating: r.rating, ratings: r.ratings || null, title: r.title || null, body: r.body || null, tripType: r.tripType || null, travelDate: r.travelDate || null,
          status: r.status === 'spam' ? 'rejected' : r.status, statusLabel: STATUS[r.status] || r.status, reply: r.reply || null, repliedAt: r.repliedAt || null, createdAt: r.createdAt,
        })),
        meta: { pagination: { page: p.page, pageSize: p.pageSize, total, pageCount: Math.ceil(total / p.pageSize) } },
      };
    },

    // ── wallet withdrawal (the wallet's own rules: minimum, payout details, admin approval) ──
    async requestWithdrawal(account, body = {}) {
      const s = d.store();
      if (!s?.wallet?.requestWithdrawal) throw new HttpError(503, 'The wallet is not available right now.');
      const key = await walletKeyOf(account);
      if (!key) throw new HttpError(409, 'Verify your mobile number to use your wallet.');
      const x = await s.wallet.requestWithdrawal({ key, amount: body.amount, method: body.method, upiId: body.upiId, accountName: body.accountName, accountNumber: body.accountNumber, ifsc: body.ifsc, bankName: body.bankName, note: body.note });
      return { status: 201, data: { id: x.id, status: x.status, amount: Number(x.amount), wallet: await s.wallet.publicWallet(key) } };
    },

    // ── referral: use a friend's code ──
    async applyReferral(account, body = {}, meta = {}) {
      const r = d.referrals();
      if (!r?.apply) throw new HttpError(503, 'Refer a friend is not available right now.');
      if (!account.wcCustomerId) throw new HttpError(409, 'Verify your mobile number first.');
      const x = await r.apply({ code: oneLine(body.code, 40), customerId: account.wcCustomerId, email: account.email || null, phone: account.phone || null, name: [account.firstName, account.lastName].filter(Boolean).join(' ') || null, source: 'api', ip: meta.ip || null });
      return { status: 201, data: { status: x.status, code: x.code, expiresAt: x.expiresAt || null } };
    },

    // ── waitlist (sold-out dates): mine, join with my details, leave ──
    async waitlist(account) {
      const s = d.store();
      const Wl = s?.models?.WcWaitlist;
      if (!Wl) return { data: [] };
      const or = [];
      for (const ph of [account.phone, account.phoneE164, String(account.phoneE164 || '').slice(-10)].filter(Boolean)) or.push({ phone: ph });
      if (account.email) or.push({ email: account.email });
      const rows = or.length ? await Wl.findAll({ where: { [Op.or]: or }, order: [['id', 'DESC']], limit: 50 }) : [];
      const STATUS = { waiting: 'Waiting', offered: 'Offered — we are holding it for you', booked: 'Booked', expired: 'Offer expired', cancelled: 'Cancelled' };
      return { data: rows.map((w) => ({ id: w.id, subject: { type: w.subjectType, id: w.subjectId, hotelId: w.hotelId || null }, date: w.date, dateTo: w.dateTo || null, quantity: w.quantity, status: w.status, statusLabel: STATUS[w.status] || w.status, offerExpiresAt: w.offerExpiresAt || null, note: w.note || null, createdAt: w.createdAt, canCancel: ['waiting', 'offered'].includes(w.status) })) };
    },
    async joinWaitlist(account, body = {}) {
      const s = d.store();
      if (!s?.stock?.joinWaitlist) throw new HttpError(503, 'The waitlist is not available right now.');
      const w = await s.stock.joinWaitlist({ type: body.type, id: body.id, date: body.date || body.travelDate || body.checkIn, dateTo: body.dateTo || body.checkOut, quantity: body.quantity ?? body.persons ?? body.rooms, note: body.note, name: [account.firstName, account.lastName].filter(Boolean).join(' ') || account.phone, phone: account.phone || account.phoneE164, email: account.email || '' }, { source: 'app' === body.source ? 'app' : 'website' });
      return { status: 201, data: { id: w.id, status: w.status, message: 'You are on the waitlist. We will contact you as soon as there is space.' } };
    },
    async leaveWaitlist(account, id) {
      const s = d.store();
      if (!s?.stock?.setWaitlistStatus) throw new HttpError(503, 'The waitlist is not available right now.');
      const mineList = (await this.waitlist(account)).data;
      const w = mineList.find((x) => String(x.id) === String(id));
      if (!w) throw notFound('Waitlist request');
      if (!w.canCancel) throw new HttpError(409, 'This request is already closed.');
      await s.stock.setWaitlistStatus(w.id, 'cancelled', null);
      await audit('customer.waitlist.cancel', account, { waitlist: w.id });
      return { status: 200, data: { id: w.id, status: 'cancelled' } };
    },

    // ── referral ──
    async referral(account) {
      const r = d.referrals();
      if (!r?.publicInfo) throw new HttpError(503, 'Refer a friend is not available right now.');
      const key = await walletKeyOf(account);
      if (!key) return { linked: false, message: 'Verify your mobile number to get your referral code.' };
      return { linked: true, ...(await r.publicInfo(key)) };
    },
  };
}

function couponView(c) {
  return {
    code: c.code, description: c.description || null, discountType: c.discountType, amount: Number(c.amount), appliesTo: c.appliesTo || 'all',
    expiresAt: c.expiresAt || null, minSpend: c.minSpend == null ? null : Number(c.minSpend), maxSpend: c.maxSpend == null ? null : Number(c.maxSpend),
    personal: (c.allowedEmails || []).length > 0,
  };
}

export default createCustomerAccount;
