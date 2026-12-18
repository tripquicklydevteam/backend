/* Media Library page: drag & drop uploads with progress, details drawer, metadata editing. */
(function () {
  'use strict';
  const { api, toast, esc, $, $$, tz } = window.TQ;
  const dropzone = $('#dropzone');
  const fileInput = $('#file-input');
  const progress = $('#upload-progress');
  const drawer = $('#media-drawer');
  const form = $('#md-form');
  let current = null;
  let pageData = {};
  try { pageData = JSON.parse($('#media-page-data').textContent) || {}; } catch { /* ignore */ }
  const inTrash = Boolean(pageData.inTrash);
  // Trashed files are read-only until restored.
  if (inTrash && form) [...form.elements].forEach((el) => { if (el.matches('input:not(#md-url), textarea, select')) { el.readOnly = true; if (el.tagName === 'SELECT') el.disabled = true; } });

  // ── uploads (XHR for progress events) ──────────────────────────────────────
  function uploadOne(file, folderId) {
    return new Promise((resolve, reject) => {
      const row = document.createElement('div');
      row.innerHTML = `<div class="row" style="gap:8px;flex-wrap:nowrap"><span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(file.name)}</span><span class="subtle" data-pct>0%</span></div><div class="progress"><span style="width:0%"></span></div>`;
      progress.append(row);
      const bar = row.querySelector('.progress > span');
      const pct = row.querySelector('[data-pct]');
      const fd = new FormData();
      fd.append('files', file);
      if (folderId) fd.append('folderId', folderId);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/admin/media/upload');
      xhr.setRequestHeader('x-csrf-token', document.querySelector('meta[name="csrf-token"]').content);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('x-requested-with', 'fetch');
      xhr.upload.addEventListener('progress', (e) => {
        if (!e.lengthComputable) return;
        const p = Math.round((e.loaded / e.total) * 100);
        bar.style.width = `${p}%`;
        pct.textContent = `${p}%`;
      });
      xhr.addEventListener('load', () => {
        let body = null;
        try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300) { pct.textContent = 'done'; resolve(body); }
        else { pct.textContent = 'failed'; row.style.color = 'var(--danger)'; reject(new Error(body?.error?.message || `Upload failed (${xhr.status})`)); }
      });
      xhr.addEventListener('error', () => { pct.textContent = 'failed'; reject(new Error('Network error')); });
      xhr.send(fd);
    });
  }

  async function uploadAll(files) {
    if (!files || !files.length) return;
    const folderId = dropzone.dataset.folder || '';
    let ok = 0;
    for (const f of files) {
      try { await uploadOne(f, folderId); ok += 1; } catch (err) { toast(`${f.name}: ${err.message}`, 'error', 6000); }
    }
    if (ok) {
      toast(`${ok} file${ok === 1 ? '' : 's'} uploaded`, 'success');
      setTimeout(() => window.location.reload(), 600);
    }
  }

  if (dropzone) {
    dropzone.addEventListener('click', (e) => { if (!e.target.closest('.upload-progress')) fileInput.click(); });
    dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
    fileInput.addEventListener('change', () => { uploadAll([...fileInput.files]); fileInput.value = ''; });
    ['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('over'); }));
    dropzone.addEventListener('drop', (e) => uploadAll([...e.dataTransfer.files]));
    // Allow dropping anywhere on the page.
    document.addEventListener('dragover', (e) => e.preventDefault());
    document.addEventListener('drop', (e) => { if (!dropzone.contains(e.target)) { e.preventDefault(); uploadAll([...e.dataTransfer.files]); } });
  }

  // ── details drawer ─────────────────────────────────────────────────────────
  const fmtBytes = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);
  function open(media) {
    current = media;
    $$('.media-card.selected').forEach((c) => c.classList.remove('selected'));
    document.querySelector(`.media-card[data-media*='"id":${media.id},']`)?.classList.add('selected');
    const preview = $('#md-preview');
    preview.style.backgroundImage = '';
    preview.innerHTML = '';
    if (media.kind === 'image') preview.style.backgroundImage = `url('${media.url}')`;
    else if (media.kind === 'video') preview.innerHTML = `<video src="${esc(media.url)}" controls preload="metadata"></video>`;
    else preview.innerHTML = `<div style="font-size:2.4rem">${media.kind === 'pdf' ? '📄' : '📎'}</div>`;
    form.elements.name.value = media.name || '';
    form.elements.alternativeText.value = media.alternativeText || '';
    form.elements.caption.value = media.caption || '';
    form.elements.folderId.value = media.folderId ? String(media.folderId) : 'root';
    $('#md-url').value = new URL(media.url, window.location.origin).href;
    $('#md-open').href = media.url;
    $('#md-meta').innerHTML = `
      <dt>Type</dt><dd>${esc(media.mime)}</dd>
      <dt>Size</dt><dd>${fmtBytes(media.size)}</dd>
      ${media.width ? `<dt>Dimensions</dt><dd>${media.width} × ${media.height}px</dd>` : ''}
      <dt>Uploaded</dt><dd>${tz.format(media.createdAt)}</dd>
      ${media.deletedAt ? `<dt>Deleted</dt><dd>${tz.format(media.deletedAt)}</dd>` : ''}
      <dt>ID</dt><dd>#${media.id}</dd>`;
    showSizes(media);
    drawer.classList.add('open');
  }

  // ── sizes & focal point ────────────────────────────────────────────────────
  function showSizes(media) {
    const box = $('#md-sizes');
    const list = $('#md-sizes-list');
    const hint = $('#md-focal-hint');
    const isImage = media.kind === 'image' && media.width;
    if (hint) hint.hidden = !(isImage && $('#md-preview').dataset.canFocus);
    if (!box || !list) return;
    const f = media.formats || {};
    box.hidden = media.kind !== 'image';
    list.innerHTML = Object.keys(f).length
      ? Object.entries(f).sort((a, b) => a[1].width - b[1].width).map(([k, v]) => `<li><a href="${esc(v.url)}" target="_blank" rel="noopener"><code>${esc(k)}</code></a> ${v.width} × ${v.height}px · ${fmtBytes(v.size || 0)} · ${esc(String(v.mime || '').replace('image/', ''))}</li>`).join('')
      : '<li class="subtle">No sizes yet — press “Regenerate sizes”.</li>';
    drawFocal(media);
  }
  /** Where the (contained) image sits inside the preview box. */
  function imageBox(media) {
    const r = $('#md-preview').getBoundingClientRect();
    const scale = Math.min(r.width / media.width, r.height / media.height);
    const w = media.width * scale;
    const h = media.height * scale;
    return { r, w, h, ox: (r.width - w) / 2, oy: (r.height - h) / 2 };
  }
  function drawFocal(media) {
    const preview = $('#md-preview');
    preview.querySelector('.md-focal')?.remove();
    if (media.kind !== 'image' || !media.width) return;
    const fp = media.focalPoint || { x: 0.5, y: 0.5 };
    requestAnimationFrame(() => {
      const b = imageBox(media);
      const dot = document.createElement('span');
      dot.className = 'md-focal';
      dot.style.left = `${b.ox + fp.x * b.w}px`;
      dot.style.top = `${b.oy + fp.y * b.h}px`;
      dot.title = `Focal point ${Math.round(fp.x * 100)}% × ${Math.round(fp.y * 100)}%`;
      preview.appendChild(dot);
    });
  }
  $('#md-preview')?.addEventListener('click', async (e) => {
    const preview = $('#md-preview');
    if (!current || inTrash || current.kind !== 'image' || !current.width || !preview.dataset.canFocus) return;
    const b = imageBox(current);
    const x = (e.clientX - b.r.left - b.ox) / b.w;
    const y = (e.clientY - b.r.top - b.oy) / b.h;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    try {
      const res = await api(`/admin/media/${current.id}`, { method: 'PUT', body: { focalPoint: { x, y } } });
      current = res.data;
      showSizes(current);
      toast('Focal point saved — cropped sizes remade.', 'success');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#md-regenerate')?.addEventListener('click', async () => {
    if (!current) return;
    const btn = $('#md-regenerate');
    btn.disabled = true;
    try {
      const res = await api(`/admin/media/${current.id}/regenerate`, { method: 'POST', body: {} });
      current = res.data;
      showSizes(current);
      toast(res.message || 'Sizes made', 'success');
    } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  });

  $$('.media-card').forEach((card) => card.addEventListener('click', () => open(JSON.parse(card.dataset.media))));

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!current || inTrash) return;
    try {
      const res = await api(`/admin/media/${current.id}`, {
        method: 'PUT',
        body: { name: form.elements.name.value, alternativeText: form.elements.alternativeText.value, caption: form.elements.caption.value, folderId: form.elements.folderId.value },
      });
      toast(res.message || 'Saved', 'success');
      const moved = String(res.data.folderId || 'root') !== String(current.folderId || 'root');
      current = res.data;
      if (moved) setTimeout(() => window.location.reload(), 500);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // "Delete" → Move to Trash (no confirmation needed — it can be undone).
  $('#md-delete')?.addEventListener('click', async () => {
    if (!current) return;
    try {
      const res = await api(`/admin/media/${current.id}`, { method: 'DELETE' });
      drawer.classList.remove('open');
      document.querySelector(`.media-card[data-media*='"id":${current.id},']`)?.remove();
      toast(res.message || 'Moved to the Trash', 'success', 9000, { undo: res.undo });
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#md-restore')?.addEventListener('click', async () => {
    if (!current) return;
    try {
      const res = await api(`/admin/media/${current.id}/restore`, { method: 'POST', body: {} });
      toast(res.message || 'Restored', 'success');
      setTimeout(() => window.location.reload(), 500);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#md-destroy')?.addEventListener('click', async () => {
    if (!current || !window.confirm(`Permanently delete "${current.name}"? The file is removed from disk and entries that use it lose the reference. This cannot be undone.`)) return;
    try {
      const res = await api(`/admin/media/${current.id}/delete-permanently`, { method: 'POST', body: {} });
      toast(res.message || 'Deleted permanently', 'success');
      setTimeout(() => window.location.reload(), 500);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Deep link: /admin/media?focus=<id>
  try {
    const { focus } = pageData;
    if (focus) {
      const card = $$('.media-card').find((c) => JSON.parse(c.dataset.media).id === Number(focus));
      if (card) open(JSON.parse(card.dataset.media));
      else api(`/admin/media/api/list?folder=all&pageSize=100`).then((r) => { const m = r.data.find((x) => x.id === Number(focus)); if (m) open(m); }).catch(() => {});
    }
  } catch { /* ignore */ }
})();
