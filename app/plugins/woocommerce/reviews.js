/**
 * Reviews for packages AND hotels — one system (WooCommerce → Reviews).
 *
 *  subjectType: 'hotel' or a package type ('group-package', 'personal-package'); subjectId: hotel id / entry id.
 *  Guests review from a real order / stay (verified) through the API; the team can add reviews (e.g. phone feedback).
 *  Moderation: pending → approved / rejected / spam; a public reply; Trash (never deleted).
 *  Approved reviews update the rating shown on the package (WcPackage.ratingAvg / ratingCount) or hotel.
 */
import { Op } from 'sequelize';
import { HttpError, ValidationError, notFound } from '../../services/errors.js';
import { todayStr } from './service.js';

export const REVIEW_STATUSES = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', spam: 'Spam' };
export const TRIP_TYPES = { family: 'Family', couple: 'Couple', solo: 'Solo', business: 'Business', friends: 'Friends' };
/** Optional part ratings (1–5) by kind of review. */
export const PART_RATINGS = {
  hotel: { cleanliness: 'Cleanliness', service: 'Service', location: 'Location', rooms: 'Rooms', value: 'Value for money' },
  package: { itinerary: 'Itinerary', guide: 'Guide & staff', stay: 'Stay', transport: 'Transport', value: 'Value for money' },
};
export const kindOf = (subjectType) => (subjectType === 'hotel' ? 'hotel' : 'package');

