/** Audit Log list: show / hide the filter panel; drop empty fields from the URL. */
(() => {
  const form = document.getElementById('al-filters');
  if (!form) return;
  const panel = form.querySelector('[data-al-panel]');
  const toggle = form.querySelector('[data-al-toggle]');
  toggle?.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });
  // Quick selects apply immediately.
  form.querySelectorAll('.al-quick select').forEach((s) => s.addEventListener('change', () => form.requestSubmit()));
  // Avoid sending duplicate quick/panel fields and empty values.
  form.addEventListener('submit', () => {
    const seen = new Map();
    form.querySelectorAll('[name]').forEach((el) => {
      if (el.type === 'checkbox') return;
      if (!el.value || (el.name === 'sort' && el.value === 'newest') || (el.name === 'pageSize' && el.value === '40')) { el.disabled = true; return; }
      if (el.type !== 'checkbox') {
        if (seen.has(el.name)) {
          // the panel field wins when the quick field holds the same name
          const prev = seen.get(el.name);
          if (panel.hidden) el.disabled = true; else prev.disabled = true;
        }
        seen.set(el.name, el);
      }
    });
    setTimeout(() => form.querySelectorAll('[name]').forEach((el) => { el.disabled = false; }), 0);
  });
})();
