/* Tooltips for server-drawn charts (app/services/chartSvg.js): hover or keyboard focus on any [data-tip]. */
(function () {
  'use strict';
  let tip = null;
  const show = (el, x, y) => {
    const text = el.getAttribute('data-tip');
    if (!text) return;
    if (!tip) { tip = document.createElement('div'); tip.className = 'viz-tooltip'; tip.setAttribute('role', 'tooltip'); document.body.append(tip); }
    const [head, ...rest] = text.split('\n');
    tip.innerHTML = '';
    const s = document.createElement('strong'); s.textContent = head; tip.append(s);
    if (rest.length) tip.append(document.createTextNode(rest.join('\n')));
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = x + 14; let top = y + 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
    tip.style.left = `${Math.max(8, left)}px`; tip.style.top = `${Math.max(8, top)}px`;
  };
  const hide = () => { if (tip) tip.hidden = true; };
  document.addEventListener('pointermove', (e) => { const el = e.target.closest?.('.viz [data-tip]'); if (el) show(el, e.clientX, e.clientY); else hide(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest?.('.viz [data-tip]'); if (!el) return hide(); const r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.top); });
  document.addEventListener('focusout', hide);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, { passive: true });
})();
/* Print buttons (no inline scripts under the CSP). */
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-print]')) window.print(); });
/* Selects that reload the page with their value as a URL parameter (e.g. the rule's event). */
document.addEventListener('change', (e) => {
  const el = e.target.closest?.('select[data-reload-param]');
  if (!el) return;
  const u = new URL(window.location.href);
  u.searchParams.set(el.dataset.reloadParam, el.value);
  window.location.assign(u.toString());
});
