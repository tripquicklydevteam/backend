/* =========================================================
   Login popup + logged-in user menu (shared by every page)
   Load after jquery.min.js. Styles: css/common.css ("Login popup").

   Trigger: the "Login or Create Account" button
     inner pages : <div class="login-btn"><a href="#">Login or Create Account</a></div>
     home pages  : <a class="home-login" href="#">Login or Create Account</a>

   Flow: Mobile Number -> Continue -> 4-digit OTP -> Verify
         -> button shows the first name (if the profile has one) or the phone number
         -> button opens a menu: My Profile / My Trips / My TQ Coin / Refer a Friend / Logout

   FRONTEND ONLY: no OTP is really sent and any 4 digits are accepted.
   The logged-in user is kept in localStorage ("tqUser") so it stays across pages.
   TODO (React / backend): replace sendOtp() and verifyOtp() with the real API calls,
   and take the user (phone, firstName) from the API response.
   ========================================================= */
$(function () {
  'use strict';

  var STORE_KEY = 'tqUser',
      RESEND_SECONDS = 30,
      REFERRAL_LENGTH = 8,                       // referral code: exactly 8 letters / numbers
      TRIGGERS = '.login-btn > a, a.home-login',
      DEFAULT_TEXT = 'Login or Create Account';

  /* ---------- Saved user (demo: localStorage) ---------- */
  function getUser() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || null; } catch (e) { return null; }
  }
  function saveUser(user) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(user)); } catch (e) { /* private mode: login lasts for this page only */ }
  }
  function clearUser() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
  }
  function formatPhone(phone) { return '+91 ' + phone.slice(0, 5) + ' ' + phone.slice(5); }
  // Header button: first name if the profile has one, otherwise the number without +91 ("98765 43210")
  function userLabel(user) { return String(user.firstName || '').trim() || formatPhone(user.phone).replace(/^\+91 /, ''); }

  /* ---------- Popup markup (added once to every page) ---------- */
  var otpBoxes = '';
  for (var i = 1; i <= 4; i++) {
    // No maxlength: SMS autofill puts the whole code in the first box, the script spreads it over the 4 boxes
    otpBoxes += '<input type="text" class="otp-input" inputmode="numeric" pattern="[0-9]"' +
      (i === 1 ? ' autocomplete="one-time-code"' : ' autocomplete="off"') +
      ' aria-label="OTP digit ' + i + ' of 4">';
  }

  var $modal = $(
    '<dialog class="login-modal" aria-labelledby="login-title">' +
      '<button type="button" class="login-close" aria-label="Close"></button>' +
      '<div class="login-head">' +
        '<img src="/site/images/logo.png" alt="" class="login-logo">' +
      '</div>' +

      /* Step 1: mobile number */
      '<form class="login-step step-phone" novalidate>' +
        '<h2 id="login-title">Login or Create Account</h2>' +
        '<p class="login-sub">Enter your mobile number. We will send you a 4-digit OTP.</p>' +
        '<label for="login-phone" class="login-label">Mobile Number</label>' +
        '<div class="login-phone-wrap">' +
          '<span class="login-code">+91</span>' +
          '<input type="tel" id="login-phone" name="phone" placeholder="10-digit mobile number" inputmode="numeric" autocomplete="tel-national" required>' +
        '</div>' +
        '<p class="login-error" role="alert"></p>' +
        // Referral code (optional): the box opens when the checkbox is ticked
        '<div class="login-referral">' +
          '<label class="referral-check"><input type="checkbox" id="login-has-referral" aria-controls="login-referral-box" aria-expanded="false">' +
            '<span>I have a referral code</span></label>' +
          '<div class="referral-box" id="login-referral-box" hidden>' +
            '<label for="login-referral" class="sr-only">Referral code</label>' +
            '<input type="text" id="login-referral" name="referral" placeholder="8-character referral code" autocomplete="off" autocapitalize="characters" spellcheck="false" disabled>' +
            '<p class="referral-error" role="alert"></p>' +
          '</div>' +
        '</div>' +
        '<button type="submit" class="login-submit">Continue</button>' +
        // Both pages are entries of the Page section in the admin.
        '<p class="login-terms">By logging in, we understand that you agree to TripQuickly\'s ' +
          '<a href="/privacy-policy">Privacy Policy</a> and <a href="/terms-and-conditions">T&amp;Cs</a>.</p>' +
      '</form>' +

      /* Step 2: OTP */
      '<form class="login-step step-otp" novalidate hidden>' +
        '<button type="button" class="login-back">Back</button>' +
        '<h2>Verify OTP</h2>' +
        '<p class="login-sub">Enter the 4-digit OTP sent to <strong class="otp-phone"></strong> ' +
          '<button type="button" class="otp-edit">Edit</button></p>' +
        '<div class="otp-boxes" role="group" aria-label="4-digit OTP">' + otpBoxes + '</div>' +
        '<p class="login-error" role="alert"></p>' +
        '<p class="login-info" role="status"></p>' +
        '<button type="submit" class="login-submit">Verify &amp; Continue</button>' +
        '<p class="otp-resend">Didn\'t get the OTP? ' +
          '<button type="button" class="otp-resend-btn" disabled>Resend OTP</button> ' +
          '<span class="otp-timer"></span></p>' +
      '</form>' +
    '</dialog>'
  ).appendTo('body');

  var modal = $modal[0],
      $stepPhone = $modal.find('.step-phone'),
      $stepOtp = $modal.find('.step-otp'),
      $phone = $modal.find('#login-phone'),
      $hasReferral = $modal.find('#login-has-referral'),
      $referralBox = $modal.find('.referral-box'),
      $referral = $modal.find('#login-referral'),
      referralCode = '',
      $otp = $modal.find('.otp-input'),
      $resendBtn = $modal.find('.otp-resend-btn'),
      $timer = $modal.find('.otp-timer'),
      phone = '',
      timerId = null,
      lastFocus = null;

  function setError($step, text) { $step.find('.login-error').text(text || ''); }
  function setBusy($btn, busy, text) {
    if (busy) { $btn.data('text', $btn.html()).prop('disabled', true).addClass('is-busy').text(text); }
    else { $btn.prop('disabled', false).removeClass('is-busy').html($btn.data('text') || $btn.html()); }
  }

  function showStep(step) {
    var isOtp = step === 'otp';
    $stepPhone.prop('hidden', isOtp);
    $stepOtp.prop('hidden', !isOtp);
    (isOtp ? $otp.first() : $phone).trigger('focus');
  }

  function openLogin() {
    lastFocus = document.activeElement;
    resetLogin();
    if (typeof modal.showModal === 'function') { modal.showModal(); } else { modal.setAttribute('open', ''); }
    $phone.trigger('focus');
  }
  function closeLogin() {
    if (typeof modal.close === 'function') { modal.close(); } else { modal.removeAttribute('open'); }
  }
  function resetLogin() {
    stopTimer();
    $phone.val('');
    setReferral(false);
    $otp.val('').removeClass('is-error');
    setError($stepPhone); setError($stepOtp);
    $stepOtp.find('.login-info').text('');
    $stepPhone.prop('hidden', false);
    $stepOtp.prop('hidden', true);
  }

  $modal.on('close', function () {
    if (modal.open) { return; }
    stopTimer();
    if (lastFocus && document.contains(lastFocus)) { lastFocus.focus(); }
  });
  $modal.on('click', '.login-close', closeLogin);
  // Click on the dark backdrop (outside the white box) closes the popup
  $modal.on('click', function (e) { if (e.target === modal) { closeLogin(); } });

  /* ---------- Step 1: mobile number -> send OTP ---------- */
  // Digits only, max 10. No maxlength on the field, so "98765 43210" or a pasted
  // "+91 98765 43210" / "098765 43210" still ends up as the full 10-digit number.
  $phone.on('input', function () {
    var digits = this.value.replace(/\D/g, '');
    if (digits.length > 10 && /^91/.test(digits)) { digits = digits.slice(2); }
    else if (digits.length > 10 && digits.charAt(0) === '0') { digits = digits.slice(1); }
    digits = digits.slice(0, 10);
    if (this.value !== digits) { this.value = digits; }
    setError($stepPhone);
  });

  /* Referral code: tick the box -> the code field opens (and is sent); untick -> closed and not sent */
  function setReferral(open) {
    $hasReferral.prop('checked', open).attr('aria-expanded', String(open));
    $referralBox.prop('hidden', !open);
    $referral.prop('disabled', !open).removeClass('is-error');
    if (!open) { $referral.val(''); }
    $referralBox.find('.referral-error').text('');
  }
  $hasReferral.on('change', function () {
    setReferral(this.checked);
    if (this.checked) { $referral.trigger('focus'); }
  });
  $referral.on('input', function () {
    // Letters + numbers only, max 8 (no maxlength on the field, so a pasted "TQ-AB 1234" still fits)
    var code = this.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, REFERRAL_LENGTH);
    if (this.value !== code) { this.value = code; }
    $referral.removeClass('is-error');
    $referralBox.find('.referral-error').text('');
  });

  // TODO (backend): POST the phone number, the API sends the OTP by SMS
  function sendOtp(number, done) { window.setTimeout(done, 600); }

  $stepPhone.on('submit', function (e) {
    e.preventDefault();
    var value = String($phone.val()).trim();
    if (!/^[6-9]\d{9}$/.test(value)) {
      setError($stepPhone, 'Please enter a valid 10-digit mobile number.');
      $phone.trigger('focus');
      return;
    }
    // TODO (backend): check the referral code with the API before sending the OTP
    var code = $hasReferral.prop('checked') ? String($referral.val()).trim() : '';
    if ($hasReferral.prop('checked') && code.length !== REFERRAL_LENGTH) {
      $referral.addClass('is-error');
      $referralBox.find('.referral-error').text(code ? 'Referral code must be ' + REFERRAL_LENGTH + ' letters or numbers.' : 'Please enter your referral code, or untick the box.');
      $referral.trigger('focus');
      return;
    }
    referralCode = code;
    var $btn = $stepPhone.find('.login-submit');
    setBusy($btn, true, 'Sending OTP...');
    sendOtp(value, function () {
      setBusy($btn, false);
      phone = value;
      $stepOtp.find('.otp-phone').text(formatPhone(phone));
      $otp.val('').removeClass('is-error');
      setError($stepOtp);
      $stepOtp.find('.login-info').text('');
      showStep('otp');
      startTimer();
    });
  });

  /* ---------- Step 2: OTP boxes ---------- */
  function otpValue() { return $otp.map(function () { return this.value; }).get().join(''); }

  function fillFrom(index, digits) {
    digits.split('').slice(0, 4 - index).forEach(function (d, k) { $otp.eq(index + k).val(d); });
    var next = Math.min(index + digits.length, 3);
    $otp.eq(otpValue().length === 4 ? 3 : next).trigger('focus');
  }

  $otp.on('input', function () {
    var index = $otp.index(this),
        digits = this.value.replace(/\D/g, '');
    this.value = '';
    $otp.removeClass('is-error');
    setError($stepOtp);
    if (digits) { fillFrom(index, digits); }       // also handles SMS autofill of all 4 digits
  });

  $otp.on('keydown', function (e) {
    var index = $otp.index(this);
    if (e.key === 'Backspace' && !this.value && index > 0) {
      e.preventDefault();
      $otp.eq(index - 1).val('').trigger('focus');
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault(); $otp.eq(index - 1).trigger('focus');
    } else if (e.key === 'ArrowRight' && index < 3) {
      e.preventDefault(); $otp.eq(index + 1).trigger('focus');
    }
  });

  $otp.on('paste', function (e) {
    var data = (e.originalEvent.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
    if (!data) { return; }
    e.preventDefault();
    fillFrom($otp.index(this), data.slice(0, 4));
  });

  $otp.on('focus', function () { this.select(); });

  $stepOtp.on('click', '.login-back, .otp-edit', function () {
    stopTimer();
    setError($stepPhone);
    showStep('phone');
  });

  // TODO (backend): POST phone + OTP (+ referralCode if one was entered),
  // the API returns the user (phone, firstName ...)
  function verifyOtp(number, code, done) {
    window.setTimeout(function () { done({ phone: number, firstName: '' }); }, 600);
  }

  $stepOtp.on('submit', function (e) {
    e.preventDefault();
    var code = otpValue();
    if (!/^\d{4}$/.test(code)) {
      $otp.filter(function () { return !this.value; }).addClass('is-error');
      setError($stepOtp, 'Please enter the 4-digit OTP.');
      $otp.filter(function () { return !this.value; }).first().trigger('focus');
      return;
    }
    var $btn = $stepOtp.find('.login-submit');
    setBusy($btn, true, 'Verifying...');
    verifyOtp(phone, code, function (user) {
      setBusy($btn, false);
      saveUser(user);
      showUser(user);
      lastFocus = null;
      closeLogin();
      $(TRIGGERS).first().trigger('focus');
      $(document).trigger('tq:login', [user]);           // account pages reload with the user's data
    });
  });

  /* ---------- Resend timer ---------- */
  function stopTimer() { if (timerId) { window.clearInterval(timerId); timerId = null; } }
  function startTimer() {
    var left = RESEND_SECONDS;
    stopTimer();
    $resendBtn.prop('disabled', true);
    $timer.text('in ' + left + 's');
    timerId = window.setInterval(function () {
      left -= 1;
      if (left <= 0) {
        stopTimer();
        $timer.text('');
        $resendBtn.prop('disabled', false);
      } else {
        $timer.text('in ' + left + 's');
      }
    }, 1000);
  }
  $resendBtn.on('click', function () {
    sendOtp(phone, function () {
      $otp.val('').removeClass('is-error');
      setError($stepOtp);
      $stepOtp.find('.login-info').text('A new OTP has been sent to ' + formatPhone(phone) + '.');
      $otp.first().trigger('focus');
      startTimer();
    });
  });

  /* ---------- Logged-in button + dropdown menu ---------- */
  var MENU =
    '<ul class="user-menu" role="menu">' +
      '<li class="user-menu-head" role="none"><small>Logged in as</small><strong class="user-menu-phone"></strong></li>' +
      '<li role="none"><a role="menuitem" href="/profile"><img src="/site/images/profile.png" alt="">My Profile</a></li>' +
      '<li role="none"><a role="menuitem" href="/my-trips"><img src="/site/images/my-tour.png" alt="">My Trips</a></li>' +
      '<li role="none"><a role="menuitem" href="/tq-coin"><img src="/site/images/coin.png" alt="">My TQ Coin</a></li>' +
      '<li role="none"><a role="menuitem" href="/refer-a-friend"><img src="/site/images/refer-icon.png" alt="">Refer a Friend</a></li>' +
      '<li role="none"><button type="button" role="menuitem" class="user-logout"><img src="/site/images/logout.png" alt="">Logout</button></li>' +
    '</ul>';

  /* Pages switched off in the admin are left out of the menu */
  var off = String($('body').attr('data-off') || '').split(' ');
  function menuItems() {
    var $menu = $(MENU);
    $menu.find('a').filter(function () { return off.indexOf($(this).attr('href')) > -1; }).closest('li').remove();
    return $menu;
  }

  function showUser(user) {
    $(TRIGGERS).each(function () {
      var $btn = $(this),
          $box = $btn.parent('.login-btn');
      if (!$box.length) {                                        // home pages: wrap the link once
        $box = $btn.parent('.user-wrap');
        if (!$box.length) { $btn.wrap('<div class="user-wrap"></div>'); $box = $btn.parent(); }
      }
      $box.addClass('is-user');
      $btn.text(userLabel(user)).addClass('user-toggle').attr({
        role: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'My account'
      });
      if (!$box.children('.user-menu').length) { $box.append(menuItems()); }
      $box.find('.user-menu-phone').text(formatPhone(user.phone));
    });
  }

  function showGuest() {
    $(TRIGGERS).each(function () {
      var $btn = $(this),
          $box = $btn.parent();
      $box.removeClass('is-user open').children('.user-menu').remove();
      $btn.text(DEFAULT_TEXT).removeClass('user-toggle')
        .removeAttr('role aria-haspopup aria-expanded title');
      if ($box.hasClass('user-wrap')) { $btn.unwrap(); }
    });
  }

  function closeMenus(except) {
    $('.is-user.open').not(except).removeClass('open').children('.user-toggle').attr('aria-expanded', 'false');
  }

  // One click handler for both states: guest -> popup, logged in -> menu
  $(document).on('click', TRIGGERS, function (e) {
    e.preventDefault();
    var $box = $(this).parent();
    if (!$box.hasClass('is-user')) { openLogin(); return; }
    var open = !$box.hasClass('open');
    closeMenus($box);
    $box.toggleClass('open', open);
    $(this).attr('aria-expanded', String(open));
    if (open) { $box.find('.user-menu [role="menuitem"]').first().trigger('focus'); }
  });

  // Keyboard: arrows move inside the menu, Escape closes it
  $(document).on('keydown', '.is-user', function (e) {
    var $box = $(this),
        $items = $box.find('.user-menu [role="menuitem"]'),
        index = $items.index(document.activeElement);
    if (e.key === 'Escape' && $box.hasClass('open')) {
      closeMenus();
      $box.children('.user-toggle').trigger('focus');
    } else if ($box.hasClass('open') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      index = e.key === 'ArrowDown' ? (index + 1) % $items.length : (index - 1 + $items.length) % $items.length;
      $items.eq(index).trigger('focus');
    }
  });

  $(document).on('click', function (e) {
    if (!$(e.target).closest('.is-user').length) { closeMenus(); }
  });

  $(document).on('click', '.user-logout', function () {
    // TODO (backend): call the logout API / clear the token
    clearUser();
    closeMenus();
    showGuest();
    $(TRIGGERS).first().trigger('focus');
    $(document).trigger('tq:logout');                  // account pages go back to the home page
  });

  // Logged in on another page (or in another tab)
  var saved = getUser();
  if (saved && /^[6-9]\d{9}$/.test(saved.phone || '')) { showUser(saved); }

  // Referral link (/refer-a-friend shares /home?ref=CODE): open the popup with the code filled in
  var refMatch = /[?&]ref=([A-Za-z0-9]+)/.exec(window.location.search),
      refCode = refMatch ? refMatch[1].toUpperCase() : '';
  if (refCode.length === REFERRAL_LENGTH && !(saved && saved.phone)) {
    openLogin();
    setReferral(true);
    $referral.val(refCode);
    $phone.trigger('focus');
  }
  $(window).on('storage', function (e) {
    if (e.originalEvent.key !== STORE_KEY) { return; }
    var user = getUser();
    if (user) { showUser(user); } else { closeMenus(); showGuest(); }
  });
});
