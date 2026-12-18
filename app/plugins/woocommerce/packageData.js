/**
 * Package data as a Content-Type Builder component
 * ────────────────────────────────────────────────
 * Group Package and Personal Package get a "Package data" field (a component), so price, sales, persons,
 * seats and travel dates are edited with the other fields of the package and saved with it:
 *   • Group Package    → package.group-data    (regular price, persons, overbooking, travel dates → seats, persons, sales)
 *   • Personal Package → package.personal-data (regular price, persons, seats per date, overbooking, sales)
 *
 * The store keeps its own record (WcPackage) because orders, seats and the Inventory pages read it.
 * On save the field is checked with the same rules as before (entry.beforeSave) and copied to that record;
 * changes made elsewhere (imports, the old box) are copied back into the entry.
 * Fields an admin removes in the builder are no longer copied (the store keeps their value).
 */
import { ValidationError } from '../../services/errors.js';

export const PACKAGE_DATA_FIELD = 'package_data';
const COMP = { 'group-package': 'package.group-data', 'personal-package': 'package.personal-data' };
const C = { sale: 'package.sale', date: 'package.travel-date', variant: 'package.variant' };
/** Price tiers (Standard / Deluxe / Premium …) — the field added to both Package data components. */
const VARIANTS_ATTR = { name: 'variants', type: 'component', component: C.variant, repeatable: true, max: 12, description: 'Optional tiers the customer chooses from (e.g. Standard, Deluxe, Premium). Each has its own price per person; sales, festival prices and offers apply to the regular price and the tier adds its difference. Seats are shared.' };

export function packageComponentDefs() {
  return [
    {
      category: 'package', name: 'variant', displayName: 'Variant', icon: 'i:layers',
      description: 'A price tier of a package, e.g. Standard / Deluxe / Premium.',
      attributes: [
        { name: 'name', type: 'string', required: true, maxLength: 60, description: 'Shown to customers, e.g. “Deluxe”.' },
        { name: 'price', type: 'decimal', required: true, min: 0, description: 'Regular price per person for this tier. The difference to the package Regular price is added to every date, sale and offer.' },
        { name: 'hotel_category', type: 'enumeration', enum: ['Budget', 'Standard', 'Deluxe', 'Premium', 'Luxury'], allowNewValues: true, description: 'Hotels used in this tier (optional).' },
        { name: 'description', type: 'text', maxLength: 1000, description: 'What is different, e.g. “4★ hotels, private cab, all meals”.' },
        { name: 'is_default', type: 'boolean', default: false, description: 'Preselected when booking. Only one tier can be the default (none = the first).' },
        { name: 'active', type: 'boolean', default: true, description: 'Switch off to stop selling this tier (past bookings keep it).' },
      ],
    },
    {
      category: 'package', name: 'sale', displayName: 'Sale', icon: 'i:tag',
      description: 'A sale price per person between two dates (inclusive). Sales of one list may not overlap.',
      attributes: [
        { name: 'price', type: 'decimal', required: true, min: 0, description: 'Sale price per person — lower than the regular price.' },
        { name: 'start_date', type: 'date', required: true },
        { name: 'end_date', type: 'date', required: true, afterField: 'start_date' },
      ],
    },
    {
      category: 'package', name: 'travel-date', displayName: 'Travel date', icon: 'i:calendar',
      description: 'A fixed departure of a Group Package with its own seats, persons per booking and sales.',
      attributes: [
        { name: 'date', type: 'date', required: true },
        { name: 'seats', type: 'integer', min: 1, description: 'Total vacancy (seats). Empty = no limit.' },
        { name: 'min_persons', type: 'integer', min: 1, description: 'Per booking. Empty = the package minimum.' },
        { name: 'max_persons', type: 'integer', min: 1, description: 'Per booking. Empty = the package maximum.' },
        { name: 'sales', type: 'component', component: C.sale, repeatable: true, max: 50, description: 'Each sale must end before the travel date.' },
      ],
    },
    {
      category: 'package', name: 'group-data', displayName: 'Group package data', icon: 'i:cart',
      description: 'Price, persons and fixed travel dates (with seats and sales) of a Group Package.',
      attributes: [
        { name: 'enabled', type: 'boolean', default: true, description: 'Sell this package (show it in the store).' },
        { name: 'trip_scope', type: 'enumeration', enum: ['National', 'International'], default: 'National', allowNewValues: false, description: 'International trips also pay TCS (Store → Taxes).' },
        { name: 'regular_price', type: 'decimal', min: 0, description: 'Per person. Shown when no sale is running.' },
        { name: 'min_persons', type: 'integer', min: 1, default: 1, description: 'Per booking (default for every travel date).' },
        { name: 'max_persons', type: 'integer', min: 1, description: 'Per booking. Empty = no limit.' },
        { name: 'overbook_seats', type: 'integer', min: 0, description: 'Your team may sell this many seats over the vacancy of a date. Website bookings never overbook.' },
        { name: 'travel_dates', type: 'component', component: C.date, repeatable: true, max: 100 },
        VARIANTS_ATTR,
      ],
    },
    {
      category: 'package', name: 'personal-data', displayName: 'Personal package data', icon: 'i:cart',
      description: 'Price, persons, seats per date and sales of a Personal Package (the customer picks the date).',
      attributes: [
        { name: 'enabled', type: 'boolean', default: true, description: 'Sell this package (show it in the store).' },
        { name: 'trip_scope', type: 'enumeration', enum: ['National', 'International'], default: 'National', allowNewValues: false, description: 'International trips also pay TCS (Store → Taxes).' },
        { name: 'regular_price', type: 'decimal', min: 0, description: 'Per person. Shown when no sale is running.' },
        { name: 'min_persons', type: 'integer', min: 1, default: 1, description: 'Per booking.' },
        { name: 'max_persons', type: 'integer', min: 1, description: 'Per booking. Empty = no limit.' },
        { name: 'seats_per_date', type: 'integer', min: 1, description: 'Persons who can travel on any one date (all bookings together). Empty = no limit.' },
        { name: 'overbook_seats', type: 'integer', min: 0, description: 'Your team may sell this many seats over that vacancy. Website bookings never overbook.' },
        { name: 'sales', type: 'component', component: C.sale, repeatable: true, max: 50 },
        VARIANTS_ATTR,
      ],
    },
  ];
}

