$(document).ready(function () {


  // Tabs: Itinerary / Include-Exclude / Policy / Tour Highlights
  var $tabs = $('.detail-tab [role=tab]');

  function showTab($tab) {
    $tabs.removeClass('active').attr({ 'aria-selected': 'false', tabindex: '-1' });
    $tab.addClass('active').attr({ 'aria-selected': 'true', tabindex: '0' });
    // li class lets the active tab grow on mobile (icon + name)
    $tabs.parent().removeClass('active');
    $tab.parent().addClass('active');
    $('.tab-panel').removeClass('active').attr('hidden', true);
    $('#' + $tab.attr('aria-controls')).addClass('active').removeAttr('hidden');
  }

  $tabs.on('click', function () {
    showTab($(this));
  }).on('keydown', function (event) {
    // arrow keys move between tabs
    var index = $tabs.index(this);
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      index = (index + (event.key === 'ArrowRight' ? 1 : -1) + $tabs.length) % $tabs.length;
      showTab($tabs.eq(index));
      $tabs.eq(index).trigger('focus');
    }
  });

  // Itinerary day wise expand / collapse
  $('.itinerary-head').on('click', function () {
    var $item = $(this).closest('.itinerary-item');
    var isOpen = !$item.hasClass('open');
    $item.toggleClass('open', isOpen);
    $(this).attr('aria-expanded', isOpen);
  });

  // Share: phone share sheet if available, otherwise copy the page link
  var $shareMsg = $('.share-msg');
  function shareMessage(text) {
    $shareMsg.text(text);
    clearTimeout($shareMsg.data('timer'));
    $shareMsg.data('timer', setTimeout(function () { $shareMsg.text(''); }, 3000));
  }

  $('.share-btn').on('click', function () {
    var shareData = { title: document.title, text: $('.detail-title h1').text() + ' tour package', url: window.location.href };
    if (navigator.share) {
      navigator.share(shareData).catch(function () {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(shareData.url).then(function () {
        shareMessage('Link copied to clipboard');
      }, function () {
        shareMessage('Copy this link: ' + shareData.url);
      });
    } else {
      shareMessage('Copy this link: ' + shareData.url);
    }
  });

  // Similar tour slider (Slick): 3 cards on desktop, 2 on tablet, 1 on mobile
  if ($.fn.slick) {
    $('.similar-slider').slick({
      arrows: true,
      dots: false,
      infinite: false,
      speed: 400,
      slidesToShow: 3,
      slidesToScroll: 1,
      responsive: [
        { breakpoint: 1181, settings: { slidesToShow: 2 } },
        { breakpoint: 768, settings: { slidesToShow: 1, dots: true } }
      ]
    });
  }

  // Mobile: fixed "Book Now" bar once the "Cost per Adult" box scrolls up out of view
  var $bookBar = $('.mobile-book-bar');
  var priceBox = document.querySelector('.price-box');
  if (priceBox && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      var entry = entries[0];
      // show only when the box has gone above the screen (not when it is still below)
      var show = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      $bookBar.toggleClass('show', show).attr('aria-hidden', !show);
      $bookBar.find('a').attr('tabindex', show ? '0' : '-1');
    }, { rootMargin: '-70px 0px 0px 0px' }).observe(priceBox);
  }

  // Clear an error as soon as the user types again
  $('.inline-form input').on('input', function () {
    $(this).closest('.inline-form').siblings('.form-msg.error').removeClass('error').text('');
  });

});
