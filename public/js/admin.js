/* ═══════════════════════════════════════════════════════════════════════════
   Trip Quickly CMS — shared admin runtime
   fetch helper (CSRF), toasts, confirmations, Cmd/Ctrl+K search, theme toggle,
   drawers/modals, RBAC matrix helpers, clipboard.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const csrf = () => $('meta[name="csrf-token"]')?.content || '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // ── fetch helper ────────────────────────────────────────────────────────────
  async function api(url, { method = 'GET', body, headers = {}, raw = false } = {}) {
    const opts = {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'x-requested-with': 'fetch', 'x-csrf-token': csrf(), ...headers },
    };
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    if (raw) return res;
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) {
      const err = new Error(data?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.details = data?.error?.details || {};
      err.body = data; // the whole answer (some carry extra data with the error)
      throw err;
    }
    return data;
  }

  // ── App time zone (APP_TIMEZONE, default Asia/Kolkata) ─────────────────────
  // Dates are stored in UTC; the admin always shows and enters them in this zone,
  // whatever time zone the browser / computer is set to.
  const tz = (() => {
    let zone = $('meta[name="app-timezone"]')?.content || 'Asia/Kolkata';
    try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); } catch { zone = 'Asia/Kolkata'; }
    const pad = (n) => String(n).padStart(2, '0');
    const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
    /** Wall-clock parts of `date` in the app zone. */
    const parts = (date) => {
      const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
      return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
    };
    /** Zone offset (ms) at `date`, e.g. +05:30 → 19 800 000. */
    const offset = (date) => { const p = parts(date); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - (date.getTime() - date.getMilliseconds()); };
    /** Date for a wall-clock time in the app zone. */
    const fromParts = (y, m, d, h = 0, mi = 0) => {
      const guess = Date.UTC(y, m - 1, d, h, mi);
      let t = guess - offset(new Date(guess));
      t = guess - offset(new Date(t)); // second pass handles DST changes
      return new Date(t);
    };
    return {
      zone,
      parts,
      fromParts,
      /** "YYYY-MM-DDTHH:mm" for <input type="datetime-local">, in the app zone. */
      toInput(value) {
        if (!value) return '';
        const date = value instanceof Date ? value : new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        const p = parts(date);
        return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
      },
      /** Parse an <input type="datetime-local"> value as app-zone time → Date (or null). */
      fromInput(str) {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(str || ''));
        return m ? fromParts(+m[1], +m[2], +m[3], +m[4], +m[5]) : null;
      },
      format(value, opts = { dateStyle: 'medium', timeStyle: 'short' }) {
        const date = value instanceof Date ? value : new Date(value);
        return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { ...opts, timeZone: zone }).format(date);
      },
    };
  })();

  // ── toasts ──────────────────────────────────────────────────────────────────
  function toast(message, type = 'info', timeout = 4200, opts = {}) {
    const host = $('#toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = `<div style="flex:1">${esc(message)}</div>${opts.undo ? '<button type="button" class="toast-action" data-undo>Undo</button>' : ''}<button class="icon-btn-ghost" data-dismiss style="color:var(--text-3);opacity:1" aria-label="Dismiss">✕</button>`;
    const close = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 200); };
    el.querySelector('[data-dismiss]').addEventListener('click', close);
    // "Undo" (e.g. after moving an entry to the Trash) → POST the restore URL, then reload.
    el.querySelector('[data-undo]')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const res = await api(opts.undo, { method: 'POST', body: {} });
        close();
        if (res && res.redirect) window.location.href = res.redirect;
        else window.location.reload();
      } catch (err) {
        toast(err.message, 'error');
        e.currentTarget.disabled = false;
      }
    });
    host.appendChild(el);
    if (timeout) setTimeout(close, timeout);
  }

  /** Flatten server validation details into readable lines. */
  function errorLines(err) {
    const e = err?.details?.errors;
    if (!e) return [err.message];
    const out = [];
    const walk = (obj, prefix = '') => {
      if (typeof obj === 'string') return out.push(prefix ? `${prefix}: ${obj}` : obj);
      if (Array.isArray(obj)) return obj.forEach((v) => walk(v, prefix));
      Object.entries(obj || {}).forEach(([k, v]) => walk(v, prefix ? `${prefix}.${k}` : k));
    };
    walk(e);
    return out.length ? out : [err.message];
  }

  // ── overlays: modals & drawers ──────────────────────────────────────────────
  function openOverlay(el) {
    el.hidden = false;
    document.body.style.overflow = 'hidden';
    setTimeout(() => $('input:not([type=hidden]), select, textarea, button', el)?.focus(), 30);
  }
  function closeOverlay(el) {
    el.hidden = true;
    if (!$$('.overlay:not([hidden])').length) document.body.style.overflow = '';
  }
  function openDrawer(id) {
    const d = document.getElementById(id);
    if (d) d.classList.add('open');
  }

  document.addEventListener('click', (e) => {
    const closeModal = e.target.closest('[data-close-modal]');
    if (closeModal) return closeOverlay(closeModal.closest('.overlay'));
    if (e.target.classList?.contains('overlay')) return closeOverlay(e.target);
    const od = e.target.closest('[data-open-drawer]');
    if (od) return openDrawer(od.dataset.openDrawer);
    const cd = e.target.closest('[data-close-drawer]');
    if (cd) return cd.closest('.drawer')?.classList.remove('open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = $$('.overlay:not([hidden])').pop();
    if (open) return closeOverlay(open);
    $$('.drawer.open').forEach((d) => d.classList.remove('open'));
  });

  // ── confirmations ───────────────────────────────────────────────────────────
  document.addEventListener('submit', (e) => {
    const form = e.target;
    const submitter = e.submitter;
    const msg = submitter?.dataset.confirm || (!submitter?.hasAttribute('formaction') ? form.dataset.confirm : null);
    if (msg && !window.confirm(msg)) {
      e.preventDefault();
      return;
    }
    if (submitter && submitter.classList.contains('btn')) setTimeout(() => submitter.classList.add('is-loading'), 0);
  });

  // Auto-submit filter selects
  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-autosubmit]')) e.target.form?.requestSubmit();
  });

  // ── bulk selection (list checkboxes → [data-bulk-form]) ─────────────────────
  function syncBulk() {
    const form = $('[data-bulk-form]');
    if (!form) return;
    const items = $$('[data-bulk-item]');
    const n = items.filter((i) => i.checked).length;
    const all = $('[data-select-all]');
    if (all) { all.checked = n > 0 && n === items.length; all.indeterminate = n > 0 && n < items.length; }
    $$('[data-bulk-submit]', form).forEach((b) => { b.disabled = n === 0; });
    const label = $('[data-bulk-count]', form);
    if (label) label.textContent = `${n} selected`;
    form.classList.toggle('has-selection', n > 0);
    $$('[data-bulk-item]').forEach((i) => i.closest('tr')?.classList.toggle('is-selected', i.checked));
  }
  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-select-all]')) $$('[data-bulk-item]').forEach((i) => { i.checked = e.target.checked; });
    if (e.target.matches('[data-select-all], [data-bulk-item]')) syncBulk();
  });
  syncBulk();

  // Show stored times (e.g. scheduled publish dates) in the app time zone.
  $$('[data-local-time]').forEach((el) => {
    const d = new Date(el.dataset.localTime);
    if (!Number.isNaN(d.getTime())) el.textContent = tz.format(d);
  });

  // ── theme toggle ────────────────────────────────────────────────────────────
  const root = document.documentElement;
  function syncThemeIcons() {
    const dark = root.getAttribute('data-theme') === 'dark';
    $$('[data-icon-light]').forEach((el) => { el.hidden = dark; });
    $$('[data-icon-dark]').forEach((el) => { el.hidden = !dark; });
  }
  // Light / Dark / System (top-bar menu). The choice is kept per browser (localStorage).
  const systemDark = () => Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  function applyMode(mode) {
    root.setAttribute('data-theme-mode', mode);
    root.setAttribute('data-theme', mode === 'dark' || (mode === 'system' && systemDark()) ? 'dark' : 'light');
    $$('[data-theme-set]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeSet === mode)));
    syncThemeIcons();
  }
  $$('[data-theme-set]').forEach((btn) => btn.addEventListener('click', () => {
    const mode = btn.dataset.themeSet;
    try { localStorage.setItem('tq-theme-mode', mode); } catch { /* ignore */ }
    root.classList.add('theme-switching'); // no colour transitions while switching
    applyMode(mode);
    setTimeout(() => root.classList.remove('theme-switching'), 50);
    btn.closest('details')?.removeAttribute('open');
  }));
  // Old single toggle (kept for pages that still have one).
  $$('[data-theme-toggle]').forEach((btn) => btn.addEventListener('click', () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('tq-theme-mode', next); } catch { /* ignore */ }
    applyMode(next);
  }));
  // Close the menu on outside click / Escape.
  document.addEventListener('click', (ev) => { $$('[data-theme-menu][open]').forEach((d) => { if (!d.contains(ev.target)) d.removeAttribute('open'); }); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') $$('[data-theme-menu][open]').forEach((d) => { d.removeAttribute('open'); d.querySelector('summary')?.focus(); }); });
  applyMode(root.getAttribute('data-theme-mode') || 'system');
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if ((root.getAttribute('data-theme-mode') || 'system') === 'system') applyMode('system');
  });

  // ── Sidebar scroller: edge fades, scroll memory, keep active link visible ──
  (function sidebarScroller() {
    const nav = $('#sidebar .nav');
    if (!nav) return;
    const KEY = 'tq-nav-scroll';
    let scrollTimer = null;

    const update = () => {
      const max = nav.scrollHeight - nav.clientHeight;
      nav.classList.toggle('can-scroll-up', nav.scrollTop > 2);
      nav.classList.toggle('can-scroll-down', max - nav.scrollTop > 2);
    };

    // Restore the previous position instantly (no smooth animation on load).
    try {
      const saved = Number(sessionStorage.getItem(KEY));
      if (saved) {
        nav.style.scrollBehavior = 'auto';
        nav.scrollTop = saved;
        requestAnimationFrame(() => { nav.style.scrollBehavior = ''; });
      }
    } catch { /* storage unavailable */ }

    // Make sure the current page's link is visible.
    const active = $('.nav-link.active', nav);
    if (active) {
      const a = active.getBoundingClientRect();
      const n = nav.getBoundingClientRect();
      if (a.top < n.top + 32 || a.bottom > n.bottom - 32) {
        nav.style.scrollBehavior = 'auto';
        nav.scrollTop += a.top - n.top - n.height / 2 + a.height / 2;
        requestAnimationFrame(() => { nav.style.scrollBehavior = ''; });
      }
    }

    nav.addEventListener('scroll', () => {
      update();
      nav.classList.add('is-scrolling');
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        nav.classList.remove('is-scrolling');
        try { sessionStorage.setItem(KEY, String(Math.round(nav.scrollTop))); } catch { /* ignore */ }
      }, 600);
    }, { passive: true });
    window.addEventListener('beforeunload', () => {
      try { sessionStorage.setItem(KEY, String(Math.round(nav.scrollTop))); } catch { /* ignore */ }
    });
    if ('ResizeObserver' in window) new ResizeObserver(update).observe(nav);
    window.addEventListener('resize', update);
    update();
  })();

  // ── mobile sidebar ──────────────────────────────────────────────────────────
  // ── Sidebar controller ────────────────────────────────────────────────────
  //  ≤ 900px  → off-canvas drawer (backdrop, Esc, swipe-left, closes on navigation)
  //  > 900px  → collapsible icon rail (state saved in localStorage)
  //  Shortcut: Ctrl+\ (⌘+\ on Mac) toggles in either mode.
  const sidebarEl = $('#sidebar');
  const backdrop = $('.sidebar-backdrop');
  const toggles = $$('[data-toggle-sidebar]');
  const mqDrawer = window.matchMedia('(max-width: 900px)');
  const isDrawer = () => mqDrawer.matches;
  const isCollapsed = () => root.classList.contains('sidebar-collapsed');

  function syncToggles() {
    const drawer = isDrawer();
    const expanded = drawer ? sidebarEl?.classList.contains('open') : !isCollapsed();
    toggles.forEach((t) => {
      t.setAttribute('aria-expanded', String(Boolean(expanded)));
      t.setAttribute('aria-label', drawer ? (expanded ? 'Close menu' : 'Open menu') : expanded ? 'Collapse sidebar' : 'Expand sidebar');
    });
    root.classList.toggle('sidebar-drawer-mode', drawer);
    // Tooltips for icon-only links while collapsed.
    $$('#sidebar .nav-link, #sidebar .brand, #sidebar .sidebar-foot a, #sidebar .sidebar-foot button').forEach((a) => {
      if (!drawer && isCollapsed()) {
        if (!a.title) { a.title = a.textContent.trim().replace(/\s+/g, ' ') || a.getAttribute('aria-label') || ''; a.dataset.autoTitle = '1'; }
      } else if (a.dataset.autoTitle) {
        a.removeAttribute('title');
        delete a.dataset.autoTitle;
      }
    });
  }

  function setDrawer(open) {
    if (!sidebarEl) return;
    sidebarEl.classList.toggle('open', open);
    if (backdrop) backdrop.hidden = !open;
    root.classList.toggle('sidebar-open', open);
    if (open) {
      sidebarEl.setAttribute('aria-modal', 'true');
      sidebarEl.setAttribute('role', 'dialog');
      setTimeout(() => sidebarEl.querySelector('.nav-link.active, .nav-link')?.focus({ preventScroll: true }), 60);
    } else {
      sidebarEl.removeAttribute('aria-modal');
      sidebarEl.removeAttribute('role');
    }
    syncToggles();
  }

  function setCollapsed(collapsed) {
    root.classList.add('sidebar-animating');
    root.classList.toggle('sidebar-collapsed', collapsed);
    try { localStorage.setItem('tq-sidebar', collapsed ? 'collapsed' : 'expanded'); } catch { /* ignore */ }
    setTimeout(() => root.classList.remove('sidebar-animating'), 320);
    syncToggles();
  }

  const toggleSidebar = () => (isDrawer() ? setDrawer(!sidebarEl?.classList.contains('open')) : setCollapsed(!isCollapsed()));
  toggles.forEach((b) => b.addEventListener('click', toggleSidebar));
  backdrop?.addEventListener('click', () => setDrawer(false));
  sidebarEl?.addEventListener('click', (e) => { if (isDrawer() && e.target.closest('a')) setDrawer(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isDrawer() && sidebarEl?.classList.contains('open')) { setDrawer(false); toggles[0]?.focus(); }
    if (e.key === '\\' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); toggleSidebar(); }
  });
  // Leaving drawer mode (rotate / resize) must never leave a stuck backdrop or scroll lock.
  const onModeChange = () => { if (!isDrawer()) setDrawer(false); else syncToggles(); };
  if (mqDrawer.addEventListener) mqDrawer.addEventListener('change', onModeChange);
  else if (mqDrawer.addListener) mqDrawer.addListener(onModeChange); // Safari < 14
  // Back/forward cache restores (Safari, Chrome) can bring a page back with the drawer open.
  window.addEventListener('pageshow', () => setDrawer(false));
  // Swipe left on the open drawer to close it.
  let touchX = null;
  let touchY = null;
  sidebarEl?.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }, { passive: true });
  sidebarEl?.addEventListener('touchend', (e) => {
    if (touchX === null || !isDrawer()) return;
    const dx = touchX - e.changedTouches[0].clientX;
    const dy = Math.abs(touchY - e.changedTouches[0].clientY);
    if (dx > 60 && dy < 50) setDrawer(false);
    touchX = null;
  }, { passive: true });
  syncToggles();

  // Horizontal-scroll hint on wide tables (shadow on the side that has more content).
  $$('.table-wrap').forEach((w) => {
    const upd = () => {
      w.classList.toggle('scroll-left', w.scrollLeft > 2);
      w.classList.toggle('scroll-right', w.scrollWidth - w.clientWidth - w.scrollLeft > 2);
    };
    w.addEventListener('scroll', upd, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(upd).observe(w);
    upd();
  });

  // ── clipboard ───────────────────────────────────────────────────────────────
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy-from]');
    if (!btn) return;
    const src = document.getElementById(btn.dataset.copyFrom);
    const text = src ? ('value' in src && src.value !== undefined && src.tagName !== 'CODE' ? src.value : src.textContent) : '';
    try {
      await navigator.clipboard.writeText(text.trim());
      toast('Copied to clipboard', 'success', 1800);
    } catch {
      toast('Copy failed — select and copy manually.', 'warning');
    }
  });

  // ── RBAC matrix helpers ─────────────────────────────────────────────────────
  document.addEventListener('click', (e) => {
    const row = e.target.closest('[data-toggle-row]');
    const col = e.target.closest('[data-toggle-col]');
    if (!row && !col) return;
    const boxes = row ? $$(`input[data-row="${CSS.escape(row.dataset.toggleRow)}"]`) : $$(`input[data-col="${CSS.escape(col.dataset.toggleCol)}"]`);
    const target = boxes.some((b) => !b.checked);
    boxes.forEach((b) => { if (!b.disabled) b.checked = target; });
  });

  // API versions: "expose all" toggles the type list
  $$('[data-expose-all]').forEach((cb) => {
    const list = cb.closest('.field')?.querySelector('[data-ct-list]');
    cb.addEventListener('change', () => { if (list) list.hidden = cb.checked; });
  });
  // API tokens: custom permissions
  $$('[data-token-type]').forEach((sel) => {
    const box = sel.closest('form')?.querySelector('[data-custom-perms]');
    const sync = () => { if (box) box.hidden = sel.value !== 'custom'; };
    sel.addEventListener('change', sync);
    sync();
  });

  // ── Global search (Cmd/Ctrl + K) ────────────────────────────────────────────
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  $$('[data-kbd-mod]').forEach((k) => { k.textContent = isMac ? '⌘ K' : 'Ctrl K'; });
  const overlay = $('#search-overlay');
  const input = $('#search-input');
  const results = $('#search-results');
  let items = [];
  let active = -1;
  let timer = null;
  let lastQuery = '';
  let controller = null;

  function openSearch() {
    if (!overlay) return;
    openOverlay(overlay);
    input.select();
  }
  function setActive(i) {
    active = Math.max(0, Math.min(items.length - 1, i));
    items.forEach((el, idx) => el.classList.toggle('active', idx === active));
    items[active]?.scrollIntoView({ block: 'nearest' });
  }
  function render(data) {
    if (!data.groups.length) {
      results.innerHTML = `<div class="cmdk-empty">No results for “${esc(data.query)}”.</div>`;
      items = [];
      return;
    }
    results.innerHTML = data.groups
      .map((g) => `<div class="cmdk-group">${esc(g.label)}</div>${g.items
        .map((it) => `<a class="cmdk-item" href="${esc(it.url)}"><span class="ci-icon">${it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : esc(it.icon || '•')}</span><span style="min-width:0"><div class="ci-title">${esc(it.title)}</div><div class="ci-sub">${esc(it.subtitle || '')}</div></span></a>`)
        .join('')}`)
      .join('');
    items = $$('.cmdk-item', results);
    setActive(0);
  }
  async function runSearch(q) {
    if (q === lastQuery) return;
    lastQuery = q;
    if (!q.trim()) {
      results.innerHTML = '<div class="cmdk-empty">Start typing to search across the CMS.</div>';
      items = [];
      return;
    }
    controller?.abort();
    controller = new AbortController();
    try {
      const res = await fetch(`/admin/search?q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' }, signal: controller.signal, credentials: 'same-origin' });
      if (!res.ok) throw new Error('Search failed');
      render(await res.json());
    } catch (err) {
      if (err.name !== 'AbortError') results.innerHTML = '<div class="cmdk-empty">Search is unavailable right now.</div>';
    }
  }
  if (overlay) {
    $$('[data-open-search]').forEach((b) => b.addEventListener('click', openSearch));
    document.addEventListener('keydown', (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        overlay.hidden ? openSearch() : closeOverlay(overlay);
      } else if (e.key === '/' && !typing && overlay.hidden) {
        e.preventDefault();
        openSearch();
      }
    });
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => runSearch(input.value), 150);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      if (e.key === 'Enter' && items[active]) { e.preventDefault(); window.location.href = items[active].href; }
    });
  }

  // ── Profile photo upload (multipart via fetch so the CSRF header is sent) ──
  $$('[data-avatar-upload]').forEach((input) =>
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { toast('Image is larger than 5 MB.', 'error'); input.value = ''; return; }
      const label = input.closest('label');
      label?.classList.add('is-loading');
      const fd = new FormData();
      fd.append('avatar', file);
      try {
        const res = await api(input.dataset.avatarUpload, { method: 'POST', body: fd });
        toast(res.message || 'Photo updated.', 'success');
        setTimeout(() => window.location.reload(), 500);
      } catch (err) {
        toast(err.message, 'error');
        label?.classList.remove('is-loading');
      }
      input.value = '';
    }),
  );

  // ── Flash → toasts ──────────────────────────────────────────────────────────
  try {
    JSON.parse($('#flash-data')?.textContent || '[]').forEach((f) => toast(f.message, f.type === 'error' ? 'error' : f.type, f.undo ? 9000 : 4200, { undo: f.undo }));
  } catch { /* ignore */ }

  // Contact fields: "This number is on WhatsApp" — when not ticked, the optional WhatsApp number field appears.
  const syncWa = (box) => {
    const same = box.querySelector('[data-wa-same]');
    const num = box.querySelector('[data-wa-number]');
    if (!same || !num) return;
    num.hidden = same.checked;
    if (!same.checked && document.activeElement === same) num.querySelector('input')?.focus();
  };
  document.addEventListener('change', (e) => { if (e.target.matches?.('[data-wa-same]')) syncWa(e.target.closest('[data-wa]')); });
  $$('[data-wa]').forEach(syncWa);

  window.TQ = { api, toast, errorLines, esc, openOverlay, closeOverlay, openDrawer, $, $$, tz };
})();

/* Entry edit page: tabs added by plugins (e.g. Hotel → "Rooms & rates"). The URL hash keeps the tab after a save. */
(() => {
  const nav = document.querySelector('[data-entry-tabs]');
  if (!nav) return;
  const panes = [...document.querySelectorAll('[data-tab-pane]')];
  const show = (id, { focus = null } = {}) => {
    if (!panes.some((p) => p.dataset.tabPane === id)) id = 'details';
    panes.forEach((p) => { p.hidden = p.dataset.tabPane !== id; });
    nav.querySelectorAll('[data-tab]').forEach((a) => { const on = a.dataset.tab === id; a.classList.toggle('active', on); a.setAttribute('aria-selected', String(on)); });
    if (focus) {
      focus.closest('details')?.setAttribute('open', '');
      if (focus.tagName === 'DETAILS') focus.open = true;
      requestAnimationFrame(() => focus.scrollIntoView({ block: 'start' }));
    }
  };
  nav.addEventListener('click', (e) => {
    const a = e.target.closest('[data-tab]');
    if (!a) return;
    e.preventDefault();
    show(a.dataset.tab);
    history.replaceState(null, '', a.dataset.tab === 'details' ? location.pathname + location.search : `#${a.dataset.tab}`);
  });
  // #rooms, or an element inside a tab such as #room-12 / #rate-5
  const fromHash = () => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (!h) return show('details');
    if (panes.some((p) => p.dataset.tabPane === h)) return show(h);
    const el = document.getElementById(h);
    const pane = el?.closest('[data-tab-pane]');
    if (pane) show(pane.dataset.tabPane, { focus: el });
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();

/* Coupon form: "Applies to" shows the package or hotel rules; chosen hotels limit the room-type list. */
(() => {
  const box = document.querySelector('[data-coupon-for]');
  if (!box) return;
  const form = box.closest('form');
  const sync = () => {
    const v = form.querySelector('input[name=appliesTo]:checked')?.value || 'all';
    const stays = v === 'hotels' || v === 'homestays';
    form.querySelectorAll('[data-for-packages]').forEach((el) => { el.hidden = stays; });
    form.querySelectorAll('[data-for-hotels]').forEach((el) => { el.hidden = v === 'packages'; });
    // Hotels only / Homestays & Villas only: list only that kind of property (untick the others).
    form.querySelectorAll('[data-coupon-area]').forEach((el) => { el.hidden = stays && el.dataset.couponArea !== v; if (el.hidden) { const c = el.querySelector('input'); if (c) c.checked = false; } });
    const type = form.querySelector('[data-coupon-type]');
    const night = type?.querySelector('[data-hotels-only]');
    if (night) { night.disabled = !stays; if (night.disabled && type.value === night.value) type.value = 'fixed_cart'; }
    const chosen = new Set([...form.querySelectorAll('[data-coupon-hotel]:checked')].map((c) => c.value));
    form.querySelectorAll('[data-coupon-rooms]').forEach((g) => {
      const show = !chosen.size || chosen.has(g.dataset.couponRooms);
      g.hidden = !show;
      if (!show) g.querySelectorAll('input').forEach((c) => { c.checked = false; });
    });
  };
  form.addEventListener('change', sync);
  sync();
})();

/* "Select all" checkbox: data-check-all="name" ticks every checkbox with that name (also ones linked by form=). */
document.addEventListener('change', (e) => {
  const all = e.target.closest?.('[data-check-all]');
  if (!all) return;
  document.querySelectorAll(`input[type=checkbox][name="${CSS.escape(all.dataset.checkAll)}"]`).forEach((c) => { if (!c.disabled) c.checked = all.checked; });
});

/* Users → Hotels & packages: "Only these" shows the list. */
document.addEventListener('change', (e) => {
  const r = e.target.closest?.('[data-acc-mode]');
  if (!r) return;
  const list = r.closest('form')?.querySelector(`[data-acc-list="${r.dataset.accMode}"]`);
  if (list) list.hidden = r.value !== 'chosen';
});

// Print buttons: <button data-print> (inline onclick is blocked by the Content Security Policy).
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-print]')) { e.preventDefault(); window.print(); }
});
// Wallet balance sheet: picking dates switches the period to "Custom dates"; picking a preset clears them.
document.addEventListener('change', (e) => {
  const form = e.target.closest?.('.wsheet-filter');
  if (!form) return;
  const sel = form.querySelector('[data-wsheet-period]');
  if (!sel) return;
  if (e.target.matches('[data-wsheet-date]')) sel.value = 'custom';
  else if (e.target === sel && sel.value !== 'custom') form.querySelectorAll('[data-wsheet-date]').forEach((d) => { d.value = ''; });
});
// API Endpoint Management: "All on" / "All off" for one section of the endpoint list.
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-aem-all]');
  if (!b) return;
  const on = b.dataset.aemAll === 'on';
  document.querySelectorAll(`[data-aem-row="${b.dataset.aemGroup}"] input[name="enabled"]`).forEach((c) => {
    c.checked = on;
    c.closest('tr')?.classList.toggle('aem-off', !on);
  });
});
document.addEventListener('change', (e) => {
  if (e.target.matches?.('.aem-toggle input')) e.target.closest('tr')?.classList.toggle('aem-off', !e.target.checked);
});

