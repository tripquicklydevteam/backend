/* ═══════════════════════════════════════════════════════════════════════════
   Content-Type Builder — client UI
   Edits a draft schema in memory, then PUT/POSTs it to /admin/builder/*.
   The server validates, syncs DB tables and re-registers runtime models.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { api, toast, errorLines, esc, openOverlay, closeOverlay, $, $$ } = window.TQ;
  const DATA = JSON.parse($('#builder-data').textContent);
  const root = $('#builder-root');
  const modal = $('#field-modal');
  const modalTitle = $('#field-modal-title');
  const modalBody = $('#field-modal-body');
  const modalFoot = $('#field-modal-foot');

  // Same rules as Strapi: nested (repeatable) components are allowed inside components.
  const COMPONENT_EXCLUDED = new Set(['relation', 'uid', 'dynamiczone']);
  const toKebab = (s) => String(s || '').trim().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const toSnake = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 'f_$1');
  const pluralize = (s) => (!s ? '' : /(s|x|z|ch|sh)$/.test(s) ? `${s}es` : /[^aeiou]y$/.test(s) ? `${s.slice(0, -1)}ies` : `${s}s`);
  const typeMeta = (t) => DATA.fieldTypes[t] || { label: t, icon: '?' };

  // ── Icons (admin-chosen icon per content type / component) ────────────────
  const ICON_GROUPS = DATA.iconGroups || {};
  const ICONS = Object.fromEntries(Object.values(ICON_GROUPS).flatMap((g) => Object.entries(g)));
  // Every icon shows as an emoji (map from app/services/iconSet.js → EMOJI).
  const EMOJI = DATA.emoji || {};
  const svgIcon = (name, cls = '') => `<span class="icon icon-emoji ${cls}" aria-hidden="true">${EMOJI[name] || EMOJI.file || '📄'}</span>`;
  const FA_RE = /^fa:(solid|regular|brands):([a-z0-9]+(?:-[a-z0-9]+)*)$/;
  const faIcon = (style, name, cls = '') => (EMOJI[name] ? svgIcon(name, cls) : `<i class="icon icon-fa fa-${style} fa-${name} ${cls}" aria-hidden="true"></i>`);
  /** Render a stored icon value ("i:<name>", "fa:<style>:<name>" or emoji) with a fallback library icon. */
  const iconHtml = (value, fallback = 'file', cls = '') => {
    const v = String(value || '');
    if (v.startsWith('i:') && ICONS[v.slice(2)]) return svgIcon(v.slice(2), cls);
    const fa = FA_RE.exec(v);
    if (fa) return faIcon(fa[1], fa[2], cls);
    if (v) return `<span class="emoji-icon ${cls}">${esc(v)}</span>`;
    return svgIcon(fallback, cls);
  };
  const EMOJI_SUGGESTIONS = ['✈️', '🏨', '🗺️', '🏝️', '🏔️', '🚆', '🚗', '🛳️', '🎫', '📸', '🍽️', '🏕️', '🌍', '🧳', '📰', '✍️', '⭐', '❤️', '🏷️', '💳', '🎁', '📅', '⚙️', '🏠', '📄', '📦', '💬', '❓'];

  // ── Draft state ─────────────────────────────────────────────────────────────
  const sel = DATA.selected || { kind: 'new', as: 'collectionType' };
  let mode; // 'type' | 'component'
  let isNew;
  let draft;
  const persisted = new Set(); // field names that exist in DB (rename disabled)

  function toList(attributes) {
    return Object.entries(attributes || {}).map(([name, a]) => ({ name, ...a }));
  }

  if (sel.kind === 'contentType') {
    const t = DATA.types.find((x) => x.uid === sel.uid);
    if (!t) { root.innerHTML = '<div class="card"><div class="empty">Content type not found.</div></div>'; return; }
    mode = 'type'; isNew = false;
    draft = { ...t, attributes: toList(t.attributes) };
  } else if (sel.kind === 'component') {
    const c = DATA.components.find((x) => x.uid === sel.uid);
    if (!c) { root.innerHTML = '<div class="card"><div class="empty">Component not found.</div></div>'; return; }
    mode = 'component'; isNew = false;
    draft = { ...c, attributes: toList(c.attributes) };
  } else if (sel.as === 'component') {
    mode = 'component'; isNew = true;
    draft = { category: '', name: '', displayName: '', description: '', attributes: [] };
  } else {
    mode = 'type'; isNew = true;
    draft = { kind: sel.as === 'singleType' ? 'singleType' : 'collectionType', displayName: '', singularName: '', pluralName: '', description: '', draftAndPublish: true, attributes: [] };
  }
  if (!isNew) draft.attributes.forEach((a) => persisted.add(a.name));
  let dirty = false;
  const markDirty = () => { dirty = true; $('#builder-save')?.classList.add('btn-primary'); };
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ── Rendering ───────────────────────────────────────────────────────────────
  function fieldSummary(a) {
    const bits = [typeMeta(a.type).label];
    if (a.type === 'relation') bits.push(`${a.relation} → ${a.target}`);
    if (a.type === 'component') bits.push(`${a.component}${a.repeatable ? ' (repeatable)' : ''}`);
    if (a.type === 'dynamiczone') {
      const lim = a.limits || {};
      bits.push(`${(a.components || []).length} component(s): ${(a.components || []).map((u) => (lim[u]?.max ? `${u} (max ${lim[u].max})` : u)).join(', ')}`);
      if (a.max !== undefined) bits.push(`max ${a.max} in total`);
    }
    if ((a.type === 'dynamiczone' || (a.type === 'component' && a.repeatable)) && a.sortBy?.field) bits.push(`sorted by ${a.sortBy.field === '__component' ? 'component type' : a.sortBy.field} ${a.sortBy.dir === 'desc' ? '↓' : '↑'}`);
    else if (a.type === 'dynamiczone' || (a.type === 'component' && a.repeatable)) bits.push('manual order');
    if (a.type === 'media') bits.push(a.multiple ? 'multiple' : 'single');
    if (a.type === 'enumeration') bits.push(`${a.multiple ? 'multiple (checkboxes)' : 'single (dropdown)'}: ${(a.enum || []).join(' · ')}${a.allowNewValues === false ? '' : ' · editors can add values'}`);
    if (a.type === 'daterange') bits.push(a.allowSameDay === false ? 'end after start' : 'end ≥ start');
    if (a.afterField) bits.push(`on/after ${a.afterField}`);
    if (a.beforeField) bits.push(`before ${a.beforeField}`);
    if (a.afterPrevious) bits.push(`after previous item's ${a.afterPrevious}`);
    if (a.type === 'uid' && a.targetField) bits.push(`from ${a.targetField}`);
    if (a.type === 'richtext') bits.push(a.format || 'html');
    return bits.join(' — ');
  }

  function render() {
    const kindLabel = mode === 'component' ? 'Component' : draft.kind === 'singleType' ? 'Single type' : 'Collection type';
    const title = draft.displayName || (isNew ? `New ${kindLabel.toLowerCase()}` : '');
    const apiPath = mode === 'type' && !isNew ? `/api/v1/${draft.kind === 'singleType' ? draft.singularName : draft.pluralName}` : '';

    root.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div style="flex:1;min-width:0">
            <div class="eyebrow">${esc(kindLabel)}${!isNew && mode === 'type' ? ` · <code>${esc(draft.uid)}</code>` : ''}${!isNew && mode === 'component' ? ` · <code>${esc(draft.uid)}</code>` : ''}</div>
            <h2 class="title-with-icon"><span class="type-badge">${iconHtml(draft.icon, defaultIcon(), 'icon-lg')}</span>${esc(title) || '&nbsp;'}</h2>
            ${apiPath ? `<div class="sub">Endpoint <code>${esc(apiPath)}</code> · table <code>${esc(draft.collectionName)}</code></div>` : ''}
          </div>
          ${!isNew && mode === 'type' ? `<a class="btn btn-ghost btn-sm" href="/admin/content/${esc(draft.uid)}">Open content</a>` : ''}
          ${!isNew ? `<button class="btn btn-ghost btn-sm" type="button" id="builder-duplicate" title="Create a new ${mode === 'component' ? 'component' : 'content type'} with the same fields">⧉ Duplicate</button>` : ''}
          ${!isNew && !draft.isSystem ? '<button class="btn btn-danger-ghost btn-sm" type="button" id="builder-delete">Delete</button>' : ''}
          <button class="btn ${isNew ? 'btn-primary' : ''}" type="button" id="builder-save">${isNew ? 'Create' : 'Save changes'}</button>
        </div>
        <div class="card-body">
          <div id="builder-errors"></div>
          ${mode === 'type' ? settingsTypeHtml() : settingsComponentHtml()}
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div><h3>Fields</h3><div class="sub">${draft.attributes.length} field${draft.attributes.length === 1 ? '' : 's'} · drag to reorder · ⧉ duplicates a field</div></div>
          <div class="btn-group-tight">
            <button class="btn btn-ghost btn-sm" type="button" id="import-fields" title="Copy fields from another content type / component, or from an exported file">⇩ Import fields</button>
            <button class="btn btn-ghost btn-sm" type="button" id="export-fields" ${draft.attributes.length ? '' : 'disabled'} title="Download these field definitions as a JSON file">⇪ Export fields</button>
            <button class="btn btn-primary btn-sm" type="button" id="add-field">＋ Add field</button>
          </div>
        </div>
        ${draft.attributes.length ? `<ul class="field-list" id="field-list">${draft.attributes.map((a, i) => `
          <li class="field-row" draggable="true" data-index="${i}">
            <span class="handle" title="Drag to reorder">⋮⋮</span>
            <span class="ftype">${esc(typeMeta(a.type).icon)}</span>
            <div style="min-width:0">
              <div class="fname">${esc(a.name)}</div>
              <div class="fmeta">${esc(fieldSummary(a))}</div>
            </div>
            <div class="ftags">
              ${a.required ? '<span class="badge badge-danger plain">required</span>' : ''}
              ${a.unique ? '<span class="badge badge-info plain">unique</span>' : ''}
              ${a.private ? '<span class="badge plain">private</span>' : ''}
              ${!persisted.has(a.name) && !isNew ? '<span class="badge badge-warning plain">new</span>' : ''}
            </div>
            <span class="move-btns">
              <button class="btn btn-ghost btn-sm btn-icon" type="button" data-move="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
              <button class="btn btn-ghost btn-sm btn-icon" type="button" data-move="${i}" data-dir="1" ${i === draft.attributes.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
            </span>
            <button class="btn btn-ghost btn-sm" type="button" data-edit="${i}">Edit</button>
            <button class="btn btn-ghost btn-sm btn-icon" type="button" data-duplicate="${i}" title="Duplicate field" aria-label="Duplicate field ${esc(a.name)}">⧉</button>
            <button class="btn btn-danger-ghost btn-sm" type="button" data-remove="${i}" aria-label="Remove field">✕</button>
          </li>`).join('')}</ul>` : '<div class="empty"><div class="empty-icon">＋</div><h3>No fields yet</h3><p>Add your first field to define this schema.</p></div>'}
        ${mode === 'type' ? `<div class="card-foot subtle">System fields added automatically: <code>id</code>, <code>created_at</code>, <code>updated_at</code>, <code>created_by_id</code>${draft.draftAndPublish ? ', <code>status</code>, <code>published_at</code>' : ''}.</div>` : ''}
      </div>`;
    bind();
  }

  function settingsTypeHtml() {
    return `
      <div class="grid-2">
        <div class="field"><label for="b-display">Display name</label><input class="input" id="b-display" value="${esc(draft.displayName)}" placeholder="e.g. Tour Package" data-bind="displayName"></div>
        <div class="field"><label for="b-desc">Description</label><input class="input" id="b-desc" value="${esc(draft.description || '')}" data-bind="description"></div>
        <div class="field"><label for="b-singular">API ID (singular)</label><input class="input mono" id="b-singular" value="${esc(draft.singularName)}" ${isNew ? '' : 'readonly'} data-bind="singularName" placeholder="tour-package"><span class="hint">${isNew ? 'Used as the content-type UID. Cannot be changed later.' : 'Immutable.'}</span></div>
        <div class="field"><label for="b-plural">API ID (plural)</label><input class="input mono" id="b-plural" value="${esc(draft.pluralName)}" ${isNew ? '' : 'readonly'} data-bind="pluralName" placeholder="tour-packages"><span class="hint">${draft.kind === 'singleType' ? 'Reserved for future use.' : 'Used in the REST endpoint.'}</span></div>
      </div>
      ${iconFieldHtml()}
      <label class="switch"><input type="checkbox" id="b-dp" ${draft.draftAndPublish ? 'checked' : ''}><span class="track"></span> Draft &amp; publish workflow</label>`;
  }

  function defaultIcon() {
    if (mode === 'component') return 'blocks';
    return draft.kind === 'singleType' ? 'file-text' : 'file';
  }

  function iconFieldHtml() {
    return `<div class="field"><span class="label">Icon</span>
      <div class="icon-field">
        <button type="button" class="icon-preview" id="pick-icon" title="Choose icon">${iconHtml(draft.icon, defaultIcon(), 'icon-lg')}</button>
        <div class="stack" style="gap:4px">
          <div class="row" style="gap:6px">
            <button type="button" class="btn btn-sm" id="pick-icon-btn">Choose icon</button>
            ${draft.icon ? '<button type="button" class="btn btn-sm btn-ghost" id="clear-icon">Use default</button>' : ''}
          </div>
          <span class="hint">Shown in the sidebar, dashboard, builder and content pages.</span>
        </div>
      </div></div>`;
  }

  // ── Icon picker: built-in line icons · Font Awesome Free · Emoji ──────────
  // The Font Awesome and emoji indexes are static JSON files, fetched once on
  // first use (≈80 KB + 33 KB gzipped) so normal page loads stay light.
  const ICON_DATA = {};
  const loadJson = (key, url) => (ICON_DATA[key] ||= fetch(url, { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).catch((err) => { delete ICON_DATA[key]; throw err; }));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(`tq.icons.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`tq.icons.${k}`, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };
  const PAGE = 240;
  const FA_STYLE_LABEL = { solid: 'Solid', regular: 'Regular', brands: 'Brands' };
  const iconTitle = (v) => {
    const fa = FA_RE.exec(v);
    if (fa) return `${fa[2].replace(/-/g, ' ')} (Font Awesome ${fa[1]})`;
    if (v.startsWith('i:')) return v.slice(2).replace(/-/g, ' ');
    return v;
  };
  /** Rank a search hit: 0 = exact name, 1 = name starts with, 2 = name contains, 3 = label/keywords. */
  const rank = (q, name, extra) => {
    if (!q) return 3;
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    if (name.includes(q)) return 2;
    return q.split(/\s+/).every((w) => name.includes(w) || extra.includes(w)) ? 3 : -1;
  };

  function openIconPicker() {
    modalTitle.textContent = `Choose an icon for ${draft.displayName || (mode === 'component' ? 'this component' : 'this type')}`;
    const current = String(draft.icon || '');
    const lineCount = Object.keys(ICONS).length;
    const startTab = current.startsWith('fa:') ? 'emoji' : current && !current.startsWith('i:') ? 'emoji' : store.get('tab', 'line');
    const state = { tab: ['line', 'emoji'].includes(startTab) ? startTab : 'line', q: '', faStyle: store.get('faStyle', 'all'), faCat: store.get('faCat', null), emojiGroup: 0, skin: store.get('skin', ''), limit: PAGE };
    const recent = store.get('recent', []).filter((v) => typeof v === 'string' && v).slice(0, 16);
    modalBody.innerHTML = `
      <div class="icon-picker">
        <div class="ip-top">
          <div class="segmented ip-tabs" role="tablist" aria-label="Icon library">
            <label><input type="radio" name="ip-tab" value="line"><span>Quick picks <em>${lineCount}</em></span></label>
            <label><input type="radio" name="ip-tab" value="emoji"><span>Emoji <em id="ip-emoji-count">1,900+</em></span></label>
          </div>
          <input class="input" type="search" id="icon-search" placeholder="Search icons (plane, hotel, beach, star…)" autocomplete="off" aria-label="Search icons">
        </div>
        ${recent.length ? `<div class="ip-recent"><span class="subtle">Recent</span><div class="ip-recent-list">${recent.map((v) => `<button type="button" class="ip-mini ${current === v ? 'selected' : ''}" data-icon="${esc(v)}" title="${esc(iconTitle(v))}">${iconHtml(v, 'file')}</button>`).join('')}</div></div>` : ''}
        <div class="ip-filters" id="ip-filters"></div>
        <div id="ip-results" class="ip-results" aria-live="polite"></div>
        <div class="ip-custom" id="ip-custom" hidden>
          <div class="input-group" style="max-width:360px">
            <input class="input" id="emoji-custom" maxlength="48" placeholder="Or paste any emoji…" value="${current && !current.startsWith('i:') && !current.startsWith('fa:') ? esc(current) : ''}" aria-label="Custom emoji">
            <button type="button" class="btn" id="emoji-use">Use</button>
          </div>
        </div>
        <p class="hint ip-credit" id="ip-credit"></p>
      </div>`;
    modalFoot.innerHTML = '<button class="btn btn-ghost" type="button" id="icon-default">Use default icon</button><span class="spacer"></span><button class="btn" type="button" data-close-modal>Cancel</button>';
    const results = $('#ip-results', modalBody);
    const filters = $('#ip-filters', modalBody);
    const credit = $('#ip-credit', modalBody);
    const search = $('#icon-search', modalBody);

    const choose = (value) => {
      draft.icon = value || null;
      if (value) store.set('recent', [value, ...store.get('recent', []).filter((v) => v !== value)].slice(0, 16));
      markDirty();
      closeOverlay(modal);
      render();
    };
    // One delegated listener (on this picker's own root, rebuilt each time the
    // picker opens) covers every tile, including ones added by "Show more".
    const pickerRoot = $('.icon-picker', modalBody);
    pickerRoot.addEventListener('click', (e) => {
      const tile = e.target.closest('[data-icon]');
      if (tile && pickerRoot.contains(tile)) { choose(tile.dataset.icon); return; }
      if (e.target.closest('#ip-more')) { state.limit += PAGE * 2; draw(); }
    });
    const more = (total) => (total > state.limit ? `<div class="ip-more-row"><button type="button" class="btn btn-sm" id="ip-more">Show more (${(total - state.limit).toLocaleString()} left)</button></div>` : '');
    const empty = (msg) => `<div class="empty" id="icon-empty">${esc(msg)}</div>`;
    const loading = () => { results.innerHTML = '<div class="empty">Loading icons…</div>'; };
    const failed = (err) => { results.innerHTML = `<div class="empty">Could not load the icon list (${esc(err.message)}). Check that /vendor is deployed, then try again.</div>`; };

    function drawLine() {
      filters.innerHTML = '';
      credit.textContent = '';
      const q = state.q;
      const groups = Object.entries(ICON_GROUPS).map(([group, icons]) => [group, Object.keys(icons).filter((n) => rank(q, n, group.toLowerCase()) >= 0)]).filter(([, names]) => names.length);
      results.innerHTML = groups.length ? groups.map(([group, names]) => `
        <div class="icon-group" data-group>
          <div class="type-group-label">${esc(group)}</div>
          <div class="icon-grid">${names.map((name) => `
            <button type="button" class="icon-choice ${current === `i:${name}` ? 'selected' : ''}" data-icon="i:${esc(name)}" data-name="${esc(name)}" title="${esc(name)}">
              ${svgIcon(name)}<span>${esc(name.replace(/-/g, ' '))}</span>
            </button>`).join('')}</div>
        </div>`).join('') : empty('No quick picks match — try the Emoji tab.');
    }

    function drawFa(data) {
      const STY = data.styles;
      if (!filters.dataset.ready) {
        filters.dataset.ready = 'fa';
        filters.innerHTML = `
          <div class="segmented" aria-label="Style">${['all', 'solid', 'regular', 'brands'].map((st) => `<label><input type="radio" name="ip-fa-style" value="${st}" ${state.faStyle === st ? 'checked' : ''}><span>${st === 'all' ? 'All styles' : FA_STYLE_LABEL[st]}</span></label>`).join('')}</div>
          <select class="input ip-cat" id="ip-fa-cat" aria-label="Category"><option value="">All categories</option>${data.categories.map((c, i) => `<option value="${i}">${esc(c)}</option>`).join('')}</select>`;
        $$('input[name="ip-fa-style"]', filters).forEach((r) => r.addEventListener('change', () => { state.faStyle = r.value; store.set('faStyle', r.value); state.limit = PAGE; draw(); }));
        $('#ip-fa-cat', filters).addEventListener('change', (e) => { state.faCat = e.target.value; state.catPinned = Boolean(state.q); store.set('faCat', state.faCat); state.limit = PAGE; draw(); });
      }
      // First visit: open on the travel set (this is a travel CMS); later visits remember the choice.
      if (state.faCat === null) { const i = data.categories.findIndex((c) => /travel/i.test(c)); state.faCat = i >= 0 ? String(i) : ''; }
      credit.innerHTML = `Font Awesome Free ${esc(data.version)} · icons CC BY 4.0 · brand icons are trademarks of their owners.`;
      const q = state.q;
      // A search looks through every category unless the admin picked one after typing.
      const cat = state.faCat === '' || (q && !state.catPinned) ? -1 : Number(state.faCat);
      $('#ip-fa-cat', filters).value = cat < 0 ? '' : String(cat);
      const hits = [];
      for (const [name, label, styles, terms, cats] of data.icons) {
        if (cat >= 0 && !cats.includes(cat)) continue;
        const r = rank(q, name, `${label.toLowerCase()} ${terms}`);
        if (r < 0) continue;
        for (const c of styles) {
          const style = STY[c];
          if (state.faStyle !== 'all' && style !== state.faStyle) continue;
          hits.push([r, name, style]);
        }
      }
      hits.sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1]));
      $('#ip-fa-count', modalBody).textContent = data.icons.length.toLocaleString();
      if (!hits.length) { results.innerHTML = empty('No Font Awesome icons match. Try another word, style or category.'); return; }
      results.innerHTML = `<div class="ip-count subtle">${hits.length.toLocaleString()} icon${hits.length === 1 ? '' : 's'}</div>
        <div class="icon-grid">${hits.slice(0, state.limit).map(([, name, style]) => {
          const v = `fa:${style}:${name}`;
          return `<button type="button" class="icon-choice ${current === v ? 'selected' : ''}" data-icon="${v}" title="${esc(name.replace(/-/g, ' '))} · ${FA_STYLE_LABEL[style]}">
            ${faIcon(style, name)}<span>${esc(name.replace(/-/g, ' '))}</span>${style !== 'solid' ? `<small class="ip-style">${FA_STYLE_LABEL[style]}</small>` : ''}
          </button>`;
        }).join('')}</div>${more(hits.length)}`;
    }

    /** Insert the chosen Fitzpatrick modifier at each skin-tone slot of the sequence. */
    const withSkin = (ch, slots) => {
      if (!Array.isArray(slots) || !state.skin) return ch;
      const cps = [...ch];
      // A tone modifier replaces the colour-presentation selector (VS16) it follows.
      [...slots].sort((x, y) => y - x).forEach((i) => { if (cps[i - 1] === '\ufe0f') cps.splice(i - 1, 1, state.skin); else cps.splice(i, 0, state.skin); });
      return cps.join('');
    };

    function drawEmoji(data) {
      if (!filters.dataset.ready) {
        filters.dataset.ready = 'emoji';
        filters.innerHTML = `
          <div class="status-tabs ip-groups">${data.groups.map((g, i) => `<a href="#" data-egroup="${i}" class="${state.emojiGroup === i ? 'active' : ''}">${esc(g)}</a>`).join('')}</div>
          <label class="ip-skin"><span class="subtle">Skin tone</span><select class="input" id="ip-skin">${data.skinTones.map(([mod, label]) => `<option value="${esc(mod)}" ${state.skin === mod ? 'selected' : ''}>${mod ? `✋${mod} ` : '✋ '}${esc(label)}</option>`).join('')}</select></label>`;
        $$('[data-egroup]', filters).forEach((a) => a.addEventListener('click', (e) => {
          e.preventDefault();
          state.emojiGroup = Number(a.dataset.egroup);
          if (state.q) { state.q = ''; search.value = ''; }
          draw();
        }));
        $('#ip-skin', filters).addEventListener('change', (e) => { state.skin = e.target.value; store.set('skin', state.skin); draw(); });
      }
      $$('[data-egroup]', filters).forEach((a) => a.classList.toggle('active', !state.q && Number(a.dataset.egroup) === state.emojiGroup));
      credit.textContent = 'Emoji names and keywords: Unicode CLDR. How an emoji looks depends on the device showing it.';
      $('#ip-emoji-count', modalBody).textContent = data.emojis.length.toLocaleString();
      const q = state.q;
      let hits;
      if (q) {
        hits = data.emojis.map((e) => [rank(q, e[1].toLowerCase(), e[2]), e]).filter(([r]) => r >= 0);
        hits.sort((x, y) => x[0] - y[0]);
        hits = hits.map(([, e]) => e);
      } else {
        hits = data.emojis.filter((e) => e[3] === state.emojiGroup);
      }
      if (!hits.length) { results.innerHTML = empty('No emoji match. You can also paste any emoji below.'); return; }
      const quick = q ? '' : `<div class="type-group-label">Travel favourites</div>
        <div class="emoji-grid ip-fav">${EMOJI_SUGGESTIONS.map((e) => `<button type="button" class="emoji-choice ${current === e ? 'selected' : ''}" data-icon="${esc(e)}">${esc(e)}</button>`).join('')}</div>
        <div class="type-group-label">${esc(data.groups[state.emojiGroup])}</div>`;
      results.innerHTML = `${quick}${q ? `<div class="ip-count subtle">${hits.length.toLocaleString()} emoji</div>` : ''}
        <div class="emoji-grid">${hits.slice(0, state.limit).map(([ch, name, , , skin]) => {
          const v = withSkin(ch, skin);
          return `<button type="button" class="emoji-choice ${current === v ? 'selected' : ''}" data-icon="${esc(v)}" title="${esc(name)}" aria-label="${esc(name)}">${esc(v)}</button>`;
        }).join('')}</div>${more(hits.length)}`;
    }

    function draw() {
      $('#ip-custom', modalBody).hidden = state.tab !== 'emoji';
      if (filters.dataset.ready && filters.dataset.ready !== state.tab) { delete filters.dataset.ready; filters.innerHTML = ''; }
      if (state.tab === 'line') { drawLine(); return; }
      const [key, url, fn] = state.tab === 'fa' ? ['fa', '/vendor/fontawesome/icons.json', drawFa] : ['emoji', '/vendor/emoji/emoji.json', drawEmoji];
      const want = state.tab;
      if (!ICON_DATA[`${key}:ready`]) loading();
      loadJson(key, url).then((data) => { ICON_DATA[`${key}:ready`] = true; if (state.tab === want) fn(data); }).catch((err) => { if (state.tab === want) failed(err); });
    }

    $$('input[name="ip-tab"]', modalBody).forEach((r) => {
      r.checked = r.value === state.tab;
      r.addEventListener('change', () => { state.tab = r.value; store.set('tab', r.value); state.limit = PAGE; draw(); search.focus(); });
    });
    let t;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = search.value.trim().toLowerCase(); if (!state.q) state.catPinned = false; state.limit = PAGE; draw(); }, 120); });
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      clearTimeout(t);
      state.q = search.value.trim().toLowerCase();
      const first = $('#ip-results [data-icon]', modalBody);
      if (first && state.q) choose(first.dataset.icon); else draw();
    });
    $('#emoji-use', modalBody).addEventListener('click', () => { const v = $('#emoji-custom', modalBody).value.trim(); if (v) choose(v); });
    $('#emoji-custom', modalBody).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#emoji-use', modalBody).click(); } });
    $('#icon-default', modalFoot).addEventListener('click', () => choose(null));
    draw();
    openOverlay(modal);
    setTimeout(() => search.focus(), 40);
  }

  function settingsComponentHtml() {
    return `
      <div class="grid-3">
        <div class="field"><label for="b-display">Display name</label><input class="input" id="b-display" value="${esc(draft.displayName)}" placeholder="e.g. Itinerary Day" data-bind="displayName"></div>
        <div class="field"><label for="b-cat">Category</label><input class="input mono" id="b-cat" value="${esc(draft.category)}" ${isNew ? '' : 'readonly'} data-bind="category" placeholder="travel"></div>
        <div class="field"><label for="b-name">Name</label><input class="input mono" id="b-name" value="${esc(draft.name)}" ${isNew ? '' : 'readonly'} data-bind="name" placeholder="itinerary-day"></div>
      </div>
      <div class="field"><label for="b-desc">Description</label><input class="input" id="b-desc" value="${esc(draft.description || '')}" data-bind="description"></div>
      ${iconFieldHtml()}`;
  }

  function bind() {
    $$('[data-bind]', root).forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.bind;
        draft[key] = input.value;
        markDirty();
        if (isNew && key === 'displayName') {
          if (mode === 'type') {
            const s = toKebab(input.value);
            draft.singularName = s;
            draft.pluralName = pluralize(s);
            $('#b-singular').value = draft.singularName;
            $('#b-plural').value = draft.pluralName;
          } else {
            draft.name = toKebab(input.value);
            $('#b-name').value = draft.name;
          }
        }
        if (key === 'singularName' || key === 'pluralName' || key === 'category' || key === 'name') {
          input.value = toKebab(input.value) + (input.value.endsWith('-') ? '-' : '');
          draft[key] = input.value.replace(/-$/, '');
        }
      });
    });
    $('#b-dp', root)?.addEventListener('change', (e) => { draft.draftAndPublish = e.target.checked; markDirty(); render(); });
    $('#add-field', root).addEventListener('click', openTypePicker);
    $('#import-fields', root)?.addEventListener('click', () => openImport());
    $('#export-fields', root)?.addEventListener('click', exportFields);
    ['#pick-icon', '#pick-icon-btn'].forEach((sel) => $(sel, root)?.addEventListener('click', openIconPicker));
    $('#clear-icon', root)?.addEventListener('click', () => { draft.icon = null; markDirty(); render(); });
    $('#builder-save', root).addEventListener('click', save);
    $('#builder-delete', root)?.addEventListener('click', removeSchema);
    $$('[data-edit]', root).forEach((b) => b.addEventListener('click', () => openFieldForm(draft.attributes[Number(b.dataset.edit)].type, Number(b.dataset.edit))));
    $$('[data-duplicate]', root).forEach((b) => b.addEventListener('click', () => duplicateField(Number(b.dataset.duplicate))));
    $('#builder-duplicate', root)?.addEventListener('click', duplicateSchema);
    $$('[data-remove]', root).forEach((b) =>
      b.addEventListener('click', () => {
        const a = draft.attributes[Number(b.dataset.remove)];
        if (persisted.has(a.name) && !window.confirm(`Remove "${a.name}"? Its column and ALL stored values will be dropped when you save.`)) return;
        draft.attributes.splice(Number(b.dataset.remove), 1);
        markDirty();
        render();
      }),
    );
    $$('[data-move]', root).forEach((b) => b.addEventListener('click', () => {
      const from = Number(b.dataset.move);
      const to = from + Number(b.dataset.dir);
      if (to < 0 || to >= draft.attributes.length) return;
      const [moved] = draft.attributes.splice(from, 1);
      draft.attributes.splice(to, 0, moved);
      markDirty();
      render();
    }));
    bindDrag();
  }

  // ── Drag & drop reordering ──────────────────────────────────────────────────
  function bindDrag() {
    let from = null;
    $$('.field-row', root).forEach((row) => {
      row.addEventListener('dragstart', (e) => { from = Number(row.dataset.index); row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      row.addEventListener('dragend', () => { row.classList.remove('dragging'); $$('.drop-target', root).forEach((r) => r.classList.remove('drop-target')); });
      row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop-target'); });
      row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const to = Number(row.dataset.index);
        if (from === null || from === to) return;
        const [moved] = draft.attributes.splice(from, 1);
        draft.attributes.splice(to, 0, moved);
        markDirty();
        render();
      });
    });
  }

  // ── Field type picker ───────────────────────────────────────────────────────
  // ── Export / import fields ──────────────────────────────────────────────────
  const FIELDS_FORMAT = 'trip-quickly/fields';
  const NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;
  const fileSlug = (s) => String(s || 'fields').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'fields';

  /** Download the current field definitions (incl. unsaved changes) as JSON. */
  function exportFields() {
    const payload = {
      format: FIELDS_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      source: { uid: draft.uid || null, kind: mode === 'component' ? 'component' : draft.kind, displayName: draft.displayName || '' },
      attributes: draft.attributes.map((a) => JSON.parse(JSON.stringify(a))),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${fileSlug(draft.uid || draft.displayName)}-fields.json`;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast(`Exported ${payload.attributes.length} field${payload.attributes.length === 1 ? '' : 's'}.`, 'success', 2200);
  }

  /** Accepts our export file, { attributes: {...} | [...] } or a bare array / object of fields. */
  function parseFieldsJson(text) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('This is not valid JSON.'); }
    const attrs = Array.isArray(data) ? data : data && typeof data === 'object' ? (data.attributes ?? data) : null;
    const list = Array.isArray(attrs) ? attrs : attrs && typeof attrs === 'object' ? Object.entries(attrs).map(([name, a]) => ({ name, ...a })) : null;
    if (!list || !list.length) throw new Error('No fields found in this file.');
    const clean = list.filter((a) => a && typeof a === 'object' && a.name && a.type).map((a) => JSON.parse(JSON.stringify(a)));
    if (!clean.length) throw new Error('No valid fields (each needs a name and a type).');
    return { fields: clean, sourceUid: data?.source?.uid || null, sourceName: data?.source?.displayName || 'file' };
  }

  /**
   * Plan an import: which fields can come in, under which name, and why others cannot.
   * Self-relations of the source (e.g. parent → source) are pointed at this type.
   */
  function planImport(fields, { sourceUid, onConflict }) {
    const existing = new Set(draft.attributes.map((a) => a.name));
    const taken = new Set(existing);
    const selfUid = mode === 'type' ? (draft.uid || draft.singularName || null) : null;
    const typeUids = new Set(DATA.types.map((t) => t.uid));
    const compUids = new Set(DATA.components.map((c) => c.uid));
    const plan = fields.map((src) => {
      const a = JSON.parse(JSON.stringify(src));
      const item = { src, attr: a, from: src.name, ok: true, notes: [] };
      if (!NAME_RE.test(a.name || '')) { item.ok = false; item.reason = 'Invalid field name'; return item; }
      if (!DATA.fieldTypes[a.type]) { item.ok = false; item.reason = `Unknown type “${a.type}”`; return item; }
      if (mode === 'component' && COMPONENT_EXCLUDED.has(a.type)) { item.ok = false; item.reason = `${typeMeta(a.type).label} fields are not allowed in components`; return item; }
      if (a.type === 'relation') {
        if (sourceUid && a.target === sourceUid && selfUid) { a.target = selfUid; item.notes.push('self-relation → this type'); }
        if (a.target !== 'admin::user' && !typeUids.has(a.target) && a.target !== selfUid) { item.ok = false; item.reason = `Related type “${a.target}” does not exist here`; return item; }
      }
      if (a.type === 'component' && !compUids.has(a.component)) { item.ok = false; item.reason = `Component “${a.component}” does not exist here`; return item; }
      if (a.type === 'component' && mode === 'component' && a.component === draft.uid) { item.ok = false; item.reason = 'A component cannot contain itself'; return item; }
      if (a.type === 'dynamiczone') {
        const missing = (a.components || []).filter((u) => !compUids.has(u));
        if (missing.length === (a.components || []).length) { item.ok = false; item.reason = 'None of its components exist here'; return item; }
        if (missing.length) {
          a.components = a.components.filter((u) => compUids.has(u));
          if (a.limits) missing.forEach((u) => delete a.limits[u]);
          item.notes.push(`dropped missing: ${missing.join(', ')}`);
        }
      }
      if (taken.has(a.name)) {
        if (onConflict === 'skip') { item.ok = false; item.skipped = true; item.reason = 'A field with this name already exists'; return item; }
        let n = 2;
        while (taken.has(`${a.name}_${n}`)) n += 1;
        item.notes.push(`renamed from ${a.name}`);
        a.name = `${a.name}_${n}`.slice(0, 63);
      }
      taken.add(a.name);
      item.to = a.name;
      return item;
    });
    // Re-point cross-field rules (uid source, date rules) to renamed fields; drop rules whose field is missing.
    const rename = new Map(plan.filter((p) => p.ok).map((p) => [p.from, p.to]));
    const finalNames = new Set([...existing, ...rename.values()]);
    for (const p of plan.filter((x) => x.ok)) {
      for (const key of ['targetField', 'afterField', 'beforeField', 'afterPrevious']) {
        const ref = p.attr[key];
        if (!ref) continue;
        const mapped = rename.get(ref) || ref;
        if (finalNames.has(mapped)) p.attr[key] = mapped;
        else { delete p.attr[key]; p.notes.push(`${key} rule removed (no “${ref}” field)`); }
      }
    }
    return plan;
  }

  function openImport() {
    const sources = [
      ...DATA.types.filter((t) => t.uid !== draft.uid && Object.keys(t.attributes || {}).length).map((t) => ({ key: `type:${t.uid}`, group: t.kind === 'singleType' ? 'Single types' : 'Collection types', label: t.displayName, uid: t.uid, attributes: t.attributes })),
      ...DATA.components.filter((c) => c.uid !== draft.uid && Object.keys(c.attributes || {}).length).map((c) => ({ key: `comp:${c.uid}`, group: 'Components', label: `${c.displayName} (${c.uid})`, uid: c.uid, attributes: c.attributes })),
    ];
    const groups = [...new Set(sources.map((s) => s.group))];
    let current = null; // { fields, sourceUid, sourceName }
    modalTitle.textContent = `Import fields into ${draft.displayName || (mode === 'component' ? 'this component' : 'this type')}`;
    modalBody.innerHTML = `
      <div class="segmented import-tabs" role="tablist">
        <label><input type="radio" name="import_from" value="type" checked><span>From a content type / component</span></label>
        <label><input type="radio" name="import_from" value="file"><span>From an exported file</span></label>
      </div>
      <div class="import-src" data-src="type">
        <div class="field"><label for="import-type">Copy fields from</label>
          <select class="select" id="import-type"><option value="">— choose —</option>${groups.map((g) => `<optgroup label="${esc(g)}">${sources.filter((s) => s.group === g).map((s) => `<option value="${esc(s.key)}">${esc(s.label)} · ${Object.keys(s.attributes).length} fields</option>`).join('')}</optgroup>`).join('')}</select></div>
      </div>
      <div class="import-src" data-src="file" hidden>
        <div class="field"><label for="import-file">JSON file (from ⇪ Export fields)</label><input class="input" type="file" id="import-file" accept="application/json,.json"></div>
        <div class="field"><label for="import-text">…or paste JSON</label><textarea class="textarea mono" id="import-text" rows="4" placeholder='{ "attributes": [ { "name": "price", "type": "decimal" } ] }'></textarea>
          <button class="btn btn-sm" type="button" id="import-parse" style="margin-top:6px">Read pasted JSON</button></div>
      </div>
      <div class="field" style="max-width:420px"><label for="import-conflict">If a field name already exists</label>
        <select class="select" id="import-conflict"><option value="rename">Import it with a new name (e.g. price_2)</option><option value="skip">Skip it</option></select></div>
      <div class="field-error" id="import-error" hidden></div>
      <div id="import-preview"><p class="muted">Choose a source to see its fields.</p></div>`;
    modalFoot.innerHTML = '<span class="spacer"></span><button class="btn" type="button" data-close-modal>Cancel</button><button class="btn btn-primary" type="button" id="import-apply" disabled>Import fields</button>';
    const errEl = $('#import-error', modalBody);
    const showErr = (m) => { errEl.hidden = !m; errEl.textContent = m || ''; };
    const preview = $('#import-preview', modalBody);
    const apply = $('#import-apply', modalFoot);

    const drawPreview = () => {
      if (!current) { preview.innerHTML = '<p class="muted">Choose a source to see its fields.</p>'; apply.disabled = true; return; }
      const plan = planImport(current.fields, { sourceUid: current.sourceUid, onConflict: $('#import-conflict', modalBody).value });
      const okCount = plan.filter((p) => p.ok).length;
      preview.innerHTML = `
        <div class="import-head"><strong>${plan.length} field${plan.length === 1 ? '' : 's'} in ${esc(current.sourceName)}</strong>
          <label class="check"><input type="checkbox" id="import-all" ${okCount ? 'checked' : 'disabled'}> Select all</label></div>
        <ul class="import-list">${plan.map((p, i) => `
          <li class="${p.ok ? '' : 'is-blocked'}">
            <label class="check"><input type="checkbox" data-import="${i}" ${p.ok ? 'checked' : 'disabled'}>
              <span class="ftype">${esc(typeMeta(p.attr.type)?.icon || '?')}</span>
              <span class="import-name"><strong>${esc(p.ok ? p.to : p.from)}</strong><span class="fmeta">${esc(p.ok ? fieldSummary(p.attr) : typeMeta(p.attr.type)?.label || p.attr.type)}</span></span>
            </label>
            ${p.ok ? (p.notes.length ? `<span class="import-note">${esc(p.notes.join(' · '))}</span>` : '<span class="import-note is-new">new</span>') : `<span class="import-note is-bad">${esc(p.reason)}</span>`}
          </li>`).join('')}</ul>`;
      const boxes = $$('[data-import]', preview).filter((b) => !b.disabled);
      const sync = () => { const n = boxes.filter((b) => b.checked).length; apply.disabled = !n; apply.textContent = n ? `Import ${n} field${n === 1 ? '' : 's'}` : 'Import fields'; const all = $('#import-all', preview); if (all) { all.checked = n === boxes.length && n > 0; all.indeterminate = n > 0 && n < boxes.length; } };
      boxes.forEach((b) => b.addEventListener('change', sync));
      $('#import-all', preview)?.addEventListener('change', (e) => { boxes.forEach((b) => { b.checked = e.target.checked; }); sync(); });
      sync();
      apply.onclick = () => {
        const chosen = new Set(boxes.filter((b) => b.checked).map((b) => Number(b.dataset.import)));
        // Re-plan with only the chosen fields so renames and rule references stay consistent.
        const finalPlan = planImport(current.fields.filter((_, i) => chosen.has(i)), { sourceUid: current.sourceUid, onConflict: $('#import-conflict', modalBody).value }).filter((p) => p.ok);
        if (!finalPlan.length) return;
        const start = draft.attributes.length;
        finalPlan.forEach((p) => draft.attributes.push(p.attr));
        markDirty();
        closeOverlay(modal);
        render();
        $$('.field-row', root).slice(start).forEach((r) => r.classList.add('just-added'));
        root.querySelector(`.field-row[data-index="${start}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast(`${finalPlan.length} field${finalPlan.length === 1 ? '' : 's'} imported from ${current.sourceName} — click ${isNew ? 'Create' : 'Save changes'} to apply.`, 'success', 5000);
      };
    };

    $$('input[name="import_from"]', modalBody).forEach((r) => r.addEventListener('change', () => {
      $$('.import-src', modalBody).forEach((el) => { el.hidden = el.dataset.src !== r.value; });
      current = null; showErr(null); drawPreview();
    }));
    $('#import-type', modalBody).addEventListener('change', (e) => {
      const s = sources.find((x) => x.key === e.target.value);
      current = s ? { fields: toList(s.attributes), sourceUid: s.uid, sourceName: s.label } : null;
      showErr(null); drawPreview();
    });
    const readText = (text) => { try { current = parseFieldsJson(text); showErr(null); } catch (err) { current = null; showErr(err.message); } drawPreview(); };
    $('#import-file', modalBody).addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) { showErr('File is too large (max 2 MB).'); return; }
      readText(await file.text());
    });
    $('#import-parse', modalBody).addEventListener('click', () => readText($('#import-text', modalBody).value));
    $('#import-conflict', modalBody).addEventListener('change', drawPreview);
    openOverlay(modal);
  }

  function openTypePicker() {
    modalTitle.textContent = mode === 'component' ? 'Add a field to this component' : `Add a field to ${draft.displayName || 'this type'}`;
    const groups = {};
    Object.entries(DATA.fieldTypes).forEach(([key, meta]) => {
      if (mode === 'component' && COMPONENT_EXCLUDED.has(key)) return;
      (groups[meta.group] ||= []).push([key, meta]);
    });
    modalBody.innerHTML = `<div class="type-picker">${Object.entries(groups).map(([g, list]) => `
      <div class="type-group-label">${esc(g)}</div>
      ${list.map(([key, meta]) => `<button type="button" class="type-option" data-type="${key}"><span class="ftype">${esc(meta.icon)}</span><span><strong>${esc(meta.label)}</strong><span>${esc(meta.description)}</span></span></button>`).join('')}`).join('')}</div>`;
    modalFoot.innerHTML = '<button class="btn" type="button" data-close-modal>Cancel</button>';
    $$('[data-type]', modalBody).forEach((b) => b.addEventListener('click', () => openFieldForm(b.dataset.type, null)));
    openOverlay(modal);
  }

  // ── Field configuration form ───────────────────────────────────────────────
  /** Next free field name: price → price_copy → price_copy_2 … */
  function uniqueFieldName(base) {
    const taken = new Set(draft.attributes.map((a) => a.name));
    const stem = `${base}_copy`.slice(0, 56);
    if (!taken.has(stem)) return stem;
    for (let i = 2; i < 1000; i += 1) if (!taken.has(`${stem}_${i}`)) return `${stem}_${i}`;
    return `${stem}_${Date.now()}`.slice(0, 63);
  }

  /** Duplicate a field: opens the field form pre-filled with a copy (new name), inserted right below. */
  function duplicateField(i) {
    const src = draft.attributes[i];
    if (!src) return;
    const copy = JSON.parse(JSON.stringify(src)); // deep copy: enum lists, dynamic-zone components & limits…
    copy.name = uniqueFieldName(src.name);
    openFieldForm(src.type, null, { preset: copy, insertAt: i + 1, sourceName: src.name });
  }

  function openFieldForm(type, index, { preset = null, insertAt = null, sourceName = null } = {}) {
    const existing = index !== null ? draft.attributes[index] : null;
    const a = existing ? { ...existing } : preset ? { ...preset } : { type };
    const locked = existing && persisted.has(existing.name);
    const meta = typeMeta(type);
    modalTitle.textContent = preset ? `Duplicate ${meta.label} field “${sourceName}”` : `${existing ? 'Edit' : 'New'} ${meta.label} field`;
    const textFields = draft.attributes.filter((f) => ['string', 'text'].includes(f.type) && f.name !== a.name);
    const chk = (name, label, checked, hint = '') => `<label class="check" style="margin-right:16px"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}> ${label}</label>${hint ? `<span class="hint">${hint}</span>` : ''}`;

    let specific = '';
    switch (type) {
      case 'string': case 'text': case 'email':
        specific = `<div class="grid-3">
          <div class="field"><label>Min length</label><input class="input" type="number" min="0" name="minLength" value="${a.minLength ?? ''}"></div>
          <div class="field"><label>Max length</label><input class="input" type="number" min="1" name="maxLength" value="${a.maxLength ?? ''}"></div>
          <div class="field"><label>Default value</label><input class="input" name="default" value="${esc(a.default ?? '')}"></div>
        </div>
        <div class="field"><label>RegExp pattern</label><input class="input mono" name="regex" value="${esc(a.regex || '')}" placeholder="^[A-Z].*"></div>
        ${type !== 'text' ? chk('unique', 'Unique', a.unique) : ''}`;
        break;
      case 'richtext':
        specific = `<div class="field"><span class="label">Editor format</span><div class="segmented">
          <label><input type="radio" name="format" value="html" ${a.format !== 'markdown' ? 'checked' : ''}><span>WYSIWYG (HTML)</span></label>
          <label><input type="radio" name="format" value="markdown" ${a.format === 'markdown' ? 'checked' : ''}><span>Markdown</span></label></div></div>`;
        break;
      case 'uid':
        specific = `<div class="field"><label>Generate from field</label><select class="select" name="targetField"><option value="">— none (manual) —</option>${textFields.map((f) => `<option value="${esc(f.name)}" ${a.targetField === f.name ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select><span class="hint">UIDs are always unique and URL-safe (e.g. slugs).</span></div>`;
        break;
      case 'integer': case 'biginteger': case 'decimal': case 'float':
        specific = `<div class="grid-3">
          <div class="field"><label>Minimum</label><input class="input" type="number" step="any" name="min" value="${a.min ?? ''}"></div>
          <div class="field"><label>Maximum</label><input class="input" type="number" step="any" name="max" value="${a.max ?? ''}"></div>
          <div class="field"><label>Default</label><input class="input" type="number" step="any" name="default" value="${a.default ?? ''}"></div>
        </div>${['integer', 'biginteger'].includes(type) ? chk('unique', 'Unique', a.unique) : ''}`;
        break;
      case 'boolean':
        specific = `<div class="field" style="max-width:240px"><label>Default</label><select class="select" name="default"><option value="">None</option><option value="true" ${a.default === true ? 'selected' : ''}>True</option><option value="false" ${a.default === false ? 'selected' : ''}>False</option></select></div>`;
        break;
      case 'enumeration': {
        const isExisting = locked;
        specific = `<div class="field"><span class="label">Selection</span><div class="segmented">
            <label><input type="radio" name="multiple" value="false" ${!a.multiple ? 'checked' : ''} ${isExisting ? 'disabled' : ''}><span>Single — dropdown</span></label>
            <label><input type="radio" name="multiple" value="true" ${a.multiple ? 'checked' : ''} ${isExisting ? 'disabled' : ''}><span>Multiple — checkboxes</span></label></div>
            ${isExisting ? '<span class="hint">Can’t be switched on an existing field (stored values differ).</span>' : ''}</div>
          <div class="grid-2">
            <div class="field"><label>Values (one per line)</label><textarea class="textarea mono" name="enum" rows="6">${esc((a.enum || []).join('\n'))}</textarea></div>
            <div class="field"><label>Default value<span class="subtle" data-multi-only> (one per line)</span></label><textarea class="textarea mono" name="default" rows="3">${esc(Array.isArray(a.default) ? a.default.join('\n') : a.default ?? '')}</textarea></div>
          </div>
          <div class="grid-2" data-multi-only>
            <div class="field"><label>Min selections</label><input class="input" type="number" min="0" name="min" value="${a.min ?? ''}"></div>
            <div class="field"><label>Max selections</label><input class="input" type="number" min="1" name="max" value="${a.max ?? ''}"></div>
          </div>
          <div class="field"><label class="switch"><input type="checkbox" name="allowNewValues" ${a.allowNewValues === false ? '' : 'checked'}><span class="track"></span> Allow adding new values while creating / editing entries</label>
            <span class="hint">Editors see “+ Add new value” next to this field; the value is added to the list above for everyone.</span></div>`;
        break;
      }
      case 'daterange':
        specific = `<p class="muted">Editors pick a start and an end date. Stored as <code>{ "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" }</code>.</p>
          <label class="check"><input type="checkbox" name="allowSameDay" ${a.allowSameDay === false ? '' : 'checked'}> Allow start and end on the same day</label>`;
        break;
      case 'date':
      case 'datetime': {
        const siblings = draft.attributes.filter((f) => f.type === type && f.name !== a.name);
        const opts = (sel) => `<option value="">— no rule —</option>${siblings.map((f) => `<option value="${esc(f.name)}" ${sel === f.name ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}`;
        // Components only: compare with the previous item when the component is used as Repeatable.
        const sameType = draft.attributes.filter((f) => f.type === type);
        const prevRule = mode === 'component' && sameType.length
          ? `<div class="field" style="max-width:420px"><label>When repeatable: must be after the previous item's</label><select class="select" name="afterPrevious"><option value="">— no rule —</option>${sameType.map((f) => `<option value="${esc(f.name)}" ${a.afterPrevious === f.name ? 'selected' : ''}>${esc(f.name === a.name ? `${f.name} (this field)` : f.name)}</option>`).join('')}</select>
              <span class="hint">e.g. <code>start_date</code> after the previous item's <code>end_date</code> — new rows must come later than the row above.</span></div>`
          : '';
        specific = (siblings.length
          ? `<div class="grid-2">
              <div class="field"><label>Must be on or after</label><select class="select" name="afterField">${opts(a.afterField)}</select>
                <span class="hint">e.g. <code>end_date</code> on or after <code>start_date</code>.</span></div>
              <div class="field"><label>Must be before</label><select class="select" name="beforeField">${opts(a.beforeField)}</select>
                <span class="hint">e.g. <code>end_date</code> before <code>package_booking_date</code>.</span></div>
            </div>`
          : '<p class="muted">Add another date field to enable “on or after” / “before” rules (e.g. end date ≥ start date).</p>') + prevRule;
        break;
      }
      case 'media':
        specific = `<div class="field"><span class="label">Type</span><div class="segmented">
          <label><input type="radio" name="multiple" value="false" ${!a.multiple ? 'checked' : ''}><span>Single media</span></label>
          <label><input type="radio" name="multiple" value="true" ${a.multiple ? 'checked' : ''}><span>Multiple media</span></label></div></div>
          <div class="field"><span class="label">Allowed types</span><div class="row">${['images', 'videos', 'files'].map((k) => chk(`allowed_${k}`, k, !a.allowedTypes || a.allowedTypes.includes(k))).join('')}</div></div>`;
        break;
      case 'relation':
        specific = `<div class="grid-2">
          <div class="field"><label>Relation</label><select class="select" name="relation">${DATA.relationKinds.map((k) => `<option value="${k}" ${a.relation === k ? 'selected' : ''}>${({ oneToOne: 'One-to-one', manyToOne: 'Many-to-one (belongs to)', oneToMany: 'One-to-many', manyToMany: 'Many-to-many' })[k]}</option>`).join('')}</select></div>
          <div class="field"><label>Target</label><select class="select" name="target">${DATA.relationTargets.map((t) => `<option value="${esc(t.uid)}" ${a.target === t.uid ? 'selected' : ''}>${esc(t.displayName)}</option>`).join('')}${!isNew && mode === 'type' && draft.kind === 'collectionType' && !DATA.relationTargets.find((t) => t.uid === draft.uid) ? `<option value="${esc(draft.uid)}">${esc(draft.displayName)} (self)</option>` : ''}</select></div>
        </div><span class="hint">One-to-one / many-to-one store a foreign key column; one-to-many / many-to-many use a link table.</span>`;
        break;
      case 'component':
        specific = `<div class="grid-2">
          <div class="field"><label>Component</label><select class="select" name="component">${DATA.components.filter((c) => !(mode === 'component' && c.uid === draft.uid)).map((c) => `<option value="${esc(c.uid)}" ${a.component === c.uid ? 'selected' : ''}>${esc(c.displayName)} (${esc(c.uid)})</option>`).join('')}</select>${DATA.components.length ? '' : '<span class="field-error">Create a component first.</span>'}</div>
          <div class="field"><span class="label">Type</span><div class="segmented">
            <label><input type="radio" name="repeatable" value="false" ${!a.repeatable ? 'checked' : ''}><span>Single</span></label>
            <label><input type="radio" name="repeatable" value="true" ${a.repeatable ? 'checked' : ''}><span>Repeatable</span></label></div></div>
          <div class="field"><label>Min items (repeatable)</label><input class="input" type="number" min="0" name="min" value="${a.min ?? ''}"></div>
          <div class="field"><label>Max items (repeatable)</label><input class="input" type="number" min="1" name="max" value="${a.max ?? ''}"></div>
        </div>${orderSectionHtml(a, 'component')}`;
        break;
      case 'dynamiczone': {
        const byCat = {};
        DATA.components.forEach((c) => (byCat[c.category] ||= []).push(c));
        const chosen = new Set(a.components || []);
        const limits = a.limits || {};
        specific = DATA.components.length
          ? `<div class="field"><span class="label">Components editors can add</span>
              <div class="dz-choices">${Object.entries(byCat).map(([cat, list]) => `
                <div class="dz-cat"><div class="type-group-label">${esc(cat)}</div>
                  ${list.map((c) => `<div class="dz-choice-wrap">
                    <label class="type-option dz-choice"><input type="checkbox" name="dz_component" value="${esc(c.uid)}" ${chosen.has(c.uid) ? 'checked' : ''}><span class="ftype">${iconHtml(c.icon, 'blocks')}</span><span><strong>${esc(c.displayName)}</strong><span>${esc(c.uid)} · ${Object.keys(c.attributes || {}).length} fields</span></span></label>
                    <label class="dz-max"><span>Max uses</span><input class="input" type="number" min="1" step="1" inputmode="numeric" placeholder="No limit" data-dz-max="${esc(c.uid)}" value="${limits[c.uid]?.max ?? ''}" ${chosen.has(c.uid) ? '' : 'disabled'} aria-label="Maximum uses of ${esc(c.displayName)} per entry"></label>
                  </div>`).join('')}
                </div>`).join('')}</div>
              <span class="hint">Editors add these components in any order. <strong>Max uses</strong> limits how many times one component can be added to a single entry (e.g. Hero = 1) — once reached it is disabled in the editor. Leave empty for no limit.</span></div>
            <div class="field"><span class="label">Order in the “Add a component” list</span>
              <ol class="dz-order" data-dz-order aria-label="Order of components in the editor's Add a component list"></ol>
              <span class="hint">Drag by ⠿ or use ↑ ↓. Editors see the components in this order when they add one.</span></div>
            ${orderSectionHtml(a, 'dynamiczone')}
            <div class="grid-2">
              <div class="field"><label>Minimum components</label><input class="input" type="number" min="0" name="min" value="${a.min ?? ''}"></div>
              <div class="field"><label>Maximum components (total)</label><input class="input" type="number" min="1" name="max" value="${a.max ?? ''}"><span class="hint">When the total is reached, adding is disabled for every component.</span></div>
            </div>`
          : '<div class="alert alert-warning">Create at least one component first (Components → ＋), then add a dynamic zone.</div>';
        break;
      }
      default:
        specific = '<p class="muted">No additional options for this field type.</p>';
    }

    modalBody.innerHTML = `<form id="field-form" novalidate>
      <div class="grid-2">
        <div class="field"><label>Field name</label><input class="input mono" name="name" value="${esc(a.name || '')}" ${locked ? 'readonly' : ''} required placeholder="e.g. price_from" autofocus>
          <span class="hint">${locked ? 'Existing fields cannot be renamed (delete & re-create instead).' : 'snake_case — becomes the column and API key.'}</span></div>
        <div class="field"><label>Description / help text</label><input class="input" name="description" value="${esc(a.description || '')}"></div>
      </div>
      ${specific}
      <hr>
      <div class="row">${chk('required', 'Required', a.required)}${mode === 'type' ? chk('private', 'Private (hidden from the public API)', a.private) : ''}</div>
      <details class="field-messages" ${a.messages && Object.keys(a.messages).length ? 'open' : ''}><summary>Error messages <span class="muted">(optional — shown instead of the default text)</span></summary>
        <div class="grid-2" style="margin-top:8px">
          ${[['required', 'When empty (required)', 'This field is required.'], ['min', 'Too short / too small / too few', 'Must be at least …'], ['max', 'Too long / too big / too many', 'Must be at most …'], ['pattern', 'Wrong format (pattern, email)', 'Has an invalid format.'], ['unique', 'Already used (unique)', 'This value is already used by another entry.'], ['invalid', 'Any other invalid value', 'Must be a number / date / one of …']]
    .map(([k, l, ph]) => `<div class="field"><label>${l}</label><input class="input" name="msg_${k}" value="${esc(a.messages?.[k] || '')}" maxlength="300" placeholder="${esc(ph)}"></div>`).join('')}
        </div>
        <span class="hint">You can use {label}, {min} and {max}.</span>
      </details>
      <div id="field-form-error" class="field-error" style="margin-top:10px"></div>
    </form>`;
    modalFoot.innerHTML = `${existing || preset ? '<span class="spacer"></span>' : '<button class="btn btn-ghost" type="button" id="back-types">← Back</button><span class="spacer"></span>'}<button class="btn" type="button" data-close-modal>Cancel</button><button class="btn btn-primary" type="button" id="field-apply">${existing ? 'Apply' : preset ? 'Add copy' : 'Add field'}</button>`;
    $('#back-types', modalFoot)?.addEventListener('click', openTypePicker);
    const form = $('#field-form', modalBody);
    const nameInput = form.elements.name;
    if (!locked) nameInput.addEventListener('blur', () => { nameInput.value = toSnake(nameInput.value); });
    // Enumeration: show min/max + multi default hint only for checkbox mode.
    const syncMulti = () => {
      const multi = form.querySelector('input[name="multiple"]:checked')?.value === 'true';
      $$('[data-multi-only]', form).forEach((el) => { el.hidden = !multi; });
    };
    form.querySelectorAll('input[name="multiple"]').forEach((r) => r.addEventListener('change', syncMulti));
    syncMulti();
    // Dynamic zone: "Max uses" is only editable for ticked components.
    form.querySelectorAll('input[name="dz_component"]').forEach((cb) => cb.addEventListener('change', () => {
      const max = form.querySelector(`[data-dz-max="${CSS.escape(cb.value)}"]`);
      if (max) { max.disabled = !cb.checked; if (cb.checked) max.focus(); }
    }));
    // Item order: dynamic zone picker order + automatic sort options.
    if (type === 'dynamiczone' && form.querySelector('[data-dz-order]')) {
      const list = form.querySelector('[data-dz-order]');
      const ticked = () => [...form.querySelectorAll('input[name="dz_component"]:checked')].map((i) => i.value);
      let order = (a.components || []).filter((u) => DATA.components.some((c) => c.uid === u));
      const nameOf = (u) => DATA.components.find((c) => c.uid === u)?.displayName || u;
      let refillSort = () => {};
      const drawOrder = () => {
        const t = new Set(ticked());
        order = order.filter((u) => t.has(u)).concat([...t].filter((u) => !order.includes(u)));
        list.innerHTML = order.length ? order.map((u, i) => `<li class="dz-order-item" draggable="true" data-uid="${esc(u)}">
            <span class="drag-handle" aria-hidden="true">⠿</span><span class="dz-order-pos">${i + 1}</span><strong>${esc(nameOf(u))}</strong><span class="muted mono">${esc(u)}</span><span class="spacer"></span>
            <button type="button" class="btn btn-sm btn-ghost" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(nameOf(u))} up">↑</button>
            <button type="button" class="btn btn-sm btn-ghost" data-move="1" ${i === order.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(nameOf(u))} down">↓</button></li>`).join('')
          : '<li class="muted">Tick components above.</li>';
        list.dataset.order = JSON.stringify(order);
        refillSort();
      };
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-move]'); if (!b) return;
        const i = order.indexOf(b.closest('li').dataset.uid); const j = i + Number(b.dataset.move);
        if (j < 0 || j >= order.length) return;
        order.splice(j, 0, order.splice(i, 1)[0]); drawOrder();
        list.querySelector(`li:nth-child(${j + 1}) [data-move="${b.dataset.move}"]`)?.focus();
      });
      let dragUid = null;
      list.addEventListener('dragstart', (e) => { const li = e.target.closest('li[data-uid]'); if (!li) return; dragUid = li.dataset.uid; li.classList.add('is-dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragUid); });
      list.addEventListener('dragend', () => { dragUid = null; list.querySelectorAll('.is-dragging, .drop-before, .drop-after').forEach((x) => x.classList.remove('is-dragging', 'drop-before', 'drop-after')); });
      list.addEventListener('dragover', (e) => {
        const li = e.target.closest('li[data-uid]'); if (!li || !dragUid) return;
        e.preventDefault();
        const after = e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
        list.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
        li.classList.add(after ? 'drop-after' : 'drop-before');
      });
      list.addEventListener('drop', (e) => {
        const li = e.target.closest('li[data-uid]'); if (!li || !dragUid) return;
        e.preventDefault();
        const after = e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
        const from = order.indexOf(dragUid); order.splice(from, 1);
        let to = order.indexOf(li.dataset.uid); if (to === -1) to = order.length; else if (after) to += 1;
        order.splice(to, 0, dragUid); drawOrder();
      });
      form.querySelectorAll('input[name="dz_component"]').forEach((cb) => cb.addEventListener('change', drawOrder));
      refillSort = wireOrderSection(form, 'dynamiczone', () => order);
      drawOrder();
    }
    if (type === 'component') {
      const sel = form.querySelector('select[name="component"]');
      const fill = wireOrderSection(form, 'component', () => [sel?.value].filter(Boolean));
      sel?.addEventListener('change', fill);
      form.querySelectorAll('input[name="repeatable"]').forEach((r) => r.addEventListener('change', () => { form.querySelector('[data-order-section]').hidden = radio2(form, 'repeatable') !== 'true'; }));
    }
    $('#field-apply', modalFoot).addEventListener('click', () => applyField(form, type, index, insertAt));
    form.addEventListener('submit', (e) => { e.preventDefault(); applyField(form, type, index, insertAt); });
    openOverlay(modal);
    if (preset) setTimeout(() => { nameInput.focus(); nameInput.select(); }, 40);
  }

  // ── Item order (dynamic zone / repeatable component) ───────────────────────
  // Field types an automatic order can use (same list as entryService.SORTABLE_TYPES).
  const SORTABLE_TYPES = new Set(['string', 'text', 'email', 'uid', 'integer', 'biginteger', 'decimal', 'float', 'date', 'datetime', 'time', 'boolean', 'enumeration']);
  const sortableFieldsOf = (uid) => {
    const c = DATA.components.find((x) => x.uid === uid);
    if (!c) return [];
    return Object.entries(c.attributes || {}).filter(([, at]) => SORTABLE_TYPES.has(at.type) && !(at.type === 'enumeration' && at.multiple)).map(([n]) => n);
  };
  function orderSectionHtml(a, kind) {
    const auto = Boolean(a.sortBy?.field);
    return `<div class="field ctb-order" data-order-section ${kind === 'component' && !a.repeatable ? 'hidden' : ''}>
      <span class="label">Item order when editors add or edit entries</span>
      <div class="segmented">
        <label><input type="radio" name="sort_mode" value="manual" ${auto ? '' : 'checked'}><span>Manual — editors drag &amp; drop</span></label>
        <label><input type="radio" name="sort_mode" value="field" ${auto ? 'checked' : ''}><span>Automatic — sorted by a field</span></label>
      </div>
      <div class="grid-2" data-sort-auto ${auto ? '' : 'hidden'} style="margin-top:8px">
        <div class="field"><label>Sort by</label><select class="select" name="sort_field" data-current="${esc(a.sortBy?.field || '')}"></select></div>
        <div class="field"><label>Direction</label><select class="select" name="sort_dir">
          <option value="asc" ${a.sortBy?.dir === 'desc' ? '' : 'selected'}>Ascending (A → Z, 1 → 9, oldest first)</option>
          <option value="desc" ${a.sortBy?.dir === 'desc' ? 'selected' : ''}>Descending (Z → A, 9 → 1, newest first)</option></select></div>
      </div>
      <span class="hint">Manual: editors drag items by the ⠿ handle, use ↑ ↓, or type a position number. Automatic: items are sorted every time the entry is saved, and the API returns them in that order. Empty values go last.</span>
    </div>`;
  }
  /** Wire the order section: fill "Sort by" from the chosen component(s); show/hide automatic options. */
  const radio2 = (form, n) => form.querySelector(`input[name="${n}"]:checked`)?.value;
  function wireOrderSection(form, kind, getUids) {
    const sec = form.querySelector('[data-order-section]');
    if (!sec) return () => {};
    const sel = sec.querySelector('select[name="sort_field"]');
    const fill = () => {
      const keep = sel.value || sel.dataset.current || '';
      const uids = getUids();
      const names = [...new Set(uids.flatMap(sortableFieldsOf))].sort();
      const opts = [];
      if (kind === 'dynamiczone') opts.push(['__component', 'Component type (order of the list above)']);
      for (const n of names) {
        const inAll = uids.every((u) => sortableFieldsOf(u).includes(n));
        opts.push([n, inAll || kind === 'component' ? n : `${n} (not in every component — those go last)`]);
      }
      sel.innerHTML = opts.length ? opts.map(([v, l]) => `<option value="${esc(v)}" ${v === keep ? 'selected' : ''}>${esc(l)}</option>`).join('') : '<option value="">No sortable field in this component</option>';
    };
    const syncMode = () => { sec.querySelector('[data-sort-auto]').hidden = sec.querySelector('input[name="sort_mode"]:checked')?.value !== 'field'; };
    sec.querySelectorAll('input[name="sort_mode"]').forEach((r) => r.addEventListener('change', syncMode));
    fill();
    return fill;
  }
  function readOrderSection(form, a, err) {
    const mode = form.querySelector('input[name="sort_mode"]:checked')?.value;
    delete a.sortBy;
    if (mode !== 'field') return true;
    const field = form.querySelector('select[name="sort_field"]')?.value;
    if (!field) { err.textContent = 'Choose the field to sort by, or switch the order to Manual.'; return false; }
    a.sortBy = { field, dir: form.querySelector('select[name="sort_dir"]')?.value === 'desc' ? 'desc' : 'asc' };
    return true;
  }

  function applyField(form, type, index, insertAt = null) {
    const f = form.elements;
    const err = $('#field-form-error', form);
    const name = toSnake(f.name.value);
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(name)) { err.textContent = 'Use snake_case letters, numbers and underscores, starting with a letter.'; return; }
    if (draft.attributes.some((a, i) => a.name === name && i !== index)) { err.textContent = `A field named "${name}" already exists.`; return; }
    const val = (n) => (f[n] ? f[n].value : undefined);
    const num = (n) => (f[n] && f[n].value !== '' ? Number(f[n].value) : undefined);
    const checked = (n) => Boolean(f[n]?.checked);
    const radio = (n) => form.querySelector(`input[name="${n}"]:checked`)?.value;
    const a = { name, type };
    // Flags set by the system (not on this form) stay as they were.
    if (index !== null && draft.attributes[index]?.readOnly) a.readOnly = true;
    if (index !== null && draft.attributes[index]?.systemKey) a.systemKey = true;
    if (val('description')) a.description = val('description');
    if (checked('required')) a.required = true;
    // Own error messages per rule (empty = the default text).
    const msgs = {};
    for (const k of ['required', 'min', 'max', 'pattern', 'unique', 'invalid']) { const v = (val(`msg_${k}`) || '').trim(); if (v) msgs[k] = v; }
    if (Object.keys(msgs).length) a.messages = msgs;
    if (checked('private')) a.private = true;
    switch (type) {
      case 'string': case 'text': case 'email':
        if (num('minLength') !== undefined) a.minLength = num('minLength');
        if (num('maxLength') !== undefined) a.maxLength = num('maxLength');
        if (val('default')) a.default = val('default');
        if (val('regex')) a.regex = val('regex');
        if (checked('unique')) a.unique = true;
        break;
      case 'richtext': a.format = radio('format') || 'html'; break;
      case 'uid': if (val('targetField')) a.targetField = val('targetField'); a.unique = true; break;
      case 'integer': case 'biginteger': case 'decimal': case 'float':
        if (num('min') !== undefined) a.min = num('min');
        if (num('max') !== undefined) a.max = num('max');
        if (num('default') !== undefined) a.default = num('default');
        if (checked('unique')) a.unique = true;
        break;
      case 'boolean': if (val('default')) a.default = val('default') === 'true'; break;
      case 'enumeration': {
        a.enum = val('enum').split('\n').map((s) => s.trim()).filter(Boolean);
        if (!a.enum.length) { err.textContent = 'Add at least one value.'; return; }
        const prevMultiple = index !== null ? Boolean(draft.attributes[index].multiple) : false;
        a.multiple = form.querySelector('input[name="multiple"]:disabled') ? prevMultiple : radio('multiple') === 'true';
        const defs = val('default').split('\n').map((s) => s.trim()).filter(Boolean);
        if (!checked('allowNewValues')) a.allowNewValues = false;
        if (a.multiple) {
          if (defs.length) a.default = defs.filter((d) => a.enum.includes(d));
          if (num('min') !== undefined) a.min = num('min');
          if (num('max') !== undefined) a.max = num('max');
        } else if (defs[0]) {
          a.default = defs[0];
        }
        break;
      }
      case 'daterange':
        if (!checked('allowSameDay')) a.allowSameDay = false;
        break;
      case 'date':
      case 'datetime':
        if (val('afterField')) a.afterField = val('afterField');
        if (val('beforeField')) a.beforeField = val('beforeField');
        if (val('afterPrevious')) a.afterPrevious = val('afterPrevious');
        if (a.afterField && a.afterField === a.beforeField) { err.textContent = '“On or after” and “before” cannot use the same field.'; return; }
        break;
      case 'media':
        a.multiple = radio('multiple') === 'true';
        a.allowedTypes = ['images', 'videos', 'files'].filter((k) => checked(`allowed_${k}`));
        if (!a.allowedTypes.length) { err.textContent = 'Allow at least one media type.'; return; }
        break;
      case 'relation': a.relation = val('relation'); a.target = val('target'); break;
      case 'component':
        a.component = val('component');
        if (!a.component) { err.textContent = 'Select a component.'; return; }
        a.repeatable = radio('repeatable') === 'true';
        if (a.repeatable && num('min') !== undefined) a.min = num('min');
        if (a.repeatable && num('max') !== undefined) a.max = num('max');
        if (a.repeatable && !readOrderSection(form, a, err)) return;
        break;
      case 'dynamiczone':
        a.components = [...form.querySelectorAll('input[name="dz_component"]:checked')].map((i) => i.value);
        {
          // Admin-defined order of the editor's "Add a component" list.
          let ord = []; try { ord = JSON.parse(form.querySelector('[data-dz-order]')?.dataset.order || '[]'); } catch { ord = []; }
          a.components = ord.filter((u) => a.components.includes(u)).concat(a.components.filter((u) => !ord.includes(u)));
        }
        if (a.components.length && !readOrderSection(form, a, err)) return;
        if (!a.components.length) { err.textContent = 'Select at least one component.'; return; }
        if (num('min') !== undefined) a.min = num('min');
        if (num('max') !== undefined) a.max = num('max');
        {
          const limits = {};
          for (const uid of a.components) {
            const input = form.querySelector(`[data-dz-max="${CSS.escape(uid)}"]`);
            if (!input || input.value === '') continue;
            const v = Number(input.value);
            if (!Number.isInteger(v) || v < 1) { err.textContent = `Max uses for ${uid} must be a whole number of 1 or more (or empty for no limit).`; input.focus(); return; }
            limits[uid] = { max: v };
          }
          if (Object.keys(limits).length) a.limits = limits;
          else delete a.limits;
        }
        break;
      default: break;
    }
    if (index !== null) draft.attributes[index] = a;
    else if (insertAt !== null) draft.attributes.splice(insertAt, 0, a);
    else draft.attributes.push(a);
    markDirty();
    closeOverlay(modal);
    render();
    if (insertAt !== null) {
      const row = root.querySelector(`.field-row[data-index="${insertAt}"]`);
      row?.classList.add('just-added');
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast(`Field “${a.name}” added — click Save to apply.`, 'success', 2600);
    }
  }

  /**
   * Duplicate the whole component / content type: switches the builder to a NEW
   * unsaved draft with the same settings and fields. Entries are not copied.
   */
  function duplicateSchema() {
    if (dirty && !window.confirm('You have unsaved changes. Duplicate the last saved version and discard them?')) return;
    const source = mode === 'component' ? DATA.components.find((x) => x.uid === draft.uid) : DATA.types.find((x) => x.uid === draft.uid);
    if (!source) return;
    const attributes = toList(JSON.parse(JSON.stringify(source.attributes || {})));
    if (mode === 'component') {
      const taken = new Set(DATA.components.map((c) => c.uid));
      let name = `${source.name}-copy`;
      for (let i = 2; taken.has(`${source.category}.${name}`); i += 1) name = `${source.name}-copy-${i}`;
      draft = { category: source.category, name, displayName: `${source.displayName} (copy)`, description: source.description || '', icon: source.icon || null, attributes };
    } else {
      const taken = new Set(DATA.types.flatMap((t) => [t.singularName, t.pluralName]));
      let singular = `${source.singularName}-copy`;
      for (let i = 2; taken.has(singular); i += 1) singular = `${source.singularName}-copy-${i}`;
      draft = {
        kind: source.kind, displayName: `${source.displayName} (copy)`, singularName: singular, pluralName: pluralize(singular),
        description: source.description || '', icon: source.icon || null, draftAndPublish: Boolean(source.draftAndPublish), attributes,
      };
    }
    isNew = true;
    persisted.clear();
    dirty = false;
    markDirty();
    render();
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#b-display', root)?.focus();
    toast(`Copy of “${source.displayName}” ready — review the name and click Create. Existing entries are not copied.`, 'info', 6000);
  }

  // ── Persist ─────────────────────────────────────────────────────────────────
  function showErrors(err) {
    const box = $('#builder-errors', root);
    box.innerHTML = `<div class="alert alert-error"><strong>${esc(err.message)}</strong><ul>${errorLines(err).map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function save() {
    const btn = $('#builder-save', root);
    btn.classList.add('is-loading');
    const payload = { ...draft, attributes: draft.attributes };
    try {
      let res;
      if (mode === 'type') {
        res = isNew
          ? await api('/admin/builder/content-types', { method: 'POST', body: payload })
          : await api(`/admin/builder/content-types/${encodeURIComponent(draft.uid)}`, { method: 'PUT', body: payload });
      } else {
        res = isNew
          ? await api('/admin/builder/components', { method: 'POST', body: payload })
          : await api(`/admin/builder/components/${encodeURIComponent(draft.uid)}`, { method: 'PUT', body: payload });
      }
      dirty = false;
      const r = res.report;
      const detail = r && (r.added.length || r.removed.length || r.changed.length)
        ? ` (+${r.added.length} / −${r.removed.length} / ~${r.changed.length} columns)` : '';
      toast(`${isNew ? 'Created' : 'Saved'} — database synced${detail}.`, 'success');
      setTimeout(() => { window.location.href = res.redirect; }, 600);
    } catch (err) {
      showErrors(err);
      toast(err.message, 'error');
    } finally {
      btn.classList.remove('is-loading');
    }
  }

  async function removeSchema() {
    const what = mode === 'type' ? `the "${draft.displayName}" content type, its table and ALL its entries` : `the "${draft.displayName}" component`;
    if (!window.confirm(`Permanently delete ${what}? This cannot be undone.`)) return;
    try {
      const url = mode === 'type' ? `/admin/builder/content-types/${encodeURIComponent(draft.uid)}` : `/admin/builder/components/${encodeURIComponent(draft.uid)}`;
      const res = await api(url, { method: 'DELETE' });
      dirty = false;
      toast('Deleted.', 'success');
      setTimeout(() => { window.location.href = res.redirect; }, 400);
    } catch (err) {
      showErrors(err);
    }
  }

  render();

  // ── Display order: drag & drop content types in the builder list ───────────
  // The saved order is used by the sidebar, dashboard, permissions matrix, etc.
  function syncSidebar(order) {
    // Re-order the main sidebar links live (no reload needed).
    const links = $$('#sidebar .nav-link[href^="/admin/content/"]');
    const byUid = new Map(links.map((a) => [a.getAttribute('href').replace('/admin/content/', ''), a]));
    order.forEach((uid) => {
      const a = byUid.get(uid);
      if (a) a.parentElement.appendChild(a);
    });
  }

  async function persistOrder(group) {
    const uids = $$('.sortable-item', group).map((a) => a.dataset.uid);
    try {
      const res = await api('/admin/builder/order', { method: 'PUT', body: { order: uids } });
      syncSidebar(res.data.map((x) => x.uid));
      toast(res.message || 'Display order saved.', 'success', 1800);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  $$('.nav-sortable').forEach((group) => {
    let dragged = null;
    let dragMoved = false;

    group.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.sortable-item');
      if (!item) return;
      dragged = item;
      dragMoved = false;
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.dataset.uid);
    });

    group.addEventListener('dragover', (e) => {
      if (!dragged) return;
      e.preventDefault();
      const over = e.target.closest('.sortable-item');
      if (!over || over === dragged || over.parentElement !== group) return;
      const rect = over.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      group.insertBefore(dragged, after ? over.nextSibling : over);
      dragMoved = true;
    });

    group.addEventListener('drop', (e) => e.preventDefault());

    group.addEventListener('dragend', () => {
      if (!dragged) return;
      dragged.classList.remove('dragging');
      const changed = dragMoved;
      dragged = null;
      if (changed) persistOrder(group);
    });

    // A completed drag must not also follow the link.
    group.addEventListener('click', (e) => {
      if (dragMoved && e.target.closest('.sortable-item')) { e.preventDefault(); dragMoved = false; }
    }, true);

    // Keyboard accessibility: Alt + ArrowUp / ArrowDown moves the focused type.
    group.addEventListener('keydown', (e) => {
      const item = e.target.closest('.sortable-item');
      if (!item || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'ArrowUp' && item.previousElementSibling) group.insertBefore(item, item.previousElementSibling);
      else if (e.key === 'ArrowDown' && item.nextElementSibling) group.insertBefore(item.nextElementSibling, item);
      else return;
      item.focus();
      persistOrder(group);
    });
  });
})();
