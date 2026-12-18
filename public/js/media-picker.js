/* ═══════════════════════════════════════════════════════════════════════════
   Asset picker modal — used by every media field and the rich-text editor.
   TQMediaPicker.open({ multiple, allowedTypes }) → Promise<Media[] | null>
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { api, toast, esc, openOverlay, closeOverlay, $ } = window.TQ;
  const overlay = $('#media-picker');
  if (!overlay) return;
  const grid = $('#mp-grid');
  const pager = $('#mp-pager');
  const search = $('#mp-search');
  const kind = $('#mp-kind');
  const count = $('#mp-count');
  const dropzone = $('#mp-dropzone');
  const fileInput = $('#mp-file');

  const KIND_FOR = { images: 'image', videos: 'video', files: 'pdf' };
  let state = { multiple: false, allowed: null, page: 1, selected: new Map(), resolve: null, files: [] };
  let timer = null;

  const iconFor = (m) => (m.kind === 'video' ? '🎬' : m.kind === 'pdf' ? '📄' : m.kind === 'image' ? '' : '📎');
  const allowedKind = (m) => {
    if (!state.allowed || !state.allowed.length) return true;
    const k = m.mime.startsWith('image/') ? 'images' : m.mime.startsWith('video/') ? 'videos' : 'files';
    return state.allowed.includes(k);
  };

  async function load() {
    const params = new URLSearchParams({ page: String(state.page), pageSize: '30', folder: 'all' });
    if (search.value.trim()) params.set('q', search.value.trim());
    if (kind.value) params.set('kind', kind.value);
    grid.innerHTML = '<div class="empty" style="grid-column:1/-1">Loading…</div>';
    try {
      const res = await api(`/admin/media/api/list?${params}`);
      state.files = res.data;
      renderGrid();
      const p = res.meta.pagination;
      pager.innerHTML = `<span>${p.total} file${p.total === 1 ? '' : 's'} · page ${p.page} of ${Math.max(1, p.pageCount)}</span>
        <span class="btn-group"><button type="button" class="btn btn-sm" data-pg="-1" ${p.page <= 1 ? 'disabled' : ''}>← Prev</button><button type="button" class="btn btn-sm" data-pg="1" ${p.page >= p.pageCount ? 'disabled' : ''}>Next →</button></span>`;
    } catch (err) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(err.message)}</div>`;
    }
  }

  function renderGrid() {
    if (!state.files.length) {
      grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="empty-icon">🖼</div><h3>No files</h3><p>Upload something above.</p></div>';
      return;
    }
    grid.innerHTML = state.files.map((m) => {
      const ok = allowedKind(m);
      return `<button type="button" class="media-card ${state.selected.has(m.id) ? 'selected' : ''}" data-id="${m.id}" ${ok ? '' : 'disabled style="opacity:.35;cursor:not-allowed"'} title="${esc(m.name)}">
        <span class="tick">✓</span>
        <div class="preview" style="${m.thumbnailUrl ? `background-image:url('${esc(m.thumbnailUrl)}')` : ''}">${iconFor(m)}</div>
        <div class="meta"><strong>${esc(m.name)}</strong><span>${esc((m.ext || '').replace('.', '').toUpperCase())}${m.width ? ` · ${m.width}×${m.height}` : ''}</span></div>
      </button>`;
    }).join('');
    updateCount();
  }

  function updateCount() {
    const n = state.selected.size;
    count.textContent = n ? `${n} selected` : state.multiple ? 'Select one or more files' : 'Select a file';
    $('#mp-confirm').disabled = n === 0;
  }

  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.media-card');
    if (!card || card.disabled) return;
    const id = Number(card.dataset.id);
    const media = state.files.find((m) => m.id === id);
    if (state.selected.has(id)) state.selected.delete(id);
    else {
      if (!state.multiple) state.selected.clear();
      state.selected.set(id, media);
    }
    renderGrid();
    if (!state.multiple && state.selected.size) confirm();
  });
  pager.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled) return;
    state.page += Number(b.dataset.pg);
    load();
  });
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.page = 1; load(); }, 220); });
  kind.addEventListener('change', () => { state.page = 1; load(); });

  // Upload inside the picker
  async function upload(files) {
    if (!files.length) return;
    const fd = new FormData();
    [...files].forEach((f) => fd.append('files', f));
    dropzone.classList.add('over');
    try {
      const res = await api('/admin/media/upload', { method: 'POST', body: fd });
      toast(`${res.data.length} file(s) uploaded`, 'success');
      res.data.forEach((m) => { if (allowedKind(m)) { if (!state.multiple) state.selected.clear(); state.selected.set(m.id, m); } });
      state.page = 1;
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      dropzone.classList.remove('over');
    }
  }
  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => { upload(fileInput.files); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('over'); }));
  dropzone.addEventListener('drop', (e) => upload(e.dataTransfer.files));

  function confirm() {
    const picked = [...state.selected.values()];
    const resolve = state.resolve;
    state.resolve = null;
    closeOverlay(overlay);
    resolve?.(picked);
  }
  $('#mp-confirm').addEventListener('click', confirm);
  // Resolve with null when the dialog is dismissed.
  new MutationObserver(() => {
    if (overlay.hidden && state.resolve) { const r = state.resolve; state.resolve = null; r(null); }
  }).observe(overlay, { attributes: true, attributeFilter: ['hidden'] });

  window.TQMediaPicker = {
    open({ multiple = false, allowedTypes = null, selected = [] } = {}) {
      state = { ...state, multiple, allowed: allowedTypes, page: 1, selected: new Map(selected.map((m) => [m.id, m])) };
      kind.value = allowedTypes && allowedTypes.length === 1 ? KIND_FOR[allowedTypes[0]] || '' : '';
      search.value = '';
      $('#mp-title').textContent = multiple ? 'Select media files' : 'Select a media file';
      openOverlay(overlay);
      load();
      return new Promise((resolve) => { state.resolve = resolve; });
    },
  };
})();
