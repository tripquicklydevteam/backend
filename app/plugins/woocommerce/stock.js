/**
 * Inventory management shared by packages and hotels (industry style):
 *   - Ledger: every stock change (booking, cancel, hold expiry, blocks, allotments, out-of-order, capacity…) with who and why.
 *   - Allotments: stock held for agents / corporates / channels until N release days before the date; unused stock then
 *     returns to everyone; bookings made "from the allotment" use it.
 *   - Waitlist: customers for sold-out dates; when stock frees up the first fitting request is offered (email) for N hours.
 *   - Alerts: low-stock / sold-out / overbooked, shown on the Inventory pages and e-mailed once per date.
 *
 * Kinds: a package type uid ('group-package', 'personal-package') or 'hotel-room'. Each kind registers an adapter:
 *   { label, name(id) → string, available(id, date, dateTo) → number | null (null = no limit), hotelId?(id) }
 */
import { Op } from 'sequelize';
import { HttpError, ValidationError, notFound } from '../../services/errors.js';
import mailService from '../../services/mailService.js';
import { todayStr } from './service.js';

export const LOG_KINDS = {
  booking: 'Booked', cancel: 'Cancelled / freed', reinstate: 'Booked again', modify: 'Dates changed', 'hold-expired': 'Unpaid hold expired',
  block: 'Seats blocked', release: 'Block released', allotment: 'Allotment added', 'allotment-release': 'Allotment released', 'out-of-order': 'Out of order',
  capacity: 'Capacity changed', 'stop-sell': 'Stop sell', overbook: 'Overbooking limit', 'waitlist-offer': 'Offered to waitlist', alert: 'Alert',
};
export const WAITLIST_STATUSES = { waiting: 'Waiting', offered: 'Offered', booked: 'Booked', expired: 'Offer expired', cancelled: 'Cancelled' };
export const ALLOTMENT_STATUSES = { active: 'Active', released: 'Released', cancelled: 'Cancelled' };

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const clean = (v, max = 200) => (v === undefined || v === null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createStock({ ctx, models }) {
  const { WcInventoryLog, WcAllotment, WcWaitlist } = models;
  const kinds = new Map();
  const cfg = () => ctx.config();
  const audit = (p) => ctx.hooks.run('audit.event', { category: 'commerce', status: 'success', ...p, action: `commerce.inventory.${p.action}` }).catch(() => {});
  const kindOf = (t) => { const k = kinds.get(t); if (!k) throw new ValidationError({ subject: 'Choose a package or room type.' }); return k; };
  const isHotel = (t) => t === 'hotel-room';

  function registerKind(type, adapter) { kinds.set(type, adapter); }
  const kindLabel = (t) => kinds.get(t)?.label || t;
  async function nameOf(t, id) { try { return (await kinds.get(t)?.name(id)) || `#${id}`; } catch { return `#${id}`; } }

  // ── Ledger ──
  /** Write one ledger row; never throws. */
  async function log(row) {
    try {
      return await WcInventoryLog.create({
        subjectType: row.subjectType, subjectId: Number(row.subjectId), hotelId: row.hotelId ?? null, date: row.date || null, dateTo: row.dateTo || null,
        change: row.change ?? null, kind: row.kind, ref: clean(row.ref, 60) || null, note: clean(row.note, 300) || null, byEmail: row.user?.email || row.byEmail || null, meta: row.meta || null,
      });
    } catch (err) { console.error('[inventory] ledger failed:', err.message); return null; }
  }
  async function ledger({ for: forWhat = '', subjectType = '', subjectId = null, hotelIds = null, packageKeys = null, kind = '', from = '', to = '', page = 1, perPage = 50 } = {}) {
    const where = {};
    if (forWhat === 'hotels') where.subjectType = 'hotel-room';
    if (forWhat === 'packages') where.subjectType = { [Op.ne]: 'hotel-room' };
    if (subjectType) where.subjectType = subjectType;
    if (subjectId) where.subjectId = Number(subjectId);
    if (LOG_KINDS[kind]) where.kind = kind;
    if (isDate(from) || isDate(to)) where.date = { ...(isDate(from) ? { [Op.gte]: from } : {}), ...(isDate(to) ? { [Op.lte]: to } : {}) };
    if (hotelIds || packageKeys) {
      const or = [];
      if (forWhat !== 'packages') or.push(hotelIds ? { subjectType: 'hotel-room', hotelId: { [Op.in]: [...hotelIds] } } : { subjectType: 'hotel-room' });
      if (forWhat !== 'hotels') {
        if (packageKeys) for (const k of packageKeys) { const [t, id] = k.split(':'); or.push({ subjectType: t, subjectId: Number(id) }); }
        else or.push({ subjectType: { [Op.ne]: 'hotel-room' } });
      }
      where[Op.and] = [{ [Op.or]: or.length ? or : [{ id: 0 }] }];
    }
    const { rows, count } = await WcInventoryLog.findAndCountAll({ where, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: perPage, offset: (Math.max(1, page) - 1) * perPage });
    const names = new Map();
    for (const r of rows) { const k = `${r.subjectType}:${r.subjectId}`; if (!names.has(k)) names.set(k, await nameOf(r.subjectType, r.subjectId)); }
    return { rows, count, names };
  }

  // ── Allotments ──
  const holdsOn = (a, date, today = todayStr()) => a.status === 'active' && date >= a.dateFrom && date <= a.dateTo && addDays(date, -(a.releaseDays || 0)) > today;
  const releaseDate = (a) => addDays(a.dateFrom, -(a.releaseDays || 0));
  async function allotments({ for: forWhat = '', status = 'active', subjectType = '', subjectId = null, scope = null } = {}) {
    const where = {};
    if (ALLOTMENT_STATUSES[status]) where.status = status;
    if (forWhat === 'hotels') where.subjectType = 'hotel-room';
    if (forWhat === 'packages') where.subjectType = { [Op.ne]: 'hotel-room' };
    if (subjectType) where.subjectType = subjectType;
    if (subjectId) where.subjectId = Number(subjectId);
    let rows = await WcAllotment.findAll({ where, order: [['dateFrom', 'ASC'], ['id', 'ASC']] });
    if (scope) rows = rows.filter((a) => (isHotel(a.subjectType) ? !scope.hotels || scope.hotels.has(a.hotelId) : !scope.packages || scope.packages.has(`${a.subjectType}:${a.subjectId}`)));
    const out = [];
    for (const a of rows) {
      const k = kinds.get(a.subjectType);
      const used = k?.allotmentUsed ? await k.allotmentUsed(a) : 0;
      out.push({ a, name: await nameOf(a.subjectType, a.subjectId), used, left: Math.max(0, a.quantity * (k?.nights ? k.nights(a) : 1) - used), releaseOn: releaseDate(a), holding: holdsOn(a, a.dateFrom) || holdsOn(a, a.dateTo), kindLabel: kindLabel(a.subjectType) });
    }
    return out;
  }
  async function createAllotment(body, user) {
    const errors = {};
    const [subjectType, sid] = String(body.subject || '').split(':');
    const subjectId = Number(sid);
    const k = kinds.get(subjectType);
    if (!k || !subjectId) errors.subject = isHotel(subjectType) ? 'Choose the room type.' : 'Choose the package.';
    const partner = clean(body.partner, 120);
    if (!partner) errors.partner = 'Enter the agent / company name.';
    const dateFrom = clean(body.dateFrom, 10);
    const dateTo = isHotel(subjectType) ? clean(body.dateTo, 10) || dateFrom : dateFrom;
    if (!isDate(dateFrom)) errors.dateFrom = isHotel(subjectType) ? 'Choose the first night.' : 'Choose the travel date.';
    else if (dateFrom < todayStr()) errors.dateFrom = 'The date has passed.';
    if (isHotel(subjectType) && (!isDate(dateTo) || dateTo < dateFrom)) errors.dateTo = 'The last night must be on or after the first night.';
    const quantity = Number(body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) errors.quantity = isHotel(subjectType) ? 'Rooms per night: 1 or more.' : 'Seats: 1 or more.';
    const releaseDays = body.releaseDays === '' || body.releaseDays === undefined ? 7 : Number(body.releaseDays);
    if (!Number.isInteger(releaseDays) || releaseDays < 0 || releaseDays > 365) errors.releaseDays = 'Release: 0 to 365 days before.';
    if (!Object.keys(errors).length && k.validateDate) { const e = await k.validateDate(subjectId, dateFrom, dateTo); if (e) errors.dateFrom = e; }
    if (!Object.keys(errors).length) {
      const avail = await k.available(subjectId, dateFrom, dateTo);
      if (avail !== null && quantity > avail) errors.quantity = `Only ${avail} ${isHotel(subjectType) ? `room${avail === 1 ? '' : 's'}` : `seat${avail === 1 ? '' : 's'}`} free${isHotel(subjectType) ? ' on every night' : ''} — the allotment cannot be bigger.`;
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const a = await WcAllotment.create({
      subjectType, subjectId, hotelId: k.hotelId ? await k.hotelId(subjectId) : null, partner, code: clean(body.code, 40) || null, dateFrom, dateTo, quantity, releaseDays, status: 'active',
      note: clean(body.note, 300) || null, createdByEmail: user?.email || null,
    });
    await log({ subjectType, subjectId, hotelId: a.hotelId, date: dateFrom, dateTo: isHotel(subjectType) ? dateTo : null, change: quantity, kind: 'allotment', ref: a.code || partner, note: `${partner}: ${quantity} held, released ${a.releaseDays} days before`, user });
    await audit({ action: 'allotment', user, entityType: 'allotment', entityId: a.id, entityLabel: `${partner} · ${await nameOf(subjectType, subjectId)}`, after: { dateFrom, dateTo, quantity, releaseDays } });
    return a;
  }
  /** Give the unused part back now (manual release) or cancel it. */
  async function releaseAllotment(id, user, { cancel = false } = {}) {
    const a = await WcAllotment.findByPk(Number(id));
    if (!a) throw notFound('Allotment');
    if (a.status !== 'active') throw new HttpError(409, 'This allotment is not active.');
    await a.update({ status: cancel ? 'cancelled' : 'released', releasedAt: new Date(), releasedByEmail: user?.email || null });
    await log({ subjectType: a.subjectType, subjectId: a.subjectId, hotelId: a.hotelId, date: a.dateFrom, dateTo: isHotel(a.subjectType) ? a.dateTo : null, change: -a.quantity, kind: 'allotment-release', ref: a.code || a.partner, note: cancel ? 'Cancelled' : 'Released by hand', user });
    await audit({ action: cancel ? 'allotment-cancel' : 'allotment-release', user, entityType: 'allotment', entityId: a.id, entityLabel: a.partner });
    await offerWaitlist(a.subjectType, a.subjectId, a.dateFrom, a.dateTo);
    return a;
  }

  // ── Waitlist ──
  async function waitlist({ for: forWhat = '', status = 'waiting', subjectType = '', subjectId = null, scope = null } = {}) {
    const where = {};
    if (WAITLIST_STATUSES[status]) where.status = status;
    if (forWhat === 'hotels') where.subjectType = 'hotel-room';
    if (forWhat === 'packages') where.subjectType = { [Op.ne]: 'hotel-room' };
    if (subjectType) where.subjectType = subjectType;
    if (subjectId) where.subjectId = Number(subjectId);
    let rows = await WcWaitlist.findAll({ where, order: [['date', 'ASC'], ['createdAt', 'ASC']] });
    if (scope) rows = rows.filter((w) => (isHotel(w.subjectType) ? !scope.hotels || scope.hotels.has(w.hotelId) : !scope.packages || scope.packages.has(`${w.subjectType}:${w.subjectId}`)));
    const out = [];
    for (const w of rows) out.push({ w, name: await nameOf(w.subjectType, w.subjectId), kindLabel: kindLabel(w.subjectType) });
    const counts = {};
    for (const s of Object.keys(WAITLIST_STATUSES)) counts[s] = await WcWaitlist.count({ where: { ...(where.subjectType ? { subjectType: where.subjectType } : {}), status: s } });
    return { rows: out, counts };
  }
  /** Join the waitlist (website / app or the team). */
  async function joinWaitlist(body, { user = null, source = 'website' } = {}) {
    const errors = {};
    const subjectType = String(body.type || body.subjectType || '');
    const subjectId = Number(body.id || body.subjectId);
    const k = kinds.get(subjectType);
    if (!k || !subjectId) errors.id = 'Choose the package or room type.';
    const date = clean(body.date || body.travelDate || body.checkIn, 10);
    const dateTo = isHotel(subjectType) ? clean(body.dateTo || body.checkOut, 10) : null;
    if (!isDate(date) || date < todayStr()) errors.date = 'Choose a date from today.';
    if (isHotel(subjectType) && (!isDate(dateTo) || dateTo <= date)) errors.dateTo = 'Check-out must be after check-in.';
    const quantity = Number(body.quantity ?? body.persons ?? body.rooms ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) errors.quantity = 'Enter 1 or more.';
    const name = clean(body.name, 120);
    if (!name) errors.name = 'Enter your name.';
    const phone = clean(body.phone, 40);
    const email = clean(body.email, 254).toLowerCase();
    if (!phone && !email) errors.phone = 'Enter a phone number or email so we can reach you.';
    if (email && !EMAIL_RE.test(email)) errors.email = 'Enter a valid email.';
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the waitlist request.');
    const avail = await k.available(subjectId, date, isHotel(subjectType) ? addDays(dateTo, -1) : date);
    if (source !== 'team' && avail !== null && avail >= quantity) throw new HttpError(409, 'This date is not sold out — you can book it now.');
    const w = await WcWaitlist.create({ subjectType, subjectId, hotelId: k.hotelId ? await k.hotelId(subjectId) : null, date, dateTo, quantity, name, phone: phone || null, email: email || null, note: clean(body.note, 300) || null, source, status: 'waiting', createdByEmail: user?.email || null });
    await audit({ action: 'waitlist', user, entityType: 'waitlist', entityId: w.id, entityLabel: `${name} · ${await nameOf(subjectType, subjectId)} · ${date}` });
    return w;
  }
  async function setWaitlistStatus(id, status, user) {
    if (!WAITLIST_STATUSES[status]) throw new ValidationError({ status: 'Unknown status.' });
    const w = await WcWaitlist.findByPk(Number(id));
    if (!w) throw notFound('Waitlist request');
    const before = w.status;
    await w.update({ status, ...(status === 'offered' ? { offeredAt: new Date(), offerExpiresAt: new Date(Date.now() + offerHours() * 3_600_000) } : {}) });
    await audit({ action: 'waitlist-status', user, entityType: 'waitlist', entityId: w.id, entityLabel: w.name, before: { status: before }, after: { status } });
    if (status === 'offered') await sendOffer(w);
    return w;
  }
  const offerHours = () => Math.max(1, Number(cfg().waitlistOfferHours) || 24);
  async function sendOffer(w) {
    if (!w.email) return;
    const name = await nameOf(w.subjectType, w.subjectId);
    const when = isHotel(w.subjectType) ? `${w.date} → ${w.dateTo}` : w.date;
    const store = cfg().storeName || 'our team';
    await mailService.send({
      to: w.email,
      subject: `Good news — ${name} is available on ${w.date}`,
      text: `Hello ${w.name},\n\nYou asked to be told when ${name} (${when}) has space for ${w.quantity}. It is available now and we are keeping it for you for ${offerHours()} hours.\nReply to this email or call us to book.\n\n— ${store}`,
    }).catch((err) => console.error('[inventory] waitlist email failed:', err.message));
  }
  /**
   * Stock freed up for a subject / date(s): offer it to the first waiting requests that fit (oldest first),
   * then expire old offers. Called after cancellations, released blocks / allotments and capacity increases.
   */
  async function offerWaitlist(subjectType, subjectId, date, dateTo = null) {
    const k = kinds.get(subjectType);
    if (!k) return 0;
    await expireOffers();
    const where = { subjectType, subjectId: Number(subjectId), status: 'waiting' };
    if (isHotel(subjectType)) where.date = { [Op.lte]: dateTo || date }; else where.date = date;
    const waiting = await WcWaitlist.findAll({ where, order: [['createdAt', 'ASC']] });
    let offered = 0;
    for (const w of waiting) {
      if (isHotel(subjectType) && w.dateTo && w.dateTo <= date) continue; // stay does not touch the freed nights
      const held = await WcWaitlist.sum('quantity', { where: { subjectType, subjectId: Number(subjectId), status: 'offered', date: w.date } }) || 0;
      const avail = await k.available(w.subjectId, w.date, isHotel(subjectType) ? addDays(w.dateTo, -1) : w.date);
      if (avail !== null && avail - held < w.quantity) continue;
      await w.update({ status: 'offered', offeredAt: new Date(), offerExpiresAt: new Date(Date.now() + offerHours() * 3_600_000) });
      await log({ subjectType, subjectId, hotelId: w.hotelId, date: w.date, dateTo: w.dateTo, change: null, kind: 'waitlist-offer', ref: w.name, note: `Offered ${w.quantity} for ${offerHours()} h` });
      await sendOffer(w);
      offered += 1;
    }
    return offered;
  }
  async function expireOffers() {
    const old = await WcWaitlist.findAll({ where: { status: 'offered', offerExpiresAt: { [Op.lt]: new Date() } } });
    for (const w of old) await w.update({ status: 'expired' });
    return old.length;
  }
  /** Waiting / offered requests per "type:id|date" (for the inventory lists). */
  async function waitingMap(subjectType = null) {
    const rows = await WcWaitlist.findAll({ where: { status: { [Op.in]: ['waiting', 'offered'] }, ...(subjectType ? { subjectType } : {}) }, attributes: ['subjectType', 'subjectId', 'date', 'quantity'] });
    const out = new Map();
    for (const r of rows) { const key = `${r.subjectType}:${r.subjectId}|${r.date}`; out.set(key, (out.get(key) || 0) + r.quantity); }
    return out;
  }

  // ── Alerts ──
  const lowLevel = (t) => (isHotel(t) ? Number(cfg().lowRooms) || 2 : Number(cfg().lowSeats) || 5);
  /** Classify a date: sold-out / low / overbooked / ok. */
  const level = (t, cap, taken) => (cap === null ? 'ok' : taken > cap ? 'overbooked' : cap - taken <= 0 ? 'sold-out' : cap - taken <= lowLevel(t) ? 'low' : 'ok');
  /** After a booking: e-mail the alert address once per subject / date / level. */
  async function checkAlert(subjectType, subjectId, date, { cap, taken, hotelId = null }) {
    const lv = level(subjectType, cap, taken);
    if (lv === 'ok') return null;
    const done = await WcInventoryLog.findOne({ where: { subjectType, subjectId: Number(subjectId), date, kind: 'alert', note: lv } });
    if (done) return lv;
    await log({ subjectType, subjectId, hotelId, date, kind: 'alert', note: lv, meta: { cap, taken } });
    const to = clean(cfg().stockAlertEmail, 254);
    if (to && EMAIL_RE.test(to)) {
      const name = await nameOf(subjectType, subjectId);
      const word = { 'sold-out': 'is sold out', low: `has only ${Math.max(0, cap - taken)} left`, overbooked: `is overbooked by ${taken - cap}` }[lv];
      await mailService.send({ to, subject: `Inventory: ${name} ${word} on ${date}`, text: `${name} ${word} on ${date} (${taken} of ${cap} taken).\n\nWooCommerce → Inventory` }).catch(() => {});
    }
    return lv;
  }

  return {
    registerKind, kinds, kindLabel, nameOf, log, ledger, allotments, createAllotment, releaseAllotment, holdsOn, releaseDate,
    waitlist, joinWaitlist, setWaitlistStatus, offerWaitlist, expireOffers, waitingMap, level, lowLevel, checkAlert,
  };
}
