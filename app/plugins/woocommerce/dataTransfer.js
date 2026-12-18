/**
 * WooCommerce sections in Import / Export (services/dataTransferService.js).
 *   Orders     → export (list filters kept). New orders are added with “New order”.
 *   Customers  → export + import (add / update / both, matched by email)
 *   Coupons    → export + import (matched by code)
 *   Package data (prices, persons, sales, travel dates) → export + import (update by package)
 *   Reports    → export (summary, daily sales, top packages, coupons, payment methods)
 * Every section keeps its own role permission (wc-orders, wc-customers…).
 */
import { Op } from 'sequelize';
import dataTransferService from '../../services/dataTransferService.js';
import { ValidationError, forbidden } from '../../services/errors.js';
import { ORDER_STATUSES, PAYMENT_METHODS, COUPON_TYPES, COUPON_FOR, couponFor, fromMinor, todayStr } from './service.js';

const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const yes = (v) => ['true', '1', 'yes', 'on', 'enabled', 'y'].includes(String(v ?? '').toLowerCase().trim()) || v === true || v === 1;
const list = (v) => (Array.isArray(v) ? v : blank(v) ? [] : String(v).split(/[\n,;]/)).map((s) => String(s).trim()).filter(Boolean);
const parseDate = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? new Date(`${s}T00:00:00`) : null);
const json = (v, fallback) => {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { throw new ValidationError({ json: `“${v.slice(0, 40)}…” is not valid JSON.` }); }
};
/** Show validation errors under the file's column names (firstName → first_name). */
const snakeErrors = (errors) => Object.fromEntries(Object.entries(errors).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]));
const cols = (pairs) => pairs.map(([key, label]) => ({ key, label: label || key }));

/** Same filters as the Orders list. */
export function orderWhere(query = {}) {
  const where = {};
  const trash = query.status === 'trash';
  if (ORDER_STATUSES[query.status]) where.status = query.status;
  if (trash) where.deletedAt = { [Op.ne]: null };
  if (query.via === 'admin' || query.via === 'store-api') where.createdVia = query.via;
  const q = String(query.q || '').trim().slice(0, 100);
  if (q) where[Op.or] = [{ number: { [Op.like]: `%${q}%` } }, { customerEmail: { [Op.like]: `%${q.toLowerCase()}%` } }, { customerName: { [Op.like]: `%${q}%` } }, { customerPhone: { [Op.like]: `%${q}%` } }];
  if (PAYMENT_METHODS[query.method]) where.paymentMethod = query.method;
  const from = parseDate(query.from);
  const to = parseDate(query.to);
  if (from || to) where.createdAt = { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lt]: new Date(to.getTime() + 86_400_000) } : {}) };
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.travel || ''))) where.travelDate = query.travel; // Front desk: orders travelling on a day
  return { where, trash };
}

