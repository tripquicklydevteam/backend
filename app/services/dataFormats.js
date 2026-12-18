/**
 * Data formats for Export / Import — no external libraries.
 *
 *   write(format, { title, columns, rows }) → { buffer, mime, ext }
 *       format: csv | xlsx | pdf | json | xml
 *       columns: [{ key, label }]   rows: [{ [key]: value }]
 *   read(buffer, filename) → { format, rows: [{ [header]: value }] }
 *       reads csv | tsv | xlsx | json | xml (PDF is export-only)
 */
import zlib from 'node:zlib';

// ── Minimal XML reader (elements, attributes, text, CDATA, entities) ─────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
/** Streams XML to { onopentag(name, attrs), ontext(text), onclosetag(name) } — like htmlparser2's Parser. */
class Parser {
  constructor(handlers = {}) { this.h = handlers; this.buf = ''; }
  write(s) { this.buf += s; }
  end() {
    const src = this.buf;
    const { onopentag = () => {}, ontext = () => {}, onclosetag = () => {} } = this.h;
    const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/gi;
    let last = 0;
    let m;
    while ((m = re.exec(src))) {
      if (m.index > last) { const t = src.slice(last, m.index); if (t) ontext(decodeXml(t)); }
      last = re.lastIndex;
      if (m[1] !== undefined) { ontext(m[1]); continue; }
      if (m[2]) { onclosetag(m[2]); continue; }
      if (m[3]) {
        const attrs = {};
        const ar = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let a;
        while ((a = ar.exec(m[4] || ''))) attrs[a[1]] = decodeXml(a[2] ?? a[3] ?? a[4] ?? '');
        onopentag(m[3], attrs);
        if (m[5] === '/') onclosetag(m[3]);
      }
    }
    if (last < src.length) { const t = src.slice(last); if (t.trim()) ontext(decodeXml(t)); }
  }
}

export const EXPORT_FORMATS = {
  csv: { label: 'CSV', ext: 'csv', mime: 'text/csv; charset=utf-8' },
  xlsx: { label: 'Excel', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  pdf: { label: 'PDF', ext: 'pdf', mime: 'application/pdf' },
  json: { label: 'JSON', ext: 'json', mime: 'application/json; charset=utf-8' },
  xml: { label: 'XML', ext: 'xml', mime: 'application/xml; charset=utf-8' },
};
export const IMPORT_FORMATS = ['csv', 'xlsx', 'json', 'xml'];
export const IMPORT_ACCEPT = '.csv,.tsv,.txt,.xlsx,.json,.xml';

// ── Cell values ────────────────────────────────────────────────────────────────
/** Flat text for a cell (CSV / Excel / XML / PDF). Objects & arrays become JSON. */
export function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Import value: '' → null, "true"/"false" → boolean only when asked, JSON text → object/array. */
export function parseCellValue(v) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (t === '') return null;
  if (/^'[=+\-@]/.test(v)) return v.slice(1); // formula guard added on export
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try { return JSON.parse(t); } catch { /* keep text */ }
  }
  return v;
}

// ── CSV ────────────────────────────────────────────────────────────────────────
function writeCsv({ columns, rows }) {
  // Cells starting with = + @ (or - followed by text) could run as formulas in Excel: prefix with '.
  const guard = (s) => (/^[=+@]/.test(s) || (/^-/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) ? `'${s}` : s);
  const esc = (raw) => { const s = guard(raw); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => esc(cellText(r[c.key]))).join(','));
  return Buffer.from(`﻿${lines.join('\r\n')}\r\n`, 'utf8');
}

export function parseCsv(text) {
  const src = String(text).replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => (firstLine.match(new RegExp(ch === '\t' ? '\t' : `\\${ch}`, 'g')) || []).length;
  const delim = [',', ';', '\t'].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
  const out = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim() !== ''));
}

// ── JSON ───────────────────────────────────────────────────────────────────────
function writeJson({ title, columns, rows }) {
  const data = rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, r[c.key] instanceof Date ? r[c.key].toISOString() : r[c.key] ?? null])));
  return Buffer.from(JSON.stringify({ title, exportedAt: new Date().toISOString(), count: data.length, columns: columns.map((c) => ({ key: c.key, label: c.label })), data }, null, 2), 'utf8');
}

