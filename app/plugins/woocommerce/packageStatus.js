/**
 * Booking status of a package for the admin (WooCommerce → Packages): a label, why, and what to do.
 * The first reason that stops online booking wins: not for sale → no price → travel dates → unpublished → open.
 */
const fmt = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * info = wc.packageInfo(…) · meta = its Package data · entryStatus = 'published' | 'draft' | … (null: type without drafts)
 * → { key, label, tone: 'success' | 'info' | 'warning' | 'danger' | 'draft', why, fix }
 */
export function packageStatus({ info, meta = {}, entryStatus = null }) {
  const hidden = Boolean(entryStatus) && entryStatus !== 'published';
  const s = (key, label, tone, why, fix = null) => ({ key, label, tone, why: hidden && key !== 'unpublished' ? `${why} The package is also unpublished.` : why, fix });

  if (meta.enabled === false) return s('not-for-sale', 'Not for sale', 'draft', 'Selling is switched off for this package.', 'Switch it on in Package data.');
  if (info.price === null) return s('no-price', 'No price', 'danger', 'The Regular price is empty, so nobody can book it.', 'Set the Regular price in Package data.');

  const dates = info.fixedDates;
  const open = (dates || []).filter((d) => d.bookable);
  if (dates && !open.length) {
    const days = info.travelDate?.closesDaysBefore || 0;
    if (!dates.length) {
      const past = (meta.travelDates || []).map((t) => t.date).filter(Boolean).sort();
      return past.length
        ? s('dates-passed', 'Travel dates over', 'danger', `${past.length === 1 ? 'Its only travel date has' : `All ${past.length} travel dates have`} passed (last: ${fmt(past.at(-1))}).`, 'Add a new travel date in Package data.')
        : s('no-dates', 'No travel dates', 'danger', 'A Group Package is booked for a fixed travel date, and none has been added.', 'Add a travel date in Package data.');
    }
    const full = dates.filter((d) => d.soldOut);
    const closed = dates.filter((d) => d.bookingClosed && !d.soldOut);
    const few = full.some((d) => d.seatsLeft > 0) ? ' Some seats are left, but fewer than the minimum persons per booking.' : '';
    if (!closed.length) return s('sold-out', 'Sold out', 'danger', `${dates.length === 1 ? `The travel date ${fmt(dates[0].date)} is` : `All ${dates.length} upcoming travel dates are`} full.${few}`, 'Add seats or a new travel date in Package data.');
    const rule = `Online booking closes ${n(days, 'day')} before travel`;
    return s('booking-closed', 'Online booking closed', 'warning',
      `${rule}; ${closed.length === 1 ? `the travel date ${fmt(closed[0].date)} is` : `${closed.length} travel dates (next: ${fmt(closed[0].date)}) are`} too close.${full.length ? ` ${n(full.length, 'other date')} sold out.` : ''}`,
      'Your team can still book it from Orders → Add order. For online booking, add a later travel date.');
  }

  if (hidden) return s('unpublished', 'Unpublished', 'draft', 'Ready to book, but customers cannot see it yet.', 'Publish the package.');
  if (!dates) return s('open', 'Open for booking', 'success', `Any travel date from ${fmt(info.travelDate.earliest)}.`);
  return s('open', 'Open for booking', 'success', `${open.length} of ${n(dates.length, 'upcoming travel date')} open online (next: ${fmt(open[0].date)}).`);
}
