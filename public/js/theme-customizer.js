/* Theme customizer — live preview of CSS custom properties before saving. */
(function () {
  'use strict';
  const { $, $$ } = window.TQ;
  const root = document.documentElement;
  const form = $('#theme-form');
  if (!form) return;

  const FONT_STACKS = {
    Inter: "'Inter', system-ui, sans-serif",
    'Plus Jakarta Sans': "'Plus Jakarta Sans', system-ui, sans-serif",
    Roboto: "'Roboto', system-ui, sans-serif",
    'JetBrains Mono': "'JetBrains Mono', ui-monospace, monospace",
    'IBM Plex Sans': "'IBM Plex Sans', system-ui, sans-serif",
    'DM Sans': "'DM Sans', system-ui, sans-serif",
    'System UI': "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  };
  const DENSITY = { compact: 0.8, comfortable: 1, spacious: 1.25 };
  const loadedFonts = new Set();

  const hexOk = (v) => /^#[0-9a-fA-F]{6}$/.test(v);
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const contrast = (hex) => {
    const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#0b0d12' : '#ffffff';
  };

  function loadFont(family) {
    if (family === 'System UI' || loadedFonts.has(family)) return;
    loadedFonts.add(family);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@400;500;600;700&display=swap`;
    document.head.appendChild(link);
  }

  function apply() {
    const v = (n) => form.elements[n]?.value;
    const radio = (n) => form.querySelector(`input[name="${n}"]:checked`)?.value;
    const p = v('primaryColor'); const s = v('secondaryColor'); const sb = v('sidebarColor'); const sf = v('surfaceColor');
    if (hexOk(p)) { root.style.setProperty('--tq-primary', p); root.style.setProperty('--tq-primary-rgb', rgb(p).join(', ')); root.style.setProperty('--tq-primary-contrast', contrast(p)); }
    if (hexOk(s)) { root.style.setProperty('--tq-secondary', s); root.style.setProperty('--tq-secondary-rgb', rgb(s).join(', ')); }
    if (hexOk(sb)) { root.style.setProperty('--tq-sidebar', sb); root.style.setProperty('--tq-sidebar-text', contrast(sb)); }
    if (hexOk(sf)) root.style.setProperty('--tq-surface-light', sf);
    const font = v('fontFamily');
    loadFont(font);
    root.style.setProperty('--tq-font', FONT_STACKS[font] || FONT_STACKS.Inter);
    root.style.setProperty('--tq-font-size', `${v('baseFontSize')}px`);
    root.style.setProperty('--tq-radius', `${v('borderRadius')}px`);
    root.style.setProperty('--tq-density', String(DENSITY[radio('density')] ?? 1));
    $('#baseFontSize-out').textContent = `${v('baseFontSize')}px`;
    $('#borderRadius-out').textContent = `${v('borderRadius')}px`;
    const sbStyle = radio('sidebarStyle');
    if (sbStyle) root.setAttribute('data-sidebar', sbStyle);
    const mode = radio('mode');
    if (mode) {
      const dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.setAttribute('data-theme', dark ? 'dark' : 'light');
    }
  }

  // colour picker ⇄ hex input sync
  $$('[data-color-for]', form).forEach((picker) => {
    const input = form.elements[picker.dataset.colorFor];
    picker.addEventListener('input', () => { input.value = picker.value; apply(); });
    input.addEventListener('input', () => { if (hexOk(input.value)) picker.value = input.value; apply(); });
  });
  $$('[data-swatch]', form).forEach((sw) => sw.addEventListener('click', () => {
    const input = form.elements[sw.dataset.swatch];
    input.value = sw.dataset.value;
    form.querySelector(`[data-color-for="${sw.dataset.swatch}"]`).value = sw.dataset.value;
    apply();
  }));
  form.addEventListener('input', apply);
  form.addEventListener('change', apply);
  form.addEventListener('submit', () => {
    // Saving the default mode: clear the per-browser override so the new default applies.
    try { localStorage.removeItem('tq-theme-mode'); } catch { /* ignore */ }
  });
})();
