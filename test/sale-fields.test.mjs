/** Sale fields: packages, hotels and homestays answer onSale, activeSale, sales, percentageOfSales, salesPriceSplit the same way. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saleFields, uniqueSales, splitJson } from '../app/plugins/woocommerce/totals.js';
import { EXAMPLES } from '../app/plugins/api-endpoint-management/examples.js';

test('percentage and price split; null when not on sale', () => {
  assert.deepEqual(saleFields(false), { percentageOfSales: null, salesPriceSplit: null });
  assert.deepEqual(saleFields(true, splitJson(2000000, 5, true), { regular: 2950000, sale: 2000000 }), { percentageOfSales: 32.2, salesPriceSplit: { price: 19047.62, tax: 952.38, total: 20000, taxRate: 5 } });
  assert.deepEqual(saleFields(true, splitJson(760000, 18, false), { regular: 950000, sale: 760000 }), { percentageOfSales: 20, salesPriceSplit: { price: 7600, tax: 1368, total: 8968, taxRate: 18 } });
});

test('an offer on a raised festival price is measured from that price; never negative', () => {
  const split = splitJson(108000, 5, true);
  assert.equal(saleFields(true, split, { regular: 100000, sale: 108000, before: 120000 }).percentageOfSales, 10);
  assert.equal(saleFields(true, split, { regular: 100000, sale: 108000, before: 108000 }).percentageOfSales, null);
});

test('the same sale on several travel dates is listed once, with its dates', () => {
  const s = (price, date) => ({ price, startDate: '2026-12-01', endDate: '2026-12-31', status: 'running', travelDates: [date] });
  assert.deepEqual(uniqueSales([s(20000, '2027-01-02'), s(20000, '2027-01-30'), s(18000, '2027-01-30')]), [{ ...s(20000, '2027-01-02'), travelDates: ['2027-01-02', '2027-01-30'] }, s(18000, '2027-01-30')]);
});

test('documented examples: all fields everywhere, and they agree with each other', () => {
  for (const [k, pick] of [
    ['store.packages', (d) => d[0]], ['store.packages#personal-package', (d) => d[0]], ['store.package', (d) => d], ['store.package#personal-package', (d) => d],
    ['hotels.search', (d) => d[0]], ['hotels.search#homestay-villa', (d) => d[0]], ['hotels.detail', (d) => d], ['hotels.detail#homestay-villa', (d) => d],
    ['content.find#group-packages', (d) => d[0].pricing], ['content.find#personal-packages', (d) => d[0].pricing],
    ['content.find#hotel-properties', (d) => d[0].pricing], ['content.find#homestays-villas', (d) => d[0].pricing],
  ]) {
    const o = pick(EXAMPLES[k].data);
    for (const f of ['onSale', 'activeSale', 'sales', 'percentageOfSales', 'salesPriceSplit']) assert.ok(Object.hasOwn(o, f), `${k}: ${f}`);
    if (o.onSale) assert.ok(o.activeSale && o.sales.length && o.percentageOfSales > 0 && o.salesPriceSplit.total > 0, k);
    else assert.deepEqual([o.activeSale, o.percentageOfSales, o.salesPriceSplit], [null, null, null], k);
  }
});
