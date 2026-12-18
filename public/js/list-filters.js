/**
 * Content list — multiple filters panel.
 * Builds rows of [field] [operator] [value(s)] inside the list's GET form as
 * f[i][field], f[i][op], f[i][value], f[i][value2]; the server validates them.
 */
// Featured post switches in the list table (active / deactivate without leaving the page).
(() => {
  const { api, toast, $$ } = window.TQ;
  $$('[data-feature-url]').forEach((btn) => btn.addEventListener('click', async () => {
    if (btn.classList.contains('is-busy')) return;
    const next = btn.getAttribute('aria-checked') !== 'true';
    const paint = (on) => {
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', String(on));
      btn.title = on ? 'Featured — click to deactivate' : 'Not featured — click to activate';
      btn.querySelector('.feature-star').textContent = on ? '★' : '☆';
    };
    paint(next); // optimistic
    btn.classList.add('is-busy');
    try {
      const res = await api(btn.dataset.featureUrl, { method: 'POST', body: { featured: next } });
      paint(res.isFeatured);
      const count = document.querySelector('.status-tabs .is-featured .count');
      if (count) count.textContent = res.featuredTotal;
      else if (res.featuredTotal) document.querySelector('.status-tabs .is-featured')?.insertAdjacentHTML('beforeend', ` <span class="count">${res.featuredTotal}</span>`);
      toast(res.message, 'success', 1800);
    } catch (err) {
      paint(!next);
      toast(err.message, 'error');
    } finally {
      btn.classList.remove('is-busy');
    }
  }));
})();

(() => {
  const { $, $$ } = window.TQ;
  const dataEl = $('#filter-data');
  const panel = $('#filter-panel');
  const host = $('[data-filter-rows]');
  if (!dataEl || !panel || !host) return;
  const { fields, rows } = JSON.parse(dataEl.textContent);
  const byName = new Map(fields.map((f) => [f.name, f]));
  const NO_VALUE = new Set(['$null', '$notNull']);

  const opLabel = (f, op) => {
    const date = f.kind === 'date';
    return ({
      $contains: 'contains', $notContains: 'does not contain', $eq: date ? 'is on' : 'is', $ne: 'is not',
      $startsWith: 'starts with', $endsWith: 'ends with', $gt: date ? 'is after' : 'greater than', $gte: 'at least',
      $lt: date ? 'is before' : 'less than', $lte: 'at most', $between: 'is between',
      $null: f.kind === 'media' ? 'is missing' : 'is empty', $notNull: f.kind === 'media' ? 'is set' : 'is not empty',
    })[op] || op;
  };

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => { if (v === null || v === undefined || v === false) return; if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v); });
    kids.flat().forEach((k) => k && n.append(k));
    return n;
  };

  function valueInput(f, name, value) {
    if (f.options) {
      return el('select', { class: 'select', name, 'aria-label': 'Value' },
        el('option', { value: '', text: '— choose —' }),
        ...f.options.map((o) => { const opt = el('option', { value: o.value, text: o.label }); if (String(value) === o.value) opt.selected = true; return opt; }));
    }
    const type = f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : 'text';
    return el('input', { class: 'input', type, name, value: value ?? '', step: f.kind === 'number' ? 'any' : null, placeholder: f.kind === 'text' ? 'Value…' : null, 'aria-label': 'Value' });
  }

  function makeRow(row = {}) {
    const wrap = el('div', { class: 'filter-row' });
    const fieldSel = el('select', { class: 'select filter-field', 'aria-label': 'Field' });
    const content = fields.filter((f) => f.group !== 'system');
    const system = fields.filter((f) => f.group === 'system');
    fieldSel.append(el('optgroup', { label: 'Fields' }, content.map((f) => el('option', { value: f.name, text: f.label }))));
    if (system.length) fieldSel.append(el('optgroup', { label: 'System' }, system.map((f) => el('option', { value: f.name, text: f.label }))));
    fieldSel.value = byName.has(row.field) ? row.field : (content[0] || fields[0]).name;
    const opSel = el('select', { class: 'select filter-op', 'aria-label': 'Condition' });
    const values = el('div', { class: 'filter-values' });
    const remove = el('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-icon filter-remove', title: 'Remove filter', 'aria-label': 'Remove filter', text: '✕' });
    wrap.append(fieldSel, opSel, values, remove);

    const state = { value: row.value ?? '', value2: row.value2 ?? '' };
    const drawOps = (keep) => {
      const f = byName.get(fieldSel.value);
      opSel.innerHTML = '';
      f.ops.forEach((op) => opSel.append(el('option', { value: op, text: opLabel(f, op) })));
      opSel.value = keep && f.ops.includes(keep) ? keep : f.ops[0];
    };
    const drawValues = () => {
      const f = byName.get(fieldSel.value);
      values.innerHTML = '';
      if (NO_VALUE.has(opSel.value)) return;
      const a = valueInput(f, 'value', state.value);
      a.addEventListener('input', () => { state.value = a.value; });
      a.addEventListener('change', () => { state.value = a.value; });
      values.append(a);
      if (opSel.value === '$between') {
        const b = valueInput(f, 'value2', state.value2);
        b.addEventListener('input', () => { state.value2 = b.value; });
        values.append(el('span', { class: 'subtle', text: 'and' }), b);
      }
    };
    fieldSel.addEventListener('change', () => { state.value = ''; state.value2 = ''; drawOps(); drawValues(); renumber(); });
    opSel.addEventListener('change', () => { drawValues(); renumber(); });
    remove.addEventListener('click', () => { wrap.remove(); if (!host.children.length) makeRow(); renumber(); });
    drawOps(row.op);
    drawValues();
    host.append(wrap);
    renumber();
    return wrap;
  }

  /** Give every control its f[i][…] name (after add / remove / change). */
  function renumber() {
    $$('.filter-row', host).forEach((r, i) => {
      $('.filter-field', r).name = `f[${i}][field]`;
      $('.filter-op', r).name = `f[${i}][op]`;
      $$('.filter-values [name]', r).forEach((input) => {
        const key = input.name.endsWith('value2') || input.dataset.key === 'value2' ? 'value2' : 'value';
        input.dataset.key = key;
        input.name = `f[${i}][${key}]`;
      });
    });
  }

  (rows.length ? rows : [{}]).forEach((r) => makeRow(r));

  const toggle = $('[data-filter-toggle]');
  toggle?.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) $('.filter-field', host)?.focus();
  });
  $('[data-filter-add]')?.addEventListener('click', () => { if (host.children.length < 10) $('.filter-field', makeRow())?.focus(); });

  // Never submit empty filter rows (keeps URLs clean); reset to page 1 on a new search.
  panel.closest('form')?.addEventListener('submit', (e) => {
    $$('.filter-row', host).forEach((r) => {
      const op = $('.filter-op', r).value;
      const v = $('.filter-values [data-key="value"]', r);
      if (!NO_VALUE.has(op) && (!v || !String(v.value).trim())) $$('select, input', r).forEach((i) => { i.disabled = true; });
    });
    e.target.querySelector('input[name="page"]')?.remove();
  });
})();
