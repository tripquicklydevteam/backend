/* =========================================================
   Gallery page (/gallery)
   Image / Video tabs, photo album viewer, video player
   Open the video tab straight from a link: /gallery#videos
   ========================================================= */
$(function () {
  'use strict';


  /* ---------- Tabs: Image Gallery / Video Gallery ---------- */
  var $tabs = $('.gallery-tabs [role=tab]');

  // number of items on each tab
  $tabs.each(function () {
    $(this).find('.tab-count').text($('#' + $(this).attr('aria-controls')).find('.gallery-card').length);
  });

  function showTab($tab) {
    $tabs.removeClass('active').attr({ 'aria-selected': 'false', tabindex: '-1' });
    $tab.addClass('active').attr({ 'aria-selected': 'true', tabindex: '0' });
    $('.gallery-panel').attr('hidden', true);
    $('#' + $tab.attr('aria-controls')).removeAttr('hidden');
  }

  $tabs.on('click', function () {
    showTab($(this));
    history.replaceState(null, '', this.id === 'tab-btn-videos' ? '#videos' : window.location.pathname + window.location.search);
  }).on('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      var $next = $tabs.eq(($tabs.index(this) + 1) % $tabs.length);
      $next.trigger('click').trigger('focus');
    }
  });

  if (window.location.hash === '#videos') { showTab($('#tab-btn-videos')); }

  /* ---------- Viewer ---------- */
  var dialog = document.querySelector('.gallery-viewer'),
      $viewer = $(dialog),
      $img = $viewer.find('.viewer-img'),
      $frame = $viewer.find('.viewer-frame'),
      $thumbs = $viewer.find('.viewer-thumbs'),
      photos = [],
      current = 0,
      title = '',
      lastFocus = null;

  function openViewer(opener) {
    lastFocus = opener;
    $('body').addClass('no-scroll');
    if (typeof dialog.showModal === 'function') { dialog.showModal(); } else { $viewer.attr('open', true); }
  }

  function showPhoto(i) {
    current = (i + photos.length) % photos.length;
    $img.addClass('is-loading').attr('alt', title + ' - photo ' + (current + 1) + ' of ' + photos.length);
    var want = photos[current],
        pre = new Image();
    pre.onload = pre.onerror = function () {
      if (photos[current] !== want) { return; }   // user already moved to another photo
      $img.attr('src', want).removeClass('is-loading');
    };
    pre.src = want;
    $viewer.find('.viewer-count').text(photos.length > 1 ? (current + 1) + ' / ' + photos.length : '');
    var $active = $thumbs.find('button').removeClass('active').attr('aria-current', null)
      .eq(current).addClass('active').attr('aria-current', 'true');
    if ($active.length) { $active[0].scrollIntoView({ block: 'nearest', inline: 'center' }); }
  }

  // Photo album
  $('.album-open').on('click', function () {
    title = $(this).data('title');
    photos = String($(this).data('photos')).split('|');
    $viewer.removeClass('is-video is-facebook').addClass('is-photo').toggleClass('single', photos.length < 2);
    $viewer.find('#viewer-title').text(title);
    $frame.empty();
    $thumbs.html($.map(photos, function (src, i) {
      return '<li><button type="button" aria-label="Photo ' + (i + 1) + '"><img src="' + src + '" alt="" loading="lazy"></button></li>';
    }).join(''));
    openViewer(this);
    showPhoto(0);
  });

  $thumbs.on('click', 'button', function () { showPhoto($thumbs.find('button').index(this)); });
  $viewer.on('click', '.viewer-prev', function () { showPhoto(current - 1); })
    .on('click', '.viewer-next', function () { showPhoto(current + 1); });

  // Video (YouTube starts playing, Facebook shows the post)
  $('.video-open').on('click', function () {
    var kind = $(this).data('kind'),
        src = String($(this).data('src'));
    if (kind === 'youtube') { src += (src.indexOf('?') > -1 ? '&' : '?') + 'autoplay=1&rel=0'; }
    photos = [];
    $viewer.removeClass('is-photo single').addClass('is-video').toggleClass('is-facebook', kind === 'facebook');
    $viewer.find('#viewer-title').text($(this).data('title'));
    $viewer.find('.viewer-count').text('');
    $thumbs.empty();
    $frame.html($('<iframe>', {
      src: src,
      title: $(this).data('title'),
      allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
      allowfullscreen: true
    }));
    openViewer(this);
  });

  // Close: button, dark backdrop, Escape. Removing the iframe stops the video.
  $viewer.on('click', '.viewer-close', function () { dialog.close(); })
    .on('click', function (e) { if (e.target === dialog) { dialog.close(); } })
    .on('close', function () {
      if (dialog.open) { return; }                 // late close event after the viewer was opened again
      $frame.empty();
      $img.attr('src', '');
      $('body').removeClass('no-scroll');
      if (lastFocus) { lastFocus.focus(); }
    })
    .on('keydown', function (e) {
      if (!photos.length) { return; }
      if (e.key === 'ArrowLeft') { showPhoto(current - 1); }
      if (e.key === 'ArrowRight') { showPhoto(current + 1); }
    });

  // Swipe between photos on touch screens
  var startX = null;
  $viewer.find('.viewer-stage').on('touchstart', function (e) { startX = e.originalEvent.touches[0].clientX; })
    .on('touchend', function (e) {
      if (startX === null || photos.length < 2) { return; }
      var dx = e.originalEvent.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 40) { showPhoto(current + (dx < 0 ? 1 : -1)); }
      startX = null;
    });
});
