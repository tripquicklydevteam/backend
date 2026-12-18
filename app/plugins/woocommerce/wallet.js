/**
 * Customer wallet
 * ───────────────
 * One wallet per customer (WcCustomer), shared by packages and hotels.
 *   • Ledger: every credit / debit is a permanent entry (WcWalletTxn) with the balance after it. Nothing is edited or deleted.
 *   • Credits: cancellation refunds, refunds "to wallet", team credits (goodwill, corrections). Each credit expires after the
 *     days set in Settings → Wallet (0 = never); the customer is emailed before credit expires. Use is first-expiring-first.
 *   • Debits: paying a package or hotel booking (part or all), team debits, expiry, withdrawals.
 *   • Withdrawals: the customer asks to take money out to UPI / bank; the amount is held at once, the team approves and
 *     marks it paid (with the UTR) or rejects it (the amount comes back).
 *   • The customer reaches the wallet with a secret wallet key (shown on their order / booking in the Store API).
 * Money is handled in minor units (paise) inside; the database keeps decimals.
 */
import { Op } from 'sequelize';
import config from '../../config/index.js';
import mailService from '../../services/mailService.js';
import { HttpError, ValidationError, notFound } from '../../services/errors.js';
import { randomToken } from '../../services/crypto.js';
import { toMinor, fromMinor } from './service.js';

export const WALLET_KINDS = {
  cancellation: 'Cancellation refund', refund: 'Refund to TripQuickly Wallet', adjustment: 'Team adjustment', promo: 'Promotional credit',
  payment: 'Paid for a booking', expiry: 'Credit expired', withdrawal: 'Withdrawal', 'withdrawal-reversal': 'Withdrawal returned',
  referral: 'Referral reward', 'referral-reversal': 'Referral reward reversed',
};
export const WITHDRAWAL_STATUSES = { requested: 'Requested', approved: 'Approved', paid: 'Paid out', rejected: 'Rejected', cancelled: 'Cancelled' };
/** Name customers see everywhere (admin-editable in Settings → Wallet). */
export const DEFAULT_WALLET_NAME = 'TripQuickly Wallet';
let currentName = DEFAULT_WALLET_NAME;
/** Current wallet name for other modules (hotel views) that have no wallet object. */
export const walletDisplayName = () => currentName;
export const DEFAULT_WALLET = { name: DEFAULT_WALLET_NAME, enabled: true, expiryDays: 365, expiryWarnDays: 30, maxUsePercent: 100, withdrawals: true, minWithdrawal: 100, useForPackages: true, useForHotels: true };

