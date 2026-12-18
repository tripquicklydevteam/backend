/**
 * Password form helpers (login, reset, change, profile, user edit):
 *  - [data-pw-toggle] shows / hides the password next to it
 *  - [data-pw-group]  live checklist of the password rules, a strength bar and
 *                     a "passwords match" hint. The server still validates everything.
 */
(() => {
  'use strict';

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pw-toggle]');
    if (!btn) return;
    const input = btn.parentElement.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    input.focus();
  });

  const TESTS = {
    length: (v, g) => v.length >= g.min && v.length <= g.max,
    upper: (v) => /[A-Z]/.test(v),
    lower: (v) => /[a-z]/.test(v),
    number: (v) => /[0-9]/.test(v),
    symbol: (v) => /[^A-Za-z0-9]/.test(v),
    email: (v, g) => !g.email || v.toLowerCase() !== g.email.toLowerCase(),
  };

  /** 0–4: rough strength from length and variety (a hint only). */
  function strength(v) {
    if (!v) return 0;
    let kinds = 0;
    if (/[a-z]/.test(v)) kinds += 1;
    if (/[A-Z]/.test(v)) kinds += 1;
    if (/[0-9]/.test(v)) kinds += 1;
    if (/[^A-Za-z0-9]/.test(v)) kinds += 1;
    let score = Math.min(2, Math.floor(v.length / 6)) + Math.max(0, kinds - 1);
    if (/^(.)\1+$/.test(v) || /^(?:password|qwerty|123456|admin|welcome)/i.test(v)) score = 0;
    return Math.max(1, Math.min(4, score));
  }
  const LABELS = ['', 'Weak', 'Fair', 'Good', 'Strong'];

  function wire(groupEl) {
    const g = { min: Number(groupEl.dataset.min) || 8, max: Number(groupEl.dataset.max) || 128, email: groupEl.dataset.email || '' };
    const pw = groupEl.querySelector('input[type="password"]:not([data-pw-confirm]), input[type="text"]:not([data-pw-confirm])');
    const confirm = groupEl.querySelector('[data-pw-confirm]');
    const meter = groupEl.querySelector('[data-pw-meter]');
    const match = groupEl.querySelector('[data-pw-match]');
    const rules = [...groupEl.querySelectorAll('[data-rule]')];
    if (!pw) return;

    const update = () => {
      const v = pw.value;
      let allOk = true;
      rules.forEach((li) => {
        const t = TESTS[li.dataset.rule];
        if (!t) return; // checked on the server (e.g. password history)
        const pass = Boolean(v) && t(v, g);
        li.classList.toggle('ok', pass);
        if (!pass) allOk = false;
      });
      if (meter) {
        // Never green while a required rule is still missing.
        const s = allOk ? strength(v) : Math.min(strength(v), 2);
        meter.style.width = `${s * 25}%`;
        meter.dataset.level = String(s);
        meter.parentElement.title = v ? `Strength: ${LABELS[s]}` : '';
      }
      if (confirm && match) {
        if (!confirm.value) { match.textContent = ''; match.className = 'hint pw-match'; }
        else if (confirm.value === v) { match.textContent = 'Passwords match.'; match.className = 'hint pw-match ok'; }
        else { match.textContent = 'Passwords do not match yet.'; match.className = 'hint pw-match bad'; }
      }
    };
    pw.addEventListener('input', update);
    if (confirm) confirm.addEventListener('input', update);
    update();
  }

  const init = () => document.querySelectorAll('[data-pw-group]').forEach(wire);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
