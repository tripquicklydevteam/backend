/**
 * Fine-grained access for packages and hotels.
 *
 *  1. Assigned hotels / packages per user (Users → edit → "Hotels & packages this user manages").
 *     Empty = all. A hotel manager then sees only his hotels' bookings, rooms, inventory, reviews and reports;
 *     a package operator only his packages' orders, inventory and reviews.
 *  2. Money and contact visibility (Roles & Permissions → WooCommerce → Sensitive data):
 *     without "See prices, revenue & payments" every amount shows as ••••; without "See customer phone & email"
 *     phone numbers and emails are masked.
 *  Super Admin always sees everything.
 */
import { Op } from 'sequelize';
import requestContext from '../../services/requestContext.js';

export const MASK = '••••';
export const maskContact = (v) => {
  if (!v) return v;
  const s = String(v);
  if (s.includes('@')) { const [a, d] = s.split('@'); return `${a.slice(0, 1)}•••@${d ? `${d.slice(0, 1)}•••` : ''}`; }
  const digits = s.replace(/\D/g, '');
  return digits.length > 4 ? `•••• ${digits.slice(-2)}` : MASK;
};

/** Field names that hold a phone number or email (customers, orders, bookings, reviews). */
const CONTACT_KEYS = new Set(['email', 'phone', 'phoneE164', 'whatsapp', 'whatsappE164', 'customerEmail', 'customerPhone', 'customerWhatsapp', 'billingEmail', 'billingPhone']);
/**
 * Mask every phone / email inside render data (arrays, plain objects, Sequelize rows, Maps), in place.
 * Used just before a page is rendered for a user without "See customer phone & email".
 */
export function maskContactsDeep(data, depth = 0, seen = new WeakSet()) {
  if (!data || typeof data !== 'object' || depth > 6 || seen.has(data)) return data;
  seen.add(data);
  if (Array.isArray(data)) { data.forEach((x) => maskContactsDeep(x, depth + 1, seen)); return data; }
  if (data instanceof Map) { data.forEach((x) => maskContactsDeep(x, depth + 1, seen)); return data; }
  if (data instanceof Date || data instanceof Set || Buffer.isBuffer(data)) return data;
  const target = data.dataValues && typeof data.dataValues === 'object' ? data.dataValues : data;
  const proto = Object.getPrototypeOf(target);
  if (target !== data.dataValues && proto && proto !== Object.prototype && proto !== null) return data; // services, registries …
  for (const [k, v] of Object.entries(target)) {
    if (CONTACT_KEYS.has(k) && (typeof v === 'string' || typeof v === 'number')) target[k] = maskContact(String(v));
    else if (v && typeof v === 'object' && k !== 'locals' && k !== 'settings') maskContactsDeep(v, depth + 1, seen);
  }
  return data;
}

