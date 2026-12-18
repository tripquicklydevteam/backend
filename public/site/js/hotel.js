/* =========================================================
   Hotel page (/hotels)
   Search fields, dates, rooms and guests are handled by common.js
   ========================================================= */
$(function () {
  'use strict';

  /* ---------- Featured resort: thumbnail gallery ---------- */
  var $mainImg = $('.featured-main-img');

  $('.featured-thumbs').on('click', 'button', function () {
    var $btn = $(this),
        big = String($btn.data('big'));
    if ($btn.hasClass('active') || !big) { return; }

    $('.featured-thumbs button').removeClass('active').attr('aria-pressed', 'false');
    $btn.addClass('active').attr('aria-pressed', 'true');

    $mainImg.addClass('is-fading');
    var img = new Image();
    img.onload = img.onerror = function () {
      $mainImg.attr('src', big).removeClass('is-fading');
    };
    img.src = big;
  });

  /* ---------- More hotels slider ---------- */
  var $hotels = $('.hotel-slider');
  if ($hotels.length && $.fn.slick) {
    $hotels.slick({
      arrows: true,
      appendArrows: $('.hotel-arrows'),
      dots: false,
      infinite: false,
      speed: 300,
      slidesToShow: 4,
      slidesToScroll: 1,
      responsive: [
        { breakpoint: 1367, settings: { slidesToShow: 3 } },
        { breakpoint: 992, settings: { slidesToShow: 2 } },
        { breakpoint: 600, settings: { slidesToShow: 1.15 } }
      ]
    });
  }
});
