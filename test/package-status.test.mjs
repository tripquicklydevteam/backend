/** WooCommerce → Packages: the booking status says the real reason. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packageStatus } from '../app/plugins/woocommerce/packageStatus.js';

const d = (date, more = {}) => ({ date, bookable: true, soldOut: false, bookingClosed: false, seatsLeft: 10, ...more });
const closed = { bookable: false, bookingClosed: true };
const full = { bookable: false, soldOut: true, seatsLeft: 0 };
const group = (fixedDates, meta = {}, entryStatus = 'published', price = 100) => packageStatus({ info: { price, fixedDates, travelDate: { closesDaysBefore: 30 } }, meta, entryStatus });

test('group package: each reason has its own status', () => {
  assert.equal(group([]).key, 'no-dates');
  const past = group([], { travelDates: [{ date: '2026-11-02' }, { date: '2026-10-01' }] });
  assert.equal(past.key, 'dates-passed');
  assert.match(past.why, /All 2 travel dates have passed \(last: 2 Nov 2026\)/);
  const c = group([d('2027-01-02', closed), d('2027-01-05', full)]);
  assert.equal(c.key, 'booking-closed');
  assert.match(c.why, /closes 30 days before travel; the travel date 2 Jan 2027 is too close\. 1 other date sold out/);
  assert.equal(group([d('2027-01-02', full)]).key, 'sold-out');
  assert.equal(group([d('2027-01-02', { ...closed, ...full })]).key, 'sold-out');
  assert.match(group([d('2027-02-02', { ...full, seatsLeft: 1 })]).why, /fewer than the minimum/);
  const o = group([d('2027-01-02', closed), d('2027-02-05')]);
  assert.equal(o.key, 'open');
  assert.match(o.why, /1 of 2 upcoming travel dates open online \(next: 5 Feb 2027\)/);
});

test('not for sale, no price and unpublished', () => {
  assert.equal(group([d('2027-02-05')], { enabled: false }).key, 'not-for-sale');
  assert.equal(group([d('2027-02-05')], {}, 'published', null).key, 'no-price');
  assert.equal(group([d('2027-02-05')], {}, 'draft').key, 'unpublished');
  const x = group([], {}, 'draft');
  assert.equal(x.key, 'no-dates');
  assert.match(x.why, /also unpublished/);
});

test('personal package: any travel date', () => {
  const p = packageStatus({ info: { price: 100, fixedDates: null, travelDate: { earliest: '2026-12-26' } }, entryStatus: 'published' });
  assert.equal(p.key, 'open');
  assert.equal(p.why, 'Any travel date from 26 Dec 2026.');
});
