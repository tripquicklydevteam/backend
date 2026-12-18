/**
 * Package Front desk — today's departures, the next two weeks of trips, seats, money to collect,
 * and the charts for the graphical view (WooCommerce → Package front desk).
 *
 * Read-only: nothing here changes an order. Respects the user's assigned packages (scope).
 * Money is in minor units (paise).
 */
import { Op } from 'sequelize';
import { LIVE_ORDER_STATUSES, SALES_STATUSES, ORDER_STATUSES, todayStr, toMinor } from './service.js';

const addDays = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

export function createPackageFrontDesk({ ctx, models, wc }) {
  const { WcOrder, WcOrderItem, WcPayment } = models;

  /**
   * @param {object} o
   * @param {{packages:Set|null}} o.scope   the user's packages (null = all)
   * @param {string} [o.type]               only this package type (content type uid)
   * @param {number} [o.days]               days ahead for the departures chart (default 14)
   */
  async function build({ scope = { packages: null }, type = '', days = 14 } = {}) {
    const t = todayStr();
    const end30 = addDays(t, 30);
    const allowed = (it) => ctx.access.packageAllowed(scope, it.contentTypeUid, it.entryId) && (!type || it.contentTypeUid === type);

    // Trips travelling in the next 30 days (and today).
    const items = (await WcOrderItem.findAll({ where: { travelDate: { [Op.gte]: t, [Op.lt]: end30 } } })).filter(allowed);
    const orderIds = [...new Set(items.map((i) => i.orderId))];
    const orders = orderIds.length ? await WcOrder.findAll({ where: { id: orderIds, status: { [Op.in]: LIVE_ORDER_STATUSES } } }) : [];
    const byId = new Map(orders.map((o) => [o.id, o]));
    const live = items.filter((i) => byId.has(i.orderId));
    const balanceOf = (o) => Math.max(0, toMinor(o.total) - toMinor(o.amountPaid || 0) - 0);
    const payState = (o) => {
      const s = ctx.payments.state(o, t);
      if (s.balance <= 0) return 'paid';
      if (s.overdue > 0 || o.status === 'payment-overdue') return 'overdue';
      return s.paid > 0 ? 'part' : 'unpaid';
    };

    // ── Today's departures, grouped by package ──
    const groups = new Map();
    for (const it of live.filter((i) => i.travelDate === t)) {
      const k = `${it.contentTypeUid}:${it.entryId}`;
      const g = groups.get(k) || { key: k, uid: it.contentTypeUid, id: it.entryId, name: it.name, travellers: 0, orders: [] };
      g.travellers += it.quantity;
      const o = byId.get(it.orderId);
      if (!g.orders.some((x) => x.id === o.id)) g.orders.push(o);
      groups.set(k, g);
    }
    const departuresToday = [...groups.values()].sort((a, b) => b.travellers - a.travellers);

    // ── Travellers per day (next `days` days), split by paid in full / balance due ──
    const window = Array.from({ length: days }, (_, i) => addDays(t, i));
    const perDay = window.map((d) => {
      const list = live.filter((i) => i.travelDate === d);
      const paid = list.filter((i) => payState(byId.get(i.orderId)) === 'paid').reduce((n, i) => n + i.quantity, 0);
      const total = list.reduce((n, i) => n + i.quantity, 0);
      return { date: d, paid, due: total - paid, total, orders: new Set(list.map((i) => i.orderId)).size };
    });

    // ── Upcoming orders by payment state (one order counted once) ──
    const payment = { paid: 0, part: 0, unpaid: 0, overdue: 0 };
    let due = 0;
    for (const o of orders) { payment[payState(o)] += 1; due += balanceOf(o); }

    // ── Top packages, next 30 days (travellers) ──
    const top = new Map();
    for (const it of live) {
      const k = `${it.contentTypeUid}:${it.entryId}`;
      const x = top.get(k) || { label: it.name, value: 0, departures: new Set() };
      x.value += it.quantity; x.departures.add(it.travelDate);
      top.set(k, x);
    }
    const topPackages = [...top.values()].sort((a, b) => b.value - a.value).slice(0, 8)
      .map((x) => ({ label: x.label, value: x.value, sub: `${x.departures.size} travel date${x.departures.size === 1 ? '' : 's'}` }));

    // ── Seats: fixed departures with a seat limit, next 30 days ──
    let seats = [];
    try {
      const inv = await ctx.inventory.list({ from: t, to: addDays(t, 29), scope, type });
      seats = inv.rows.filter((r) => r.capacity).slice(0, 12)
        .map((r) => ({ name: r.name, uid: r.uid, id: r.id, date: r.date, booked: r.booked + (r.blocked || 0), capacity: r.capacity, available: r.available, status: r.status }));
    } catch { seats = []; }

    // ── Money to collect: overdue + installments due in the next 4 weeks ──
    const openOrders = await WcOrder.findAll({ where: { status: { [Op.in]: ['pending', 'on-hold', 'partially-paid', 'payment-overdue'] } }, order: [['travelDate', 'ASC']], limit: 2000 });
    let scoped = openOrders;
    if (scope.packages || type) {
      const ids = new Set((openOrders.length ? await WcOrderItem.findAll({ where: { orderId: openOrders.map((o) => o.id) } }) : []).filter(allowed).map((i) => i.orderId));
      scoped = openOrders.filter((o) => ids.has(o.id));
    }
    const buckets = [
      { label: 'Overdue', overdue: 0, upcoming: 0 },
      { label: 'This week', overdue: 0, upcoming: 0, to: addDays(t, 7) },
      { label: 'Next week', overdue: 0, upcoming: 0, to: addDays(t, 14) },
      { label: 'Week 3', overdue: 0, upcoming: 0, to: addDays(t, 21) },
      { label: 'Week 4', overdue: 0, upcoming: 0, to: addDays(t, 28) },
    ];
    const followUps = [];
    for (const o of scoped) {
      const s = ctx.payments.state(o, t);
      let soon = 0;
      for (const e of s.entries) {
        const open = toMinor(e.open);
        if (!open) continue;
        if (e.dueDate < t) buckets[0].overdue += open;
        else { const b = buckets.slice(1).find((x) => e.dueDate < x.to); if (b) { b.upcoming += open; if (b === buckets[1]) soon += open; } }
      }
      if (s.overdue > 0 || soon > 0) followUps.push({ order: o, overdue: s.overdue, soon, next: s.next, balance: s.balance });
    }
    followUps.sort((a, b) => b.overdue - a.overdue || String(a.next?.dueDate || '').localeCompare(String(b.next?.dueDate || '')));

    // ── Booked vs collected, last 30 days ──
    const month = Array.from({ length: 30 }, (_, i) => addDays(t, i - 29));
    const from = new Date(`${month[0]}T00:00:00`);
    const [made, paidRows] = await Promise.all([
      WcOrder.findAll({ where: { status: { [Op.in]: SALES_STATUSES.concat('pending') }, createdAt: { [Op.gte]: from } }, attributes: ['id', 'total', 'createdAt', 'status'] }),
      WcPayment.findAll({ where: { status: 'paid', paidAt: { [Op.gte]: from } }, attributes: ['id', 'orderId', 'amount', 'paidAt'] }),
    ]);
    let madeOk = made;
    let paidOk = paidRows;
    if (scope.packages || type) {
      const ids = [...new Set(made.map((o) => o.id).concat(paidRows.map((p) => p.orderId)))];
      const okIds = new Set((ids.length ? await WcOrderItem.findAll({ where: { orderId: ids } }) : []).filter(allowed).map((i) => i.orderId));
      madeOk = made.filter((o) => okIds.has(o.id));
      paidOk = paidRows.filter((p) => okIds.has(p.orderId));
    }
    const booked = new Map(month.map((d) => [d, 0]));
    const collected = new Map(month.map((d) => [d, 0]));
    for (const o of madeOk) { const d = todayStr(new Date(o.createdAt)); if (booked.has(d)) booked.set(d, booked.get(d) + toMinor(o.total)); }
    for (const p of paidOk) { const d = todayStr(new Date(p.paidAt)); if (collected.has(d)) collected.set(d, collected.get(d) + toMinor(p.amount)); }
    const money = month.map((d) => ({ date: d, booked: booked.get(d), collected: collected.get(d) }));

    // ── Waiting for the team: pending / on-hold orders (newest first) ──
    const waiting = scoped.filter((o) => ['pending', 'on-hold'].includes(o.status)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 15);

    return {
      today: t, days, departuresToday, perDay, payment, due, upcomingOrders: orders.length,
      travellers30: live.reduce((n, i) => n + i.quantity, 0), topPackages, seats,
      buckets: buckets.map(({ label, overdue, upcoming }) => ({ label, overdue, upcoming })), followUps: followUps.slice(0, 20), followUpCount: followUps.length,
      money, waiting, ORDER_STATUSES,
    };
  }

  return { build };
}

export default createPackageFrontDesk;
