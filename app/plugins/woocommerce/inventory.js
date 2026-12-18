/**
 * Package inventory
 * ─────────────────
 * Seats per travel date of every package:
 *   Group Package    — each fixed travel date has its own total vacancy (Package data box);
 *   Personal Package — "total vacancy per travel date" applies to every date a customer picks.
 * Booked = persons on pending, on-hold, processing and completed orders. Blocked = seats held back here
 * (e.g. for an agent or a VIP group) until released — blocks are never deleted, only released.
 * Available = total vacancy − booked − blocked.
 */
import { Op } from 'sequelize';
import { HttpError, ValidationError, notFound } from '../../services/errors.js';
import { todayStr } from './service.js';

const DAY = 86_400_000;
const addDays = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export const SEAT_STATUSES = { open: 'Open', low: 'Few seats left', 'sold-out': 'Sold out', overbooked: 'Overbooked', unlimited: 'No seat limit', passed: 'Date passed' };

export function createInventory({ ctx, models, wc }) {
  const { WcOrderItem, WcOrder, WcSeatBlock } = models;
  const lowSeats = () => Number(ctx.config().lowSeats) || 5;

  /** Booked & blocked persons per travel date of one package → Map(date → { booked, blocked, orders }). */
  async function usage(uid, id, { from = null, to = null } = {}) {
    const out = new Map();
    const get = (d) => { if (!out.has(d)) out.set(d, { booked: 0, blocked: 0, orders: 0, allotted: 0, held: 0, pickup: 0 }); return out.get(d); };
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);
    const dateWhere = { [Op.ne]: null, ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lte]: to } : {}) };
    const items = await WcOrderItem.findAll({ where: { contentTypeUid: uid, entryId: id, travelDate: dateWhere }, attributes: ['orderId', 'travelDate', 'quantity'] });
    if (items.length) {
      const liveOrders = await WcOrder.findAll({ where: { id: { [Op.in]: [...new Set(items.map((i) => i.orderId))] }, status: { [Op.in]: ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing', 'completed'] } }, attributes: ['id', 'status', 'createdAt'] });
      const byId = new Map(liveOrders.map((o) => [o.id, o]));
      for (const it of items) {
        const o = byId.get(it.orderId);
        if (!o) continue;
        const u = get(it.travelDate); u.booked += it.quantity; u.orders += 1;
        if (o.status === 'pending') u.held += it.quantity; // unpaid online orders hold seats until they expire
        if (new Date(o.createdAt) >= weekAgo) u.pickup += it.quantity; // booked in the last 7 days
      }
    }
    for (const b of await WcSeatBlock.findAll({ where: { contentTypeUid: uid, entryId: id, releasedAt: null, travelDate: dateWhere }, attributes: ['travelDate', 'seats'] })) get(b.travelDate).blocked += b.seats;
    // Allotments still holding seats (unused part, until their release date).
    if (models.WcAllotment) {
      const today = todayStr();
      for (const a of await models.WcAllotment.findAll({ where: { subjectType: uid, subjectId: id, status: 'active' } })) {
        if (!wc.allotmentHolds(a, a.dateFrom, today)) continue;
        const left = await wc.allotmentLeft(a, a.dateFrom);
        if (left) get(a.dateFrom).allotted += left;
      }
    }
    return out;
  }

  const row = ({ choice, date, cap, u, today }) => {
    const booked = u?.booked || 0;
    const blocked = u?.blocked || 0;
    const allotted = u?.allotted || 0;
    const available = cap === null ? null : Math.max(0, cap - booked - blocked - allotted);
    const min = choice.fixed ? (choice.dates.find((d) => d.date === date)?.minPersons ?? choice.minPersons) : choice.minPersons;
    const over = cap !== null && booked + blocked + allotted > cap;
    const status = date < today ? 'passed' : cap === null ? 'unlimited' : over ? 'overbooked' : available < min || available === 0 ? 'sold-out' : available <= lowSeats() ? 'low' : 'open';
    return {
      key: `${choice.uid}:${choice.id}`, uid: choice.uid, id: choice.id, name: choice.name, type: choice.type, fixed: choice.fixed, date, capacity: cap, booked, blocked, allotted, available, status,
      held: u?.held || 0, pickup: u?.pickup || 0, overbookBy: over ? booked + blocked + allotted - cap : 0, overbookLimit: choice.overbookSeats || 0,
      orders: u?.orders || 0, used: cap ? Math.min(100, Math.round(((booked + blocked + allotted) / cap) * 100)) : null,
      price: choice.fixed ? choice.dates.find((d) => d.date === date)?.gross ?? null : choice.gross,
    };
  };

  /**
   * Inventory rows: Group Packages → every travel date in the period; Personal Packages → every date in the period that has
   * bookings or blocks, plus a summary row for the package (vacancy per date).
   */
  async function list({ type = '', packageKey = '', from = null, to = null, status = '', q = '', scope = null } = {}) {
    const today = todayStr();
    const f = isDate(from) ? from : today;
    const t = isDate(to) && to >= f ? to : addDays(f, 180);
    let choices = await wc.packageChoices();
    if (type) choices = choices.filter((c) => c.uid === type);
    if (packageKey) choices = choices.filter((c) => `${c.uid}:${c.id}` === packageKey);
    if (q) choices = choices.filter((c) => c.name.toLowerCase().includes(String(q).toLowerCase()));
    if (scope?.packages) choices = choices.filter((c) => scope.packages.has(`${c.uid}:${c.id}`)); // the user's packages only
    const rows = [];
    const personal = [];
    for (const c of choices) {
      const u = await usage(c.uid, c.id, { from: f, to: t });
      if (c.fixed) {
        for (const d of c.dates) if (d.date >= f && d.date <= t) rows.push(row({ choice: c, date: d.date, cap: d.seats ?? null, u: u.get(d.date), today }));
      } else {
        const dates = [...u.keys()].filter((d) => d >= f && d <= t).sort();
        for (const d of dates) rows.push(row({ choice: c, date: d, cap: c.seatsPerDate ?? null, u: u.get(d), today }));
        personal.push({ key: `${c.uid}:${c.id}`, name: c.name, seatsPerDate: c.seatsPerDate ?? null, datesBooked: dates.length, booked: dates.reduce((s, d) => s + u.get(d).booked, 0) });
      }
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    const filtered = status ? rows.filter((r) => r.status === status) : rows;
    const totals = {
      dates: rows.length, capacity: rows.reduce((s, r) => s + (r.capacity || 0), 0), booked: rows.reduce((s, r) => s + r.booked, 0), blocked: rows.reduce((s, r) => s + r.blocked, 0),
      available: rows.reduce((s, r) => s + (r.available || 0), 0), soldOut: rows.filter((r) => r.status === 'sold-out').length, low: rows.filter((r) => r.status === 'low').length,
      allotted: rows.reduce((s, r) => s + r.allotted, 0), held: rows.reduce((s, r) => s + r.held, 0), pickup: rows.reduce((s, r) => s + r.pickup, 0), overbooked: rows.filter((r) => r.status === 'overbooked').length,
    };
    // Waiting customers per row + alerts (sold out / few left / overbooked, upcoming only).
    const waiting = ctx.stock ? await ctx.stock.waitingMap() : new Map();
    for (const r of rows) r.waiting = waiting.get(`${r.uid}:${r.id}|${r.date}`) || 0;
    totals.waiting = rows.reduce((s, r) => s + r.waiting, 0);
    const alerts = rows.filter((r) => ['sold-out', 'low', 'overbooked'].includes(r.status)).slice(0, 50);
    return { rows: filtered, personal, totals, alerts, from: f, to: t, lowSeats: lowSeats() };
  }

  /** One package & travel date: its numbers, orders and blocks. */
  async function day(uid, id, date) {
    if (!wc.isPackageType(uid) || !isDate(date)) throw notFound('Travel date');
    const choice = (await wc.packageChoices()).find((c) => c.uid === uid && c.id === Number(id));
    if (!choice) throw notFound('Package');
    const u = (await usage(uid, Number(id), { from: date, to: date })).get(date);
    const cap = choice.fixed ? choice.dates.find((d) => d.date === date)?.seats ?? null : choice.seatsPerDate ?? null;
    const items = await WcOrderItem.findAll({ where: { contentTypeUid: uid, entryId: Number(id), travelDate: date }, order: [['id', 'DESC']] });
    const orders = items.length ? await WcOrder.findAll({ where: { id: { [Op.in]: [...new Set(items.map((i) => i.orderId))] } }, paranoid: false }) : [];
    const byId = new Map(orders.map((o) => [o.id, o]));
    const blocks = await WcSeatBlock.findAll({ where: { contentTypeUid: uid, entryId: Number(id), travelDate: date }, order: [['releasedAt', 'ASC'], ['id', 'DESC']] });
    return {
      ...row({ choice, date, cap, u, today: todayStr() }), isTravelDate: !choice.fixed || choice.dates.some((d) => d.date === date),
      lines: items.map((it) => ({ item: it, order: byId.get(it.orderId) })).filter((x) => x.order), blocks,
    };
  }

  /** Hold seats back on a travel date. */
  async function block({ packageKey, date, seats, reason }, actor) {
    const errors = {};
    const m = /^([a-z0-9-]+):(\d+)$/.exec(String(packageKey || ''));
    if (!m || !wc.isPackageType(m[1])) errors.packageKey = 'Choose a package.';
    if (!isDate(date)) errors.date = 'Choose the travel date.';
    else if (date < todayStr()) errors.date = 'The date has passed.';
    const n = Number(seats);
    if (!Number.isInteger(n) || n < 1 || n > 10000) errors.seats = 'Enter the number of seats (1 or more).';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const [uid, id] = [m[1], Number(m[2])];
    const d = await day(uid, id, date);
    if (!d.isTravelDate) throw new ValidationError({ date: `${date} is not a travel date of ${d.name}.` }, `${date} is not a travel date of ${d.name}.`);
    if (d.available !== null && n > d.available) throw new ValidationError({ seats: `Only ${d.available} seat${d.available === 1 ? '' : 's'} available on ${date}.` }, `Only ${d.available} seats available on ${date}.`);
    const b = await WcSeatBlock.create({ contentTypeUid: uid, entryId: id, travelDate: date, seats: n, reason: String(reason || '').trim().slice(0, 200) || null, createdById: actor?.id || null, createdByEmail: actor?.email || null });
    await wc.audit({ action: 'inventory.block', user: actor, entityType: 'wc-seat-block', entityId: b.id, entityLabel: `${d.name} · ${date}`, after: { seats: n, reason: b.reason } });
    await ctx.stock?.log({ subjectType: uid, subjectId: id, date, change: n, kind: 'block', ref: `Block #${b.id}`, note: b.reason, user: actor });
    return { block: b, day: d };
  }

  async function release(blockId, actor) {
    const b = await WcSeatBlock.findByPk(blockId);
    if (!b) throw notFound('Seat block');
    if (b.releasedAt) throw new HttpError(409, 'These seats are already released.');
    await b.update({ releasedAt: new Date(), releasedByEmail: actor?.email || null });
    await wc.audit({ action: 'inventory.release', user: actor, entityType: 'wc-seat-block', entityId: b.id, entityLabel: `${b.contentTypeUid}:${b.entryId} · ${b.travelDate}`, before: { seats: b.seats } });
    await ctx.stock?.log({ subjectType: b.contentTypeUid, subjectId: b.entryId, date: b.travelDate, change: -b.seats, kind: 'release', ref: `Block #${b.id}`, user: actor });
    await ctx.stock?.offerWaitlist(b.contentTypeUid, b.entryId, b.travelDate);
    return b;
  }

  return { list, day, block, release, usage, lowSeats };
}
