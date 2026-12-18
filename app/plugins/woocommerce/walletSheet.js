/**
 * TripQuickly Wallet — balance sheet
 * ───────────────────────────────────
 * For a period (default: this financial year, April–March, in the app's time zone):
 *   Opening balance  +  Credits in the period  −  Debits in the period  =  Closing balance
 *
 *  • All customers: one row per customer with a wallet, totals, and the movement by kind
 *    (cancellation refunds, team credits, payments, withdrawals, expiry …).
 *  • Single customer: the statement — opening balance, every entry with its running balance, closing balance.
 *
 * Built from the ledger (WcWalletTxn), which is never edited, so any past period can be reproduced.
 * Ledger check: the running total must match each entry's "balance after", and — for a period that ends today —
 * the wallet's current balance. Any difference is listed so the team can look into it.
 */
import { Op } from 'sequelize';
import config from '../../config/index.js';
import { notFound } from '../../services/errors.js';
import dataTransferService from '../../services/dataTransferService.js';
import { MASK, maskContact } from './access.js';
import { WALLET_KINDS } from './wallet.js';
import { toMinor } from './service.js';

export const PERIODS = {
  month: 'This month', 'last-month': 'Last month', quarter: 'This quarter', fy: 'This financial year', 'last-fy': 'Last financial year', all: 'All time', custom: 'Custom dates',
};
export const SHOW = { active: 'With a balance or entries', balance: 'With money at the end', moved: 'With entries in the period', all: 'Every wallet' };
export const SORTS = { closing: 'Closing balance (high → low)', name: 'Customer name', credits: 'Credits (high → low)', debits: 'Debits (high → low)', entries: 'Most entries' };
const CREDIT_KINDS = ['cancellation', 'refund', 'promo', 'referral', 'adjustment', 'withdrawal-reversal'];
const DEBIT_KINDS = ['payment', 'withdrawal', 'expiry', 'adjustment', 'referral-reversal'];

// ── dates in the app's time zone ─────────────────────────────────────────────
const TZ = () => config.timezone || 'Asia/Kolkata';
const ymdIn = (date, tz = TZ()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const offsetMs = (utcMs, tz) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - utcMs;
};
/** Midnight at the start of YYYY-MM-DD in the app's time zone, as a Date. */
export function zonedMidnight(ymd, tz = TZ()) {
  const [y, m, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(guess, tz);
  t = guess - offsetMs(t, tz); // second pass for DST edges
  return new Date(t);
}
const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const okYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());

/**
 * The period from the page / API query: ?period=fy|last-fy|month|last-month|quarter|all|custom&from=YYYY-MM-DD&to=YYYY-MM-DD
 * `from` is the first day, `to` the last day (both included). Returns Dates: start (inclusive) and end (exclusive).
 */
export function periodOf(query = {}, now = new Date()) {
  const today = ymdIn(now);
  const [y, m] = today.split('-').map(Number);
  let period = PERIODS[query.period] ? query.period : (okYmd(query.from) || okYmd(query.to) ? 'custom' : 'fy');
  let from; let to;
  const fyStartYear = m >= 4 ? y : y - 1; // Indian financial year: 1 April – 31 March
  if (period === 'month') { from = `${today.slice(0, 7)}-01`; to = today; }
  else if (period === 'last-month') { const d = new Date(Date.UTC(y, m - 2, 1)); from = d.toISOString().slice(0, 10); to = addDays(`${today.slice(0, 7)}-01`, -1); }
  else if (period === 'quarter') { const qm = Math.floor((m - 1) / 3) * 3; from = new Date(Date.UTC(y, qm, 1)).toISOString().slice(0, 10); to = today; }
  else if (period === 'fy') { from = `${fyStartYear}-04-01`; to = today; }
  else if (period === 'last-fy') { from = `${fyStartYear - 1}-04-01`; to = `${fyStartYear}-03-31`; }
  else if (period === 'all') { from = null; to = today; }
  else {
    period = 'custom';
    from = okYmd(query.from) ? query.from : `${today.slice(0, 7)}-01`;
    to = okYmd(query.to) ? query.to : today;
    if (to > today) to = today;
    if (from > to) [from, to] = [to, from];
  }
  return {
    period, from, to, label: period === 'custom' || period === 'all' ? null : PERIODS[period],
    start: from ? zonedMidnight(from) : null, end: zonedMidnight(addDays(to, 1)),
    endsToday: to >= today, timezone: TZ(),
  };
}

