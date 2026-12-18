/* Hotel admin: photo pickers (hotel / room forms) and calendar → bulk update. */
(() => {
  const { esc } = window.TQ;

  // ── Photos (Media Library) ──
  document.querySelectorAll('[data-hl-media]').forEach((box) => {
    const multiple = box.dataset.hlMedia === 'multiple';
    const input = box.querySelector('input[type=hidden]');
    const thumbs = box.querySelector('.hl-thumbs');
    const sync = () => { input.value = [...thumbs.querySelectorAll('[data-id]')].map((t) => t.dataset.id).join(','); };
    const thumb = (m) => `<span class="hl-thumb" data-id="${m.id}" style="background-image:url('${esc(m.thumbnailUrl || m.url)}')"><button type="button" data-rm aria-label="Remove">✕</button></span>`;
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-rm]')) { e.target.closest('.hl-thumb').remove(); sync(); return; }
      if (!e.target.closest('[data-pick]') || !window.TQMediaPicker) return;
      const picked = await window.TQMediaPicker.open({ multiple, allowedTypes: ['images'] });
      if (!picked || !picked.length) return;
      if (!multiple) thumbs.innerHTML = '';
      const have = new Set([...thumbs.querySelectorAll('[data-id]')].map((t) => t.dataset.id));
      picked.filter((m) => !have.has(String(m.id))).forEach((m) => thumbs.insertAdjacentHTML('beforeend', thumb(m)));
      sync();
    });
    // Drag to reorder
    let drag = null;
    thumbs.addEventListener('dragstart', (e) => { drag = e.target.closest('.hl-thumb'); });
    thumbs.addEventListener('dragover', (e) => { e.preventDefault(); const over = e.target.closest('.hl-thumb'); if (drag && over && over !== drag) thumbs.insertBefore(drag, over.nextSibling === drag ? over : over.nextSibling); });
    thumbs.addEventListener('drop', (e) => { e.preventDefault(); drag = null; sync(); });
    thumbs.querySelectorAll('.hl-thumb').forEach((t) => { t.draggable = true; });
    new MutationObserver(() => thumbs.querySelectorAll('.hl-thumb').forEach((t) => { t.draggable = true; })).observe(thumbs, { childList: true });
  });

  // ── Calendar: click a cell → fill the bulk form for that date / room / rate ──
  const bulk = document.getElementById('hl-bulk');
  document.querySelectorAll('[data-cell]').forEach((cell) => cell.addEventListener('click', () => {
    if (!bulk) return;
    const { date, room, plan, price } = cell.dataset;
    bulk.from.value = date;
    bulk.to.value = date;
    bulk.querySelectorAll('[data-room-check]').forEach((c) => { c.checked = c.value === room; });
    bulk.querySelectorAll('input[name=weekdays]').forEach((c) => { c.checked = false; });
    if (plan) {
      const inp = bulk.querySelector(`[name="rates[${plan}]"]`);
      if (inp) { inp.value = Math.round(Number(price)); setTimeout(() => { inp.focus(); inp.select(); }, 250); }
    }
    bulk.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  // Only show price boxes of the ticked room types
  const syncPlans = () => {
    if (!bulk) return;
    const on = new Set([...bulk.querySelectorAll('[data-room-check]:checked')].map((c) => c.value));
    bulk.querySelectorAll('[data-plan-of]').forEach((f) => { f.hidden = !on.has(f.dataset.planOf); });
  };
  bulk?.addEventListener('change', (e) => { if (e.target.matches('[data-room-check]')) syncPlans(); });
  syncPlans();
})();

/* Time offer: add / remove time-slot rows. */
(() => {
  const box = document.querySelector('[data-slots]');
  if (!box) return;
  const renumber = () => box.querySelectorAll('[data-slot]').forEach((row, i) => row.querySelectorAll('[name^="slots["]').forEach((el) => { el.name = el.name.replace(/^slots\[\d+\]/, `slots[${i}]`); }));
  document.querySelector('[data-slot-add]')?.addEventListener('click', () => {
    const rows = box.querySelectorAll('[data-slot]');
    const last = rows[rows.length - 1];
    const row = last.cloneNode(true);
    row.querySelectorAll('input').forEach((el) => { el.value = ''; });
    row.querySelector('.hl-slot-err')?.remove();
    // Start the new slot where the previous one ends.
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
})();

/* Festival price / offer: all hotels or chosen hotels — show the hotel list and only those hotels' rooms. */
(() => {
  const card = document.querySelector('[data-hotel-scope]');
  if (!card) return;
  const list = card.querySelector('[data-hotel-list]');
  const sync = () => {
    const chosen = card.querySelector('input[name="hotelScope"]:checked')?.value === 'chosen';
    list.hidden = !chosen;
    const ids = new Set([...card.querySelectorAll('input[name="hotelIds"]:checked')].map((el) => el.value));
    document.querySelectorAll('[data-hotel-group]').forEach((g) => {
      const show = !chosen || ids.has(g.dataset.hotelGroup);
      g.hidden = !show;
      // A room of a hotel that is no longer chosen must not stay ticked.
      if (!show) g.querySelectorAll('input[type="checkbox"]').forEach((el) => { el.checked = false; });
    });
  };
  card.addEventListener('change', sync);
  sync();
})();

/* Rate plans: weekend price on/off and special date rows (several rate forms per page). */
(() => {
  document.addEventListener('change', (e) => {
    const on = e.target.closest?.('[data-wknd-on]');
    if (!on) return;
    const box = on.closest('[data-wknd]')?.querySelector('[data-wknd-box]');
    if (box) { box.hidden = !on.checked; if (on.checked) box.querySelector('input[name=weekendRate]')?.focus(); }
  });
  document.addEventListener('click', (e) => {
    const add = e.target.closest?.('[data-dp-add]');
    if (add) {
      const list = add.parentElement.querySelector('[data-dp]');
      const rows = list.querySelectorAll('[data-dp-row]');
      const last = rows[rows.length - 1];
      const row = last.cloneNode(true);
      row.querySelectorAll('input').forEach((el) => { el.value = ''; });
      list.append(row);
      row.querySelector('input[name=dpFrom]').focus();
      return;
    }
    const rm = e.target.closest?.('[data-dp-remove]');
    if (rm) {
      const list = rm.closest('[data-dp]');
      const row = rm.closest('[data-dp-row]');
      if (list.querySelectorAll('[data-dp-row]').length > 1) row.remove(); else row.querySelectorAll('input').forEach((el) => { el.value = ''; });
    }
  });
  // Last night cannot be before the first night.
  document.addEventListener('change', (e) => {
    if (!e.target.matches?.('input[name=dpFrom]')) return;
    const to = e.target.closest('[data-dp-row]').querySelector('input[name=dpTo]');
    to.min = e.target.value;
    if (to.value && to.value < e.target.value) to.value = '';
  });
})();

/* Room options page: add a new option / remove one. */
(() => {
  const { esc } = window.TQ;
  document.addEventListener('click', (e) => {
    const add = e.target.closest?.('[data-opt-add]');
    if (add) {
      const name = add.dataset.optAdd;
      const input = add.parentElement.querySelector('[data-opt-new]');
      const label = input.value.trim();
      if (!label) { input.focus(); return; }
      const list = add.closest('.card-body').querySelector(`[data-opt-list="${name}"]`);
      const exists = [...list.querySelectorAll('input')].some((i) => i.value.trim().toLowerCase() === label.toLowerCase());
      if (exists) { input.select(); return; }
      list.insertAdjacentHTML('beforeend', `<div class="hl-opt-row is-new"><input class="input" name="optNew[${name}][]" value="${esc(label)}" maxlength="80"><span class="subtle hl-opt-use">new</span><button class="btn btn-sm btn-ghost" type="button" data-opt-clear aria-label="Remove">✕</button></div>`);
      input.value = '';
      input.focus();
      return;
    }
    const clr = e.target.closest?.('[data-opt-clear]');
    if (clr) {
      const row = clr.closest('.hl-opt-row');
      if (row.classList.contains('is-new')) { row.remove(); return; }
      const inp = row.querySelector('input');
      if (row.classList.toggle('is-removed')) { inp.dataset.was = inp.value; inp.value = ''; inp.placeholder = `${inp.dataset.was} — removed on save (click ✕ to undo)`; } else { inp.value = inp.dataset.was || ''; }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches?.('[data-opt-new]')) return;
    e.preventDefault();
    e.target.parentElement.querySelector('[data-opt-add]')?.click();
  });
})();
