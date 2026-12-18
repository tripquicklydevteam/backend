/* New hotel booking (admin): rooms editor + live quote. */
(() => {
  const { api, toast, esc } = window.TQ;
  const form = document.getElementById('hb-form');
  if (!form) return;
  const D = JSON.parse(document.getElementById('hb-data').textContent);
  const $ = (s, el = form) => el.querySelector(s);
  const hotelSel = $('#hb-hotel');
  const roomsBox = $('#hb-rooms');
  const quoteBox = $('#hb-quote');
  const submit = $('#hb-submit');
  const addDays = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
  const money = (v) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  // Prices shown as "Price ₹x + GST ₹y" (before GST + GST).
  const TAXL = D.taxLabel || 'GST';
  const splitTxt = (sp) => (sp && sp.tax ? `Price ${money(sp.price)} + ${TAXL} ${money(sp.tax)}` : sp ? money(sp.total) : '');

  // "Hotel name (₹price)" — tonight's lowest price incl. tax.
  hotelSel.innerHTML = D.hotels.map((h) => `<option value="${h.id}">${esc(h.label || h.name)}${h.city ? ` — ${esc(h.city)}` : ''}${h.status === 'closed' ? ' (closed)' : ''}</option>`).join('');
  if (D.hotelId) hotelSel.value = String(D.hotelId);
  $('#hb-source').innerHTML = Object.entries(D.sources).filter(([k]) => !['website', 'app'].includes(k)).map(([k, l]) => `<option value="${k}"${k === 'phone' ? ' selected' : ''}>${esc(l)}</option>`).join('');
  $('#hb-pay').innerHTML = Object.entries(D.payMethods).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  $('#hb-in').value = D.checkIn;
  $('#hb-out').value = addDays(D.checkIn, 1);
  // Customer panel — same as WooCommerce → New order: search shared customers, pick, change.
  let customerId = D.customer?.id || null;
  const cq = document.querySelector('[data-hb-cust-q]');
  const cres = document.querySelector('[data-hb-cust-results]');
  const cpicked = document.querySelector('[data-hb-cust-picked]');
  const csearch = document.querySelector('[data-hb-cust-search]');
  const pickCustomer = (c) => {
    customerId = c ? c.id : null;
    if (c) {
      form.name.value = c.name || ''; form.email.value = c.email || ''; form.phone.value = c.phone || '';
      const same = form.querySelector('[data-wa-same]');
      if (same) { same.checked = c.whatsappSame !== false; same.dispatchEvent(new Event('change', { bubbles: true })); }
      form.whatsapp.value = c.whatsappSame === false ? c.whatsapp || '' : '';
    }
    if (cpicked) { cpicked.hidden = !c; if (c) cpicked.querySelector('span').textContent = `✓ ${c.name || c.email} · ${c.email}`; }
    if (csearch) csearch.hidden = Boolean(c);
    if (cres) cres.hidden = true;
  };
  let ctimer;
  cq?.addEventListener('input', () => {
    clearTimeout(ctimer);
    const term = cq.value.trim();
    if (term.length < 2) { cres.hidden = true; return; }
    ctimer = setTimeout(async () => {
      try {
        const res = await window.TQ.api(`/admin/plugins/hotel/customers/search.json?q=${encodeURIComponent(term)}`);
        cres.innerHTML = res.data.length ? '' : '<div class="wc-cust-empty subtle">No customer found — fill in the guest below.</div>';
        res.data.forEach((c) => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'wc-cust-item';
          b.innerHTML = '<strong></strong><span class="subtle"></span>';
          b.querySelector('strong').textContent = c.name || c.email;
          b.querySelector('span').textContent = [c.email, c.phone].filter(Boolean).join(' · ');
          b.addEventListener('click', () => pickCustomer(c));
          cres.appendChild(b);
        });
        cres.hidden = false;
      } catch { cres.hidden = true; }
    }, 250);
  });
  document.querySelector('[data-hb-cust-clear]')?.addEventListener('click', () => { pickCustomer(null); cq.value = ''; cq.focus(); });
  if (D.customer) pickCustomer(D.customer);

  const hotel = () => D.hotels.find((h) => String(h.id) === hotelSel.value);
  function roomRow() {
    const h = hotel();
    const row = document.createElement('div');
    row.className = 'hl-room-row';
    const rooms = h?.rooms || [];
    row.innerHTML = `
      <label class="field"><span class="label">Room type</span><select class="select" data-k="roomTypeId">${rooms.map((r) => `<option value="${r.id}">${esc(r.name)}${r.active ? '' : ' (inactive)'}</option>`).join('')}</select></label>
      <label class="field"><span class="label">Rate</span><select class="select" data-k="ratePlanId"></select></label>
      <label class="field hl-num"><span class="label">Adults</span><input class="input" type="number" min="1" max="20" value="2" data-k="adults"></label>
      <label class="field hl-num"><span class="label">Children</span><input class="input" type="number" min="0" max="20" value="0" data-k="children"></label>
      <label class="field"><span class="label">Child ages</span><input class="input" placeholder="e.g. 4, 9" data-k="childAges"></label>
      <button class="btn btn-ghost btn-icon" type="button" data-remove aria-label="Remove room">✕</button>
      <div class="hl-change" data-change>
        <label class="field"><span class="label">Price change</span><select class="select" data-k="pcMode"><option value="">No change</option><option value="inc_pct">Increase %</option><option value="dec_pct">Decrease %</option><option value="inc_amt">Increase ₹ / night</option><option value="dec_amt">Decrease ₹ / night</option></select></label>
        <label class="field hl-num" data-pc hidden><span class="label">Value</span><input class="input" type="number" min="0" step="0.01" data-k="pcValue" placeholder="0"></label>
        <label class="field" data-pc hidden><span class="label">First night</span><input class="input" type="date" data-k="pcFrom"></label>
        <label class="field" data-pc hidden><span class="label">Last night</span><input class="input" type="date" data-k="pcTo"></label>
      </div>
      <div class="field-error" data-err></div>`;
    // Price change for a date range of this room (nights of the stay; tax is added after).
    const pcMode = row.querySelector('[data-k=pcMode]');
    const syncChange = () => {
      const on = Boolean(pcMode.value);
      row.querySelectorAll('[data-pc]').forEach((el) => { el.hidden = !on; });
      const first = $('#hb-in').value;
      const last = $('#hb-out').value ? addDays($('#hb-out').value, -1) : first;
      ['pcFrom', 'pcTo'].forEach((k) => { const el = row.querySelector(`[data-k=${k}]`); el.min = first; el.max = last; });
      if (on) {
        const f = row.querySelector('[data-k=pcFrom]'); const t = row.querySelector('[data-k=pcTo]');
        if (!f.value || f.value < first || f.value > last) f.value = first;
        if (!t.value || t.value < first || t.value > last) t.value = last;
        row.querySelector('[data-k=pcValue]').placeholder = pcMode.value.endsWith('_pct') ? '%' : '₹';
      }
    };
    row.syncChange = syncChange;
    pcMode.addEventListener('change', () => { syncChange(); requote(); });
    const rt = row.querySelector('[data-k=roomTypeId]');
    const fillPlans = () => {
      const r = rooms.find((x) => String(x.id) === rt.value);
      row.querySelector('[data-k=ratePlanId]').innerHTML = (r?.plans || []).map((p) => `<option value="${p.id}">${esc(p.name)} · ${esc(p.mealPlan)} · ${p.today ? `${p.today.tax ? splitTxt({ price: p.today.beforeTax, tax: p.today.tax, total: p.today.gross }) : money(p.today.gross)} tonight${p.today.offer ? ` · ${esc(p.today.offer)}` : ''}` : money(p.baseRate)}${p.active ? '' : ' (off)'}</option>`).join('');
    };
    rt.addEventListener('change', () => { fillPlans(); requote(); });
    fillPlans();
    row.querySelector('[data-remove]').addEventListener('click', () => { if (roomsBox.children.length > 1) { row.remove(); requote(); } });
    roomsBox.append(row);
  }
  function resetRooms() { roomsBox.innerHTML = ''; roomRow(); }
  resetRooms();
  $('#hb-add').addEventListener('click', () => { roomRow(); requote(); });
  hotelSel.addEventListener('change', () => { resetRooms(); requote(); });
  $('#hb-in').addEventListener('change', () => { if ($('#hb-out').value <= $('#hb-in').value) $('#hb-out').value = addDays($('#hb-in').value, 1); });
  ['#hb-in', '#hb-out'].forEach((id) => $(id).addEventListener('change', () => [...roomsBox.children].forEach((r) => r.syncChange?.())));

  // ── Stay packages (extras of the hotel) ──
  const extrasCard = $('#hb-extras-card');
  const extrasBox = $('#hb-extras');
  const chosen = new Map(); // key → quantity
  let extrasHotel = null;
  const CHARGE = { per_stay: 'per stay', per_night: 'per night', per_guest: 'per guest', per_guest_night: 'per guest per night', per_room_night: 'per room per night' };
  function renderExtras(list, hotelId) {
    if (extrasHotel !== hotelId) chosen.clear(); // another hotel → its own packages
    extrasHotel = hotelId;
    extrasCard.hidden = !list.length;
    extrasBox.innerHTML = list.map((p) => `
      <label class="hb-extra">
        <input type="checkbox" data-x="${esc(p.key)}" ${chosen.has(p.key) ? 'checked' : ''}>
        <span class="hb-extra-main"><strong>${esc(p.name)}</strong><span class="subtle">${p.priceSplit ? splitTxt(p.priceSplit) : money(p.price)} ${esc(CHARGE[p.charge] || p.chargeLabel || '')}${p.description ? ` · ${esc(p.description)}` : ''}</span></span>
        ${p.maxQuantity > 1 ? `<input class="input hb-extra-qty" type="number" min="1" max="${p.maxQuantity}" value="${chosen.get(p.key) || 1}" data-xq="${esc(p.key)}" aria-label="Quantity of ${esc(p.name)}">` : ''}
      </label>`).join('');
  }
  extrasBox.addEventListener('change', (e) => {
    const key = e.target.dataset.x || e.target.dataset.xq;
    if (!key) return;
    const box = extrasBox.querySelector(`[data-x="${CSS.escape(key)}"]`);
    const qty = extrasBox.querySelector(`[data-xq="${CSS.escape(key)}"]`);
    if (e.target.dataset.xq && box && !box.checked) box.checked = true;
    if (box.checked) chosen.set(key, Math.max(1, Number(qty?.value) || 1)); else chosen.delete(key);
    requote();
  });

  function payload() {
    const rooms = [...roomsBox.children].map((row) => {
      const v = (k) => row.querySelector(`[data-k=${k}]`).value;
      return {
        roomTypeId: Number(v('roomTypeId')), ratePlanId: Number(v('ratePlanId')), adults: Number(v('adults')), children: Number(v('children')), childAges: v('childAges').split(',').map((s) => s.trim()).filter(Boolean).map(Number),
        priceChange: v('pcMode') ? { mode: v('pcMode'), value: v('pcValue'), from: v('pcFrom'), to: v('pcTo') } : null,
      };
    });
    const guests = form.guestsText.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = /^(.*?)(?:,\s*(\d{1,3}))?$/.exec(l); return { name: m[1].trim(), age: m[2] ? Number(m[2]) : null }; });
    return {
      hotelId: Number(hotelSel.value), checkIn: form.checkIn.value, checkOut: form.checkOut.value, rooms, coupon: form.coupon.value, extras: [...chosen].map(([key, qty]) => ({ key, qty })), allotmentId: D.allotment ? D.allotment.id : null, email: form.email?.value || '',
      customer: { name: form.name.value, email: form.email.value, phone: form.phone.value, whatsappSame: form.querySelector('[data-wa-same]')?.checked !== false, whatsapp: form.whatsapp.value }, customerId, guests, arrivalTime: form.arrivalTime.value, specialRequests: form.specialRequests.value,
      source: form.source.value, status: form.status.value, paymentMethod: form.paymentMethod.value, paymentAmount: form.paymentAmount.value, walletAmount: form.walletAmount ? form.walletAmount.value : '', paymentReceivedMethod: form.paymentMethod.value === 'pay_at_hotel' ? 'cash' : form.paymentMethod.value, paymentRef: form.paymentRef.value,
    };
  }

  let timer = null;
  let seq = 0;
  function requote() { clearTimeout(timer); timer = setTimeout(runQuote, 250); }
  form.addEventListener('input', (e) => { if (!['name', 'email', 'phone', 'whatsapp', 'whatsappSame', 'guestsText', 'specialRequests', 'arrivalTime', 'paymentRef', 'paymentAmount', 'walletAmount'].includes(e.target.name)) requote(); });
  async function runQuote() {
    const my = ++seq;
    roomsBox.querySelectorAll('[data-err]').forEach((el) => { el.textContent = ''; });
    try {
      const { data: q } = await api('/admin/plugins/hotel/bookings/quote', { method: 'POST', body: payload() });
      if (my !== seq) return;
      if (q.hotel && (extrasHotel !== q.hotel.id || extrasBox.children.length !== (q.availableStayPackages || []).length)) renderExtras(q.availableStayPackages || [], q.hotel.id);
      Object.entries(q.errors || {}).forEach(([k, msg]) => { const m = /^rooms\.(\d+)$/.exec(k); if (m && roomsBox.children[m[1]]) roomsBox.children[m[1]].querySelector('[data-err]').textContent = msg; });
      const general = Object.entries(q.errors || {}).filter(([k]) => !k.startsWith('rooms.')).map(([, v]) => v);
      quoteBox.innerHTML = `${general.length ? `<div class="alert alert-error">${general.map(esc).join('<br>')}</div>` : ''}
        ${q.totals ? `<div class="hl-totals">
          ${'' /* Rooms + stay packages − discount + taxes = Total: with prices that include GST, shown before GST. */}
          <div><span>${q.nights} night${q.nights === 1 ? '' : 's'} · ${q.rooms.length} room${q.rooms.length === 1 ? '' : 's'}${q.totals.taxIncluded ? ' <small class="subtle">(before tax)</small>' : ''}</span><span>${money(q.totals.rooms ?? q.totals.subtotal)}</span></div>
          ${q.rooms.length && q.rooms.every((r) => r.beforeTax !== undefined) ? q.rooms.map((r, i) => (r.tax ? `<div class="hl-extra-line"><small class="subtle">Room ${i + 1}${r.roomType ? ` · ${esc(r.roomType)}` : ''}: ${splitTxt({ price: r.beforeTax, tax: r.tax, total: r.total })} = ${money(r.total)}</small></div>` : '')).join('') : ''}
          ${(q.stayPackages || []).map((x) => `<div><span>${esc(x.name)}${x.quantity > 1 ? ` × ${x.quantity}` : ''} <small class="subtle">(${x.units} × ${money(x.price)})</small></span><span>${money(q.totals.taxIncluded ? (x.amountBeforeTax ?? x.amount) : x.amount)}${x.tax ? `<small class="price-split">+ ${TAXL} ${money(x.tax)} = ${money(x.total)}</small>` : ''}</span></div>`).join('')}
          ${q.totals.discount ? `<div><span>${q.coupon ? `Coupon <code>${esc(q.coupon.code)}</code>` : 'Discount'}${q.totals.taxIncluded ? ' <small class="subtle">(before tax)</small>' : ''}</span><span>− ${money(q.totals.discount)}</span></div>` : ''}
          ${q.taxes.map((t) => `<div><span>${esc(t.label)}</span><span>${money(t.amount)}</span></div>`).join('')}
          <div class="hl-total"><span>Total</span><span>${money(q.totals.total)}</span></div>
          ${q.payNow && q.payNow < q.totals.total ? `<div><span>Due at booking</span><span>${money(q.payNow)}</span></div>` : ''}
          ${q.savings ? `<div class="hl-save-line"><span>Sale / offer savings</span><span>− ${money(q.savings)}</span></div>` : ''}
        </div>` : ''}
        ${q.rooms.filter((r) => r.offer).map((r) => `<p class="subtle">⏰ ${esc(r.roomType)}: ${esc(r.offer.name)} until ${esc(r.offer.endsAt.slice(11))}</p>`).join('')}
        ${q.rooms.map((r, i) => ({ r, i })).filter(({ r }) => r.priceChange).map(({ r, i }) => {
          const d = (r.nightly || []).reduce((t, n) => t + (n.priceChange || 0), 0);
          const pc = r.priceChange;
          const what = `${pc.mode.startsWith('inc') ? '+' : '−'}${pc.mode.endsWith('_pct') ? `${pc.value}%` : `${money(pc.value)} / night`}`;
          return `<p class="subtle">✎ Room ${i + 1} (${esc(r.roomType || '')}): price ${what} for ${pc.from === pc.to ? esc(pc.from) : `${esc(pc.from)} – ${esc(pc.to)}`} · ${d >= 0 ? '+' : '−'}${money(Math.abs(d))} before tax</p>`;
        }).join('')}
        ${(q.notices || []).map((n) => `<p class="subtle">${esc(n)}</p>`).join('')}
        ${q.cancellationPolicy ? `<p class="subtle" style="margin-top:var(--s3)">${esc(q.cancellationPolicy.text)}</p>` : ''}`;
      submit.disabled = !q.ok;
    } catch (err) {
      if (my === seq) { quoteBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`; submit.disabled = true; }
    }
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submit.disabled = true;
    submit.textContent = 'Creating…';
    $('#hb-guest-errors').innerHTML = '';
    try {
      const { data } = await api('/admin/plugins/hotel/bookings', { method: 'POST', body: payload() });
      window.location.href = data.url;
    } catch (err) {
      const errs = err.details?.errors || {};
      $('#hb-guest-errors').innerHTML = Object.entries(errs).filter(([k]) => !k.startsWith('rooms.')).map(([, v]) => `<div class="field-error">${esc(v)}</div>`).join('');
      toast(err.message, 'error');
      submit.disabled = false;
      submit.textContent = 'Create booking';
      requote();
    }
  });
  requote();
})();
