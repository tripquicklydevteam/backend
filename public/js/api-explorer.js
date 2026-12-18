/**
 * API Explorer (Admin → API Explorer, "Open REST API").
 * Builds a request, sends it through POST /admin/api-explorer/run (the server adds the credentials and
 * masks secrets) and shows the response in a collapsible, syntax-highlighted JSON tree.
 * Large answers stay fast: children are rendered only when a node is opened, long arrays in pages of 200.
 */
(() => {
  const root = document.querySelector('[data-api-explorer]');
  const dataEl = document.getElementById('api-explorer-data');
  if (!root || !dataEl) return;
  const cfg = JSON.parse(dataEl.textContent);
  const $ = (id) => document.getElementById(id);
  const toast = (msg, type) => (window.TQ?.toast ? window.TQ.toast(msg, type) : alert(msg));

  const el = {
    filter: $('apx-filter'), endpoint: $('apx-endpoint'), version: $('apx-version'), auth: $('apx-auth'),
    tokenField: $('apx-token-field'), token: $('apx-token'), method: $('apx-method'), path: $('apx-path'),
    pathHint: $('apx-path-hint'), cart: $('apx-cart'), idem: $('apx-idem'), bodyField: $('apx-body-field'),
    body: $('apx-body'), bodyError: $('apx-body-error'), send: $('apx-send'), meta: $('apx-meta'),
    toolbar: $('apx-toolbar'), out: $('apx-out'), expand: $('apx-expand'), collapse: $('apx-collapse'), copy: $('apx-copy'),
  };
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const ALL_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
  const endpoints = new Map();
  cfg.sections.forEach((s) => s.endpoints.forEach((e) => endpoints.set(e.id, { ...e, section: s.title })));

  // ── form setup ───────────────────────────────────────────────────────────────
  cfg.versions.forEach((v) => el.version.append(new Option(`${v.name}${v.isDefault ? ' (default)' : ''}${v.status === 'deprecated' ? ' · deprecated' : ''}`, v.name)));
  el.version.value = cfg.version;
  Object.entries(cfg.authModes).forEach(([k, label]) => el.auth.append(new Option(label, k)));
  ALL_METHODS.forEach((m) => { const o = new Option(m, m); o.disabled = !cfg.methods.includes(m); el.method.append(o); });

  function renderEndpoints() {
    const q = el.filter.value.trim().toLowerCase();
    const keep = el.endpoint.value;
    el.endpoint.textContent = '';
    for (const s of cfg.sections) {
      const hits = s.endpoints.filter((e) => !q || `${e.method} ${e.template} ${e.title} ${e.id}`.toLowerCase().includes(q));
      if (!hits.length) continue;
      const g = document.createElement('optgroup');
      g.label = s.title;
      hits.forEach((e) => {
        const o = new Option(`${e.method.padEnd(6, ' ')} ${e.template.replace('/api/{version}', '') || '/'} — ${e.title}`, e.id);
        if (!cfg.methods.includes(e.method)) o.disabled = true;
        g.append(o);
      });
      el.endpoint.append(g);
    }
    if (keep) el.endpoint.value = keep;
  }

  const fill = (template) => template.replace('{version}', el.version.value);
  function chooseEndpoint(id) {
    const e = endpoints.get(id);
    if (!e) return;
    el.method.value = e.method;
    el.path.value = fill(e.template);
    el.body.value = e.body ? JSON.stringify(e.body, null, 2) : '';
    syncMethod(); updateHint();
  }

  function syncMethod() {
    el.bodyField.hidden = el.method.value === 'GET';
    el.send.disabled = !cfg.methods.includes(el.method.value);
  }

  // Path placeholders (:plural, :key …): name them, and offer the content types for :plural / :singular.
  function updateHint() {
    const holes = (el.path.value.split('?')[0].match(/:[A-Za-z]+/g) || []);
    el.pathHint.textContent = '';
    if (!holes.length) return;
    el.pathHint.append(`Replace ${holes.join(', ')} with real values.`);
    const hole = holes.find((x) => x === ':plural' || x === ':singular');
    if (!hole) return;
    const kind = hole === ':plural' ? 'collectionType' : 'singleType';
    const list = h('div', 'apx-chips');
    cfg.content.filter((c) => c.kind === kind).forEach((c) => {
      const b = h('button', 'apx-chip', c.name);
      b.type = 'button'; b.title = c.label;
      b.addEventListener('click', () => { el.path.value = el.path.value.replace(hole, c.name); updateHint(); el.path.focus(); });
      list.append(b);
    });
    if (list.childElementCount) el.pathHint.append(list);
  }

  el.filter.addEventListener('input', renderEndpoints);
  el.endpoint.addEventListener('change', () => chooseEndpoint(el.endpoint.value));
  el.endpoint.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); el.path.focus(); } });
  el.version.addEventListener('change', () => { el.path.value = el.path.value.replace(/^\/api\/[^/?]+/, `/api/${el.version.value}`); });
  el.auth.addEventListener('change', () => { el.tokenField.hidden = el.auth.value !== 'custom'; });
  el.method.addEventListener('change', syncMethod);
  el.path.addEventListener('input', updateHint);
  root.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); send(); } });
  el.send.addEventListener('click', send);

  // ── send ─────────────────────────────────────────────────────────────────────
  let last = null; // { json?, text?, headers }
  async function send() {
    const method = el.method.value;
    const path = el.path.value.trim();
    el.bodyError.hidden = true;
    if (!cfg.methods.includes(method)) return toast('Your role may only send GET requests.', 'error');
    if (method !== 'GET' && el.body.value.trim()) {
      try { JSON.parse(el.body.value); } catch (err) { el.bodyError.textContent = `Not valid JSON: ${err.message}`; el.bodyError.hidden = false; el.body.focus(); return; }
    }
    if (method !== 'GET' && !confirm(`Send ${method} ${path}?\n\nThis is a real request: it can create, change or delete live data.`)) return;
    el.send.disabled = true;
    el.send.classList.add('is-loading');
    el.meta.textContent = 'Sending…';
    try {
      const r = await fetch('/admin/api-explorer/run', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-csrf-token': cfg.csrf },
        body: JSON.stringify({ method, path, body: el.body.value, auth: el.auth.value, token: el.token.value, cartToken: el.cart.value, idempotencyKey: el.idem.value }),
      });
      const payload = await r.json().catch(() => null);
      if (!r.ok || !payload?.data) {
        // The explorer itself refused (validation, permission, rate limit): show its error in the viewer.
        showResult({ status: r.status, statusText: 'Explorer', ok: false, durationMs: null, size: null, headers: {}, kind: 'json', json: payload || { error: { status: r.status, message: 'No answer.' } }, explorerError: true });
        const msg = payload?.error?.message;
        if (msg) toast(msg, 'error');
        return;
      }
      showResult(payload.data);
    } catch {
      showResult({ status: 0, statusText: 'Network', ok: false, headers: {}, kind: 'json', json: { error: { message: 'The admin server could not be reached. Check your connection.' } }, explorerError: true });
    } finally {
      el.send.classList.remove('is-loading');
      syncMethod();
    }
  }

  // ── response ─────────────────────────────────────────────────────────────────
  const fmtBytes = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
  const statusClass = (s) => (s >= 200 && s < 300 ? 'badge-success' : s >= 300 && s < 400 ? 'badge-info' : s >= 400 && s < 500 ? 'badge-warning' : 'badge-danger');
  let view = 'tree';

  function showResult(res) {
    last = res;
    el.meta.textContent = '';
    const badge = h('span', `badge plain ${statusClass(res.status)}`, `${res.status || '—'} ${res.statusText || ''}`.trim());
    el.meta.append(badge);
    if (res.explorerError) el.meta.append(h('span', 'subtle', 'not sent to the API'));
    if (res.durationMs != null) el.meta.append(h('span', 'subtle', `${res.durationMs} ms`));
    if (res.size != null) el.meta.append(h('span', 'subtle', fmtBytes(res.size)));
    if (res.request) el.meta.append(h('span', 'subtle apx-meta-req', `${res.request.method} ${res.request.path}`));
    el.toolbar.hidden = false;
    const isJson = res.kind === 'json';
    el.expand.hidden = el.collapse.hidden = !isJson;
    el.copy.disabled = !(isJson || res.kind === 'text');
    setView(isJson ? view : view === 'headers' ? 'headers' : 'raw');
  }

  function setView(v) {
    view = v;
    el.toolbar.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    el.out.textContent = '';
    const res = last;
    if (!res) return;
    if (res.note) el.out.append(h('div', 'alert alert-warning apx-note', res.note));
    if (v === 'headers') return el.out.append(headersTable(res.headers || {}));
    if (res.kind === 'json') {
      if (v === 'raw') return el.out.append(h('pre', 'apx-raw', JSON.stringify(res.json, null, 2)));
      const tree = h('div', 'jv');
      tree.append(node(res.json, null, 0, true));
      el.out.append(tree);
      return;
    }
    if (res.kind === 'text') return el.out.append(h('pre', 'apx-raw', res.text));
    el.out.append(h('div', 'empty', res.kind === 'empty' ? 'The response has no body.' : res.note ? '' : 'Nothing to show.'));
  }
  el.toolbar.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

  function headersTable(headers) {
    const entries = Object.entries(headers);
    if (!entries.length) return h('div', 'empty', 'No headers to show.');
    const t = h('table', 'table apx-headers');
    const tb = h('tbody');
    entries.forEach(([k, v]) => { const tr = h('tr'); tr.append(h('th', null, k), h('td', null, v)); tb.append(tr); });
    t.append(tb);
    return t;
  }

  // ── JSON tree ────────────────────────────────────────────────────────────────
  const PAGE = 200; // array items / object keys rendered per "show more"
  const LONG = 300; // characters before a string is cut
  const values = new WeakMap(); // node element → { value, rendered }

  function keyEl(key) {
    if (key === null) return null;
    return typeof key === 'number' ? h('span', 'jv-index', String(key)) : h('span', 'jv-key', JSON.stringify(key));
  }

  function primitive(v) {
    if (v === null) return h('span', 'jv-null', 'null');
    if (typeof v === 'boolean') return h('span', 'jv-bool', String(v));
    if (typeof v === 'number') return h('span', 'jv-num', String(v));
    const s = JSON.stringify(v);
    const span = h('span', 'jv-str', s.length > LONG ? `${s.slice(0, LONG)}…"` : s);
    if (s.length > LONG) {
      const more = h('button', 'jv-more', `+${(s.length - LONG).toLocaleString()} chars`);
      more.type = 'button';
      more.addEventListener('click', () => { span.textContent = s; more.remove(); });
      const wrap = h('span');
      wrap.append(span, ' ', more);
      return wrap;
    }
    return span;
  }

  function node(value, key, depth, last = true) {
    const isObj = value !== null && typeof value === 'object';
    const row = h('div', 'jv-row');
    if (!isObj) {
      const k = keyEl(key);
      if (k) row.append(k, h('span', 'jv-punct', ': '));
      row.append(primitive(value));
      if (!last) row.append(h('span', 'jv-punct', ','));
      return row;
    }
    const isArr = Array.isArray(value);
    const count = isArr ? value.length : Object.keys(value).length;
    const wrap = h('div', 'jv-node');
    const head = h('div', 'jv-row');
    const toggle = h('button', 'jv-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Expand');
    const k = keyEl(key);
    head.append(toggle);
    if (k) head.append(k, h('span', 'jv-punct', ': '));
    head.append(h('span', 'jv-punct', isArr ? '[' : '{'));
    const summary = h('span', 'jv-summary', count ? `${count} ${isArr ? (count === 1 ? 'item' : 'items') : (count === 1 ? 'key' : 'keys')}` : '');
    const closeInline = h('span', 'jv-punct', `${isArr ? ']' : '}'}${last ? '' : ','}`);
    head.append(summary, closeInline);
    const body = h('div', 'jv-children');
    body.hidden = true;
    const close = h('div', 'jv-row jv-close', `${isArr ? ']' : '}'}${last ? '' : ','}`);
    close.hidden = true;
    wrap.append(head, body, close);
    values.set(wrap, { value, rendered: 0, isArr, keys: isArr ? null : Object.keys(value), depth });
    if (!count) { toggle.disabled = true; toggle.classList.add('jv-empty'); }
    toggle.addEventListener('click', () => setOpen(wrap, toggle.getAttribute('aria-expanded') !== 'true'));
    summary.addEventListener('click', () => setOpen(wrap, true));
    if (count && (depth === 0 || (depth < 2 && count <= 100))) setOpen(wrap, true);
    return wrap;
  }

  function renderMore(wrap) {
    const st = values.get(wrap);
    const body = wrap.children[1];
    body.querySelector(':scope > .jv-page')?.remove();
    const total = st.isArr ? st.value.length : st.keys.length;
    const end = Math.min(total, st.rendered + PAGE);
    const frag = document.createDocumentFragment();
    for (let i = st.rendered; i < end; i += 1) {
      const key = st.isArr ? i : st.keys[i];
      frag.append(node(st.value[key], key, st.depth + 1, i === total - 1));
    }
    st.rendered = end;
    body.append(frag);
    if (end < total) {
      const more = h('button', 'jv-page', `Show ${Math.min(PAGE, total - end)} more (${(total - end).toLocaleString()} left)`);
      more.type = 'button';
      more.addEventListener('click', () => renderMore(wrap));
      body.append(more);
    }
  }

  function setOpen(wrap, open) {
    const st = values.get(wrap);
    if (!st) return;
    const [head, body, close] = wrap.children;
    const toggle = head.querySelector('.jv-toggle');
    if (toggle.disabled) return;
    if (open && !st.rendered) renderMore(wrap);
    body.hidden = !open;
    close.hidden = !open;
    head.querySelector('.jv-summary').hidden = open;
    head.lastElementChild.hidden = open; // inline closing bracket
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Collapse' : 'Expand');
  }

  // Expand all: breadth-first with a budget, so a huge answer cannot freeze the page.
  el.expand.addEventListener('click', () => {
    let budget = 3000;
    let queue = [...el.out.querySelectorAll('.jv > .jv-node')];
    while (queue.length && budget > 0) {
      const next = [];
      for (const w of queue) {
        if (budget-- <= 0) break;
        setOpen(w, true);
        next.push(...w.children[1].querySelectorAll(':scope > .jv-node'));
      }
      queue = next;
    }
    if (budget <= 0) toast('Large response: opened the first 3,000 levels. Open deeper nodes one by one.', 'info');
  });
  el.collapse.addEventListener('click', () => {
    el.out.querySelectorAll('.jv-node').forEach((w) => setOpen(w, false));
    const top = el.out.querySelector('.jv > .jv-node');
    if (top) setOpen(top, true);
  });

  el.copy.addEventListener('click', async () => {
    if (!last) return;
    const text = last.kind === 'json' ? JSON.stringify(last.json, null, 2) : last.text || '';
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = h('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast('JSON copied to the clipboard.', 'success');
  });

  // ── start ────────────────────────────────────────────────────────────────────
  renderEndpoints();
  const p = cfg.prefill || {};
  if (p.endpoint && endpoints.has(p.endpoint)) { el.endpoint.value = p.endpoint; chooseEndpoint(p.endpoint); }
  else if (p.path) { el.path.value = p.path; if (p.method && cfg.methods.includes(p.method)) el.method.value = p.method; }
  else el.path.value = `/api/${el.version.value}`;
  syncMethod(); updateHint();
})();
