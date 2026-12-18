/* Applies light/dark mode before first paint (prevents a flash of the wrong theme). */
(function () {
  var root = document.documentElement;
  var mode = root.getAttribute('data-theme-default') || 'system';
  try {
    var stored = window.localStorage.getItem('tq-theme-mode');
    if (stored === 'light' || stored === 'dark' || stored === 'system') mode = stored;
  } catch (e) { /* storage unavailable */ }
  var dark = mode === 'dark' || (mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  root.setAttribute('data-theme-mode', mode);

  // Sidebar rail state (desktop/tablet). Saved choice wins; tablets default to collapsed.
  try {
    var pref = window.localStorage.getItem('tq-sidebar');
    var w = window.innerWidth;
    var collapsed = pref ? pref === 'collapsed' : w > 900 && w < 1200;
    if (collapsed) root.classList.add('sidebar-collapsed');
  } catch (e) { /* storage unavailable */ }
})();
