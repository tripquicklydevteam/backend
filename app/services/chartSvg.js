/**
 * Small server-side chart kit for admin pages (Front desk dashboards).
 * Returns HTML strings: an inline SVG + legend + a "Show as table" view, so every chart
 * works without a chart library, under the CSP, and with screen readers.
 *
 * Design rules (dataviz method):
 *  - categorical colours come from fixed CSS slots (--viz-1 … --viz-6, light + dark, validated),
 *    assigned in order, never cycled; status colours (--viz-good/warn/bad) only for states;
 *  - one y-axis; recessive 1px grid; bars ≤ 24px with a 4px rounded data end; 2px lines;
 *    2px surface gap between stacked segments;
 *  - legend for 2+ series, selective direct labels, text in text colours (never the series colour);
 *  - every mark has a hover / focus tooltip (data-tip, see public/js/viz.js) and the numbers are in a table.
 */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const r1 = (n) => Math.round(n * 10) / 10;
const BASE_W = 640; // drawing width; full-width cards pass { width: 1000 } so text stays its normal size

/** Colour for a series: slot number (1–6) or status name. */
const color = (s) => (s.status ? `var(--viz-${s.status})` : s.neutral ? 'var(--viz-track)' : `var(--viz-${s.slot || 1})`);

/** Clean axis maximum and ticks (0 / nice step …). */
function niceScale(max, ticks = 4, integer = false) {
  if (!(max > 0)) return { max: 1, step: 1, ticks: [0, 1] };
  const raw = integer ? Math.max(1, max / ticks) : max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = (integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((m) => m * mag).find((s) => s >= raw) || raw;
  const top = Math.ceil(max / step) * step;
  const out = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return { max: top, step, ticks: out };
}

/** Compact number for axis ticks: 950 / 1,200 / 12K / 1.2L (lakh) / 1.5Cr. */
export function compact(n, { currency = '' } = {}) {
  const a = Math.abs(n);
  let s;
  if (a >= 1e7) s = `${r1(n / 1e7)}Cr`;
  else if (a >= 1e5) s = `${r1(n / 1e5)}L`;
  else if (a >= 1e4) s = `${r1(n / 1e3)}K`;
  else s = Math.round(n).toLocaleString('en-IN');
  return `${currency}${s}`;
}

/** Path for a vertical bar with a 4px rounded top (square at the baseline). */
function barPath(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${r1(x)},${r1(y + h)}V${r1(y + rr)}Q${r1(x)},${r1(y)} ${r1(x + rr)},${r1(y)}H${r1(x + w - rr)}Q${r1(x + w)},${r1(y)} ${r1(x + w)},${r1(y + rr)}V${r1(y + h)}Z`;
}
/** Horizontal bar with a 4px rounded right end. */
function hbarPath(x, y, w, h, r = 4) {
  if (w <= 0) return '';
  const rr = Math.min(r, h / 2, w);
  return `M${r1(x)},${r1(y)}H${r1(x + w - rr)}Q${r1(x + w)},${r1(y)} ${r1(x + w)},${r1(y + rr)}V${r1(y + h - rr)}Q${r1(x + w)},${r1(y + h)} ${r1(x + w - rr)},${r1(y + h)}H${r1(x)}Z`;
}

function legend(series) {
  if (series.length < 2) return '';
  return `<ul class="viz-legend">${series.map((s) => `<li><span class="viz-key${s.line ? ' is-line' : ''}" style="background:${color(s)}"></span>${esc(s.name)}</li>`).join('')}</ul>`;
}

/** "Show as table" view (accessibility + exact numbers). */
function tableView(head, rows) {
  return `<details class="viz-table"><summary>Show as table</summary><div class="table-wrap"><table class="table table-compact"><thead><tr>${head.map((h, i) => `<th${i ? ' style="text-align:right"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' style="text-align:right" class="nowrap"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}

function frame({ title, sub, body, aria }) {
  return `<figure class="viz" role="group" aria-label="${esc(aria || title)}">${title ? `<figcaption><strong>${esc(title)}</strong>${sub ? `<span>${esc(sub)}</span>` : ''}</figcaption>` : ''}${body}</figure>`;
}

/**
 * Column chart (grouped or stacked).
 * @param {object} o
 * @param {string[]} o.categories   x labels
 * @param {{name, slot?, status?, values:number[]}[]} o.series
 * @param {boolean} [o.stacked]
 * @param {(v:number)=>string} [o.fmt]   tooltip / table format
 * @param {(v:number)=>string} [o.tick]  axis tick format
 * @param {number} [o.max]   fixed axis max (e.g. 100 for %)
 * @param {(i:number)=>string} [o.tipTitle] tooltip heading per category
 * @param {(i:number)=>string} [o.extra] extra tooltip line per category
 * @param {(i:number)=>string} [o.href]  link per category
 * @param {number} [o.highlight] index of a category to label at the top (e.g. today / peak)
 */
export function columns(o) {
  const W = o.width || BASE_W;
  const { categories = [], series = [], stacked = false, fmt = (v) => String(v), tick = (v) => compact(v), height = 200 } = o;
  const n = categories.length;
  if (!n || !series.length) return frame({ title: o.title, sub: o.sub, body: '<p class="viz-empty">No data yet.</p>' });
  const padL = 44; const padR = 8; const padT = 18; const padB = 26;
  const H = height; const plotW = W - padL - padR; const plotH = H - padT - padB;
  const totals = categories.map((_, i) => (stacked ? series.reduce((t, s) => t + (Number(s.values[i]) || 0), 0) : Math.max(...series.map((s) => Number(s.values[i]) || 0))));
  const sc = o.max ? niceScale(o.max) : niceScale(Math.max(...totals), 4, Boolean(o.integer));
  const y = (v) => padT + plotH - (v / sc.max) * plotH;
  const band = plotW / n;
  const groupW = Math.min(stacked ? 24 : 24 * series.length + 2 * (series.length - 1), band * 0.7);
  const barW = stacked ? groupW : Math.max(2, (groupW - 2 * (series.length - 1)) / series.length);
  const every = Math.max(1, Math.ceil(n / 14)); // thin x labels when crowded
  let g = '';
  let labels = '';
  for (const t of sc.ticks) g += `<line class="viz-grid${t === 0 ? ' is-base' : ''}" x1="${padL}" x2="${W - padR}" y1="${r1(y(t))}" y2="${r1(y(t))}"/><text class="viz-tick" x="${padL - 6}" y="${r1(y(t) + 4)}" text-anchor="end">${esc(tick(t))}</text>`;
  categories.forEach((c, i) => {
    const cx = padL + band * i + band / 2;
    const x0 = cx - groupW / 2;
    const tipHead = o.tipTitle ? o.tipTitle(i) : c;
    const lines = series.map((s) => `${s.name}: ${fmt(Number(s.values[i]) || 0)}`);
    if (o.extra) lines.push(o.extra(i));
    const tip = esc([tipHead, ...lines].join('\n'));
    let marks = '';
    if (stacked) {
      let acc = 0;
      const segs = series.map((s) => ({ s, v: Number(s.values[i]) || 0 })).filter((x) => x.v > 0);
      segs.forEach(({ s, v }, k) => {
        const top = y(acc + v); const bottom = y(acc);
        const gap = k ? 2 : 0; // 2px surface gap between segments
        const h = Math.max(0, bottom - top - gap);
        marks += k === segs.length - 1 ? `<path d="${barPath(x0, top, barW, h)}" fill="${color(s)}"/>` : `<rect x="${r1(x0)}" y="${r1(top)}" width="${r1(barW)}" height="${r1(h)}" fill="${color(s)}"/>`;
        acc += v;
      });
    } else {
      series.forEach((s, k) => {
        const v = Number(s.values[i]) || 0;
        const x = x0 + k * (barW + 2);
        if (o.track) marks += `<path d="${barPath(x, y(sc.max), barW, plotH)}" fill="var(--viz-track)"/>`;
        marks += `<path d="${barPath(x, y(v), barW, y(0) - y(v))}" fill="${color(s)}"/>`;
      });
    }
    const label = i % every === 0 ? `<text class="viz-tick" x="${r1(cx)}" y="${H - 8}" text-anchor="middle">${esc(c)}</text>` : '';
    // Value label on the cap; near an edge it is anchored inwards so it never runs into the axis.
    const anchor = cx - padL < 40 ? 'start' : W - padR - cx < 40 ? 'end' : 'middle';
    const lx = anchor === 'start' ? x0 : anchor === 'end' ? x0 + groupW : cx;
    const top = i === o.highlight || (o.labelAll && totals[i] > 0) ? `<text class="viz-value" x="${r1(lx)}" y="${r1(y(totals[i]) - 5)}" text-anchor="${anchor}">${esc(o.valueLabel ? o.valueLabel(i) : fmt(totals[i]))}</text>` : '';
    const hit = `<rect class="viz-hit" x="${r1(padL + band * i)}" y="${padT}" width="${r1(band)}" height="${plotH}" tabindex="0" data-tip="${tip}" aria-label="${tip.replace(/\n/g, ', ')}"/>`;
    labels += top; // drawn last, above every bar and track
    const body = `<g class="viz-col">${marks}${hit}</g>`;
    g += (o.href && o.href(i) ? `<a href="${esc(o.href(i))}">${body}</a>` : body) + label;
  });
  const svg = `<svg class="viz-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || 'Chart')}">${g}<g class="viz-labels" aria-hidden="true">${labels}</g></svg>`;
  const table = tableView([o.categoryName || '', ...series.map((s) => s.name)], categories.map((c, i) => [o.tipTitle ? o.tipTitle(i) : c, ...series.map((s) => fmt(Number(s.values[i]) || 0))]));
  return frame({ title: o.title, sub: o.sub, body: legend(series) + svg + table });
}

/** Line chart (one axis, 2px lines, 8px end dot with surface ring, crosshair tooltips per x). */
export function lines(o) {
  const W = o.width || BASE_W;
  const { categories = [], series = [], fmt = (v) => String(v), tick = (v) => compact(v), height = 200 } = o;
  const n = categories.length;
  if (!n || !series.length) return frame({ title: o.title, sub: o.sub, body: '<p class="viz-empty">No data yet.</p>' });
  const padL = 48; const padR = 12; const padT = 16; const padB = 26;
  const H = height; const plotW = W - padL - padR; const plotH = H - padT - padB;
  const sc = niceScale(Math.max(0, ...series.flatMap((s) => s.values.map(Number))));
  const x = (i) => padL + (n === 1 ? plotW / 2 : (plotW * i) / (n - 1));
  const y = (v) => padT + plotH - (v / sc.max) * plotH;
  let g = '';
  for (const t of sc.ticks) g += `<line class="viz-grid${t === 0 ? ' is-base' : ''}" x1="${padL}" x2="${W - padR}" y1="${r1(y(t))}" y2="${r1(y(t))}"/><text class="viz-tick" x="${padL - 6}" y="${r1(y(t) + 4)}" text-anchor="end">${esc(tick(t))}</text>`;
  const every = Math.max(1, Math.ceil(n / 8));
  categories.forEach((c, i) => { if (i % every === 0 || i === n - 1) g += `<text class="viz-tick" x="${r1(x(i))}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${esc(c)}</text>`; });
  series.forEach((s) => {
    const pts = s.values.map((v, i) => `${r1(x(i))},${r1(y(Number(v) || 0))}`).join(' ');
    if (o.area && series.length === 1) g += `<polygon class="viz-area" points="${r1(x(0))},${r1(y(0))} ${pts} ${r1(x(n - 1))},${r1(y(0))}" fill="${color(s)}"/>`;
    g += `<polyline class="viz-line" points="${pts}" stroke="${color(s)}"/>`;
    const last = Number(s.values[n - 1]) || 0;
    g += `<circle class="viz-dot" cx="${r1(x(n - 1))}" cy="${r1(y(last))}" r="4" fill="${color(s)}"/>`;
  });
  // Hover columns: crosshair + tooltip for all series at that x.
  categories.forEach((c, i) => {
    const w = n === 1 ? plotW : plotW / (n - 1);
    const tip = esc([o.tipTitle ? o.tipTitle(i) : c, ...series.map((s) => `${s.name}: ${fmt(Number(s.values[i]) || 0)}`)].join('\n'));
    g += `<g class="viz-x"><line class="viz-cross" x1="${r1(x(i))}" x2="${r1(x(i))}" y1="${padT}" y2="${padT + plotH}"/>${series.map((s) => `<circle class="viz-dot viz-hover-dot" cx="${r1(x(i))}" cy="${r1(y(Number(s.values[i]) || 0))}" r="4" fill="${color(s)}"/>`).join('')}<rect class="viz-hit" x="${r1(x(i) - w / 2)}" y="${padT}" width="${r1(w)}" height="${plotH}" tabindex="0" data-tip="${tip}" aria-label="${tip.replace(/\n/g, ', ')}"/></g>`;
  });
  const svg = `<svg class="viz-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || 'Chart')}">${g}</svg>`;
  const table = tableView([o.categoryName || '', ...series.map((s) => s.name)], categories.map((c, i) => [o.tipTitle ? o.tipTitle(i) : c, ...series.map((s) => fmt(Number(s.values[i]) || 0))]));
  return frame({ title: o.title, sub: o.sub, body: legend(series.map((s) => ({ ...s, line: true }))) + svg + table });
}

/**
 * Donut (part-to-whole, ≤ 6 parts). parts: [{ label, value, slot? | status? | neutral? , href? }]
 * Centre shows the total (or centerValue / centerLabel). Legend lists every part with its count and share.
 */
export function donut(o) {
  const parts = (o.parts || []).filter((p) => Number(p.value) > 0);
  const total = parts.reduce((t, p) => t + Number(p.value), 0);
  const fmt = o.fmt || ((v) => String(v));
  const S = 180; const R = 80; const ir = 56; const c = S / 2;
  if (!total) return frame({ title: o.title, sub: o.sub, body: '<p class="viz-empty">Nothing to show.</p>' });
  let a0 = -Math.PI / 2;
  const gapA = parts.length > 1 ? 2 / R : 0; // ~2px surface gap
  let segs = '';
  for (const p of parts) {
    const frac = Number(p.value) / total;
    const a1 = a0 + frac * Math.PI * 2;
    const s0 = a0 + gapA / 2; const s1 = Math.max(s0 + 0.001, a1 - gapA / 2);
    const large = s1 - s0 > Math.PI ? 1 : 0;
    const pt = (rad, ang) => `${r1(c + rad * Math.cos(ang))},${r1(c + rad * Math.sin(ang))}`;
    const d = parts.length === 1
      ? `M${c - R},${c}A${R},${R} 0 1 1 ${c + R},${c}A${R},${R} 0 1 1 ${c - R},${c}ZM${c - ir},${c}A${ir},${ir} 0 1 0 ${c + ir},${c}A${ir},${ir} 0 1 0 ${c - ir},${c}Z`
      : `M${pt(R, s0)}A${R},${R} 0 ${large} 1 ${pt(R, s1)}L${pt(ir, s1)}A${ir},${ir} 0 ${large} 0 ${pt(ir, s0)}Z`;
    const tip = esc(`${p.label}\n${fmt(Number(p.value))} · ${Math.round(frac * 100)}%`);
    const seg = `<path class="viz-seg" d="${d}" fill="${color(p)}" fill-rule="evenodd" tabindex="0" data-tip="${tip}" aria-label="${tip.replace(/\n/g, ', ')}"/>`;
    segs += p.href ? `<a href="${esc(p.href)}">${seg}</a>` : seg;
    a0 = a1;
  }
  const centre = `<text class="viz-hero" x="${c}" y="${c + 4}" text-anchor="middle">${esc(o.centerValue ?? fmt(total))}</text><text class="viz-tick" x="${c}" y="${c + 22}" text-anchor="middle">${esc(o.centerLabel || 'total')}</text>`;
  const svg = `<svg class="viz-svg viz-donut-svg" viewBox="0 0 ${S} ${S}" role="img" aria-label="${esc(o.title || 'Chart')}">${segs}${centre}</svg>`;
  const leg = `<ul class="viz-legend viz-legend-list">${parts.map((p) => `<li>${p.href ? `<a href="${esc(p.href)}">` : ''}<span class="viz-key" style="background:${color(p)}"></span><span class="viz-legend-label">${esc(p.label)}</span><strong>${esc(fmt(Number(p.value)))}</strong><span class="subtle">${Math.round((Number(p.value) / total) * 100)}%</span>${p.href ? '</a>' : ''}</li>`).join('')}</ul>`;
  const table = tableView(['', o.valueName || 'Value', 'Share'], parts.map((p) => [p.label, fmt(Number(p.value)), `${Math.round((Number(p.value) / total) * 100)}%`]));
  return frame({ title: o.title, sub: o.sub, body: `<div class="viz-donut">${svg}${leg}</div>${table}` });
}

/** Horizontal bars (ranking). rows: [{ label, value, sub?, href? }] — single series, value at the bar tip. */
export function hbars(o) {
  const rows = o.rows || [];
  const fmt = o.fmt || ((v) => String(v));
  if (!rows.length) return frame({ title: o.title, sub: o.sub, body: '<p class="viz-empty">No data yet.</p>' });
  const max = Math.max(...rows.map((r) => Number(r.value) || 0)) || 1;
  const html = rows.map((r) => {
    const pct = Math.max(0, Math.min(100, ((Number(r.value) || 0) / max) * 100));
    const tip = esc([r.label, fmt(Number(r.value) || 0), r.sub].filter(Boolean).join('\n'));
    const inner = `<span class="viz-hbar-label">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><span class="viz-hbar-track"><span class="viz-hbar-fill" style="width:${r1(pct)}%;background:${color(o.series || { slot: o.slot || 1 })}"></span></span><span class="viz-hbar-value">${esc(fmt(Number(r.value) || 0))}</span>`;
    return r.href ? `<a class="viz-hbar" href="${esc(r.href)}" data-tip="${tip}">${inner}</a>` : `<div class="viz-hbar" tabindex="0" data-tip="${tip}">${inner}</div>`;
  }).join('');
  const table = tableView(['', o.valueName || 'Value'], rows.map((r) => [r.label, fmt(Number(r.value) || 0)]));
  return frame({ title: o.title, sub: o.sub, body: `<div class="viz-hbars">${html}</div>${table}` });
}

/** Meter (fill against capacity): severity from the share used — accent, then warning ≥ warnAt, critical ≥ badAt. */
export function meter({ value = 0, max = 0, warnAt = 0.8, badAt = 1 }) {
  if (!max) return '<span class="viz-meter is-open" title="No seat limit"><span style="width:0"></span></span>';
  const f = value / max;
  const state = f >= badAt ? 'bad' : f >= warnAt ? 'warn' : 'ok';
  return `<span class="viz-meter is-${state}" role="meter" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}" title="${value} of ${max}"><span style="width:${r1(Math.min(100, f * 100))}%"></span></span>`;
}

/**
 * Stay / trip timeline (Gantt). Window of `days` days from `start` (YYYY-MM-DD).
 * rows: [{ label, sub?, from, to (exclusive), slot?|status?, tip?, href? }]
 */
export function timeline(o) {
  const { start, days = 14, rows = [] } = o;
  if (!rows.length) return frame({ title: o.title, sub: o.sub, body: '<p class="viz-empty">Nothing in this window.</p>' });
  const dayMs = 86_400_000;
  const t0 = Date.parse(`${start}T00:00:00Z`);
  const idx = (d) => Math.round((Date.parse(`${d}T00:00:00Z`) - t0) / dayMs);
  const TW = o.width || 1000; // full-width card: wider canvas keeps the text at its normal size
  const labelW = 210; const rowH = 28; const padT = 24;
  const plotW = TW - labelW - 8; const colW = plotW / days;
  const H = padT + rows.length * rowH + 6;
  let g = '';
  for (let i = 0; i <= days; i++) {
    const x = labelW + i * colW;
    g += `<line class="viz-grid" x1="${r1(x)}" x2="${r1(x)}" y1="${padT - 4}" y2="${H - 4}"/>`;
    if (i < days) {
      const d = new Date(t0 + i * dayMs);
      const wd = d.toLocaleDateString('en-GB', { weekday: 'narrow', timeZone: 'UTC' });
      g += `<text class="viz-tick${i === 0 ? ' is-today' : ''}" x="${r1(x + colW / 2)}" y="${padT - 8}" text-anchor="middle">${wd} ${d.getUTCDate()}</text>`;
    }
  }
  g += `<rect class="viz-today" x="${labelW}" y="${padT - 4}" width="${r1(colW)}" height="${H - padT}"/>`;
  rows.forEach((r, k) => {
    const y = padT + k * rowH;
    const a = Math.max(0, idx(r.from)); const b = Math.min(days, idx(r.to));
    const clipL = idx(r.from) < 0; const clipR = idx(r.to) > days;
    const label = `<text class="viz-row-label" x="0" y="${y + 17}">${esc(String(r.label).slice(0, 22))}</text>${r.sub ? `<text class="viz-tick" x="${labelW - 8}" y="${y + 17}" text-anchor="end">${esc(String(r.sub).slice(0, 12))}</text>` : ''}`;
    let bar = '';
    if (b > a) {
      const x = labelW + a * colW + 2; const w = (b - a) * colW - 4;
      const tip = esc(r.tip || `${r.label}\n${r.from} → ${r.to}`);
      bar = `<rect class="viz-gantt" x="${r1(x)}" y="${y + 6}" width="${r1(Math.max(4, w))}" height="16" rx="4" fill="${color(r)}" tabindex="0" data-tip="${tip}" aria-label="${tip.replace(/\n/g, ', ')}"/>${clipL ? `<text class="viz-tick" x="${r1(x + 3)}" y="${y + 17}">‹</text>` : ''}${clipR ? `<text class="viz-tick" x="${r1(x + w - 8)}" y="${y + 17}">›</text>` : ''}`;
    }
    const body = `<g>${label}${bar}</g>`;
    g += r.href ? `<a href="${esc(r.href)}">${body}</a>` : body;
  });
  const svg = `<svg class="viz-svg" viewBox="0 0 ${TW} ${H}" role="img" aria-label="${esc(o.title || 'Timeline')}">${g}</svg>`;
  const table = tableView(['', 'From', 'To'], rows.map((r) => [r.label, r.from, r.to]));
  return frame({ title: o.title, sub: o.sub, body: legend(o.legend || []) + svg + table });
}

/** Stat tile with an optional 12-point sparkline. */
export function stat({ label, value, sub = '', href = '', spark = null, state = '' }) {
  let sp = '';
  if (Array.isArray(spark) && spark.length > 1) {
    const max = Math.max(...spark, 1); const w = 88; const h = 24;
    const pts = spark.map((v, i) => `${r1((w * i) / (spark.length - 1))},${r1(h - 2 - ((v || 0) / max) * (h - 4))}`).join(' ');
    sp = `<svg class="viz-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}"/><circle cx="${w}" cy="${r1(h - 2 - ((spark[spark.length - 1] || 0) / max) * (h - 4))}" r="2.5"/></svg>`;
  }
  const inner = `<span class="viz-stat-label">${esc(label)}</span><strong class="viz-stat-value">${esc(value)}</strong>${sub ? `<small class="viz-stat-sub">${esc(sub)}</small>` : ''}${sp}`;
  return href ? `<a class="viz-stat${state ? ` is-${state}` : ''}" href="${esc(href)}">${inner}</a>` : `<div class="viz-stat${state ? ` is-${state}` : ''}">${inner}</div>`;
}

export default { columns, lines, donut, hbars, meter, timeline, stat, compact };
