/**
 * Tiny, safe template language for Email and SMS templates (admin-edited):
 *   {{order.number}}            value (HTML-escaped in emails)
 *   {{order.total|money}}       ₹40,000      · |date (26 Nov 2026) · |upper · |lower · |first (first word)
 *   {{customer.name|default:"Guest"}}
 * No code runs: only dotted paths into the event's data and the filters above.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TAG = /\{\{\s*([a-zA-Z_][\w.]*)\s*((?:\|\s*[a-z]+(?::"[^"]*")?\s*)*)\}\}/g;

export function lookup(data, path) {
  let v = data;
  for (const k of String(path).split('.')) { if (v === null || v === undefined || typeof v !== 'object') return undefined; if (!Object.prototype.hasOwnProperty.call(v, k)) return undefined; v = v[k]; }
  return v;
}

const FILTERS = {
  money: (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? v : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`),
  date: (v) => { if (!v) return v; const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T00:00:00Z`) : new Date(v); return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? 'UTC' : undefined }); },
  upper: (v) => (v == null ? v : String(v).toUpperCase()),
  lower: (v) => (v == null ? v : String(v).toLowerCase()),
  first: (v) => (v == null ? v : String(v).trim().split(/\s+/)[0]),
  default: (v, arg) => (v === undefined || v === null || v === '' ? arg : v),
};

/** Render `tpl` with `data`. html: escape values. Returns { text, missing: [paths] } */
export function render(tpl, data, { html = false } = {}) {
  const missing = new Set();
  const text = String(tpl ?? '').replace(TAG, (_, path, filters) => {
    let v = lookup(data, path);
    for (const f of String(filters || '').split('|').map((x) => x.trim()).filter(Boolean)) {
      const m = /^([a-z]+)(?::"([^"]*)")?$/.exec(f);
      if (m && FILTERS[m[1]]) v = FILTERS[m[1]](v, m[2]);
    }
    if (v === undefined || v === null) { missing.add(path); return ''; }
    if (typeof v === 'object') v = Array.isArray(v) ? v.join(', ') : '';
    return html ? esc(v) : String(v);
  });
  return { text, missing: [...missing] };
}

/** Placeholders used in a template (for the editor's checks). */
export function placeholders(tpl) {
  return [...new Set([...String(tpl ?? '').matchAll(TAG)].map((m) => m[1]))];
}

/** Flatten sample data to "path → example" rows for the variables list. */
export function flatten(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj || {})) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) flatten(v, p, out);
    else out.push({ path: p, example: v instanceof Date ? v.toISOString() : v });
  }
  return out;
}

export default { render, placeholders, flatten, lookup };