// ── XML ────────────────────────────────────────────────────────────────────────
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
function writeXml({ title, columns, rows }) {
  const out = [`<?xml version="1.0" encoding="UTF-8"?>`, `<export title="${xmlEsc(title || '')}" exportedAt="${new Date().toISOString()}" count="${rows.length}">`];
  for (const r of rows) {
    out.push('  <row>');
    for (const c of columns) out.push(`    <field name="${xmlEsc(c.key)}">${xmlEsc(cellText(r[c.key]))}</field>`);
    out.push('  </row>');
  }
  out.push('</export>');
  return Buffer.from(out.join('\n'), 'utf8');
}

/**
 * Reads our own XML (<row><field name="x">…</field></row>) and simple XML
 * (<items><item><title>…</title></item></items>, attributes included).
 */
export function parseXml(text) {
  const rows = [];
  const stack = [];
  let rowDepth = null;
  let current = null;
  let fieldName = null;
  let buf = '';
  const parser = new Parser({
    onopentag(name, attrs) {
      stack.push(name);
      if (rowDepth === null && (name === 'row' || name === 'item' || name === 'record' || name === 'entry')) rowDepth = stack.length;
      if (rowDepth !== null && stack.length === rowDepth) {
        current = {};
        for (const [k, v] of Object.entries(attrs)) current[k] = v;
      } else if (current && stack.length === rowDepth + 1) {
        fieldName = name === 'field' && attrs.name ? attrs.name : name;
        buf = '';
      }
    },
    ontext(t) { if (fieldName !== null) buf += t; },
    onclosetag() {
      if (current && stack.length === rowDepth + 1 && fieldName !== null) { current[fieldName] = buf; fieldName = null; }
      if (current && stack.length === rowDepth) { rows.push(current); current = null; }
      stack.pop();
    },
  }, { xmlMode: true, decodeEntities: true });
  parser.write(String(text).replace(/^﻿/, ''));
  parser.end();
  // Fallback: the second level is the row (e.g. <packages><package>…</package></packages>)
  if (!rows.length) {
    const st = [];
    let row = null;
    let f = null;
    const p2 = new Parser({
      onopentag(name, attrs) { st.push(name); if (st.length === 2) row = { ...attrs }; else if (st.length === 3) { f = name; buf = ''; } },
      ontext(t) { if (f) buf += t; },
      onclosetag() { if (st.length === 3 && row) { row[f] = buf; f = null; } if (st.length === 2 && row) { rows.push(row); row = null; } st.pop(); },
    }, { xmlMode: true, decodeEntities: true });
    p2.write(String(text).replace(/^﻿/, ''));
    p2.end();
  }
  return rows;
}

// ── ZIP (for .xlsx) ────────────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const [name, content] of files) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosTime, 12); cen.writeUInt16LE(dosDate, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cenBuf, end]);
}

