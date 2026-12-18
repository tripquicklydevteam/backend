/* =========================================================
   Hotel detail page (/hotel-detail)
   Tabs, photo viewer, share, call back, mobile book bar
   ========================================================= */
$(function () {
  'use strict';


  /* ---------- Tabs: Rooms / Amenities / Location / Booking Policy ---------- */
  var $tabs = $('.detail-tab [role=tab]');

  function showTab($tab) {
    $tabs.removeClass('active').attr({ 'aria-selected': 'false', tabindex: '-1' });
    $tab.addClass('active').attr({ 'aria-selected': 'true', tabindex: '0' });
    $tabs.parent().removeClass('active');
    $tab.parent().addClass('active');           // lets the active tab grow on mobile
    $('.tab-panel').removeClass('active').attr('hidden', true);
    var $panel = $('#' + $tab.attr('aria-controls')).addClass('active').removeAttr('hidden');

    // Google map loads only the first time the Location tab is opened
    $panel.find('iframe[data-src]').each(function () {
      this.src = $(this).attr('data-src');
      $(this).removeAttr('data-src');
    });
  }

  $tabs.on('click', function () {
    showTab($(this));
  }).on('keydown', function (e) {
    var index = $tabs.index(this);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      index = (index + (e.key === 'ArrowRight' ? 1 : -1) + $tabs.length) % $tabs.length;
      showTab($tabs.eq(index));
      $tabs.eq(index).trigger('focus');
    }
  });

  function scrollToEl(el) {
    var top = $(el).offset().top - ($('.site-header').outerHeight() || 0) - 20;
    $('html, body').animate({ scrollTop: Math.max(0, top) }, 400);
  }

  // Open a room straight from a shared link: /hotel-detail#room-suite
  function openRoom(id) {
    var $row = $('#' + id);
    if (!$row.length || !$row.is('.room-table tr')) { return false; }
    showTab($('#tab-btn-rooms'));
    scrollToEl($row);
    $row.removeClass('flash');
    setTimeout(function () { $row.addClass('flash'); }, 10);
    return true;
  }
  if (window.location.hash) {
    var hash = window.location.hash.slice(1);
    if (!openRoom(hash) && $('#tab-btn-' + hash.replace(/^tab-/, '')).length) {
      showTab($('#tab-btn-' + hash.replace(/^tab-/, '')));
    }
  }

  // "Book Now" in the price box / mobile bar: open the Rooms tab so the guest picks a room
  $('a.book-btn[href="#tab-rooms"]').on('click', function (e) {
    e.preventDefault();
    showTab($('#tab-btn-rooms'));
    scrollToEl('.detail-tab');
  });

  /* ---------- Share: phone share sheet, otherwise copy the link ---------- */
  function shareMessage($msg, text) {
    $msg.text(text);
    clearTimeout($msg.data('timer'));
    $msg.data('timer', setTimeout(function () { $msg.text(''); }, 3000));
  }

  $('.share-btn').on('click', function () {
    var $btn = $(this),
        $msg = $btn.closest('.price-btn, .room-price').find('.share-msg'),
        roomId = $btn.closest('tr').attr('id'),
        hotel = $('.detail-title h1').text().trim(),
        url = window.location.href.split('#')[0] + (roomId ? '#' + roomId : ''),
        data = {
          title: document.title,
          text: $btn.data('share-title') ? $btn.data('share-title') + ' at ' + hotel : hotel,
          url: url
        };

    if (navigator.share) {
      navigator.share(data).catch(function () {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () {
        shareMessage($msg, 'Link copied to clipboard');
      }, function () {
        shareMessage($msg, 'Copy this link: ' + url);
      });
    } else {
      shareMessage($msg, 'Copy this link: ' + url);
    }
  });

  /* ---------- Mobile: fixed Book Now bar once the price box scrolls away ---------- */
  var $bookBar = $('.mobile-book-bar'),
      priceBox = document.querySelector('.price-box');
  if (priceBox && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      var entry = entries[0],
          show = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      $bookBar.toggleClass('show', show).attr('aria-hidden', !show);
      $bookBar.find('a').attr('tabindex', show ? '0' : '-1');
    }, { rootMargin: '-70px 0px 0px 0px' }).observe(priceBox);
  }

  /* ---------- Photo gallery + viewer ---------- */
  var $tiles = $('.gallery-grid button'),
      photos = $tiles.map(function () {
        var $img = $(this).find('img');
        return { src: $img.attr('src'), alt: $img.attr('alt') };
      }).get(),
      SHOWN = 5,                                  // photos visible in the grid on desktop
      dialog = document.querySelector('.gallery-lightbox'),
      $viewImg = $(dialog).find('img'),
      current = 0,
      lastFocus = null;

  if (photos.length > SHOWN) {
    $tiles.eq(SHOWN - 1).append('<span class="more-photos">+' + (photos.length - SHOWN) + ' Photos</span>')
      .attr('aria-label', 'View all ' + photos.length + ' photos');
  }

  function showPhoto(i) {
    current = (i + photos.length) % photos.length;
    $viewImg.attr({ src: photos[current].src, alt: photos[current].alt });
    $(dialog).find('.lightbox-caption').text(photos[current].alt);
    $(dialog).find('.lightbox-count').text((current + 1) + ' / ' + photos.length);
  }

  $tiles.on('click', function () {
    if (!dialog || typeof dialog.showModal !== 'function') { return; }
    lastFocus = this;
    showPhoto(+$(this).data('index'));
    dialog.showModal();
    $('body').addClass('no-scroll');
  });

  if (dialog) {
    $(dialog).on('click', '.lightbox-prev', function () { showPhoto(current - 1); })
      .on('click', '.lightbox-next', function () { showPhoto(current + 1); })
      .on('click', '.lightbox-close', function () { dialog.close(); })
      .on('click', function (e) { if (e.target === dialog) { dialog.close(); } })   // click on the dark backdrop
      .on('keydown', function (e) {
        if (e.key === 'ArrowLeft') { showPhoto(current - 1); }
        if (e.key === 'ArrowRight') { showPhoto(current + 1); }
      })
      .on('close', function () {
        $('body').removeClass('no-scroll');
        if (lastFocus) { lastFocus.focus(); }
      });

    // swipe on touch screens
    var startX = null;
    $(dialog).on('touchstart', function (e) { startX = e.originalEvent.touches[0].clientX; })
      .on('touchend', function (e) {
        if (startX === null) { return; }
        var dx = e.originalEvent.changedTouches[0].clientX - startX;
        if (Math.abs(dx) > 40) { showPhoto(current + (dx < 0 ? 1 : -1)); }
        startX = null;
      });
  }
});
