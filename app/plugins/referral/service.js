/**
 * Referral programme — every customer gets a unique code. When a new customer (receiver) uses it and their
 * first booking qualifies, BOTH the sender and the receiver get money in their TripQuickly Wallet, to use on any
 * future package or hotel booking. If that booking is cancelled (within the reverse window), both rewards are
 * taken back from the wallets automatically. Everything is set in Referrals → Settings.
 *
 * Flow:  apply(code)  → pending
 *        evaluate()   → qualifying booking found → qualified (manual approval) or rewarded (credited)
 *        cancellation → reversed (debited)      · no booking in time → expired · team → rejected
 *
 * Money: minor units (paise) inside, rupees in settings and the API.
 */
import { Op } from 'sequelize';
import { randomInt } from 'node:crypto';
import { ValidationError, HttpError, notFound } from '../../services/errors.js';

export const REFERRAL_STATUSES = {
  pending: 'Waiting for first booking', qualified: 'Waiting for approval', rewarded: 'Rewarded', reversed: 'Reversed', rejected: 'Rejected', expired: 'Expired',
};
export const TRIGGERS = {
  'first-payment': 'First payment received for the booking',
  paid: 'Booking paid in full',
  completed: 'Trip completed / guest checked out',
};
export const DEFAULT_SETTINGS = {
  active: true, // programme on / off (the plugin can also be switched off on the Plugins page)
  codePrefix: 'TQ',
  codeLength: 6,
  referrer: { type: 'fixed', value: 500, max: 0 }, // sender reward (₹ or % of the booking, capped at max ₹; 0 = no cap)
  referee: { type: 'fixed', value: 250, max: 0 }, // receiver reward
  trigger: 'paid',
  packages: true, // package bookings can qualify
  hotels: true, // hotel bookings can qualify
  minBooking: 1000, // ₹ — smallest qualifying booking
  newCustomersOnly: true, // receiver must not have booked before
  maxPerReferrer: 0, // rewarded referrals per sender (0 = no limit)
  monthlyPerReferrer: 0, // per calendar month (0 = no limit)
  pendingDays: 90, // a used code waits this long for a qualifying booking, then expires
  reverseDays: 30, // cancellation within this many days of the reward takes it back (0 = until the trip is completed)
  creditExpiryDays: 365, // reward credit expires after (0 = never)
  manualApproval: false, // the team approves each reward before money is credited
  blockSelf: true, // the sender's own email / phone cannot use the code
  notify: true, // email both customers when rewarded / reversed
  shareUrl: '', // e.g. https://tripquickly.com/?ref={code}
  terms: 'Share your code. When a friend makes their first booking with it, you both get TripQuickly Wallet money for your next package or hotel booking.',
};

const CODE_RE = /^[A-Z0-9][A-Z0-9-]{3,19}$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const PKG_STATUS = { 'first-payment': ['partially-paid', 'payment-overdue', 'processing', 'completed'], paid: ['processing', 'completed'], completed: ['completed'] };
const PKG_LIVE = ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing', 'completed'];
const HOTEL_LIVE = ['pending', 'confirmed', 'checked_in', 'checked_out'];
const toMinor = (v) => Math.round(Number(v || 0) * 100);
const fromMinor = (m) => Math.round(Number(m || 0)) / 100;
const dec = (m) => fromMinor(m).toFixed(2);
const normEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 190) || null;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * @param {object} d
 * @param {object} d.models        { ReferralCode, Referral }
 * @param {object} d.sequelize
 * @param {() => object} d.config / d.setConfig   plugin config
 * @param {() => object|null} d.wc  WooCommerce parts: { models: { WcCustomer, WcOrder }, wallet, money(minor), phone(e) }
 * @param {() => object|null} d.hotel  Hotel models: { HotelBooking } (null when not installed)
 * @param {(e) => Promise} [d.audit]  audit log
 * @param {(m) => Promise} [d.mail]   mailService.send
 */
