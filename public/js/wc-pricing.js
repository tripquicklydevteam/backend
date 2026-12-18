/* WooCommerce → Package festival & offers: time-slot rows and the package scope (all / by type / chosen). */
(() => {
  const box = document.querySelector('[data-slots]');
  if (box) {
    const renumber = () => box.querySelectorAll('[data-slot]').forEach((row, i) => row.querySelectorAll('[name^="slots["]').forEach((el) => { el.name = el.name.replace(/^slots\[\d+\]/, `slots[${i}]`); }));
    document.querySelector('[data-slot-add]')?.addEventListener('click', () => {
      const rows = box.querySelectorAll('[data-slot]');
      const last = rows[rows.length - 1];
      const row = last.cloneNode(true);
      row.querySelectorAll('input').forEach((el) => { el.value = ''; });
      row.querySelector('.hl-slot-err')?.remove();
      const prevTo = last.querySelector('[name$="[to]"]').value;
      if (prevTo) row.querySelector('[name$="[from]"]').value = prevTo;
      box.append(row);
      renumber();
      row.querySelector('[name$="[from]"]').focus();
    });
    box.addEventListener('click', (e) => {
      if (!e.target.closest('[data-slot-remove]')) return;
      const rows = box.querySelectorAll('[data-slot]');
      const row = e.target.closest('[data-slot]');
      if (rows.length > 1) row.remove(); else row.querySelectorAll('input').forEach((el) => { el.value = ''; });
      renumber();
    });
  }
  const scope = document.querySelector('[data-pkg-scope]');
  if (scope) {
    const sync = () => {
      const chosen = scope.querySelector('input[name="packageScope"]:checked')?.value === 'chosen';
      scope.querySelector('[data-pkg-list]').hidden = !chosen;
      scope.querySelector('[data-pkg-types]').hidden = chosen;
    };
    scope.addEventListener('change', sync);
    const search = scope.querySelector('[data-pkg-search]');
    search?.addEventListener('input', () => {
      const t = search.value.trim().toLowerCase();
      scope.querySelectorAll('[data-pkg-items] label').forEach((l) => { l.hidden = Boolean(t) && !l.textContent.toLowerCase().includes(t); });
    });
    search?.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
    sync();
  }
})();
