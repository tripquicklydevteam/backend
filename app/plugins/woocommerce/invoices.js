/**
 * Invoices (PDF) for package orders and hotel bookings.
 *
 * - Numbers: <prefix>/<financial year>/<0001>, e.g. INV/2026-27/0001. The Indian financial year runs April–March
 *   (India time). A number is given the first time the invoice is made (customer, API or admin) and never changes;
 *   rows are never deleted.
 * - The PDF is drawn from the booking each time, so it always shows what has been paid, refunded and is still due —
 *   installments (packages) and online / at-the-hotel payments (hotels) included.
 * - Business details (name, address, GSTIN…) come from WooCommerce → Settings → Invoices.
 * - Packages: GST is shown as CGST + SGST when the customer's billing state is the business state, else IGST
 *   (when the business state is set; otherwise one GST line). Hotel stays: one line per GST slab.
 */
import config from '../../config/index.js';
import { HttpError } from '../../services/errors.js';
import { createPdf } from './pdf.js';
import { presentTotals, splitPrice, rateOf } from './totals.js';
import { toMinor, fromMinor } from './service.js';

export const DEFAULT_INVOICE = {
  enabled: true,
  title: 'Tax invoice',
  businessName: '', // falls back to the store name
  address: '',
  state: '', // e.g. Maharashtra — for CGST + SGST vs IGST on packages
  gstin: '',
  pan: '',
  phone: '',
  email: '',
  website: '',
  prefix: 'INV', // package invoices
  hotelPrefix: '', // hotel invoices ('' = the same series as packages)
  footer: 'Thank you for booking with us.',
  terms: '',
  customerCanDownload: true, // customers (API / My account) can download their invoice
};

/** Sections with their own invoice series & texts. Business details (name, GSTIN, address…) are shared. */
export const INVOICE_AREAS = { packages: 'Packages', hotels: 'Hotels', homestays: 'Homestays & Villas' };
export const AREA_INVOICE_FIELDS = ['enabled', 'title', 'prefix', 'footer', 'terms', 'customerCanDownload'];
const kindArea = (kind) => (kind === 'package' ? 'packages' : 'hotels');

/** Package orders with an invoice: booked (even unpaid installment / pay-at-office), paid, or cancelled after a payment. */
export const PACKAGE_INVOICE_STATUSES = ['on-hold', 'partially-paid', 'payment-overdue', 'processing', 'completed', 'refunded'];
export const HOTEL_INVOICE_STATUSES = ['confirmed', 'checked_in', 'checked_out', 'no_show'];

const IST_OFFSET = 330 * 60_000;
/** Financial year (India, April–March) of a date: 2026-11-29 → "2026-27". */
export function financialYear(at = new Date()) {
  const d = new Date(new Date(at).getTime() + IST_OFFSET);
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

const cleanPrefix = (v, d = 'INV') => String(v ?? d).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12) || d;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