// ── API Endpoint Management → Response fields: tree of checkboxes (paths "a/b/@c", "dz/#comp/x") ──
// Ticking a field ticks what it sits in and everything under it; unticking it unticks everything under it.
// A group shows checked (all on), indeterminate (on, some fields off) or unchecked (off — nothing under it is sent).
// Groups expand / collapse; the server applies the same parent → child rule whatever the boxes say.
(() => {
  const form = document.querySelector('[data-aem-fields]');
  if (!form) return;
  const all = [...form.querySelectorAll('input[type="checkbox"][data-path]')];
  const byPath = new Map(all.map((b) => [b.dataset.path, b]));
  const rows = [...form.querySelectorAll('li[data-row]')];
  const parentOf = (p) => {
    const i = p.lastIndexOf('/');
    return i < 0 ? null : p.slice(0, i);
  };
  const under = new Map(all.map((b) => [b.dataset.path, all.filter((x) => x.dataset.path.startsWith(`${b.dataset.path}/`))]));
  const editable = (b) => !b.disabled;
  const collapsed = new Set();

  function paint() {
    // Tri-state: from the deepest groups up, so a parent sees its children's final state.
    for (const b of [...all].reverse()) {
      const kids = under.get(b.dataset.path);
      if (!kids.length) { b.indeterminate = false; continue; }
      b.indeterminate = b.checked && kids.some((k) => !k.checked);
    }
    for (const li of rows) {
      let hide = false;
      for (let p = parentOf(li.dataset.row); p && !hide; p = parentOf(p)) if (collapsed.has(p)) hide = true;
      li.hidden = hide;
      const tw = li.querySelector('[data-aem-twisty]');
      if (tw) tw.setAttribute('aria-expanded', String(!collapsed.has(li.dataset.row)));
    }
  }

  form.addEventListener('change', (e) => {
    const c = e.target;
    if (!c.matches?.('input[type="checkbox"][data-path]')) return;
    const path = c.dataset.path;
    if (c.checked) {
      for (let p = parentOf(path); p; p = parentOf(p)) { const b = byPath.get(p); if (b && editable(b)) b.checked = true; }
      under.get(path).forEach((b) => { if (editable(b)) b.checked = true; });
      collapsed.delete(path);
    } else {
      under.get(path).forEach((b) => { if (editable(b)) b.checked = false; });
    }
    paint();
  });
  form.querySelectorAll('[data-aem-fields-all]').forEach((btn) => btn.addEventListener('click', () => {
    const on = btn.dataset.aemFieldsAll === '1';
    all.forEach((b) => { if (editable(b)) b.checked = on; });
    paint();
  }));
  form.addEventListener('click', (e) => {
    const tw = e.target.closest?.('[data-aem-twisty]');
    if (!tw) return;
    const p = tw.closest('li').dataset.row;
    if (collapsed.has(p)) collapsed.delete(p); else collapsed.add(p);
    paint();
  });
  form.parentElement.querySelectorAll('[data-aem-expand]').forEach((btn) => btn.addEventListener('click', () => {
    collapsed.clear();
    if (btn.dataset.aemExpand === '0') rows.forEach((li) => { if (li.querySelector('[data-aem-twisty]')) collapsed.add(li.dataset.row); });
    paint();
  }));
  // Start: groups that are off are collapsed (long trees stay short); groups that are on are open.
  for (const li of rows) {
    const b = byPath.get(li.dataset.row);
    if (li.querySelector('[data-aem-twisty]') && b && !b.checked) collapsed.add(li.dataset.row);
  }
  paint();
})();
