/* =========================================================
   My Trips (/my-trips) - needs js/account.js
   Two tabs: Holiday Package | Hotel. Cards are built from the booking data below.

   Holiday Package - part payments (Payment Policy, same as /tour-detail):
     1st Payment   at the time of booking   25%
     2nd Payment   60 days before journey   25%  (total 50%)
     3rd Payment   30 days before journey   25%  (total 75%)
     Final Payment  7 days before journey   25%  (full payment)
   Each paid part has "Download Invoice"; when fully paid, "Final Invoice" lists every payment with date + time.
   Hotel - no part payment: "Invoice" + "Cancel".

   FRONTEND ONLY - TODO (backend / React):
     GET /bookings?type=holiday|hotel        -> replace SAMPLE_HOLIDAY / SAMPLE_HOTEL
     POST /bookings/:id/pay { part }          -> payment gateway, then refresh
     GET /bookings/:id/invoice?part=n         -> real PDF invoice
     POST /bookings/:id/cancel                -> refund as TQ Coin
   ========================================================= */
$(function () {
  'use strict';
  var A = window.TQAccount,
      TODAY = new Date(new Date().toDateString());

  /* ---------- Sample data (shape the API should return) ---------- */
  var SAMPLE_HOLIDAY = [
    {
      id: 'TQP26111025', status: 'confirmed',
      name: 'Kashmir - Paradise on Earth', place: 'Srinagar, Gulmarg, Pahalgam', duration: '5 Nights / 6 Days',
      image: '/site/images/home-gt-kasmir.jpg',
      bookedOn: '2026-11-10T14:32:00', journey: '2027-03-20', guests: { adults: 2, children: 1 }, total: 96000,
      payments: [
        { paidOn: '2026-11-10T14:32:00', txn: 'TQTXN6110482', mode: 'UPI' },
        { paidOn: '2026-12-05T10:15:00', txn: 'TQTXN6120511', mode: 'Debit Card' },
        { paidOn: null }, { paidOn: null }
      ]
    },
    {
      id: 'TQP26090214', status: 'confirmed',
      name: 'Andaman Island Escape', place: 'Port Blair, Havelock, Neil Island', duration: '6 Nights / 7 Days',
      image: '/site/images/home-gt-andaman.jpg',
      bookedOn: '2026-09-02T19:05:00', journey: '2027-01-08', guests: { adults: 2, children: 0 }, total: 112000,
      payments: [
        { paidOn: '2026-09-02T19:05:00', txn: 'TQTXN6090277', mode: 'Credit Card' },
        { paidOn: '2026-11-05T09:40:00', txn: 'TQTXN6110093', mode: 'UPI' },
        { paidOn: '2026-11-30T11:20:00', txn: 'TQTXN6113008', mode: 'UPI + 5,000 TQ Coin' },
        { paidOn: '2026-12-10T17:55:00', txn: 'TQTXN6121046', mode: 'Net Banking' }
      ]
    },
    {
      id: 'TQP26081012', status: 'completed',
      name: 'Goa Beach Holiday', place: 'North Goa, South Goa', duration: '3 Nights / 4 Days',
      image: '/site/images/home-gt-goa.jpg',
      bookedOn: '2026-08-10T12:05:00', journey: '2026-10-02', guests: { adults: 2, children: 0 }, total: 48000,
      payments: [
        { paidOn: '2026-08-10T12:05:00', txn: 'TQTXN6081054', mode: 'UPI + 200 TQ Coin' },
        { paidOn: '2026-08-10T12:05:00', txn: 'TQTXN6081054', mode: 'UPI' },
        { paidOn: '2026-09-01T08:30:00', txn: 'TQTXN6090103', mode: 'UPI' },
        { paidOn: '2026-09-24T21:10:00', txn: 'TQTXN6092488', mode: 'UPI' }
      ]
    }
  ];

  var SAMPLE_HOTEL = [
    {
      id: 'TQH26120508', status: 'confirmed',
      name: 'Hotel Mount View', place: 'Mall Road, Darjeeling', image: '/site/images/home-gt-mirik.jpg',
      bookedOn: '2026-12-05T16:20:00', checkIn: '2027-01-14', checkOut: '2027-01-17',
      guests: { adults: 2, children: 0 }, rooms: 1, roomType: 'Deluxe Room', amount: 10800,
      paidOn: '2026-12-05T16:20:00', txn: 'TQTXN6120588', mode: 'UPI'
    },
    {
      id: 'TQH26103117', status: 'cancelled', cancelledOn: '2026-11-02T16:45:00',
      name: 'Hotel Sea Breeze', place: 'Chakra Tirtha Road, Puri', image: '/site/images/explore-beach.jpg',
      bookedOn: '2026-10-31T13:10:00', checkIn: '2026-11-20', checkOut: '2026-11-23',
      guests: { adults: 2, children: 1 }, rooms: 1, roomType: 'Sea View Room', amount: 6800,
      paidOn: '2026-10-31T13:10:00', txn: 'TQTXN6103162', mode: 'Debit Card'
    }
  ];

  var PARTS = [
    { name: '1st Payment', note: 'At the time of booking', share: 0.25, daysBefore: null },
    { name: '2nd Payment', note: '60 days before journey', share: 0.25, daysBefore: 60 },
    { name: '3rd Payment', note: '30 days before journey', share: 0.25, daysBefore: 30 },
    { name: 'Final Payment', note: '7 days before journey', share: 0.25, daysBefore: 7 }
  ];

  /* ---------- Helpers ---------- */
  var esc = A.esc, inr = A.inr;
  function addDays(d, n) { var x = new Date(String(d) + 'T00:00:00'); x.setDate(x.getDate() + n); return x; }
  function nights(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5); }
  function guestText(g) {
    return g.adults + (g.adults === 1 ? ' Adult' : ' Adults') +
      (g.children ? ', ' + g.children + (g.children === 1 ? ' Child' : ' Children') : '');
  }
  function icon(name) { return '<svg class="ic" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
  function partAmount(b, i) {          // last part takes the rounding difference
    var each = Math.round(b.total * PARTS[i].share);
    return i === PARTS.length - 1 ? b.total - each * (PARTS.length - 1) : each;
  }
  function partDue(b, i) { return PARTS[i].daysBefore == null ? new Date(b.bookedOn) : addDays(b.journey, -PARTS[i].daysBefore); }
  function paidSoFar(b) { return b.payments.reduce(function (s, p, i) { return s + (p.paidOn ? partAmount(b, i) : 0); }, 0); }
  function nextPart(b) { for (var i = 0; i < b.payments.length; i++) { if (!b.payments[i].paidOn) { return i; } } return -1; }
  function isFullyPaid(b) { return nextPart(b) === -1; }

  /* =========================================================
     Holiday Package card
     ========================================================= */
  function holidayStatus(b) {
    if (b.status === 'cancelled') { return '<span class="badge badge-red">Cancelled</span>'; }
    if (b.status === 'completed') { return '<span class="badge badge-grey">Trip completed</span>'; }
    return isFullyPaid(b) ? '<span class="badge badge-green">' + icon('check') + 'Fully paid</span>'
                          : '<span class="badge badge-orange">Part paid</span>';
  }

  function paymentRows(b) {
    var next = nextPart(b), active = b.status === 'confirmed';
    return b.payments.map(function (p, i) {
      var due = partDue(b, i), when, action;
      if (p.paidOn) {
        when = '<span class="badge badge-green">' + icon('check') + 'Paid</span>' +
               '<small>' + A.dateTime(p.paidOn) + '</small>';
        action = '<button type="button" class="btn btn-outline btn-sm js-invoice" data-id="' + b.id + '" data-part="' + i + '">' +
                   icon('download') + 'Download Invoice</button>';
      } else if (!active) {
        when = '<span class="badge badge-grey">Not paid</span>';
        action = '';
      } else {
        var overdue = due < TODAY;
        when = (i === next
                 ? '<span class="badge ' + (overdue ? 'badge-red' : 'badge-orange') + '">' + (overdue ? 'Overdue' : 'Due') + '</span>'
                 : '<span class="badge badge-grey">Upcoming</span>') +
               '<small>Pay by ' + A.date(due) + '</small>';
        action = i === next
          ? '<button type="button" class="btn btn-primary btn-sm js-pay" data-id="' + b.id + '" data-part="' + i + '">' + icon('card') + 'Pay ' + inr(partAmount(b, i)) + '</button>'
          : '<button type="button" class="btn btn-sm" disabled title="Pay the ' + PARTS[next].name + ' first">' + icon('lock') + 'Pay ' + inr(partAmount(b, i)) + '</button>';
      }
      return '<tr>' +
        '<td class="pay-name">' + PARTS[i].name + '<small>' + PARTS[i].note + ' (' + Math.round(PARTS[i].share * 100) + '%)</small></td>' +
        '<td class="pay-amt">' + inr(partAmount(b, i)) + '</td>' +
        '<td class="pay-when">' + when + '</td>' +
        '<td>' + (p.txn ? '<span class="pay-via">' + esc(p.mode) + '</span>' : '') + '</td>' +
        '<td>' + action + '</td>' +
      '</tr>';
    }).join('');
  }

  function holidayCard(b) {
    var paid = paidSoFar(b), pct = Math.round(paid / b.total * 100),
        canCancel = b.status === 'confirmed' && new Date(b.journey + 'T00:00:00') > TODAY;
    return '<article class="booking-card' + (b.status === 'cancelled' ? ' is-cancelled' : '') + '" id="' + b.id + '">' +
      '<div class="booking-top">' +
        '<div class="booking-title"><img class="booking-thumb" src="' + b.image + '" alt="">' +
          '<div><h3>' + esc(b.name) + '</h3><p>' + esc(b.place) + ' &middot; ' + esc(b.duration) + '</p></div></div>' +
        holidayStatus(b) +
      '</div>' +
      '<div class="booking-info">' +
        '<div><small>Booking ID</small><strong>' + b.id + '</strong></div>' +
        '<div><small>Booking Date</small><strong>' + A.date(b.bookedOn) + '</strong></div>' +
        '<div><small>Journey Date</small><strong>' + A.date(b.journey) + '</strong></div>' +
        '<div><small>Guests</small><strong>' + guestText(b.guests) + '</strong></div>' +
        '<div><small>Total Amount</small><strong class="amount">' + inr(b.total) + '</strong></div>' +
      '</div>' +
      '<div class="pay-block">' +
        '<div class="pay-head"><h4>Part Payments</h4>' +
          '<div class="pay-progress"><div class="pay-progress-text"><span>Paid <strong>' + inr(paid) + '</strong> of ' + inr(b.total) + '</span><span>' + pct + '%</span></div>' +
          '<div class="pay-bar" role="progressbar" aria-label="Amount paid" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div></div>' +
        '</div>' +
        '<table class="pay-table"><thead><tr><th>Payment</th><th>Amount</th><th>Status</th><th>Paid via</th><th>Invoice / Pay</th></tr></thead>' +
        '<tbody>' + paymentRows(b) + '</tbody></table>' +
      '</div>' +
      (b.status === 'cancelled'
        ? '<p class="cancel-note">Cancelled on ' + A.dateTime(b.cancelledOn) + '. ' + inr(paid) + ' has been credited to your wallet as <a href="/tq-coin">' + A.num(paid) + ' TQ Coins</a>.</p>' : '') +
      '<div class="booking-actions">' +
        '<a class="policy-link" href="/tour-detail">View payment &amp; cancellation policy</a>' +
        (isFullyPaid(b) && b.status !== 'cancelled'
          ? '<button type="button" class="btn btn-primary js-invoice" data-id="' + b.id + '" data-part="final">' + icon('download') + 'Final Invoice</button>' : '') +
        (canCancel ? '<button type="button" class="btn btn-danger-outline js-cancel" data-id="' + b.id + '">' + icon('x') + 'Cancel Booking</button>' : '') +
      '</div>' +
    '</article>';
  }

  /* =========================================================
     Hotel card
     ========================================================= */
  function hotelCard(h) {
    var n = nights(h.checkIn, h.checkOut),
        canCancel = h.status === 'confirmed' && new Date(h.checkIn + 'T00:00:00') > TODAY,
        badge = h.status === 'cancelled' ? '<span class="badge badge-red">Cancelled</span>'
              : (new Date(h.checkOut + 'T00:00:00') < TODAY ? '<span class="badge badge-grey">Stay completed</span>'
              : '<span class="badge badge-green">' + icon('check') + 'Confirmed</span>');
    return '<article class="booking-card' + (h.status === 'cancelled' ? ' is-cancelled' : '') + '" id="' + h.id + '">' +
      '<div class="booking-top">' +
        '<div class="booking-title"><img class="booking-thumb" src="' + h.image + '" alt="">' +
          '<div><h3>' + esc(h.name) + '</h3><p>' + esc(h.place) + '</p></div></div>' + badge +
      '</div>' +
      '<div class="booking-info hotel-info">' +
        '<div><small>Booking ID</small><strong>' + h.id + '</strong></div>' +
        '<div><small>Check-in</small><strong>' + A.date(h.checkIn) + '</strong></div>' +
        '<div><small>Check-out</small><strong>' + A.date(h.checkOut) + '</strong></div>' +
        '<div><small>Guests</small><strong>' + guestText(h.guests) + '</strong></div>' +
        '<div><small>Room</small><strong>' + h.rooms + ' &times; ' + esc(h.roomType) + '</strong></div>' +
        '<div><small>Amount (' + n + (n === 1 ? ' night' : ' nights') + ')</small><strong class="amount">' + inr(h.amount) + '</strong></div>' +
      '</div>' +
      (h.status === 'cancelled'
        ? '<p class="cancel-note">Cancelled on ' + A.dateTime(h.cancelledOn) + '. ' + inr(h.amount) + ' has been credited to your wallet as <a href="/tq-coin">' + A.num(h.amount) + ' TQ Coins</a>.</p>' : '') +
      '<div class="booking-actions">' +
        '<span class="policy-link booked-on">Booked on ' + A.date(h.bookedOn) + '</span>' +
        '<button type="button" class="btn btn-outline js-hotel-invoice" data-id="' + h.id + '">' + icon('download') + 'Invoice</button>' +
        (canCancel ? '<button type="button" class="btn btn-danger-outline js-cancel-hotel" data-id="' + h.id + '">' + icon('x') + 'Cancel Booking</button>' : '') +
      '</div>' +
    '</article>';
  }

  /* ---------- Render ---------- */
  function emptyBox(type) {
    return '<div class="trips-empty"><h3>No ' + type + ' bookings yet</h3><p>When you book a ' + type + ', it will show here.</p>' +
      '<a class="btn btn-primary" href="' + (type === 'hotel' ? '/hotels' : '/home') + '">Explore ' + (type === 'hotel' ? 'Hotels' : 'Holiday Packages') + '</a></div>';
  }
  function render() {
    $('#panel-holiday').html(SAMPLE_HOLIDAY.length ? SAMPLE_HOLIDAY.map(holidayCard).join('') : emptyBox('holiday package'));
    $('#panel-hotel').html(SAMPLE_HOTEL.length ? SAMPLE_HOTEL.map(hotelCard).join('') : emptyBox('hotel'));
    $('[data-count="holiday"]').text(SAMPLE_HOLIDAY.length);
    $('[data-count="hotel"]').text(SAMPLE_HOTEL.length);
  }
  function find(list, id) { return $.grep(list, function (b) { return b.id === id; })[0]; }
  function refocus(selector) { var el = $(selector)[0]; if (el) { el.focus(); } }

  /* ---------- Invoices ---------- */
  function customer() {
    var p = A.getProfile(), name = (p.firstName + ' ' + p.lastName).trim();
    return (name ? esc(name) + '<br>' : '') + A.formatPhone(A.user.phone) + (p.email ? '<br>' + esc(p.email) : '');
  }
  function invoiceHead(no, dateValue) {
    return '<div class="inv-head"><div><img src="/site/images/logo.png" alt="Trip Quickly">' +
        '<p class="inv-co" style="text-align:left">Trip Quickly<br>+91 95471 42736 &middot; tripquickly12@gmail.com</p></div>' +
        '<div><h1>Tax Invoice</h1><p>Invoice No: <b>' + no + '</b><br>Date: ' + A.dateTime(dateValue) + '</p></div></div>';
  }
  var INV_FOOT = '<p class="inv-foot">This is a computer-generated invoice and does not need a signature.<br>' +
                 'Sample invoice - GST and company details will come from the booking system.</p>';

  function holidayInvoice(b, part) {
    var isFinal = part === 'final', rows = '', paid = 0,
        list = isFinal ? b.payments.map(function (p, i) { return i; }) : [Number(part)],
        lastPaid = b.payments[isFinal ? b.payments.length - 1 : Number(part)].paidOn;
    list.forEach(function (i) {
      var p = b.payments[i];
      paid += partAmount(b, i);
      rows += '<tr><td><b>' + PARTS[i].name + '</b><br><small>' + PARTS[i].note + '</small></td>' +
        '<td>' + A.dateTime(p.paidOn) + '<br><small>' + esc(p.mode) + ' &middot; ' + p.txn + '</small></td>' +
        '<td>' + inr(partAmount(b, i)) + '</td></tr>';
    });
    var totalPaid = isFinal ? b.total : b.payments.slice(0, Number(part) + 1).reduce(function (s, p, i) { return s + partAmount(b, i); }, 0),
        balance = b.total - totalPaid;
    return invoiceHead(b.id + (isFinal ? '-F' : '-' + (Number(part) + 1)), lastPaid) +
      '<div class="inv-grid">' +
        '<div><span>Billed to</span><b>' + customer() + '</b></div>' +
        '<div><span>Booking ID</span><b>' + b.id + '</b></div>' +
        '<div><span>Package</span><b>' + esc(b.name) + '</b></div>' +
        '<div><span>Booking date</span><b>' + A.date(b.bookedOn) + '</b></div>' +
        '<div><span>Journey date</span><b>' + A.date(b.journey) + '</b></div>' +
        '<div><span>Guests</span><b>' + guestText(b.guests) + '</b></div>' +
      '</div>' +
      '<table><thead><tr><th>Payment</th><th>Paid on</th><th>Amount</th></tr></thead><tbody>' + rows +
        (isFinal ? '' : '<tr><td colspan="2">Paid till now (incl. this payment)</td><td>' + inr(totalPaid) + '</td></tr>') +
        '<tr class="inv-total"><td colspan="2">' + (isFinal ? 'Total paid' : 'This payment') + '</td><td>' + inr(paid) + '</td></tr>' +
        (balance > 0 ? '<tr class="inv-due"><td colspan="2">Balance due</td><td>' + inr(balance) + '</td></tr>' : '') +
        '<tr><td colspan="2">Package total</td><td>' + inr(b.total) + '</td></tr>' +
      '</tbody></table>' +
      '<span class="inv-stamp' + (balance > 0 ? ' part' : '') + '">' + (balance > 0 ? 'PART PAID' : 'FULLY PAID') + '</span>' + INV_FOOT;
  }

  function hotelInvoice(h) {
    var n = nights(h.checkIn, h.checkOut);
    return invoiceHead(h.id + '-1', h.paidOn) +
      '<div class="inv-grid">' +
        '<div><span>Billed to</span><b>' + customer() + '</b></div>' +
        '<div><span>Booking ID</span><b>' + h.id + '</b></div>' +
        '<div><span>Hotel</span><b>' + esc(h.name) + '</b></div>' +
        '<div><span>Stay</span><b>' + A.date(h.checkIn) + ' - ' + A.date(h.checkOut) + '</b></div>' +
        '<div><span>Guests</span><b>' + guestText(h.guests) + '</b></div>' +
        '<div><span>Room</span><b>' + h.rooms + ' &times; ' + esc(h.roomType) + '</b></div>' +
      '</div>' +
      '<table><thead><tr><th>Description</th><th>Paid on</th><th>Amount</th></tr></thead><tbody>' +
        '<tr><td><b>' + esc(h.roomType) + '</b><br><small>' + h.rooms + ' room &times; ' + n + ' nights</small></td>' +
        '<td>' + A.dateTime(h.paidOn) + '<br><small>' + esc(h.mode) + ' &middot; ' + h.txn + '</small></td><td>' + inr(h.amount) + '</td></tr>' +
        '<tr class="inv-total"><td colspan="2">Total paid</td><td>' + inr(h.amount) + '</td></tr>' +
      '</tbody></table>' +
      (h.status === 'cancelled'
        ? '<span class="inv-stamp part">CANCELLED - ' + A.num(h.amount) + ' TQ COIN CREDITED</span>'
        : '<span class="inv-stamp">PAID</span>') + INV_FOOT;
  }

  /* ---------- Events ---------- */
  $(document).on('click', '.js-invoice', function () {
    var b = find(SAMPLE_HOLIDAY, $(this).data('id')), part = String($(this).data('part'));
    A.invoice((part === 'final' ? 'Final Invoice' : PARTS[part].name + ' Invoice') + ' - ' + b.id, holidayInvoice(b, part));
  });
  $(document).on('click', '.js-hotel-invoice', function () {
    var h = find(SAMPLE_HOTEL, $(this).data('id'));
    A.invoice('Invoice - ' + h.id, hotelInvoice(h));
  });

  // Pay the next part
  $(document).on('click', '.js-pay', function () {
    var b = find(SAMPLE_HOLIDAY, $(this).data('id')), i = Number($(this).data('part'));
    A.confirm({
      icon: 'question',
      title: 'Pay ' + PARTS[i].name + '?',
      text: '<strong>' + inr(partAmount(b, i)) + '</strong> for ' + esc(b.name) + ' (Booking ID ' + b.id + ').<br>You will be taken to the payment page.',
      yes: 'Pay ' + inr(partAmount(b, i)), no: 'Not now'
    }, function () {
      // TODO (backend): open the payment gateway; on success the API returns the payment
      b.payments[i] = { paidOn: new Date().toISOString(), txn: 'TQTXN' + String(Date.now()).slice(-7), mode: 'UPI' };
      render();
      A.toast(PARTS[i].name + ' of ' + inr(partAmount(b, i)) + ' received. Your invoice is ready.');
      refocus('#' + b.id + ' .js-invoice[data-part="' + i + '"]');
    });
  });

  // Cancel (holiday / hotel)
  function askCancel(item, paid, label, onDone) {
    A.confirm({
      icon: 'alert', danger: true,
      title: 'Are you sure you want to cancel this booking?',
      text: esc(label) + '<br>Booking ID <strong>' + item.id + '</strong><br><br>' +
            'The amount you paid (<strong>' + inr(paid) + '</strong>) will be credited to your wallet as TQ Coin, as per the cancellation policy.',
      yes: 'Yes, cancel', no: 'No, keep it'
    }, function () {
      // TODO (backend): POST /bookings/:id/cancel - the API sends the TQ Coin amount
      item.status = 'cancelled';
      item.cancelledOn = new Date().toISOString();
      onDone();
      render();
      A.toast('Booking ' + item.id + ' cancelled. ' + A.num(paid) + ' TQ Coins will be credited.');
      refocus('#' + item.id + ' .policy-link');
    });
  }
  $(document).on('click', '.js-cancel', function () {
    var b = find(SAMPLE_HOLIDAY, $(this).data('id'));
    askCancel(b, paidSoFar(b), b.name + ' - journey on ' + A.date(b.journey), function () {});
  });
  $(document).on('click', '.js-cancel-hotel', function () {
    var h = find(SAMPLE_HOTEL, $(this).data('id'));
    askCancel(h, h.amount, h.name + ' - ' + A.date(h.checkIn) + ' to ' + A.date(h.checkOut), function () {});
  });

  /* ---------- Tabs (click, arrow keys, /my-trips#hotel) ---------- */
  var $tabs = $('.trip-tabs [role="tab"]');
  function selectTab($tab, focus) {
    $tabs.attr({ 'aria-selected': 'false', tabindex: '-1' });
    $tab.attr({ 'aria-selected': 'true', tabindex: '0' });
    $('.trip-panel').prop('hidden', true);
    $('#' + $tab.attr('aria-controls')).prop('hidden', false);
    if (focus) { $tab.trigger('focus'); }
    if (window.history.replaceState) { window.history.replaceState(null, '', $tab.is('#tab-hotel') ? '#hotel' : '#holiday'); }
  }
  $tabs.on('click', function () { selectTab($(this)); });
  $tabs.on('keydown', function (e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') { return; }
    e.preventDefault();
    var i = $tabs.index(this);
    selectTab($tabs.eq((i + (e.key === 'ArrowRight' ? 1 : -1) + $tabs.length) % $tabs.length), true);
  });

  render();
  if (window.location.hash === '#hotel') { selectTab($('#tab-hotel')); }
});
