/* =========================================================
   About Us page (/about-us)
   Mobile menu + counters that count up when they scroll into view
   ========================================================= */
$(function () {
  'use strict';


  /* ---------- Counters: 0 -> data-count (final number is already in the HTML) ---------- */
  var $counts = $('.about-stats .count'),
      reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function format(n) { return Math.round(n).toLocaleString('en-IN'); }

  function countUp(el) {
    var end = +$(el).data('count'),
        start = null,
        DURATION = 1600;
    function step(time) {
      if (start === null) { start = time; }
      var p = Math.min((time - start) / DURATION, 1),
          eased = 1 - Math.pow(1 - p, 3);           // slows down at the end
      el.textContent = format(end * eased);
      if (p < 1) { requestAnimationFrame(step); }
    }
    requestAnimationFrame(step);
  }

  $counts.each(function () { this.textContent = format(+$(this).data('count')); });

  var strip = document.querySelector('.about-stats');
  if (strip && !reduceMotion && 'IntersectionObserver' in window) {
    var observer = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) { return; }
      $counts.each(function () { countUp(this); });
      observer.disconnect();                          // only once
    }, { threshold: 0.4 });
    observer.observe(strip);
  }
});
