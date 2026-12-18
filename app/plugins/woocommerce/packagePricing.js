/**
 * Package festival prices & time offers
 * ─────────────────────────────────────
 * The same idea as the Hotel's "Festival prices & offers", for Group and Personal Packages.
 *
 * Price per person for a travel date:
 *   1. the package price — its running sale (Group Package: the sale of that travel date), else the Regular price
 *   2. festival price for that travel date (highest priority wins when festivals overlap)
 *   3. time offer live at the moment of booking (a sale price — it never raises the price)
 *   4. backend users may still increase / decrease a manual order line; tax is added last (WooCommerce → Taxes)
 *
 * Rules apply to every package, to one type (Group / Personal) or to chosen packages.
 */
import { Op } from 'sequelize';
import { ValidationError, notFound } from '../../services/errors.js';
import { FESTIVAL_MODES, applyFestival, applyOffer, ruleStatus } from './hotel/pricing.js';

export { FESTIVAL_MODES, ruleStatus };
export const PACKAGE_OFFER_MODES = { fixed: 'Sale price ₹ / person', percent_off: '% off', amount_off: '₹ off / person' };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const weekday = (s) => new Date(`${s}T00:00:00Z`).getUTCDay();
const validDate = (s) => DATE_RE.test(String(s || '')) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const slotLabel = (s) => `${s.from}–${s.to}`;

/** Does a rule cover this package? */
export function covers(rule, uid, id) {
  const types = rule.packageTypes || [];
  const keys = rule.packageKeys || [];
  if (keys.length) return keys.includes(`${uid}:${id}`);
  return !types.length || types.includes(uid);
}
const scopesMeet = (a, b) => {
  const keysOf = (r) => (r.packageKeys || []);
  const typesOf = (r) => ((r.packageTypes || []).length ? r.packageTypes : ['group-package', 'personal-package']);
  const ka = keysOf(a); const kb = keysOf(b);
  if (ka.length && kb.length) return ka.some((k) => kb.includes(k));
  if (ka.length) return ka.some((k) => typesOf(b).includes(k.slice(0, k.lastIndexOf(':'))));
  if (kb.length) return kb.some((k) => typesOf(a).includes(k.slice(0, k.lastIndexOf(':'))));
  return typesOf(a).some((t) => typesOf(b).includes(t));
};

