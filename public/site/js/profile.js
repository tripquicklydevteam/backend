/* =========================================================
   My Profile (/profile) - needs js/account.js
   - Edit First name, Last name, Gender, Date of Birth, Email (phone is view-only)
   - Log out from all devices
   - Delete account: confirm -> OTP -> deleted

   FRONTEND ONLY - TODO (backend / React):
     GET /profile, PUT /profile                 (now saved in localStorage "tqProfile")
     POST /auth/logout-all
     POST /account/delete/otp, POST /account/delete { otp }
   ========================================================= */
$(function () {
  'use strict';
  var A = window.TQAccount,
      $form = $('#profile-form'),
      $msg = $('#profile-msg');

  /* ---------- Fill the form ---------- */
  function fill() {
    var p = A.getProfile();
    $('#p-first').val(p.firstName);
    $('#p-last').val(p.lastName);
    $('#p-email').val(p.email);
    $('#p-dob').val(p.dob);
    $form.find('input[name="gender"]').prop('checked', false)
      .filter('[value="' + p.gender + '"]').prop('checked', true);
  }
  $('.p-phone').text(A.formatPhone(A.user.phone));

  // Date of birth: must be in the past (18+ is not required)
  var yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }   // local date, not UTC
  $('#p-dob').attr({ max: iso(yesterday), min: '1920-01-01' });

  fill();

  /* ---------- Validation ---------- */
  function setFieldError($input, text) {
    $input.toggleClass('is-error', !!text).attr('aria-invalid', text ? 'true' : null)
      .siblings('.field-error').text(text || '');
  }
  $form.on('input change', 'input', function () { setFieldError($(this), ''); $msg.text('').removeClass('success error'); });

  $form.on('reset', function (e) {
    e.preventDefault();
    $form.find('input').each(function () { setFieldError($(this), ''); });
    fill();
    $msg.text('').removeClass('success error');
  });

  $form.on('submit', function (e) {
    e.preventDefault();
    var data = {
          firstName: String($('#p-first').val()).trim().replace(/\s+/g, ' '),
          lastName: String($('#p-last').val()).trim().replace(/\s+/g, ' '),
          email: String($('#p-email').val()).trim(),
          dob: $('#p-dob').val(),
          gender: $form.find('input[name="gender"]:checked').val() || ''
        },
        firstError = null, nameRe = /^[A-Za-z][A-Za-z .'-]*$/;

    function check($input, text) { setFieldError($input, text); if (text && !firstError) { firstError = $input; } }
    check($('#p-first'), !data.firstName ? 'Please enter your first name.' : (!nameRe.test(data.firstName) ? 'Please use letters only.' : ''));
    check($('#p-last'), data.lastName && !nameRe.test(data.lastName) ? 'Please use letters only.' : '');
    check($('#p-email'), data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email) ? 'Please enter a valid email ID.' : '');
    var dobInput = $('#p-dob')[0];
    check($('#p-dob'), dobInput.validity.badInput || (data.dob && (data.dob > dobInput.max || data.dob < dobInput.min)) ? 'Please enter a valid date of birth.' : '');

    if (firstError) { firstError.trigger('focus'); return; }

    var $btn = $form.find('[type="submit"]').prop('disabled', true);
    // TODO (backend): PUT /profile
    window.setTimeout(function () {
      $btn.prop('disabled', false);
      A.saveProfile(data);
      // Header button shows the first name (login.js reads tqUser.firstName)
      try {
        var u = JSON.parse(localStorage.getItem('tqUser'));
        if (u) { u.firstName = data.firstName; localStorage.setItem('tqUser', JSON.stringify(u)); $('.user-toggle').text(data.firstName); }
      } catch (err) { /* ignore */ }
      $msg.removeClass('error').addClass('success').text('Your profile has been saved.');
    }, 500);
  });

  /* ---------- Log out from all devices ---------- */
  $('#logout-all').on('click', function () {
    A.confirm({
      icon: 'logout',
      title: 'Log out from all devices?',
      text: 'You will be logged out everywhere, including this device. You can log in again with your mobile number.',
      yes: 'Yes, log out', no: 'Cancel'
    }, function () {
      // TODO (backend): POST /auth/logout-all
      A.toast('Logged out from all devices.');
      window.setTimeout(A.signOut, 900);
    });
  });

  /* ---------- Delete account: confirm -> OTP ---------- */
  $('#delete-account').on('click', function () {
    A.confirm({
      icon: 'alert', danger: true,
      title: 'Are you sure you want to delete this account?',
      text: 'Your profile, trip history and <strong>' + A.num(A.coinBalance()) + ' TQ Coins</strong> will be deleted permanently. This can\'t be undone.',
      yes: 'Yes, delete', no: 'No, keep it'
    }, function () {
      A.otp({
        danger: true,
        title: 'Verify to delete account',
        text: 'Enter the 4-digit OTP sent to <strong>' + A.esc(A.formatPhone(A.user.phone)) + '</strong>.',
        yes: 'Delete account',
        send: function (done) {
          // TODO (backend): POST /account/delete/otp
          window.setTimeout(done, 400);
        },
        verify: function (code, done) {
          // TODO (backend): POST /account/delete { otp: code } - demo accepts any 4 digits
          window.setTimeout(function () {
            done(true);
            try { localStorage.removeItem('tqProfile'); } catch (e) { /* ignore */ }
            A.toast('Your account has been deleted.');
            window.setTimeout(A.signOut, 1100);
          }, 600);
        }
      });
    });
  });
});
