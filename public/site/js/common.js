/* =========================================================
   Home page (/home)
   ========================================================= */
$(function () {
  'use strict';

  /* ---------- Tabs (search panel tabs + Group Tour sub tabs) ---------- */
  function initTabs($tabs) {
    if (!$tabs.length) { return; }

    function select($tab, moveFocus) {
      $tabs.each(function () {
        var on = this === $tab[0];
        $(this).attr({ 'aria-selected': String(on), tabindex: on ? '0' : '-1' });
        $('#' + $(this).attr('aria-controls')).prop('hidden', !on);
      });
      if (moveFocus) { $tab.trigger('focus'); }
    }

    $tabs.on('click', function () { select($(this), false); });

    // Arrow keys / Home / End move between tabs
    $tabs.on('keydown', function (e) {
      var i = $tabs.index(this), n = $tabs.length, next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { next = (i + 1) % n; }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { next = (i - 1 + n) % n; }
      else if (e.key === 'Home') { next = 0; }
      else if (e.key === 'End') { next = n - 1; }
      if (next !== null) {
        e.preventDefault();
        select($tabs.eq(next), true);
      }
    });
  }
  initTabs($('.home-header .tab-menu'));
  initTabs($('.home-header .tab-menu-2'));

  /* ---------- Search tab: Starting City / Going City / Travel Date / Guest ---------- */
  var $searchForm = $('.home-search'),
      $openField = $();

  // Only one dropdown (city list or guest picker) is open at a time
  function closeDropdown(returnFocus) {
    if (!$openField.length) { return; }
    var $btn = $openField.find('.search-drop-btn');
    $openField.find('.search-dropdown-content').removeClass('show');
    $btn.attr('aria-expanded', 'false');
    if (returnFocus) { $btn.trigger('focus'); }
    $openField = $();
  }

  function openDropdown($field) {
    closeDropdown(false);
    $openField = $field;
    $field.find('.search-dropdown-content').addClass('show');
    $field.find('.search-drop-btn').attr('aria-expanded', 'true');
    $field.find('.search-input').trigger('focus');
  }

  $searchForm.on('click', '.search-drop-btn[aria-controls]', function () {
    var $field = $(this).closest('.search-field');
    if ($field.is($openField)) { closeDropdown(false); } else { openDropdown($field); }
  });

  /* City fields (type to filter, pick from the list or press Enter) */
  function filterPlaces($field) {
    var text = String($field.find('.search-input').val()).trim(),
        q = text.toLowerCase(),
        shown = 0;
    $field.find('.search-list li').each(function () {
      var match = $(this).find('button').text().toLowerCase().indexOf(q) > -1;
      $(this).prop('hidden', !match);
      if (match) { shown++; }
    });
    $field.find('.search-empty').prop('hidden', shown > 0 || !text).find('span').text(text);
  }

  function choosePlace($field, name, sub) {
    name = String(name).trim();
    if (!name) { return; }
    $field.find('.search-place').text(name);
    $field.find('.search-sub').text(sub || '\u00a0');
    $field.find('.search-value').val(name);
    $field.find('.search-input').val('');
    filterPlaces($field);
    closeDropdown(true);
  }

  $searchForm.on('input', '.city-field .search-input', function () {
    filterPlaces($(this).closest('.search-field'));
  });

  $searchForm.on('keydown', '.city-field .search-input', function (e) {
    var $field = $(this).closest('.search-field'),
        $visible = $field.find('.search-list li').not('[hidden]').find('button');
    if (e.key === 'Enter') {
      e.preventDefault(); // don't submit the form while typing
      if ($visible.length === 1) { choosePlace($field, $visible.text(), $visible.data('sub')); }
      else { choosePlace($field, $(this).val(), ''); }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      $visible.first().trigger('focus');
    }
  });

  $searchForm.on('click', '.city-field .search-list button', function () {
    choosePlace($(this).closest('.search-field'), $(this).text(), $(this).data('sub'));
  });

  $searchForm.on('keydown', '.city-field .search-list button', function (e) {
    var $field = $(this).closest('.search-field'),
        $btns = $field.find('.search-list li').not('[hidden]').find('button'),
        i = $btns.index(this);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      $btns.eq(Math.min(i + 1, $btns.length - 1)).trigger('focus');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      (i > 0 ? $btns.eq(i - 1) : $field.find('.search-input')).trigger('focus');
    }
  });

  /* Date fields: browser's own date picker, shown as "18 Dec'26 / Friday".
     data-offset = default days from today, data-after = the start date this one can't be before */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function toISO(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function showDate($input) {
    var val = String($input.val()),
        $field = $input.closest('.search-field');
    if (!val) {
      $field.find('.date-text').text('Select date').addClass('placeholder');
      $field.find('.date-day').html('&nbsp;');
      return;
    }
    var parts = val.split('-'),
        d = new Date(+parts[0], +parts[1] - 1, +parts[2]);
    $field.find('.date-text').removeClass('placeholder')
      .text(d.getDate() + ' ' + MONTHS[d.getMonth()] + '\u2019' + String(d.getFullYear()).slice(2));
    $field.find('.date-day').text(DAYS[d.getDay()]);
  }

  // Keep an end date on or after its start date (+ data-gap days, e.g. hotel check-out = check-in + 1)
  function syncEndDate($end) {
    var start = String($($end.data('after')).val()),
        gap = +$end.data('gap') || 0,
        min = $end.attr('min');
    if (start) {
      var p = start.split('-');
      min = toISO(new Date(+p[0], +p[1] - 1, +p[2] + gap));
    }
    $end.attr('min', min);
    if (min && String($end.val()) < min) { $end.val(min); }
    showDate($end);
  }

  var today = new Date(),
      $dateInputs = $('.home-search .date-input');

  $dateInputs.each(function () {
    var $input = $(this),
        offset = +$input.data('offset') || 0;
    $input.attr('min', toISO(today));
    if (!$input.val()) {
      $input.val(toISO(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)));
    }
    showDate($input);
  });
  $dateInputs.filter('[data-after]').each(function () { syncEndDate($(this)); });

  $dateInputs.on('change input', function () {
    var $input = $(this);
    showDate($input);
    $dateInputs.filter('[data-after="#' + this.id + '"]').each(function () { syncEndDate($(this)); });
  });

  $searchForm.on('click', '.date-btn', function () {
    closeDropdown(false);
    var input = $(this).closest('.search-field').find('.date-input')[0];
    try {
      if (typeof input.showPicker === 'function') { input.showPicker(); return; }
    } catch (err) { /* fall through */ }
    input.focus();
    input.click();
  });

  /* Guest fields: adults / children counters (Room field: one "rooms" counter) */
  function updateGuests($guestField) {
    if ($guestField.hasClass('room-field')) {
      var rooms = +$guestField.find('[data-type="rooms"] output').text();
      $guestField.find('.room-count').val(rooms);
      $guestField.find('.room-total').text(rooms + (rooms === 1 ? ' Room' : ' Rooms'));
      $guestField.find('.guest-row').each(function () {
        $(this).find('.guest-minus').prop('disabled', rooms <= +$(this).data('min'));
        $(this).find('.guest-plus').prop('disabled', rooms >= +$(this).data('max'));
      });
      return;
    }
    var adults = +$guestField.find('[data-type="adults"] output').text(),
        children = +$guestField.find('[data-type="children"] output').text(),
        total = adults + children;
    $guestField.find('.guest-adults').val(adults);
    $guestField.find('.guest-children').val(children);
    $guestField.find('.guest-total').text(total + (total === 1 ? ' Guest' : ' Guests'));
    $guestField.find('.guest-detail').text(
      adults + (adults === 1 ? ' Adult, ' : ' Adults, ') + children + (children === 1 ? ' Child' : ' Children'));
    $guestField.find('.guest-row').each(function () {
      var n = +$(this).find('output').text();
      $(this).find('.guest-minus').prop('disabled', n <= +$(this).data('min'));
      $(this).find('.guest-plus').prop('disabled', n >= +$(this).data('max'));
    });
  }

  $searchForm.on('click', '.guest-minus, .guest-plus', function () {
    var $row = $(this).closest('.guest-row'),
        $out = $row.find('output'),
        n = +$out.text() + ($(this).hasClass('guest-plus') ? 1 : -1);
    n = Math.max(+$row.data('min'), Math.min(+$row.data('max'), n));
    $out.text(n);
    updateGuests($(this).closest('.guest-field, .room-field'));
  });
  $searchForm.on('click', '.guest-done', function () { closeDropdown(true); });
  $('.home-search .guest-field, .home-search .room-field').each(function () { updateGuests($(this)); });
  /* Phone Number: digits only (also cleans pasted "+91 98765 43210") */
  $searchForm.on('input', 'input[type="tel"]', function () {
    var digits = String(this.value).replace(/\D/g, '');
    if (digits.length > 10 && digits.indexOf('91') === 0) { digits = digits.slice(2); }
    if (this.value !== digits.slice(0, 10)) { this.value = digits.slice(0, 10); }
  });

  // Close on outside click / Escape
  $(document).on('click', function (e) {
    if ($openField.length && !$(e.target).closest($openField).length) { closeDropdown(false); }
  });
  $(document).on('keydown', function (e) {
    if (e.key === 'Escape' && $openField.length) { closeDropdown(true); }
  });
  /* ---------- Sliders ---------- */
  // breakpoints: [[width, slidesToShow], ...] -> applies below that width
  function initSlider(selector, show, breakpoints) {
    var $slider = $(selector);
    if (!$slider.length || !$.fn.slick) { return; }
    $slider.slick({
      arrows: true,
      dots: false,
      infinite: false,
      speed: 300,
      slidesToShow: show,
      slidesToScroll: 1,
      responsive: breakpoints.map(function (bp) {
        return { breakpoint: bp[0], settings: { slidesToShow: bp[1], slidesToScroll: 1 } };
      })
    });
  }
  initSlider('.nb-slider', 5, [[1181, 4], [992, 3], [600, 2]]);
  initSlider('.top-10-slider', 7, [[1367, 6], [1181, 5], [992, 4], [768, 3], [600, 2]]);

  /* International (plane windows): show N full windows + 60% of the next one.
     Windows sit at the left of each slide, so the slide width is picked so that
     exactly 0.6 x window width of the last slide is inside the visible area. */
  // Phone: 2 full windows + half of the third, windows closer together.
  var $inter = $('.inter-slider'),
      phoneQuery = window.matchMedia('(max-width: 767px)');

  function interSlidesToShow() {
    var PEEK = phoneQuery.matches ? 0.5 : 0.6,     // part of the last window that shows
        SPACING = phoneQuery.matches ? 1.2 : 1.45, // preferred slide width = window width x SPACING
        box = $inter.closest('.inter-slider-box').width(),
        win = $inter.find('img').first().outerWidth(),
        room = box - win * PEEK,
        full = Math.max(1, Math.floor(room / (win * SPACING) + 0.05)),
        slide = Math.max(room / full, win * 1.1);
    return box / slide;
  }

  if ($inter.length && $.fn.slick) {
    $inter.slick({
      arrows: true,
      appendArrows: $('.inter-arrows'),
      dots: false,
      infinite: false,
      speed: 300,
      slidesToShow: interSlidesToShow(),
      slidesToScroll: 1
    });

    var interTimer;
    $(window).on('resize', function () {
      clearTimeout(interTimer);
      interTimer = setTimeout(function () {
        $inter.slick('slickSetOption', 'slidesToShow', interSlidesToShow(), true);
      }, 150);
    });
  }

  /* ---------- FAQ accordion (one open at a time) ---------- */
  var $faqBtns = $('.faq-question');

  function answerOf($btn) { return $('#' + $btn.attr('aria-controls')); }

  function closeFaq($btn) {
    if ($btn.attr('aria-expanded') !== 'true') { return; }
    $btn.removeClass('active').attr('aria-expanded', 'false');
    answerOf($btn).stop(true).slideUp(250, function () {
      $(this).prop('hidden', true).css('display', '');
    });
  }

  function openFaq($btn) {
    $btn.addClass('active').attr('aria-expanded', 'true');
    answerOf($btn).stop(true).prop('hidden', false).hide().slideDown(250);
  }

  $faqBtns.on('click', function () {
    var $btn = $(this),
        wasOpen = $btn.attr('aria-expanded') === 'true';
    $faqBtns.not($btn).each(function () { closeFaq($(this)); });
    if (wasOpen) { closeFaq($btn); } else { openFaq($btn); }
  });
});