const clean = (v, max = 200) => (v === undefined || v === null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const text = (v, max = 3000) => (v === undefined || v === null ? '' : String(v).replace(/\r\n/g, '\n').trim().slice(0, max));
const HTML_RE = /<\s*(script|iframe|a|img|style)\b/i;

export function createReviews({ ctx, models, wc }) {
  const { WcReview, WcOrder, WcOrderItem, WcPackage } = models;
  const { hooks, registry, entryService } = ctx;
  const audit = (p) => hooks.run('audit.event', { category: 'commerce', status: 'success', ...p, action: `commerce.review.${p.action}` }).catch(() => {});
  const isPackage = (t) => wc.isPackageType(t);
  const validType = (t) => t === 'hotel' || isPackage(t);
  /** Hotel reviews are split into Hotels and Homestays & Villas (the hotel module knows which hotel is which). */
  const homestayIds = async () => (await hooks.collect('wc.homestayHotelIds', {})).flat().map(Number).filter(Boolean);
  async function forWhere(forWhat) {
    if (forWhat === 'packages') return { subjectType: { [Op.ne]: 'hotel' } };
    if (forWhat !== 'hotels' && forWhat !== 'homestays') return {};
    const hs = await homestayIds();
    return forWhat === 'homestays' ? { subjectType: 'hotel', subjectId: hs.length ? hs : [0] } : { subjectType: 'hotel', ...(hs.length ? { subjectId: { [Op.notIn]: hs } } : {}) };
  }

  // ── Names of what was reviewed ──────────────────────────────────────────────
  /** Map("type:id" → name) for a list of reviews (packages via Content Manager, hotels via the hotel module). */
  async function subjectNames(rows) {
    const out = new Map();
    const byType = new Map();
    for (const r of rows) { if (!byType.has(r.subjectType)) byType.set(r.subjectType, new Set()); byType.get(r.subjectType).add(r.subjectId); }
    for (const [type, ids] of byType) {
      if (type === 'hotel') {
        for (const h of await hooks.collect('wc.reviewHotels', { ids: [...ids] })) out.set(`hotel:${h.id}`, h.name);
        continue;
      }
      const t = registry.get(type);
      if (!t) continue;
      for (const id of ids) {
        const raw = await entryService.getRaw(type, id).catch(() => null);
        const f = entryService.displayField(t.schema);
        out.set(`${type}:${id}`, (raw && f && raw.data?.[f]) || `${t.schema.displayName} #${id}`);
      }
    }
    return out;
  }
  const typeLabel = (t) => (t === 'hotel' ? 'Hotel' : registry.getSchema(t)?.displayName || t);

  // ── Validation ──────────────────────────────────────────────────────────────
  function reviewInput(body, { kind, team = false } = {}) {
    const errors = {};
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Choose 1 to 5 stars.';
    const title = clean(body.title, 150);
    const reviewText = text(body.body ?? body.review, 3000);
    if (reviewText && reviewText.length < 10 && !team) errors.body = 'Write at least 10 characters, or leave it empty.';
    if (HTML_RE.test(`${title} ${reviewText}`)) errors.body = 'HTML is not allowed.';
    const parts = {};
    const src = body.ratings && typeof body.ratings === 'object' ? body.ratings : {};
    for (const k of Object.keys(PART_RATINGS[kind] || {})) {
      const v = src[k] ?? body[`rating_${k}`];
      if (v === undefined || v === null || v === '') continue;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 5) errors[`ratings.${k}`] = `${PART_RATINGS[kind][k]}: choose 1 to 5.`;
      else parts[k] = n;
    }
    const tripType = TRIP_TYPES[body.tripType] ? body.tripType : null;
    return { values: { rating, title: title || null, body: reviewText || null, ratings: Object.keys(parts).length ? parts : null, tripType }, errors };
  }

  // ── Ratings on the package / hotel ──────────────────────────────────────────
  async function refreshRating(subjectType, subjectId) {
    const rows = await WcReview.findAll({ where: { subjectType, subjectId, status: 'approved' }, attributes: ['rating'] });
    const avg = rows.length ? rows.reduce((t, r) => t + r.rating, 0) / rows.length : null;
    const vals = { ratingAvg: avg === null ? null : avg.toFixed(2), ratingCount: rows.length };
    if (subjectType === 'hotel') await hooks.run('wc.reviewRating', { hotelId: subjectId, ...vals });
    else {
      const meta = await WcPackage.findOne({ where: { contentTypeUid: subjectType, entryId: subjectId } });
      if (meta) await meta.update(vals);
      else if (rows.length) await WcPackage.create({ contentTypeUid: subjectType, entryId: subjectId, enabled: false, ...vals });
    }
    return vals;
  }
  /** Average, count, stars 5→1 and average of each part. */
  async function summary(subjectType, subjectId) {
    const rows = await WcReview.findAll({ where: { subjectType, subjectId: Number(subjectId), status: 'approved' }, attributes: ['rating', 'ratings'] });
    const stars = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    const parts = {};
    for (const r of rows) {
      stars[r.rating] += 1;
      for (const [k, v] of Object.entries(r.ratings || {})) { (parts[k] ||= { total: 0, count: 0 }).total += v; parts[k].count += 1; }
    }
    const kind = kindOf(subjectType);
    return {
      count: rows.length,
      average: rows.length ? Math.round((rows.reduce((t, r) => t + r.rating, 0) / rows.length) * 10) / 10 : null,
      stars,
      parts: Object.entries(parts).map(([k, p]) => ({ key: k, label: PART_RATINGS[kind][k] || k, average: Math.round((p.total / p.count) * 10) / 10, count: p.count })),
    };
  }

  // ── Admin ───────────────────────────────────────────────────────────────────
  /** List for WooCommerce → Reviews. for = '' | 'packages' | 'hotels' | 'homestays'. allowedHotels / allowedPackages limit what a user may see. */
  async function list({ status = 'pending', for: forWhat = '', subject = '', rating = '', q = '', trash = false, page = 1, perPage = 50, scope = null } = {}) {
    const where = {};
    if (trash) where.deletedAt = { [Op.ne]: null };
    else if (REVIEW_STATUSES[status]) where.status = status;
    Object.assign(where, await forWhere(forWhat));
    if (subject) { const [t, id] = String(subject).split(':'); if (t && id) { where.subjectType = t; where.subjectId = Number(id); } }
    if (rating && Number(rating) >= 1 && Number(rating) <= 5) where.rating = Number(rating);
    if (q) where[Op.or] = [{ name: { [Op.like]: `%${q}%` } }, { title: { [Op.like]: `%${q}%` } }, { body: { [Op.like]: `%${q}%` } }, { email: { [Op.like]: `%${q}%` } }];
    if (scope) Object.assign(where, scope);
    const { rows, count } = await WcReview.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: perPage, offset: (Math.max(1, page) - 1) * perPage, paranoid: !trash });
    return { rows, count, names: await subjectNames(rows) };
  }
  async function counts({ for: forWhat = '', scope = null } = {}) {
    const base = { ...(await forWhere(forWhat)) };
    if (scope) Object.assign(base, scope);
    const out = {};
    for (const s of Object.keys(REVIEW_STATUSES)) out[s] = await WcReview.count({ where: { ...base, status: s } });
    out.trash = await WcReview.count({ where: { ...base, deletedAt: { [Op.ne]: null } }, paranoid: false });
    out.all = { packages: await WcReview.count({ where: { ...(scope || {}), subjectType: { [Op.ne]: 'hotel' } } }), hotels: await WcReview.count({ where: { ...(scope || {}), ...(await forWhere('hotels')) } }), homestays: await WcReview.count({ where: { ...(scope || {}), ...(await forWhere('homestays')) } }) };
    return out;
  }
  async function get(id, { paranoid = true } = {}) {
    const r = await WcReview.findByPk(id, { paranoid });
    if (!r) throw notFound('Review');
    return r;
  }
  const snap = (r) => ({ status: r.status, rating: r.rating, title: r.title, reply: r.reply });
  const labelOf = (r, name) => `${name || `${typeLabel(r.subjectType)} #${r.subjectId}`} · ${r.rating}★ · ${r.name}`;

  /** A review added by the team (phone / email feedback). subject = "hotel:3" or "group-package:12". */
  async function addByTeam(body, user) {
    const [subjectType, sid] = String(body.subject || '').split(':');
    const subjectId = Number(sid);
    const errors = {};
    if (!validType(subjectType) || !subjectId) errors.subject = 'Choose the package or hotel.';
    else if (!(await subjectNames([{ subjectType, subjectId }])).has(`${subjectType}:${subjectId}`) || (subjectType !== 'hotel' && !(await entryService.getRaw(subjectType, subjectId).catch(() => null)))) errors.subject = 'This package or hotel does not exist.';
    const { values, errors: e2 } = reviewInput(body, { kind: kindOf(subjectType), team: true });
    Object.assign(errors, e2);
    const name = clean(body.name, 100);
    if (!name) errors.name = 'Enter the guest’s name.';
    let orderId = null; let bookingId = null; let verified = false; let travelDate = null;
    const ref = clean(body.reference, 40);
    if (ref && !errors.subject) {
      if (subjectType === 'hotel') {
        const b = (await hooks.collect('wc.reviewFindBooking', { number: ref }))[0];
        if (!b || b.hotelId !== subjectId) errors.reference = 'No booking with this number for this hotel.';
        else { bookingId = b.id; verified = true; travelDate = b.checkIn; }
      } else {
        const o = await WcOrder.findOne({ where: { number: ref } });
        const item = o ? await WcOrderItem.findOne({ where: { orderId: o.id, contentTypeUid: subjectType, entryId: subjectId } }) : null;
        if (!item) errors.reference = 'No order with this number for this package.';
        else { orderId = o.id; verified = true; travelDate = item.travelDate; }
      }
      if (!errors.reference && (await WcReview.findOne({ where: orderId ? { orderId, subjectType, subjectId } : { bookingId }, paranoid: false }))) errors.reference = 'This order / stay already has a review.';
    }
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the review.');
    const status = body.status === 'pending' ? 'pending' : 'approved';
    const r = await WcReview.create({ subjectType, subjectId, orderId, bookingId, travelDate, name, email: clean(body.email, 254) || null, phone: clean(body.phone, 40) || null, ...values, status, verified, source: 'team', createdByEmail: user?.email || null });
    if (status === 'approved') await refreshRating(subjectType, subjectId);
    await audit({ action: 'create', user, entityType: 'review', entityId: r.id, entityLabel: labelOf(r), after: snap(r), meta: { addedByTeam: true } });
    return r;
  }
  /** Moderate and / or reply. */
  async function update(id, body, user) {
    const r = await get(id);
    const before = snap(r);
    if (body.status !== undefined) {
      if (!REVIEW_STATUSES[body.status]) throw new ValidationError({ status: 'Unknown status.' });
      r.status = body.status;
    }
    if (body.reply !== undefined) {
      const reply = text(body.reply, 2000);
      if (HTML_RE.test(reply)) throw new ValidationError({ reply: 'HTML is not allowed.' });
      r.reply = reply || null;
      r.repliedAt = reply ? new Date() : null;
      r.repliedByEmail = reply ? user?.email || null : null;
    }
    await r.save();
    await refreshRating(r.subjectType, r.subjectId);
    await audit({ action: 'update', user, entityType: 'review', entityId: r.id, entityLabel: labelOf(r), before, after: snap(r) });
    return r;
  }
  async function bulk(ids, status, user) {
    if (!REVIEW_STATUSES[status]) throw new ValidationError({ status: 'Unknown status.' });
    const rows = await WcReview.findAll({ where: { id: ids.map(Number).filter(Boolean) } });
    const touched = new Set();
    for (const r of rows) { r.status = status; await r.save(); touched.add(`${r.subjectType}:${r.subjectId}`); }
    for (const k of touched) { const [t, i] = k.split(':'); await refreshRating(t, Number(i)); }
    await audit({ action: 'bulk', user, entityType: 'review', entityLabel: `${rows.length} review(s) → ${status}`, meta: { ids: rows.map((r) => r.id) } });
    return rows.length;
  }
  async function trash(id, user) {
    const r = await get(id);
    await r.destroy();
    await refreshRating(r.subjectType, r.subjectId);
    await audit({ action: 'trash', user, entityType: 'review', entityId: r.id, entityLabel: labelOf(r) });
    return r;
  }
  async function restore(id, user) {
    const r = await get(id, { paranoid: false });
    if (r.deletedAt) await r.restore();
    await refreshRating(r.subjectType, r.subjectId);
    await audit({ action: 'restore', user, entityType: 'review', entityId: r.id, entityLabel: labelOf(r) });
    return r;
  }

  // ── Guests (API) ────────────────────────────────────────────────────────────
  /**
   * Package review from an order: POST /api/store/orders/:key/reviews { type, id, rating, … }.
   * Allowed after the travel date (or once the order is completed); one review per package per order.
   */
  async function submitForOrder(orderKey, body) {
    const o = await WcOrder.findOne({ where: { orderKey: String(orderKey || '') } });
    if (!o) throw notFound('Order');
    const items = await WcOrderItem.findAll({ where: { orderId: o.id } });
    const item = items.find((i) => i.contentTypeUid === body.type && i.entryId === Number(body.id)) || (items.length === 1 && !body.type ? items[0] : null);
    if (!item) throw new ValidationError({ id: 'Choose a package from this order (type and id).' });
    const today = todayStr();
    const travelled = o.status === 'completed' || (['processing', 'on-hold', 'partially-paid', 'payment-overdue'].includes(o.status) && item.travelDate && item.travelDate <= today);
    if (!travelled) throw new HttpError(409, 'You can review the package after your trip.');
    if (await WcReview.findOne({ where: { orderId: o.id, subjectType: item.contentTypeUid, subjectId: item.entryId }, paranoid: false })) throw new HttpError(409, 'You have already reviewed this trip. Thank you!');
    const { values, errors } = reviewInput(body, { kind: 'package' });
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the review.');
    const auto = Boolean(ctx.config().autoApproveReviews);
    const r = await WcReview.create({
      subjectType: item.contentTypeUid, subjectId: item.entryId, orderId: o.id, customerId: o.customerId || null, travelDate: item.travelDate,
      name: clean(body.name, 100) || o.customerName || 'Guest', email: o.customerEmail || null, phone: o.customerPhone || null,
      ...values, verified: true, source: body.source === 'app' ? 'app' : 'website', status: auto ? 'approved' : 'pending',
    });
    if (r.status === 'approved') await refreshRating(r.subjectType, r.subjectId);
    await audit({ action: 'create', entityType: 'review', entityId: r.id, entityLabel: labelOf(r, item.title), meta: { order: o.number } });
    return r;
  }
  /** Hotel review written by the hotel module from a stay (it checks the booking). */
  async function createFromStay(b, body, { autoApprove = false } = {}) {
    if (await WcReview.findOne({ where: { bookingId: b.id }, paranoid: false })) throw new HttpError(409, 'You have already reviewed this stay. Thank you!');
    const { values, errors } = reviewInput(body, { kind: 'hotel' });
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the review.');
    const r = await WcReview.create({
      subjectType: 'hotel', subjectId: b.hotelId, bookingId: b.id, customerId: b.customerId || null, travelDate: b.checkIn,
      name: clean(body.name, 100) || b.customerName, email: b.customerEmail || null, phone: b.customerPhone || null,
      ...values, verified: true, source: body.source === 'app' ? 'app' : 'website', status: autoApprove || ctx.config().autoApproveReviews ? 'approved' : 'pending',
    });
    if (r.status === 'approved') await refreshRating('hotel', b.hotelId);
    await audit({ action: 'create', entityType: 'review', entityId: r.id, entityLabel: labelOf(r, b.hotelName), meta: { booking: b.number } });
    return r;
  }
  /** Public list (approved only). */
  async function publicList(subjectType, subjectId, { page = 1, perPage = 10, sort = 'newest' } = {}) {
    if (!validType(subjectType)) throw notFound('Reviews');
    const order = sort === 'highest' ? [['rating', 'DESC'], ['createdAt', 'DESC']] : sort === 'lowest' ? [['rating', 'ASC'], ['createdAt', 'DESC']] : [['createdAt', 'DESC']];
    const limit = Math.min(50, Math.max(1, Number(perPage) || 10));
    const { rows, count } = await WcReview.findAndCountAll({ where: { subjectType, subjectId: Number(subjectId), status: 'approved' }, order, limit, offset: (Math.max(1, Number(page) || 1) - 1) * limit });
    return { data: rows.map(publicJson), meta: { summary: await summary(subjectType, subjectId), pagination: { page: Number(page) || 1, perPage: limit, total: count, pageCount: Math.ceil(count / limit) } } };
  }
  const publicJson = (r) => ({
    id: r.id, name: r.name, rating: r.rating, ratings: r.ratings || {}, title: r.title, body: r.body, tripType: r.tripType, travelDate: r.travelDate ? String(r.travelDate).slice(0, 7) : null,
    verified: r.verified, reply: r.reply, repliedAt: r.repliedAt, createdAt: r.createdAt,
  });

  /** One-time copy of the old hotel_reviews table (kept as it is) into the common reviews. */
  async function importHotelReviews(HotelReview) {
    if (!HotelReview) return 0;
    const done = new Set((await WcReview.findAll({ where: { legacyHotelReviewId: { [Op.ne]: null } }, attributes: ['legacyHotelReviewId'], paranoid: false })).map((r) => r.legacyHotelReviewId));
    const old = await HotelReview.findAll({ paranoid: false });
    let n = 0;
    const hotels = new Set();
    for (const h of old) {
      if (done.has(h.id)) continue;
      const r = await WcReview.create({
        subjectType: 'hotel', subjectId: h.hotelId, bookingId: h.bookingId, name: h.name, email: h.email, rating: h.rating, title: h.title, body: h.body, tripType: h.tripType,
        status: h.status, verified: h.verified, reply: h.reply, repliedAt: h.repliedAt, source: h.bookingId ? 'website' : 'team', legacyHotelReviewId: h.id, createdAt: h.createdAt,
      });
      if (h.deletedAt) await r.destroy();
      hotels.add(h.hotelId);
      n += 1;
    }
    for (const id of hotels) await refreshRating('hotel', id);
    return n;
  }

  return { list, counts, get, addByTeam, update, bulk, trash, restore, summary, refreshRating, submitForOrder, createFromStay, publicList, publicJson, subjectNames, typeLabel, importHotelReviews };
}
