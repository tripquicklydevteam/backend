/* Export menu + Import dialog for every section (partials/data-transfer.ejs). */
(() => {
  const { api, toast, esc, openOverlay, closeOverlay } = window.TQ;
  const icon = (d) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const X = '<span class="icon icon-emoji" aria-hidden="true">✖️</span>';
  const UP = '<span class="icon icon-emoji" aria-hidden="true">⬆️</span>';

  // ── Export: download with fetch so errors show as a toast ──────────────────
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('a[data-dt-export]');
    if (!a) {
      // Close open menus when clicking elsewhere.
      document.querySelectorAll('details.dt-menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
      return;
    }
    e.preventDefault();
    const menu = a.closest('details');
    if (menu) menu.open = false;
    const btn = menu?.querySelector('summary');
    btn?.classList.add('is-busy');
    try {
      const res = await api(a.href, { raw: true });
      if (!res.ok) {
        let msg = `Export failed (${res.status})`;
        try { msg = (await res.json())?.error?.message || msg; } catch { /* not JSON */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'export';
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      const rows = res.headers.get('x-export-rows');
      toast(`Exported ${rows ?? ''} row${rows === '1' ? '' : 's'} → ${name}`.replace('  ', ' '), 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn?.classList.remove('is-busy');
    }
  });

  // ── Import dialog ───────────────────────────────────────────────────────────
  let overlay = null;
  let state = null;

  function build() {
    overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="modal modal-lg dt-modal" role="dialog" aria-modal="true" aria-labelledby="dt-title">
        <div class="modal-head"><h3 id="dt-title">Import</h3><button class="btn btn-ghost btn-icon" type="button" data-close-modal aria-label="Close">${X}</button></div>
        <div class="modal-body" id="dt-body"></div>
        <div class="modal-foot" id="dt-foot"></div>
      </div>`;
    document.body.append(overlay);
  }

  const body = () => overlay.querySelector('#dt-body');
  const foot = () => overlay.querySelector('#dt-foot');
  const fmtBytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

  async function open(key, label) {
    if (!overlay) build();
    overlay.querySelector('#dt-title').textContent = `Import · ${label || ''}`;
    body().innerHTML = '<p class="subtle">Loading…</p>';
    foot().innerHTML = '';
    openOverlay(overlay);
    try {
      const { data } = await api(`/admin/data/${encodeURIComponent(key)}/info`);
      if (!data.import) throw new Error('You cannot import into this section.');
      state = { key, info: data, file: null };
      step1();
    } catch (err) {
      body().innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  }

  function step1() {
    const { info } = state;
    const imp = info.import;
    const base = `/admin/data/${encodeURIComponent(state.key)}`;
    const modes = imp.modes.map((m) => `<label class="dt-choice"><input type="radio" name="dt-mode" value="${esc(m.value)}"${m.value === (state.mode || imp.modes[0].value) ? ' checked' : ''}> ${esc(m.label)}</label>`).join('');
    const match = imp.matchFields.length
      ? `<label class="field dt-match"><span class="label">Find existing rows by</span><select class="select" id="dt-match">${imp.matchFields.map((m) => `<option value="${esc(m.key)}"${m.key === (state.match || imp.defaultMatch) ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>`
      : '';
    body().innerHTML = `
      <label class="dropzone dt-drop" id="dt-drop">
        ${UP}
        <span id="dt-file-label">${state.file ? `<strong>${esc(state.file.name)}</strong> · ${fmtBytes(state.file.size)}` : 'Drop a file here or <u>browse</u>'}</span>
        <small class="subtle">CSV, Excel (.xlsx), JSON or XML · up to ${imp.maxRows.toLocaleString()} rows, ${fmtBytes(imp.maxBytes)}</small>
        <input type="file" id="dt-file" accept="${esc(imp.accept)}" hidden>
      </label>
      <p class="subtle dt-template">Need the right columns? Download a template:
        <a href="${base}/template?format=csv" download>CSV</a> ·
        <a href="${base}/template?format=xlsx" download>Excel</a> ·
        <a href="${base}/template?format=json" download>JSON</a> ·
        <a href="${base}/template?format=xml" download>XML</a>
        — or export this section and edit the file.</p>
      ${imp.modes.length > 1 ? `<div class="field"><span class="label">What should the import do?</span><div class="dt-choices">${modes}</div></div>` : `<input type="hidden" name="dt-mode" value="${esc(imp.modes[0].value)}">`}
      <div class="dt-grid">
        ${match}
        <label class="field dt-empty"><span class="label">Empty cells</span><select class="select" id="dt-empty"><option value="keep">Keep the current value</option><option value="clear"${state.emptyCells === 'clear' ? ' selected' : ''}>Clear the field</option></select></label>
      </div>
      <label class="check"><input type="checkbox" id="dt-skip"${state.skipInvalid ? ' checked' : ''}> Skip rows with errors (import the valid rows only)</label>
      ${imp.notes.length ? `<ul class="dt-notes">${imp.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <details class="dt-cols"><summary>Columns this section understands (${imp.columns.length})</summary><p>${imp.columns.map((c) => `<code>${esc(c)}</code>`).join(' ')}</p></details>`;
    foot().innerHTML = '<button class="btn" type="button" data-close-modal>Cancel</button><button class="btn btn-primary" type="button" id="dt-check" disabled>Check file</button>';

    const input = body().querySelector('#dt-file');
    const drop = body().querySelector('#dt-drop');
    const setFile = (f) => {
      if (!f) return;
      if (f.size > imp.maxBytes) { toast(`The file is too large (max ${fmtBytes(imp.maxBytes)}).`, 'error'); return; }
      if (/\.pdf$/i.test(f.name)) { toast('PDF files can only be exported. To import, use CSV, Excel, JSON or XML.', 'error'); return; }
      state.file = f;
      body().querySelector('#dt-file-label').innerHTML = `<strong>${esc(f.name)}</strong> · ${fmtBytes(f.size)}`;
      foot().querySelector('#dt-check').disabled = false;
    };
    input.addEventListener('change', () => setFile(input.files[0]));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); setFile(e.dataTransfer.files[0]); });
    const sync = () => {
      const mode = body().querySelector('[name="dt-mode"]:checked, input[type=hidden][name="dt-mode"]')?.value;
      const m = body().querySelector('.dt-match');
      if (m) m.hidden = mode === 'create';
      body().querySelector('.dt-empty').hidden = mode === 'create';
    };
    body().querySelectorAll('[name="dt-mode"]').forEach((r) => r.addEventListener('change', sync));
    sync();
    if (state.file) foot().querySelector('#dt-check').disabled = false;
    foot().querySelector('#dt-check').addEventListener('click', () => send(false));
  }

  function readOptions() {
    state.mode = body().querySelector('[name="dt-mode"]:checked, input[type=hidden][name="dt-mode"]')?.value;
    state.match = body().querySelector('#dt-match')?.value || '';
    state.emptyCells = body().querySelector('#dt-empty')?.value || 'keep';
    state.skipInvalid = Boolean(body().querySelector('#dt-skip')?.checked);
  }

  async function send(confirm) {
    if (!confirm) readOptions();
    const fd = new FormData();
    fd.append('mode', state.mode || '');
    fd.append('match', state.match || '');
    fd.append('emptyCells', state.emptyCells || 'keep');
    fd.append('skipInvalid', state.skipInvalid ? '1' : '');
    if (confirm) fd.append('confirm', '1');
    fd.append('file', state.file);
    const btn = foot().querySelector('.btn-primary');
    if (btn) { btn.disabled = true; btn.textContent = confirm ? 'Importing…' : 'Checking…'; }
    try {
      const { data } = await api(`/admin/data/${encodeURIComponent(state.key)}/import`, { method: 'POST', body: fd });
      if (confirm) done(data); else preview(data);
    } catch (err) {
      const lines = Array.isArray(err.details?.errors) ? err.details.errors : [];
      if (confirm) {
        body().insertAdjacentHTML('afterbegin', `<div class="alert alert-error">${esc(err.message)}${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</div>`);
        if (btn) { btn.disabled = false; btn.textContent = 'Try again'; }
      } else {
        toast(err.message, 'error');
        if (btn) { btn.disabled = false; btn.textContent = 'Check file'; }
      }
    }
  }

  const BADGE = { create: ['New', 'badge-published'], update: ['Update', 'badge-scheduled'], skip: ['No change', ''], error: ['Error', 'badge-danger'] };
  function table(rows) {
    if (!rows.length) return '';
    return `<div class="table-wrap dt-table"><table class="table"><thead><tr><th>Row</th><th>Result</th><th>Item</th><th>Details</th></tr></thead><tbody>${rows.map((r) => {
      const [txt, cls] = BADGE[r.action] || [r.action, ''];
      return `<tr class="${r.action === 'error' ? 'is-error' : ''}"><td>${r.line}</td><td><span class="badge ${cls}">${txt}</span></td><td>${esc(r.label || '')}${r.id ? ` <span class="subtle">#${r.id}</span>` : ''}</td><td>${r.errors.length ? `<ul class="dt-errs">${r.errors.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : esc(r.reason || '')}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function stats(d, saved) {
    const items = saved
      ? [['Added', d.created, 'ok'], ['Updated', d.updated, 'ok'], ['Unchanged', d.skip, ''], ['Not imported', d.invalid + d.failed, d.invalid + d.failed ? 'bad' : '']]
      : [['New', d.create, 'ok'], ['Updates', d.update, 'ok'], ['No change', d.skip, ''], ['Errors', d.invalid, d.invalid ? 'bad' : '']];
    return `<div class="dt-stats">${items.map(([l, n, c]) => `<div class="dt-stat ${c}"><strong>${n}</strong><span>${l}</span></div>`).join('')}</div>`;
  }

  function preview(d) {
    state.preview = d;
    const ready = d.create + d.update;
    const blocked = d.invalid > 0 && !state.skipInvalid;
    body().innerHTML = `
      <p><strong>${esc(state.file.name)}</strong> · ${d.format.toUpperCase()} · ${d.total} row${d.total === 1 ? '' : 's'} checked. <span class="subtle">Nothing has been saved yet.</span></p>
      ${stats(d, false)}
      ${d.ignoredColumns.length ? `<div class="alert alert-warning">Ignored column${d.ignoredColumns.length === 1 ? '' : 's'}: ${d.ignoredColumns.map((c) => `<code>${esc(c)}</code>`).join(' ')}</div>` : ''}
      ${blocked ? `<div class="alert alert-error">${d.invalid} row${d.invalid === 1 ? ' has' : 's have'} errors. Fix the file and check it again, or go back and tick “Skip rows with errors”.</div>` : ''}
      ${!ready && !blocked ? '<div class="alert alert-info">There is nothing to import — every row matches the current data.</div>' : ''}
      ${table(d.rows)}
      ${d.total > d.rows.length ? `<p class="subtle">Showing the first ${d.rows.length} rows.</p>` : ''}`;
    foot().innerHTML = `<button class="btn" type="button" id="dt-back">Back</button><button class="btn btn-primary" type="button" id="dt-go"${!ready || blocked ? ' disabled' : ''}>Import ${ready} row${ready === 1 ? '' : 's'}</button>`;
    foot().querySelector('#dt-back').addEventListener('click', step1);
    foot().querySelector('#dt-go').addEventListener('click', () => send(true));
  }

  function done(d) {
    state.changed = d.created + d.updated > 0;
    body().innerHTML = `
      <div class="alert ${d.failed ? 'alert-warning' : 'alert-success'}">Import finished${d.failed ? ` — ${d.failed} row${d.failed === 1 ? '' : 's'} could not be saved` : ''}.</div>
      ${stats(d, true)}
      ${table(d.rows.filter((r) => r.action !== 'skip'))}`;
    foot().innerHTML = '<button class="btn btn-primary" type="button" id="dt-close">Done</button>';
    foot().querySelector('#dt-close').addEventListener('click', () => { closeOverlay(overlay); if (state.changed) window.location.reload(); });
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dt-import]');
    if (!b) return;
    const box = b.closest('[data-dt-key]');
    open(box.dataset.dtKey, box.dataset.dtLabel);
  });
})();
