/**
 * Cancellation & refund policy
 * ────────────────────────────
 * Packages (Store → Settings → Cancellation; defaults):
 *   31+ days before travel  →   0 % charge
 *   16–30 days              →  25 %
 *   8–15 days               →  50 %
 *   4–7 days                →  75 %
 *   0–3 days                → 100 %
 * The charge is a % of the money paid so far; the rest of the paid money goes to the customer's wallet
 * (to use for a future package or hotel booking). Hotels use the same engine with their own slabs (Hotel settings).
 *
 * A slab list is [{ fromDays, percent }]: the first slab whose `fromDays` ≤ days before travel applies.
 */
import { HttpError } from '../../services/errors.js';
import { toMinor, fromMinor, todayStr } from './service.js';

export const DEFAULT_PACKAGE_SLABS = [
  { fromDays: 31, percent: 0 },
  { fromDays: 16, percent: 25 },
  { fromDays: 8, percent: 50 },
  { fromDays: 4, percent: 75 },
  { fromDays: 0, percent: 100 },
];
export const DEFAULT_HOTEL_SLABS = [
  { fromDays: 1, percent: 0 },
  { fromDays: 0, percent: 100 },
];

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Clean + validate slabs from a form ({ 0: { fromDays, percent }, … } or a list). → { slabs, errors } */
export function readSlabs(input, key = 'slabs') {
  const rows = (Array.isArray(input) ? input : Object.values(input || {})).filter((r) => r && (String(r.fromDays ?? '').trim() !== '' || String(r.percent ?? '').trim() !== ''));
  const errors = {};
  const slabs = rows.map((r, i) => {
    const d = Number(r.fromDays);
    const p = Number(r.percent);
    if (!Number.isInteger(d) || d < 0 || d > 730) errors[`${key}.${i}.fromDays`] = `Row ${i + 1}: days must be a whole number 0–730.`;
    if (!Number.isFinite(p) || p < 0 || p > 100) errors[`${key}.${i}.percent`] = `Row ${i + 1}: charge must be 0–100%.`;
    return { fromDays: d, percent: Math.round(p * 100) / 100 };
  }).sort((a, b) => b.fromDays - a.fromDays);
  if (!slabs.length) errors[key] = 'Add at least one row.';
  else if (!slabs.some((s) => s.fromDays === 0)) errors[key] = 'Add a row for 0 days (cancelling on the day).';
  if (new Set(slabs.map((s) => s.fromDays)).size !== slabs.length) errors[key] = 'Two rows have the same number of days.';
  return { slabs, errors };
}

/** % charged when cancelling `days` before travel / check-in. Past the date → 100. */
export function chargePercent(slabs, days) {
  if (days < 0) return 100;
  const list = [...(slabs || [])].sort((a, b) => b.fromDays - a.fromDays);
  const hit = list.find((s) => days >= s.fromDays);
  return hit ? Number(hit.percent) : 100;
}

/** Human text of a slab list ("31+ days before: free · 16–30 days: 25% · …"). */
export function slabText(slabs, what = 'travel') {
  const list = [...(slabs || [])].sort((a, b) => b.fromDays - a.fromDays);
  return list.map((s, i) => {
    const upper = i === 0 ? null : list[i - 1].fromDays - 1;
    const range = upper === null ? `${s.fromDays}+ days before ${what}` : s.fromDays === upper ? `${s.fromDays} day${s.fromDays === 1 ? '' : 's'} before` : `${s.fromDays}–${upper} days before`;
    return `${s.fromDays === 0 && upper === 0 ? `On the ${what === 'travel' ? 'travel' : 'check-in'} day` : range}: ${Number(s.percent) ? `${s.percent}% charge` : 'no charge'}`;
  }).join(' · ');
}

