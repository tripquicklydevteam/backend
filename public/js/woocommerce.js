/** WooCommerce "Package data" box in the Group Package / Personal Package editor. */
(() => {
  const box = document.getElementById('wc-package-box');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  const { api, toast } = window.TQ;
  const form = box.querySelector('[data-wc-form]');
  const errEl = box.querySelector('[data-wc-error]');
  const tdatesEl = box.querySelector('[data-wc-tdates]'); // Group Package only

  // Tabs (Price / Persons)
  box.querySelectorAll('[data-wc-tab]').forEach((tab) => tab.addEventListener('click', () => {
    box.querySelectorAll('[data-wc-tab]').forEach((t) => t.classList.toggle('is-active', t === tab));
    box.querySelectorAll('[data-wc-pane]').forEach((p) => { p.hidden = p.dataset.wcPane !== tab.dataset.wcTab; });
  }));

  const clearRow = (row) => {
    row.querySelectorAll('input').forEach((i) => { i.value = ''; i.classList.remove('invalid'); });
    row.querySelectorAll('[data-wc-sale-status]').forEach((st) => { st.hidden = true; });
  };
  const blankSale = (salesEl) => { const r = salesEl.querySelector('[data-wc-sale]').cloneNode(true); clearRow(r); return r; };
  const blankTravelDate = () => {
    const card = tdatesEl.querySelector('[data-wc-tdate]').cloneNode(true);
    const salesEl = card.querySelector('[data-wc-sales]');
    salesEl.querySelectorAll('[data-wc-sale]').forEach((r, i) => (i ? r.remove() : clearRow(r)));
    card.querySelectorAll('.wc-tdate-head [data-k], .wc-tdate-seats [data-k]').forEach((i) => { i.value = ''; i.classList.remove('invalid'); });
    const pay = card.querySelector('[data-wc-tdate-pay]');
    if (pay) pay.textContent = '';
    const meter = card.querySelector('[data-wc-seat-meter]');
    if (meter) meter.textContent = '';
    return card;
  };

  // One click handler for every add / remove button (also on cloned rows & cards).
  box.addEventListener('click', (e) => {
    const addSale = e.target.closest('[data-wc-sale-add]');
    if (addSale) {
      const salesEl = addSale.previousElementSibling?.matches('[data-wc-sales]') ? addSale.previousElementSibling : addSale.parentElement.querySelector('[data-wc-sales]');
      const row = blankSale(salesEl);
      salesEl.appendChild(row);
      row.querySelector('input')?.focus();
      return;
    }
    const rmSale = e.target.closest('[data-wc-sale-remove]');
    if (rmSale) {
      const row = rmSale.closest('[data-wc-sale]');
      const salesEl = row.parentElement;
      if (salesEl.querySelectorAll('[data-wc-sale]').length === 1) clearRow(row); // keep one empty row
      else row.remove();
      return;
    }
    if (e.target.closest('[data-wc-tdate-add]') && tdatesEl) {
      const card = blankTravelDate();
      tdatesEl.appendChild(card);
      card.querySelector('[data-k="date"]').focus();
      return;
    }
    const rmDate = e.target.closest('[data-wc-tdate-remove]');
    if (rmDate && tdatesEl) {
      const card = rmDate.closest('[data-wc-tdate]');
      if (tdatesEl.querySelectorAll('[data-wc-tdate]').length === 1) card.replaceWith(blankTravelDate());
      else card.remove();
    }
  });

  const readSales = (salesEl) => [...(salesEl?.querySelectorAll('[data-wc-sale]') || [])].map((row) => {
    const sale = {};
    row.querySelectorAll('input[data-k]').forEach((i) => { sale[i.dataset.k] = i.value; });
    return sale;
  });

  // Error key → field, e.g. "travelDates.1.sales.0.price", "sales.2.endDate", "regularPrice".
  const fieldFor = (k) => {
    let m = /^travelDates\.(\d+)\.sales\.(\d+)\.(\w+)$/.exec(k);
    if (m) return tdatesEl?.querySelectorAll('[data-wc-tdate]')[Number(m[1])]?.querySelectorAll('[data-wc-sale]')[Number(m[2])]?.querySelector(`[data-k="${m[3]}"]`);
    m = /^travelDates\.(\d+)\.(date|minPersons|maxPersons|seats)$/.exec(k);
    if (m) return tdatesEl?.querySelectorAll('[data-wc-tdate]')[Number(m[1])]?.querySelector(`[data-k="${m[2]}"]`);
    if (k === 'travelDates') return tdatesEl?.querySelector('[data-k="date"]');
    m = /^sales\.(\d+)\.(\w+)$/.exec(k);
    if (m) return box.querySelector('[data-wc-sales-block]')?.querySelectorAll('[data-wc-sale]')[Number(m[1])]?.querySelector(`[data-k="${m[2]}"]`);
    return form.querySelector(`[name="${k}"]`);
  };

  const refreshStatuses = () => {
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    box.querySelectorAll('[data-wc-sale]').forEach((row) => {
      const v = (k) => row.querySelector(`[data-k="${k}"]`).value;
      const st = row.querySelector('[data-wc-sale-status]');
      if (!st) return;
      if (!v('price') && !v('startDate') && !v('endDate')) { st.hidden = true; return; }
      const s2 = v('endDate') && v('endDate') < today ? 'ended' : v('startDate') && v('startDate') > today ? 'upcoming' : 'running';
      st.hidden = false;
      st.textContent = s2 === 'running' ? 'running now' : s2;
      st.className = `badge ${s2 === 'running' ? 'badge-success' : s2 === 'upcoming' ? 'badge-warning' : 'badge-draft'}`;
    });
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    box.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
    const data = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      data[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    }
    if (tdatesEl) {
      data.travelDates = [...tdatesEl.querySelectorAll('[data-wc-tdate]')].map((card) => ({
        date: card.querySelector('[data-k="date"]').value,
        minPersons: card.querySelector('[data-k="minPersons"]')?.value ?? '',
        maxPersons: card.querySelector('[data-k="maxPersons"]')?.value ?? '',
        seats: card.querySelector('[data-k="seats"]')?.value ?? '',
        sales: readSales(card.querySelector('[data-wc-sales]')),
      }));
    } else {
      data.sales = readSales(box.querySelector('[data-wc-sales-block] [data-wc-sales]'));
    }
    const btn = form.querySelector('button[type="submit"]');
    btn?.classList.add('is-loading');
    try {
      const res = await api(box.dataset.wcUrl, { method: 'POST', body: data });
      toast(res.message || 'Saved', 'success', 2200);
      // Same data as the Package data field of the form: redraw it, so the next Save of the form keeps these values.
      if (res.packageData) document.dispatchEvent(new CustomEvent('tq:entry-field', { detail: { field: 'package_data', value: res.packageData } }));
      refreshStatuses();
      const badge = box.querySelector('[data-wc-sale-badge]');
      if (badge) { badge.textContent = res.meta.enabled ? 'for sale' : 'not for sale'; badge.className = `badge ${res.meta.enabled ? 'badge-success' : 'badge-draft'}`; }
    } catch (err) {
      const fields = err.details?.errors || {};
      Object.keys(fields).forEach((k) => fieldFor(k)?.classList.add('invalid'));
      errEl.textContent = Object.values(fields).join(' ') || err.message;
      errEl.hidden = false;
      const first = form.querySelector('.invalid');
      const pane = first?.closest('[data-wc-pane]');
      if (pane) box.querySelector(`[data-wc-tab="${pane.dataset.wcPane}"]`)?.click();
      first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } finally {
      btn?.classList.remove('is-loading');
    }
  });
})();
