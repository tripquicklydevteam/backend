/* =========================================================
   Header of the inner pages: phone / tablet menu button
   ========================================================= */
$(function () {
  'use strict';
  $('.menu-toggle').on('click', function () {
    var isOpen = $(this).toggleClass('open').hasClass('open');
    $(this).attr('aria-expanded', isOpen);
    $('.site-nav').toggleClass('open', isOpen);
  });
});