export function createCancellation({ ctx, models, wc }) {
  const { WcOrderItem } = models;
  const cfg = () => ctx.config();
  const policy = () => {
    const c = cfg().cancellation || {};
    return { slabs: Array.isArray(c.slabs) && c.slabs.length ? c.slabs : DEFAULT_PACKAGE_SLABS, customerCanCancel: c.customerCanCancel !== false, refundTo: c.refundTo === 'original' ? 'original' : 'wallet' };
  };
  async function savePolicy(body = {}, actor = null) {
    const { slabs, errors } = readSlabs(body.slabs);
    if (Object.keys(errors).length) { const { ValidationError } = await import('../../services/errors.js'); throw new ValidationError(errors, Object.values(errors)[0]); }
    const next = { slabs, customerCanCancel: body.customerCanCancel === 'on' || body.customerCanCancel === true, refundTo: 'wallet' };
    await ctx.setConfig({ ...cfg(), cancellation: next });
    await wc.audit({ action: 'cancellation.policy', user: actor, entityType: 'wc-settings', entityLabel: 'Cancellation policy', after: next });
    return policy();
  }

  /** Money received on an order and not refunded yet (minor units). */
  const netPaid = (order) => {
    const received = order.schedule ? toMinor(order.amountPaid || 0) : (['processing', 'completed'].includes(order.status) || order.paidAt ? toMinor(order.total) : 0);
    return Math.max(0, received - toMinor(order.refundedTotal || 0));
  };
  async function travelDateOf(order) {
    if (order.travelDate) return order.travelDate;
    const items = await WcOrderItem.findAll({ where: { orderId: order.id } });
    return items.map((i) => i.travelDate).filter(Boolean).sort()[0] || null;
  }
  const CANCELLABLE = ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing'];

  /** What cancelling now means. → { canCancel, days, percent, paid, charge, refund, refundTo, travelDate, policyText } (minor units) */
  async function preview(order, { today = todayStr(), percent: override = null } = {}) {
    const p = policy();
    const travelDate = await travelDateOf(order);
    const days = travelDate ? daysBetween(today, travelDate) : null;
    const pct = override !== null && override !== undefined && override !== '' ? Math.min(100, Math.max(0, Number(override))) : days === null ? 0 : chargePercent(p.slabs, days);
    const paid = netPaid(order);
    const charge = Math.round((paid * pct) / 100);
    return {
      canCancel: CANCELLABLE.includes(order.status) && (days === null || days >= 0), status: order.status,
      travelDate, days, percent: pct, paid, charge, refund: paid - charge, refundTo: p.refundTo, policyText: slabText(p.slabs, 'travel'), slabs: p.slabs,
    };
  }
  const publicPreview = (x, currency) => ({ ...x, paid: fromMinor(x.paid), charge: fromMinor(x.charge), refund: fromMinor(x.refund), paidText: wc.money(x.paid, currency), chargeText: wc.money(x.charge, currency), refundText: wc.money(x.refund, currency) });

  /**
   * Cancel a package order under the policy (or a % chosen by the team). The refund goes to the customer's wallet.
   * by: 'customer' | 'team'. Returns the preview that was applied.
   */
  async function cancel(order, { actor = null, by = 'team', reason = '', percent = null } = {}) {
    if (by === 'customer' && !policy().customerCanCancel) throw new HttpError(409, wc.messages?.text('cancel.notOnline') || 'This booking cannot be cancelled online. Please contact us.');
    const x = await preview(order, { percent: by === 'team' ? percent : null });
    if (!x.canCancel) throw new HttpError(409, wc.messages?.text('cancel.notAllowed', { status: order.status }) || 'This booking can no longer be cancelled.');
    const why = String(reason || '').trim().slice(0, 300);
    const summary = `Cancelled by ${by === 'customer' ? 'the customer' : actor?.email || 'the team'}${x.days !== null ? ` ${x.days} day${x.days === 1 ? '' : 's'} before travel` : ''}: ${x.percent}% cancellation charge on ${wc.money(x.paid, order.currency)} paid = ${wc.money(x.charge, order.currency)}; ${wc.money(x.refund, order.currency)} to the customer's wallet.${why ? ` Reason: ${why}` : ''}`;
    await wc.setStatus(order, 'cancelled', { actor, note: summary, autoRefund: false });
    order.cancellation = { by, at: new Date().toISOString(), days: x.days, percent: x.percent, paid: fromMinor(x.paid), charge: fromMinor(x.charge), refund: fromMinor(x.refund), refundTo: 'wallet', reason: why || null };
    if (order.changed) order.changed('cancellation', true);
    await order.save();
    if (x.refund > 0) await wc.refund(order, fromMinor(x.refund), { actor, reason: `Cancellation refund (${x.percent}% charge)`, toWallet: true, restock: false, ref: `cancel:order:${order.id}` });
    await wc.audit({ action: 'order.cancel', user: actor, entityType: 'wc-order', entityId: order.id, entityLabel: order.number, after: order.cancellation });
    return x;
  }

  return { policy, savePolicy, preview, publicPreview, cancel, netPaid };
}
