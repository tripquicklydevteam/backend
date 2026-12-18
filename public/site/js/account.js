/* =========================================================
   My Account pages (shared): /profile, /my-trips, /tq-coin, /refer-a-friend
   Load after jquery.min.js + login.js, before the page script.
   - Mobile menu, side panel (user name / phone / coin balance), Logout
   - TQAccount helpers used by the page scripts:
       TQAccount.confirm(options, onYes)   pop-up with Yes / No
       TQAccount.otp(options)              4-digit OTP pop-up
       TQAccount.invoice(title, html)      invoice preview + Download (print / save as PDF)
       TQAccount.toast(text)               small message at the bottom
       TQAccount.inr(n) / date(d) / dateTime(d)

   FRONTEND ONLY - TODO (React / backend):
     - user + profile come from localStorage now (tqUser from login.js, tqProfile from profile.js)
     - redirect to login when the user is not logged in (now a "demo" note is shown instead)
     - coin balance from the wallet API
   ========================================================= */
window.TQAccount = (function ($) {
  'use strict';

  var DEMO_USER = { phone: '9876543210', firstName: '' };

  /* ---------- Formatting ---------- */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function toDate(d) { return d instanceof Date ? d : new Date(String(d).length === 10 ? d + 'T00:00:00' : d); }
  function inr(n) { return '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  function num(n) { return Number(n).toLocaleString('en-IN'); }
  function date(d) { d = toDate(d); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
  function time(d) {
    d = toDate(d);
    var h = d.getHours(), m = d.getMinutes();
    return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function dateTime(d) { return date(d) + ', ' + time(d); }
  function formatPhone(p) { return '+91 ' + p.slice(0, 5) + ' ' + p.slice(5); }
  function esc(s) { return $('<div>').text(s == null ? '' : String(s)).html(); }

  /* ---------- Logged-in user + saved profile ---------- */
  function read(key) { try { return JSON.parse(localStorage.getItem(key)) || null; } catch (e) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ } }
  var savedUser = read('tqUser'),
      isDemo = !(savedUser && /^[6-9]\d{9}$/.test(savedUser.phone || '')),
      user = isDemo ? DEMO_USER : savedUser;

  function getProfile() { return $.extend({ firstName: '', lastName: '', gender: '', dob: '', email: '' }, read('tqProfile') || {}); }

  /* ---------- Demo TQ Coin history (same data on every page; my TQ Coin page lists it) ----------
     TODO (backend): GET /wallet -> balance + history */
  var COIN_HISTORY = [
    { id: 'TQC1006', type: 'credit', coins: 200,  date: '2026-12-08T18:12:00', title: 'Referral bonus', detail: 'Your friend joined with your referral code' },
    { id: 'TQC1005', type: 'debit',  coins: 5000, date: '2026-11-30T11:20:00', title: 'Used on booking', detail: 'Andaman Island Escape - 3rd Payment, Booking ID TQP26090214' },
    { id: 'TQC1004', type: 'credit', coins: 6800, date: '2026-11-02T16:45:00', title: 'Booking cancelled - amount credited', detail: 'Hotel Sea Breeze, Puri - Booking ID TQH26103117' },
    { id: 'TQC1003', type: 'credit', coins: 200,  date: '2026-09-18T09:30:00', title: 'Referral bonus', detail: 'Your friend joined with your referral code' },
    { id: 'TQC1002', type: 'debit',  coins: 200,  date: '2026-08-10T12:05:00', title: 'Used on booking', detail: 'Goa Beach Holiday - Booking ID TQP26081012' },
    { id: 'TQC1001', type: 'credit', coins: 200,  date: '2026-08-05T20:40:00', title: 'Welcome bonus', detail: 'Joined Trip Quickly with a referral code' }
  ];
  function coinBalance() {
    return COIN_HISTORY.reduce(function (sum, e) { return sum + (e.type === 'credit' ? e.coins : -e.coins); }, 0);
  }

  /* ---------- Side panel ---------- */
  function fillSide() {
    var p = getProfile(),
        name = (p.firstName + ' ' + p.lastName).trim(),
        initials = name ? name.split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2) : 'TQ';
    $('.side-avatar').text(initials);
    $('.side-name').text(name || 'Traveller');
    $('.side-phone').text(formatPhone(user.phone));
    $('.side-coin').text(num(coinBalance()));
  }

  /* ---------- Toast ---------- */
  var $toast = null, toastTimer = null;
  function toast(text) {
    if (!$toast) { $toast = $('<div class="acc-toast" role="status" aria-live="polite"></div>').appendTo('body'); }
    $toast.text(text).addClass('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { $toast.removeClass('show'); }, 2800);
  }

  /* ---------- Generic pop-up ---------- */
  var ICONS = {
    alert: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
    question: '<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.9M12 17.3v.01"/></svg>',
    lock: '<svg class="ic" viewBox="0 0 24 24"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
    logout: '<svg class="ic" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>'
  };

  function openDialog($d) {
    $d.data('lastFocus', document.activeElement).appendTo('body');
    $d[0].showModal();
    $d.on('click', function (e) { if (e.target === this) { this.close(); } });   // backdrop click
    $d.on('close', function () {
      var last = $d.data('lastFocus');
      $d.remove();
      if (last && document.contains(last)) { last.focus(); }
    });
    return $d;
  }

  /* Confirm: TQAccount.confirm({ title, text, yes, no, danger, icon }, onYes) */
  function confirmBox(o, onYes) {
    var $d = $(
      '<dialog class="acc-dialog' + (o.danger ? ' is-danger' : '') + '" aria-labelledby="dlg-title">' +
        '<div class="dialog-icon">' + (ICONS[o.icon] || ICONS.question) + '</div>' +
        '<h2 id="dlg-title">' + esc(o.title) + '</h2>' +
        (o.text ? '<p class="dialog-text">' + o.text + '</p>' : '') +
        '<div class="dialog-actions">' +
          '<button type="button" class="btn btn-outline dlg-no">' + esc(o.no || 'No, go back') + '</button>' +
          '<button type="button" class="btn ' + (o.danger ? 'btn-danger' : 'btn-primary') + ' dlg-yes">' + esc(o.yes || 'Yes') + '</button>' +
        '</div>' +
      '</dialog>');
    openDialog($d);
    $d.find('.dlg-no').trigger('focus').on('click', function () { $d[0].close(); });
    $d.find('.dlg-yes').on('click', function () { $d[0].close(); if (onYes) { onYes(); } });
  }

  /* OTP: TQAccount.otp({ title, text, yes, danger, send(done), verify(code, done(ok, message)) }) */
  function otpBox(o) {
    var boxes = '';
    for (var i = 1; i <= 4; i++) {
      boxes += '<input type="text" class="otp-input" inputmode="numeric" pattern="[0-9]"' +
        (i === 1 ? ' autocomplete="one-time-code"' : ' autocomplete="off"') + ' aria-label="OTP digit ' + i + ' of 4">';
    }
    var $d = $(
      '<dialog class="acc-dialog' + (o.danger ? ' is-danger' : '') + '" aria-labelledby="otp-title">' +
        '<div class="dialog-icon">' + ICONS.lock + '</div>' +
        '<h2 id="otp-title">' + esc(o.title) + '</h2>' +
        '<p class="dialog-text">' + o.text + '</p>' +
        '<form novalidate>' +
          '<div class="otp-boxes" role="group" aria-label="4-digit OTP">' + boxes + '</div>' +
          '<p class="dialog-error" role="alert"></p>' +
          '<div class="dialog-actions">' +
            '<button type="button" class="btn btn-outline dlg-no">Cancel</button>' +
            '<button type="submit" class="btn ' + (o.danger ? 'btn-danger' : 'btn-primary') + ' dlg-yes">' + esc(o.yes || 'Verify') + '</button>' +
          '</div>' +
          '<p class="otp-resend">Didn\'t get the OTP? <button type="button" class="otp-resend-btn" disabled>Resend OTP</button> <span class="otp-timer"></span></p>' +
        '</form>' +
      '</dialog>');
    var $otp = $d.find('.otp-input'), $err = $d.find('.dialog-error'), timer = null;

    function value() { return $otp.map(function () { return this.value; }).get().join(''); }
    function fill(index, digits) {
      digits.split('').slice(0, 4 - index).forEach(function (d, k) { $otp.eq(index + k).val(d); });
      $otp.eq(value().length === 4 ? 3 : Math.min(index + digits.length, 3)).trigger('focus');
    }
    function startTimer() {
      var left = 30;
      window.clearInterval(timer);
      $d.find('.otp-resend-btn').prop('disabled', true);
      $d.find('.otp-timer').text('in ' + left + 's');
      timer = window.setInterval(function () {
        left -= 1;
        if (left <= 0) { window.clearInterval(timer); $d.find('.otp-timer').text(''); $d.find('.otp-resend-btn').prop('disabled', false); }
        else { $d.find('.otp-timer').text('in ' + left + 's'); }
      }, 1000);
    }

    $otp.on('input', function () {
      var index = $otp.index(this), digits = this.value.replace(/\D/g, '');
      this.value = '';
      $otp.removeClass('is-error'); $err.text('');
      if (digits) { fill(index, digits); }
    }).on('keydown', function (e) {
      var index = $otp.index(this);
      if (e.key === 'Backspace' && !this.value && index > 0) { e.preventDefault(); $otp.eq(index - 1).val('').trigger('focus'); }
    }).on('paste', function (e) {
      var data = (e.originalEvent.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
      if (data) { e.preventDefault(); fill($otp.index(this), data.slice(0, 4)); }
    }).on('focus', function () { this.select(); });

    $d.find('.dlg-no').on('click', function () { $d[0].close(); });
    $d.find('.otp-resend-btn').on('click', function () {
      o.send(function () { $otp.val(''); $err.text(''); $otp.first().trigger('focus'); startTimer(); toast('A new OTP has been sent.'); });
    });
    $d.find('form').on('submit', function (e) {
      e.preventDefault();
      var code = value(), $btn = $d.find('.dlg-yes');
      if (!/^\d{4}$/.test(code)) {
        $otp.filter(function () { return !this.value; }).addClass('is-error');
        $err.text('Please enter the 4-digit OTP.');
        $otp.filter(function () { return !this.value; }).first().trigger('focus');
        return;
      }
      $btn.prop('disabled', true).text('Verifying...');
      o.verify(code, function (ok, message) {
        $btn.prop('disabled', false).text(o.yes || 'Verify');
        if (!ok) { $otp.addClass('is-error'); $err.text(message || 'Wrong OTP. Please try again.'); return; }
        $d[0].close();
      });
    });
    $d.on('close', function () { window.clearInterval(timer); });

    o.send(function () { openDialog($d); $otp.first().trigger('focus'); startTimer(); });
  }

  /* Invoice preview: TQAccount.invoice(title, html). "Download" opens the browser print window
     (Save as PDF). TODO (backend): link to the real PDF invoice instead. */
  var INVOICE_CSS =
    '*{box-sizing:border-box;margin:0;padding:0;font-family:Lato,Arial,sans-serif}' +
    'body{padding:30px;color:#333;font-size:14px}' +
    '.inv-head{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:18px;border-bottom:3px solid #0071ba}' +
    '.inv-head img{width:70px;height:70px}.inv-head h1{font-size:26px;color:#04356d;text-align:right}' +
    '.inv-head p{color:#666;font-size:13px;text-align:right;line-height:1.5}' +
    '.inv-co{font-size:13px;color:#555;line-height:1.5;margin-top:6px}' +
    '.inv-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 30px;margin:20px 0}' +
    '.inv-grid div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dotted #ddd}' +
    '.inv-grid span{color:#777}.inv-grid b{text-align:right}' +
    'table{width:100%;border-collapse:collapse;margin-top:10px}' +
    'th{background:#eef6fb;color:#04356d;text-align:left;padding:10px;font-size:13px}' +
    'td{padding:10px;border-bottom:1px solid #eee;vertical-align:top}td small{color:#888}' +
    'th:last-child,td:last-child{text-align:right}' +
    '.inv-total td{font-weight:700;font-size:15px;border-top:2px solid #0071ba;border-bottom:0}' +
    '.inv-due td{color:#b45f06;font-weight:700}' +
    '.inv-stamp{display:inline-block;margin-top:18px;padding:6px 14px;border:2px solid #1a7f37;border-radius:6px;color:#1a7f37;font-weight:700;letter-spacing:1px;transform:rotate(-3deg)}' +
    '.inv-stamp.part{border-color:#b45f06;color:#b45f06}' +
    '.inv-foot{margin-top:26px;padding-top:12px;border-top:1px solid #eee;color:#888;font-size:12px;line-height:1.6}';

  // Same CSS for the on-page preview, but every rule limited to .invoice-doc (so it can't restyle the page)
  function scopedInvoiceCss() {
    return INVOICE_CSS.replace(/body\{[^}]*\}/, '').replace(/(^|\})([^{}]+)\{/g, function (m, end, selectors) {
      return end + selectors.split(',').map(function (s) { return '.invoice-doc ' + s.trim(); }).join(',') + '{';
    });
  }

  function invoice(title, html) {
    var $d = $(
      '<dialog class="acc-dialog invoice-dialog" aria-labelledby="inv-title">' +
        '<div class="invoice-bar"><strong id="inv-title">' + esc(title) + '</strong><div>' +
          '<button type="button" class="btn btn-primary btn-sm inv-download"><svg class="ic" viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>Download</button>' +
          '<button type="button" class="btn btn-outline btn-sm inv-close">Close</button></div></div>' +
        '<div class="invoice-doc"><style>' + scopedInvoiceCss() + '</style>' + html + '</div>' +
      '</dialog>');
    openDialog($d);
    $d.find('.inv-close').on('click', function () { $d[0].close(); });
    $d.find('.inv-download').on('click', function () {
      var w = window.open('', '_blank');
      if (!w) { toast('Please allow pop-ups to download the invoice.'); return; }
      w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title>' +
        '<base href="' + document.baseURI + '"><style>' + INVOICE_CSS + '</style></head><body>' + html + '</body></html>');
      w.document.close();
      // Printed from here: the site's security policy does not run scripts written into the pop-up.
      var logo = w.document.querySelector('img'),
          print = function () { w.focus(); w.print(); };
      if (logo && !logo.complete) { logo.onload = logo.onerror = print; } else { window.setTimeout(print, 50); }
    });
  }

  /* ---------- Logout ---------- */
  function signOut() {
    try { localStorage.removeItem('tqUser'); } catch (e) { /* ignore */ }
    window.location.href = '/home';
  }

  $(function () {

    fillSide();

    /* Tablet / phone: the side panel is a scrolling strip - bring the current page's link into view */
    var $nav = $('.side-nav'), $current = $nav.find('[aria-current="page"]').parent();
    if ($current.length && $nav[0].scrollWidth > $nav[0].clientWidth) {
      $nav.scrollLeft($current[0].offsetLeft - ($nav[0].clientWidth - $current[0].offsetWidth) / 2);
    }

    /* Not logged in: show the page with demo data + a note (React: redirect to login instead) */
    if (isDemo) {
      $('.account-head').after('<p class="demo-note">You are not logged in, so sample details are shown. ' +
        '<button type="button" class="demo-login">Log in</button> to see your own account.</p>');
      $(document).on('click', '.demo-login', function () { $('.login-btn > a').first().trigger('click'); });
    }

    /* Side panel / header Logout */
    $('.side-logout').on('click', function () {
      // TODO (backend): call the logout API
      signOut();
    });
    $(document).on('tq:logout', signOut);              // Logout from the header menu (login.js)
    $(document).on('tq:login', function () { window.location.reload(); });
  });

  return {
    user: user, isDemo: isDemo, getProfile: getProfile,
    saveProfile: function (p) { write('tqProfile', p); fillSide(); },
    coinHistory: COIN_HISTORY, coinBalance: coinBalance,
    formatPhone: formatPhone, inr: inr, num: num, date: date, time: time, dateTime: dateTime, esc: esc,
    confirm: confirmBox, otp: otpBox, invoice: invoice, toast: toast, signOut: signOut, icons: ICONS
  };
})(jQuery);
