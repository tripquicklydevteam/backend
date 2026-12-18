/* WooCommerce customer page — "Book for this customer": tabs, and travel dates of the chosen Group Package. */
(() => {
  const box = document.querySelector('[data-wc-book]');
  if (!box) return;
  box.querySelectorAll('[data-book-tab]').forEach((tab) => tab.addEventListener('click', () => {
    box.querySelectorAll('[data-book-tab]').forEach((t) => t.classList.toggle('is-active', t === tab));
    box.querySelectorAll('[data-book-pane]').forEach((p) => { p.hidden = p.dataset.bookPane !== tab.dataset.bookTab; });
  }));
  const data = box.querySelector('[data-book-choices]');
  if (!data) return;
  const choices = new Map(JSON.parse(data.textContent || '[]').map((c) => [c.key, c]));
  const pkg = box.querySelector('[data-book-pkg]');
  const dateBox = box.querySelector('[data-book-date-box]');
  const date = box.querySelector('[data-book-date]');
  const persons = box.querySelector('[data-book-persons]');
  const fmt = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  const limits = () => {
    const c = choices.get(pkg.value);
    const d = c?.fixed ? c.dates.find((x) => x.date === date.value) : null;
    const min = d ? d.minPersons : c?.minPersons || 1;
    const max = d ? (d.maxPersons ?? (d.seatsLeft ?? null)) : c?.maxPersons;
    persons.min = String(min || 1);
    if (max) persons.max = String(d && d.seatsLeft !== null ? Math.min(max, d.seatsLeft) : max); else persons.removeAttribute('max');
    if (Number(persons.value) < min) persons.value = String(min);
  };
  pkg.addEventListener('change', () => {
    const c = choices.get(pkg.value);
    dateBox.hidden = !c?.fixed;
    date.required = Boolean(c?.fixed);
    date.innerHTML = '';
    if (c?.fixed) {
      date.insertAdjacentHTML('beforeend', `<option value="">${c.dates.length ? 'Choose a travel date…' : 'No travel dates'}</option>`);
      c.dates.forEach((d) => {
        const o = document.createElement('option');
        o.value = d.date;
        o.disabled = Boolean(d.soldOut);
        o.textContent = `${d.date} — ${d.gross !== null ? `${fmt(d.gross)}/person` : 'no price'}${d.seats !== null ? ` · ${d.seatsLeft} seat${d.seatsLeft === 1 ? '' : 's'} left` : ''}${d.soldOut ? ' · sold out' : ''}`;
        date.appendChild(o);
      });
    }
    limits();
  });
  date.addEventListener('change', limits);
})();
