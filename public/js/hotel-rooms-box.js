/**
 * Hotel / homestay editor → "Rooms & booking" box: quick edits (number of rooms, on / off, weekday & weekend price)
 * saved at once with POST /admin/plugins/hotel/hotels/:id/quick-rooms. The answer carries the new value of the
 * Rooms field, which the editor on the page redraws (event tq:entry-field) so its next Save keeps these changes.
 */
(() => {
  const box = document.querySelector('[data-hq-box]');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  const { api, toast } = window.TQ;
  const card = box.closest('section') || box.parentElement;
  const btn = card.querySelector('[data-hq-save]');
  const errEl = card.querySelector('[data-hq-error]');
  const valueOf = (el) => (el.type === 'checkbox' ? el.checked : el.value);
  const start = new Map([...box.querySelectorAll('[data-k]')].map((el) => [el, valueOf(el)]));
  const changed = () => [...start].filter(([el, v]) => valueOf(el) !== v).map(([el]) => el);
  const refresh = () => { if (btn) btn.classList.toggle('btn-primary', changed().length > 0); };
  box.addEventListener('input', refresh);
  box.addEventListener('change', refresh);
  btn?.addEventListener('click', async () => {
    const els = changed();
    if (!els.length) { toast('Nothing changed.', 'info', 1800); return; }
    const rooms = new Map(); const plans = new Map();
    for (const el of els) {
      const list = el.dataset.hqRoom ? rooms : plans;
      const id = el.dataset.hqRoom || el.dataset.hqPlan;
      list.set(id, { ...(list.get(id) || { id: Number(id) }), [el.dataset.k]: valueOf(el) });
    }
    errEl.hidden = true;
    box.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
    btn.classList.add('is-loading');
    try {
      const res = await api(box.dataset.hqUrl, { method: 'POST', body: { rooms: [...rooms.values()], plans: [...plans.values()] } });
      toast(res.message || 'Saved.', 'success', 2400);
      for (const el of els) start.set(el, valueOf(el));
      if (res.rooms) document.dispatchEvent(new CustomEvent('tq:entry-field', { detail: { field: 'rooms', value: res.rooms } }));
      refresh();
    } catch (err) {
      const fields = err.details?.errors || {};
      for (const k of Object.keys(fields)) {
        const [kind, id, key] = k.split('.');
        box.querySelector(`[data-hq-${kind === 'room' ? 'room' : 'plan'}="${id}"][data-k="${key}"]`)?.classList.add('invalid');
      }
      errEl.textContent = Object.values(fields).join(' ') || err.message;
      errEl.hidden = false;
      if (err.body?.rooms) document.dispatchEvent(new CustomEvent('tq:entry-field', { detail: { field: 'rooms', value: err.body.rooms } }));
    } finally { btn.classList.remove('is-loading'); }
  });
})();
