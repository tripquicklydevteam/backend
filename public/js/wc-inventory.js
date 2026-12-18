/* Package inventory — "Block seats": Group Packages pick one of their travel dates, Personal Packages any date. */
(() => {
  const form = document.querySelector('[data-inv-block]');
  if (!form) return;
  const pkgs = new Map(JSON.parse(form.querySelector('[data-inv-packages]').textContent || '[]').map((p) => [p.key, p]));
  const sel = form.querySelector('[data-inv-pkg]');
  const input = form.querySelector('[data-inv-date-input]');
  const dates = form.querySelector('[data-inv-date-select]');
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  input.min = today;
  sel.addEventListener('change', () => {
    const p = pkgs.get(sel.value);
    const fixed = Boolean(p?.fixed);
    input.hidden = fixed; input.disabled = fixed; input.required = !fixed;
    dates.hidden = !fixed; dates.disabled = !fixed; dates.required = fixed;
    if (fixed) dates.innerHTML = p.dates.length ? p.dates.map((d) => `<option value="${d}">${d}</option>`).join('') : '<option value="">No travel dates</option>';
  });
})();
