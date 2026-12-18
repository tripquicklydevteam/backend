/**
 * Package payments — installment plan, payment ledger and automatic payment requests
 * ─────────────────────────────────────────────────────────────────────────────────
 * Payment modes for package bookings: online (Razorpay) or a cash deposit at the office.
 *
 * Installment plan (Store → Settings → Payment plan; defaults):
 *   1st  25 %  at booking          (on the booking amount: regular / sale price after discount, with Service tax and TCS)
 *   2nd  25 %  60 days before travel  → 50 % paid
 *   3rd  25 %  30 days before travel  → 75 % paid
 *   4th  rest   7 days before travel  → paid in full
 * An installment whose date has already passed when the booking is made is due at booking.
 * A missed installment stays due: the next request asks for what is pending + the current installment.
 *
 * Order statuses:  Pending payment / On hold (nothing received yet) → Partly paid → Processing (paid in full)
 *                  → Completed;  an installment past its date and not covered → Payment overdue.
 *
 * Automatic payment requests (every hour): a Razorpay payment link (Razorpay texts / emails it) plus our own
 * email, N days before each date, on the date, and every few days while overdue. The team is told when an
 * order becomes overdue. Payments are recorded per installment in WcPayment (Payments box on the order page).
 */
import { Op } from 'sequelize';
import config from '../../config/index.js';
import mailService from '../../services/mailService.js';
import { HttpError, ValidationError, notFound } from '../../services/errors.js';
import razorpay from './razorpay.js';
import { toMinor, fromMinor, todayStr, openSecret } from './service.js';

export const DEFAULT_PLAN = {
  enabled: true,
  steps: [
    { percent: 25, daysBefore: null, label: '1st payment — at booking' },
    { percent: 25, daysBefore: 60, label: '2nd payment — 60 days before travel' },
    { percent: 25, daysBefore: 30, label: '3rd payment — 30 days before travel' },
    { percent: null, daysBefore: 7, label: 'Final payment — 7 days before travel' },
  ],
  remindDaysBefore: [3, 0], // payment request N days before each date (0 = on the date)
  overdueEveryDays: 2, // while overdue, ask again every N days
  paymentLinks: true, // Razorpay payment links (Razorpay sends them by SMS / email)
  alertTeam: true,
};
/** How a payment was received. */
export const PAYMENT_MODES = { razorpay: 'Online (Razorpay)', cash: 'Cash deposit at office', wallet: 'TripQuickly Wallet' };
/** Statuses where the order still holds its seats and may receive payments. */
export const OPEN_PAY_STATUSES = ['pending', 'on-hold', 'partially-paid', 'payment-overdue'];

const dec = (minor) => fromMinor(minor).toFixed(2);
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (s) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

