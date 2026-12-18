/* ═══════════════════════════════════════════════════════════════════════════
   Entry editor — renders a form for any dynamic schema (incl. components,
   media, relations, rich text) and saves JSON to the Content Manager.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { api, toast, errorLines, $, $$, tz } = window.TQ;
  const D = JSON.parse($('#editor-data').textContent);
  const { schema, entry, components, endpoints, canEdit } = D;
  const ICONS = D.icons || {};
  /** Admin-chosen icon ("i:<name>", "fa:<style>:<name>" or emoji) → safe HTML. */
  const iconHtml = (value, fallback = 'blocks') => {
    const v = String(value || '');
    const fa = /^fa:(solid|regular|brands):([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(v);
    const EMOJI = D.emoji || {};
    const em = (n) => `<span class="icon icon-emoji" aria-hidden="true">${EMOJI[n] || EMOJI[fallback] || '📄'}</span>`;
    if (fa) return em(fa[2]); // every icon shows as an emoji
    const name = v.startsWith('i:') ? v.slice(2) : !v ? fallback : null;
    if (name && (ICONS[name] || EMOJI[name])) return em(name);
    return `<span class="emoji-icon">${v.replace(/[<>&"']/g, '')}</span>`;
  };
  // Remember where each field is defined (content type or component) — used by "+ Add new value".
  const tagOwner = (attrs, owner) => Object.values(attrs || {}).forEach((a) => { if (a && typeof a === 'object') Object.defineProperty(a, '__owner', { value: owner, enumerable: false, configurable: true }); });
  tagOwner(schema.attributes, null);
  Object.entries(components || {}).forEach(([uid, c]) => tagOwner(c.attributes, uid));
  const host = $('#editor-fields');
  const saveBar = $('#save-bar');

  // ── tiny DOM helper ─────────────────────────────────────────────────────────
  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }

  const slugify = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180);
  const pad = (n) => String(n).padStart(2, '0');
  // Date-time fields are shown and entered in the app time zone (APP_TIMEZONE).
  const toLocalInput = (iso) => tz.toInput(iso);
  const labelOf = (o) => (o ? o.title || o.name || o.label || [o.firstname, o.lastname].filter(Boolean).join(' ') || o.username || o.email || `#${o.id}` : '');
  const humanize = (n) => n.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

  // ── change bus + dirty tracking ─────────────────────────────────────────────
  const listeners = new Map();
  const on = (path, fn) => listeners.set(path, [...(listeners.get(path) || []), fn]);
  let dirty = false;
  function changed(path) {
    if (!dirty) { dirty = true; saveBar?.classList.add('is-dirty'); }
    (listeners.get(path) || []).forEach((fn) => fn());
  }
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ── initial values ──────────────────────────────────────────────────────────
  function initValue(attr, v, isNew) {
    if ((v === undefined || v === null) && isNew && attr.default !== undefined) v = attr.default;
    switch (attr.type) {
      case 'json': return v === null || v === undefined ? '' : JSON.stringify(v, null, 2);
      case 'datetime': return toLocalInput(v);
      case 'date': return v ? String(v).slice(0, 10) : '';
      case 'daterange': return { start: v && v.start ? String(v.start).slice(0, 10) : '', end: v && v.end ? String(v.end).slice(0, 10) : '' };
      case 'enumeration': return attr.multiple ? (Array.isArray(v) ? [...v] : []) : v === null || v === undefined ? '' : v;
      case 'boolean': return Boolean(v);
      case 'daterange': {
        const start = v?.start || '';
        const end = v?.end || '';
        if (!start && !end) return null;
        if (!start || !end) { errors[path] = 'Pick both a start and an end date.'; return undefined; }
        if (end < start) { errors[path] = 'End date must be on or after the start date.'; return undefined; }
        return { start, end };
      }
      case 'enumeration':
        if (attr.multiple) return Array.isArray(v) ? v : [];
        return v === '' ? null : v;
      case 'media': return attr.multiple ? (Array.isArray(v) ? v.filter(Boolean) : []) : v || null;
      case 'relation': return ['oneToMany', 'manyToMany'].includes(attr.relation) ? (Array.isArray(v) ? v.map((o) => ({ id: o.id, label: labelOf(o) })) : []) : v && v.id ? { id: v.id, label: labelOf(v) } : null;
      case 'component': {
        const comp = components[attr.component];
        if (!comp) return attr.repeatable ? [] : null;
        if (attr.repeatable) return (Array.isArray(v) ? v : []).map((item) => initValues(comp.attributes, item, isNew));
        return v ? initValues(comp.attributes, v, isNew) : null;
      }
      case 'dynamiczone':
        return (Array.isArray(v) ? v : [])
          .filter((item) => item && components[item.__component])
          .map((item) => ({ __component: item.__component, ...initValues(components[item.__component].attributes, item, isNew) }));
      default: return v === null || v === undefined ? '' : v;
    }
  }
  function initValues(attributes, source, isNew) {
    const out = {};
    for (const [name, attr] of Object.entries(attributes)) out[name] = initValue(attr, source ? source[name] : undefined, isNew);
    return out;
  }
  // A new entry starts with the server's defaults (e.g. Author = you); an existing one with its own values.
  const values = initValues(schema.attributes, entry || D.defaults || {}, !entry);

  // ── Collapsed blocks ───────────────────────────────────────────────────────
  // On page load the blocks of a saved entry start collapsed: repeatable items and dynamic-zone blocks, at any depth.
  // A single (non-repeatable) component of the entry itself — e.g. Package data, SEO — stays open, so its fields
  // can be edited at once. Blocks added or duplicated afterwards open expanded.
  const collapsedItems = new WeakSet();
  function collapseAll(attributes, obj, depth = 0) {
    for (const [name, attr] of Object.entries(attributes || {})) {
      const v = obj?.[name];
      if (!v) continue;
      if (attr.type === 'component' && components[attr.component]) {
        const list = attr.repeatable ? (Array.isArray(v) ? v : []) : [v];
        const keepOpen = !attr.repeatable && depth === 0;
        list.forEach((item) => { if (item && typeof item === 'object') { if (!keepOpen) collapsedItems.add(item); collapseAll(components[attr.component].attributes, item, depth + 1); } });
      } else if (attr.type === 'dynamiczone' && Array.isArray(v)) {
        v.forEach((item) => { if (item && components[item.__component]) { collapsedItems.add(item); collapseAll(components[item.__component].attributes, item, depth + 1); } });
      }
    }
  }
  if (entry) collapseAll(schema.attributes, values);
  /** Wire a .component-item element to its value object (click head = toggle). */
  function collapsible(el, item) {
    el._tqItem = item;
    if (collapsedItems.has(item)) el.classList.add('collapsed');
    const head = el.querySelector(':scope > .component-item-head');
    head?.setAttribute('aria-expanded', String(!collapsedItems.has(item)));
    head?.addEventListener('click', (e) => {
      if (e.target.closest('button, a, input, select, textarea')) return;
      setCollapsed(el, !el.classList.contains('collapsed'));
    });
    return el;
  }
  function setCollapsed(el, collapse) {
    el.classList.toggle('collapsed', collapse);
    el.querySelector(':scope > .component-item-head')?.setAttribute('aria-expanded', String(!collapse));
    if (el._tqItem) { if (collapse) collapsedItems.add(el._tqItem); else collapsedItems.delete(el._tqItem); }
  }
  /** Open every collapsed block that contains `node` (e.g. a field with an error). */
  function revealPath(node) {
    let el = node?.closest('.component-item.collapsed');
    while (el) { setCollapsed(el, false); el = el.parentElement?.closest('.component-item.collapsed'); }
  }

  // ── serialisation ───────────────────────────────────────────────────────────
  function serializeValue(attr, v, path, errors) {
    switch (attr.type) {
      case 'json': {
        if (String(v).trim() === '') return null;
        try { return JSON.parse(v); } catch { errors[path] = 'Invalid JSON.'; return undefined; }
      }
      case 'datetime': { if (!v) return null; const d = tz.fromInput(v) || new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); }
      case 'integer': case 'biginteger': case 'decimal': case 'float': return v === '' || v === null ? null : Number(v);
      case 'boolean': return Boolean(v);
      case 'media': return attr.multiple ? (v || []).map((m) => m.id) : v ? v.id : null;
      case 'relation': return ['oneToMany', 'manyToMany'].includes(attr.relation) ? (v || []).map((o) => o.id) : v ? v.id : null;
      case 'component': {
        const comp = components[attr.component];
        if (attr.repeatable) return (v || []).map((item, i) => serializeAll(comp.attributes, item, `${path}[${i}]`, errors));
        return v ? serializeAll(comp.attributes, v, path, errors) : null;
      }
      case 'dynamiczone':
        return (v || []).map((item, i) => ({ __component: item.__component, ...serializeAll(components[item.__component].attributes, item, `${path}[${i}]`, errors) }));
      default: return v === '' ? null : v;
    }
  }
  function serializeAll(attributes, obj, prefix, errors) {
    const out = {};
    for (const [name, attr] of Object.entries(attributes)) {
      if (attr.readOnly) continue; // computed by the server (a system key is sent back unchanged)
      const path = prefix ? `${prefix}.${name}` : name;
      const v = serializeValue(attr, obj[name], path, errors);
      if (v !== undefined) out[name] = v;
    }
    return out;
  }

  // ── field wrappers ──────────────────────────────────────────────────────────
  function wrap(name, attr, path, control, extra) {
    return h('div', { class: 'field', dataset: { path } },
      h('label', { class: 'label' }, humanize(name), attr.required ? h('span', { class: 'req', text: '*' }) : null, h('span', { class: 'type-tag', text: attr.type === 'relation' ? attr.relation : attr.type })),
      control,
      attr.description ? h('span', { class: 'hint', text: attr.description }) : null,
      extra || null,
      h('span', { class: 'field-error', hidden: true }));
  }

  /** Read-only (system-computed) field: shown as a value, never sent back. */
  function readOnlyField(name, attr, obj, path) {
    const v = obj[name];
    const shown = v === null || v === undefined || v === '' ? 'Set automatically when you save' : Array.isArray(v) ? v.join(', ') : String(v);
    return h('div', { class: 'field is-readonly', dataset: { path } },
      h('label', { class: 'label' }, humanize(name), h('span', { class: 'type-tag', text: 'auto' })),
      h('div', { class: `readonly-value${v ? '' : ' is-empty'}`, text: shown }),
      attr.description ? h('span', { class: 'hint', text: attr.description }) : null,
      h('span', { class: 'field-error', hidden: true }));
  }

  // ── individual controls ─────────────────────────────────────────────────────
  function inputControl(attr, obj, name, path, type = 'text') {
    const el = h('input', { class: 'input', type, value: obj[name] ?? '', placeholder: attr.placeholder || null, maxlength: attr.maxLength || null, disabled: !canEdit, step: type === 'number' ? (['integer', 'biginteger'].includes(attr.type) ? '1' : 'any') : (type === 'time' ? '1' : null), min: attr.min ?? null, max: attr.max ?? null });
    el.addEventListener('input', () => { obj[name] = el.value; changed(path); });
    return el;
  }

  function uidControl(attr, obj, name, path) {
    let touched = Boolean(obj[name]);
    const input = h('input', { class: 'input mono', value: obj[name] || '', disabled: !canEdit, placeholder: 'auto-generated' });
    input.addEventListener('input', () => { touched = true; obj[name] = slugify(input.value) + (input.value.endsWith('-') ? '-' : ''); input.value = obj[name]; changed(path); });
    input.addEventListener('blur', () => { obj[name] = slugify(input.value); input.value = obj[name]; });
    const regen = h('button', { type: 'button', class: 'btn', disabled: !canEdit || !attr.targetField, title: 'Regenerate from ' + (attr.targetField || '—'), onclick: () => { obj[name] = slugify(obj[attr.targetField]); input.value = obj[name]; touched = false; changed(path); } }, '↻');
    if (attr.targetField) on(attr.targetField, () => { if (!touched) { obj[name] = slugify(obj[attr.targetField]); input.value = obj[name]; } });
    return h('div', { class: 'input-group' }, input, regen);
  }

  function textareaControl(attr, obj, name, path, mono = false) {
    const el = h('textarea', { class: `textarea${mono ? ' mono' : ''}`, rows: mono ? 8 : 4, disabled: !canEdit, placeholder: attr.placeholder || null, maxlength: attr.maxLength || null });
    el.value = obj[name] ?? '';
    el.addEventListener('input', () => { obj[name] = el.value; changed(path); });
    if (attr.type === 'json') {
      el.addEventListener('blur', () => {
        const box = el.closest('.field');
        try { if (el.value.trim()) el.value = JSON.stringify(JSON.parse(el.value), null, 2); setError(box, null); } catch { setError(box, 'Invalid JSON.'); }
      });
    }
    return el;
  }

  function richTextControl(attr, obj, name, path) {
    if (attr.format === 'markdown') return textareaControl(attr, obj, name, path, true);
    const body = h('div', { class: 'rte-body', contenteditable: canEdit ? 'true' : 'false', 'data-placeholder': 'Start writing…', role: 'textbox', 'aria-multiline': 'true' });
    body.innerHTML = obj[name] || '';
    const source = h('textarea', { class: 'textarea rte-source', hidden: true });
    const sync = () => { obj[name] = body.innerHTML === '<br>' ? '' : body.innerHTML; changed(path); };
    body.addEventListener('input', sync);
    const cmd = (c, v = null) => { body.focus(); document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand(c, false, v); sync(); };
    body.addEventListener('focus', () => { try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* old browsers */ } });
    const btn = (label, title, fn) => h('button', { type: 'button', title, onmousedown: (e) => e.preventDefault(), onclick: fn, disabled: !canEdit }, label);
    const toolbar = h('div', { class: 'rte-toolbar' },
      btn('B', 'Bold', () => cmd('bold')), btn('I', 'Italic', () => cmd('italic')), btn('U', 'Underline', () => cmd('underline')), btn('S', 'Strikethrough', () => cmd('strikeThrough')),
      h('span', { class: 'sep' }),
      btn('H2', 'Heading 2', () => cmd('formatBlock', '<h2>')), btn('H3', 'Heading 3', () => cmd('formatBlock', '<h3>')), btn('¶', 'Paragraph', () => cmd('formatBlock', '<p>')),
      h('span', { class: 'sep' }),
      btn('• List', 'Bulleted list', () => cmd('insertUnorderedList')), btn('1. List', 'Numbered list', () => cmd('insertOrderedList')), btn('❝', 'Quote', () => cmd('formatBlock', '<blockquote>')),
      h('span', { class: 'sep' }),
      btn('Link', 'Insert link', () => { const url = window.prompt('Link URL (https://…)'); if (url && /^(https?:|mailto:|tel:|\/)/i.test(url)) cmd('createLink', url); }),
      btn('Image', 'Insert image from media library', async () => {
        const picked = await window.TQMediaPicker?.open({ multiple: false, allowedTypes: ['images'] });
        if (picked && picked[0]) cmd('insertHTML', `<img src="${picked[0].url}" alt="${(picked[0].alternativeText || picked[0].name || '').replace(/"/g, '&quot;')}">`);
      }),
      btn('Clear', 'Clear formatting', () => cmd('removeFormat')),
      h('span', { class: 'sep' }),
      btn('</>', 'Toggle HTML source', () => {
        if (source.hidden) { source.value = body.innerHTML; source.hidden = false; body.hidden = true; }
        else { body.innerHTML = source.value; source.hidden = true; body.hidden = false; sync(); }
      }));
    source.addEventListener('input', () => { obj[name] = source.value; changed(path); });
    return h('div', { class: 'rte' }, toolbar, body, source);
  }

  function booleanControl(attr, obj, name, path) {
    const cb = h('input', { type: 'checkbox', disabled: !canEdit });
    cb.checked = Boolean(obj[name]);
    const txt = h('span', { text: cb.checked ? 'True' : 'False' });
    cb.addEventListener('change', () => { obj[name] = cb.checked; txt.textContent = cb.checked ? 'True' : 'False'; changed(path); });
    return h('label', { class: 'switch' }, cb, h('span', { class: 'track' }), txt);
  }

  /** Date range → two date inputs + length hint. */
  function dateRangeControl(attr, obj, name, path) {
    if (!obj[name] || typeof obj[name] !== 'object') obj[name] = { start: '', end: '' };
    const start = h('input', { class: 'input', type: 'date', value: obj[name].start || '', disabled: !canEdit, 'aria-label': 'Start date' });
    const end = h('input', { class: 'input', type: 'date', value: obj[name].end || '', disabled: !canEdit, 'aria-label': 'End date' });
    const info = h('span', { class: 'hint' });
    const sync = () => {
      end.min = start.value || '';
      const s = start.value ? new Date(start.value) : null;
      const e = end.value ? new Date(end.value) : null;
      if (s && e && e >= s) {
        const nights = Math.round((e - s) / 86_400_000);
        info.textContent = `${nights + 1} day${nights ? 's' : ''} · ${nights} night${nights === 1 ? '' : 's'}`;
      } else info.textContent = s && e ? 'End date is before the start date.' : '';
    };
    const update = () => { obj[name] = { start: start.value, end: end.value }; sync(); changed(path); };
    start.addEventListener('input', () => { if (end.value && start.value && end.value < start.value) end.value = start.value; update(); });
    end.addEventListener('input', update);
    sync();
    return h('div', {}, h('div', { class: 'date-range' }, start, h('span', { class: 'subtle', text: '→' }), end), info);
  }

  /**
   * "+ Add new value" for an enumeration field: saves the value to the field (content type or
   * component) and calls onAdded(value). Hidden when the field doesn't allow it or the user can't edit.
   */
  function enumAdder(attr, name, onAdded) {
    if (!canEdit || attr.allowNewValues === false || !endpoints.enumValues) return null;
    const input = h('input', { class: 'input', type: 'text', maxlength: '100', placeholder: 'New value', 'aria-label': `New value for ${humanize(name)}` });
    const addBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, 'Add');
    const cancel = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, 'Cancel');
    const msg = h('span', { class: 'field-error', hidden: true });
    const form = h('div', { class: 'enum-adder-form', hidden: true }, input, addBtn, cancel, msg);
    const open = h('button', { type: 'button', class: 'btn btn-sm btn-ghost enum-adder-open' }, '+ Add new value');
    const close = () => { form.hidden = true; open.hidden = false; input.value = ''; msg.hidden = true; };
    open.addEventListener('click', () => { form.hidden = false; open.hidden = true; input.focus(); });
    cancel.addEventListener('click', close);
    const submit = async () => {
      const value = input.value.replace(/\s+/g, ' ').trim();
      if (!value) { msg.textContent = 'Type a value first.'; msg.hidden = false; input.focus(); return; }
      addBtn.disabled = true;
      addBtn.classList.add('is-loading');
      try {
        const res = await api(endpoints.enumValues, { method: 'POST', body: { field: name, component: attr.__owner || null, value } });
        attr.enum.splice(0, attr.enum.length, ...res.data.enum); // shared by every copy of this field
        toast(res.data.added ? `“${res.data.value}” added to ${humanize(name)}` : `“${res.data.value}” already exists — selected it`, 'success', 2200);
        close();
        onAdded(res.data.value);
      } catch (err) {
        msg.textContent = err.message;
        msg.hidden = false;
      } finally {
        addBtn.disabled = false;
        addBtn.classList.remove('is-loading');
      }
    };
    addBtn.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    return h('div', { class: 'enum-adder' }, open, form);
  }

  /** Redraw functions of every dropdown of one enumeration field on the page (a component can be used several times). */
  const enumRedraws = new WeakMap();
  let enumSeq = 0;

  /**
   * Enumeration → searchable dropdown. Single select = one choice (radio list); multiple select = checkbox list
   * with select-all / clear and min / max — same behaviour as before, now with search and a compact dropdown.
   */
  function enumDropdown(attr, obj, name, path) {
    const multi = Boolean(attr.multiple);
    if (multi && !Array.isArray(obj[name])) obj[name] = [];
    const uidName = `enum-${(enumSeq += 1)}`;
    const trigger = h('button', { type: 'button', class: 'enum-dd-trigger', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', disabled: !canEdit });
    const search = h('input', { class: 'input enum-dd-search', type: 'search', placeholder: 'Search…', autocomplete: 'off', 'aria-label': `Search ${humanize(name)}` });
    const listEl = h('div', { class: 'enum-dd-list', role: 'listbox', 'aria-label': humanize(name), 'aria-multiselectable': multi ? 'true' : 'false' });
    const counter = h('span', { class: 'subtle' });
    const selected = () => (multi ? obj[name] : obj[name] ? [obj[name]] : []);
    const setValue = (v) => {
      if (multi) obj[name] = attr.enum.filter((x) => v.includes(x)); // keep schema order
      else obj[name] = v;
      changed(path);
      drawTrigger();
      drawList();
    };
    const foot = multi ? h('div', { class: 'enum-dd-foot' }, counter, h('span', { class: 'spacer' }),
      canEdit ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => setValue(attr.enum.filter((x) => match(x)).slice(0, attr.max ?? attr.enum.length)) }, 'Select all') : null,
      canEdit ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => setValue([]) }, 'Clear') : null) : null;
    const panel = h('div', { class: 'enum-dd-panel', hidden: true }, search, listEl, foot);
    const wrap = h('div', { class: `enum-dd${multi ? ' is-multi' : ''}` }, trigger, panel);
    const match = (v) => !search.value.trim() || v.toLowerCase().includes(search.value.trim().toLowerCase());

    function drawTrigger() {
      const sel = selected();
      trigger.replaceChildren();
      if (!sel.length) trigger.append(h('span', { class: 'enum-dd-placeholder', text: multi ? 'Choose values…' : '— Choose —' }));
      else if (!multi) trigger.append(h('span', { class: 'enum-dd-value', text: sel[0] }));
      else {
        sel.slice(0, 4).forEach((v) => trigger.append(h('span', { class: 'chip chip-sm', text: v })));
        if (sel.length > 4) trigger.append(h('span', { class: 'subtle', text: `+${sel.length - 4} more` }));
      }
      trigger.append(h('span', { class: 'enum-dd-caret', 'aria-hidden': 'true', text: '▾' }));
    }
    function drawList() {
      const sel = selected();
      const n = sel.length;
      const full = multi && attr.max !== undefined && n >= attr.max;
      const rows = attr.enum.filter(match);
      listEl.replaceChildren();
      if (!multi && !search.value.trim()) {
        const none = h('input', { type: 'radio', name: uidName, value: '', disabled: !canEdit });
        none.checked = !obj[name];
        none.addEventListener('change', () => { setValue(''); close(); });
        listEl.append(h('label', { class: 'enum-dd-opt subtle', role: 'option' }, none, h('span', { text: '— None —' })));
      }
      rows.forEach((v) => {
        const inp = h('input', { type: multi ? 'checkbox' : 'radio', name: uidName, value: v, disabled: !canEdit || (full && !sel.includes(v)) });
        inp.checked = sel.includes(v);
        inp.addEventListener('change', () => {
          if (multi) setValue(inp.checked ? [...sel, v] : sel.filter((x) => x !== v));
          else { setValue(v); close(); }
        });
        listEl.append(h('label', { class: `enum-dd-opt${inp.checked ? ' is-on' : ''}`, role: 'option', 'aria-selected': inp.checked ? 'true' : 'false' }, inp, h('span', { text: v })));
      });
      if (!rows.length) listEl.append(h('div', { class: 'enum-dd-empty subtle', text: attr.enum.length ? 'No matching value' : 'No values yet' }));
      if (multi) counter.textContent = `${n} of ${attr.enum.length} selected${attr.min !== undefined ? ` · min ${attr.min}` : ''}${attr.max !== undefined ? ` · max ${attr.max}` : ''}`;
    }
    const onDoc = (e) => { if (!wrap.contains(e.target)) close(); };
    function open() {
      if (!canEdit || !panel.hidden) return;
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      wrap.classList.add('is-open');
      search.value = '';
      drawList();
      search.focus();
      document.addEventListener('mousedown', onDoc);
    }
    function close() {
      if (panel.hidden) return;
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      wrap.classList.remove('is-open');
      document.removeEventListener('mousedown', onDoc);
    }
    trigger.addEventListener('click', () => (panel.hidden ? open() : close()));
    trigger.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); open(); } });
    search.addEventListener('input', drawList);
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); close(); trigger.focus(); return; }
      if (panel.hidden || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      const inputs = [...listEl.querySelectorAll('input:not(:disabled)')];
      if (!inputs.length) return;
      e.preventDefault();
      const i = inputs.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? inputs[Math.min(inputs.length - 1, i + 1)] : i <= 0 ? search : inputs[i - 1];
      next.focus();
    });
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = listEl.querySelector('input[value]:not([value=""]):not(:disabled)');
      if (first) { first.checked = multi ? !first.checked : true; first.dispatchEvent(new Event('change')); }
    });
    if (!enumRedraws.has(attr)) enumRedraws.set(attr, new Set());
    const redraw = () => { drawTrigger(); if (!panel.hidden) drawList(); };
    enumRedraws.get(attr).add(redraw);
    wrap.redraw = redraw;
    drawTrigger();
    return wrap;
  }

  function enumControl(attr, obj, name, path) {
    const dd = enumDropdown(attr, obj, name, path);
    const adder = enumAdder(attr, name, (value) => {
      if (attr.multiple) {
        const list = Array.isArray(obj[name]) ? obj[name] : [];
        if (!list.includes(value) && (attr.max === undefined || list.length < attr.max)) obj[name] = attr.enum.filter((x) => [...list, value].includes(x));
      } else obj[name] = value;
      changed(path);
      // Every dropdown of this field on the page gets the new value.
      for (const fn of enumRedraws.get(attr) || []) fn();
    });
    return adder ? h('div', { class: 'enum-field' }, dd, adder) : dd;
  }


  function mediaControl(attr, obj, name, path) {
    const box = h('div', { class: 'media-field' });
    const draw = () => {
      box.innerHTML = '';
      const list = attr.multiple ? obj[name] || [] : obj[name] ? [obj[name]] : [];
      list.forEach((m, i) => {
        const thumb = h('div', { class: 'media-thumb', title: m.name, style: m.thumbnailUrl ? `background-image:url('${m.thumbnailUrl}')` : null },
          m.thumbnailUrl ? null : (m.kind === 'video' ? '🎬' : m.kind === 'pdf' ? '📄' : '📎'),
          h('span', { class: 'label', text: m.name }),
          canEdit ? h('button', { type: 'button', class: 'rm', 'aria-label': 'Remove', onclick: () => { if (attr.multiple) obj[name].splice(i, 1); else obj[name] = null; changed(path); draw(); } }, '✕') : null);
        box.append(thumb);
      });
      if (canEdit && (attr.multiple || !list.length)) {
        box.append(h('button', { type: 'button', class: 'media-add', onclick: async () => {
          const picked = await window.TQMediaPicker?.open({ multiple: Boolean(attr.multiple), allowedTypes: attr.allowedTypes, selected: attr.multiple ? obj[name] : [] });
          if (!picked) return;
          obj[name] = attr.multiple ? picked : picked[0] || null;
          changed(path);
          draw();
        } }, attr.multiple ? '＋ Add files' : '＋ Select file'));
      }
    };
    draw();
    return box;
  }

  /**
   * Relation → WordPress-style box (like Categories in a post): a scrollable checkbox list of every entry with search,
   * and "All" / "Selected" tabs. Single relations (one-to-one / many-to-one) use the same box with one choice.
   */
  function relationControl(attr, obj, name, path) {
    const multi = ['oneToMany', 'manyToMany'].includes(attr.relation);
    const group = `rel-${name}-${(enumSeq += 1)}`;
    const selected = () => (multi ? obj[name] || [] : obj[name] ? [obj[name]] : []);
    const isOn = (id) => selected().some((x) => x.id === id);
    let tab = 'all';
    let options = [];
    let total = 0;
    let timer = null;
    let loading = false;
    const tabAll = h('button', { type: 'button', class: 'rel-tab is-active' }, 'All');
    const tabSel = h('button', { type: 'button', class: 'rel-tab' });
    const search = h('input', { class: 'input rel-search', type: 'search', placeholder: 'Search…', autocomplete: 'off', 'aria-label': `Search ${humanize(name)}` });
    const listEl = h('div', { class: 'rel-list', role: multi ? 'group' : 'radiogroup', 'aria-label': humanize(name) });
    const info = h('div', { class: 'rel-info subtle' });
    const clearBtn = canEdit ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, multi ? 'Clear all' : 'Clear') : null;
    const box = h('div', { class: 'rel-box' }, h('div', { class: 'rel-tabs' }, tabAll, tabSel, h('span', { class: 'spacer' }), clearBtn), search, listEl, info);

    const set = (o, on) => {
      if (multi) {
        const cur = selected().filter((x) => x.id !== o.id);
        obj[name] = on ? [...cur, { id: o.id, label: o.label }] : cur;
      } else obj[name] = on ? { id: o.id, label: o.label } : null;
      changed(path);
      draw();
    };
    function row(o) {
      const inp = h('input', { type: multi ? 'checkbox' : 'radio', name: group, value: String(o.id), disabled: !canEdit });
      inp.checked = isOn(o.id);
      inp.addEventListener('change', () => set(o, inp.checked));
      return h('label', { class: `rel-opt${inp.checked ? ' is-on' : ''}` }, inp, h('span', { class: 'rel-label', text: o.label || `#${o.id}` }), o.sub ? h('small', { class: 'subtle', text: o.sub }) : null);
    }
    function draw() {
      const sel = selected();
      tabSel.textContent = `Selected (${sel.length})`;
      tabAll.classList.toggle('is-active', tab === 'all');
      tabSel.classList.toggle('is-active', tab === 'selected');
      search.hidden = tab === 'selected';
      listEl.replaceChildren();
      if (tab === 'selected') {
        sel.forEach((o) => listEl.append(row(o)));
        if (!sel.length) listEl.append(h('div', { class: 'rel-empty subtle', text: 'Nothing selected yet.' }));
        info.textContent = '';
        return;
      }
      // Selected entries first (also those not in the loaded page), then the rest A→Z.
      const q = search.value.trim().toLowerCase();
      const ids = new Set(options.map((o) => o.id));
      const extra = q ? [] : sel.filter((o) => !ids.has(o.id));
      const ordered = [...extra, ...options.filter((o) => isOn(o.id)), ...options.filter((o) => !isOn(o.id))];
      ordered.forEach((o) => listEl.append(row(o)));
      if (!ordered.length) listEl.append(h('div', { class: 'rel-empty subtle', text: loading ? 'Loading…' : q ? 'No matches' : 'No entries yet' }));
      info.textContent = total > options.length ? `Showing ${options.length} of ${total} — search to find others.` : '';
    }
    async function load() {
      loading = true;
      try {
        const res = await api(`${endpoints.relationOptions}?field=${encodeURIComponent(name)}&q=${encodeURIComponent(search.value.trim())}&limit=200&sort=label`);
        options = res.data;
        total = res.meta?.total ?? res.data.length;
      } catch (err) { toast(err.message, 'error'); }
      loading = false;
      draw();
    }
    tabAll.addEventListener('click', () => { tab = 'all'; draw(); });
    tabSel.addEventListener('click', () => { tab = 'selected'; draw(); });
    clearBtn?.addEventListener('click', () => { obj[name] = multi ? [] : null; changed(path); draw(); });
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 200); });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
    draw();
    load();
    return box;
  }



  // ── Item order (dynamic zone / repeatable component) ────────────────────────
  // Same rules as app/services/itemOrder.js: attr.sortBy = { field, dir } → automatic; absent → manual.
  const SORTABLE = new Set(['string', 'text', 'email', 'uid', 'integer', 'biginteger', 'decimal', 'float', 'date', 'datetime', 'time', 'boolean', 'enumeration']);
  const NUMERIC = new Set(['integer', 'biginteger', 'decimal', 'float']);
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const autoOrder = (attr) => Boolean(attr.sortBy?.field);
  function orderKey(item, attr) {
    const field = attr.sortBy.field;
    if (field === '__component') { const i = (attr.components || []).indexOf(item?.__component); return { n: true, v: i === -1 ? null : i }; }
    const fa = components[attr.type === 'dynamiczone' ? item?.__component : attr.component]?.attributes?.[field];
    if (!fa || !SORTABLE.has(fa.type) || (fa.type === 'enumeration' && fa.multiple)) return { n: true, v: null };
    const v = item?.[field];
    if (v === null || v === undefined || v === '') return { n: true, v: null };
    if (NUMERIC.has(fa.type)) { const x = Number(v); return { n: true, v: Number.isFinite(x) ? x : null }; }
    if (fa.type === 'boolean') return { n: true, v: v === true || v === 'true' || v === 1 ? 1 : 0 };
    if (fa.type === 'enumeration') { const i = (fa.enum || []).indexOf(v); return i === -1 ? { n: false, v: String(v) } : { n: true, v: i }; }
    return { n: false, v: String(v) };
  }
  /** Sort `items` in place by the automatic order. Returns true when the order changed. */
  function applyAutoOrder(items, attr) {
    if (!autoOrder(attr) || items.length < 2) return false;
    const desc = attr.sortBy.dir === 'desc';
    const sorted = items.map((item, i) => ({ item, i, k: orderKey(item, attr) })).sort((a, b) => {
      const ae = a.k.v === null; const be = b.k.v === null;
      if (ae || be) return ae === be ? a.i - b.i : ae ? 1 : -1;
      let c = a.k.n && b.k.n ? a.k.v - b.k.v : collator.compare(String(a.k.v), String(b.k.v));
      if (desc) c = -c;
      return c || a.i - b.i;
    });
    if (sorted.every((x, i) => x.i === i)) return false;
    items.splice(0, items.length, ...sorted.map((x) => x.item));
    return true;
  }
  /**
   * Ordering tools for one list: drag handle + position box + ↑ ↓ (manual),
   * or a notice and automatic re-sorting when the editor leaves a field (automatic).
   */
  function orderTools(box, items, attr, path, redraw, label) {
    const auto = autoOrder(attr);
    const move = (from, to) => {
      to = Math.max(0, Math.min(items.length - 1, to));
      if (from === to) return;
      items.splice(to, 0, items.splice(from, 1)[0]);
      changed(path); redraw(); flashItem(box, to);
    };
    const sortName = () => {
      const f = attr.sortBy.field;
      return f === '__component' ? 'component type' : humanize(f);
    };
    if (auto && !box._tqAutoSort) {
      box._tqAutoSort = true;
      // Re-sort after the editor finishes with a field (not on every key, so the item doesn't jump while typing).
      box.addEventListener('focusout', (e) => {
        if (box.contains(e.relatedTarget)) { const a = e.target.closest('.component-item'); const b = e.relatedTarget.closest('.component-item'); if (a === b) return; }
        setTimeout(() => { if (applyAutoOrder(items, attr)) { changed(path); redraw(); } }, 0);
      });
    }
    if (canEdit && !auto && !box._tqDrag) {
      box._tqDrag = true;
      let from = null;
      const itemsEls = () => [...box.querySelectorAll(':scope > .component-item')];
      const clear = () => box.querySelectorAll(':scope > .drop-before, :scope > .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
      box.addEventListener('dragstart', (e) => {
        const el = e.target.closest?.('.component-item');
        if (!el || el.parentElement !== box || !el.draggable) return; // nested lists handle their own drags
        e.stopPropagation();
        from = itemsEls().indexOf(el);
        el.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(from));
      });
      box.addEventListener('dragend', (e) => {
        const el = e.target.closest?.('.component-item');
        if (el) { el.classList.remove('is-dragging'); el.draggable = false; }
        from = null; clear();
      });
      // The item of THIS list under the pointer (also when hovering over a nested list inside it).
      const target = (e) => { let el = e.target.closest?.('.component-item'); while (el && el.parentElement !== box) el = el.parentElement?.closest('.component-item'); return el || null; };
      box.addEventListener('dragover', (e) => {
        const el = target(e); if (from === null || !el) return;
        e.preventDefault(); e.stopPropagation();
        const after = e.clientY > el.getBoundingClientRect().top + el.offsetHeight / 2;
        clear(); el.classList.add(after ? 'drop-after' : 'drop-before');
      });
      box.addEventListener('drop', (e) => {
        const el = target(e); if (from === null || !el) return;
        e.preventDefault(); e.stopPropagation();
        let to = itemsEls().indexOf(el);
        if (e.clientY > el.getBoundingClientRect().top + el.offsetHeight / 2) to += 1;
        if (to > from) to -= 1;
        const f = from; from = null; clear();
        move(f, to);
      });
    }
    return {
      auto,
      /** Notice above the list in automatic mode. */
      notice: () => (auto ? h('div', { class: 'order-note', text: `Sorted automatically by ${sortName()} (${attr.sortBy.dir === 'desc' ? 'descending' : 'ascending'}). The order updates when you leave a field; empty values go last.` }) : null),
      /** Head controls for item i (manual mode). */
      tools: (i) => {
        if (!canEdit || auto) return [];
        const pos = h('input', {
          type: 'number', class: 'input ci-pos', min: '1', max: String(items.length), value: String(i + 1), inputmode: 'numeric',
          title: 'Position — type a number to move this item', 'aria-label': `Position of ${label(i)} (1 to ${items.length})`,
          onchange: (e) => { const v = parseInt(e.target.value, 10); if (Number.isInteger(v)) move(i, v - 1); else e.target.value = String(i + 1); },
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
        });
        return [
          pos,
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: 'Move up', 'aria-label': `Move ${label(i)} up`, disabled: i === 0, onclick: () => move(i, i - 1) }, '↑'),
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: 'Move down', 'aria-label': `Move ${label(i)} down`, disabled: i === items.length - 1, onclick: () => move(i, i + 1) }, '↓'),
        ];
      },
      /** Drag handle: makes the item draggable only while the handle is held (inputs stay selectable). */
      handle: (el) => {
        if (!canEdit || auto) return null;
        const hd = h('span', { class: 'drag-handle', title: 'Drag to reorder', 'aria-hidden': 'true', text: '⠿' });
        hd.addEventListener('mousedown', () => { el.draggable = true; });
        hd.addEventListener('touchstart', () => { el.draggable = true; }, { passive: true });
        el.addEventListener('mouseup', () => { el.draggable = false; });
        return hd;
      },
    };
  }

  function componentControl(attr, obj, name, path) {
    const comp = components[attr.component];
    if (!comp) return h('div', { class: 'alert alert-error', text: `Component ${attr.component} is missing.` });
    const box = h('div', { class: 'component-box' });
    const firstText = Object.entries(comp.attributes).find(([, a]) => ['string', 'text', 'enumeration', 'integer'].includes(a.type));

    const itemTitle = (item, i) => (firstText && item[firstText[0]] ? String(item[firstText[0]]) : `${comp.displayName} ${attr.repeatable ? `#${i + 1}` : ''}`);

    const draw = () => {
      box.innerHTML = '';
      if (attr.repeatable) {
        const items = obj[name] || (obj[name] = []);
        if (applyAutoOrder(items, attr)) changed(path);
        const ord = orderTools(box, items, attr, path, draw, (i) => itemTitle(items[i], i));
        const note = ord.notice(); if (note) box.append(note);
        const sequenceRules = Object.entries(comp.attributes).filter(([, a]) => a.afterPrevious && ['date', 'datetime'].includes(a.type));
        items.forEach((item, i) => {
          const itemPath = `${path}[${i}]`;
          const titleEl = h('span', { class: 'ci-title', text: itemTitle(item, i) });
          const body = h('div', { class: 'component-item-body' }, renderFields(comp.attributes, item, itemPath));
          const el = h('div', { class: 'component-item' });
          el.append(
            h('div', { class: 'component-item-head', role: 'button', tabindex: '0' },
              ord.handle(el), h('span', { text: '▾', class: 'subtle ci-caret' }), titleEl,
              canEdit ? h('span', { class: 'btn-group' },
                ...ord.tools(i),
                h('button', {
                  type: 'button', class: 'btn btn-sm btn-ghost',
                  title: attr.max !== undefined && items.length >= attr.max ? `Limit reached — maximum ${attr.max}` : 'Duplicate (copies every field)',
                  disabled: attr.max !== undefined && items.length >= attr.max,
                  onclick: () => {
                    if (attr.max !== undefined && items.length >= attr.max) return;
                    items.splice(i + 1, 0, clearSystemKeys(comp.attributes, cloneValues(item)));
                    changed(path); draw(); flashItem(box, i + 1);
                    toast(`${comp.displayName} duplicated`, 'success', 1600);
                  },
                }, '⧉'),
                h('button', { type: 'button', class: 'btn btn-sm btn-danger-ghost', title: 'Remove', onclick: () => { if (window.confirm('Remove this item?')) { items.splice(i, 1); changed(path); draw(); } } }, '✕')) : null),
            body);
          if (firstText) on(`${itemPath}.${firstText[0]}`, () => { titleEl.textContent = itemTitle(item, i); });
          box.append(collapsible(el, item));
          // "After the previous item's <field>": the picker can't go earlier than the row above allows.
          if (i > 0) {
            for (const [fname, fattr] of sequenceRules) {
              const input = el.querySelector(`[data-path="${CSS.escape(`${itemPath}.${fname}`)}"] input`);
              if (!input) continue;
              const prevItem = items[i - 1];
              const sync = () => {
                const v = prevItem?.[fattr.afterPrevious];
                const min = v ? (fattr.type === 'date' ? dayAfter(String(v).slice(0, 10)) : v) : '';
                if (min) input.min = min; else input.removeAttribute('min');
              };
              on(`${path}[${i - 1}].${fattr.afterPrevious}`, sync);
              sync();
            }
          }
        });
        if (canEdit) {
          const full = attr.max !== undefined && items.length >= attr.max;
          box.append(h('div', { class: 'component-add' }, h('button', {
            type: 'button', class: `btn btn-sm btn-block${full ? ' is-limit' : ''}`, disabled: full, title: full ? `Maximum of ${attr.max} reached` : null,
            onclick: () => {
              if (attr.max !== undefined && items.length >= attr.max) return;
              const fresh = initValues(comp.attributes, {}, true);
              // Pre-fill "after previous" dates: e.g. new start_date = day after the last row's end_date.
              const last = items[items.length - 1];
              for (const [fname, fattr] of sequenceRules) {
                const v = last?.[fattr.afterPrevious];
                if (v && !fresh[fname] && fattr.type === 'date') fresh[fname] = dayAfter(String(v).slice(0, 10));
              }
              items.push(fresh); changed(path); draw();
            },
          }, full ? `Limit reached — maximum ${attr.max} ${comp.displayName} item${attr.max === 1 ? '' : 's'}` : `＋ Add ${comp.displayName}${attr.max !== undefined ? ` (${items.length}/${attr.max})` : ''}`)));
        }
        if (!items.length && !canEdit) box.append(h('div', { class: 'component-add subtle', text: 'No items.' }));
      } else if (obj[name]) {
        box.append(collapsible(h('div', { class: 'component-item' },
          h('div', { class: 'component-item-head', role: 'button', tabindex: '0' }, h('span', { text: '▾', class: 'subtle ci-caret' }), h('span', { class: 'ci-title', text: comp.displayName }),
            canEdit && !attr.required ? h('button', { type: 'button', class: 'btn btn-sm btn-danger-ghost', onclick: () => { obj[name] = null; changed(path); draw(); } }, 'Remove') : null),
          h('div', { class: 'component-item-body' }, renderFields(comp.attributes, obj[name], path))), obj[name]));
      } else {
        box.append(h('div', { class: 'component-add' }, canEdit ? h('button', { type: 'button', class: 'btn btn-sm btn-block', onclick: () => { obj[name] = initValues(comp.attributes, {}, true); changed(path); draw(); } }, `＋ Add ${comp.displayName}`) : h('span', { class: 'subtle', text: 'Not set.' })));
      }
    };
    draw();
    return box;
  }

  /** "YYYY-MM-DD" + 1 day. */
  function dayAfter(v) {
    const d = new Date(`${v}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return '';
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  /** Deep copy of a block's values (nested components, dynamic zones, media, enum lists…). */
  const cloneValues = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  /** A copy is a new item: system keys (e.g. room id) are cleared, also in nested components. */
  function clearSystemKeys(attributes, v) {
    if (!v || typeof v !== 'object') return v;
    for (const [name, attr] of Object.entries(attributes || {})) {
      if (attr.systemKey) v[name] = null;
      else if (attr.type === 'component' && components[attr.component]) {
        const sub = components[attr.component].attributes;
        if (Array.isArray(v[name])) v[name].forEach((x) => clearSystemKeys(sub, x)); else clearSystemKeys(sub, v[name]);
      }
    }
    return v;
  }
  /** Highlight + scroll to a freshly duplicated block. */
  function flashItem(box, index) {
    const el = box.querySelectorAll(':scope > .component-item')[index];
    if (!el) return;
    el.classList.remove('collapsed');
    el.classList.add('just-added');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => el.classList.remove('just-added'), 1700);
  }

  /** Dynamic zone (Strapi 5 style): an ordered list of mixed components. */
  function dynamicZoneControl(attr, obj, name, path) {
    const allowed = (attr.components || []).filter((uid) => components[uid]);
    const box = h('div', { class: 'component-box dz' });
    if (!Array.isArray(obj[name])) obj[name] = [];
    const items = obj[name];
    // Limits from the Content-Type Builder: zone total (attr.max) + per-component "Max uses" (attr.limits).
    const maxOf = (uid) => attr.limits?.[uid]?.max;
    const countOf = (uid) => items.filter((it) => it.__component === uid).length;
    const zoneFull = () => attr.max !== undefined && items.length >= attr.max;
    const compFull = (uid) => maxOf(uid) !== undefined && countOf(uid) >= maxOf(uid);
    const canAdd = (uid) => !zoneFull() && !compFull(uid);
    const hasLimits = attr.max !== undefined || allowed.some((uid) => maxOf(uid) !== undefined);
    const usageBar = () => {
      if (!hasLimits) return null;
      const chips = allowed.filter((uid) => maxOf(uid) !== undefined).map((uid) => {
        const n = countOf(uid); const m = maxOf(uid);
        return h('span', { class: `dz-usage-chip${n >= m ? ' is-full' : ''}${n > m ? ' is-over' : ''}`, title: `${components[uid].displayName}: used ${n} of max ${m}` }, `${components[uid].displayName} ${n}/${m}`);
      });
      if (attr.max !== undefined) chips.push(h('span', { class: `dz-usage-chip is-total${items.length >= attr.max ? ' is-full' : ''}${items.length > attr.max ? ' is-over' : ''}` }, `Total ${items.length}/${attr.max}`));
      return h('div', { class: 'dz-usage', 'aria-live': 'polite' }, ...chips);
    };

    const titleFor = (item, comp) => {
      const first = Object.entries(comp.attributes).find(([, a]) => ['string', 'text', 'enumeration'].includes(a.type));
      return first && item[first[0]] ? String(item[first[0]]) : comp.displayName;
    };

    const picker = () => {
      // Shown in the order the admin set in the Content-Type Builder (not grouped, so that order is kept).
      const list = allowed.map((uid) => components[uid]);
      const panel = h('div', { class: 'dz-picker' },
        h('div', { class: 'row', style: 'margin-bottom:8px' }, h('strong', { text: 'Pick one component' }), h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => panel.remove() }, 'Close')),
        ...[list].map(() => h('div', {},
          h('div', { class: 'type-picker' }, ...list.map((c) => {
            const full = !canAdd(c.uid);
            const m = maxOf(c.uid);
            const info = `${c.category ? `${c.category} · ` : ''}${Object.keys(c.attributes).length} fields${m !== undefined ? ` · ${countOf(c.uid)}/${m} used` : ''}`;
            return h('button', {
              type: 'button', class: `type-option${full ? ' is-maxed' : ''}`, disabled: full,
              title: compFull(c.uid) ? `${c.displayName} can be used at most ${m} time${m === 1 ? '' : 's'}` : zoneFull() ? `Maximum of ${attr.max} components reached` : null,
              onclick: () => {
                if (!canAdd(c.uid)) return;
                items.push({ __component: c.uid, ...initValues(c.attributes, {}, true) });
                changed(path);
                draw();
                box.querySelector('.component-item:last-of-type')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              },
            }, h('span', { class: 'ftype', html: iconHtml(c.icon) }), h('span', {}, h('strong', { text: c.displayName }), h('span', { text: compFull(c.uid) ? `Limit reached · ${countOf(c.uid)}/${m}` : info })));
          })))));
      return panel;
    };

    function draw() {
      box.innerHTML = '';
      const usage = usageBar();
      if (usage) box.append(usage);
      if (applyAutoOrder(items, attr)) changed(path);
      const ord = orderTools(box, items, attr, path, draw, (i) => { const c = components[items[i]?.__component]; return c ? titleFor(items[i], c) : `item ${i + 1}`; });
      const note = ord.notice(); if (note) box.append(note);
      items.forEach((item, i) => {
        const comp = components[item.__component];
        const itemPath = `${path}[${i}]`;
        const titleEl = h('span', { class: 'ci-title', text: titleFor(item, comp) });
        const el = h('div', { class: 'component-item', dataset: { path: itemPath } });
        el.append(
          h('div', { class: 'component-item-head', role: 'button', tabindex: '0' },
            ord.handle(el),
            h('span', { class: 'subtle ci-caret', text: '▾' }),
            h('span', { class: 'badge badge-primary plain', text: comp.displayName }),
            titleEl,
            canEdit ? h('span', { class: 'btn-group' },
              ...ord.tools(i),
              h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: canAdd(item.__component) ? 'Duplicate (copies every field)' : 'Limit reached — cannot duplicate', disabled: !canAdd(item.__component), onclick: () => { if (!canAdd(item.__component)) return; items.splice(i + 1, 0, cloneValues(item)); changed(path); draw(); flashItem(box, i + 1); toast(`${comp.displayName} duplicated with all its fields`, 'success', 1600); } }, '⧉'),
              h('button', { type: 'button', class: 'btn btn-sm btn-danger-ghost', title: 'Remove', onclick: () => { if (window.confirm(`Remove this ${comp.displayName}?`)) { items.splice(i, 1); changed(path); draw(); } } }, '✕')) : null),
          h('div', { class: 'component-item-body' }, renderFields(comp.attributes, item, itemPath)),
          h('span', { class: 'field-error', hidden: true }));
        const first = Object.entries(comp.attributes).find(([, a]) => ['string', 'text', 'enumeration'].includes(a.type));
        if (first) on(`${itemPath}.${first[0]}`, () => { titleEl.textContent = titleFor(item, comp); });
        box.append(collapsible(el, item));
      });
      if (!items.length) box.append(h('div', { class: 'component-add subtle', text: canEdit ? 'No components yet — add the first block below.' : 'Empty.' }));
      if (canEdit) {
        const add = h('div', { class: 'component-add' });
        const anyAddable = allowed.some((uid) => canAdd(uid));
        const reason = zoneFull()
          ? `Limit reached — maximum ${attr.max} component${attr.max === 1 ? '' : 's'}`
          : 'Limit reached — every component has been used its maximum number of times';
        add.append(h('button', {
          type: 'button', class: `btn btn-sm btn-block dz-add${anyAddable ? '' : ' is-limit'}`, disabled: !anyAddable, title: anyAddable ? null : reason,
          onclick: () => {
            const existing = add.querySelector('.dz-picker');
            if (existing) existing.remove(); else add.append(picker());
          },
        }, anyAddable ? `＋ Add a component to ${humanize(name)}` : reason));
        box.append(add);
      }
    }
    draw();
    return box;
  }

  function control(name, attr, obj, path) {
    switch (attr.type) {
      case 'string': return inputControl(attr, obj, name, path);
      case 'email': return inputControl(attr, obj, name, path, 'email');
      case 'uid': return uidControl(attr, obj, name, path);
      case 'text': return textareaControl(attr, obj, name, path);
      case 'json': return textareaControl(attr, obj, name, path, true);
      case 'richtext': return richTextControl(attr, obj, name, path);
      case 'integer': case 'biginteger': case 'decimal': case 'float': return inputControl(attr, obj, name, path, 'number');
      case 'date':
      case 'datetime': {
        const input = inputControl(attr, obj, name, path, attr.type === 'date' ? 'date' : 'datetime-local');
        // Date rules: keep the picker's min / max in sync with the sibling fields.
        const prefix = path.slice(0, path.length - name.length);
        if (attr.afterField) {
          const syncMin = () => { input.min = obj[attr.afterField] || ''; };
          on(`${prefix}${attr.afterField}`, syncMin);
          syncMin();
        }
        if (attr.beforeField) {
          // Strictly before: for dates the latest allowed day is the day before.
          const dayBefore = (v) => { const d = new Date(`${v}T00:00:00Z`); if (Number.isNaN(d.getTime())) return ''; d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
          const syncMax = () => { const v = obj[attr.beforeField]; input.max = v ? (attr.type === 'date' ? dayBefore(String(v).slice(0, 10)) : v) : ''; };
          on(`${prefix}${attr.beforeField}`, syncMax);
          syncMax();
        }
        return input;
      }
      case 'daterange': return dateRangeControl(attr, obj, name, path);
      case 'time': return inputControl(attr, obj, name, path, 'time');
      case 'boolean': return booleanControl(attr, obj, name, path);
      case 'enumeration': return enumControl(attr, obj, name, path);
      case 'media': return mediaControl(attr, obj, name, path);
      case 'relation': return relationControl(attr, obj, name, path);
      case 'component': return componentControl(attr, obj, name, path);
      case 'dynamiczone': return dynamicZoneControl(attr, obj, name, path);
      default: return h('div', { class: 'subtle', text: `Unsupported field type ${attr.type}` });
    }
  }

  function renderFields(attributes, obj, prefix) {
    const frag = document.createDocumentFragment();
    const wideTypes = new Set(['richtext', 'text', 'json', 'component', 'dynamiczone', 'media', 'relation']);
    let grid = null;
    for (const [name, attr] of Object.entries(attributes)) {
      const path = prefix ? `${prefix}.${name}` : name;
      const el = attr.readOnly || attr.systemKey ? readOnlyField(name, attr, obj, path) : wrap(name, attr, path, control(name, attr, obj, path));
      if (wideTypes.has(attr.type)) {
        grid = null;
        frag.append(el);
      } else {
        if (!grid) { grid = h('div', { class: 'grid-2' }); frag.append(grid); }
        grid.append(el);
      }
      if (prefix === '' && (name === 'title' || name === 'name')) on(path, () => { const t = $('#entry-title'); if (t && obj[name]) t.textContent = obj[name]; });
    }
    return frag;
  }

  // ── errors ──────────────────────────────────────────────────────────────────
  function setError(fieldEl, message) {
    if (!fieldEl) return;
    const slot = fieldEl.querySelector(':scope > .field-error');
    fieldEl.classList.toggle('is-invalid', Boolean(message));
    if (slot) { slot.hidden = !message; slot.textContent = message || ''; }
  }
  function clearErrors() { $$('.field.is-invalid', host).forEach((f) => setError(f, null)); }
  function showErrors(errors) {
    let first = null;
    const unmatched = [];
    for (const [path, msg] of Object.entries(errors || {})) {
      const el = host.querySelector(`[data-path="${CSS.escape(path)}"]`);
      if (el) { revealPath(el); setError(el, msg); first ||= el; } else unmatched.push(`${path}: ${msg}`);
    }
    first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (unmatched.length) toast(unmatched.join(' · '), 'error', 7000);
  }

  // ── actions ─────────────────────────────────────────────────────────────────
  async function submit({ publish = false, publishAt = null } = {}) {
    clearErrors();
    const errors = {};
    const data = serializeAll(schema.attributes, values, '', errors);
    if (Object.keys(errors).length) { showErrors(errors); toast('Please fix the highlighted fields.', 'error'); return; }
    const buttons = $$('[data-save],[data-save-publish],[data-unpublish],[data-schedule-confirm]');
    buttons.forEach((b) => b.classList.add('is-loading'));
    try {
      const method = schema.kind === 'collectionType' && entry ? 'PUT' : 'POST';
      const body = { data, publish: publish || Boolean(publishAt) };
      if (publishAt) body.publishAt = publishAt;
      const res = await api(endpoints.save, { method, body });
      dirty = false;
      saveBar?.classList.remove('is-dirty');
      toast(res.message || 'Saved.', 'success');
      setTimeout(() => { window.location.href = res.redirect || window.location.pathname; }, 500);
    } catch (err) {
      if (err.details?.errors) showErrors(err.details.errors);
      toast(err.status === 422 ? err.message : errorLines(err).join(' · '), 'error', 6000);
      buttons.forEach((b) => b.classList.remove('is-loading'));
    }
  }

  async function unpublish(e) {
    const msg = e?.currentTarget?.dataset.unpublishMsg || 'Unpublish this entry? It will disappear from the public API.';
    if (!window.confirm(msg)) return;
    try {
      const res = await api(endpoints.unpublish, { method: 'POST', body: {} });
      toast(res.message || 'Unpublished.', 'success');
      dirty = false;
      setTimeout(() => window.location.reload(), 400);
    } catch (err) { toast(err.message, 'error'); }
  }

  $$('[data-save]').forEach((b) => b.addEventListener('click', () => submit({ publish: false })));
  $$('[data-save-publish]').forEach((b) => b.addEventListener('click', () => submit({ publish: true })));
  $$('[data-unpublish]').forEach((b) => b.addEventListener('click', unpublish));

  // ── Schedule publishing (WordPress-style) ───────────────────────────────────
  const pop = $('#schedule-pop');
  if (pop) {
    const input = $('#schedule-at', pop);
    const errorEl = $('#schedule-error', pop);
    // The picker works in the app time zone (APP_TIMEZONE, e.g. Asia/Kolkata).
    const toLocalInput = (d) => tz.toInput(d);
    /** 09:00 app-zone time, `days` days from today (in the app zone). */
    const dayAt9 = (days) => { const p = tz.parts(new Date()); const noonUtc = new Date(Date.UTC(p.y, p.m - 1, p.d + days, 12)); return tz.fromParts(noonUtc.getUTCFullYear(), noonUtc.getUTCMonth() + 1, noonUtc.getUTCDate(), 9, 0); };
    const quick = {
      '1h': () => { const d = new Date(Date.now() + 3_600_000); d.setSeconds(0, 0); return d; },
      tomorrow: () => dayAt9(1),
      monday: () => { const wd = tz.parts(new Date()).wd; return dayAt9(((8 - wd) % 7) || 7); },
    };
    const describe = () => {
      const d = tz.fromInput(input.value);
      $('#schedule-tz', pop).textContent = d ? `${tz.format(d, { dateStyle: 'full', timeStyle: 'short' })} · ${tz.zone}` : `Times are in ${tz.zone}.`;
    };
    const showError = (m) => { errorEl.hidden = !m; errorEl.textContent = m || ''; input.classList.toggle('invalid', Boolean(m)); };
    const toggles = $$('[data-schedule-toggle]');
    const open = () => {
      const current = entry?.scheduledAt ? new Date(entry.scheduledAt) : null;
      input.value = toLocalInput(current && current > new Date() ? current : quick.tomorrow());
      input.min = toLocalInput(new Date(Date.now() + 60_000));
      showError(null);
      describe();
      pop.hidden = false;
      toggles.forEach((t) => t.setAttribute('aria-expanded', 'true'));
      input.focus();
    };
    const close = () => { pop.hidden = true; toggles.forEach((t) => t.setAttribute('aria-expanded', 'false')); };
    toggles.forEach((t) => t.addEventListener('click', () => (pop.hidden ? open() : close())));
    $$('[data-schedule-close]', pop).forEach((b) => b.addEventListener('click', close));
    $$('[data-schedule-quick]', pop).forEach((b) => b.addEventListener('click', () => { input.value = toLocalInput(quick[b.dataset.scheduleQuick]()); showError(null); describe(); }));
    input.addEventListener('input', () => { showError(null); describe(); });
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    $('[data-schedule-confirm]', pop).addEventListener('click', () => {
      const d = tz.fromInput(input.value);
      if (!d || Number.isNaN(d.getTime())) return showError('Pick a date and time.');
      if (d.getTime() <= Date.now() + 60_000) return showError('Pick a time at least a minute in the future — or use Publish to go live now.');
      close();
      submit({ publish: true, publishAt: d.toISOString() });
    });
  }

  $('#entry-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && canEdit) { e.preventDefault(); submit(); }
  });

  /**
   * "Edit" buttons in boxes on this page (e.g. Hotel → Rooms & booking): data-edit-field="rooms" jumps to that
   * field; data-edit-match="room_id:12" opens the one block of a repeatable component whose room_id is 12.
   * Buttons stay hidden when the field is not on the form or the user cannot edit this entry.
   */
  function jumpTo(field, match) {
    const attr = schema.attributes[field];
    const fieldEl = host.querySelector(`[data-path="${CSS.escape(field)}"]`);
    if (!attr || !fieldEl) return false;
    let target = fieldEl;
    if (match && attr.type === 'component' && attr.repeatable) {
      const [k, ...rest] = String(match).split(':');
      const want = rest.join(':');
      const item = (Array.isArray(values[field]) ? values[field] : []).find((it) => it && String(it[k]) === want);
      const el = item ? [...fieldEl.querySelectorAll('.component-item')].find((x) => x._tqItem === item) : null;
      if (el) { revealPath(el); setCollapsed(el, false); target = el; }
    } else {
      revealPath(fieldEl);
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.remove('is-flash');
    void target.offsetWidth; // restart the highlight
    target.classList.add('is-flash');
    setTimeout(() => target.classList.remove('is-flash'), 1800);
    const usable = ':not([disabled]):not([readonly])';
    const input = target.querySelector(`input[type="text"]${usable}, input:not([type])${usable}`)
      || target.querySelector(`input:not([type="hidden"])${usable}, select:not([disabled]), textarea${usable}`);
    setTimeout(() => input?.focus({ preventScroll: true }), 350);
    return true;
  }
  /**
   * A box on this page saved a field itself (Package data box, Rooms & booking box): it sends the new value with
   *   document.dispatchEvent(new CustomEvent('tq:entry-field', { detail: { field: 'package_data', value } }))
   * and the field is redrawn with it — so the next Save of the form sends the new value, not the old one.
   * Other unsaved changes on the form are kept.
   */
  document.addEventListener('tq:entry-field', (e) => {
    const { field, value } = e.detail || {};
    const attr = schema.attributes[field];
    if (!attr) return;
    values[field] = initValue(attr, value, false);
    const old = host.querySelector(`[data-path="${CSS.escape(field)}"]`);
    if (!old) return;
    const el = attr.readOnly || attr.systemKey ? readOnlyField(field, attr, values, field) : wrap(field, attr, field, control(field, attr, values, field));
    old.replaceWith(el);
    wireEditButtons();
  });

  function wireEditButtons() {
    $$('[data-edit-field]').forEach((btn) => {
      const field = btn.dataset.editField;
      const fieldEl = host.querySelector(`[data-path="${CSS.escape(field)}"]`);
      const editable = canEdit !== false && fieldEl && !fieldEl.classList.contains('is-readonly') && schema.attributes[field];
      btn.hidden = !editable;
      if (editable && !btn._tqWired) {
        btn._tqWired = true;
        btn.addEventListener('click', (e) => { e.preventDefault(); if (!jumpTo(field, btn.dataset.editMatch)) toast('This field is not on the form.', 'error'); });
      }
    });
  }

  host.innerHTML = '';
  if (!Object.keys(schema.attributes).length) {
    host.append(h('div', { class: 'empty' }, h('h3', { text: 'This content type has no fields yet' }), h('p', { text: 'Add fields in the Content-Type Builder.' })));
  } else {
    // Expand / collapse all blocks (shown when the type has components or dynamic zones).
    if (Object.values(schema.attributes).some((a) => ['component', 'dynamiczone'].includes(a.type))) {
      const all = (collapse) => $$('.component-item', host).forEach((el) => setCollapsed(el, collapse));
      host.append(h('div', { class: 'blocks-toolbar' },
        h('span', { class: 'subtle', text: 'Blocks' }),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => all(false) }, '⤢ Expand all'),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => all(true) }, '⤡ Collapse all')));
    }
    host.append(renderFields(schema.attributes, values, ''));
    wireEditButtons();
    // Keyboard: Enter / Space on a block header toggles it.
    host.addEventListener('keydown', (e) => {
      const head = e.target.closest?.('.component-item-head');
      if (!head || e.target !== head || !['Enter', ' '].includes(e.key)) return;
      e.preventDefault();
      const el = head.parentElement;
      setCollapsed(el, !el.classList.contains('collapsed'));
    });
  }
})();
