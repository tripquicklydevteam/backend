/* WooCommerce → Taxes: switch flat / slab rates and show what a customer pays for an example price. */
(() => {
  const form = document.querySelector('[data-wc-taxes]');
  if (!form) return;
  const inr = (n) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  const rateFor = (card, amount) => {
    const slabMode = card.querySelector('[data-tax-mode][value="slabs"]')?.checked;
    if (!slabMode) return Number(card.querySelector('[data-tax-rate]')?.value) || 0;
    const rows = [];
    const ups = card.querySelectorAll('[name$="[upTo]"]');
    card.querySelectorAll('[name$="[rate]"][name*="[slabs]"]').forEach((r, i) => {
      if (r.value === '' && ups[i].value === '') return;
      rows.push({ upTo: ups[i].value === '' ? Infinity : Number(ups[i].value), rate: Number(r.value) || 0 });
    });
    rows.sort((a, b) => a.upTo - b.upTo);
    return (rows.find((x) => amount <= x.upTo) || { rate: 0 }).rate;
  };
  const sync = (card) => {
    const slabMode = card.querySelector('[data-tax-mode][value="slabs"]')?.checked;
    const flat = card.querySelector('[data-tax-flat]');
    const slabs = card.querySelector('[data-tax-slabs]');
    if (flat) flat.hidden = Boolean(slabMode);
    if (slabs) slabs.hidden = !slabMode;
    const ex = card.querySelector('[data-tax-example]');
    if (!ex) return;
    const on = card.querySelector('[name$="[enabled]"]').checked;
    const incl = card.querySelector('[data-tax-incl]').checked;
    const amount = Number(ex.dataset.amount);
    const rate = on ? rateFor(card, amount) : 0;
    const pay = incl ? amount : Math.round(amount * (1 + rate / 100) * 100) / 100;
    const tax = incl ? Math.round((amount - amount / (1 + rate / 100)) * 100) / 100 : pay - amount;
    ex.querySelector('[data-tax-pay]').textContent = `${inr(pay)} (${rate}% · tax ${inr(tax)}${incl ? ' included' : ' added'})`;
  };
  form.querySelectorAll('[data-tax-section]').forEach((card) => {
    card.addEventListener('input', () => sync(card));
    card.addEventListener('change', () => sync(card));
    sync(card);
  });
})();