const dec = (minor) => fromMinor(minor).toFixed(2);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function createWallet({ ctx, models, wc }) {
  const { WcWallet, WcWalletTxn, WcWithdrawal, WcCustomer } = models;
  const cfg = () => ctx.config();
  const settings = () => { const s = { ...DEFAULT_WALLET, ...(cfg().wallet || {}) }; if (!String(s.name || '').trim()) s.name = DEFAULT_WALLET_NAME; currentName = s.name; return s; };
  /** The wallet's display name, e.g. "TripQuickly Wallet". */
  const name = () => settings().name;
  const msg = (key, vars, fallback) => (wc.messages ? wc.messages.text(key, { wallet: name(), ...vars }) : fallback);

  async function saveSettings(body = {}, actor = null) {
    const on = (v) => v === true || v === 'on' || v === 'true' || v === 'yes';
    const errors = {};
    const int = (k, min, max) => { const n = Number(body[k]); if (!Number.isInteger(n) || n < min || n > max) errors[k] = `Enter a whole number from ${min} to ${max}.`; return n; };
    const walletName = String(body.name ?? settings().name).replace(/\s+/g, ' ').trim();
    if (walletName.length < 2 || walletName.length > 60) errors.name = 'Enter a name of 2 to 60 characters, e.g. TripQuickly Wallet.';
    const next = {
      name: walletName,
      enabled: on(body.enabled), expiryDays: int('expiryDays', 0, 3650), expiryWarnDays: int('expiryWarnDays', 0, 365), maxUsePercent: int('maxUsePercent', 1, 100),
      withdrawals: on(body.withdrawals), minWithdrawal: Number(body.minWithdrawal), useForPackages: on(body.useForPackages), useForHotels: on(body.useForHotels),
    };
    if (!Number.isFinite(next.minWithdrawal) || next.minWithdrawal < 0) errors.minWithdrawal = 'Enter an amount (0 or more).';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    await ctx.setConfig({ ...cfg(), wallet: next });
    await wc.audit({ action: 'wallet.settings', user: actor, entityType: 'wc-settings', entityLabel: next.name || 'Wallet', after: next });
    return settings();
  }

  /** The customer's wallet (created on first use). */
  async function walletOf(customerId, { create = true } = {}) {
    if (!customerId) return null;
    let w = await WcWallet.findOne({ where: { customerId } });
    if (!w && create) w = await WcWallet.create({ customerId, balance: 0, currency: cfg().currency || 'INR', walletKey: `wlt_${randomToken(24)}`, status: 'active' });
    return w;
  }
  const byKey = async (key) => {
    const w = key ? await WcWallet.findOne({ where: { walletKey: String(key).slice(0, 64) } }) : null;
    if (!w) throw notFound('Wallet');
    return w;
  };

  /** Make sure the ledger and the balance agree (used by tests / admin check). */
  async function recount(wallet) {
    const rows = await WcWalletTxn.findAll({ where: { walletId: wallet.id } });
    return rows.reduce((t, r) => t + (r.type === 'credit' ? 1 : -1) * toMinor(r.amount), 0);
  }

  /**
   * Add money. amount in minor units. Idempotent with `ref` (the same ref is never credited twice).
   * kind: cancellation | refund | adjustment | promo | withdrawal-reversal
   */
  async function credit(customerId, amount, { kind = 'adjustment', reason = '', orderId = null, bookingId = null, withdrawalId = null, actor = null, ref = null, expiresInDays, meta = null } = {}) {
    const amt = Math.round(Number(amount));
    if (!customerId) throw new ValidationError({ customer: 'This booking has no customer to credit.' }, 'This booking has no customer to credit.');
    if (!amt || amt <= 0) throw new ValidationError({ amount: 'Enter an amount.' }, 'Enter an amount.');
    if (ref) { const dup = await WcWalletTxn.findOne({ where: { ref } }); if (dup) return dup; }
    const s = settings();
    const days = expiresInDays === undefined ? (kind === 'withdrawal-reversal' ? 0 : Number(s.expiryDays) || 0) : Number(expiresInDays) || 0;
    return ctx.sequelize.transaction(async (transaction) => {
      const w0 = await walletOf(customerId);
      const w = (await WcWallet.findByPk(w0.id, { transaction, lock: transaction?.LOCK?.UPDATE })) || w0;
      const balance = toMinor(w.balance) + amt;
      const t = await WcWalletTxn.create({
        walletId: w.id, customerId, type: 'credit', kind, amount: dec(amt), balanceAfter: dec(balance), remaining: dec(amt),
        expiresAt: days > 0 ? new Date(Date.now() + days * 86_400_000) : null, orderId, bookingId, withdrawalId,
        reason: reason ? String(reason).slice(0, 500) : null, ref, createdById: actor?.id || null, meta,
      }, { transaction });
      w.balance = dec(balance);
      await w.save({ transaction });
      return t;
    }).then(async (t) => {
      await wc.audit({ action: 'wallet.credit', user: actor, entityType: 'wc-wallet', entityId: t.walletId, entityLabel: `Customer #${customerId}`, after: { amount: t.amount, kind, balance: t.balanceAfter }, meta: { orderId, bookingId, reason: reason || null } });
      await ctx.hooks.run('wc.walletChanged', { customerId, txn: t, user: actor });
      return t;
    });
  }

  /** Take money. Uses the credits that expire first. Throws when the balance is too low. */
  async function debit(customerId, amount, { kind = 'payment', reason = '', orderId = null, bookingId = null, withdrawalId = null, actor = null, ref = null, meta = null } = {}) {
    const amt = Math.round(Number(amount));
    if (!amt || amt <= 0) throw new ValidationError({ amount: 'Enter an amount.' }, 'Enter an amount.');
    if (ref) { const dup = await WcWalletTxn.findOne({ where: { ref } }); if (dup) return dup; }
    const t = await ctx.sequelize.transaction(async (transaction) => {
      const w0 = await walletOf(customerId, { create: false });
      if (!w0) throw new ValidationError({ wallet: msg('wallet.empty', {}, 'There is no money in this wallet.') }, msg('wallet.empty', {}, 'There is no money in this wallet.'));
      const w = (await WcWallet.findByPk(w0.id, { transaction, lock: transaction?.LOCK?.UPDATE })) || w0;
      if (w.status !== 'active' && kind !== 'expiry') throw new HttpError(409, msg('wallet.frozen', {}, 'This wallet is on hold. Please contact us.'));
      if (toMinor(w.balance) < amt) {
        const m = msg('wallet.low', { balance: wc.money(toMinor(w.balance), w.currency) }, `Not enough money in the wallet (balance ${wc.money(toMinor(w.balance), w.currency)}).`);
        throw new ValidationError({ wallet: m }, m);
      }
      // Use credits: soonest expiry first, then oldest.
      const lots = (await WcWalletTxn.findAll({ where: { walletId: w.id, type: 'credit', remaining: { [Op.ne]: null } }, transaction })).filter((l) => toMinor(l.remaining) > 0);
      lots.sort((a, b) => (a.expiresAt ? a.expiresAt.getTime() : Infinity) - (b.expiresAt ? b.expiresAt.getTime() : Infinity) || a.id - b.id);
      let left = amt;
      const used = [];
      for (const lot of lots) {
        if (!left) break;
        const take = Math.min(left, toMinor(lot.remaining));
        if (!take) continue;
        lot.remaining = dec(toMinor(lot.remaining) - take);
        await lot.save({ transaction });
        used.push({ id: lot.id, amount: fromMinor(take) });
        left -= take;
      }
      const balance = toMinor(w.balance) - amt;
      const row = await WcWalletTxn.create({
        walletId: w.id, customerId, type: 'debit', kind, amount: dec(amt), balanceAfter: dec(balance), remaining: null, orderId, bookingId, withdrawalId,
        reason: reason ? String(reason).slice(0, 500) : null, ref, createdById: actor?.id || null, meta: { ...(meta || {}), used },
      }, { transaction });
      w.balance = dec(balance);
      await w.save({ transaction });
      return row;
    });
    await wc.audit({ action: 'wallet.debit', user: actor, entityType: 'wc-wallet', entityId: t.walletId, entityLabel: `Customer #${customerId}`, after: { amount: t.amount, kind, balance: t.balanceAfter }, meta: { orderId, bookingId, reason: reason || null } });
    await ctx.hooks.run('wc.walletChanged', { customerId, txn: t, user: actor });
    return t;
  }

  /** Team credit / debit with a reason (Customers → customer → Wallet). */
  async function adjust(customerId, { type, amount, reason, expiresInDays, kind }, actor) {
    const r = String(reason || '').trim();
    const errors = {};
    if (!['credit', 'debit'].includes(type)) errors.type = 'Choose add or deduct.';
    if (!(toMinor(amount) > 0)) errors.amount = 'Enter an amount.';
    if (r.length < 3) errors.reason = 'Give a reason (the customer sees it in their statement).';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    if (!(await WcCustomer.findByPk(customerId))) throw notFound('Customer');
    return type === 'credit'
      ? credit(customerId, toMinor(amount), { kind: kind === 'promo' ? 'promo' : 'adjustment', reason: r, actor, expiresInDays: expiresInDays === '' || expiresInDays === undefined ? undefined : Number(expiresInDays) })
      : debit(customerId, toMinor(amount), { kind: 'adjustment', reason: r, actor });
  }

  async function setStatus(customerId, status, actor) {
    const w = await walletOf(customerId);
    if (!['active', 'frozen'].includes(status)) throw new ValidationError({ status: 'Choose active or on hold.' }, 'Choose active or on hold.');
    await w.update({ status });
    await wc.audit({ action: 'wallet.status', user: actor, entityType: 'wc-wallet', entityId: w.id, entityLabel: `Customer #${customerId}`, after: { status } });
    return w;
  }

  /** Balance + what expires soon + last entries. */
  async function summary(customerId, { limit = 20, offset = 0 } = {}) {
    const w = await walletOf(customerId, { create: false });
    if (!w) return { balance: 0, currency: cfg().currency || 'INR', status: 'active', txns: [], total: 0, expiring: [], withdrawals: [], wallet: null };
    const where = { walletId: w.id };
    const [txns, total, lots, withdrawals] = await Promise.all([
      WcWalletTxn.findAll({ where, order: [['id', 'DESC']], limit, offset }),
      WcWalletTxn.count({ where }),
      WcWalletTxn.findAll({ where: { walletId: w.id, type: 'credit', remaining: { [Op.ne]: null }, expiresAt: { [Op.ne]: null } }, order: [['expiresAt', 'ASC']] }).then((r) => r.filter((l) => toMinor(l.remaining) > 0)),
      WcWithdrawal.findAll({ where: { walletId: w.id }, order: [['id', 'DESC']], limit: 20 }),
    ]);
    return { wallet: w, balance: toMinor(w.balance), currency: w.currency, status: w.status, txns, total, expiring: lots.map((l) => ({ amount: toMinor(l.remaining), expiresAt: l.expiresAt })), withdrawals };
  }

  /** Store API view of a wallet (by its key). */
  async function publicWallet(key, { limit = 50 } = {}) {
    const w = await byKey(key);
    const s = await summary(w.customerId, { limit });
    const st = settings();
    return {
      name: st.name, balance: fromMinor(s.balance), currency: s.currency, status: s.status,
      expiring: s.expiring.slice(0, 10).map((e) => ({ amount: fromMinor(e.amount), expiresAt: e.expiresAt })),
      transactions: s.txns.map((t) => ({ id: t.id, type: t.type, kind: t.kind, label: WALLET_KINDS[t.kind] || t.kind, amount: Number(t.amount), balanceAfter: Number(t.balanceAfter), reason: t.reason, orderId: t.orderId, bookingId: t.bookingId, expiresAt: t.expiresAt, at: t.createdAt })),
      withdrawals: s.withdrawals.map((x) => ({ id: x.id, amount: Number(x.amount), status: x.status, label: WITHDRAWAL_STATUSES[x.status], method: x.method, payout: maskPayout(x.payout), at: x.createdAt, paidAt: x.paidAt, payoutRef: x.payoutRef })),
      rules: { canWithdraw: st.withdrawals && s.status === 'active', minWithdrawal: st.minWithdrawal, maxUsePercent: st.maxUsePercent, expiryDays: st.expiryDays, useForPackages: st.useForPackages, useForHotels: st.useForHotels },
    };
  }

  // ── paying with the wallet ──────────────────────────────────────────────────
  /**
   * How much of `totalMinor` the wallet may pay. `request`: amount asked (minor) or 'max'.
   * → { customerId, amount } (amount 0 when nothing can be used)
   */
  async function usable({ key, customerId, request = 'max', totalMinor, scope = 'package' }) {
    const s = settings();
    if (!s.enabled || (scope === 'package' && !s.useForPackages) || (scope === 'hotel' && !s.useForHotels)) throw new ValidationError({ wallet: msg('wallet.notAllowed', {}, 'The wallet cannot be used for this booking.') }, msg('wallet.notAllowed', {}, 'The wallet cannot be used for this booking.'));
    const w = key ? await byKey(key) : await walletOf(customerId, { create: false });
    if (!w) return { customerId, amount: 0 };
    if (w.status !== 'active') throw new HttpError(409, msg('wallet.frozen', {}, 'This wallet is on hold. Please contact us.'));
    const cap = Math.floor((totalMinor * (Number(s.maxUsePercent) || 100)) / 100);
    const want = request === 'max' || request === undefined || request === null || request === '' ? Infinity : toMinor(request);
    if (Number.isFinite(want) && want > toMinor(w.balance)) {
      const m = msg('wallet.low', { balance: wc.money(toMinor(w.balance), w.currency) }, `Not enough money in the wallet (balance ${wc.money(toMinor(w.balance), w.currency)}).`);
      throw new ValidationError({ wallet: m }, m);
    }
    return { customerId: w.customerId, wallet: w, amount: Math.max(0, Math.min(want, toMinor(w.balance), cap, totalMinor)) };
  }

  // ── expiry ──────────────────────────────────────────────────────────────────
  let lastSweep = 0;
  async function sweep({ force = false, now = new Date() } = {}) {
    if (!force && Date.now() - lastSweep < 55 * 60_000) return { skipped: true };
    lastSweep = Date.now();
    const s = settings();
    let expired = 0;
    let warned = 0;
    const due = (await WcWalletTxn.findAll({ where: { type: 'credit', remaining: { [Op.ne]: null }, expiresAt: { [Op.lte]: now } }, limit: 5000 })).filter((l) => toMinor(l.remaining) > 0);
    for (const lot of due) {
      const amt = toMinor(lot.remaining);
      const w = await WcWallet.findByPk(lot.walletId);
      if (!w || !amt) continue;
      const take = Math.min(amt, toMinor(w.balance));
      await ctx.sequelize.transaction(async (transaction) => {
        lot.remaining = dec(0);
        await lot.save({ transaction });
        if (take > 0) {
          const balance = toMinor(w.balance) - take;
          await WcWalletTxn.create({ walletId: w.id, customerId: w.customerId, type: 'debit', kind: 'expiry', amount: dec(take), balanceAfter: dec(balance), remaining: null, reason: `Credit of ${fmtDay(lot.createdAt)} expired`, ref: `expiry:${lot.id}`, meta: { lot: lot.id } }, { transaction });
          w.balance = dec(balance);
          await w.save({ transaction });
        }
      });
      if (take > 0) expired += 1;
    }
    if (Number(s.expiryWarnDays) > 0) {
      const soon = new Date(now.getTime() + Number(s.expiryWarnDays) * 86_400_000);
      const lots = (await WcWalletTxn.findAll({ where: { type: 'credit', remaining: { [Op.ne]: null }, expiresAt: { [Op.gt]: now, [Op.lte]: soon }, expiryWarnedAt: null }, limit: 2000 })).filter((l) => toMinor(l.remaining) > 0);
      const byCustomer = new Map();
      for (const l of lots) (byCustomer.get(l.customerId) || byCustomer.set(l.customerId, []).get(l.customerId)).push(l);
      for (const [customerId, list] of byCustomer) {
        const c = await WcCustomer.findByPk(customerId);
        const total = list.reduce((t, l) => t + toMinor(l.remaining), 0);
        const first = list.map((l) => l.expiresAt).sort((a, b) => a - b)[0];
        if (c?.email && cfg().sendEmails !== false) {
          const subject = `${wc.money(total)} in your ${name()} expires on ${fmtDay(first)}`;
          await mailService.send({ to: c.email, subject, text: `Hi ${c.firstName || ''},\n\n${wc.money(total)} of your ${name()} balance expires on ${fmtDay(first)}. Use it for a package or hotel booking before then.`, html: `<p>Hi ${esc(c.firstName || '')},</p><p><strong>${esc(wc.money(total))}</strong> of your ${esc(name())} balance expires on <strong>${esc(fmtDay(first))}</strong>. Use it for a package or hotel booking before then.</p>` }).catch(() => {});
        }
        for (const l of list) await l.update({ expiryWarnedAt: now });
        warned += 1;
      }
    }
    return { expired, warned };
  }
  const brand = () => cfg().storeName || config.brand?.name || config.appName || 'Trip Quickly';
  const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

  // ── withdrawals ─────────────────────────────────────────────────────────────
  const maskPayout = (p) => {
    if (!p) return null;
    if (p.upiId) return { upiId: String(p.upiId).replace(/^(.{2}).*(@.*)$/, '$1•••$2') };
    return { accountName: p.accountName, accountNumber: p.accountNumber ? `••••${String(p.accountNumber).slice(-4)}` : null, ifsc: p.ifsc, bankName: p.bankName || null };
  };
  /** Customer (or team on their behalf) asks to withdraw. The amount is held at once. */
  async function requestWithdrawal({ key, customerId, amount, method, upiId, accountName, accountNumber, ifsc, bankName, note }, actor = null) {
    const s = settings();
    const w = key ? await byKey(key) : await walletOf(customerId, { create: false });
    if (!w) throw notFound('Wallet');
    if (!s.withdrawals) throw new HttpError(409, msg('wallet.noWithdrawals', {}, 'Withdrawals are not available — use the balance for your next booking.'));
    const errors = {};
    const amt = toMinor(amount);
    if (!(amt > 0)) errors.amount = 'Enter the amount to withdraw.';
    else if (amt < toMinor(s.minWithdrawal)) errors.amount = msg('wallet.minWithdrawal', { min: wc.money(toMinor(s.minWithdrawal)) }, `The minimum withdrawal is ${wc.money(toMinor(s.minWithdrawal))}.`);
    else if (amt > toMinor(w.balance)) errors.amount = msg('wallet.low', { balance: wc.money(toMinor(w.balance)) }, `Not enough money in the wallet (balance ${wc.money(toMinor(w.balance))}).`);
    let payout = null;
    if (method === 'upi') {
      const id = String(upiId || '').trim();
      if (!/^[\w.\-]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$/.test(id)) errors.upiId = 'Enter a valid UPI id (name@bank).';
      payout = { upiId: id };
    } else if (method === 'bank') {
      const acc = String(accountNumber || '').replace(/\s/g, '');
      const code = String(ifsc || '').trim().toUpperCase();
      if (String(accountName || '').trim().length < 3) errors.accountName = 'Enter the account holder name.';
      if (!/^\d{9,18}$/.test(acc)) errors.accountNumber = 'Enter a valid account number (9–18 digits).';
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) errors.ifsc = 'Enter a valid IFSC code (e.g. HDFC0001234).';
      payout = { accountName: String(accountName).trim().slice(0, 120), accountNumber: acc, ifsc: code, bankName: String(bankName || '').trim().slice(0, 120) || null };
    } else errors.method = 'Choose UPI or bank transfer.';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const open = await WcWithdrawal.count({ where: { walletId: w.id, status: { [Op.in]: ['requested', 'approved'] } } });
    if (open >= 3) throw new HttpError(409, 'You already have withdrawals waiting — please wait until they are paid.');
    const x = await WcWithdrawal.create({ walletId: w.id, customerId: w.customerId, amount: dec(amt), status: 'requested', method, payout, note: note ? String(note).slice(0, 500) : null });
    await debit(w.customerId, amt, { kind: 'withdrawal', withdrawalId: x.id, reason: `Withdrawal #${x.id} to ${method === 'upi' ? 'UPI' : 'bank'}`, actor, ref: `withdraw:${x.id}` });
    await alertTeam(`Wallet withdrawal #${x.id} requested: ${wc.money(amt)}`, `Customer #${w.customerId} asked to withdraw ${wc.money(amt)} to ${method === 'upi' ? 'UPI' : 'bank'}. Approve or reject it in WooCommerce → TripQuickly Wallet → Withdrawals.`);
    return x;
  }
  /** Team decision: approve | paid (with UTR) | reject (amount back to the wallet). */
  async function decideWithdrawal(id, { action, payoutRef, note }, actor) {
    const x = await WcWithdrawal.findByPk(Number(id));
    if (!x) throw notFound('Withdrawal');
    const from = x.status;
    if (action === 'approve') {
      if (from !== 'requested') throw new HttpError(409, 'Only requested withdrawals can be approved.');
      await x.update({ status: 'approved', decidedById: actor?.id || null, decidedAt: new Date(), note: note ? String(note).slice(0, 500) : x.note });
    } else if (action === 'paid') {
      if (!['requested', 'approved'].includes(from)) throw new HttpError(409, 'This withdrawal is already closed.');
      const ref = String(payoutRef || '').trim();
      if (ref.length < 4) throw new ValidationError({ payoutRef: 'Enter the UTR / transfer reference.' }, 'Enter the UTR / transfer reference.');
      await x.update({ status: 'paid', payoutRef: ref.slice(0, 120), paidAt: new Date(), decidedById: actor?.id || null, decidedAt: x.decidedAt || new Date() });
      await notifyCustomer(x, `${wc.money(toMinor(x.amount))} has been sent to your ${x.method === 'upi' ? 'UPI id' : 'bank account'} (reference ${ref}).`);
    } else if (action === 'reject') {
      if (!['requested', 'approved'].includes(from)) throw new HttpError(409, 'This withdrawal is already closed.');
      const why = String(note || '').trim();
      if (why.length < 3) throw new ValidationError({ note: 'Give a reason for the customer.' }, 'Give a reason for the customer.');
      await x.update({ status: 'rejected', note: why.slice(0, 500), decidedById: actor?.id || null, decidedAt: new Date() });
      await credit(x.customerId, toMinor(x.amount), { kind: 'withdrawal-reversal', withdrawalId: x.id, reason: `Withdrawal #${x.id} not paid: ${why.slice(0, 200)}`, actor, ref: `withdraw-back:${x.id}`, expiresInDays: 0 });
      await notifyCustomer(x, `Your withdrawal of ${wc.money(toMinor(x.amount))} could not be paid (${why}). The amount is back in your wallet.`);
    } else throw new ValidationError({ action: 'Choose approve, paid or reject.' }, 'Choose approve, paid or reject.');
    await wc.audit({ action: `wallet.withdrawal.${action}`, user: actor, entityType: 'wc-withdrawal', entityId: x.id, entityLabel: `Withdrawal #${x.id}`, before: { status: from }, after: { status: x.status, payoutRef: x.payoutRef } });
    return x;
  }
  async function notifyCustomer(x, text) {
    const c = await WcCustomer.findByPk(x.customerId);
    if (!c?.email || cfg().sendEmails === false) return;
    await mailService.send({ to: c.email, subject: `${name()} — withdrawal #${x.id}`, text: `Hi ${c.firstName || ''},\n\n${text}`, html: `<p>Hi ${esc(c.firstName || '')},</p><p>${esc(text)}</p>` }).catch(() => {});
  }
  async function alertTeam(subject, text) {
    const to = cfg().adminEmail;
    if (!to || cfg().sendEmails === false) return;
    await mailService.send({ to, subject: `[${brand()}] ${subject}`, text, html: `<p>${esc(text)}</p>` }).catch(() => {});
  }

  /** Lists for the admin Wallets page. */
  async function listWallets({ q = '', page = 1, perPage = 30 } = {}) {
    const where = { balance: { [Op.gt]: 0 } };
    const rows = await WcWallet.findAll({ where, order: [['balance', 'DESC']], limit: perPage, offset: (page - 1) * perPage });
    const total = await WcWallet.count({ where });
    const customers = rows.length ? await WcCustomer.findAll({ where: { id: rows.map((r) => r.customerId) }, paranoid: false }) : [];
    const sum = (await WcWallet.findAll({ where, attributes: ['balance'] })).reduce((t, r) => t + toMinor(r.balance), 0);
    let list = rows.map((w) => ({ w, c: customers.find((c) => c.id === w.customerId) }));
    if (q) { const s = q.toLowerCase(); list = list.filter(({ c }) => `${c?.firstName || ''} ${c?.lastName || ''} ${c?.email || ''} ${c?.phone || ''}`.toLowerCase().includes(s)); }
    return { list, total, sum };
  }
  async function listTxns({ page = 1, perPage = 50, kind = '' } = {}) {
    const where = kind ? { kind } : {};
    const [rows, total] = await Promise.all([WcWalletTxn.findAll({ where, order: [['id', 'DESC']], limit: perPage, offset: (page - 1) * perPage }), WcWalletTxn.count({ where })]);
    const customers = rows.length ? await WcCustomer.findAll({ where: { id: [...new Set(rows.map((r) => r.customerId))] }, paranoid: false }) : [];
    return { rows: rows.map((t) => ({ t, c: customers.find((c) => c.id === t.customerId) })), total };
  }
  async function listWithdrawals({ status = '' } = {}) {
    const where = status ? { status } : {};
    const rows = await WcWithdrawal.findAll({ where, order: [['id', 'DESC']], limit: 200 });
    const customers = rows.length ? await WcCustomer.findAll({ where: { id: [...new Set(rows.map((r) => r.customerId))] }, paranoid: false }) : [];
    return rows.map((x) => ({ x, c: customers.find((c) => c.id === x.customerId) }));
  }

  return { name, settings, saveSettings, walletOf, byKey, credit, debit, adjust, setStatus, summary, publicWallet, usable, sweep, requestWithdrawal, decideWithdrawal, listWallets, listTxns, listWithdrawals, recount, maskPayout };
}