const nameOf = (c) => (c ? [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone || `Customer #${c.id}` : 'Deleted customer');

export function createWalletSheet({ ctx, models }) {
  const { WcWallet, WcWalletTxn, WcCustomer, WcOrder, WcWithdrawal } = models;
  const hotelBooking = () => ctx.manager?.get?.('hotel')?.ctx?.models?.HotelBooking || null;

  /** Ledger rows up to the end of the period (oldest first). */
  async function ledger({ end, customerId = null }) {
    const where = { createdAt: { [Op.lt]: end } };
    if (customerId) where.customerId = customerId;
    const rows = await WcWalletTxn.findAll({ where, order: [['id', 'ASC']] });
    return rows.map((r) => (typeof r.get === 'function' ? r.get({ plain: true }) : r));
  }
  const signed = (t) => (t.type === 'credit' ? 1 : -1) * toMinor(t.amount);
  const kindKey = (t) => `${t.type}:${t.kind}`;

  function addKind(map, t) {
    const k = kindKey(t);
    const x = map.get(k) || { type: t.type, kind: t.kind, label: WALLET_KINDS[t.kind] || t.kind, amount: 0, count: 0 };
    x.amount += toMinor(t.amount); x.count += 1;
    map.set(k, x);
  }
  const kindList = (map) => [...map.values()].sort((a, b) => (a.type === b.type ? b.amount - a.amount : a.type === 'credit' ? -1 : 1));

  /**
   * Every customer's opening, credits, debits and closing for the period.
   * q: name / phone / email filter · show: active | balance | moved | all · sort: closing | name | credits | debits | entries
   */
  async function allCustomers(query = {}, { now = new Date() } = {}) {
    const p = periodOf(query, now);
    const rows = await ledger({ end: p.end });
    const per = new Map();
    const kinds = new Map();
    const mismatches = [];
    const get = (id) => { if (!per.has(id)) per.set(id, { customerId: id, opening: 0, credits: 0, debits: 0, closing: 0, entries: 0, running: 0, lastBalance: null, lastAt: null, byKind: {} }); return per.get(id); };
    for (const t of rows) {
      const x = get(t.customerId);
      x.running += signed(t);
      if (x.running !== toMinor(t.balanceAfter) && !x.brokenAt) x.brokenAt = t.id; // ledger check
      x.lastBalance = toMinor(t.balanceAfter);
      if (p.start && new Date(t.createdAt) < p.start) { x.opening += signed(t); continue; }
      x.entries += 1; x.lastAt = t.createdAt;
      if (t.type === 'credit') x.credits += toMinor(t.amount); else x.debits += toMinor(t.amount);
      x.byKind[kindKey(t)] = (x.byKind[kindKey(t)] || 0) + toMinor(t.amount);
      addKind(kinds, t);
    }
    const wallets = await WcWallet.findAll({});
    const walletBy = new Map(wallets.map((w) => [w.customerId, w]));
    for (const w of wallets) get(w.customerId);
    for (const x of per.values()) {
      x.closing = x.opening + x.credits - x.debits;
      const w = walletBy.get(x.customerId);
      x.walletStatus = w?.status || null;
      x.currentBalance = w ? toMinor(w.balance) : 0;
      if (x.brokenAt) mismatches.push({ customerId: x.customerId, reason: `Entry #${x.brokenAt}: the running total does not match its “balance after”.` });
      else if (x.lastBalance !== null && x.lastBalance !== x.closing) mismatches.push({ customerId: x.customerId, reason: 'Closing balance differs from the last entry’s “balance after”.' });
      else if (p.endsToday && x.closing !== x.currentBalance) mismatches.push({ customerId: x.customerId, reason: `Wallet shows ${x.currentBalance / 100}, the ledger adds up to ${x.closing / 100}.` });
    }
    const ids = [...per.keys()];
    const customers = ids.length ? await WcCustomer.findAll({ where: { id: ids }, paranoid: false }) : [];
    const custBy = new Map(customers.map((c) => [c.id, c]));
    let list = [...per.values()].map((x) => ({ ...x, customer: custBy.get(x.customerId) || null, name: nameOf(custBy.get(x.customerId)) }));
    const totalsAll = list.reduce((t, x) => ({ opening: t.opening + x.opening, credits: t.credits + x.credits, debits: t.debits + x.debits, closing: t.closing + x.closing, entries: t.entries + x.entries }), { opening: 0, credits: 0, debits: 0, closing: 0, entries: 0 });
    const show = SHOW[query.show] ? query.show : 'active';
    if (show === 'active') list = list.filter((x) => x.opening || x.closing || x.entries);
    else if (show === 'balance') list = list.filter((x) => x.closing !== 0);
    else if (show === 'moved') list = list.filter((x) => x.entries > 0);
    const q = String(query.q || '').trim().toLowerCase().slice(0, 100);
    if (q) list = list.filter((x) => `${x.name} ${x.customer?.email || ''} ${x.customer?.phone || ''} #${x.customerId}`.toLowerCase().includes(q));
    const sort = SORTS[query.sort] ? query.sort : 'closing';
    const by = { closing: (a, b) => b.closing - a.closing, credits: (a, b) => b.credits - a.credits, debits: (a, b) => b.debits - a.debits, entries: (a, b) => b.entries - a.entries, name: (a, b) => a.name.localeCompare(b.name) }[sort];
    list.sort((a, b) => by(a, b) || a.customerId - b.customerId);
    const totals = list.reduce((t, x) => ({ opening: t.opening + x.opening, credits: t.credits + x.credits, debits: t.debits + x.debits, closing: t.closing + x.closing, entries: t.entries + x.entries }), { opening: 0, credits: 0, debits: 0, closing: 0, entries: 0 });
    return {
      period: p, show, sort, q, rows: list, totals, totalsAll, customers: list.length, kinds: kindList(kinds),
      columns: { credit: CREDIT_KINDS, debit: DEBIT_KINDS },
      check: { ok: mismatches.length === 0, mismatches, walletsTotal: wallets.reduce((t, w) => t + toMinor(w.balance), 0) },
    };
  }

  /** One customer's statement for the period. */
  async function forCustomer(customerId, query = {}, { now = new Date() } = {}) {
    const id = Number(customerId);
    const customer = id ? await WcCustomer.findByPk(id, { paranoid: false }) : null;
    if (!customer) throw notFound('Customer');
    const p = periodOf(query, now);
    const wallet = await WcWallet.findOne({ where: { customerId: id } });
    const rows = await ledger({ end: p.end, customerId: id });
    let running = 0; let opening = 0; let brokenAt = null;
    const lines = [];
    const kinds = new Map();
    for (const t of rows) {
      running += signed(t);
      if (running !== toMinor(t.balanceAfter) && !brokenAt) brokenAt = t.id;
      if (p.start && new Date(t.createdAt) < p.start) { opening = running; continue; }
      addKind(kinds, t);
      lines.push({ t, id: t.id, at: t.createdAt, type: t.type, kind: t.kind, label: WALLET_KINDS[t.kind] || t.kind, reason: t.reason || '', credit: t.type === 'credit' ? toMinor(t.amount) : 0, debit: t.type === 'debit' ? toMinor(t.amount) : 0, balance: running, recorded: toMinor(t.balanceAfter), expiresAt: t.type === 'credit' ? t.expiresAt : null, remaining: t.type === 'credit' && t.remaining != null ? toMinor(t.remaining) : null });
    }
    // References: order / hotel booking numbers, withdrawals.
    const orderIds = [...new Set(lines.map((l) => l.t.orderId).filter(Boolean))];
    const bookingIds = [...new Set(lines.map((l) => l.t.bookingId).filter(Boolean))];
    const wIds = [...new Set(lines.map((l) => l.t.withdrawalId).filter(Boolean))];
    const HB = hotelBooking();
    const [orders, bookings, withdrawals] = await Promise.all([
      orderIds.length ? WcOrder.findAll({ where: { id: orderIds }, paranoid: false }) : [],
      bookingIds.length && HB ? HB.findAll({ where: { id: bookingIds }, paranoid: false }) : [],
      wIds.length ? WcWithdrawal.findAll({ where: { id: wIds } }) : [],
    ]);
    for (const l of lines) {
      const o = l.t.orderId && orders.find((x) => x.id === l.t.orderId);
      const b = l.t.bookingId && bookings.find((x) => x.id === l.t.bookingId);
      const w = l.t.withdrawalId && withdrawals.find((x) => x.id === l.t.withdrawalId);
      l.ref = o ? { kind: 'order', id: o.id, label: o.number, url: `/admin/plugins/woocommerce/orders/${o.id}` }
        : b ? { kind: 'booking', id: b.id, label: b.number, url: `/admin/plugins/hotel/bookings/${b.id}` }
          : w ? { kind: 'withdrawal', id: w.id, label: `Withdrawal #${w.id}`, url: '/admin/plugins/woocommerce/wallets?tab=withdrawals', status: w.status }
            : l.t.orderId ? { kind: 'order', id: l.t.orderId, label: `Order #${l.t.orderId}` } : l.t.bookingId ? { kind: 'booking', id: l.t.bookingId, label: `Booking #${l.t.bookingId}` } : null;
      delete l.t;
    }
    const credits = lines.reduce((s, l) => s + l.credit, 0);
    const debits = lines.reduce((s, l) => s + l.debit, 0);
    const closing = opening + credits - debits;
    const lastRecorded = rows.length ? toMinor(rows.at(-1).balanceAfter) : 0;
    const current = wallet ? toMinor(wallet.balance) : 0;
    const issues = [];
    if (brokenAt) issues.push(`Entry #${brokenAt}: the running total does not match its “balance after”.`);
    if (rows.length && lastRecorded !== closing) issues.push('Closing balance differs from the last entry’s “balance after”.');
    if (p.endsToday && closing !== current) issues.push(`The wallet shows ${current / 100}; the ledger adds up to ${closing / 100}.`);
    // Credit still open at the end of the period that has an expiry date (shown as a note).
    const expiring = p.endsToday ? lines.filter((l) => l.type === 'credit' && l.expiresAt && l.remaining > 0).map((l) => ({ amount: l.remaining, expiresAt: l.expiresAt })) : [];
    return {
      period: p, customer, name: nameOf(customer), wallet: wallet ? { id: wallet.id, status: wallet.status, currency: wallet.currency, balance: current } : null,
      opening, credits, debits, closing, lines, entries: lines.length, kinds: kindList(kinds), expiring,
      check: { ok: issues.length === 0, issues },
    };
  }

  return { periodOf, allCustomers, forCustomer, PERIODS, SHOW, SORTS };
}

const fmtDay = (d) => (d ? ymdIn(new Date(d)) : '');
const rupees = (minor) => Math.round(minor) / 100;
export const periodText = (p) => `${p.from ? p.from : 'Start'} → ${p.to}${p.label ? ` (${p.label})` : ''} · ${p.timezone}`;

/**
 * Export (CSV / Excel / PDF) — Import / Export page and the buttons on the balance sheet.
 *   wc-wallet-sheet      all customers (the page's period / search / show / sort are kept), with a TOTAL row
 *   wc-wallet-statement  one customer (?customer=ID), opening and closing rows
 * Needs “TripQuickly Wallet → Read” and “Sensitive data → See prices”; phone / email follow “See customer phone & email”.
 */
export function registerWalletSheetDatasets({ ctx, sheet, walletName = () => 'TripQuickly Wallet' }) {
  const { permissionService } = ctx;
  const isSuper = (u) => u?.role?.code === 'super-admin';
  const canSee = async (user, action) => !user || isSuper(user) || permissionService.can(user, action, 'wc-sensitive');
  const canExport = async (user) => (isSuper(user) || (await permissionService.can(user, 'read', 'wc-wallet'))) && (await canSee(user, 'money'));
  const contactOf = async (user) => ((await canSee(user, 'contact')) ? (v) => v || '' : (v) => (v ? maskContact(v) : ''));
  const cols = (pairs) => pairs.map(([key, label]) => ({ key, label }));
  const kindCols = [
    ...['cancellation', 'refund', 'promo', 'referral', 'adjustment', 'withdrawal-reversal'].map((k) => [`credit_${k}`, `+ ${k.replace(/-/g, ' ')}`]),
    ...['payment', 'withdrawal', 'expiry', 'adjustment', 'referral-reversal'].map((k) => [`debit_${k}`, `− ${k.replace(/-/g, ' ')}`]),
  ];
  dataTransferService.register({
    key: 'wc-wallet-sheet', label: `${walletName()} — balance sheet`, group: 'WooCommerce', url: '/admin/plugins/woocommerce/wallets/balance-sheet', enabled: () => ctx.enabled(),
    filename: 'wallet-balance-sheet',
    description: 'Opening balance, credits, debits and closing balance of every customer for a period (default: this financial year), with the movement by kind and a total row. Export only.',
    canExport, canImport: async () => false,
    title: () => `${walletName()} — balance sheet`,
    subtitle: async ({ query, user }) => { const r = await sheet.allCustomers(query); return `${periodText(r.period)} · ${r.customers} customer${r.customers === 1 ? '' : 's'}${r.check.ok ? ' · ledger balanced' : ` · ${r.check.mismatches.length} ledger difference(s)`}${user ? ` · by ${user.email}` : ''}`; },
    columns: () => cols([['customer_id', 'Customer #'], ['customer', 'Customer'], ['phone', 'Phone'], ['email', 'Email'], ['opening', 'Opening (INR)'], ['credits', 'Credits (INR)'], ['debits', 'Debits (INR)'], ['closing', 'Closing (INR)'], ['entries', 'Entries'], ['wallet_status', 'Wallet'], ['last_entry', 'Last entry'], ...kindCols]),
    pdfColumns: () => cols([['customer_id', '#'], ['customer', 'Customer'], ['phone', 'Phone'], ['opening', 'Opening'], ['credits', 'Credits'], ['debits', 'Debits'], ['closing', 'Closing'], ['entries', 'Entries']]),
    async rows({ query = {}, user, limit }) {
      const r = await sheet.allCustomers(query);
      const contact = await contactOf(user);
      const out = r.rows.slice(0, limit ? limit - 1 : undefined).map((x) => ({
        customer_id: x.customerId, customer: x.name, phone: contact(x.customer?.phone), email: contact(x.customer?.email),
        opening: rupees(x.opening), credits: rupees(x.credits), debits: rupees(x.debits), closing: rupees(x.closing), entries: x.entries,
        wallet_status: x.walletStatus || '', last_entry: fmtDay(x.lastAt),
        ...Object.fromEntries(kindCols.map(([k]) => { const [type, ...rest] = k.split('_'); return [k, rupees(x.byKind[`${type}:${rest.join('_')}`] || 0)]; })),
      }));
      out.push({ customer_id: '', customer: `TOTAL (${r.customers})`, opening: rupees(r.totals.opening), credits: rupees(r.totals.credits), debits: rupees(r.totals.debits), closing: rupees(r.totals.closing), entries: r.totals.entries });
      return out;
    },
  });
  dataTransferService.register({
    key: 'wc-wallet-statement', label: `${walletName()} — customer statement`, group: 'WooCommerce', url: '/admin/plugins/woocommerce/wallets/balance-sheet', enabled: () => ctx.enabled(),
    filename: 'wallet-statement', hidden: true,
    description: 'One customer’s balance sheet: opening balance, every entry with its running balance, closing balance (?customer=ID). Export only.',
    canExport, canImport: async () => false,
    title: async ({ query }) => { const r = await sheet.forCustomer(query.customer, query); return `${walletName()} — ${r.name}`; },
    subtitle: async ({ query, user }) => { const r = await sheet.forCustomer(query.customer, query); const contact = await contactOf(user); return `${periodText(r.period)} · Customer #${r.customer.id}${r.customer.phone ? ` · ${contact(r.customer.phone)}` : ''}${r.check.ok ? ' · ledger balanced' : ' · ledger difference — see the page'}`; },
    columns: () => cols([['date', 'Date'], ['entry', 'Entry #'], ['what', 'What'], ['reference', 'Reference'], ['details', 'Details'], ['credit', 'Credit (INR)'], ['debit', 'Debit (INR)'], ['balance', 'Balance (INR)']]),
    async rows({ query = {} }) {
      const r = await sheet.forCustomer(query.customer, query);
      return [
        { date: r.period.from || '', what: 'Opening balance', balance: rupees(r.opening) },
        ...r.lines.map((l) => ({ date: fmtDay(l.at), entry: l.id, what: l.label, reference: l.ref?.label || '', details: l.reason, credit: l.credit ? rupees(l.credit) : '', debit: l.debit ? rupees(l.debit) : '', balance: rupees(l.balance) })),
        { date: r.period.to, what: 'Closing balance', credit: rupees(r.credits), debit: rupees(r.debits), balance: rupees(r.closing) },
      ];
    },
  });
}
export { MASK };

export default createWalletSheet;