export function createInvoices({ ctx, models, wc }) {
  const { WcInvoice } = models;
  const cfg = () => ctx.config();

  /** Invoice settings; with an area, that section's own values on top of the shared ones. */
  function settings(area = null) {
    const raw = cfg().invoice || {};
    const s = { ...DEFAULT_INVOICE, ...raw };
    const base = { ...s, prefix: cleanPrefix(s.prefix), hotelPrefix: s.hotelPrefix ? cleanPrefix(s.hotelPrefix) : '' };
    if (!area || !INVOICE_AREAS[area]) return base;
    // Number prefix before sections had their own: packages = prefix, hotels = hotelPrefix (else prefix), homestays = the hotels one.
    const own = (a) => raw.areas?.[a] || {};
    const hotelsPrefix = own('hotels').prefix || base.hotelPrefix || base.prefix;
    const prefix = own(area).prefix || (area === 'packages' ? base.prefix : area === 'hotels' ? hotelsPrefix : hotelsPrefix);
    const out = { ...base, area };
    for (const k of AREA_INVOICE_FIELDS) if (own(area)[k] !== undefined) out[k] = own(area)[k];
    out.prefix = cleanPrefix(prefix);
    return out;
  }
  /** Read a section's Invoices → Settings form. */
  function readAreaSettings(b = {}) {
    const on = (k) => b[k] === 'on' || b[k] === true || b[k] === 'true';
    const errors = {};
    const prefix = String(b.prefix || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
    if (!prefix) errors.prefix = 'Enter a number prefix (letters, digits or -), e.g. INV-PKG.';
    return { errors, value: { enabled: on('enabled'), customerCanDownload: on('customerCanDownload'), title: clip(b.title, 40) || DEFAULT_INVOICE.title, prefix, footer: clip(b.footer, 300), terms: clip(b.terms, 1500) } };
  }
  /** The prefix is used by another section → numbers would be shared. */
  function prefixTakenBy(area, prefix) {
    return Object.keys(INVOICE_AREAS).find((a) => a !== area && settings(a).prefix === prefix) || null;
  }

  /** Read the Settings → Invoices form. */
  function readSettings(b = {}) {
    const on = (k) => b[k] === 'on' || b[k] === true || b[k] === 'true';
    const prev = { ...DEFAULT_INVOICE, ...(cfg().invoice || {}) };
    const has = (k) => Object.hasOwn(b, k) || Object.hasOwn(b, `${k}Shown`); // fields not on the form keep their value
    const gstin = clip(b.gstin, 15).toUpperCase();
    const errors = {};
    if (gstin && !/^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/.test(gstin)) errors.gstin = 'A GSTIN has 15 characters, e.g. 27ABCDE1234F1Z5.';
    const email = clip(b.email, 190);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address.';
    return {
      errors,
      value: {
        ...prev,
        enabled: has('enabled') ? on('enabled') : prev.enabled, title: has('title') ? clip(b.title, 40) || DEFAULT_INVOICE.title : prev.title,
        businessName: clip(b.businessName, 160), address: clip(b.address, 500),
        state: clip(b.state, 60), gstin, pan: clip(b.pan, 10).toUpperCase(), phone: clip(b.phone, 30), email, website: clip(b.website, 200),
        prefix: has('prefix') ? cleanPrefix(b.prefix) : prev.prefix, hotelPrefix: has('hotelPrefix') ? (b.hotelPrefix ? cleanPrefix(b.hotelPrefix) : '') : prev.hotelPrefix,
        footer: has('footer') ? clip(b.footer, 300) : prev.footer, terms: has('terms') ? clip(b.terms, 1500) : prev.terms,
        customerCanDownload: has('customerCanDownload') ? on('customerCanDownload') : prev.customerCanDownload,
      },
    };
  }

  // ── numbers ───────────────────────────────────────────────────────────────────
  let chain = Promise.resolve(); // one number at a time in this process (the unique index covers several processes)
  const serial = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };

  /** The invoice row of a booking — made (with the next number) the first time. */
  function ensure(kind, source, { customerId = null, area = null, by = null } = {}) {
    return serial(async () => {
      const found = await WcInvoice.findOne({ where: { kind, sourceId: source.id } });
      if (found) return found;
      const sec = area || kindArea(kind);
      const prefix = settings(sec).prefix;
      const b = source.billing || {};
      const who = { area: sec, customerName: clip(source.customerName || [b.firstName, b.lastName].filter(Boolean).join(' ') || source.customerEmail || '', 190) || null, total: source.total ?? null, currency: source.currency || 'INR', issuedBy: by ? clip(by.email || by.username || '', 190) : null };
      const issuedAt = new Date();
      const fy = financialYear(issuedAt);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const last = await WcInvoice.findOne({ where: { prefix, fy }, order: [['seq', 'DESC']], attributes: ['seq'] });
        const seq = (Number(last?.seq) || 0) + 1;
        try {
          return await WcInvoice.create({ number: `${prefix}/${fy}/${String(seq).padStart(4, '0')}`, kind, sourceId: source.id, sourceNumber: source.number || null, prefix, fy, seq, issuedAt, customerId, ...who });
        } catch (err) {
          if (err?.name !== 'SequelizeUniqueConstraintError') throw err;
          const again = await WcInvoice.findOne({ where: { kind, sourceId: source.id } });
          if (again) return again;
        }
      }
      throw new HttpError(503, 'The invoice number could not be given. Please try again.');
    });
  }
  const find = (kind, sourceId) => WcInvoice.findOne({ where: { kind, sourceId } });
  async function counted(inv) {
    await WcInvoice.increment('downloads', { where: { id: inv.id } }).catch(() => {});
    await WcInvoice.update({ lastDownloadedAt: new Date() }, { where: { id: inv.id } }).catch(() => {});
  }

  // ── formatting ────────────────────────────────────────────────────────────────
  const amt = (minor, currency = 'INR') => {
    const n = fromMinor(minor);
    const s = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${n < 0 ? '-' : ''}${currency === 'INR' ? 'Rs.\u00a0' : `${currency}\u00a0`}${s}`; // no line break inside an amount
  };
  const day = (v) => {
    if (!v) return '';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T00:00:00Z`) : new Date(new Date(v).getTime() + IST_OFFSET);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  };
  const sameState = (a, b) => {
    const n = (x) => String(x || '').trim().toLowerCase().replace(/[^a-z]/g, '');
    return Boolean(n(a)) && n(a) === n(b);
  };
  const STATE_CODES = { mh: 'maharashtra', dl: 'delhi', ka: 'karnataka', tn: 'tamilnadu', kl: 'kerala', gj: 'gujarat', rj: 'rajasthan', up: 'uttarpradesh', wb: 'westbengal', tg: 'telangana', ts: 'telangana', ap: 'andhrapradesh', mp: 'madhyapradesh', hr: 'haryana', pb: 'punjab', hp: 'himachalpradesh', jk: 'jammuandkashmir', ga: 'goa', or: 'odisha', od: 'odisha', br: 'bihar', jh: 'jharkhand', ct: 'chhattisgarh', cg: 'chhattisgarh', uk: 'uttarakhand', ut: 'uttarakhand', as: 'assam', sk: 'sikkim', ch: 'chandigarh', py: 'puducherry', la: 'ladakh' };
  const stateKey = (x) => { const k = String(x || '').trim().toLowerCase().replace(/[^a-z]/g, ''); return STATE_CODES[k] || k; };
  const intraState = (business, customer) => sameState(stateKey(business), stateKey(customer));

  // ── layout ────────────────────────────────────────────────────────────────────
  const M = 40; // page margin
  const INK = '#111827';
  const SUB = '#4b5563';
  const RULE = '#d0d5dd';
  const BAND = '#f2f4f7';

  function layout({ inv, docTitle, status, meta, billTo, details, sections, notes }) {
    const s = settings(inv.area || kindArea(inv.kind));
    const pdf = createPdf({ title: `${s.title} ${inv.number}`, author: s.businessName || cfg().storeName || config.brand?.name || config.appName || '' });
    const W = pdf.size.width;
    const H = pdf.size.height;
    const R = W - M;
    const bottom = H - 70;
    let y = 0;

    const newPage = (first = false) => {
      pdf.addPage();
      y = M;
      if (!first) {
        pdf.text(M, y + 10, `${s.title} ${inv.number} (continued)`, { size: 9, color: SUB });
        y += 26;
      }
    };
    const need = (h) => { if (y + h > bottom) newPage(); };
    const para = (x, str, { size = 9, bold = false, color = SUB, width = R - x, lh = 12 } = {}) => {
      for (const ln of pdf.wrap(str, width, size, bold)) { need(lh); pdf.text(x, y + size, ln, { size, bold, color }); y += lh; }
    };

    // Header: business on the left, invoice title + meta on the right.
    newPage(true);
    const biz = s.businessName || cfg().storeName || config.brand?.name || config.appName || 'Trip Quickly';
    const topY = y;
    pdf.text(M, y + 16, biz, { size: 16, bold: true, color: INK });
    y += 24;
    const bizLines = [
      ...(s.address ? pdf.wrap(s.address, 280, 9) : []),
      [s.phone, s.email].filter(Boolean).join(' · '),
      s.website,
      [s.gstin ? `GSTIN: ${s.gstin}` : '', s.pan ? `PAN: ${s.pan}` : ''].filter(Boolean).join('   '),
    ].filter(Boolean);
    for (const ln of bizLines) { pdf.text(M, y + 9, ln, { size: 9, color: SUB }); y += 12; }
    let ry = topY;
    pdf.text(R, ry + 16, docTitle.toUpperCase(), { size: 15, bold: true, color: INK, align: 'right' });
    ry += 26;
    for (const [k, v] of meta) {
      pdf.text(R - 130, ry + 9, k, { size: 9, color: SUB, align: 'right' });
      pdf.text(R, ry + 9, v, { size: 9, bold: true, color: INK, align: 'right' });
      ry += 13;
    }
    if (status) {
      const w = pdf.widthOf(status.text, 9, true) + 16;
      pdf.rect(R - w, ry + 2, w, 16, { fill: status.color });
      pdf.text(R - w / 2, ry + 13.5, status.text, { size: 9, bold: true, color: '#ffffff', align: 'center' });
      ry += 22;
    }
    y = Math.max(y, ry) + 10;
    pdf.line(M, y, R, y, { color: RULE, width: 1 });
    y += 14;

    // Bill to | details
    const colW = (R - M - 20) / 2;
    const leftX = M;
    const rightX = M + colW + 20;
    const start = y;
    pdf.text(leftX, y + 8, billTo.title.toUpperCase(), { size: 8, bold: true, color: SUB });
    pdf.text(rightX, y + 8, details.title.toUpperCase(), { size: 8, bold: true, color: SUB });
    let ly = y + 14;
    for (const [i, ln] of billTo.lines.filter(Boolean).entries()) {
      for (const w of pdf.wrap(ln, colW, i === 0 ? 10 : 9, i === 0)) { pdf.text(leftX, ly + 10, w, { size: i === 0 ? 10 : 9, bold: i === 0, color: i === 0 ? INK : SUB }); ly += i === 0 ? 14 : 12; }
    }
    let dy = y + 14;
    for (const [k, v] of details.rows.filter((r) => r && r[1] !== '' && r[1] !== null && r[1] !== undefined)) {
      pdf.text(rightX, dy + 10, k, { size: 9, color: SUB });
      for (const w of pdf.wrap(String(v), colW - 95, 9, true)) { pdf.text(rightX + 95, dy + 10, w, { size: 9, bold: true, color: INK }); dy += 12; }
    }
    y = Math.max(ly, dy, start + 30) + 12;

    // Tables
    const table = ({ title, cols, rows, foot }) => {
      if (!rows.length) return;
      const total = cols.reduce((t, c) => t + c.w, 0);
      const scale = (R - M) / total;
      const xs = [];
      let x = M;
      for (const c of cols) { xs.push(x); x += c.w * scale; }
      const head = () => {
        pdf.rect(M, y, R - M, 18, { fill: BAND });
        cols.forEach((c, i) => {
          const cw = c.w * scale;
          pdf.text(c.align === 'right' ? xs[i] + cw - 6 : xs[i] + 6, y + 12.5, c.label, { size: 8, bold: true, color: SUB, align: c.align === 'right' ? 'right' : 'left' });
        });
        y += 18;
      };
      need(18 + 22 + 18);
      if (title) { pdf.text(M, y + 10, title, { size: 10.5, bold: true, color: INK }); y += 18; }
      head();
      for (const r of rows) {
        const cells = cols.map((c, i) => {
          const v = r[i];
          const main = Array.isArray(v) ? v[0] : v;
          const sub = Array.isArray(v) ? v.slice(1).flat().filter(Boolean) : [];
          const cw = c.w * scale - 12;
          return { main: pdf.wrap(String(main ?? ''), cw, 9, Boolean(c.bold)), sub: sub.flatMap((t) => pdf.wrap(String(t), cw, 8)) };
        });
        const h = Math.max(...cells.map((c) => c.main.length * 12 + c.sub.length * 10.5)) + 8;
        if (y + h > bottom) { newPage(); head(); }
        cells.forEach((c, i) => {
          const col = cols[i];
          const cw = col.w * scale;
          const tx = col.align === 'right' ? xs[i] + cw - 6 : xs[i] + 6;
          let cy = y + 4;
          for (const ln of c.main) { pdf.text(tx, cy + 9, ln, { size: 9, bold: Boolean(col.bold), color: INK, align: col.align === 'right' ? 'right' : 'left' }); cy += 12; }
          for (const ln of c.sub) { pdf.text(tx, cy + 8, ln, { size: 8, color: SUB, align: col.align === 'right' ? 'right' : 'left' }); cy += 10.5; }
        });
        y += h;
        pdf.line(M, y, R, y, { color: RULE });
      }
      if (foot) {
        need(18);
        pdf.text(R - 6, y + 13, foot, { size: 9, bold: true, color: INK, align: 'right' });
        y += 18;
      }
      y += 14;
    };

    for (const sec of sections.filter(Boolean)) {
      table(sec);
      if (sec.totals) {
        // Totals box on the right, just under the items.
        const boxW = 250;
        const bx = R - boxW;
        need(sec.totals.length * 15 + 8);
        for (const t of sec.totals) {
          if (t.rule) { pdf.line(bx, y, R, y, { color: RULE, width: 0.8 }); y += 4; }
          if (t.strong) pdf.rect(bx, y, boxW, 18, { fill: BAND });
          pdf.text(bx + 6, y + 12, t.label, { size: t.strong ? 10 : 9, bold: Boolean(t.strong), color: t.strong ? INK : SUB });
          pdf.text(R - 6, y + 12, t.value, { size: t.strong ? 10 : 9, bold: Boolean(t.strong || t.bold), color: INK, align: 'right' });
          y += t.strong ? 20 : 15;
        }
        y += 12;
      }
    }

    // Notes, terms
    for (const n of (notes || []).filter(Boolean)) {
      need(26);
      if (n.title) { pdf.text(M, y + 10, n.title, { size: 9.5, bold: true, color: INK }); y += 15; }
      para(M, n.text, { size: 8.5, color: SUB, lh: 11 });
      y += 8;
    }
    if (s.terms) { need(26); pdf.text(M, y + 10, 'Terms', { size: 9.5, bold: true, color: INK }); y += 15; para(M, s.terms, { size: 8.5, lh: 11 }); y += 8; }

    // Footer on every page
    const n = pdf.pageCount;
    for (let i = 0; i < n; i += 1) {
      pdf.setPage(i);
      pdf.line(M, H - 52, R, H - 52, { color: RULE });
      if (s.footer) pdf.text(M, H - 38, s.footer, { size: 8.5, color: SUB });
      pdf.text(M, H - 26, 'This is a computer-generated invoice and needs no signature.', { size: 7.5, color: '#6b7280' });
      pdf.text(R, H - 38, `${inv.number}`, { size: 8, color: SUB, align: 'right' });
      pdf.text(R, H - 26, `Page ${i + 1} of ${n}`, { size: 7.5, color: '#6b7280', align: 'right' });
    }
    return pdf.toBuffer();
  }

  const STATUS_BADGE = {
    paid: { text: 'PAID', color: '#067647' },
    part: { text: 'PART PAID', color: '#b54708' },
    unpaid: { text: 'PAYMENT DUE', color: '#b42318' },
    cancelled: { text: 'CANCELLED', color: '#475467' },
    refunded: { text: 'REFUNDED', color: '#475467' },
  };
  const badgeFor = ({ cancelled, refundedAll, paid, total }) => (refundedAll ? STATUS_BADGE.refunded : cancelled ? STATUS_BADGE.cancelled : paid >= total && total > 0 ? STATUS_BADGE.paid : paid > 0 ? STATUS_BADGE.part : STATUS_BADGE.unpaid);
  const fileName = (inv, ref) => `Invoice-${String(inv.number).replace(/[^A-Za-z0-9-]+/g, '-')}-${String(ref || '').replace(/[^A-Za-z0-9-]+/g, '')}.pdf`.replace(/-+/g, '-');

  /** Tax rows (CGST + SGST / IGST / GST) for a package order. */
  function packageTaxRows(tax, taxable, billingState, label) {
    if (!tax) return [];
    const s = settings();
    const rate = taxable > 0 ? Math.round((tax / taxable) * 10_000) / 100 : null;
    const pct = (r) => (r === null ? '' : ` @ ${Number(r.toFixed(2))}%`);
    if (s.state && intraState(s.state, billingState)) {
      const c = Math.round(tax / 2);
      return [{ label: `C${label}${pct(rate === null ? null : rate / 2)}`, value: c }, { label: `S${label}${pct(rate === null ? null : rate / 2)}`, value: tax - c }];
    }
    if (s.state) return [{ label: `I${label}${pct(rate)}`, value: tax }];
    return [{ label: `${label}${pct(rate)}`, value: tax }];
  }

  // ── package order ─────────────────────────────────────────────────────────────
  async function canInvoiceOrder(order) {
    if (!settings('packages').enabled) return { ok: false, message: 'Invoices are switched off.' };
    if (PACKAGE_INVOICE_STATUSES.includes(order.status)) return { ok: true };
    if (order.status === 'cancelled' && toMinor(order.amountPaid || 0) > 0) return { ok: true };
    if (order.status === 'cancelled' && !order.schedule && order.paidAt) return { ok: true };
    return { ok: false, message: 'An invoice is available once the booking is confirmed.' };
  }

  async function packageInvoice(order, { count = true, by = null } = {}) {
    const can = await canInvoiceOrder(order);
    if (!can.ok) throw new HttpError(409, can.message);
    const inv = await ensure('package', order, { customerId: order.customerId || null, area: 'packages', by });
    const po = await wc.publicOrder(order, { withNotes: false });
    const cur = order.currency || 'INR';
    const tx = wc.taxSettings();
    const taxLabel = po.taxLabel || tx.label || 'GST';
    const tcsLabel = po.tcsLabel || tx.tcs?.label || 'TCS';
    const total = toMinor(order.total);
    const paid = order.schedule ? toMinor(order.amountPaid || 0) : (['processing', 'completed', 'refunded'].includes(order.status) || order.paidAt ? total : toMinor(order.amountPaid || 0));
    const refunded = toMinor(order.refundedTotal || 0);
    const tax = toMinor(order.taxTotal || 0);
    const tcs = toMinor(order.tcsTotal || 0);
    const b = order.billing || {};
    const typeLabel = { 'group-package': 'Group package', 'personal-package': 'Personal package' };

    const items = (po.items || []).map((it) => [
      [it.name, [typeLabel[it.type] || '', it.travelDate ? `Travel ${day(it.travelDate)}` : '', it.sku ? `SKU ${it.sku}` : ''].filter(Boolean).join(' · ')],
      String(it.quantity),
      amt(splitPrice(toMinor(it.unitPrice), rateOf(toMinor(it.total) - toMinor(it.tax) - toMinor(it.tcs || 0), toMinor(it.tax)), order.pricesIncludeTax).price, cur), // price per person before GST
      amt(toMinor(it.total) - toMinor(it.tax) - toMinor(it.tcs || 0), cur), // taxable value (after discount, before GST)
      amt(toMinor(it.tax), cur),
      amt(toMinor(it.total) - toMinor(it.tcs || 0), cur), // TCS is shown in the totals
    ]);
    // Subtotal − Discount = Taxable value; + GST + TCS = Total (prices that include GST: shown before GST).
    const sh = wc.shownOrderTotals(order);
    const taxable = sh.subtotal - sh.discount;
    const bt = sh.taxIncluded ? ` (before ${taxLabel})` : '';
    const totals = [
      { label: `Subtotal${bt}`, value: amt(sh.subtotal, cur) },
      ...(sh.discount ? [{ label: `Discount${(po.coupons || []).length ? ` (${po.coupons.map((c) => String(c.code || c).toUpperCase()).join(', ')})` : ''}`, value: `-${amt(sh.discount, cur)}` }] : []),
      { label: 'Taxable value', value: amt(taxable, cur), rule: true },
      ...packageTaxRows(tax, taxable, b.state, taxLabel).map((r) => ({ label: r.label, value: amt(r.value, cur) })),
      ...(tcs ? [{ label: tcsLabel, value: amt(tcs, cur) }] : []),
      { label: 'Total', value: amt(total, cur), strong: true },
      { label: 'Paid', value: amt(paid, cur) },
      ...(refunded ? [{ label: 'Refunded', value: `-${amt(refunded, cur)}` }] : []),
      ...(['cancelled', 'refunded'].includes(order.status) ? [] : [{ label: 'Balance due', value: amt(Math.max(0, total - paid), cur), bold: true }]),
    ];

    const sections = [{ title: 'Booking', cols: [{ label: 'Description', w: 196 }, { label: 'Qty', w: 30, align: 'right' }, { label: `Price excl. ${taxLabel}`, w: 80, align: 'right' }, { label: 'Taxable value', w: 84, align: 'right' }, { label: taxLabel, w: 68, align: 'right' }, { label: 'Amount', w: 86, align: 'right', bold: true }], rows: items, totals }];

    // Installment schedule (Package → Installments)
    const ps = po.payments;
    if (ps && Array.isArray(ps.installments) && ps.installments.length) {
      const ST = { paid: 'Paid', part: 'Part paid', due: 'Due now', overdue: 'Overdue', upcoming: 'Upcoming' };
      sections.push({
        title: 'Payment schedule (installments)',
        cols: [{ label: '#', w: 24 }, { label: 'Installment', w: 220 }, { label: 'Due date', w: 80 }, { label: 'Amount', w: 80, align: 'right' }, { label: 'Paid', w: 80, align: 'right' }, { label: 'Status', w: 64 }],
        rows: ps.installments.map((x) => [String(x.no), x.label, day(x.dueDate), amt(toMinor(x.amount), cur), amt(toMinor(x.paid), cur), ['cancelled', 'refunded'].includes(order.status) && x.status !== 'paid' ? 'Cancelled' : ST[x.status] || x.status]),
      });
    }
    // Payments received
    const rows = (await ctx.payments.list(order.id)).filter((p) => p.status === 'paid');
    const payRows = rows.map((p) => [day(p.paidAt || p.createdAt), { razorpay: 'Online (Razorpay)', cash: 'Cash at office', wallet: 'Wallet', bacs: 'Bank transfer' }[p.method] || p.method, p.receiptNo || '—', p.transactionId || '—', amt(toMinor(p.amount), cur)]);
    if (!payRows.length && paid > 0) payRows.push([day(order.paidAt || order.updatedAt), order.paymentMethodTitle || order.paymentMethod || '—', '—', order.transactionId || '—', amt(paid, cur)]);
    if (payRows.length) sections.push({ title: 'Payments received', cols: [{ label: 'Date', w: 76 }, { label: 'Method', w: 130 }, { label: 'Receipt no.', w: 90 }, { label: 'Transaction / reference', w: 160 }, { label: 'Amount', w: 92, align: 'right' }], rows: payRows, foot: `Total paid ${amt(paid, cur)}` });
    const refRows = (order.refunds || []).map((r) => [day(r.at), r.toWallet ? 'To wallet' : r.gatewayRefundId ? 'Razorpay' : 'Manual', r.gatewayRefundId || r.walletTxnId || '—', r.reason || '—', amt(toMinor(r.amount), cur)]);
    if (refRows.length) sections.push({ title: 'Refunds', cols: [{ label: 'Date', w: 76 }, { label: 'Refunded to', w: 90 }, { label: 'Reference', w: 110 }, { label: 'Reason', w: 180 }, { label: 'Amount', w: 92, align: 'right' }], rows: refRows });

    const travellers = (order.travellers || []).map((t) => t?.name || [t?.firstName, t?.lastName].filter(Boolean).join(' ')).filter(Boolean);
    const buf = layout({
      inv, docTitle: settings('packages').title,
      status: badgeFor({ cancelled: order.status === 'cancelled', refundedAll: order.status === 'refunded' || (refunded > 0 && refunded >= paid), paid, total }),
      meta: [['Invoice no.', inv.number], ['Invoice date', day(inv.issuedAt)], ['Booking no.', order.number], ['Booking date', day(order.createdAt)]],
      billTo: { title: 'Bill to', lines: [[b.firstName, b.lastName].filter(Boolean).join(' ') || order.customerName, b.company, [b.address1, b.address2].filter(Boolean).join(', '), [b.city, b.state, b.postcode].filter(Boolean).join(', '), b.country && b.country !== 'IN' ? b.country : '', [order.customerPhone || b.phone, order.customerEmail || b.email].filter(Boolean).join(' · '), b.gstin ? `GSTIN: ${b.gstin}` : ''] },
      details: { title: 'Trip', rows: [['Travel date', day(order.travelDate || po.items?.[0]?.travelDate)], ['Payment plan', order.schedule ? `Installments (${order.schedule.length})` : 'Full payment'], ['Payment method', order.paymentMethodTitle || ''], ['Status', po.statusLabel || order.status], ['Travellers', travellers.length ? travellers.join(', ') : ''], ['Place of supply', b.state || '']] },
      sections,
      notes: [
        order.pricesIncludeTax ? { text: `Prices include ${taxLabel}.${tcs ? ` ${tcsLabel} is collected on international packages as the law requires and can be claimed against your income tax.` : ''}` } : null,
        ps && ps.balance > 0 && !['cancelled', 'refunded'].includes(order.status) ? { title: 'Next payment', text: ps.next ? `${ps.next.label}: ${amt(toMinor(ps.next.amount), cur)} by ${day(ps.next.dueDate)}.${ps.dueNow > 0 ? ` ${amt(toMinor(ps.dueNow), cur)} is due now.` : ''}` : `${amt(toMinor(ps.balance), cur)} is still to pay.` } : null,
      ],
    });
    if (count) await counted(inv);
    return { invoice: inv, pdf: buf, fileName: fileName(inv, order.number) };
  }

  // ── hotel booking ─────────────────────────────────────────────────────────────
  function canInvoiceBooking(b, area = 'hotels') {
    if (!settings(area).enabled) return { ok: false, message: 'Invoices are switched off.' };
    if (HOTEL_INVOICE_STATUSES.includes(b.status)) return { ok: true };
    if (b.status === 'cancelled' && toMinor(b.amountPaid || 0) > 0) return { ok: true };
    return { ok: false, message: 'An invoice is available once the booking is confirmed.' };
  }

  /** rooms: HotelBookingRoom rows; hotel: { name, address, state } (optional). */
  async function hotelInvoice(b, { rooms = [], hotel = null, count = true, area = 'hotels', by = null } = {}) {
    const can = canInvoiceBooking(b, area);
    if (!can.ok) throw new HttpError(409, can.message);
    const inv = await ensure('hotel', b, { customerId: b.customerId || null, area, by });
    if (!inv.area) await inv.update({ area }).catch(() => {});
    const HV = (inv.area || area) === 'homestays';
    const cur = b.currency || 'INR';
    const taxLabel = wc.taxSettings().label || 'GST';
    const MEAL = { EP: 'Room only', CP: 'Breakfast', MAP: 'Breakfast + 1 meal', AP: 'All meals' };
    const total = toMinor(b.total);
    const paid = toMinor(b.amountPaid || 0);
    const refunded = toMinor(b.refundedTotal || 0);
    const tax = toMinor(b.taxTotal || 0);
    const discount = toMinor(b.discountTotal || 0);
    const nightsTxt = (n) => `${n} night${n === 1 ? '' : 's'}`;
    const inclHotel = presentTotals({ subtotal: toMinor(b.subtotal), discount, tax, total }).taxIncluded > 0; // prices entered with GST inside
    const roomRows = rooms.map((r) => {
      const n = Math.max(1, Math.round((new Date(`${r.checkOut}T00:00:00Z`) - new Date(`${r.checkIn}T00:00:00Z`)) / 86_400_000));
      return [
        [`${r.roomTypeName || 'Room'}${r.ratePlanName ? ` · ${r.ratePlanName}` : ''}`, [`${day(r.checkIn)} – ${day(r.checkOut)} · ${nightsTxt(n)}`, `${r.adults} adult${r.adults === 1 ? '' : 's'}${r.children ? `, ${r.children} child${r.children === 1 ? '' : 'ren'}` : ''}${r.mealPlan ? ` · ${MEAL[r.mealPlan] || r.mealPlan} (${r.mealPlan})` : ''}`, r.offerName ? `Offer: ${r.offerName}` : '', r.roomNumber ? `Room ${r.roomNumber}` : ''].filter(Boolean)],
        String(n),
        amt(splitPrice(toMinor(r.subtotal), rateOf(toMinor(r.total) - toMinor(r.tax), toMinor(r.tax)), inclHotel).price, cur), // room price before GST
        amt(toMinor(r.total) - toMinor(r.tax), cur), // taxable value (after discount, before GST)
        amt(toMinor(r.tax), cur),
        amt(toMinor(r.total), cur),
      ];
    });
    const extraRows = (b.extras || []).map((x) => [[x.name, [x.qty > 1 ? `Qty ${x.qty}` : '', x.units && x.units !== x.qty ? `${x.units} units` : ''].filter(Boolean).join(' · ')], String(x.qty || 1), amt(Math.round(Number(x.total || 0) * 100) - Math.round(Number(x.tax || 0) * 100), cur), amt(Math.round(Number(x.total || 0) * 100) - Math.round(Number(x.tax || 0) * 100), cur), amt(Math.round(Number(x.tax || 0) * 100), cur), amt(Math.round(Number(x.total || 0) * 100), cur)]);
    const taxRows = (b.taxLines || []).filter((t) => Number(t.amount)).map((t) => ({ label: `${taxLabel} @ ${Number(t.rate)}%`, value: amt(Math.round(Number(t.amount) * 100), cur) }));
    if (!taxRows.length && tax) taxRows.push({ label: taxLabel, value: amt(tax, cur) });
    const cancelled = b.status === 'cancelled';
    const fee = toMinor(b.cancellationFee || 0);
    // Subtotal − Discount = Taxable value; + GST = Total (prices that include GST: shown before GST).
    const sh = presentTotals({ subtotal: toMinor(b.subtotal), discount, tax, total });
    const bt = sh.taxIncluded ? ` (before ${taxLabel})` : '';
    const totals = [
      { label: `Subtotal${bt}`, value: amt(sh.subtotal, cur) },
      ...(sh.discount ? [{ label: `Discount${b.couponCode ? ` (${String(b.couponCode).toUpperCase()})` : ''}`, value: `-${amt(sh.discount, cur)}` }] : []),
      { label: 'Taxable value', value: amt(sh.subtotal - sh.discount, cur), rule: true },
      ...taxRows,
      { label: 'Total', value: amt(total, cur), strong: true },
      { label: 'Paid', value: amt(paid, cur) },
      ...(refunded ? [{ label: 'Refunded', value: `-${amt(refunded, cur)}` }] : []),
      ...(cancelled && fee ? [{ label: 'Cancellation charge', value: amt(fee, cur) }] : []),
      ...(cancelled ? [] : [{ label: 'Balance due', value: amt(Math.max(0, total - paid), cur), bold: true }]),
    ];
    const sections = [{ title: 'Stay', cols: [{ label: 'Room / package', w: 196 }, { label: 'Nights', w: 36, align: 'right' }, { label: `Price excl. ${taxLabel}`, w: 80, align: 'right' }, { label: 'Taxable value', w: 84, align: 'right' }, { label: taxLabel, w: 68, align: 'right' }, { label: 'Amount', w: 86, align: 'right', bold: true }], rows: [...roomRows, ...extraRows], totals }];
    const payRows = (b.payments || []).map((p) => [day(p.at), p.title || p.method, p.ref || '—', amt(Math.round(Number(p.amount) * 100), cur)]);
    if (payRows.length) sections.push({ title: 'Payments received', cols: [{ label: 'Date', w: 90 }, { label: 'Method', w: 150 }, { label: 'Transaction / reference', w: 190 }, { label: 'Amount', w: 100, align: 'right' }], rows: payRows, foot: `Total paid ${amt(paid, cur)}` });
    const refRows = (b.refunds || []).map((r) => [day(r.at), r.toWallet ? 'To wallet' : r.gatewayRefundId ? 'Razorpay' : 'Manual', r.gatewayRefundId || r.walletTxnId || '—', r.reason || '—', amt(Math.round(Number(r.amount) * 100), cur)]);
    if (refRows.length) sections.push({ title: 'Refunds', cols: [{ label: 'Date', w: 76 }, { label: 'Refunded to', w: 90 }, { label: 'Reference', w: 110 }, { label: 'Reason', w: 180 }, { label: 'Amount', w: 92, align: 'right' }], rows: refRows });

    const due = Math.max(0, total - paid);
    const STATUS = { confirmed: 'Confirmed', checked_in: 'Checked in', checked_out: 'Checked out', no_show: 'No-show', cancelled: 'Cancelled', pending: 'Pending' };
    const buf = layout({
      inv, docTitle: settings(inv.area || area).title,
      status: badgeFor({ cancelled, refundedAll: refunded > 0 && refunded >= paid, paid, total }),
      meta: [['Invoice no.', inv.number], ['Invoice date', day(inv.issuedAt)], ['Booking no.', b.number], ['Booking date', day(b.createdAt)]],
      billTo: { title: 'Guest', lines: [b.customerName, [b.customerPhone, b.customerEmail].filter(Boolean).join(' · ')] },
      details: { title: 'Stay', rows: [[HV ? 'Homestay / villa' : 'Hotel', hotel?.name || b.hotelName], ['Address', hotel?.address || ''], ['Check-in', day(b.checkIn)], ['Check-out', day(b.checkOut)], ['Nights', String(b.nights)], ['Rooms', String(b.roomsCount)], ['Guests', `${b.adults} adult${b.adults === 1 ? '' : 's'}${b.children ? `, ${b.children} child${b.children === 1 ? '' : 'ren'}` : ''}`], ['Status', STATUS[b.status] || b.status], ['Payment', b.paymentMethodTitle || '']] },
      sections,
      notes: [
        !cancelled && due > 0 ? { title: 'Balance', text: `${amt(due, cur)} is still to pay — online from your booking page${b.paymentMethod === 'pay_at_hotel' ? ` or at the ${HV ? 'homestay' : 'hotel'}` : ''}.` } : null,
        b.policy?.text ? { title: 'Cancellation policy', text: b.policy.text } : null,
      ],
    });
    if (count) await counted(inv);
    return { invoice: inv, pdf: buf, fileName: fileName(inv, b.number) };
  }

  /** For API responses: can the customer download an invoice, its number (once made) and where. */
  async function info(kind, source, url, area = null) {
    const sec = area || kindArea(kind);
    const can = kind === 'hotel' ? canInvoiceBooking(source, sec) : await canInvoiceOrder(source);
    const inv = await find(kind, source.id).catch(() => null);
    const open = can.ok && settings(sec).customerCanDownload !== false;
    return { available: open, number: inv?.number || null, issuedAt: inv?.issuedAt || null, url: open ? url : null };
  }

  /** Admin list: area, search (invoice no., booking no., customer), financial year, issued from / to, only these sources. */
  async function list({ kind = null, area = null, q = '', fy = '', from = '', to = '', sourceIds = null, page = 1, perPage = 50, all = false } = {}) {
    const { Op } = await import('sequelize');
    const where = {};
    if (kind) where.kind = kind;
    if (area) where[Op.and] = [area === 'packages' ? { [Op.or]: [{ area }, { area: null, kind: 'package' }] } : area === 'hotels' ? { [Op.or]: [{ area }, { area: null, kind: 'hotel' }] } : { area }];
    if (q) where[Op.or] = [{ number: { [Op.like]: `%${q}%` } }, { sourceNumber: { [Op.like]: `%${q}%` } }, { customerName: { [Op.like]: `%${q}%` } }];
    if (fy) where.fy = fy;
    if (from || to) where.issuedAt = { ...(from ? { [Op.gte]: new Date(`${from}T00:00:00+05:30`) } : {}), ...(to ? { [Op.lte]: new Date(`${to}T23:59:59+05:30`) } : {}) };
    if (Array.isArray(sourceIds)) where.sourceId = { [Op.in]: sourceIds.length ? sourceIds : [0] };
    return WcInvoice.findAndCountAll({ where, order: [['id', 'DESC']], ...(all ? {} : { limit: perPage, offset: (Math.max(1, page) - 1) * perPage }) });
  }

  return { settings, readSettings, readAreaSettings, prefixTakenBy, ensure, find, packageInvoice, hotelInvoice, canInvoiceOrder, canInvoiceBooking, info, list, financialYear };
}

/** Send a PDF (inline = open in the browser tab; else download). */
export function sendPdf(res, { pdf, fileName: name }, { inline = false } = {}) {
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Length': String(pdf.length),
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  return res.end(pdf);
}