const blank = (v) => v === null || v === undefined || v === '';
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const n = (v) => (blank(v) || !Number.isFinite(Number(v)) ? null : Number(v));
const SNAKE = { regularPrice: 'regular_price', travelDates: 'travel_dates', startDate: 'start_date', endDate: 'end_date', minPersons: 'min_persons', maxPersons: 'max_persons', seatsPerDate: 'seats_per_date', overbookSeats: 'overbook_seats', hotelCategory: 'hotel_category', isDefault: 'is_default' };
/** saveMeta error key ("travelDates.0.sales.1.price") → editor path ("package_data.travel_dates[0].sales[1].price"). */
export function errorPath(key) {
  let out = PACKAGE_DATA_FIELD;
  for (const part of String(key).split('.')) out += /^\d+$/.test(part) ? `[${part}]` : `.${SNAKE[part] || part.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;
  return out;
}

export function createPackageData(ctx, wc, models) {
  const { registry, hooks, permissionService } = ctx;
  const compFor = (uid) => COMP[uid] || null;
  const enabled = (uid) => Boolean(compFor(uid) && registry.getSchema(uid)?.attributes?.[PACKAGE_DATA_FIELD]?.component === compFor(uid));
  const has = (comp, field) => Boolean(registry.getComponent(comp)?.attributes?.[field]);

  const sale = (s) => ({ price: n(s.price), start_date: s.startDate || null, end_date: s.endDate || null });
  /** Store record → value of the Package data field. */
  function toData(uid, m) {
    const base = {
      enabled: m.enabled !== false, trip_scope: m.tripScope === 'international' ? 'International' : 'National', regular_price: n(m.regularPrice), min_persons: m.minPersons ?? 1, max_persons: m.maxPersons ?? null, overbook_seats: m.overbookSeats ?? null,
      variants: arr(m.variants).map((v) => ({ name: v.name, price: n(v.price), hotel_category: v.hotelCategory || null, description: v.description || null, is_default: Boolean(v.isDefault), active: v.active !== false })),
    };
    if (uid === 'group-package') {
      return { ...base, travel_dates: arr(m.travelDates).map((t) => ({ date: t.date, seats: t.seats ?? null, min_persons: t.minPersons ?? null, max_persons: t.maxPersons ?? null, sales: arr(t.sales).map(sale) })) };
    }
    return { ...base, seats_per_date: m.seatsPerDate ?? null, sales: arr(m.sales).map(sale) };
  }
  /** Field value → saveMeta input (fields missing from the component keep the stored value). */
  function toInput(uid, data, m, { keepMoney = false } = {}) {
    const d = obj(data);
    const comp = compFor(uid);
    const pick = (field, key, conv = (x) => x) => (has(comp, field) ? conv(d[field]) : m[key]);
    const inSale = (s) => ({ price: obj(s).price, startDate: obj(s).start_date, endDate: obj(s).end_date });
    const input = {
      enabled: has(comp, 'enabled') ? d.enabled !== false : m.enabled !== false,
      tripScope: has(comp, 'trip_scope') ? (String(d.trip_scope || '').toLowerCase() === 'international' ? 'international' : 'national') : m.tripScope || 'national',
      regularPrice: keepMoney ? m.regularPrice : pick('regular_price', 'regularPrice'),
      minPersons: pick('min_persons', 'minPersons'),
      maxPersons: pick('max_persons', 'maxPersons'),
      overbookSeats: pick('overbook_seats', 'overbookSeats'),
      // Variants: kept as stored when the field is not in the component (or the user may not change prices).
      variants: keepMoney || !has(comp, 'variants')
        ? arr(m.variants)
        : arr(d.variants).map((v) => { const x = obj(v); return { name: x.name, price: x.price, hotelCategory: x.hotel_category, description: x.description, isDefault: x.is_default === true, active: x.active !== false }; }),
    };
    if (uid === 'group-package') {
      const old = new Map(arr(m.travelDates).map((t) => [t.date, t]));
      input.travelDates = has(comp, 'travel_dates')
        ? arr(d.travel_dates).map((t) => {
          const x = obj(t);
          const prev = old.get(x.date) || {};
          return {
            date: x.date,
            seats: has(C.date, 'seats') ? x.seats : prev.seats,
            minPersons: has(C.date, 'min_persons') ? x.min_persons : prev.minPersons,
            maxPersons: has(C.date, 'max_persons') ? x.max_persons : prev.maxPersons,
            sales: keepMoney || !has(C.date, 'sales') ? arr(prev.sales) : arr(x.sales).map(inSale),
          };
        })
        : arr(m.travelDates);
    } else {
      input.seatsPerDate = pick('seats_per_date', 'seatsPerDate');
      input.sales = keepMoney || !has(comp, 'sales') ? arr(m.sales) : arr(d.sales).map(inSale);
    }
    return input;
  }

  /** May this user change package data? → null (yes), 'money' (prices are kept) or the reason. */
  async function restriction(user, uid, id) {
    if (!user) return null;
    if (!(await permissionService.can(user, 'update', 'wc-packages'))) return 'You cannot change package data (Store: packages).';
    if (id && !ctx.access.packageAllowed(await ctx.access.scopeFor(user), uid, id)) return 'This package is not assigned to you.';
    if (!(await ctx.access.markVisibility(user)).money) return 'money';
    return null;
  }

  async function check(uid, id, data, user) {
    const why = await restriction(user, uid, id);
    if (why && why !== 'money') return { skip: true, why };
    const meta = await wc.getMeta(uid, id || 0);
    const input = toInput(uid, data, meta, { keepMoney: why === 'money' });
    try {
      await wc.saveMeta(uid, id || 0, input, { validateOnly: true });
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      const errors = {};
      for (const [k, msg] of Object.entries(err.details?.errors || {})) errors[errorPath(k)] = msg;
      throw new ValidationError(errors, 'Please fix the package data.');
    }
    return { input, why };
  }

  async function beforeSave(p) {
    if (!enabled(p.uid) || !Object.prototype.hasOwnProperty.call(p.columns, PACKAGE_DATA_FIELD)) return;
    if (p.columns[PACKAGE_DATA_FIELD] === null) { if (p.id) delete p.columns[PACKAGE_DATA_FIELD]; return; } // removed in the editor → store record unchanged
    const r = await check(p.uid, p.id, p.columns[PACKAGE_DATA_FIELD], p.user);
    if (r.skip) { if (p.id) delete p.columns[PACKAGE_DATA_FIELD]; else p.columns[PACKAGE_DATA_FIELD] = null; }
  }

  /** Write the store record back into the entry (no entry hooks). */
  async function push(uid, id) {
    if (!enabled(uid)) return false;
    const meta = await wc.getMeta(uid, Number(id));
    await registry.getModel(uid).update({ [PACKAGE_DATA_FIELD]: toData(uid, meta) }, { where: { id: Number(id) }, paranoid: false });
    return true;
  }

  async function afterSave(p, created) {
    if (!enabled(p.uid)) return;
    const next = p.after?.data?.[PACKAGE_DATA_FIELD];
    if (!next || (!created && JSON.stringify(next) === JSON.stringify(p.before?.data?.[PACKAGE_DATA_FIELD] ?? null))) return;
    const r = await check(p.uid, p.id, next, p.user);
    if (r.skip) return;
    const before = await wc.getMeta(p.uid, p.id);
    const meta = await wc.saveMeta(p.uid, p.id, r.input);
    await hooks.run('wc.packageSaved', { uid: p.uid, id: p.id, meta, user: p.user, source: 'entry' });
    const keys = (m) => ({ enabled: m.enabled, tripScope: m.tripScope, regularPrice: m.regularPrice, minPersons: m.minPersons, maxPersons: m.maxPersons, sales: m.sales, travelDates: m.travelDates, variants: m.variants });
    await wc.audit({ action: 'package.update', user: p.user, entityType: p.uid, entityId: p.id, entityLabel: wc.labelOf(registry.getSchema(p.uid), { ...(p.after?.data || {}), id: p.id }, p.id), before: keys(before), after: keys(meta) });
  }

  /** Create the components and add the field to both package types (once — an admin may remove it later). */
  async function ensure() {
    const { default: contentTypeService } = await import('../../services/contentTypeService.js');
    for (const c of packageComponentDefs()) if (!registry.getComponent(`${c.category}.${c.name}`)) await contentTypeService.createComponent(c);
    const added = [];
    for (const uid of Object.keys(COMP)) {
      const schema = registry.getSchema(uid);
      if (!schema || schema.attributes[PACKAGE_DATA_FIELD]) continue;
      const attributes = [...Object.entries(schema.attributes).map(([name, a]) => ({ name, ...a })), { name: PACKAGE_DATA_FIELD, type: 'component', component: COMP[uid], repeatable: false, description: 'Price, persons, seats and sales — saved with the package. Booked seats per date: Store → Inventory.' }];
      await contentTypeService.update(uid, { displayName: schema.displayName, description: schema.description, icon: schema.icon, draftAndPublish: schema.draftAndPublish, attributes });
      added.push(uid);
    }
    return added;
  }
  /** Copy every stored record into its entry (first run). */
  async function pushAll() {
    let count = 0;
    for (const row of await models.WcPackage.findAll({ attributes: ['contentTypeUid', 'entryId'] })) {
      if (!enabled(row.contentTypeUid) || !(await registry.getModel(row.contentTypeUid).findByPk(row.entryId, { paranoid: false }))) continue;
      await push(row.contentTypeUid, row.entryId);
      count += 1;
    }
    return count;
  }

  /**
   * Entries whose Package data is empty while the store has their record (e.g. after a demo-data import, which
   * restores the entries without it): copy the record in, so the editor shows the real prices, dates and sales.
   */
  async function pushMissing() {
    let count = 0;
    for (const uid of Object.keys(COMP).filter(enabled)) {
      const model = registry.getModel(uid);
      const empty = await model.findAll({ where: { [PACKAGE_DATA_FIELD]: null }, attributes: ['id'], paranoid: false, raw: true });
      if (!empty.length) continue;
      const have = new Set((await models.WcPackage.findAll({ where: { contentTypeUid: uid, entryId: empty.map((r) => r.id) }, attributes: ['entryId'], raw: true })).map((r) => r.entryId));
      for (const r of empty) if (have.has(r.id)) { await push(uid, r.id); count += 1; }
    }
    if (count) console.log(`[woocommerce] Package data copied into ${count} package entr${count === 1 ? 'y' : 'ies'} that had none`);
    return count;
  }

  /** Users who may not change package data do not see the field (the Package data box shows it to them). */
  async function editorData({ uid, entry, user, editorData: data }) {
    if (!enabled(uid)) return;
    // A package without Package data yet (new, or never saved with it): open the box with the defaults to fill in.
    if (data?.entry && (data.entry[PACKAGE_DATA_FIELD] === null || data.entry[PACKAGE_DATA_FIELD] === undefined)) {
      data.entry = { ...data.entry, [PACKAGE_DATA_FIELD]: toData(uid, await wc.getMeta(uid, entry?.id || 0)) };
    } else if (data && !data.entry && !(data.defaults && data.defaults[PACKAGE_DATA_FIELD])) {
      data.defaults = { ...(data.defaults || {}), [PACKAGE_DATA_FIELD]: toData(uid, await wc.getMeta(uid, 0)) };
    }
    const why = await restriction(user, uid, entry?.id || null);
    if (!why) return;
    const { [PACKAGE_DATA_FIELD]: _f, ...rest } = data.schema.attributes;
    data.schema = { ...data.schema, attributes: rest };
    if (data.entry) { const { [PACKAGE_DATA_FIELD]: _v, ...e } = data.entry; data.entry = e; }
  }

  function register() {
    const own = (fn) => async (p) => { if (ctx.enabled() && p && COMP[p.uid]) await fn(p); };
    hooks.register('entry.beforeSave', own(beforeSave), { plugin: 'woocommerce' });
    hooks.register('entry.afterCreate', own((p) => afterSave(p, true)), { plugin: 'woocommerce' });
    hooks.register('entry.afterUpdate', own((p) => afterSave(p, false)), { plugin: 'woocommerce' });
    hooks.register('entry.editorData', own(editorData), { plugin: 'woocommerce' });
    // The record changed elsewhere (old box, import) → copy back into the entry.
    hooks.register('wc.packageSaved', async (p) => { if (ctx.enabled() && p && COMP[p.uid]) await push(p.uid, p.id); }, { plugin: 'woocommerce' });
    // A demo-data import restores the entries: copy the store records back into them.
    hooks.register('demo.imported', async () => { if (ctx.enabled()) await pushMissing().catch((err) => console.error('[woocommerce] Package data copy failed:', err.message)); }, { plugin: 'woocommerce' });
    hooks.register('system.ready', async () => {
      if (!ctx.enabled()) return;
      try { await pushMissing(); } catch (err) { console.error('[woocommerce] Package data copy failed:', err.message); }
      try {
        // Trip scope (National / International) joins existing Package data components once.
        if (ctx.config().packageDataComponent && !ctx.config().tripScopeField) {
          const { default: contentTypeService } = await import('../../services/contentTypeService.js');
          const def = (name) => packageComponentDefs().find((c) => `${c.category}.${c.name}` === name).attributes.find((a) => a.name === 'trip_scope');
          for (const uid of Object.values(COMP)) {
            const comp = registry.getComponent(uid);
            if (!comp || comp.attributes.trip_scope) continue;
            const attrs = [];
            for (const [name, a] of Object.entries(comp.attributes)) { attrs.push({ name, ...a }); if (name === 'enabled') attrs.push(def(uid)); }
            if (!attrs.some((a) => a.name === 'trip_scope')) attrs.unshift(def(uid));
            await contentTypeService.updateComponent(uid, { displayName: comp.displayName, description: comp.description, icon: comp.icon, attributes: attrs });
          }
          await pushAll();
          await ctx.setConfig({ ...ctx.config(), tripScopeField: true });
        }
        // Variants (price tiers) join existing Package data components once.
        if (ctx.config().packageDataComponent && !ctx.config().variantsField) {
          const { default: contentTypeService } = await import('../../services/contentTypeService.js');
          if (!registry.getComponent(C.variant)) await contentTypeService.createComponent(packageComponentDefs().find((c) => c.name === 'variant'));
          for (const comp of Object.values(COMP)) {
            const def = registry.getComponent(comp);
            if (!def || def.attributes.variants) continue;
            const attrs = [...Object.entries(def.attributes).map(([name, a]) => ({ name, ...a })), VARIANTS_ATTR];
            await contentTypeService.updateComponent(comp, { displayName: def.displayName, description: def.description, icon: def.icon, attributes: attrs });
          }
          await pushAll();
          await ctx.setConfig({ ...ctx.config(), variantsField: true });
        }
        if (!ctx.config().packageDataComponent) {
          const added = await ensure();
          const n2 = await pushAll();
          if (added.length || n2) console.log(`[woocommerce] Package data field added to ${added.join(', ') || 'no types'}; ${n2} package(s) copied`);
          await ctx.setConfig({ ...ctx.config(), packageDataComponent: true, tripScopeField: true, variantsField: true });
        }
      } catch (err) { console.error('[woocommerce] Package data field setup failed:', err.details ? JSON.stringify(err.details) : err.message); }
    }, { plugin: 'woocommerce' });
  }

  return { register, ensure, pushAll, pushMissing, push, toData, toInput, check, restriction, enabled, packageComponentDefs };
}
