/** WooCommerce — "New order" form (manual orders). */
(() => {
  const form = document.getElementById('wc-order-form');
  if (!form) return;
  const { api, toast } = window.TQ;
  const choices = JSON.parse(document.getElementById('wc-choices').textContent || '[]');
  const preset = JSON.parse(document.getElementById('wc-customer').textContent || 'null');
  const pkgPreset = JSON.parse(document.getElementById('wc-preset')?.textContent || 'null');
  const currency = form.dataset.currency || 'INR';
  const fmt = (n) => { try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(n); } catch { return `${currency} ${n.toFixed(2)}`; } };
  const $ = (sel, root = form) => root.querySelector(sel);
  const linesEl = $('[data-lines]');
  const tpl = document.getElementById('wc-line-tpl');
  const byKey = new Map(choices.map((c) => [`${c.uid}:${c.id}`, c]));

  // ── Customer search ──
  const q = $('[data-cust-q]');
  const results = $('[data-cust-results]');
  const picked = $('[data-cust-picked]');
  const custId = $('[data-k="customerId"]');
  const setB = (k, v) => { const el = $(`[data-b="${k}"]`); if (el) el.value = v || ''; };
  const pick = (c) => {
    custId.value = c ? c.id : '';
    if (c) {
      setB('firstName', c.firstName); setB('lastName', c.lastName); setB('email', c.email); setB('phone', c.phone);
      const same = $('[data-b="whatsappSame"]');
      if (same) { same.checked = c.whatsappSame !== false; same.dispatchEvent(new Event('change', { bubbles: true })); }
      setB('whatsapp', c.whatsappSame === false ? c.whatsapp : '');
      ['address1', 'address2', 'city', 'state', 'postcode', 'country'].forEach((k) => setB(k, (c.billing || {})[k] || (k === 'country' ? 'IN' : '')));
      picked.querySelector('span').textContent = `✓ ${c.name || c.email} · ${c.email}`;
    }
    picked.hidden = !c;
    $('.wc-cust-search').hidden = Boolean(c);
    results.hidden = true;
  };
  let timer;
  q?.addEventListener('input', () => {
    clearTimeout(timer);
    const term = q.value.trim();
    if (term.length < 2) { results.hidden = true; return; }
    timer = setTimeout(async () => {
      try {
        const res = await api(`/admin/plugins/woocommerce/customers/search.json?q=${encodeURIComponent(term)}`);
        results.innerHTML = '';
        if (!res.data.length) { results.innerHTML = '<div class="wc-cust-empty subtle">No customer found — fill in the details below.</div>'; }
        res.data.forEach((c) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'wc-cust-item';
          b.innerHTML = `<strong></strong><span class="subtle"></span>`;
          b.querySelector('strong').textContent = c.name || c.email;
          b.querySelector('span').textContent = [c.email, c.phone].filter(Boolean).join(' · ');
          b.addEventListener('click', () => pick(c));
          results.appendChild(b);
        });
        results.hidden = false;
      } catch { results.hidden = true; }
    }, 250);
  });
  $('[data-cust-clear]')?.addEventListener('click', () => { pick(null); q.value = ''; q.focus(); });
  if (preset) pick(preset);

  // ── Package lines ──
  const groups = [...new Set(choices.map((c) => c.type))];
  const fillPackages = (select) => {
    groups.forEach((g) => {
      const og = document.createElement('optgroup');
      og.label = g;
      choices.filter((c) => c.type === g).forEach((c) => {
        const o = document.createElement('option');
        o.value = `${c.uid}:${c.id}`;
        // "Package Name (₹18,999)" — per person now, tax included.
        o.textContent = `${c.label || c.name}${c.status && c.status !== 'published' ? ` — ${c.status}` : ''}`;
        og.appendChild(o);
      });
      select.appendChild(og);
    });
  };
  const lineChoice = (line) => byKey.get(line.querySelector('[data-l="pkg"]').value) || null;
  // Festival / offer maths — the same as the server (it re-checks everything when the order is saved).
  const applyFestival = (r, p) => ({ fixed: r.value, increase_percent: p * (1 + r.value / 100), increase_amount: p + r.value, decrease_percent: Math.max(0, p * (1 - r.value / 100)), decrease_amount: Math.max(0, p - r.value) }[r.mode] ?? p);
  const applyOffer = (o, p) => ({ fixed: Math.min(p, o.value), percent_off: Math.max(0, p * (1 - o.value / 100)), amount_off: Math.max(0, p - o.value) }[o.mode] ?? p);
  const r2 = (n) => Math.round(n * 100) / 100;
  // Every price shown as "Price ₹41,903.81 + GST ₹2,095.19" (before GST + GST), as the server and the invoice show it.
  const TAXL = document.querySelector('[data-t-sub-l]')?.dataset.taxLabel || 'GST';
  const split = (amount, rate, incl) => {
    const P = Math.round((Number(amount) || 0) * 100);
    const r = (Number(rate) || 0) / 100;
    if (!r) return { price: P / 100, tax: 0, total: P / 100 };
    if (incl) { const n = Math.round(P / (1 + r)); return { price: n / 100, tax: (P - n) / 100, total: P / 100 }; }
    const t = Math.round(P * r);
    return { price: P / 100, tax: t / 100, total: (P + t) / 100 };
  };
  const splitTxt = (amount, rate, incl) => { const x = split(amount, rate, incl); return x.tax ? `Price ${fmt(x.price)} + ${TAXL} ${fmt(x.tax)}` : fmt(x.total); };
  /** Price per person for the line before the backend user's change → { price, note }. */
  const priceFor = (c, date, qty) => {
    if (!c) return { price: null };
    if (c.fixed) {
      const d = c.dates.find((x) => x.date === date);
      if (!d) return { price: c.price, note: null };
      if (d.offer && qty < d.offer.minPersons) return { price: d.beforeOffer, note: `${d.offer.name}: at least ${d.offer.minPersons} persons for the sale price` };
      return { price: d.price, note: [d.festival, d.offer?.name].filter(Boolean).join(' · ') || null };
    }
    if (c.price === null) return { price: null };
    let p = c.price;
    const notes = [];
    if (date) {
      const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
      const f = (c.festivals || []).filter((x) => x.stayFrom <= date && date <= x.stayTo && (!x.weekdays.length || x.weekdays.includes(wd))).sort((a, b) => b.priority - a.priority)[0];
      if (f) { p = applyFestival(f, p); notes.push(f.name); }
    }
    const o = c.liveOffer;
    if (o && (!date || ((!o.stayFrom || date >= o.stayFrom) && (!o.stayTo || date <= o.stayTo)))) {
      if (qty >= o.minPersons) { const s = applyOffer(o, p); if (s < p) { p = s; notes.push(o.name); } } else notes.push(`${o.name}: at least ${o.minPersons} persons for the sale price`);
    }
    return { price: r2(p), note: notes.join(' · ') || null };
  };
  const adjust = (p, mode, v) => {
    if (!mode || p === null) return p;
    const delta = mode.endsWith('_pct') ? (p * v) / 100 : v;
    return r2(Math.max(0, mode.startsWith('inc') ? p + delta : p - delta));
  };
  /** Variant (price tier) picker under the package: shown only when the package has tiers. */
  const setupVariant = (line) => {
    const c = lineChoice(line);
    const sel = line.querySelector('[data-l="variant"]');
    const list = (c && c.variants) || [];
    sel.hidden = !list.length;
    sel.innerHTML = list.map((v) => `<option value="${v.key}">${v.name.replace(/[<>&"]/g, '')} — ${v.extra === 0 ? 'base price' : `${v.extra > 0 ? '+' : '−'} ${splitTxt(Math.abs(v.extra), c.taxRate, c.inclusive)}/person`}</option>`).join('');
    const def = list.find((v) => v.isDefault) || list[0];
    if (def) sel.value = def.key;
  };
  const variantExtra = (line, c) => {
    const key = line.querySelector('[data-l="variant"]').value;
    const v = ((c && c.variants) || []).find((x) => x.key === key);
    return v ? v.extra : 0;
  };
  const setupDate = (line) => {
    const c = lineChoice(line);
    const box = line.querySelector('[data-l="dateBox"]');
    const old = line.querySelector('[data-l="date"]')?.value || '';
    if (c && c.fixed) {
      const sel = document.createElement('select');
      sel.className = 'select';
      sel.dataset.l = 'date';
      sel.setAttribute('aria-label', 'Travel date');
      sel.innerHTML = `<option value="">${c.dates.length ? 'Choose a travel date…' : 'No travel dates set'}</option>`;
      c.dates.forEach((d) => {
        const o = document.createElement('option');
        o.value = d.date;
        o.textContent = `${d.date} — ${d.price !== null ? `${splitTxt(d.price, c.taxRate, c.inclusive)}/person` : 'no price'}${d.onSale ? ' (sale)' : ''}${d.seats !== null ? ` · ${d.seatsLeft} of ${d.seats} seat${d.seats === 1 ? '' : 's'} left` : ''}${d.soldOut ? ' · sold out' : ''}`;
        o.disabled = Boolean(d.soldOut);
        sel.appendChild(o);
      });
      if (c.dates.some((d) => d.date === old)) sel.value = old;
      box.replaceChildren(sel);
    } else {
      const inp = document.createElement('input');
      inp.className = 'input'; inp.type = 'date'; inp.dataset.l = 'date'; inp.value = /^\d{4}-\d{2}-\d{2}$/.test(old) ? old : '';
      inp.setAttribute('aria-label', 'Travel date');
      box.replaceChildren(inp);
    }
  };
  const refreshLine = (line) => {
    const c = lineChoice(line);
    const date = line.querySelector('[data-l="date"]')?.value;
    const qty = Number(line.querySelector('[data-l="qty"]').value) || 0;
    const adjSel = line.querySelector('[data-l="adj"]');
    const adjVal = line.querySelector('[data-l="adjv"]');
    adjVal.hidden = !adjSel.value;
    adjVal.placeholder = adjSel.value.endsWith('_pct') ? '%' : '₹';
    const base = priceFor(c, date, qty);
    const extra = variantExtra(line, c);
    const p = base.price === null ? null : r2(Math.max(0, base.price + extra)); // the tier's difference is added on top
    const unit = adjust(p, adjSel.value, Number(adjVal.value) || 0);
    const hint = line.querySelector('[data-l="hint"]');
    const d = c && c.fixed ? c.dates.find((x) => x.date === date) : null;
    const minP = d ? d.minPersons : c?.minPersons;
    const maxP = d ? d.maxPersons : c?.maxPersons;
    hint.textContent = c ? [
      `${minP}${maxP ? `–${maxP}` : '+'} persons`,
      d && d.seats !== null ? `${d.seatsLeft} seat${d.seatsLeft === 1 ? '' : 's'} left` : null,
      c.regularPrice !== null ? `regular ${splitTxt(r2(c.regularPrice + extra), c.taxRate, c.inclusive)}` : 'no regular price',
      p !== null && p !== c.regularPrice ? `today ${splitTxt(p, c.taxRate, c.inclusive)}${base.note ? ` (${base.note})` : ''}` : base.note,
      adjSel.value && p !== null ? `after change ${splitTxt(unit, c.taxRate, c.inclusive)}` : null,
      c.taxRate ? `${TAXL} ${c.taxRate}%${c.inclusive ? ' (included in the price entered)' : ' (added to the price entered)'}` : `no ${TAXL}`,
    ].filter(Boolean).join(' · ') : '';
    line.dataset.total = String(qty * (unit ?? 0));
    line.dataset.rate = String(c?.taxRate || 0);
    line.dataset.incl = c?.inclusive ? '1' : '';
    const totEl = line.querySelector('[data-l="total"]');
    if (c && unit !== null) {
      const x = split(qty * unit, c.taxRate, c.inclusive);
      totEl.replaceChildren(document.createTextNode(fmt(x.total)));
      if (x.tax) { const sm = document.createElement('small'); sm.className = 'wc-split'; sm.textContent = `Price ${fmt(x.price)} + ${TAXL} ${fmt(x.tax)}`; totEl.appendChild(sm); }
    } else totEl.textContent = '—';
    totals();
  };
  const addLine = () => {
    const line = tpl.content.firstElementChild.cloneNode(true);
    fillPackages(line.querySelector('[data-l="pkg"]'));
    linesEl.appendChild(line);
    line.querySelector('[data-l="pkg"]').addEventListener('change', () => { setupVariant(line); setupDate(line); refreshLine(line); });
    line.addEventListener('input', (e) => { if (e.target.dataset.l !== 'pkg') refreshLine(line); });
    line.addEventListener('change', (e) => { if (['date', 'adj', 'variant'].includes(e.target.dataset.l)) refreshLine(line); });
    line.querySelector('[data-line-remove]').addEventListener('click', () => { line.remove(); if (!linesEl.children.length) addLine(); totals(); });
    return line;
  };
  const totals = () => {
    const sub = [...linesEl.querySelectorAll('[data-line]')].reduce((t, l) => t + (Number(l.dataset.total) || 0), 0);
    const disc = Math.min(sub, Number($('[data-k="discount"]').value) || 0);
    // Discount spread over the lines, then tax per line (as the server does).
    let tax = 0;
    let total = 0;
    [...linesEl.querySelectorAll('[data-line]')].forEach((l) => {
      const net = Number(l.dataset.total) || 0;
      const taxable = net - (sub ? (disc * net) / sub : 0);
      const r = (Number(l.dataset.rate) || 0) / 100;
      const t = l.dataset.incl ? taxable - taxable / (1 + r) : taxable * r;
      tax += t;
      total += l.dataset.incl ? taxable : taxable + t;
    });
    // Shown so that Subtotal − Discount + tax = Total (as the server shows it): with prices that include tax,
    // the subtotal and the discount are shown before tax.
    const P = (v) => Math.round(v * 100);
    const subP = P(sub); const dP = P(disc); const taxP = P(tax); const totP = P(total);
    const inside = subP - dP + taxP - totP;
    let subS = subP; let dS = dP;
    if (inside > 0) { const ga = subP - dP; const na = ga - inside; dS = ga > 0 ? Math.round((dP * na) / ga) : dP; subS = na + dS; }
    const lbl = $('[data-t-sub-l]');
    const tl = lbl?.dataset.taxLabel || 'tax';
    if (lbl) lbl.textContent = inside > 0 ? `Subtotal (before ${tl})` : 'Subtotal';
    const dl = $('[data-t-disc-l]');
    if (dl) dl.textContent = inside > 0 && dS ? `Discount (before ${tl})` : 'Discount';
    $('[data-t-sub]').textContent = fmt(subS / 100);
    $('[data-t-disc]').textContent = dS ? `− ${fmt(dS / 100)}` : fmt(0);
    const taxEl = $('[data-t-tax]');
    if (taxEl) taxEl.textContent = fmt(taxP / 100);
    $('[data-t-total]').textContent = fmt(totP / 100);
  };
  $('[data-line-add]').addEventListener('click', () => addLine().querySelector('select').focus());
  $('[data-k="discount"]').addEventListener('input', totals);
  const first = addLine();
  if (pkgPreset && byKey.has(pkgPreset.key)) {
    first.querySelector('[data-l="pkg"]').value = pkgPreset.key;
    setupVariant(first);
    setupDate(first);
    if (pkgPreset.date) first.querySelector('[data-l="date"]').value = pkgPreset.date;
    if (pkgPreset.persons) first.querySelector('[data-l="qty"]').value = pkgPreset.persons;
    refreshLine(first);
  }
  totals();

  // ── Submit ──
  const val = (k) => $(`[data-k="${k}"]`);
  const errEl = $('[data-form-error]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
    const billing = {};
    form.querySelectorAll('[data-b]').forEach((el) => { billing[el.dataset.b] = el.type === 'checkbox' ? (el.checked ? 'yes' : 'no') : el.value; });
    const lines = [...linesEl.querySelectorAll('[data-line]')].map((l) => {
      const [type, id] = (l.querySelector('[data-l="pkg"]').value || ':').split(':');
      const vSel = l.querySelector('[data-l="variant"]');
      return { type, id: id ? Number(id) : null, variant: vSel && !vSel.hidden ? vSel.value : '', travelDate: l.querySelector('[data-l="date"]').value, quantity: Number(l.querySelector('[data-l="qty"]').value), adjustMode: l.querySelector('[data-l="adj"]').value, adjustValue: l.querySelector('[data-l="adj"]').value ? l.querySelector('[data-l="adjv"]').value : '' };
    }); // every row, so server error numbers match the rows
    const travellers = val('travellers').value.split(/\r?\n/).map((line) => {
      const m = /^(.*?)(?:,\s*(\d{1,3}))?\s*$/.exec(line.trim());
      return m && m[1] ? { name: m[1].trim(), age: m[2] ? Number(m[2]) : null } : null;
    }).filter(Boolean);
    const body = {
      customerId: val('customerId').value ? Number(val('customerId').value) : null,
      billing, lines, travellers,
      discount: val('discount').value, status: val('status').value, paymentMethod: val('paymentMethod').value, transactionId: val('transactionId').value, amountReceived: val('amountReceived') ? val('amountReceived').value : '', walletAmount: val('walletAmount') ? val('walletAmount').value : '', receiptNo: val('receiptNo') ? val('receiptNo').value : '', payInFull: val('payInFull') ? val('payInFull').checked : false,
      customerNote: val('customerNote').value, privateNote: val('privateNote').value, notifyCustomer: val('notifyCustomer').checked,
      allotmentId: form.dataset.allotment ? Number(form.dataset.allotment) : null,
    };
    const btn = form.querySelector('button[type="submit"]');
    btn.classList.add('is-loading');
    btn.disabled = true;
    try {
      const res = await api('/admin/plugins/woocommerce/orders', { method: 'POST', body });
      toast(`Order ${res.number} created`, 'success', 1800);
      window.location.href = res.url;
    } catch (err) {
      const fields = err.details?.errors || {};
      const rows = linesEl.querySelectorAll('[data-line]');
      Object.keys(fields).forEach((k) => {
        let m = /^billing\.(\w+)$/.exec(k);
        if (m) return $(`[data-b="${m[1]}"]`)?.classList.add('invalid');
        m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        if (m) {
          const map = { id: 'pkg', travelDate: 'date', quantity: 'qty', unitPrice: 'adjv', adjustValue: 'adjv' };
          return rows[Number(m[1])]?.querySelector(`[data-l="${map[m[2]] || 'pkg'}"]`)?.classList.add('invalid');
        }
        val(k)?.classList.add('invalid');
      });
      errEl.textContent = Object.values(fields).join(' ') || err.message;
      errEl.hidden = false;
      form.querySelector('.invalid')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } finally {
      btn.classList.remove('is-loading');
      btn.disabled = false;
    }
  });
})();
