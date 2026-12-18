/* =========================================================
   Hotel search result page (/hotel-list)
   Search: City, Check-in, Check-out, Room, Guest
   Filters: price per night, star category, Google rating, amenities
   ========================================================= */
$(function () {
  'use strict';


  /* ---------- Helpers ---------- */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      today = new Date();
  today.setHours(0, 0, 0, 0);

  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fromISO(text) {
    var p = String(text || '').split('-');
    if (p.length !== 3) { return null; }
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  function showDate(d) { return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
  function shortDate(d) { return d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function rupees(n) { return '₹' + Number(n).toLocaleString('en-IN'); }
  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  /* ---------- Read the search from the URL (from /hotels or this page) ---------- */
  var params = new URLSearchParams(window.location.search),
      city = String(params.get('city') || '').trim() || String($('#hl-city').val()).trim(),
      checkin = fromISO(params.get('checkin')),
      checkout = fromISO(params.get('checkout')),
      rooms = parseInt(params.get('rooms'), 10) || 1,
      guests = parseInt(params.get('guests'), 10) ||
               ((parseInt(params.get('adults'), 10) || 0) + (parseInt(params.get('children'), 10) || 0)) || 2;

  if (!checkin || checkin < today) { checkin = addDays(today, 7); }
  if (!checkout || checkout <= checkin) { checkout = addDays(checkin, 2); }

  $('#hl-city').val(city);
  $('.banner-city, .result-city, .summary-city').text(city);
  if (params.get('city')) { document.title = 'Hotels in ' + city + ' | Trip Quickly'; }

  /* ---------- Close every open dropdown (city, dates, room, guest) ---------- */
  function closeAll() {
    $('.city-suggest').removeClass('show');
    $('.drop-field').removeClass('open').find('> input[readonly]').attr('aria-expanded', 'false');
  }

  /* ---------- City suggestion (static list for now; backend API later) ---------- */
  var cities = [
    { name: 'Goa', state: 'India' },
    { name: 'Srinagar', state: 'Jammu & Kashmir' },
    { name: 'Pahalgam', state: 'Jammu & Kashmir' },
    { name: 'Gulmarg', state: 'Jammu & Kashmir' },
    { name: 'Darjeeling', state: 'West Bengal' },
    { name: 'Gangtok', state: 'Sikkim' },
    { name: 'Manali', state: 'Himachal Pradesh' },
    { name: 'Puri', state: 'Odisha' },
    { name: 'Andaman', state: 'Andaman & Nicobar' },
    { name: 'Kerala', state: 'India' }
  ];

  function renderCities($field, keyword) {
    var search = String(keyword || '').trim().toLowerCase(),
        $list = $field.find('.city-suggest'),
        matched = $.grep(cities, function (c) { return c.name.toLowerCase().indexOf(search) > -1; });

    $list.empty().append($('<li class="suggest-title">').text(search ? 'Matching places' : 'Popular places'));
    if (!matched.length) { $list.append('<li class="suggest-empty">No place found - press Search to look for it</li>'); }
    $.each(matched, function (i, c) {
      $list.append($('<li>').append($('<a href="#">').attr('data-city', c.name).text(c.name).append($('<small>').text(c.state))));
    });
    $list.addClass('show');
  }

  $('.city-field input')
    .on('focus', function () { var input = this; setTimeout(function () { input.select(); }, 0); })
    .on('focus click', function () {
      if ($(this).siblings('.city-suggest').hasClass('show')) { return; }
      closeAll();
      renderCities($(this).closest('.city-field'), '');
    })
    .on('input', function () {
      renderCities($(this).closest('.city-field'), $(this).val());
      updateSummary();
    })
    .on('keydown', function (e) {
      var $list = $(this).siblings('.city-suggest'),
          $items = $list.find('li a'),
          $current = $items.filter('.focus'),
          index = $items.index($current);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!$list.hasClass('show')) { renderCities($(this).closest('.city-field'), $(this).val()); return; }
        if (!$items.length) { return; }
        index = e.key === 'ArrowDown' ? Math.min(index + 1, $items.length - 1) : Math.max(index - 1, 0);
        $items.removeClass('focus').eq(index).addClass('focus')[0].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && $current.length) {
        e.preventDefault();
        $current.trigger('click');
      } else if (e.key === 'Escape' || e.key === 'Tab') {
        closeAll();
      }
    });

  $('.city-suggest').on('mousedown', 'a', function (e) {
    e.preventDefault(); // keep focus on the input
  }).on('click', 'a', function (e) {
    e.preventDefault();
    $('#hl-city').val(String($(this).data('city')));
    updateSummary();
    closeAll();
    $('#hl-checkin').trigger('focus');
  });

  /* ---------- Dropdown fields: 1st click opens, 2nd click closes ---------- */
  $('.drop-field > input[readonly]')
    .on('click', function () {
      var $field = $(this).closest('.drop-field'),
          wasOpen = $field.hasClass('open');
      closeAll();
      if (!wasOpen) {
        if ($field.hasClass('date-field')) { openCalendar($field.data('key')); }
        $field.addClass('open');
        $(this).attr('aria-expanded', 'true');
      }
    })
    .on('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!$(this).closest('.drop-field').hasClass('open')) { $(this).trigger('click'); }
      } else if (e.key === 'Escape') {
        closeAll();
      }
    });

  $(document).on('click', function (e) {
    if (!$(e.target).closest('.city-field, .drop-field').length) { closeAll(); }
  });

  /* ---------- Check-in / Check-out calendars ---------- */
  var dates = {
    checkin: { $field: $('.date-field[data-key="checkin"]'), date: checkin, view: null },
    checkout: { $field: $('.date-field[data-key="checkout"]'), date: checkout, view: null }
  };

  // check-out must be at least 1 night after check-in
  function minDate(key) { return key === 'checkin' ? today : addDays(dates.checkin.date, 1); }

  function setDate(key, d) {
    var s = dates[key];
    s.date = d;
    s.$field.find('input[readonly]').val(showDate(d));
    s.$field.find('input[type=hidden]').val(toISO(d));
    if (key === 'checkin' && dates.checkout.date <= d) { setDate('checkout', addDays(d, 1)); }
    updateSummary();
  }

  function renderCalendar(key) {
    var s = dates[key],
        min = minDate(key),
        year = s.view.getFullYear(),
        month = s.view.getMonth(),
        firstDay = new Date(year, month, 1).getDay(),
        totalDays = new Date(year, month + 1, 0).getDate(),
        atMin = year === min.getFullYear() && month === min.getMonth(),
        start = dates.checkin.date.getTime(),
        end = dates.checkout.date.getTime(),
        html = '';

    html += '<div class="cal-head">';
    html += '<button type="button" class="cal-prev" aria-label="Previous month"' + (atMin ? ' disabled' : '') + '></button>';
    html += '<strong>' + MONTHS_LONG[month] + ' ' + year + '</strong>';
    html += '<button type="button" class="cal-next" aria-label="Next month"></button>';
    html += '</div>';
    html += '<div class="cal-week"><span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span></div>';
    html += '<div class="cal-days">';
    for (var e = 0; e < firstDay; e++) { html += '<span></span>'; }
    for (var day = 1; day <= totalDays; day++) {
      var t = new Date(year, month, day).getTime(),
          cls = [];
      if (t === today.getTime()) { cls.push('today'); }
      if (t === s.date.getTime()) { cls.push('selected'); }
      else if (key === 'checkout' && t === start) { cls.push('range-start'); }
      else if (t > start && t < end) { cls.push('in-range'); }
      html += '<button type="button" data-day="' + day + '" class="' + cls.join(' ') + '"' + (t < min.getTime() ? ' disabled' : '') + '>' + day + '</button>';
    }
    html += '</div>';
    s.$field.find('.calendar').html(html);
  }

  function openCalendar(key) {
    var d = dates[key].date;
    dates[key].view = new Date(d.getFullYear(), d.getMonth(), 1);
    renderCalendar(key);
  }

  $('.date-field .calendar').on('click', 'button', function (e) {
    e.stopPropagation(); // panel is re-rendered; keep the outside-click handler from closing it
    var $btn = $(this),
        key = $btn.closest('.date-field').data('key'),
        s = dates[key];
    if ($btn.hasClass('cal-prev')) {
      s.view.setMonth(s.view.getMonth() - 1);
      renderCalendar(key);
    } else if ($btn.hasClass('cal-next')) {
      s.view.setMonth(s.view.getMonth() + 1);
      renderCalendar(key);
    } else {
      setDate(key, new Date(s.view.getFullYear(), s.view.getMonth(), $btn.data('day')));
      closeAll();
      // after check-in, go straight to check-out
      if (key === 'checkin') { dates.checkout.$field.find('input[readonly]').trigger('click'); }
      else { s.$field.find('input[readonly]').trigger('focus'); }
    }
  });

  setDate('checkin', checkin);
  setDate('checkout', checkout);

  /* ---------- Room / Guest lists ---------- */
  function pickText($field, n) { return n + ' ' + (n === 1 ? $field.data('one') : $field.data('many')); }

  $('.pick-field').each(function (i) {
    var $field = $(this),
        max = +$field.data('max'),
        $list = $field.find('.guest-list'),
        value = clamp(i === 0 ? rooms : guests, 1, max);
    for (var n = 1; n <= max; n++) {
      $list.append('<li role="option"><a href="#" data-value="' + n + '">' + pickText($field, n) + '</a></li>');
    }
    setPick($field, value);
  });

  function setPick($field, n) {
    $field.find('input[readonly]').val(pickText($field, n));
    $field.find('input[type=hidden]').val(n);
    $field.find('.guest-list a').removeClass('selected').filter('[data-value="' + n + '"]').addClass('selected');
  }

  $('.pick-field .guest-list').on('click', 'a', function (e) {
    e.preventDefault();
    var $field = $(this).closest('.pick-field');
    setPick($field, +$(this).data('value'));
    closeAll();
    $field.find('input[readonly]').trigger('focus');
  });

  /* ---------- Mobile search summary + Edit ---------- */
  function updateSummary() {
    $('.summary-city').text(String($('#hl-city').val()).trim() || 'Anywhere');
    if (dates.checkin.date && dates.checkout.date) {
      $('.summary-dates').text(shortDate(dates.checkin.date) + ' – ' + shortDate(dates.checkout.date));
    }
  }
  updateSummary();

  var mobileQuery = window.matchMedia('(max-width: 767px)'),
      $searchForm = $('.banner-search');

  $('.summary-edit').on('click', function () {
    var isOpen = !$searchForm.hasClass('expanded');
    $(this).attr('aria-expanded', isOpen);
    $(this).closest('.trip-summary').toggleClass('editing', isOpen);
    closeAll();
    $searchForm.removeClass('expand-done').toggleClass('expanded', isOpen);
    if (isOpen) {
      setTimeout(function () { if ($searchForm.hasClass('expanded')) { $searchForm.addClass('expand-done'); } }, 400);
      if (window.scrollY > 0) { $('html, body').animate({ scrollTop: 0 }, 300); }
    }
  });

  /* ---------- Filter panel toggle (tablet: drops down / mobile: slides in) ---------- */
  function setFilter(isOpen) {
    $('.filter-panel').toggleClass('open', isOpen);
    $('.filter-toggle').attr({ 'aria-expanded': isOpen, 'aria-label': isOpen ? 'Close filters' : 'Filters' });
    $('section.tour-list').toggleClass('filter-open', isOpen);
    $('body').toggleClass('no-scroll', isOpen && mobileQuery.matches);
  }
  $('.filter-toggle').on('click', function () { setFilter(!$('.filter-panel').hasClass('open')); });
  $(document).on('click', function (e) {
    if (mobileQuery.matches && $('.filter-panel').hasClass('open') && !$(e.target).closest('.filter-panel, .filter-toggle').length) {
      setFilter(false);
    }
  });
  $(document).on('keydown', function (e) {
    if (e.key === 'Escape' && mobileQuery.matches && $('.filter-panel').hasClass('open')) { setFilter(false); }
  });
  $(window).on('resize', function () {
    if (!mobileQuery.matches) { $('body').removeClass('no-scroll'); }
  });

  /* ---------- Price per night: two thumb slider ---------- */
  var $price = $('.price-range'),
      $priceMin = $price.find('.range-min'),
      $priceMax = $price.find('.range-max'),
      PRICE_MIN = +$price.data('min'),
      PRICE_MAX = +$price.data('max');

  function updatePrice(changed) {
    var low = +$priceMin.val(),
        high = +$priceMax.val();
    if (low > high) {                       // thumbs must not cross
      if (changed === 'min') { low = high; $priceMin.val(low); }
      else { high = low; $priceMax.val(high); }
    }
    $price.find('.range-fill').css({
      left: ((low - PRICE_MIN) / (PRICE_MAX - PRICE_MIN)) * 100 + '%',
      right: 100 - ((high - PRICE_MIN) / (PRICE_MAX - PRICE_MIN)) * 100 + '%'
    });
    $priceMin.css('z-index', low >= PRICE_MAX - 500 ? 3 : 2);
    $priceMax.css('z-index', 2);
    var $value = $price.next('.range-value');
    $value.find('.range-min-text').text(rupees(low));
    $value.find('.range-max-text').text(rupees(high) + (high === PRICE_MAX ? '+' : ''));
  }
  $priceMin.on('input', function () { updatePrice('min'); applyFilters(); });
  $priceMax.on('input', function () { updatePrice('max'); applyFilters(); });
  updatePrice();

  /* ---------- Filters ---------- */
  var $list = $('.hotel-row-list'),
      $rows = $list.children('.hotel-row');

  $rows.each(function (i) { $(this).attr('data-order', i); });

  function starMatch(filter, stars) { return filter === 'below3' ? stars < 3 : +filter === stars; }

  // star tile counts (out of all results)
  $('.star-tile button').each(function () {
    var filter = String($(this).data('stars')),
        count = $rows.filter(function () { return starMatch(filter, +$(this).data('stars')); }).length;
    $(this).find('span').text(count);
  });

  function applyFilters() {
    var low = +$priceMin.val(),
        high = +$priceMax.val(),
        stars = $('.star-tile button.active').map(function () { return String($(this).data('stars')); }).get(),
        rating = parseFloat($('input[name=rating]:checked').val()) || 0,
        amenities = $('input[name=amenity]:checked').map(function () { return this.value; }).get(),
        shown = 0;

    $rows.each(function () {
      var $row = $(this),
          price = +$row.data('price'),
          rowStars = +$row.data('stars'),
          has = String($row.data('amenities')).split(' '),
          ok = (low === PRICE_MIN || price >= low) &&          // ends of the slider = no limit
               (high === PRICE_MAX || price <= high) &&
               +$row.data('rating') >= rating &&
               (!stars.length || stars.some(function (s) { return starMatch(s, rowStars); })) &&
               amenities.every(function (a) { return has.indexOf(a) > -1; });
      $row.prop('hidden', !ok);
      if (ok) { shown++; }
    });

    $('.result-count strong').text(shown);
    $('.result-word').text(shown === 1 ? 'hotel' : 'hotels');
    $('.no-result').prop('hidden', shown > 0);
  }

  $('.star-tile button').on('click', function () {
    $(this).toggleClass('active').attr('aria-pressed', $(this).hasClass('active'));
    applyFilters();
  });
  $('input[name=rating], input[name=amenity]').on('change', applyFilters);

  $('.filter-clear').on('click', function () {
    $priceMin.val(PRICE_MIN);
    $priceMax.val(PRICE_MAX);
    updatePrice();
    $('.star-tile button').removeClass('active').attr('aria-pressed', 'false');
    $('input[name=rating][value="0"]').prop('checked', true);
    $('input[name=amenity]').prop('checked', false);
    applyFilters();
  });

  /* ---------- Thumbnail photo carousel (arrows, dots, swipe) ---------- */
  $('.photo-carousel').each(function () {
    var $box = $(this),
        $track = $box.find('.carousel-track'),
        total = $track.children('li').length,
        $dots = $box.find('.carousel-dots'),
        index = 0;

    if (total < 2) { $box.find('.carousel-prev, .carousel-next, .carousel-dots').remove(); return; }

    for (var n = 0; n < total; n++) {
      $dots.append('<button type="button" aria-label="Show photo ' + (n + 1) + ' of ' + total + '"></button>');
    }

    function go(to) {
      index = (to + total) % total;                  // loops round at both ends
      $track.css('transform', 'translateX(' + (-100 * index) + '%)');
      $dots.children().removeClass('active').attr('aria-current', 'false')
        .eq(index).addClass('active').attr('aria-current', 'true');
      $track.children('li').attr('aria-hidden', 'true').eq(index).attr('aria-hidden', 'false');
    }

    $box.on('click', '.carousel-prev', function () { go(index - 1); });
    $box.on('click', '.carousel-next', function () { go(index + 1); });
    $dots.on('click', 'button', function () { go($(this).index()); });

    // swipe on touch screens
    var startX = null, startY = null;
    $box.on('touchstart', function (e) {
      var t = e.originalEvent.touches[0];
      startX = t.clientX; startY = t.clientY;
    }).on('touchend', function (e) {
      if (startX === null) { return; }
      var t = e.originalEvent.changedTouches[0],
          dx = t.clientX - startX,
          dy = t.clientY - startY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { go(index + (dx < 0 ? 1 : -1)); }
      startX = null;
    });

    go(0);
  });

  /* ---------- Sort ---------- */
  $('.sort-select').on('change', function () {
    var by = String($(this).val());
    $($rows.get().sort(function (a, b) {
      var $a = $(a), $b = $(b);
      if (by === 'price-asc') { return $a.data('price') - $b.data('price'); }
      if (by === 'price-desc') { return $b.data('price') - $a.data('price'); }
      if (by === 'rating') { return $b.data('rating') - $a.data('rating'); }
      return $a.data('order') - $b.data('order');
    })).appendTo($list);
  });

  applyFilters();
});