export function createPayments({ ctx, models, wc }) {
  const { WcOrder, WcOrderItem, WcPayment } = models;
  const cfg = () => ctx.config();
  const T = (key, fallback) => (wc.messages ? wc.messages.text(key) : fallback);

  /** Payment plan settings (with defaults). */
  function plan() {
    const p = { ...DEFAULT_PLAN, ...(cfg().paymentPlan || {}) };
    const steps = Array.isArray(p.steps) && p.steps.length ? p.steps : DEFAULT_PLAN.steps;
    return { ...p, steps: steps.map((x, i) => ({ percent: x.percent === null || x.percent === '' || x.percent === undefined ? null : Number(x.percent), daysBefore: x.daysBefore === null || x.daysBefore === '' || x.daysBefore === undefined ? null : Number(x.daysBefore), label: x.label || `Payment ${i + 1}` })) };
  }

  /** Validate & save the plan (Settings page). body: { enabled, steps: [{ percent, daysBefore, label }], remindDaysBefore, overdueEveryDays, paymentLinks, alertTeam } */
  async function savePlan(body = {}, actor = null) {
    const on = (v) => v === true || v === 'on' || v === 'true' || v === 'yes';
    const errors = {};
    const rows = (Array.isArray(body.steps) ? body.steps : Object.values(body.steps || {})).filter((r) => r && [r.percent, r.daysBefore, r.label].some((v) => v !== '' && v !== undefined && v !== null && String(v).trim() !== ''));
    const steps = [];
    rows.forEach((r, i) => {
      const last = i === rows.length - 1;
      const pct = last ? null : Number(r.percent);
      const days = r.daysBefore === '' || r.daysBefore === undefined || r.daysBefore === null ? null : Number(r.daysBefore);
      if (!last && (!Number.isFinite(pct) || pct <= 0 || pct >= 100)) errors[`steps.${i}.percent`] = `Payment ${i + 1}: enter a % between 1 and 99.`;
      if (i === 0 && days !== null) errors[`steps.${i}.daysBefore`] = 'The 1st payment is always at booking — leave its days empty.';
      if (i > 0 && (!Number.isInteger(days) || days < 0 || days > 365)) errors[`steps.${i}.daysBefore`] = `Payment ${i + 1}: enter days before travel (0–365).`;
      if (i > 1 && Number.isInteger(days) && days >= steps[i - 1].daysBefore) errors[`steps.${i}.daysBefore`] = `Payment ${i + 1} must be closer to travel than payment ${i}.`;
      steps.push({ percent: last ? null : pct, daysBefore: i === 0 ? null : days, label: String(r.label || '').trim().slice(0, 80) || DEFAULT_PLAN.steps[i]?.label || `Payment ${i + 1}` });
    });
    if (!steps.length) errors.steps = 'Add at least the first payment.';
    if (steps.slice(0, -1).reduce((t, x) => t + (x.percent || 0), 0) >= 100) errors.steps = 'The payments before the last one must add up to less than 100%.';
    const remind = String(body.remindDaysBefore ?? '').split(/[,\s]+/).filter(Boolean).map(Number);
    if (remind.some((d) => !Number.isInteger(d) || d < 0 || d > 60)) errors.remindDaysBefore = 'Reminder days: whole numbers 0–60, comma-separated.';
    const every = Number(body.overdueEveryDays);
    if (!Number.isInteger(every) || every < 1 || every > 30) errors.overdueEveryDays = 'Ask again every 1–30 days.';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const next = { enabled: on(body.enabled), steps, remindDaysBefore: [...new Set(remind)].sort((a, b) => b - a), overdueEveryDays: every, paymentLinks: on(body.paymentLinks), alertTeam: on(body.alertTeam) };
    await ctx.setConfig({ ...cfg(), paymentPlan: next });
    await wc.audit({ action: 'payment-plan.update', user: actor, entityType: 'wc-settings', entityLabel: 'Payment plan', after: next });
    return plan();
  }

  /**
   * Installments for an order total (minor units) and its first travel date, made on `today`.
   * → [{ no, label, percent, dueDate, amount (major) }] — dates already passed become "at booking".
   */
  function buildSchedule(totalMinor, travelDate, { today = todayStr(), full = false } = {}) {
    const p = plan();
    if (full || !p.enabled || !travelDate || totalMinor <= 0) return [{ no: 1, label: 'Full payment — at booking', percent: 100, dueDate: today, amount: fromMinor(totalMinor) }];
    let left = totalMinor;
    return p.steps.map((st, i) => {
      const last = i === p.steps.length - 1;
      const amt = last ? left : Math.min(left, Math.round((totalMinor * st.percent) / 100));
      left -= amt;
      const due = st.daysBefore === null ? today : addDays(travelDate, -st.daysBefore);
      return { no: i + 1, label: st.label, percent: last ? null : st.percent, dueDate: due < today ? today : due, amount: fromMinor(amt) };
    }).filter((x) => x.amount > 0 || x.no === 1);
  }

  /**
   * Where an order stands: paid amounts are given to the installments in order.
   * → { total, paid, balance, dueNow, overdue, next, entries:[{…, paid, state: paid|part|overdue|due|upcoming}] } (minor units)
   */
  function state(order, today = todayStr()) {
    const total = toMinor(order.total); // refunds are shown separately
    const paid = toMinor(order.amountPaid || 0);
    const sched = Array.isArray(order.schedule) && order.schedule.length ? order.schedule : [{ no: 1, label: 'Full payment', dueDate: String(order.createdAt?.toISOString?.() || today).slice(0, 10), amount: Number(order.total) }];
    let rest = paid;
    let dueNow = 0;
    let overdue = 0;
    let next = null;
    const entries = sched.map((x) => {
      const amt = toMinor(x.amount);
      const got = Math.min(amt, Math.max(0, rest));
      rest -= got;
      const open = amt - got;
      let st = 'upcoming';
      if (!open) st = 'paid';
      else if (x.dueDate < today) { st = 'overdue'; overdue += open; dueNow += open; }
      else if (x.dueDate === today) { st = got ? 'part' : 'due'; dueNow += open; }
      else if (got) st = 'part';
      if (open && x.dueDate > today && !next) next = { ...x, open: fromMinor(open) };
      return { ...x, paid: fromMinor(got), open: fromMinor(open), state: st };
    });
    return { total, paid, balance: Math.max(0, total - paid), dueNow, overdue, next, entries };
  }

  /** The status an order should have from its payments. */
  function statusFor(order, today = todayStr()) {
    if (!OPEN_PAY_STATUSES.includes(order.status)) return order.status;
    const s = state(order, today);
    if (s.balance <= 0 && s.total > 0) return 'processing';
    if (s.overdue > 0) return 'payment-overdue'; // an installment date has passed without (enough) payment
    if (s.paid > 0) return 'partially-paid';
    return order.status; // pending / on-hold: nothing received yet
  }

  async function refreshStatus(order, { actor = null, note = '' } = {}) {
    const to = statusFor(order);
    if (to === order.status) return order;
    if (to === 'processing') return wc.markPaid(order, { note: note || 'Paid in full.', actor, transactionId: order.transactionId });
    const was = order.status;
    await wc.setStatus(order, to, { note, actor, notify: false });
    if (to === 'payment-overdue' && was !== 'payment-overdue') await alertTeam(order);
    return order;
  }

  /** Payment schedule for a new order (checkout / manual): first travel date + installments. */
  function attachSchedule(values, lines, totalMinor, { full = false, today = todayStr() } = {}) {
    const travel = lines.map((l) => l.travelDate).filter(Boolean).sort()[0] || null;
    values.travelDate = travel;
    values.paymentPlan = full || !plan().enabled || !travel ? 'full' : 'installments';
    values.schedule = buildSchedule(totalMinor, travel, { today, full: values.paymentPlan === 'full' });
    values.amountPaid = 0;
    return values;
  }

  // ── receiving money ──────────────────────────────────────────────────────────
  const rpCfg = () => cfg().payments?.razorpay || {};
  const rpReady = () => Boolean(rpCfg().enabled && rpCfg().keyId && rpCfg().keySecret);

  /** Record a received payment (any mode) and move the order on. amount: minor units. */
  async function record(order, { amount, method, transactionId = null, receiptNo = null, note = '', actor = null, payment = null, kind = 'office' }) {
    const amt = Math.round(Number(amount));
    if (!amt || amt <= 0) throw new ValidationError({ amount: 'Enter the amount received.' }, 'Enter the amount received.');
    if (!PAYMENT_MODES[method]) throw new ValidationError({ method: `Payment mode: ${Object.values(PAYMENT_MODES).join(' or ')}.` }, 'Choose the payment mode.');
    const s = state(order);
    if (amt > s.balance && kind === 'office') throw new ValidationError({ amount: `Only ${wc.money(s.balance, order.currency)} is still due.` }, `Only ${wc.money(s.balance, order.currency)} is still due.`);
    const row = payment
      ? await payment.update({ status: 'paid', transactionId: transactionId || payment.transactionId, paidAt: new Date() })
      : await WcPayment.create({ orderId: order.id, amount: dec(amt), method, status: 'paid', kind, transactionId: transactionId ? String(transactionId).slice(0, 120) : null, receiptNo: receiptNo ? String(receiptNo).slice(0, 60) : null, note: note ? String(note).slice(0, 500) : null, receivedById: actor?.id || null, paidAt: new Date() });
    order.amountPaid = dec(toMinor(order.amountPaid || 0) + toMinor(row.amount));
    if (method === 'razorpay' && transactionId) order.transactionId = String(transactionId).slice(0, 120);
    await order.save();
    const after = state(order);
    await wc.addNote(order, `Payment received: ${wc.money(toMinor(row.amount), order.currency)} — ${PAYMENT_MODES[method]}${transactionId ? ` (${transactionId})` : ''}${receiptNo ? `, receipt ${receiptNo}` : ''}. Paid ${wc.money(after.paid, order.currency)} of ${wc.money(after.total, order.currency)}${after.balance ? `; ${wc.money(after.balance, order.currency)} to pay` : ' — paid in full'}.${note ? ` ${note}` : ''}`, { author: actor?.email || 'System' });
    if (after.paid > after.total) await wc.addNote(order, `More was received than the order total (${wc.money(after.paid - after.total, order.currency)} extra) — check and refund the difference.`);
    await wc.audit({ action: 'order.payment', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: { amount: row.amount, method, amountPaid: order.amountPaid }, meta: { transactionId, receiptNo } });
    await refreshStatus(order, { actor, note: `Payment of ${wc.money(toMinor(row.amount), order.currency)} received.` });
    if (after.balance > 0) await receiptEmail(order, row);
    await ctx.hooks.run('wc.paymentReceived', { order, payment: row, user: actor });
    return row;
  }

  /** Amount the customer pays now: 'due' (pending + current installment; the next one if nothing is due) or 'full'. */
  function amountToPay(order, which = 'due') {
    const s = state(order);
    if (which === 'full') return s.balance;
    if (s.dueNow > 0) return Math.min(s.dueNow, s.balance);
    return s.next ? Math.min(toMinor(s.next.open), s.balance) : s.balance;
  }

  /** Start an online payment (Razorpay Checkout) for an order. → checkout payload for the app. */
  async function startOnline(order, { which = 'due', kind = 'checkout' } = {}) {
    if (!OPEN_PAY_STATUSES.includes(order.status)) throw new HttpError(409, order.status === 'processing' || order.status === 'completed' ? T('payment.paidInFull', 'This booking is paid in full.') : 'This booking cannot be paid now.');
    if (!rpReady()) throw new HttpError(400, T('payment.notSetUp', 'Online payment is not set up — please pay at our office.'));
    const amt = amountToPay(order, which);
    if (amt <= 0) throw new HttpError(409, T('payment.nothingDue', 'Nothing is due on this booking.'));
    const rp = rpCfg();
    const rpOrder = await razorpay.createOrder({ keyId: rp.keyId, keySecret: openSecret(rp.keySecret), amountPaise: amt, currency: order.currency, receipt: order.number, notes: { order_number: order.number, order_key: order.orderKey, kind: 'installment' } });
    await WcPayment.create({ orderId: order.id, amount: dec(amt), method: 'razorpay', status: 'created', kind, gatewayRef: rpOrder.id });
    order.gatewayRef = rpOrder.id;
    order.gateway = { ...(order.gateway || {}), razorpayOrderId: rpOrder.id };
    await order.save();
    return {
      provider: 'razorpay', keyId: rp.keyId, razorpayOrderId: rpOrder.id, amount: amt, currency: order.currency,
      name: cfg().storeName || config.brand?.name || config.appName, description: `Booking ${order.number}`,
      prefill: { name: order.customerName, email: order.customerEmail || '', contact: order.customerPhone || '' },
      verifyUrl: '/api/store/payments/razorpay/verify',
    };
  }

  /** Razorpay payment link (hosted page; Razorpay sends it by SMS and email). Reuses an open link for the same amount. */
  async function paymentLink(order, amount, { reason = 'request' } = {}) {
    if (!rpReady() || plan().paymentLinks === false || amount <= 0) return null;
    const open = await WcPayment.findOne({ where: { orderId: order.id, kind: 'link', status: 'created', amount: dec(amount) }, order: [['id', 'DESC']] });
    if (open?.linkUrl) return open;
    const rp = rpCfg();
    const phone = String(order.customerPhone || '').replace(/[^\d+]/g, '');
    const link = await razorpay.createPaymentLink({
      keyId: rp.keyId, keySecret: openSecret(rp.keySecret), amountPaise: amount, currency: order.currency,
      description: `Booking ${order.number} — ${reason === 'overdue' ? 'pending payment' : 'installment'}`.slice(0, 200),
      referenceId: `${order.number}-${Date.now().toString(36)}`.slice(0, 40),
      customer: { name: order.customerName || '', contact: phone, email: order.customerEmail || undefined },
      notify: { sms: Boolean(phone), email: Boolean(order.customerEmail) },
      notes: { order_number: order.number, order_key: order.orderKey, kind: 'installment' },
    });
    return WcPayment.create({ orderId: order.id, amount: dec(amount), method: 'razorpay', status: 'created', kind: 'link', linkId: link.id, linkUrl: link.short_url || null });
  }

  /** Checkout handler (signature checked by the caller) or webhook: a started payment was paid. */
  async function confirm(payment, { paymentId, source = 'checkout' }) {
    if (payment.status === 'paid') return WcOrder.findByPk(payment.orderId);
    const order = await WcOrder.findByPk(payment.orderId);
    if (!order) throw notFound('Order');
    if (['cancelled', 'failed', 'refunded'].includes(order.status)) {
      await payment.update({ status: 'paid', transactionId: paymentId, paidAt: new Date(), note: `Arrived after the order was ${order.status}` });
      await wc.addNote(order, `Payment ${paymentId} (${wc.money(toMinor(payment.amount), order.currency)}) arrived after the order was ${order.status}. Review and refund or re-open it.`);
      await alertTeam(order, 'late');
      return order;
    }
    await record(order, { amount: toMinor(payment.amount), method: 'razorpay', transactionId: paymentId, payment, kind: payment.kind, note: source === 'webhook' ? '(Razorpay webhook)' : '' });
    return order;
  }

  /** Is this Razorpay order one of ours (installment payments)? */
  const byGatewayRef = (rpOrderId) => (rpOrderId ? WcPayment.findOne({ where: { gatewayRef: String(rpOrderId) } }) : null);
  const byLinkId = (linkId) => (linkId ? WcPayment.findOne({ where: { linkId: String(linkId) } }) : null);

  // ── emails ───────────────────────────────────────────────────────────────────
  const brand = () => cfg().storeName || config.brand?.name || config.appName || 'Trip Quickly';
  const scheduleTable = (order) => {
    const s = state(order);
    const rows = s.entries.map((x) => `<tr><td>${esc(x.label)}</td><td>${esc(fmtDate(x.dueDate))}</td><td style="text-align:right">${esc(wc.money(toMinor(x.amount), order.currency))}</td><td>${{ paid: 'Paid', part: 'Part paid', overdue: 'Pending', due: 'Due', upcoming: '' }[x.state]}</td></tr>`).join('');
    const text = s.entries.map((x) => `${x.label} · ${fmtDate(x.dueDate)} · ${wc.money(toMinor(x.amount), order.currency)}${x.state === 'paid' ? ' · paid' : x.state === 'overdue' ? ' · pending' : ''}`).join('\n');
    return { html: `<table cellpadding="6" style="border-collapse:collapse">${rows}</table>`, text };
  };
  async function send(to, subject, text, html) {
    if (!to || cfg().sendEmails === false) return false;
    await mailService.send({ to, subject, text, html }).catch((err) => console.error('[woocommerce] payment email failed:', err.message));
    return true;
  }
  async function requestEmail(order, { amount, link, reason }) {
    const s = state(order);
    const due = wc.money(amount, order.currency);
    const subject = reason === 'overdue' ? `${brand()} — payment pending for booking ${order.number}: ${due}` : `${brand()} — payment due for booking ${order.number}: ${due}`;
    const how = link?.linkUrl ? `Pay online: ${link.linkUrl}\nOr pay in cash at our office.` : 'Pay online from your booking page, or in cash at our office.';
    const t = scheduleTable(order);
    const lead = reason === 'overdue' ? `A payment for your booking is pending. Please pay ${due} (pending amount${s.next ? ' + current installment' : ''}).` : `Your next payment of ${due} for booking ${order.number} is due on ${fmtDate(s.next?.dueDate || todayStr())}.`;
    return send(order.customerEmail, subject, `Hi ${order.customerName || ''},\n\n${lead}\n\n${how}\n\nTravel date: ${fmtDate(order.travelDate)}\nPaid so far: ${wc.money(s.paid, order.currency)} of ${wc.money(s.total, order.currency)}\n\n${t.text}`,
      `<p>Hi ${esc(order.customerName || '')},</p><p>${esc(lead)}</p>${link?.linkUrl ? `<p><a href="${esc(link.linkUrl)}" style="background:#4f46e5;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Pay ${esc(due)} online</a></p><p>Or pay in cash at our office.</p>` : `<p>${esc(how)}</p>`}<p>Travel date: ${esc(fmtDate(order.travelDate))}<br>Paid so far: ${esc(wc.money(s.paid, order.currency))} of ${esc(wc.money(s.total, order.currency))}</p>${t.html}`);
  }
  async function receiptEmail(order, row) {
    const s = state(order);
    const t = scheduleTable(order);
    const subject = `${brand()} — payment received for booking ${order.number}`;
    return send(order.customerEmail, subject, `Hi ${order.customerName || ''},\n\nWe received ${wc.money(toMinor(row.amount), order.currency)} (${PAYMENT_MODES[row.method]}). Paid ${wc.money(s.paid, order.currency)} of ${wc.money(s.total, order.currency)}.${s.next ? `\nNext payment: ${wc.money(toMinor(s.next.open), order.currency)} by ${fmtDate(s.next.dueDate)}.` : ''}\n\n${t.text}`,
      `<p>Hi ${esc(order.customerName || '')},</p><p>We received <strong>${esc(wc.money(toMinor(row.amount), order.currency))}</strong> (${esc(PAYMENT_MODES[row.method])}). Paid ${esc(wc.money(s.paid, order.currency))} of ${esc(wc.money(s.total, order.currency))}.${s.next ? `<br>Next payment: ${esc(wc.money(toMinor(s.next.open), order.currency))} by ${esc(fmtDate(s.next.dueDate))}.` : ''}</p>${t.html}`);
  }
  async function alertTeam(order, why = 'overdue') {
    if (plan().alertTeam === false) return false;
    const to = cfg().adminEmail || cfg().stockAlertEmail;
    const s = state(order);
    const url = `${config.appUrl}/admin/plugins/woocommerce/orders/${order.id}`;
    const subject = why === 'late' ? `[${brand()}] Late payment on ${order.status} order ${order.number}` : `[${brand()}] Payment overdue — ${order.number} (${wc.money(s.overdue, order.currency)})`;
    return send(to, subject, `${subject}\n\nCustomer: ${order.customerName} ${order.customerPhone || ''}\nTravel date: ${order.travelDate || '—'}\nPaid ${wc.money(s.paid, order.currency)} of ${wc.money(s.total, order.currency)}\n\n${url}`,
      `<p><strong>${esc(subject)}</strong></p><p>Customer: ${esc(order.customerName)} ${esc(order.customerPhone || '')}<br>Travel date: ${esc(order.travelDate || '—')}<br>Paid ${esc(wc.money(s.paid, order.currency))} of ${esc(wc.money(s.total, order.currency))}</p><p><a href="${esc(url)}">Open the order</a></p>`);
  }

  /** Send a payment request now (order page button, or the sweep). → { amount, link, emailed } */
  async function sendRequest(order, { reason = 'request', actor = null } = {}) {
    const amount = amountToPay(order, 'due');
    if (amount <= 0) throw new HttpError(409, T('payment.nothingDue', 'Nothing is due on this booking.'));
    let link = null;
    try { link = await paymentLink(order, amount, { reason }); } catch (err) { await wc.addNote(order, `Razorpay payment link could not be made: ${err.message}`); }
    const emailed = await requestEmail(order, { amount, link, reason });
    await wc.addNote(order, `Payment request sent${actor ? ` by ${actor.email}` : ' automatically'}: ${wc.money(amount, order.currency)}${link?.linkUrl ? ` — link ${link.linkUrl} (Razorpay ${[order.customerPhone ? 'SMS' : '', order.customerEmail ? 'email' : ''].filter(Boolean).join(' + ') || 'link only'})` : ''}${emailed ? '; email sent' : ''}.`, { author: actor?.email || 'System' });
    return { amount, link, emailed };
  }

  /**
   * Hourly: overdue statuses + automatic payment requests.
   * Per installment: N days before (remindDaysBefore) and while overdue (every overdueEveryDays) — each sent once (order.schedule[i].sent).
   */
  let lastSweep = 0;
  async function sweep({ force = false, today = todayStr() } = {}) {
    if (!force && Date.now() - lastSweep < 55 * 60_000) return { skipped: true };
    lastSweep = Date.now();
    const p = plan();
    const orders = await WcOrder.findAll({ where: { status: { [Op.in]: ['on-hold', 'partially-paid', 'payment-overdue'] }, paymentPlan: 'installments' }, limit: 2000 });
    let sent = 0;
    let changed = 0;
    for (const order of orders) {
      const before = order.status;
      await refreshStatusAt(order, today);
      if (order.status !== before) changed += 1;
      if (!OPEN_PAY_STATUSES.includes(order.status)) continue;
      const s = state(order, today);
      const sched = (order.schedule || []).map((x) => ({ ...x, sent: Array.isArray(x.sent) ? x.sent : [] }));
      let key = null;
      let reason = 'request';
      for (const [i, e] of s.entries.entries()) {
        if (e.state === 'paid' || (i === 0 && e.dueDate === todayStr(new Date(order.createdAt || Date.now())) && e.state !== 'overdue')) continue; // just booked
        if (e.state === 'overdue') {
          const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${e.dueDate}T00:00:00Z`)) / 86_400_000);
          const k = `o${Math.floor(days / (p.overdueEveryDays || 2))}`;
          if (days > 0 && !sched[i].sent.includes(k)) { key = [i, k]; reason = 'overdue'; }
          continue;
        }
        if (key) break; // pending money: the overdue request covers pending + current
        for (const d of p.remindDaysBefore) {
          const k = `b${d}`;
          if (addDays(e.dueDate, -d) <= today && e.dueDate >= today && !sched[i].sent.includes(k)) { key = [i, k]; break; }
        }
        break; // only the next open installment gets "before" reminders
      }
      if (!key) continue;
      try {
        await sendRequest(order, { reason });
        // Mark every reminder up to now as sent for that installment (no burst after a pause).
        const [i, k] = key;
        sched[i].sent = [...new Set([...sched[i].sent, k, ...p.remindDaysBefore.filter((d) => addDays(sched[i].dueDate, -d) <= today).map((d) => `b${d}`)])];
        order.schedule = sched;
        order.changed('schedule', true);
        await order.save();
        sent += 1;
      } catch (err) { console.error(`[woocommerce] payment request for ${order.number} failed:`, err.message); }
    }
    return { orders: orders.length, sent, changed };
  }
  async function refreshStatusAt(order, today) {
    const to = statusFor(order, today);
    if (to !== order.status) {
      const was = order.status;
      if (to === 'processing') await wc.markPaid(order, { note: 'Paid in full.' });
      else await wc.setStatus(order, to, { note: to === 'payment-overdue' ? 'An installment date has passed without payment.' : '', notify: false });
      if (to === 'payment-overdue' && was !== 'payment-overdue') await alertTeam(order);
    }
  }

  /** Payments of an order (order page). */
  const list = (orderId) => WcPayment.findAll({ where: { orderId }, order: [['id', 'ASC']] });

  /** Store API: what the customer sees about payments. */
  function publicState(order) {
    if (!order.schedule) return null;
    const s = state(order);
    return {
      plan: order.paymentPlan, travelDate: order.travelDate,
      paid: fromMinor(s.paid), balance: fromMinor(s.balance), dueNow: fromMinor(Math.min(s.dueNow, s.balance)), overdue: fromMinor(s.overdue),
      next: s.next ? { label: s.next.label, dueDate: s.next.dueDate, amount: s.next.open } : null,
      installments: s.entries.map((x) => ({ no: x.no, label: x.label, dueDate: x.dueDate, amount: x.amount, paid: x.paid, status: x.state })),
      canPayOnline: rpReady() && OPEN_PAY_STATUSES.includes(order.status) && s.balance > 0,
      payUrl: `/api/store/orders/${order.orderKey}/pay`,
      officePayment: cfg().payments?.pay_at_office?.instructions || 'Cash deposit at our office.',
    };
  }

  return { plan, savePlan, buildSchedule, state, statusFor, refreshStatus, attachSchedule, record, amountToPay, startOnline, paymentLink, confirm, byGatewayRef, byLinkId, sendRequest, sweep, list, publicState, rpReady, alertTeam };
}
