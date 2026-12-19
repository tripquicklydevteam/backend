/**
 * How totals are SHOWN (admin pages, forms, emails, invoices, API answers) so that they always add up:
 *
 *     Subtotal − Discount + GST + TCS = Total
 *
 * When prices include GST (packages by default; hotels when "Prices include GST" is on), the price the customer sees
 * already holds the GST. Showing that price as the subtotal and then the GST again on top looks like the GST was added
 * twice (₹43,999 + ₹2,095.19 ≠ ₹43,999). So the subtotal and the discount are shown BEFORE GST: ₹41,903.81 + ₹2,095.19
 * = ₹43,999.00.
 *
 * Nothing stored changes — orders and bookings keep the prices as charged (tax included); this only splits the GST out
 * of them for display, from the stored totals (so old orders show the same way). The GST inside the prices is
 * `subtotal − discount + tax + tcs − total`; it is taken out of the discount in proportion and the rest out of the
 * subtotal, so the identity holds to the paisa for any mix of included / added GST.
 *
 * All amounts are minor units (paise).
 */
export function presentTotals({ subtotal = 0, discount = 0, tax = 0, tcs = 0, total = 0 } = {}) {
  const s = Math.round(subtotal);
  const d = Math.round(discount);
  const t = Math.round(tax);
  const c = Math.round(tcs);
  const T = Math.round(total);
  const included = s - d + t + c - T; // GST that sits inside the prices
  if (included <= 0) {
    // GST added on top (or no GST): already Subtotal − Discount + GST + TCS = Total.
    return { subtotal: s, discount: d, tax: t, tcs: c, total: T, taxIncluded: 0, subtotalInclTax: s, discountInclTax: d };
  }
  const grossAfter = s - d; // what is charged for the items after the discount, GST inside
  const netAfter = grossAfter - included; // the same without GST (the taxable value)
  const discNet = grossAfter > 0 ? Math.round((d * netAfter) / grossAfter) : d;
  return { subtotal: netAfter + discNet, discount: discNet, tax: t, tcs: c, total: T, taxIncluded: included, subtotalInclTax: s, discountInclTax: d };
}

/** Share a discount shown before GST over several coupon lines (gross amounts, minor units) → net amounts. */
export function splitShown(parts, grossTotal, netTotal) {
  if (!parts.length || !grossTotal || grossTotal === netTotal) return parts.map((p) => Math.round(p));
  let left = netTotal;
  return parts.map((p, i) => {
    const v = i === parts.length - 1 ? left : Math.round((p * netTotal) / grossTotal);
    left -= v;
    return v;
  });
}

/** Without GST: an amount (minor units) and the GST inside it → the amount before GST. */
export const beforeTax = (amount, taxInside) => Math.round(amount) - Math.round(taxInside || 0);

/** presentTotals() for API answers, in ₹ (not paise). */
export function totalsJson(minor) {
  const p = presentTotals(minor);
  const r = (v) => Math.round(v) / 100;
  return { subtotal: r(p.subtotal), discount: r(p.discount), tax: r(p.tax), tcs: r(p.tcs), total: r(p.total), taxIncluded: r(p.taxIncluded), subtotalInclTax: r(p.subtotalInclTax), discountInclTax: r(p.discountInclTax) };
}

/**
 * One price split into the price before GST and the GST — "Price ₹41,903.81 + GST ₹2,095.19".
 * amount: the price as entered (minor units); rate: GST %; inclusive: the entered price already holds the GST.
 * → { price, tax, total } in minor units (price + tax = total).
 */
export function splitPrice(amount, rate, inclusive) {
  const a = Math.round(Number(amount) || 0);
  const r = (Number(rate) || 0) / 100;
  if (!r) return { price: a, tax: 0, total: a };
  if (inclusive) { const net = Math.round(a / (1 + r)); return { price: net, tax: a - net, total: a }; }
  const tax = Math.round(a * r);
  return { price: a, tax, total: a + tax };
}
/** splitPrice() in ₹ for API answers: { price, tax, total, taxRate }. null when there is no price. */
export function splitJson(amount, rate, inclusive) {
  if (amount === null || amount === undefined) return null;
  const s = splitPrice(amount, rate, inclusive);
  return { price: s.price / 100, tax: s.tax / 100, total: s.total / 100, taxRate: Number(rate) || 0 };
}
/**
 * The calculated sale fields of packages, hotels and homestays in API answers:
 *   percentageOfSales  20 (number: saving from the original price to the sale price, at most 2 decimals)
 *   salesPriceSplit    { price, tax, total, taxRate } of the sale price
 * Both null when not on sale. Amounts in minor units on the same basis (as entered). before = the price just before an
 * offer, used when a festival price lifts the sale price above the Regular price.
 */
export function saleFields(onSale, split, { regular = null, sale = null, before = null } = {}) {
  if (!onSale || !split) return { percentageOfSales: null, salesPriceSplit: null };
  const from = [regular, before].find((v) => v !== null && v !== undefined && sale !== null && v > sale);
  return { percentageOfSales: from ? Math.round(((from - sale) / from) * 10000) / 100 : null, salesPriceSplit: split };
}
/** The same sale (price and days) only once; entries for several travel dates keep the list of those dates. */
export function uniqueSales(list) {
  const seen = new Map();
  for (const x of list) {
    const k = [x.price, x.startDate, x.endDate, x.offer || ''].join('|');
    const had = seen.get(k);
    if (!had) seen.set(k, { ...x });
    else if (x.travelDates) had.travelDates = [...new Set([...(had.travelDates || []), ...x.travelDates])];
  }
  return [...seen.values()];
}
/** A line whose amount (after discount) and GST are known (minor units): rate worked out from them. */
export function rateOf(beforeTax, tax) {
  if (!(beforeTax > 0 && tax > 0)) return 0;
  const r = (tax / beforeTax) * 100;
  const gst = [0.25, 1, 3, 5, 6, 12, 18, 28, 40].find((c) => Math.abs(c - r) < 0.15); // paisa rounding on small amounts
  return gst ?? Math.round(r * 100) / 100;
}
/** "Price ₹41,903.81 + GST ₹2,095.19" (or just the price when there is no GST). fmt(minor) formats money. */
export function splitText(s, fmt, label = 'GST') {
  return s.tax ? `Price ${fmt(s.price)} + ${label} ${fmt(s.tax)}` : fmt(s.total);
}