export function createReferralService(d) {
  const { ReferralCode, Referral } = d.models;
  const audit = d.audit || (async () => {});
  const W = () => {
    const wc = d.wc();
    if (!wc?.wallet || !wc?.models?.WcCustomer) throw new HttpError(503, 'Referrals need the WooCommerce plugin (TripQuickly Wallet).');
    return wc;
  };
  const money = (minor) => (d.wc()?.money ? d.wc().money(minor) : `₹${fromMinor(minor).toLocaleString('en-IN')}`);
  const walletName = () => d.wc()?.wallet?.name?.() || 'TripQuickly Wallet';
  /** Tell other plugins (e.g. Notifications) — never fails the caller. */
  const emit = async (event, payload) => { try { if (d.emit) await d.emit(event, payload); } catch (err) { console.error(`[referral] ${event}:`, err.message); } };
  const person = async (id) => { const c = id ? await W().models.WcCustomer.findByPk(id, { paranoid: false }) : null; return c ? { id: c.id, name: [c.firstName, c.lastName].filter(Boolean).join(' ') || null, firstName: c.firstName || null, email: c.email || null, phone: c.phoneE164 || c.phone || null } : null; };

  // ── settings ────────────────────────────────────────────────────────────────
  function settings() {
    const c = d.config()?.settings || {};
    return { ...DEFAULT_SETTINGS, ...c, referrer: { ...DEFAULT_SETTINGS.referrer, ...(c.referrer || {}) }, referee: { ...DEFAULT_SETTINGS.referee, ...(c.referee || {}) } };
  }
  async function saveSettings(body = {}, actor = null) {
    const on = (v) => v === true || v === 'on' || v === 'true' || v === '1' || v === 'yes';
    const errors = {};
    const int = (k, min, max, v = body[k]) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) errors[k] = `Enter a whole number from ${min} to ${max}.`; return n; };
    const num = (k, min, max, v) => { const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) errors[k] = `Enter a number from ${min} to ${max}.`; return Math.round(n * 100) / 100; };
    const reward = (k) => {
      const r = body[k] || {};
      const type = r.type === 'percent' ? 'percent' : 'fixed';
      const value = num(`${k}.value`, 0, type === 'percent' ? 100 : 1_000_000, r.value);
      const max = num(`${k}.max`, 0, 1_000_000, r.max ?? 0);
      return { type, value, max };
    };
    const prefix = String(body.codePrefix ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    const next = {
      active: on(body.active), codePrefix: prefix, codeLength: int('codeLength', 4, 12),
      referrer: reward('referrer'), referee: reward('referee'),
      trigger: TRIGGERS[body.trigger] ? body.trigger : 'paid', packages: on(body.packages), hotels: on(body.hotels),
      minBooking: num('minBooking', 0, 10_000_000, body.minBooking), newCustomersOnly: on(body.newCustomersOnly),
      maxPerReferrer: int('maxPerReferrer', 0, 100_000), monthlyPerReferrer: int('monthlyPerReferrer', 0, 100_000),
      pendingDays: int('pendingDays', 1, 3650), reverseDays: int('reverseDays', 0, 3650), creditExpiryDays: int('creditExpiryDays', 0, 3650),
      manualApproval: on(body.manualApproval), blockSelf: on(body.blockSelf), notify: on(body.notify),
      shareUrl: String(body.shareUrl || '').trim().slice(0, 300), terms: String(body.terms || '').trim().slice(0, 2000),
    };
    if (next.shareUrl && !/^https?:\/\/\S+$/i.test(next.shareUrl)) errors.shareUrl = 'Enter a full web address starting with https://, e.g. https://tripquickly.com/?ref={code}';
    if (!next.packages && !next.hotels) errors.packages = 'Choose packages, hotels or both.';
    if (!next.referrer.value && !next.referee.value) errors['referrer.value'] = 'Give the sender, the receiver or both a reward.';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    await d.setConfig({ ...d.config(), settings: next });
    await audit({ action: 'referral.settings', user: actor, entityType: 'referral-settings', entityLabel: 'Referral settings', after: next });
    return settings();
  }

  /** Reward in minor units for a booking amount (minor). */
  function rewardFor(rule, bookingMinor) {
    if (!rule || !(rule.value > 0)) return 0;
    let amt = rule.type === 'percent' ? Math.round((bookingMinor * rule.value) / 100) : toMinor(rule.value);
    if (rule.max > 0) amt = Math.min(amt, toMinor(rule.max));
    return Math.max(0, amt);
  }
  /** "₹500" or "5% of the booking (up to ₹1,000)". */
  function rewardText(rule) {
    if (!rule || !(rule.value > 0)) return 'no reward';
    if (rule.type === 'percent') return `${rule.value}% of the booking${rule.max > 0 ? ` (up to ${money(toMinor(rule.max))})` : ''}`;
    return money(toMinor(rule.value));
  }

  // ── codes ───────────────────────────────────────────────────────────────────
  const normCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 24);
  function randomCode() {
    const s = settings();
    let r = '';
    for (let i = 0; i < s.codeLength; i++) r += ALPHABET[randomInt(ALPHABET.length)];
    return s.codePrefix ? `${s.codePrefix}-${r}` : r;
  }
  /** The customer's code (created the first time). */
  async function codeFor(customerId, { create = true, actor = null } = {}) {
    let c = await ReferralCode.findOne({ where: { customerId } });
    if (c || !create) return c;
    const cust = await W().models.WcCustomer.findByPk(customerId);
    if (!cust) throw notFound('Customer');
    for (let i = 0; i < 12; i++) {
      const code = randomCode();
      if (await ReferralCode.findOne({ where: { code } })) continue;
      try {
        c = await ReferralCode.create({ customerId, code, status: 'active', custom: false, uses: 0, rewarded: 0, earned: 0, createdById: actor?.id || null });
        return c;
      } catch (err) {
        const again = await ReferralCode.findOne({ where: { customerId } }); // created at the same moment by another request
        if (again) return again;
        if (i === 11) throw err;
      }
    }
    throw new HttpError(500, 'Could not create a unique referral code. Try again.');
  }
  /** Team sets a custom code (e.g. ASHA2026). */
  async function setCode(codeId, value, actor = null) {
    const c = await ReferralCode.findByPk(codeId);
    if (!c) throw notFound('Referral code');
    const code = normCode(value);
    if (!CODE_RE.test(code)) throw new ValidationError({ code: 'Use 4–20 letters, numbers or dashes, starting with a letter or number.' }, 'Use 4–20 letters, numbers or dashes, starting with a letter or number.');
    const taken = await ReferralCode.findOne({ where: { code } });
    if (taken && taken.id !== c.id) throw new ValidationError({ code: `${code} is already used by another customer.` }, `${code} is already used by another customer.`);
    const before = c.code;
    if (before === code) return c;
    Object.assign(c, { code, custom: true, updatedById: actor?.id || null });
    await c.save();
    await audit({ action: 'referral.code', user: actor, entityType: 'referral-code', entityId: c.id, entityLabel: code, before: { code: before }, after: { code } });
    return c;
  }
  async function setCodeStatus(codeId, status, reason = '', actor = null) {
    const c = await ReferralCode.findByPk(codeId);
    if (!c) throw notFound('Referral code');
    if (!['active', 'disabled'].includes(status)) throw new ValidationError({ status: 'Choose active or disabled.' }, 'Choose active or disabled.');
    Object.assign(c, { status, statusReason: status === 'disabled' ? String(reason || '').slice(0, 300) || null : null, updatedById: actor?.id || null });
    await c.save();
    await audit({ action: status === 'active' ? 'referral.code.enable' : 'referral.code.disable', user: actor, entityType: 'referral-code', entityId: c.id, entityLabel: c.code, meta: { reason: reason || null } });
    return c;
  }
  /** Codes for every customer who has none yet (returns how many were made). */
  async function generateAll(actor = null, { limit = 5000 } = {}) {
    const have = new Set((await ReferralCode.findAll({ attributes: ['customerId'] })).map((c) => c.customerId));
    const list = (await W().models.WcCustomer.findAll({ attributes: ['id'], limit: limit + have.size })).filter((c) => !have.has(c.id)).slice(0, limit);
    for (const c of list) await codeFor(c.id, { actor });
    if (list.length) await audit({ action: 'referral.codes.generate', user: actor, entityType: 'referral-code', entityLabel: `${list.length} codes` });
    return list.length;
  }

  /** Add to a code's counters (one field at a time: works on every database). */
  async function bump(codeId, changes) {
    for (const [field, by] of Object.entries(changes)) if (by) await ReferralCode.increment(field, { by, where: { id: codeId } });
  }

  // ── using a code ─────────────────────────────────────────────────────────────
  const fail = (key, message) => { throw new ValidationError({ [key]: message }, message); };
  const phoneOf = (p) => { const wc = d.wc(); return wc?.phone ? wc.phone(p) : (String(p || '').replace(/[^\d+]/g, '') || null); };

  async function activeCode(value) {
    const code = normCode(value);
    if (!code) fail('referralCode', 'Enter a referral code.');
    const c = await ReferralCode.findOne({ where: { code } });
    if (!c || c.status !== 'active') fail('referralCode', 'This referral code is not valid.');
    return c;
  }
  /** Earlier bookings of this person (to keep the programme for new customers). */
  async function hasBookedBefore({ customerId, email, phone, except = {} }) {
    const wc = W();
    const or = [];
    if (customerId) or.push({ customerId });
    if (email) or.push({ customerEmail: email });
    if (phone && wc.models.WcOrder.rawAttributes?.customerPhone) or.push({ customerPhone: phone });
    if (!or.length) return false;
    const orders = await wc.models.WcOrder.findAll({ where: { [Op.or]: or, status: { [Op.in]: PKG_LIVE } }, attributes: ['id'] });
    if (orders.some((o) => o.id !== except.orderId)) return true;
    const H = d.hotel()?.HotelBooking;
    if (H) {
      const hor = [];
      if (customerId) hor.push({ customerId });
      if (email) hor.push({ customerEmail: email });
      const bk = hor.length ? await H.findAll({ where: { [Op.or]: hor, status: { [Op.in]: HOTEL_LIVE } }, attributes: ['id'] }) : [];
      if (bk.some((b) => b.id !== except.bookingId)) return true;
    }
    return false;
  }

  /** Check a code before checkout. Never reveals the sender's contact details. */
  async function validate(value, { customerId = null, email = null, phone = null } = {}) {
    const s = settings();
    if (!s.active) fail('referralCode', 'The referral programme is not running right now.');
    const c = await activeCode(value);
    const owner = await W().models.WcCustomer.findByPk(c.customerId);
    const em = normEmail(email); const ph = phoneOf(phone);
    if (customerId && Number(customerId) === c.customerId) fail('referralCode', 'You cannot use your own referral code.');
    if (s.blockSelf && owner && ((em && normEmail(owner.email) === em) || (ph && owner.phoneE164 && owner.phoneE164 === ph))) fail('referralCode', 'You cannot use your own referral code.');
    if (customerId && (await Referral.findOne({ where: { refereeId: customerId } }))) fail('referralCode', 'A referral code has already been used for this customer.');
    return {
      code: c.code, referrer: owner?.firstName || 'A friend', reward: rewardText(s.referee), rewardFor: (amountRupees) => fromMinor(rewardFor(s.referee, toMinor(amountRupees))),
      message: `Code ${c.code} applied: you get ${rewardText(s.referee)} in your ${walletName()} after your first ${s.trigger === 'completed' ? 'trip' : 'booking'}${s.minBooking > 0 ? ` of ${money(toMinor(s.minBooking))} or more` : ''}.`,
    };
  }

  /**
   * Use a code for a receiver. Creates a pending referral (idempotent for the same receiver + code).
   * @returns {Promise<Referral>}
   */
  async function apply({ code: value, customerId = null, email = null, phone = null, name = null, source = 'checkout', orderId = null, bookingId = null, actor = null, ip = null }) {
    const s = settings();
    const v = await validate(value, { customerId, email, phone });
    const c = await ReferralCode.findOne({ where: { code: v.code } });
    const em = normEmail(email); const ph = phoneOf(phone);
    if (!customerId && !em && !ph) fail('email', 'Enter the email or mobile number of the person using the code.');
    // Same person already linked (by email / phone) to a referral?
    const or = [];
    if (em) or.push({ refereeEmail: em });
    if (ph) or.push({ refereePhone: ph });
    if (or.length) {
      const prev = await Referral.findOne({ where: { [Op.or]: or, status: { [Op.notIn]: ['rejected', 'expired'] } } });
      if (prev) {
        if (prev.codeId === c.id) { // same code again → link the customer / booking if new
          let changed = false;
          if (customerId && !prev.refereeId) { prev.refereeId = customerId; changed = true; }
          if (orderId && !prev.orderId) { prev.orderId = orderId; changed = true; }
          if (bookingId && !prev.bookingId) { prev.bookingId = bookingId; changed = true; }
          if (changed) await prev.save();
          return prev;
        }
        fail('referralCode', 'A referral code has already been used for this customer.');
      }
    }
    if (s.newCustomersOnly && (await hasBookedBefore({ customerId, email: em, phone: ph, except: { orderId, bookingId } }))) {
      fail('referralCode', 'Referral codes are for new customers — this customer has booked with us before.');
    }
    const r = await Referral.create({
      codeId: c.id, code: c.code, referrerId: c.customerId, refereeId: customerId || null, refereeEmail: em, refereePhone: ph, refereeName: name ? String(name).slice(0, 190) : null,
      status: 'pending', referrerReward: 0, refereeReward: 0, recovered: 0, shortfall: 0, source: ['checkout', 'api', 'admin'].includes(source) ? source : 'api', orderId, bookingId, ip: ip ? String(ip).slice(0, 64) : null,
      expiresAt: new Date(Date.now() + s.pendingDays * 86_400_000), createdById: actor?.id || null,
      notes: [{ at: new Date().toISOString(), by: actor?.email || (source === 'checkout' ? 'Checkout' : 'Store API'), text: `Code ${c.code} used${orderId ? ` on order #${orderId}` : bookingId ? ` on hotel booking #${bookingId}` : ''}.` }],
    });
    await bump(c.id, { uses: 1 });
    await audit({ action: 'referral.apply', user: actor, entityType: 'referral', entityId: r.id, entityLabel: c.code, after: { referrerId: r.referrerId, refereeId: r.refereeId, source: r.source } });
    return evaluate(r);
  }

  /** Link a referral that was started with only email / phone (Store API) to the customer who then books. */
  async function linkCustomer({ customerId, email, phone }) {
    if (!customerId) return null;
    if (await Referral.findOne({ where: { refereeId: customerId } })) return null;
    const or = [];
    const em = normEmail(email); const ph = phoneOf(phone);
    if (em) or.push({ refereeEmail: em });
    if (ph) or.push({ refereePhone: ph });
    if (!or.length) return null;
    const r = await Referral.findOne({ where: { refereeId: null, status: 'pending', [Op.or]: or } });
    if (!r) return null;
    if (r.referrerId === customerId) return null;
    r.refereeId = customerId;
    note(r, 'System', 'Linked to the customer who booked.');
    await r.save();
    return r;
  }

  // ── qualifying & rewarding ───────────────────────────────────────────────────
  function note(r, by, text) { r.notes = [...(Array.isArray(r.notes) ? r.notes : []), { at: new Date().toISOString(), by, text: String(text).slice(0, 500) }]; }

  /** The receiver's first booking that meets the trigger, or null. */
  async function qualifyingBooking(r) {
    const s = settings();
    if (!r.refereeId) return null;
    const since = new Date(new Date(r.createdAt).getTime() - 6 * 3600_000); // the booking the code was used on can be a little older
    const found = [];
    if (s.packages) {
      const where = { customerId: r.refereeId, status: { [Op.in]: PKG_STATUS[s.trigger] || PKG_STATUS.paid } };
      for (const o of await W().models.WcOrder.findAll({ where, order: [['createdAt', 'ASC']], limit: 20 })) {
        if (o.id !== r.orderId && new Date(o.createdAt) < since) continue;
        if (s.trigger === 'first-payment' && !(toMinor(o.amountPaid) > 0)) continue;
        if (toMinor(o.total) - toMinor(o.refundedTotal) < toMinor(s.minBooking)) continue;
        found.push({ type: 'package', id: o.id, number: o.number || `#${o.id}`, amount: toMinor(o.total) - toMinor(o.refundedTotal), at: new Date(o.createdAt) });
      }
    }
    const H = d.hotel()?.HotelBooking;
    if (s.hotels && H) {
      const statuses = s.trigger === 'completed' ? ['checked_out'] : ['confirmed', 'checked_in', 'checked_out'];
      for (const b of await H.findAll({ where: { customerId: r.refereeId, status: { [Op.in]: statuses } }, order: [['createdAt', 'ASC']], limit: 20 })) {
        if (b.id !== r.bookingId && new Date(b.createdAt) < since) continue;
        const paid = toMinor(b.amountPaid);
        if (s.trigger === 'first-payment' && !(paid > 0)) continue;
        if (s.trigger === 'paid' && !(b.paymentStatus === 'paid' || paid >= toMinor(b.total))) continue;
        const amount = toMinor(b.total) - toMinor(b.refundedTotal || 0);
        if (amount < toMinor(s.minBooking)) continue;
        found.push({ type: 'hotel', id: b.id, number: b.number || `#${b.id}`, amount, at: new Date(b.createdAt) });
      }
    }
    found.sort((a, b) => a.at - b.at);
    return found[0] || null;
  }

  /** How many rewards the sender may still get (Infinity = no limit). */
  async function referrerAllowance(referrerId) {
    const s = settings();
    let left = Infinity;
    if (!(s.maxPerReferrer > 0) && !(s.monthlyPerReferrer > 0)) return left;
    // Rewards the sender actually got (filtered here: decimal columns compare safely in JS).
    const got = (await Referral.findAll({ where: { referrerId, status: 'rewarded' }, attributes: ['id', 'referrerReward', 'rewardedAt'] })).filter((r) => toMinor(r.referrerReward) > 0);
    if (s.maxPerReferrer > 0) left = Math.min(left, s.maxPerReferrer - got.length);
    if (s.monthlyPerReferrer > 0) {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      left = Math.min(left, s.monthlyPerReferrer - got.filter((r) => r.rewardedAt && new Date(r.rewardedAt) >= start).length);
    }
    return Math.max(0, left);
  }

  /** Check a pending referral; credit when its booking qualifies (unless the team approves rewards). */
  async function evaluate(r, { actor = null } = {}) {
    if (!r || r.status !== 'pending') return r;
    const s = settings();
    if (!s.active) return r;
    if (r.expiresAt && new Date(r.expiresAt) < new Date()) return close(r, 'expired', `No qualifying booking within ${s.pendingDays} days.`, actor);
    const q = await qualifyingBooking(r);
    if (!q) return r;
    const allowance = await referrerAllowance(r.referrerId);
    Object.assign(r, {
      qualifyingType: q.type, qualifyingId: q.id, qualifyingNumber: q.number, qualifyingAmount: dec(q.amount), qualifiedAt: new Date(),
      referrerReward: dec(allowance > 0 ? rewardFor(s.referrer, q.amount) : 0), refereeReward: dec(rewardFor(s.referee, q.amount)),
      status: 'qualified',
    });
    note(r, actor?.email || 'System', `Qualified by ${q.type === 'hotel' ? 'hotel booking' : 'order'} ${q.number} (${money(q.amount)}).${allowance > 0 ? '' : ' The sender reached the referral limit — no sender reward.'}`);
    await r.save();
    if (s.manualApproval) return r;
    return reward(r, { actor });
  }
  async function evaluateFor(customerId) {
    if (!customerId) return null;
    const r = await Referral.findOne({ where: { refereeId: customerId, status: 'pending' } });
    return r ? evaluate(r) : null;
  }

  /** Credit both wallets (idempotent: wallet refs). */
  async function reward(r, { actor = null } = {}) {
    if (!['qualified', 'pending'].includes(r.status)) throw new HttpError(409, `This referral is ${REFERRAL_STATUSES[r.status] || r.status}.`);
    if (!r.qualifyingId) throw new HttpError(409, 'This referral has no qualifying booking yet.');
    const s = settings();
    const { wallet } = W();
    const opts = (who) => ({ kind: 'referral', reason: who === 'referrer' ? `Referral reward — ${r.refereeName || 'a friend'} booked with your code ${r.code}` : `Welcome reward — you joined with referral code ${r.code}`, actor, ref: `referral:${r.id}:${who}`, expiresInDays: s.creditExpiryDays, meta: { referralId: r.id } });
    const a = toMinor(r.referrerReward); const b = toMinor(r.refereeReward);
    if (a > 0) r.referrerTxnId = (await wallet.credit(r.referrerId, a, opts('referrer'))).id;
    if (b > 0 && r.refereeId) r.refereeTxnId = (await wallet.credit(r.refereeId, b, opts('referee'))).id;
    Object.assign(r, { status: 'rewarded', rewardedAt: new Date() });
    note(r, actor?.email || 'System', `Credited ${money(a)} to the sender and ${money(b)} to the receiver (${walletName()}).`);
    await r.save();
    await bump(r.codeId, { rewarded: 1, earned: fromMinor(a) });
    await audit({ action: 'referral.reward', user: actor, entityType: 'referral', entityId: r.id, entityLabel: r.code, after: { referrer: r.referrerReward, referee: r.refereeReward, booking: r.qualifyingNumber } });
    if (s.notify) await notifyRewarded(r).catch(() => {});
    await emit('referral.rewarded', { referral: r.get ? r.get({ plain: true }) : r, referrer: await person(r.referrerId), referee: await person(r.refereeId), referrerReward: Number(r.referrerReward), refereeReward: Number(r.refereeReward), wallet: walletName(), user: actor });
    return r;
  }

  /** Take both rewards back (cancellation, or by the team). Takes what is left in each wallet; the rest is recorded as a shortfall. */
  async function reverse(r, reason = '', { actor = null } = {}) {
    if (r.status !== 'rewarded') throw new HttpError(409, 'Only rewarded referrals can be reversed.');
    const { wallet } = W();
    let recovered = 0; let shortfall = 0;
    for (const [who, customerId, amount] of [['referrer', r.referrerId, toMinor(r.referrerReward)], ['referee', r.refereeId, toMinor(r.refereeReward)]]) {
      if (!(amount > 0) || !customerId) continue;
      const w = await wallet.walletOf(customerId, { create: false });
      const take = Math.min(amount, Math.max(0, toMinor(w?.balance || 0)));
      if (take > 0 && w?.status === 'active') {
        await wallet.debit(customerId, take, { kind: 'referral-reversal', reason: `Referral reward reversed${reason ? ` — ${reason}` : ''} (${r.code})`, actor, ref: `referral:${r.id}:${who}:reverse`, meta: { referralId: r.id } });
        recovered += take; shortfall += amount - take;
      } else shortfall += amount;
    }
    Object.assign(r, { status: 'reversed', reversedAt: new Date(), recovered: dec(recovered), shortfall: dec(shortfall), closedReason: String(reason || 'Reversed').slice(0, 300) });
    note(r, actor?.email || 'System', `Reversed${reason ? `: ${reason}` : ''}. Taken back ${money(recovered)}${shortfall ? `; ${money(shortfall)} could not be taken back (already spent)` : ''}.`);
    await r.save();
    await bump(r.codeId, { rewarded: -1, earned: -fromMinor(toMinor(r.referrerReward)) });
    await audit({ action: 'referral.reverse', user: actor, entityType: 'referral', entityId: r.id, entityLabel: r.code, meta: { reason: reason || null, recovered: dec(recovered), shortfall: dec(shortfall) } });
    if (settings().notify) await notifyReversed(r, reason).catch(() => {});
    await emit('referral.reversed', { referral: r.get ? r.get({ plain: true }) : r, referrer: await person(r.referrerId), referee: await person(r.refereeId), reason, wallet: walletName(), user: actor });
    return r;
  }

  async function close(r, status, reason, actor = null) {
    if (!['pending', 'qualified'].includes(r.status)) throw new HttpError(409, `This referral is ${REFERRAL_STATUSES[r.status] || r.status}.`);
    Object.assign(r, { status, closedReason: String(reason || '').slice(0, 300) || null });
    note(r, actor?.email || 'System', `${REFERRAL_STATUSES[status]}${reason ? `: ${reason}` : ''}.`);
    await r.save();
    await audit({ action: `referral.${status === 'rejected' ? 'reject' : 'expire'}`, user: actor, entityType: 'referral', entityId: r.id, entityLabel: r.code, meta: { reason: reason || null } });
    return r;
  }
  const reject = (r, reason, actor) => close(r, 'rejected', reason || 'Rejected by the team', actor);

  // ── booking events ───────────────────────────────────────────────────────────
  async function referralForBooking(type, id) {
    return Referral.findOne({ where: { qualifyingType: type, qualifyingId: id, status: { [Op.in]: ['qualified', 'rewarded'] } } });
  }
  /** Booking cancelled / refunded → reverse its reward when still inside the reverse window. */
  async function onCancelled(type, id, { actor = null, reason = '' } = {}) {
    const r = await referralForBooking(type, id);
    if (!r) return null;
    if (r.status === 'qualified') return close(r, 'rejected', `The qualifying ${type === 'hotel' ? 'booking' : 'order'} was cancelled.`, actor);
    if (r.lockedAt) return r;
    const s = settings();
    if (s.reverseDays > 0 && r.rewardedAt && Date.now() - new Date(r.rewardedAt).getTime() > s.reverseDays * 86_400_000) return r;
    return reverse(r, reason || `the ${type === 'hotel' ? 'hotel booking' : 'order'} ${r.qualifyingNumber} was cancelled`, { actor });
  }

  /** Background check (every few minutes): qualify pending referrals, expire old ones, make old rewards final. */
  async function sweep() {
    const s = settings();
    const out = { checked: 0, rewarded: 0, expired: 0, locked: 0 };
    if (!s.active) return out;
    for (const r of await Referral.findAll({ where: { status: 'pending' }, order: [['id', 'ASC']], limit: 500 })) {
      out.checked += 1;
      const before = r.status;
      try { await evaluate(r); } catch (err) { console.error(`[referral] #${r.id}:`, err.message); continue; }
      if (before !== r.status && r.status === 'rewarded') out.rewarded += 1;
      if (r.status === 'expired') out.expired += 1;
    }
    if (s.reverseDays > 0) {
      const cutoff = new Date(Date.now() - s.reverseDays * 86_400_000);
      const old = await Referral.findAll({ where: { status: 'rewarded', lockedAt: null, rewardedAt: { [Op.lt]: cutoff } }, limit: 1000 });
      for (const r of old) { r.lockedAt = new Date(); note(r, 'System', 'Reward is final (reverse window passed).'); await r.save(); out.locked += 1; }
    }
    return out;
  }

  // ── emails ──────────────────────────────────────────────────────────────────
  async function emailTo(customerId, subject, text) {
    if (!d.mail || !customerId) return;
    const c = await W().models.WcCustomer.findByPk(customerId);
    if (!c?.email) return;
    await d.mail({ to: c.email, subject, text: `Hi ${c.firstName || ''},\n\n${text}`, html: `<p>Hi ${esc(c.firstName || '')},</p><p>${esc(text)}</p>` });
  }
  async function notifyRewarded(r) {
    const a = toMinor(r.referrerReward); const b = toMinor(r.refereeReward);
    if (a > 0) await emailTo(r.referrerId, `${money(a)} added to your ${walletName()}`, `Thank you for referring a friend with your code ${r.code}. ${money(a)} is now in your ${walletName()} — use it for your next package or hotel booking.`);
    if (b > 0) await emailTo(r.refereeId, `${money(b)} welcome reward in your ${walletName()}`, `Welcome! You used referral code ${r.code}, so ${money(b)} is now in your ${walletName()} for your next package or hotel booking.`);
  }
  async function notifyReversed(r, reason) {
    const why = reason ? ` (${reason})` : '';
    if (toMinor(r.referrerReward) > 0) await emailTo(r.referrerId, `Referral reward reversed`, `The referral reward for code ${r.code} was taken back from your ${walletName()}${why}.`);
    if (toMinor(r.refereeReward) > 0) await emailTo(r.refereeId, `Welcome reward reversed`, `Your welcome reward was taken back from your ${walletName()}${why}.`);
  }

  // ── lists, numbers & charts ──────────────────────────────────────────────────
  async function list({ status = '', q = '', referrerId = null, page = 1, perPage = 30 } = {}) {
    const where = {};
    if (REFERRAL_STATUSES[status]) where.status = status;
    if (referrerId) where.referrerId = referrerId;
    const qq = String(q || '').trim().slice(0, 80);
    if (qq) where[Op.or] = [{ code: { [Op.like]: `%${qq.toUpperCase()}%` } }, { refereeEmail: { [Op.like]: `%${qq.toLowerCase()}%` } }, { refereeName: { [Op.like]: `%${qq}%` } }, { qualifyingNumber: { [Op.like]: `%${qq}%` } }];
    const [rows, total] = await Promise.all([Referral.findAll({ where, order: [['id', 'DESC']], limit: perPage, offset: (page - 1) * perPage }), Referral.count({ where })]);
    const counts = {};
    for (const k of Object.keys(REFERRAL_STATUSES)) counts[k] = await Referral.count({ where: { status: k } });
    return { rows, total, counts, customers: await customersOf(rows.flatMap((r) => [r.referrerId, r.refereeId])) };
  }
  async function listCodes({ q = '', status = '', page = 1, perPage = 30 } = {}) {
    const where = {};
    if (['active', 'disabled'].includes(status)) where.status = status;
    const qq = String(q || '').trim().slice(0, 80);
    let ids = null;
    if (qq) {
      const custs = await W().models.WcCustomer.findAll({ where: { [Op.or]: [{ email: { [Op.like]: `%${qq.toLowerCase()}%` } }, { firstName: { [Op.like]: `%${qq}%` } }, { lastName: { [Op.like]: `%${qq}%` } }, { phone: { [Op.like]: `%${qq}%` } }] }, attributes: ['id'], limit: 200 });
      ids = custs.map((c) => c.id);
      where[Op.or] = [{ code: { [Op.like]: `%${qq.toUpperCase()}%` } }, ...(ids.length ? [{ customerId: { [Op.in]: ids } }] : [])];
    }
    const [rows, total] = await Promise.all([ReferralCode.findAll({ where, order: [['rewarded', 'DESC'], ['uses', 'DESC'], ['id', 'DESC']], limit: perPage, offset: (page - 1) * perPage }), ReferralCode.count({ where })]);
    return { rows, total, customers: await customersOf(rows.map((r) => r.customerId)) };
  }
  async function customersOf(ids) {
    const u = [...new Set(ids.filter(Boolean))];
    if (!u.length) return new Map();
    return new Map((await W().models.WcCustomer.findAll({ where: { id: u }, paranoid: false })).map((c) => [c.id, c]));
  }

  /** Dashboard numbers: totals, last 12 weeks, funnel, top senders. Money in minor units. */
  async function dashboard({ weeks = 12 } = {}) {
    const all = await Referral.findAll({ attributes: ['id', 'status', 'referrerId', 'referrerReward', 'refereeReward', 'qualifyingAmount', 'createdAt', 'rewardedAt', 'recovered', 'shortfall'] });
    const sum = (list, k) => list.reduce((t, r) => t + toMinor(r[k]), 0);
    const rewarded = all.filter((r) => r.status === 'rewarded');
    const reversed = all.filter((r) => r.status === 'reversed');
    const by = Object.fromEntries(Object.keys(REFERRAL_STATUSES).map((k) => [k, all.filter((r) => r.status === k).length]));
    // Weekly: referrals started and rewards credited (Monday-based weeks).
    const monday = (dt) => { const x = new Date(dt); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
    const start = monday(new Date(Date.now() - (weeks - 1) * 7 * 86_400_000));
    const buckets = Array.from({ length: weeks }, (_, i) => ({ start: new Date(start.getTime() + i * 7 * 86_400_000), started: 0, rewarded: 0, credited: 0 }));
    const idx = (dt) => Math.floor((monday(dt).getTime() - start.getTime()) / (7 * 86_400_000));
    for (const r of all) {
      const i = idx(r.createdAt); if (i >= 0 && i < weeks) buckets[i].started += 1;
      if (r.rewardedAt && ['rewarded', 'reversed'].includes(r.status)) { const j = idx(r.rewardedAt); if (j >= 0 && j < weeks) { buckets[j].rewarded += 1; buckets[j].credited += toMinor(r.referrerReward) + toMinor(r.refereeReward); } }
    }
    const codes = await ReferralCode.count();
    const activeCodes = await ReferralCode.count({ where: { status: 'active' } });
    const sharers = new Set(all.map((r) => r.referrerId)).size;
    const topRows = await ReferralCode.findAll({ where: { uses: { [Op.gt]: 0 } }, order: [['rewarded', 'DESC'], ['uses', 'DESC']], limit: 8 });
    const cmap = await customersOf(topRows.map((r) => r.customerId));
    return {
      totals: {
        referrals: all.length, rewarded: rewarded.length, pending: by.pending, qualified: by.qualified, reversed: reversed.length, codes, activeCodes, sharers,
        credited: sum(rewarded, 'referrerReward') + sum(rewarded, 'refereeReward'), toReferrers: sum(rewarded, 'referrerReward'), toReferees: sum(rewarded, 'refereeReward'),
        bookings: sum(rewarded, 'qualifyingAmount'), recovered: sum(reversed, 'recovered'), shortfall: sum(reversed, 'shortfall'),
        conversion: all.length ? Math.round((rewarded.length / all.length) * 100) : 0,
      },
      byStatus: by,
      weekly: buckets.map((b) => ({ ...b, label: b.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) })),
      funnel: [
        { label: 'Customers with a code', value: activeCodes },
        { label: 'Shared and used', value: sharers },
        { label: 'Friends who used a code', value: all.length },
        { label: 'Friends who booked (rewarded)', value: rewarded.length + reversed.length },
      ],
      top: topRows.map((r) => ({ code: r.code, customerId: r.customerId, customer: cmap.get(r.customerId), uses: r.uses, rewarded: r.rewarded, earned: toMinor(r.earned) })),
    };
  }

  /** A customer's referral facts (customer page + Store API). */
  async function customerSummary(customerId, { create = false } = {}) {
    const code = await codeFor(customerId, { create });
    const made = code ? await Referral.findAll({ where: { referrerId: customerId }, order: [['id', 'DESC']], limit: 50 }) : [];
    const referredBy = await Referral.findOne({ where: { refereeId: customerId } });
    return {
      code, made, referredBy,
      earned: made.filter((r) => r.status === 'rewarded').reduce((t, r) => t + toMinor(r.referrerReward), 0),
      pending: made.filter((r) => ['pending', 'qualified'].includes(r.status)).length,
    };
  }
  /** Store API: by wallet key (the customer's private key). */
  async function publicInfo(walletKey) {
    const wc = W();
    const w = await wc.wallet.byKey(walletKey);
    const s = settings();
    const sum = await customerSummary(w.customerId, { create: s.active });
    return {
      active: s.active, code: sum.code?.status === 'active' ? sum.code.code : null,
      shareUrl: sum.code && s.shareUrl ? s.shareUrl.replace('{code}', encodeURIComponent(sum.code.code)) : null,
      youGet: rewardText(s.referrer), friendGets: rewardText(s.referee), terms: s.terms,
      referrals: sum.made.map((r) => ({ status: r.status, label: REFERRAL_STATUSES[r.status], friend: r.refereeName ? String(r.refereeName).split(' ')[0] : 'A friend', reward: Number(r.referrerReward), at: r.createdAt, rewardedAt: r.rewardedAt })),
      earned: fromMinor(sum.earned), pending: sum.pending, wallet: walletName(),
    };
  }
  function program() {
    const s = settings();
    return {
      active: s.active, youGet: rewardText(s.referrer), friendGets: rewardText(s.referee), when: TRIGGERS[s.trigger], minBooking: s.minBooking,
      appliesTo: [s.packages && 'packages', s.hotels && 'hotels'].filter(Boolean), newCustomersOnly: s.newCustomersOnly, creditExpiryDays: s.creditExpiryDays, terms: s.terms, wallet: walletName(),
    };
  }

  return {
    settings, saveSettings, rewardFor, rewardText, codeFor, setCode, setCodeStatus, generateAll, validate, apply, linkCustomer,
    qualifyingBooking, evaluate, evaluateFor, reward, reverse, reject, onCancelled, sweep, list, listCodes, dashboard, customerSummary, publicInfo, program,
  };
}

export default createReferralService;