export function registerWcDatasets({ ctx, models, wc, reportRange, couponInput, codeTaken, couponSnap }) {
  const { permissionService, registry } = ctx;
  const enabled = () => ctx.enabled();
  const can = (subject, action) => (user) => permissionService.can(user, action, subject);
  const group = 'WooCommerce';
  const base = '/admin/plugins/woocommerce';

  // ── Orders (export) ──
  const ORDER_COLS = cols([
    ['number', 'Order'], ['date', 'Date'], ['status', 'Status'], ['customer_name', 'Customer'], ['customer_email', 'Email'], ['customer_phone', 'Phone'],
    ['items', 'Packages'], ['travel_dates', 'Travel dates'], ['travellers', 'Travellers'], ['payment_method', 'Payment'], ['transaction_id', 'Transaction'],
    ['subtotal', 'Subtotal'], ['discount', 'Discount'], ['tax', 'Tax'], ['total', 'Total'], ['refunded', 'Refunded'], ['currency', 'Currency'],
    ['coupons', 'Coupons'], ['created_via', 'Created via'], ['paid_at', 'Paid at'], ['billing', 'Billing address'], ['traveller_names', 'Traveller names'], ['customer_note', 'Customer note'],
  ]);
  dataTransferService.register({
    key: 'wc-orders', label: 'Orders', group, url: `${base}/orders`, enabled,
    description: 'Orders with packages, travel dates, totals and payment (the list’s tab and filters are kept). Export only — add orders with “New order”.',
    canExport: can('wc-orders', 'export'), canImport: async () => false,
    columns: () => ORDER_COLS,
    pdfColumns: () => ['number', 'date', 'status', 'customer_name', 'items', 'travel_dates', 'travellers', 'payment_method', 'total', 'refunded'].map((k) => ORDER_COLS.find((c) => c.key === k)),
    subtitle: ({ query }) => {
      const parts = [ORDER_STATUSES[query.status] || (query.status === 'trash' ? 'Trash' : 'All statuses'), query.q && `“${query.q}”`, PAYMENT_METHODS[query.method], query.from && `from ${query.from}`, query.to && `to ${query.to}`].filter(Boolean);
      return parts.join(' · ');
    },
    async rows({ query, limit }) {
      const { where, trash } = orderWhere(query);
      const orders = await models.WcOrder.findAll({ where, order: [['createdAt', 'DESC']], limit, paranoid: !trash });
      const items = orders.length ? await models.WcOrderItem.findAll({ where: { orderId: orders.map((o) => o.id) } }) : [];
      const byOrder = new Map();
      items.forEach((it) => { const l = byOrder.get(it.orderId) || []; l.push(it); byOrder.set(it.orderId, l); });
      return orders.map((o) => {
        const its = byOrder.get(o.id) || [];
        const b = o.billing || {};
        return {
          number: o.number, date: o.createdAt, status: ORDER_STATUSES[o.status] || o.status, customer_name: o.customerName, customer_email: o.customerEmail, customer_phone: o.customerPhone,
          items: its.map((i) => `${i.name} × ${i.quantity}`).join('; '), travel_dates: [...new Set(its.map((i) => i.travelDate).filter(Boolean))].join(', '),
          travellers: its.reduce((t, i) => t + i.quantity, 0), payment_method: o.paymentMethodTitle, transaction_id: o.transactionId,
          subtotal: Number(o.subtotal || 0), discount: Number(o.discountTotal || 0), tax: Number(o.taxTotal || 0), total: Number(o.total || 0), refunded: Number(o.refundedTotal || 0), currency: o.currency,
          coupons: (o.couponLines || []).map((c) => c.code).join(', '), created_via: o.createdVia, paid_at: o.paidAt,
          billing: [b.address1, b.address2, b.city, b.state, b.postcode, b.country].filter(Boolean).join(', '),
          traveller_names: (o.travellers || []).map((t) => (typeof t === 'string' ? t : [t.name, t.age && `(${t.age})`].filter(Boolean).join(' '))).filter(Boolean).join('; '),
          customer_note: o.customerNote,
        };
      });
    },
  });

  // ── Customers (export + import) ──
  const CUSTOMER_COLS = cols([
    ['id'], ['email'], ['first_name'], ['last_name'], ['phone'], ['whatsapp_same'], ['whatsapp'], ['company'], ['address1'], ['address2'], ['city'], ['state'], ['postcode'], ['country'], ['notes'],
    ['orders'], ['spent'], ['last_order'], ['source'], ['created_at'],
  ]);
  const FIELD = { first_name: 'firstName', last_name: 'lastName', email: 'email', phone: 'phone', whatsapp_same: 'whatsappSame', whatsapp: 'whatsapp', company: 'company', notes: 'notes' };
  const ADDRESS = ['address1', 'address2', 'city', 'state', 'postcode', 'country'];
  dataTransferService.register({
    key: 'wc-customers', label: 'Customers', group, url: `${base}/customers`, enabled,
    description: 'Customers with contact details (phone required, email optional, WhatsApp), address and order totals. Import adds or updates customers by phone or email.',
    canExport: can('wc-customers', 'export'),
    canImport: async (user) => (await permissionService.can(user, 'create', 'wc-customers')) || (await permissionService.can(user, 'update', 'wc-customers')),
    columns: () => CUSTOMER_COLS,
    pdfColumns: () => ['email', 'first_name', 'last_name', 'phone', 'city', 'country', 'orders', 'spent', 'last_order', 'created_at'].map((k) => CUSTOMER_COLS.find((c) => c.key === k)),
    async rows({ query, limit }) {
      const trash = query.status === 'trash';
      const where = {};
      const s = String(query.q || '').trim().slice(0, 100);
      if (s) where[Op.or] = [{ email: { [Op.like]: `%${s.toLowerCase()}%` } }, { firstName: { [Op.like]: `%${s}%` } }, { lastName: { [Op.like]: `%${s}%` } }, { phone: { [Op.like]: `%${s}%` } }, { company: { [Op.like]: `%${s}%` } }];
      if (trash) where.deletedAt = { [Op.ne]: null };
      const order = query.sort === 'name' ? [['firstName', 'ASC']] : query.sort === 'oldest' ? [['createdAt', 'ASC']] : [['createdAt', 'DESC']];
      const rows = await models.WcCustomer.findAll({ where, order, limit, paranoid: !trash });
      const stats = await wc.statsForCustomers(rows);
      return rows.map((c) => {
        const st = stats.get(c.id) || { orders: 0, spent: 0, lastOrder: null };
        const b = c.billing || {};
        return {
          id: c.id, email: c.email || null, first_name: c.firstName, last_name: c.lastName, phone: c.phone, whatsapp_same: c.whatsappSame !== false ? 'yes' : 'no', whatsapp: c.whatsapp || null, company: c.company,
          ...Object.fromEntries(ADDRESS.map((k) => [k, b[k] ?? null])), notes: c.notes,
          orders: st.orders, spent: fromMinor(st.spent), last_order: st.lastOrder, source: c.source, created_at: c.createdAt,
        };
      });
    },
    import: {
      modes: ['create', 'update', 'upsert'],
      matchFields: [{ key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'id', label: 'ID' }],
      defaultMatch: 'phone',
      notes: ['first_name and phone are required for new customers; email is optional. whatsapp_same = yes / no; whatsapp = another WhatsApp number (when whatsapp_same is no). orders, spent and last_order are calculated and ignored.', 'country = 2-letter code (IN, US…).'],
      async plan(record, c) {
        const phoneKey = c.match === 'phone' ? wc.contactInput({ phone: record.phone }, { phoneRequired: false }).values.phoneE164 : null;
        const value = c.match === 'id' ? record.id : c.match === 'phone' ? phoneKey : record.email ? String(record.email).trim().toLowerCase() : null;
        let row = null;
        if (c.mode !== 'create' && !blank(value)) row = await models.WcCustomer.findOne({ where: c.match === 'id' ? { id: Number(value) } : c.match === 'phone' ? { phoneE164: value } : { email: value }, paranoid: false });
        if (row?.deletedAt) throw new ValidationError({ [c.match]: 'This customer is in the Trash — restore it first.' });
        if (!row && c.mode === 'update') throw new ValidationError({ [c.match]: blank(value) ? 'Needed to find the customer.' : `No customer with ${c.match} “${value}”.` });
        const action = row ? 'update' : 'create';
        if (!(await permissionService.can(c.user, action, 'wc-customers'))) throw forbidden(`You cannot ${action} customers.`);
        const current = row ? { email: row.email, firstName: row.firstName, lastName: row.lastName, phone: row.phone, whatsappSame: row.whatsappSame === false ? 'no' : 'yes', whatsapp: row.whatsapp, company: row.company, notes: row.notes, ...(row.billing || {}) } : {};
        const body = { ...current };
        const keep = c.emptyCells !== 'clear' && row;
        for (const [k, f] of Object.entries(FIELD)) if (k in record && !(keep && blank(record[k]))) body[f] = blank(record[k]) ? '' : String(record[k]);
        for (const k of ADDRESS) if (k in record && !(keep && blank(record[k]))) body[k] = blank(record[k]) ? '' : String(record[k]);
        const { values, errors } = wc.customerInput(body);
        if (!errors.email && values.email) {
          const dup = await models.WcCustomer.findOne({ where: { email: values.email }, paranoid: false });
          if (dup && (!row || dup.id !== row.id)) errors.email = dup.deletedAt ? 'A customer with this email is in the Trash.' : 'A customer with this email already exists.';
        }
        if (!errors.phone && values.phoneE164) {
          const dup = await models.WcCustomer.findOne({ where: { phoneE164: values.phoneE164 }, paranoid: false });
          if (dup && (!row || dup.id !== row.id)) errors.phone = dup.deletedAt ? 'A customer with this phone number is in the Trash.' : 'A customer with this phone number already exists.';
        }
        if (Object.keys(errors).length) throw new ValidationError(snakeErrors(errors));
        if (row) {
          const same = ['email', 'firstName', 'lastName', 'phone', 'whatsappSame', 'whatsapp', 'company', 'notes'].every((k) => (values[k] ?? null) === (row[k] ?? null))
            && ADDRESS.every((k) => (values.billing[k] ?? null) === ((row.billing || {})[k] ?? null));
          if (same) return { action: 'skip', label: row.email || row.phone, reason: 'Nothing to change.' };
        }
        return { action, id: row?.id ?? null, label: values.email || values.phone, body, matchValue: value };
      },
      async save(p, c) {
        const saved = await wc.saveCustomer(p.action === 'update' ? p.id : null, p.body, c.user);
        if (p.action === 'create') await saved.update({ source: 'import' }).catch(() => {});
        return { id: saved.id, label: saved.email || saved.phone };
      },
    },
  });

  // ── Coupons (export + import) ──
  const COUPON_COLS = cols([
    ['id'], ['code'], ['description'], ['discount_type'], ['amount'], ['enabled'], ['expires_at'], ['min_spend'], ['max_spend'], ['usage_limit'], ['usage_limit_per_user'],
    ['individual_use'], ['applies_to'], ['packages'], ['exclude_packages'], ['allowed_emails'], ['hotel_ids'], ['room_type_ids'], ['min_nights'], ['stay_from'], ['stay_to'], ['usage_count'], ['created_at'],
  ]);
  const couponRecord = (cp) => ({
    id: cp.id, code: cp.code, description: cp.description, discount_type: cp.discountType, amount: Number(cp.amount), enabled: Boolean(cp.enabled), expires_at: cp.expiresAt,
    min_spend: cp.minSpend === null ? null : Number(cp.minSpend), max_spend: cp.maxSpend === null ? null : Number(cp.maxSpend), usage_limit: cp.usageLimit, usage_limit_per_user: cp.usageLimitPerUser,
    individual_use: Boolean(cp.individualUse), packages: (cp.packages || []).join(', '), exclude_packages: (cp.excludePackages || []).join(', '), allowed_emails: (cp.allowedEmails || []).join(', '),
    applies_to: couponFor(cp), hotel_ids: (cp.hotelIds || []).join(', '), room_type_ids: (cp.roomTypeIds || []).join(', '), min_nights: cp.minNights ?? null, stay_from: cp.stayFrom || null, stay_to: cp.stayTo || null,
    usage_count: cp.usageCount || 0, created_at: cp.createdAt,
  });
  dataTransferService.register({
    key: 'wc-coupons', label: 'Coupons', group, url: `${base}/coupons`, enabled,
    description: 'Coupon codes, discounts, limits and restrictions. Import adds or updates coupons by code.',
    canExport: can('wc-coupons', 'read'),
    canImport: async (user) => (await permissionService.can(user, 'create', 'wc-coupons')) || (await permissionService.can(user, 'update', 'wc-coupons')),
    columns: () => COUPON_COLS,
    pdfColumns: () => ['code', 'discount_type', 'amount', 'enabled', 'expires_at', 'min_spend', 'usage_limit', 'usage_count', 'description'].map((k) => COUPON_COLS.find((c) => c.key === k)),
    async rows({ query, limit }) {
      const trash = query.status === 'trash';
      const rows = await models.WcCoupon.findAll({ where: trash ? { deletedAt: { [Op.ne]: null } } : {}, order: [['createdAt', 'DESC']], paranoid: !trash, limit });
      return rows.map(couponRecord);
    },
    import: {
      modes: ['create', 'update', 'upsert'],
      matchFields: [{ key: 'code', label: 'Code' }, { key: 'id', label: 'ID' }],
      defaultMatch: 'code',
      notes: [`discount_type: ${Object.keys(COUPON_TYPES).join(', ')}. applies_to: ${Object.keys(COUPON_FOR).join(', ')}. enabled / individual_use: yes or no.`, 'hotel_ids, room_type_ids: IDs separated by commas (empty = all). min_nights, stay_from / stay_to (YYYY-MM-DD): hotel rules.', 'packages, exclude_packages, allowed_emails: separated by commas (packages as type:id, e.g. group-package:4).', 'usage_count is ignored.'],
      async plan(record, c) {
        const value = c.match === 'id' ? record.id : blank(record.code) ? null : wc.normCode(record.code);
        let row = null;
        if (c.mode !== 'create' && !blank(value)) row = await models.WcCoupon.findOne({ where: c.match === 'id' ? { id: Number(value) } : { code: value }, paranoid: false });
        if (row?.deletedAt) throw new ValidationError({ [c.match]: 'This coupon is in the Trash — restore it first.' });
        if (!row && c.mode === 'update') throw new ValidationError({ [c.match]: blank(value) ? 'Needed to find the coupon.' : `No coupon with ${c.match} “${value}”.` });
        const action = row ? 'update' : 'create';
        if (!(await permissionService.can(c.user, action, 'wc-coupons'))) throw forbidden(`You cannot ${action} coupons.`);
        const cur = row ? couponRecord(row) : { discount_type: 'percent', enabled: true, individual_use: false };
        const keep = c.emptyCells !== 'clear' && row;
        const r = { ...cur };
        for (const k of Object.keys(record)) if (!['id', 'usage_count', 'created_at'].includes(k) && !(keep && blank(record[k]))) r[k] = record[k];
        const body = {
          code: r.code, description: r.description ?? '', discountType: r.discount_type, amount: r.amount ?? '',
          enabled: yes(r.enabled) ? 'on' : '', expiresAt: r.expires_at ? String(r.expires_at).slice(0, 10) : '',
          minSpend: r.min_spend ?? '', maxSpend: r.max_spend ?? '', usageLimit: r.usage_limit ?? '', usageLimitPerUser: r.usage_limit_per_user ?? '',
          individualUse: yes(r.individual_use) ? 'on' : '', packages: list(r.packages).join(','), excludePackages: list(r.exclude_packages).join(','), allowedEmails: list(r.allowed_emails).join(','),
          appliesTo: r.applies_to || 'all', hotelIds: list(r.hotel_ids).join(','), roomTypeIds: list(r.room_type_ids).join(','), minNights: r.min_nights ?? '',
          stayFrom: r.stay_from ? String(r.stay_from).slice(0, 10) : '', stayTo: r.stay_to ? String(r.stay_to).slice(0, 10) : '',
        };
        if (!blank(record.applies_to) && !COUPON_FOR[record.applies_to]) throw new ValidationError({ applies_to: `Use one of: ${Object.keys(COUPON_FOR).join(', ')}.` });
        if (!blank(record.discount_type) && !COUPON_TYPES[record.discount_type]) throw new ValidationError({ discount_type: `Use one of: ${Object.keys(COUPON_TYPES).join(', ')}.` });
        const { values, errors } = couponInput(body);
        if (!errors.code && (!row || values.code !== row.code)) { const t = await codeTaken(values.code, row?.id); if (t) errors.code = t; }
        const known = new Set();
        for (const uid of wc.packageTypes()) known.add(uid);
        known.add('hotel');
        const badPkg = [...values.packages, ...values.excludePackages].find((p) => !/^[a-z0-9-]+:\d+$/.test(p) || !known.has(p.split(':')[0]));
        if (badPkg) errors.packages = `“${badPkg}” is not a package (use type:id, e.g. ${wc.packageTypes()[0] || 'group-package'}:4).`;
        if (Object.keys(errors).length) throw new ValidationError(snakeErrors(errors));
        if (row && JSON.stringify(couponSnap({ ...row.get({ plain: true }), ...values })) === JSON.stringify(couponSnap(row))) return { action: 'skip', label: row.code, reason: 'Nothing to change.' };
        return { action, id: row?.id ?? null, label: values.code, values, matchValue: value };
      },
      async save(p, c) {
        if (p.action === 'create') {
          const cp = await models.WcCoupon.create(p.values);
          await ctx.hooks.run('wc.couponSaved', { coupon: cp, user: c.user });
          await wc.audit({ action: 'coupon.create', user: c.user, entityType: 'wc-coupon', entityId: cp.id, entityLabel: cp.code, after: couponSnap(cp), meta: { source: 'import' } });
          return { id: cp.id, label: cp.code };
        }
        const cp = await models.WcCoupon.findByPk(p.id);
        const before = couponSnap(cp);
        await cp.update(p.values);
        await ctx.hooks.run('wc.couponSaved', { coupon: cp, user: c.user });
        await wc.audit({ action: 'coupon.update', user: c.user, entityType: 'wc-coupon', entityId: cp.id, entityLabel: cp.code, before, after: couponSnap(cp), meta: { source: 'import' } });
        return { id: cp.id, label: cp.code };
      },
    },
  });

  // ── Package data (export + import: update) ──
  const PKG_COLS = cols([
    ['type'], ['entry_id'], ['title'], ['enabled'], ['regular_price'], ['min_persons'], ['max_persons'], ['seats_per_date'], ['sales'], ['travel_dates'], ['price_today'], ['booking'],
  ]);
  dataTransferService.register({
    key: 'wc-packages', label: 'Package data', group, url: `${base}/packages`, enabled,
    description: 'Prices, persons, sales and travel dates of Group and Personal Packages. Import updates them (the packages themselves are edited under Content).',
    canExport: can('wc-packages', 'read'),
    canImport: can('wc-packages', 'update'),
    columns: () => PKG_COLS,
    pdfColumns: () => cols([['type', 'Type'], ['entry_id', 'ID'], ['title', 'Package'], ['enabled', 'On sale'], ['regular_price', 'Regular'], ['price_today', 'Price today'], ['min_persons', 'Min'], ['max_persons', 'Max'], ['booking', 'Booking / travel dates']]),
    subtitle: ({ query }) => (query.type ? (registry.getSchema(query.type)?.displayName || query.type) : 'Group Package and Personal Package'),
    async rows({ query, limit }) {
      const types = wc.packageTypes().filter((t) => !query.type || t === query.type);
      const out = [];
      for (const uid of types) {
        const schema = registry.getSchema(uid);
        if (!schema) continue;
        for (let page = 1; out.length < limit; page += 1) {
          const res = await ctx.entryService.findMany(uid, { page, pageSize: 100, q: query.type === uid ? query.q : undefined, sort: 'updatedAt:desc' }, { includePrivate: true });
          const metas = await wc.metasFor(uid, res.data.map((e) => e.id));
          for (const e of res.data) {
            const meta = metas.get(e.id) || wc.metaDefaults(uid, e.id);
            const raw = await ctx.entryService.getRaw(uid, e.id);
            const info = wc.packageInfo(uid, schema, { ...(raw?.data || {}), id: e.id }, meta);
            const group = wc.bookingStyle(uid) === 'fixed-dates';
            out.push({
              type: uid, entry_id: e.id, title: wc.labelOf(schema, e, e.id), enabled: Boolean(meta.enabled),
              regular_price: meta.regularPrice === null || meta.regularPrice === undefined ? null : Number(meta.regularPrice),
              min_persons: meta.minPersons ?? 1, max_persons: meta.maxPersons ?? null, seats_per_date: group ? null : meta.seatsPerDate ?? null,
              sales: group ? null : (meta.sales || []).map(({ price, startDate, endDate }) => ({ price: Number(price), startDate, endDate })),
              travel_dates: group ? (meta.travelDates || []).map((t) => ({ date: t.date, minPersons: t.minPersons ?? null, maxPersons: t.maxPersons ?? null, seats: t.seats ?? null, sales: (t.sales || []).map(({ price, startDate, endDate }) => ({ price: Number(price), startDate, endDate })) })) : null,
              price_today: info?.price ?? null,
              booking: group ? (meta.travelDates || []).map((t) => t.date).join(', ') || 'No travel dates' : 'Any date',
            });
          }
          if (page >= res.meta.pagination.pageCount) break;
        }
      }
      return out.slice(0, limit);
    },
    import: {
      modes: ['update'],
      matchFields: [],
      notes: [
        'Each row needs type (group-package or personal-package) and entry_id.',
        'Personal Package: sales = JSON list, e.g. [{"price":4999,"startDate":"2026-12-01","endDate":"2026-12-15"}].',
        'Group Package: travel_dates = JSON list, e.g. [{"date":"2027-01-10","minPersons":2,"maxPersons":8,"seats":30,"sales":[{"price":8999,"startDate":"2026-12-01","endDate":"2026-12-31"}]}].',
        'title, price_today and booking are for reading only. Prices are per person in rupees.',
      ],
      async plan(record, c) {
        const uid = String(record.type || '').trim();
        if (!wc.isPackageType(uid)) throw new ValidationError({ type: `Use one of: ${wc.packageTypes().join(', ')}.` });
        const id = Number(record.entry_id);
        if (!Number.isInteger(id) || id < 1) throw new ValidationError({ entry_id: 'Enter the package ID.' });
        const row = await ctx.entryService.findRow(uid, id);
        if (!row) throw new ValidationError({ entry_id: `No ${registry.getSchema(uid)?.displayName || uid} with ID ${id}.` });
        if (!(await permissionService.can(c.user, 'update', uid, row))) throw forbidden('You cannot edit this package.');
        const meta = await wc.getMeta(uid, id);
        const keep = c.emptyCells !== 'clear';
        const pick = (k, cur) => (k in record && !(keep && blank(record[k])) ? record[k] : cur);
        const group = wc.bookingStyle(uid) === 'fixed-dates';
        const input = {
          enabled: 'enabled' in record && !blank(record.enabled) ? (yes(record.enabled) ? 'on' : '') : meta.enabled ? 'on' : '',
          regularPrice: pick('regular_price', meta.regularPrice),
          minPersons: pick('min_persons', meta.minPersons),
          maxPersons: pick('max_persons', meta.maxPersons),
          seatsPerDate: pick('seats_per_date', meta.seatsPerDate),
        };
        try {
          if (group) input.travelDates = json(pick('travel_dates', meta.travelDates), []);
          else input.sales = json(pick('sales', meta.sales), []);
        } catch (err) {
          throw new ValidationError({ [group ? 'travel_dates' : 'sales']: Object.values(err.details.errors)[0] });
        }
        if (group && !Array.isArray(input.travelDates)) throw new ValidationError({ travel_dates: 'Must be a JSON list.' });
        if (!group && !Array.isArray(input.sales)) throw new ValidationError({ sales: 'Must be a JSON list.' });
        const out = await wc.saveMeta(uid, id, input, { validateOnly: true });
        const snap = (m) => JSON.stringify([Boolean(m.enabled), m.regularPrice === null ? null : Number(m.regularPrice), Number(m.minPersons ?? 1), m.maxPersons === null || m.maxPersons === undefined ? null : Number(m.maxPersons),
          (m.sales || []).map((s) => [Number(s.price), s.startDate, s.endDate]), (m.travelDates || []).map((t) => [t.date, (t.sales || []).map((s) => [Number(s.price), s.startDate, s.endDate])])]);
        const label = wc.labelOf(registry.getSchema(uid), row.get({ plain: true }), id);
        if (snap(out) === snap(meta)) return { action: 'skip', label, reason: 'Nothing to change.' };
        return { action: 'update', id, label, uid, input, before: meta, matchValue: `${uid}:${id}` };
      },
      async save(p, c) {
        const meta = await wc.saveMeta(p.uid, p.id, p.input);
        await ctx.hooks.run('wc.packageSaved', { uid: p.uid, id: p.id, meta, user: c.user });
        const pick = (m) => ({ enabled: m.enabled, regularPrice: m.regularPrice, minPersons: m.minPersons, maxPersons: m.maxPersons, sales: m.sales, travelDates: m.travelDates });
        await wc.audit({ action: 'package.update', user: c.user, entityType: p.uid, entityId: p.id, entityLabel: p.label, before: pick(p.before), after: pick(meta), meta: { source: 'import' } });
        return { id: p.id, label: p.label };
      },
    },
  });

  // ── Reports (export) ──
  const REPORT_COLS = cols([['section', 'Section'], ['item', 'Item'], ['value', 'Value'], ['orders', 'Orders'], ['travellers', 'Travellers'], ['amount', 'Amount (INR)']]);
  dataTransferService.register({
    key: 'wc-reports', label: 'Reports', group, url: `${base}/reports`, enabled,
    description: 'Sales summary, daily sales, top packages, coupons and payment methods for the chosen period. Export only.',
    canExport: can('wc-reports', 'read'), canImport: async () => false,
    columns: () => REPORT_COLS,
    subtitle: ({ query }) => { const { from, to } = reportRange(query); return `${todayStr(from)} → ${todayStr(new Date(to.getTime() - 1))} · paid, processing and on-hold orders`; },
    async rows({ query }) {
      const { from, to } = reportRange(query);
      const d = await wc.report({ from, to });
      const m = (v) => fromMinor(v);
      return [
        { section: 'Summary', item: 'Gross sales', amount: m(d.gross) },
        { section: 'Summary', item: 'Refunds', amount: m(d.refunds) },
        { section: 'Summary', item: 'Net sales', amount: m(d.net) },
        { section: 'Summary', item: 'Discounts', amount: m(d.discount) },
        { section: 'Summary', item: 'Tax', amount: m(d.tax) },
        { section: 'Summary', item: 'Orders', value: d.orders, orders: d.orders },
        { section: 'Summary', item: 'Travellers', value: d.travellers, travellers: d.travellers },
        { section: 'Summary', item: 'Average order', amount: m(d.average) },
        ...d.series.map((s) => ({ section: 'Daily sales', item: s.date, orders: s.orders, amount: m(s.total) })),
        ...d.topPackages.map((t) => ({ section: 'Top packages', item: t.name, value: `${t.uid}:${t.id}`, orders: t.orders, travellers: t.travellers, amount: m(t.total) })),
        ...d.coupons.map((c) => ({ section: 'Coupons', item: c.code, orders: c.uses, amount: m(c.discount) })),
        ...d.byMethod.map((x) => ({ section: 'Payment methods', item: x.title, amount: m(x.total) })),
      ];
    },
  });

  // Package inventory (seats per travel date) — export only.
  dataTransferService.register({
    key: 'wc-inventory', label: 'Package inventory', group, url: '/admin/plugins/woocommerce/inventory', enabled: () => ctx.enabled(),
    description: 'Seats on every travel date: total vacancy, booked, blocked, available and status (the page filters are kept). Export only.',
    canExport: can('wc-inventory', 'read'), canImport: async () => false,
    columns: () => cols([['travel_date', 'Travel date'], ['package', 'Package'], ['type', 'Type'], ['total_vacancy', 'Total vacancy'], ['booked', 'Booked'], ['blocked', 'Blocked'], ['available', 'Available'], ['used_percent', 'Used %'], ['status', 'Status'], ['price_today', 'Price today (incl. tax)']]),
    async rows({ query = {}, limit }) {
      const r = await ctx.inventory.list({ type: query.type || '', packageKey: query.package || '', from: query.from || null, to: query.to || null, status: query.status || '', q: query.q || '' });
      const label = { open: 'Open', low: 'Few seats left', 'sold-out': 'Sold out', unlimited: 'No seat limit', passed: 'Date passed' };
      return r.rows.slice(0, limit).map((x) => ({
        travel_date: x.date, package: x.name, type: x.type, total_vacancy: x.capacity ?? 'no limit', booked: x.booked, blocked: x.blocked, available: x.available ?? 'no limit',
        used_percent: x.used, status: label[x.status], price_today: x.price,
      }));
    },
  });

  // ── Reviews (packages + hotels), export ──
  dataTransferService.register({
    key: 'wc-reviews', label: 'Reviews', group, url: `${base}/reviews`, enabled,
    description: 'Reviews of packages and hotels: rating, text, status and your replies. Export only.',
    canExport: can('wc-reviews', 'read'), canImport: async () => false,
    columns: () => cols([['id'], ['date'], ['for'], ['package_or_hotel'], ['name'], ['email'], ['rating'], ['part_ratings'], ['title'], ['review'], ['trip_type'], ['travel_date'], ['verified'], ['source'], ['status'], ['reply']]),
    async rows({ limit, query = {} }) {
      const where = {};
      if (query.for === 'hotels') where.subjectType = 'hotel';
      if (query.for === 'packages') where.subjectType = { [Op.ne]: 'hotel' };
      if (['pending', 'approved', 'rejected', 'spam'].includes(query.status)) where.status = query.status;
      const rows = await models.WcReview.findAll({ where, order: [['createdAt', 'DESC']], limit });
      const names = await ctx.reviews.subjectNames(rows);
      return rows.map((r) => ({
        id: r.id, date: r.createdAt, for: ctx.reviews.typeLabel(r.subjectType), package_or_hotel: names.get(`${r.subjectType}:${r.subjectId}`) || `#${r.subjectId}`, name: r.name, email: r.email,
        rating: r.rating, part_ratings: Object.entries(r.ratings || {}).map(([k, v]) => `${k}: ${v}`).join(', '), title: r.title, review: r.body, trip_type: r.tripType, travel_date: r.travelDate,
        verified: r.verified, source: r.source, status: r.status, reply: r.reply,
      }));
    },
  });
}
