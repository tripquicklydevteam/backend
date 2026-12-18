/* =========================================================
   Refer a Friend (/refer-a-friend) - needs js/account.js
   - 8-character referral code (letters + numbers)
   - Referral link: /home?ref=CODE (login.js opens the login pop-up with the code filled in)
   - Copy code / copy link, share on WhatsApp, Facebook, Telegram, Email, and the phone's own share sheet

   FRONTEND ONLY - TODO (backend / React): GET /referral -> { code, link, reward }
   The demo makes a fixed code from the phone number, so the same user always sees the same code.
   ========================================================= */
$(function () {
  'use strict';
  var A = window.TQAccount,
      CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';     // no 0/O, 1/I - easy to read out

  function demoCode(seed) {
    var h = 2166136261, code = 'TQ';
    for (var i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0; }
    while (code.length < 8) { code += CHARS.charAt(h % CHARS.length); h = Math.floor(h / CHARS.length) || (h ^ 0x9e3779b9) >>> 0; }
    return code;
  }

  var code = demoCode(A.user.phone),
      link = new URL('/home?ref=' + code, document.baseURI).href,
      message = 'Plan your next trip with Trip Quickly! Sign up with my referral code ' + code +
                ' and we both get TQ Coins: ' + link;

  /* Code (one box per character) + link */
  $('.refer-code').append(code.split('').map(function (c) { return '<span aria-hidden="true">' + c + '</span>'; }).join(''));
  $('.js-code-text').text(code.split('').join(' '));
  $('#refer-link').val(link);

  /* Share links */
  var enc = encodeURIComponent, urls = {
    whatsapp: 'https://wa.me/?text=' + enc(message),
    facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + enc(link),
    telegram: 'https://t.me/share/url?url=' + enc(link) + '&text=' + enc('Sign up on Trip Quickly with my referral code ' + code + ' and we both get TQ Coins.'),
    email: 'mailto:?subject=' + enc('Join me on Trip Quickly') + '&body=' + enc(message)
  };
  $('[data-share]').each(function () { this.href = urls[$(this).data('share')]; });

  /* Phone share sheet (only where the browser supports it) */
  if (navigator.share) {
    $('.js-native-share').prop('hidden', false).find('button').on('click', function () {
      navigator.share({ title: 'Trip Quickly', text: message, url: link }).catch(function () { /* closed */ });
    });
  }

  /* Copy */
  function copy(text, done) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
    } else { fallback(text, done); }
  }
  function fallback(text, done) {
    var $t = $('<textarea readonly style="position:fixed;top:-100px;opacity:0"></textarea>').val(text).appendTo('body');
    $t[0].select();
    try { document.execCommand('copy'); done(); } catch (e) { A.toast('Please copy it manually.'); }
    $t.remove();
  }
  function copied($btn, label) {
    var html = $btn.html();
    $btn.html('<svg class="ic"><use href="#i-check"/></svg>Copied!');
    A.toast(label + ' copied.');
    window.setTimeout(function () { $btn.html(html); }, 1800);
  }
  $('.js-copy-code').on('click', function () { var $b = $(this); copy(code, function () { copied($b, 'Referral code'); }); });
  $('.js-copy-link').on('click', function () { var $b = $(this); copy(link, function () { copied($b, 'Referral link'); }); });
  $('#refer-link').on('focus click', function () { this.select(); });
});