export function createAccess({ ctx, models }) {
  const { WcAccess } = models;
  const { permissionService } = ctx;
  const isSuper = (u) => u?.role?.code === 'super-admin';

  /** { hotels: null | Set<id>, packages: null | Set<"uid:id"> } — null = everything. */
  async function scopeFor(user) {
    if (!user || isSuper(user)) return { hotels: null, packages: null };
    const store = requestContext.get();
    if (store && store.wcScope && store.wcScopeUser === user.id) return store.wcScope;
    const row = WcAccess ? await WcAccess.findOne({ where: { userId: user.id } }) : null;
    // null = all; [] = none; [ids] = only these.
    const hotels = row && Array.isArray(row.hotelIds) ? new Set(row.hotelIds.map(Number)) : null;
    const packages = row && Array.isArray(row.packageKeys) ? new Set(row.packageKeys.map(String)) : null;
    const scope = { hotels, packages };
    if (store) { store.wcScope = scope; store.wcScopeUser = user.id; }
    return scope;
  }
  const hotelAllowed = (scope, id) => !scope.hotels || scope.hotels.has(Number(id));
  const packageAllowed = (scope, uid, id) => !scope.packages || scope.packages.has(`${uid}:${Number(id)}`);

  async function getAssignment(userId) {
    const row = WcAccess ? await WcAccess.findOne({ where: { userId } }) : null;
    return { hotelIds: Array.isArray(row?.hotelIds) ? row.hotelIds : null, packageKeys: Array.isArray(row?.packageKeys) ? row.packageKeys : null };
  }
  /** hotelIds / packageKeys: null = all, [] = none, [..] = only these. */
  async function setAssignment(userId, { hotelIds = null, packageKeys = null }, actor) {
    const h = hotelIds === null ? null : [...new Set([].concat(hotelIds || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
    const p = packageKeys === null ? null : [...new Set([].concat(packageKeys || []).map(String).filter((x) => /^[a-z0-9-]+:\d+$/.test(x)))];
    const before = await getAssignment(userId);
    const row = await WcAccess.findOne({ where: { userId } });
    if (row) await row.update({ hotelIds: h, packageKeys: p, updatedByEmail: actor?.email || null });
    else await WcAccess.create({ userId, hotelIds: h, packageKeys: p, updatedByEmail: actor?.email || null });
    const store = requestContext.get();
    if (store && store.wcScopeUser === userId) store.wcScope = null;
    await ctx.hooks.run('audit.event', { action: 'commerce.access.assign', category: 'commerce', status: 'success', user: actor, entityType: 'user', entityId: userId, entityLabel: `User #${userId}`, before, after: { hotelIds: h, packageKeys: p } }).catch(() => {});
    return { hotelIds: h, packageKeys: p };
  }

  // ── Sensitive data ──
  /** Remember for this request whether money / contact must be hidden (read by viewMoney / viewContact). */
  async function markVisibility(user) {
    const store = requestContext.get();
    const money = !user || isSuper(user) ? true : await permissionService.can(user, 'money', 'wc-sensitive');
    const contact = !user || isSuper(user) ? true : await permissionService.can(user, 'contact', 'wc-sensitive');
    if (store) { store.hideMoney = !money; store.hideContact = !contact; }
    return { money, contact };
  }
  const moneyHidden = () => Boolean(requestContext.get()?.hideMoney);
  const contactHidden = () => Boolean(requestContext.get()?.hideContact);
  /** Wrap a money formatter: •••• when this request may not see amounts. */
  const viewMoney = (fmt) => (...a) => (moneyHidden() ? MASK : fmt(...a));
  const viewContact = (v) => (contactHidden() ? maskContact(v) : v);

  // ── Query helpers ──
  /** where-part for reviews of the user's hotels / packages (null = no limit). */
  function reviewScope(scope) {
    if (!scope.hotels && !scope.packages) return null;
    const or = [];
    if (scope.hotels) or.push({ subjectType: 'hotel', subjectId: { [Op.in]: [...scope.hotels] } });
    else or.push({ subjectType: 'hotel' });
    if (scope.packages) {
      const byType = new Map();
      for (const k of scope.packages) { const [t, id] = k.split(':'); if (!byType.has(t)) byType.set(t, []); byType.get(t).push(Number(id)); }
      for (const [t, ids] of byType) or.push({ subjectType: t, subjectId: { [Op.in]: ids } });
    } else or.push({ subjectType: { [Op.ne]: 'hotel' } });
    return { [Op.or]: or };
  }
  /** Order ids that contain at least one of the user's packages (null = all orders). */
  async function orderIdsFor(scope) {
    if (!scope.packages) return null;
    const ids = new Set();
    for (const k of scope.packages) {
      const [uid, id] = k.split(':');
      for (const i of await models.WcOrderItem.findAll({ where: { contentTypeUid: uid, entryId: Number(id) }, attributes: ['orderId'] })) ids.add(i.orderId);
    }
    return [...ids];
  }

  /** Make res.render mask phone numbers / emails for this request when the user may not see them. */
  function maskRender(res) {
    if (!contactHidden() || res.__wcMasked) return;
    res.__wcMasked = true;
    const orig = res.render.bind(res);
    res.render = (view, data, cb) => orig(view, maskContactsDeep(data || {}), cb);
  }

  return { maskRender, scopeFor, hotelAllowed, packageAllowed, getAssignment, setAssignment, markVisibility, moneyHidden, contactHidden, viewMoney, viewContact, reviewScope, orderIdsFor };
}