export function createPackagePricing({ models, audit, packageTypes, labelFor }) {
  const { WcPriceRule, WcOrderItem, WcOrder } = models;

  const loadRules = () => WcPriceRule.findAll({ where: { active: true }, order: [['priority', 'DESC'], ['id', 'DESC']] });

  function festivalFor(rules, uid, id, date) {
    if (!date) return null;
    return rules.find((r) => r.kind === 'festival' && r.stayFrom <= date && date <= r.stayTo
      && (!(r.weekdays || []).length || r.weekdays.includes(weekday(date))) && covers(r, uid, id)) || null;
  }
  /** Time offer live now for this package & travel date → { rule, slot, key, endsAt } or null. */
  function liveOffer(rules, uid, id, date, at = new Date()) {
    const d = localDate(at);
    const t = localTime(at);
    for (const r of rules) {
      if (r.kind !== 'offer' || r.saleFrom > d || d > r.saleTo || !covers(r, uid, id)) continue;
      if (date && ((r.stayFrom && date < r.stayFrom) || (r.stayTo && date > r.stayTo))) continue;
      const i = (r.slots || []).findIndex((s) => s.from <= t && t < s.to);
      if (i >= 0) return { rule: r, slot: r.slots[i], key: `${r.id}:${i}`, endsAt: `${d}T${r.slots[i].to}` };
    }
    return null;
  }

  /**
   * Apply the rules to a package price (paise, per person).
   * → { unit, base, festival, offer, festivalPrice } — `festivalPrice` is the price before the offer.
   */
  function apply(rules, base, { uid, id, date, at = new Date(), noOffer = false } = {}) {
    if (base === null || base === undefined) return { unit: null, base };
    const fest = festivalFor(rules, uid, id, date);
    const festivalPrice = fest ? applyFestival(fest, base) : base;
    const offer = noOffer ? null : liveOffer(rules, uid, id, date, at);
    const sale = offer ? applyOffer(offer.slot, festivalPrice) : festivalPrice;
    return { unit: sale, base, festival: fest, festivalPrice, offer: offer && sale < festivalPrice ? offer : null };
  }

  /** Persons already sold at each offer slot's sale price (orders that hold seats). */
  async function soldByOffer(keys, { excludeOrderId = null } = {}) {
    const out = new Map();
    if (!keys.length) return out;
    const items = await WcOrderItem.findAll({ where: { offerKey: { [Op.in]: keys } }, attributes: ['orderId', 'offerKey', 'quantity'] });
    if (!items.length) return out;
    const live = new Set((await WcOrder.findAll({ where: { id: { [Op.in]: [...new Set(items.map((i) => i.orderId))] }, status: { [Op.in]: ['pending', 'on-hold', 'partially-paid', 'payment-overdue', 'processing', 'completed'] } }, attributes: ['id'] })).map((o) => o.id));
    for (const it of items) if (live.has(it.orderId) && it.orderId !== excludeOrderId) out.set(it.offerKey, (out.get(it.offerKey) || 0) + it.quantity);
    return out;
  }

  /** Validate a rule from the admin form. */
  async function ruleInput(body, existing = null) {
    const errors = {};
    const kind = existing?.kind || (body.kind === 'offer' ? 'offer' : 'festival');
    const v = { kind };
    v.name = clean(body.name, 120);
    if (!v.name) errors.name = 'Enter a name.';
    v.badge = clean(body.badge, 40) || null;
    const types = packageTypes();
    v.packageTypes = [...new Set([].concat(body.packageTypes || []).map(String).filter((t) => types.includes(t)))];
    v.packageKeys = body.packageScope === 'chosen' ? [...new Set([].concat(body.packageKeys || []).map(String).filter((k) => /^[a-z0-9-]+:\d+$/.test(k) && types.includes(k.slice(0, k.lastIndexOf(':')))))] : [];
    if (body.packageScope === 'chosen' && !v.packageKeys.length) errors.packageKeys = 'Choose at least one package, or apply it to all packages.';
    if (v.packageKeys.length) v.packageTypes = [];
    v.active = body.active === undefined ? true : ['on', 'true', '1', true].includes(body.active);
    const stayFrom = String(body.stayFrom || '');
    const stayTo = String(body.stayTo || '');
    if (kind === 'festival') {
      if (!validDate(stayFrom)) errors.stayFrom = 'Choose the first travel date.';
      if (!validDate(stayTo)) errors.stayTo = 'Choose the last travel date.';
      if (!errors.stayFrom && !errors.stayTo && stayTo < stayFrom) errors.stayTo = 'Must be on or after the first travel date.';
      v.stayFrom = stayFrom; v.stayTo = stayTo;
      v.weekdays = [...new Set([].concat(body.weekdays ?? []).filter((d) => d !== '' && d !== null).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
      v.mode = FESTIVAL_MODES[body.mode] ? body.mode : 'increase_percent';
      const val = Number(body.value);
      if (!Number.isFinite(val) || val <= 0) errors.value = v.mode === 'fixed' ? 'Enter the festival price per person.' : 'Enter a number above 0.';
      else if (v.mode.endsWith('percent') && val > (v.mode.startsWith('decrease') ? 90 : 500)) errors.value = v.mode.startsWith('decrease') ? 'At most 90%.' : 'At most 500%.';
      else if (val > 1e8) errors.value = 'Too large.';
      v.value = Number.isFinite(val) ? val.toFixed(2) : null;
      const pr = Number(body.priority || 0);
      v.priority = Number.isInteger(pr) && pr >= -100 && pr <= 100 ? pr : 0;
      v.saleFrom = null; v.saleTo = null; v.slots = null; v.minPersons = 1;
    } else {
      const saleFrom = String(body.saleFrom || '');
      const saleTo = String(body.saleTo || body.saleFrom || '');
      if (!validDate(saleFrom)) errors.saleFrom = 'Choose the sale day.';
      if (!validDate(saleTo)) errors.saleTo = 'Choose the last sale day.';
      if (!errors.saleFrom && !errors.saleTo && saleTo < saleFrom) errors.saleTo = 'Must be on or after the first sale day.';
      if (!errors.saleTo && !existing && saleTo < localDate(new Date())) errors.saleTo = 'The sale cannot end in the past.';
      v.saleFrom = saleFrom; v.saleTo = saleTo;
      v.stayFrom = validDate(stayFrom) ? stayFrom : null;
      v.stayTo = validDate(stayTo) ? stayTo : null;
      if (stayFrom && !v.stayFrom) errors.stayFrom = 'Use a valid date or leave empty.';
      if (stayTo && !v.stayTo) errors.stayTo = 'Use a valid date or leave empty.';
      if (v.stayFrom && v.stayTo && v.stayTo < v.stayFrom) errors.stayTo = 'Must be on or after the first travel date.';
      const mp = Number(body.minPersons || 1);
      if (!Number.isInteger(mp) || mp < 1 || mp > 100) errors.minPersons = '1 to 100.'; else v.minPersons = mp;
      const raw = Array.isArray(body.slots) ? body.slots : Object.values(body.slots || {});
      const slots = [];
      raw.forEach((s, i) => {
        if (!s || (!s.from && !s.to && !s.value)) return;
        const e = [];
        const from = String(s.from || '').slice(0, 5);
        let to = String(s.to || '').slice(0, 5);
        if (to === '24:00') to = '23:59';
        if (!TIME_RE.test(from)) e.push('start time (HH:MM)');
        if (!TIME_RE.test(to)) e.push('end time (HH:MM)');
        if (TIME_RE.test(from) && TIME_RE.test(to) && to <= from) e.push('end after start (same day)');
        const mode = PACKAGE_OFFER_MODES[s.mode] ? s.mode : 'fixed';
        const val = Number(s.value);
        if (!Number.isFinite(val) || val <= 0) e.push(mode === 'fixed' ? 'sale price' : 'discount');
        else if (mode === 'percent_off' && val > 90) e.push('at most 90% off');
        let maxPersons = null;
        const lim = s.maxPersons ?? s.maxRooms;
        if (lim !== undefined && lim !== null && lim !== '') {
          const m = Number(lim);
          if (!Number.isInteger(m) || m < 1 || m > 100000) e.push('persons limit (whole number)'); else maxPersons = m;
        }
        if (e.length) errors[`slots.${i}`] = `Time slot ${i + 1}: check ${e.join(', ')}.`;
        else slots.push({ from, to, mode, value: Number(val.toFixed(2)), maxPersons, label: clean(s.label, 40) || null });
      });
      if (!slots.length && !Object.keys(errors).some((k) => k.startsWith('slots.'))) errors.slots = 'Add at least one time slot with its sale price.';
      slots.sort((a, b) => a.from.localeCompare(b.from));
      for (let i = 1; i < slots.length; i += 1) if (slots[i].from < slots[i - 1].to) errors.slots = `Time slots ${slotLabel(slots[i - 1])} and ${slotLabel(slots[i])} overlap — each time of day can have only one sale price.`;
      v.slots = slots;
      v.mode = null; v.value = null; v.weekdays = null; v.priority = 0;
      if (!Object.keys(errors).length && v.active) {
        const others = await WcPriceRule.findAll({ where: { kind: 'offer', active: true, ...(existing ? { id: { [Op.ne]: existing.id } } : {}) } });
        for (const o of others) {
          if (o.saleTo < v.saleFrom || o.saleFrom > v.saleTo || !scopesMeet(o, v)) continue;
          for (const a of slots) for (const b of o.slots || []) {
            if (a.from < b.to && b.from < a.to) errors.slots = `${slotLabel(a)} overlaps “${o.name}” (${slotLabel(b)}, ${o.saleFrom === o.saleTo ? o.saleFrom : `${o.saleFrom} – ${o.saleTo}`}) for the same packages. Change the time or the packages.`;
          }
        }
      }
    }
    return { values: v, errors };
  }

  const scopeText = (r) => ((r.packageKeys || []).length ? `${r.packageKeys.length} package${r.packageKeys.length === 1 ? '' : 's'}` : (r.packageTypes || []).length === 1 ? (labelFor?.(r.packageTypes[0]) || r.packageTypes[0]) : 'All packages');
  const snap = (r) => r && ({ name: r.name, active: r.active, scope: scopeText(r), packageKeys: r.packageKeys, packageTypes: r.packageTypes, stayFrom: r.stayFrom, stayTo: r.stayTo, mode: r.mode, value: r.value, saleFrom: r.saleFrom, saleTo: r.saleTo, slots: r.slots });

  async function saveRule(id, body, user) {
    const row = id ? await WcPriceRule.findByPk(id) : null;
    if (id && !row) throw notFound('Price rule');
    const { values, errors } = await ruleInput(body, row);
    if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the highlighted fields.');
    const before = row ? row.get({ plain: true }) : null;
    const saved = row ? await row.update(values) : await WcPriceRule.create({ ...values, createdById: user?.id || null });
    if (row) { for (const k of ['slots', 'weekdays', 'packageTypes', 'packageKeys']) saved.changed?.(k, true); await saved.save(); }
    await audit({ action: `package-${saved.kind}.${row ? 'update' : 'create'}`, user, entityType: 'wc-price-rule', entityId: saved.id, entityLabel: `${scopeText(saved)} · ${saved.name}`, before: snap(before), after: snap(saved) });
    return saved;
  }

  /** "Delete" moves the rule to the Trash (switched off); bookings already made keep their price. */
  async function trashRule(id, user) {
    const row = await WcPriceRule.findByPk(id);
    if (!row) throw notFound('Price rule');
    await row.update({ active: false, deletedById: user?.id || null });
    await row.destroy();
    await audit({ action: `package-${row.kind}.trash`, user, entityType: 'wc-price-rule', entityId: row.id, entityLabel: row.name });
    return row;
  }
  async function restoreRule(id, user) {
    const row = await WcPriceRule.findByPk(id, { paranoid: false });
    if (!row) throw notFound('Price rule');
    if (row.deletedAt) { await row.restore(); await row.update({ deletedById: null }); }
    await audit({ action: `package-${row.kind}.restore`, user, entityType: 'wc-price-rule', entityId: row.id, entityLabel: row.name });
    return row;
  }

  return { loadRules, festivalFor, liveOffer, apply, soldByOffer, ruleInput, saveRule, trashRule, restoreRule, scopeText, covers, ruleStatus };
}
