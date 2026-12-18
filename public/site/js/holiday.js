$(document).ready(function () {


  // Banner search - city suggestion dropdown
  // (static list for now; backend API will replace it later)
  var mainCities = {
    from: [
      { name: 'Kolkata', state: 'West Bengal' },
      { name: 'Delhi', state: 'Delhi' },
      { name: 'Mumbai', state: 'Maharashtra' },
      { name: 'Bangalore', state: 'Karnataka' },
      { name: 'Chennai', state: 'Tamil Nadu' },
      { name: 'Hyderabad', state: 'Telangana' },
      { name: 'Pune', state: 'Maharashtra' },
      { name: 'Ahmedabad', state: 'Gujarat' },
      { name: 'Guwahati', state: 'Assam' },
      { name: 'Siliguri', state: 'West Bengal' }
    ],
    to: [
      { name: 'Goa', state: 'India' },
      { name: 'Darjeeling', state: 'West Bengal' },
      { name: 'Gangtok', state: 'Sikkim' },
      { name: 'Kashmir', state: 'Jammu & Kashmir' },
      { name: 'Andaman', state: 'Andaman & Nicobar' },
      { name: 'Manali', state: 'Himachal Pradesh' },
      { name: 'Kerala', state: 'India' },
      { name: 'Puri', state: 'Odisha' },
      { name: 'Thailand', state: 'International' },
      { name: 'Dubai', state: 'International' }
    ]
  };

  function renderCities($field, keyword) {
    var $input = $field.find('input');
    var $list = $field.find('.city-suggest');
    var cities = mainCities[$input.data('city-type')] || [];
    var search = String(keyword || '').trim().toLowerCase();

    var matched = $.grep(cities, function (city) {
      return city.name.toLowerCase().indexOf(search) > -1;
    });

    $list.empty().append('<li class="suggest-title">' + (search ? 'Matching cities' : 'Popular cities') + '</li>');

    if (matched.length === 0) {
      $list.append('<li class="suggest-empty">No city found</li>');
    }
    $.each(matched, function (i, city) {
      $list.append('<li><a href="#" data-city="' + city.name + '">' + city.name + '<small>' + city.state + '</small></a></li>');
    });

    $list.addClass('show');
  }

  // Close every open dropdown in the search form (city, date, guest)
  function closeCities() {
    $('.city-suggest').removeClass('show');
    $('.drop-field').removeClass('open').find('> input[readonly]').attr('aria-expanded', 'false');
  }

  $('.city-field input')
    .on('focus', function () {
      var input = this;
      // select current value so typing replaces it (after mouseup)
      setTimeout(function () { input.select(); }, 0);
    })
    .on('focus click', function () {
      if ($(this).siblings('.city-suggest').hasClass('show')) { return; }
      closeCities();
      // show full list on open, filter once the user types
      renderCities($(this).closest('.city-field'), '');
    })
    .on('input', function () {
      renderCities($(this).closest('.city-field'), $(this).val());
    })
    .on('keydown', function (event) {
      var $list = $(this).siblings('.city-suggest');
      var $items = $list.find('li a');
      var $current = $items.filter('.focus');
      var index = $items.index($current);

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!$list.hasClass('show')) { renderCities($(this).closest('.city-field'), $(this).val()); return; }
        index = event.key === 'ArrowDown' ? Math.min(index + 1, $items.length - 1) : Math.max(index - 1, 0);
        $items.removeClass('focus').eq(index).addClass('focus')[0].scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && $current.length) {
        event.preventDefault();
        $current.trigger('click');
      } else if (event.key === 'Escape' || event.key === 'Tab') {
        closeCities();
      }
    });

  $('.city-suggest').on('mousedown', 'a', function (event) {
    event.preventDefault(); // keep focus on the input
  }).on('click', 'a', function (event) {
    event.preventDefault();
    var $field = $(this).closest('.city-field');
    $field.find('input').val($(this).data('city'));
    closeCities();
    // move to the next field for faster entry
    $field.next('li').find('input, select').first().trigger('focus');
  });

  $(document).on('click', function (event) {
    if (!$(event.target).closest('.city-field, .drop-field').length) { closeCities(); }
  });

  // Date + Guest fields: 1st click opens, 2nd click closes (arrow flips via .open)
  $('.drop-field > input[readonly]')
    .on('click', function () {
      var $field = $(this).closest('.drop-field');
      var wasOpen = $field.hasClass('open');
      closeCities();
      if (!wasOpen) {
        if ($field.hasClass('date-field')) { renderCalendar(); }
        $field.addClass('open');
        $(this).attr('aria-expanded', 'true');
      }
    })
    .on('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault();
        if (!$(this).closest('.drop-field').hasClass('open')) { $(this).trigger('click'); }
      } else if (event.key === 'Escape') {
        closeCities();
      }
    });

  // Guest list: 1 to 10
  var $guestField = $('.guest-field');
  var $guestList = $guestField.find('.guest-list');
  for (var g = 1; g <= 10; g++) {
    $guestList.append('<li role="option"><a href="#" data-value="' + g + '">' + g + (g === 1 ? ' Adult' : ' Adults') + '</a></li>');
  }
  function markGuest() {
    var current = $guestField.find('input[type=hidden]').val();
    $guestList.find('a').removeClass('selected').filter('[data-value="' + current + '"]').addClass('selected');
  }
  markGuest();

  $guestList.on('click', 'a', function (event) {
    event.preventDefault();
    $guestField.find('input[readonly]').val($(this).text());
    $guestField.find('input[type=hidden]').val($(this).data('value'));
    markGuest();
    closeCities();
    $guestField.find('input[readonly]').trigger('focus');
  });

  // Starting date: custom calendar (past dates disabled)
  var $dateField = $('.date-field');
  var $dateInput = $dateField.find('input');
  var $calendar = $dateField.find('.calendar');
  var monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var today = new Date();
  today.setHours(0, 0, 0, 0);

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function formatDate(d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function parseDate(text) {
    var p = String(text).split('/');
    if (p.length !== 3) { return null; }
    var d = new Date(+p[2], +p[1] - 1, +p[0]);
    return isNaN(d.getTime()) ? null : d;
  }

  // default: tomorrow, if no date is set
  var selectedDate = parseDate($dateInput.val());
  if (!selectedDate || selectedDate < today) {
    selectedDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    $dateInput.val(formatDate(selectedDate));
  }
  var viewMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);

  function renderCalendar() {
    var year = viewMonth.getFullYear();
    var month = viewMonth.getMonth();
    var firstDay = new Date(year, month, 1).getDay();
    var totalDays = new Date(year, month + 1, 0).getDate();
    var isCurrentMonth = year === today.getFullYear() && month === today.getMonth();
    var html = '';

    html += '<div class="cal-head">';
    html += '<button type="button" class="cal-prev" aria-label="Previous month"' + (isCurrentMonth ? ' disabled' : '') + '></button>';
    html += '<strong>' + monthNames[month] + ' ' + year + '</strong>';
    html += '<button type="button" class="cal-next" aria-label="Next month"></button>';
    html += '</div>';
    html += '<div class="cal-week"><span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span></div>';
    html += '<div class="cal-days">';
    for (var e = 0; e < firstDay; e++) { html += '<span></span>'; }
    for (var day = 1; day <= totalDays; day++) {
      var date = new Date(year, month, day);
      var cls = [];
      if (date.getTime() === today.getTime()) { cls.push('today'); }
      if (date.getTime() === selectedDate.getTime()) { cls.push('selected'); }
      html += '<button type="button" data-day="' + day + '" class="' + cls.join(' ') + '"' + (date < today ? ' disabled' : '') + '>' + day + '</button>';
    }
    html += '</div>';
    $calendar.html(html);
  }

  $calendar.on('click', 'button', function (event) {
    // panel is re-rendered, so stop the outside-click handler from closing it
    event.stopPropagation();
    var $btn = $(this);
    if ($btn.hasClass('cal-prev')) {
      viewMonth.setMonth(viewMonth.getMonth() - 1);
      renderCalendar();
    } else if ($btn.hasClass('cal-next')) {
      viewMonth.setMonth(viewMonth.getMonth() + 1);
      renderCalendar();
    } else {
      selectedDate = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), $btn.data('day'));
      $dateInput.val(formatDate(selectedDate));
      closeCities();
      $dateInput.trigger('focus');
    }
  });

  var mobileQuery = window.matchMedia('(max-width: 767px)');

  // Mobile trip summary: "Kolkata to Goa" follows the city fields
  function updateSummary() {
    $('.summary-from').text(String($('#starting-from').val()).trim() || 'Anywhere');
    $('.summary-to').text(String($('#going-to').val()).trim() || 'Anywhere');
  }
  $('#starting-from, #going-to').on('input change', updateSummary);
  $('.city-suggest').on('click', 'a', updateSummary);
  updateSummary();

  // Mobile: Edit opens / closes the search form
  var $searchForm = $('.banner-search');
  $('.summary-edit').on('click', function () {
    var isOpen = !$searchForm.hasClass('expanded');
    $(this).attr('aria-expanded', isOpen);
    // swap "Kolkata to Goa" + Edit  <->  "Edit Your Search" + Close
    $(this).closest('.trip-summary').toggleClass('editing', isOpen);
    closeCities();
    $searchForm.removeClass('expand-done').toggleClass('expanded', isOpen);
    // let dropdowns overflow once the form has finished opening
    if (isOpen) {
      setTimeout(function () { if ($searchForm.hasClass('expanded')) { $searchForm.addClass('expand-done'); } }, 400);
      if (window.scrollY > 0) { $('html, body').animate({ scrollTop: 0 }, 300); }
    }
  });

  // Mobile: "More Category" dropdown
  var $categoryToggle = $('.category-toggle');
  function setCategory(isOpen) {
    $categoryToggle.attr('aria-expanded', isOpen).siblings('ul').toggleClass('open', isOpen);
  }
  $categoryToggle.on('click', function () {
    setCategory($(this).attr('aria-expanded') !== 'true');
  });

  // Filter panel toggle (tablet: drops down / mobile: slides in from the left)
  function setFilter(isOpen) {
    $('.filter-panel').toggleClass('open', isOpen);
    $('.filter-toggle').attr({ 'aria-expanded': isOpen, 'aria-label': isOpen ? 'Close filters' : 'Filters' });
    $('section.tour-list').toggleClass('filter-open', isOpen);
    $('body').toggleClass('no-scroll', isOpen && mobileQuery.matches);
  }
  $('.filter-toggle').on('click', function () {
    setFilter(!$('.filter-panel').hasClass('open'));
  });

  // Mobile: tap outside closes the filter panel and category dropdown
  $(document).on('click', function (event) {
    var $target = $(event.target);
    if (!$target.closest('.tour-category').length) { setCategory(false); }
    if (mobileQuery.matches && $('.filter-panel').hasClass('open') && !$target.closest('.filter-panel, .filter-toggle').length) {
      setFilter(false);
    }
  });
  $(document).on('keydown', function (event) {
    if (event.key === 'Escape' && mobileQuery.matches && $('.filter-panel').hasClass('open')) { setFilter(false); }
  });
  // leaving mobile size: release the scroll lock
  $(window).on('resize', function () {
    if (!mobileQuery.matches) { $('body').removeClass('no-scroll'); }
  });

  // Tour duration - two thumb range slider
  $('.range-slider').each(function () {
    var $slider = $(this);
    var $minInput = $slider.find('.range-min');
    var $maxInput = $slider.find('.range-max');
    var $fill = $slider.find('.range-fill');
    var $value = $slider.next('.range-value');
    var min = parseInt($slider.data('min'), 10);
    var max = parseInt($slider.data('max'), 10);

    function updateRange(changed) {
      var low = parseInt($minInput.val(), 10);
      var high = parseInt($maxInput.val(), 10);

      // Thumbs must not cross each other
      if (low > high) {
        if (changed === 'min') { low = high; $minInput.val(low); }
        else { high = low; $maxInput.val(high); }
      }

      var leftPercent = ((low - min) / (max - min)) * 100;
      var rightPercent = 100 - ((high - min) / (max - min)) * 100;
      $fill.css({ left: leftPercent + '%', right: rightPercent + '%' });

      // Keep the moved thumb on top so both can always be dragged
      $minInput.css('z-index', low >= max - 1 ? 3 : 2);
      $maxInput.css('z-index', 2);

      $value.find('.range-min-text').text(low + 'N');
      $value.find('.range-max-text').text(high + 'N');
    }

    $minInput.on('input', function () { updateRange('min'); });
    $maxInput.on('input', function () { updateRange('max'); });
    updateRange();
  });

  // Hotel category / Train-Flight tiles (multi select)
  $('.count-tile button').on('click', function () {
    $(this).toggleClass('active');
    $(this).attr('aria-pressed', $(this).hasClass('active'));
  });

});
