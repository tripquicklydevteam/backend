/* =========================================================
   My TQ Coin (/tq-coin) - needs js/account.js
   Balance + total earned / used + credit & debit history (filter: All / Credit / Debit)
   1 TQ Coin = INR 1

   FRONTEND ONLY - TODO (backend / React): GET /wallet -> { balance, history[] }
   (sample history is in TQAccount.coinHistory, js/account.js)
   ========================================================= */
$(function () {
  'use strict';
  var A = window.TQAccount,
      history = A.coinHistory.slice().sort(function (a, b) { return new Date(b.date) - new Date(a.date); }),
      earned = 0, used = 0;

  history.forEach(function (e) { if (e.type === 'credit') { earned += e.coins; } else { used += e.coins; } });

  $('.js-balance').text(A.num(A.coinBalance()));
  $('.js-balance-inr').text(A.inr(A.coinBalance()));
  $('.js-earned').text('+' + A.num(earned));
  $('.js-used').text('-' + A.num(used));

  function row(e) {
    var credit = e.type === 'credit';
    return '<li class="' + (credit ? 'is-credit' : 'is-debit') + '">' +
      '<span class="history-icon"><svg class="ic" aria-hidden="true"><use href="#i-' + (credit ? 'in' : 'out') + '"/></svg></span>' +
      '<div class="history-text"><strong>' + A.esc(e.title) + '</strong><small>' + A.esc(e.detail) + '</small></div>' +
      '<div class="history-amt"><strong><span class="sr-only">' + (credit ? 'Credit' : 'Debit') + ' </span>' +
        (credit ? '+' : '-') + A.num(e.coins) + '</strong><small>' + A.dateTime(e.date) + '</small></div>' +
    '</li>';
  }

  function show(filter) {
    var list = $.grep(history, function (e) { return filter === 'all' || e.type === filter; });
    $('.history-list').html(list.length ? list.map(row).join('')
      : '<li class="history-empty">No ' + (filter === 'all' ? '' : filter + ' ') + 'entries yet.</li>');
  }

  $('.history-filter button').on('click', function () {
    $('.history-filter button').attr('aria-pressed', 'false');
    $(this).attr('aria-pressed', 'true');
    show($(this).data('filter'));
  });

  show('all');
});