function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This is not a valid .xlsx file.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.slice(start, start + compSize);
    files.set(name, () => (method === 8 ? zlib.inflateRawSync(raw) : raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// ── Excel (.xlsx) ──────────────────────────────────────────────────────────────
const colName = (i) => { let s = ''; let n = i + 1; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

function writeXlsx({ title, columns, rows }) {
  const widths = columns.map((c) => Math.min(60, Math.max(8, String(c.label).length + 2, ...rows.slice(0, 200).map((r) => cellText(r[c.key]).length + 1))));
  const cell = (ref, v, header = false) => {
    if (!header && typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    if (!header && typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
    const t = cellText(v).slice(0, 32767);
    return `<c r="${ref}" t="inlineStr"${header ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlEsc(t)}</t></is></c>`;
  };
  const sheetRows = [`<row r="1">${columns.map((c, i) => cell(`${colName(i)}1`, c.label, true)).join('')}</row>`];
  rows.forEach((r, ri) => sheetRows.push(`<row r="${ri + 2}">${columns.map((c, i) => cell(`${colName(i)}${ri + 2}`, r[c.key])).join('')}</row>`));
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows.join('')}</sheetData>${columns.length ? `<autoFilter ref="A1:${colName(columns.length - 1)}${rows.length + 1}"/>` : ''}</worksheet>`;
  const sheetName = xmlEsc(String(title || 'Export').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Export');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>${columns.length ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sheetName}'!$A$1:$${colName(columns.length - 1)}$${rows.length + 1}</definedName></definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['xl/worksheets/sheet1.xml', sheet],
  ]);
}

/** Simple XML element reader for the spreadsheet parts. */
function xmlNodes(xml, onOpen, onText, onClose) {
  const p = new Parser({ onopentag: onOpen, ontext: onText || (() => {}), onclosetag: onClose || (() => {}) }, { xmlMode: true, decodeEntities: true });
  p.write(xml);
  p.end();
}
const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const excelDate = (serial) => {
  const ms = Math.round((Number(serial) - 25569) * 86400 * 1000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace('.000Z', 'Z');
};

export function parseXlsx(buffer) {
  const files = unzip(buffer);
  const get = (name) => (files.has(name) ? files.get(name)().toString('utf8') : null);
  // First sheet path
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = get('xl/workbook.xml');
  const rels = get('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    let rid = null;
    xmlNodes(wb, (n, a) => { if (n === 'sheet' && !rid) rid = a['r:id']; });
    xmlNodes(rels, (n, a) => { if (n === 'Relationship' && a.Id === rid) sheetPath = `xl/${a.Target.replace(/^\/?xl\//, '').replace(/^\//, '')}`; });
  }
  // Shared strings
  const shared = [];
  const ss = get('xl/sharedStrings.xml');
  if (ss) {
    let cur = null; let inT = false;
    xmlNodes(ss, (n) => { if (n === 'si') cur = ''; if (n === 't') inT = true; }, (t) => { if (inT && cur !== null) cur += t; }, (n) => { if (n === 't') inT = false; if (n === 'si') { shared.push(cur); cur = null; } });
  }
  // Date styles
  const dateStyles = new Set();
  const st = get('xl/styles.xml');
  if (st) {
    const custom = new Map();
    let inXfs = false; let idx = 0;
    xmlNodes(st, (n, a) => {
      if (n === 'numFmt') custom.set(Number(a.numFmtId), a.formatCode || '');
      if (n === 'cellXfs') { inXfs = true; idx = 0; }
      if (n === 'xf' && inXfs) {
        const id = Number(a.numFmtId || 0);
        const code = custom.get(id) || '';
        if (BUILTIN_DATE_FMTS.has(id) || (/[dmy]/i.test(code.replace(/"[^"]*"/g, '')) && !/^\[?[$€£₹]/.test(code))) dateStyles.add(idx);
        idx += 1;
      }
    }, null, (n) => { if (n === 'cellXfs') inXfs = false; });
  }
  const sheet = get(sheetPath);
  if (!sheet) throw new Error('The Excel file has no worksheet.');
  const grid = [];
  let r = -1; let c = 0; let type = null; let style = 0; let val = ''; let inV = false; let inIs = false;
  xmlNodes(sheet, (n, a) => {
    if (n === 'row') { r = a.r ? Number(a.r) - 1 : r + 1; grid[r] = grid[r] || []; c = 0; }
    if (n === 'c') {
      const m = /^([A-Z]+)(\d+)$/.exec(a.r || '');
      if (m) c = [...m[1]].reduce((t, ch) => t * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
      type = a.t || 'n'; style = Number(a.s || 0); val = '';
    }
    if (n === 'v') inV = true;
    if (n === 'is') inIs = true;
  }, (t) => { if (inV || inIs) val += t; }, (n) => {
    if (n === 'v') inV = false;
    if (n === 'is') inIs = false;
    if (n === 'c') {
      let out = val;
      if (type === 's') out = shared[Number(val)] ?? '';
      else if (type === 'b') out = val === '1' ? 'true' : 'false';
      else if (type === 'n' && val !== '' && dateStyles.has(style)) out = excelDate(val);
      grid[r][c] = out;
      c += 1;
    }
  });
  return grid.map((row) => Array.from({ length: row ? row.length : 0 }, (_, i) => (row[i] === undefined ? '' : row[i]))).filter((row) => row.some((x) => String(x).trim() !== ''));
}

// ── PDF ────────────────────────────────────────────────────────────────────────
// Helvetica widths (1/1000 em) for ASCII 32–126.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const charW = (code) => (code >= 32 && code <= 126 ? HELV[code - 32] : 556);
const textW = (s, size, bold = false) => [...s].reduce((t, ch) => t + charW(ch.charCodeAt(0)), 0) * size / 1000 * (bold ? 1.06 : 1);
/** Standard PDF fonts use WinAnsi: replace what they can't show. */
const pdfText = (s) => String(s)
  .replace(/₹/g, 'Rs.').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/•/g, '-').replace(/›/g, '>').replace(/‹/g, '<')
  .replace(/[\r\n\t]+/g, ' ')
  .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
const pdfStr = (s) => `(${s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`;
const fit = (s, width, size, bold) => {
  if (textW(s, size, bold) <= width) return s;
  let out = s;
  while (out.length > 1 && textW(`${out}...`, size, bold) > width) out = out.slice(0, -1);
  return `${out}...`;
};

const PDF_MAX_COLS = 12;
function writePdf({ title, columns, rows, subtitle }) {
  const W = 842; const H = 595; const M = 28; // A4 landscape
  const size = 7.5; const rowH = 13; const headH = 16;
  const cols = columns.slice(0, PDF_MAX_COLS);
  const texts = rows.map((r) => cols.map((c) => pdfText(cellText(r[c.key]))));
  const headers = cols.map((c) => pdfText(c.label));
  // Column widths from content (sampled), scaled to the page.
  const want = cols.map((c, i) => Math.min(220, Math.max(textW(headers[i], size, true) + 8, ...texts.slice(0, 300).map((t) => textW(t[i], size) + 8), 30)));
  const total = want.reduce((a, b) => a + b, 0) || 1;
  const avail = W - 2 * M;
  const widths = want.map((w) => (total > avail ? (w / total) * avail : w));
  const tableW = widths.reduce((a, b) => a + b, 0);
  const top = H - M - 36;
  const perPage = Math.max(1, Math.floor((top - M - 18 - headH) / rowH));
  const pages = Math.max(1, Math.ceil(texts.length / perPage));
  const note = columns.length > PDF_MAX_COLS ? ` · showing ${PDF_MAX_COLS} of ${columns.length} columns (Excel / CSV include all)` : '';
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const streams = [];
  for (let p = 0; p < pages; p += 1) {
    const ops = [];
    ops.push('BT /F2 13 Tf 0.12 0.12 0.2 rg', `${M} ${H - M - 12} Td ${pdfStr(fit(pdfText(title || 'Export'), avail, 13, true))} Tj ET`);
    ops.push('BT /F1 8 Tf 0.45 0.45 0.5 rg', `${M} ${H - M - 26} Td ${pdfStr(pdfText(`${subtitle ? `${subtitle} · ` : ''}${rows.length} row${rows.length === 1 ? '' : 's'} · exported ${stamp} UTC${note}`))} Tj ET`);
    // Header
    let y = top;
    ops.push(`0.31 0.27 0.9 rg ${M} ${y - headH} ${tableW} ${headH} re f`);
    let x = M;
    headers.forEach((t, i) => { ops.push(`BT /F2 ${size} Tf 1 1 1 rg ${(x + 4).toFixed(2)} ${(y - headH + 5).toFixed(2)} Td ${pdfStr(fit(t, widths[i] - 8, size, true))} Tj ET`); x += widths[i]; });
    y -= headH;
    const slice = texts.slice(p * perPage, (p + 1) * perPage);
    slice.forEach((cells, ri) => {
      if (ri % 2 === 1) ops.push(`0.96 0.96 0.98 rg ${M} ${y - rowH} ${tableW} ${rowH} re f`);
      x = M;
      cells.forEach((t, i) => { ops.push(`BT /F1 ${size} Tf 0.15 0.15 0.2 rg ${(x + 4).toFixed(2)} ${(y - rowH + 4).toFixed(2)} Td ${pdfStr(fit(t, widths[i] - 8, size))} Tj ET`); x += widths[i]; });
      y -= rowH;
    });
    ops.push(`0.85 0.85 0.9 RG 0.5 w ${M} ${y} m ${M + tableW} ${y} l S`);
    if (!texts.length) ops.push(`BT /F1 9 Tf 0.45 0.45 0.5 rg ${M} ${top - headH - 16} Td ${pdfStr('No rows.')} Tj ET`);
    ops.push(`BT /F1 7.5 Tf 0.5 0.5 0.55 rg ${W - M - 60} ${M - 12} Td ${pdfStr(`Page ${p + 1} of ${pages}`)} Tj ET`);
    streams.push(ops.join('\n'));
  }
  // Assemble objects
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null);
  const pagesId = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const s of streams) {
    const data = zlib.deflateSync(Buffer.from(s, 'latin1'));
    const content = add({ stream: data });
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${pdfStr(pdfText(title || 'Export'))} /Producer (Trip Quickly CMS) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
  const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets = [];
  let pos = chunks[0].length;
  objs.forEach((o, i) => {
    offsets.push(pos);
    let buf;
    if (o && o.stream) buf = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< /Length ${o.stream.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    else buf = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    chunks.push(buf);
    pos += buf.length;
  });
  const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}

// ── Public API ─────────────────────────────────────────────────────────────────
export function write(format, data) {
  const f = EXPORT_FORMATS[format] ? format : 'csv';
  const input = { title: data.title || 'Export', subtitle: data.subtitle || '', columns: data.columns || [], rows: data.rows || [] };
  const buffer = { csv: writeCsv, xlsx: writeXlsx, pdf: writePdf, json: writeJson, xml: writeXml }[f](input);
  return { buffer, mime: EXPORT_FORMATS[f].mime, ext: EXPORT_FORMATS[f].ext, format: f };
}

/** Read an uploaded file into rows of { header: value }. */
export function read(buffer, filename = '') {
  const ext = String(filename).toLowerCase().split('.').pop();
  const head = buffer.slice(0, 8).toString('latin1');
  let format = ext;
  if (head.startsWith('PK')) format = 'xlsx';
  else if (head.startsWith('%PDF')) throw new Error('PDF files can only be exported. To import, use CSV, Excel, JSON or XML.');
  if (format === 'xlsx' || format === 'xls') {
    if (!head.startsWith('PK')) throw new Error('Old .xls files are not supported — save the sheet as .xlsx or CSV.');
    const grid = parseXlsx(buffer);
    return { format: 'xlsx', rows: gridToRows(grid) };
  }
  const text = buffer.toString('utf8').replace(/^﻿/, '');
  const t = text.trimStart();
  if (format === 'json' || ((format !== 'xml' && format !== 'csv') && (t.startsWith('[') || t.startsWith('{')))) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) { throw new Error(`The JSON file could not be read: ${e.message}`); }
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed?.rows) ? parsed.rows : Array.isArray(parsed?.items) ? parsed.items : null;
    if (!list) throw new Error('The JSON file must contain a list of rows (an array, or { "data": [ … ] }).');
    return { format: 'json', rows: list.filter((r) => r && typeof r === 'object' && !Array.isArray(r)) };
  }
  if (format === 'xml' || t.startsWith('<')) return { format: 'xml', rows: parseXml(text).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, parseCellValue(v)]))) };
  return { format: 'csv', rows: gridToRows(parseCsv(text)) };
}

function gridToRows(grid) {
  if (!grid.length) return [];
  const headers = grid[0].map((h) => String(h).trim());
  return grid.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, parseCellValue(r[i] ?? '')]).filter(([h]) => h)));
}

export default { write, read, EXPORT_FORMATS, IMPORT_FORMATS, IMPORT_ACCEPT, cellText, parseCellValue };
