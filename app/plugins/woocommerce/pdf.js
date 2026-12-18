/**
 * A small PDF writer (no dependencies) for invoices.
 *
 *   const pdf = createPdf({ title: 'Invoice INV/2026-27/0001' });
 *   pdf.text(40, 60, 'Hello', { size: 12, bold: true });        // x, y from the TOP-LEFT corner, in points
 *   pdf.text(555, 60, 'Rs. 1,000.00', { align: 'right' });
 *   pdf.line(40, 70, 555, 70); pdf.rect(40, 80, 515, 20, { fill: '#f2f4f7' });
 *   pdf.addPage();
 *   const buf = pdf.toBuffer();
 *
 * Uses the PDF standard fonts Helvetica / Helvetica-Bold (WinAnsi encoding), so every PDF viewer shows it and nothing
 * is embedded. Characters outside WinAnsi are replaced (₹ → "Rs.", other scripts → "?"). Page streams are compressed.
 */
import zlib from 'node:zlib';

export const A4 = { width: 595.28, height: 841.89 };

// Glyph widths (1/1000 em) for ASCII 32–126 — from the Adobe AFM files of the standard fonts.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
// Unicode → WinAnsi byte (the 0x80–0x9F block) and widths [regular, bold].
const WIN = { 0x20ac: [0x80, 556, 556], 0x201a: [0x82, 222, 278], 0x201e: [0x84, 333, 500], 0x2026: [0x85, 1000, 1000], 0x2022: [0x95, 350, 350], 0x2013: [0x96, 556, 556], 0x2014: [0x97, 1000, 1000], 0x2018: [0x91, 222, 278], 0x2019: [0x92, 222, 278], 0x201c: [0x93, 333, 500], 0x201d: [0x94, 333, 500], 0x2122: [0x99, 1000, 1000] };

/** Text → [{ byte, w }] with WinAnsi bytes. */
function encode(str, bold) {
  const s = String(str ?? '').replace(/₹\s?/g, 'Rs. ').replace(/[   ]/g, ' ').replace(/[\r\n\t]+/g, ' ');
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c <= 126) out.push({ b: c, w: (bold ? W_BOLD : W_REG)[c - 32] });
    else if (WIN[c]) out.push({ b: WIN[c][0], w: WIN[c][bold ? 2 : 1] });
    else if (c >= 0xa0 && c <= 0xff) out.push({ b: c, w: c === 0xd7 ? 584 : c === 0xb7 ? 278 : 556 });
    else out.push({ b: 63, w: bold ? 611 : 556 }); // "?"
  }
  return out;
}

const pdfString = (bytes) => {
  let s = '(';
  for (const { b } of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += `\\${String.fromCharCode(b)}`;
    else if (b < 32 || b > 126) s += `\\${b.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(b);
  }
  return `${s})`;
};
const num = (n) => (Math.round(n * 100) / 100).toString();
const rgb = (hex) => {
  const h = String(hex || '#000000').replace('#', '');
  const v = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.padEnd(6, '0');
  return [0, 2, 4].map((i) => num(parseInt(v.slice(i, i + 2), 16) / 255)).join(' ');
};
const pdfText = (s) => pdfString(encode(s, false));

export function createPdf({ title = 'Document', author = '', size = A4 } = {}) {
  const pages = [];
  let cur = null;
  const addPage = () => { cur = []; pages.push(cur); return api; };

  /** Width of a string in points. */
  const widthOf = (str, sz = 10, bold = false) => encode(str, bold).reduce((t, g) => t + g.w, 0) * sz / 1000;

  /** Break text into lines no wider than `max` points (long words are cut). */
  function wrap(str, max, sz = 10, bold = false) {
    const lines = [];
    for (const para of String(str ?? '').split(/\n/)) {
      let line = '';
      for (const word of para.split(/[ \t]+/).filter(Boolean)) { // a no-break space (\u00a0) keeps words together
        const tryLine = line ? `${line} ${word}` : word;
        if (widthOf(tryLine, sz, bold) <= max) { line = tryLine; continue; }
        if (line) lines.push(line);
        let w = word;
        while (widthOf(w, sz, bold) > max && w.length > 1) {
          let n = w.length - 1;
          while (n > 1 && widthOf(w.slice(0, n), sz, bold) > max) n -= 1;
          lines.push(w.slice(0, n));
          w = w.slice(n);
        }
        line = w;
      }
      lines.push(line);
    }
    return lines;
  }

  /** Text at (x, y): y is the baseline measured from the top of the page. align: left | right (x = right edge) | center. */
  function text(x, y, str, { size: sz = 10, bold = false, color = '#111827', align = 'left' } = {}) {
    if (!cur) addPage();
    const bytes = encode(str, bold);
    if (!bytes.length) return api;
    const w = bytes.reduce((t, g) => t + g.w, 0) * sz / 1000;
    const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    cur.push(`BT /${bold ? 'F2' : 'F1'} ${num(sz)} Tf ${rgb(color)} rg ${num(left)} ${num(size.height - y)} Td ${pdfString(bytes)} Tj ET`);
    return api;
  }
  function line(x1, y1, x2, y2, { width = 0.6, color = '#d0d5dd' } = {}) {
    if (!cur) addPage();
    cur.push(`${rgb(color)} RG ${num(width)} w ${num(x1)} ${num(size.height - y1)} m ${num(x2)} ${num(size.height - y2)} l S`);
    return api;
  }
  /** Rectangle with its top-left corner at (x, y). */
  function rect(x, y, w, h, { fill = null, stroke = null, width = 0.6 } = {}) {
    if (!cur) addPage();
    const box = `${num(x)} ${num(size.height - y - h)} ${num(w)} ${num(h)} re`;
    if (fill && stroke) cur.push(`${rgb(fill)} rg ${rgb(stroke)} RG ${num(width)} w ${box} B`);
    else if (fill) cur.push(`${rgb(fill)} rg ${box} f`);
    else cur.push(`${rgb(stroke || '#d0d5dd')} RG ${num(width)} w ${box} S`);
    return api;
  }

  function toBuffer() {
    if (!pages.length) addPage();
    const objs = []; // index = object number - 1
    const add = (body) => { objs.push(body); return objs.length; };
    const catalog = add(null);
    const pagesObj = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids = [];
    for (const ops of pages) {
      const data = zlib.deflateSync(Buffer.from(ops.join('\n'), 'latin1'));
      const content = add({ dict: `<< /Length ${data.length} /Filter /FlateDecode >>`, data });
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${num(size.width)} ${num(size.height)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const d = new Date();
    const stamp = `D:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}Z`;
    const info = add(`<< /Title ${pdfText(title)}${author ? ` /Author ${pdfText(author)}` : ''} /Producer (Trip Quickly CMS) /CreationDate (${stamp}) >>`);

    const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
    let offset = chunks[0].length;
    const offsets = [];
    objs.forEach((o, i) => {
      offsets.push(offset);
      const parts = typeof o === 'string'
        ? [Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1')]
        : [Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`, 'latin1'), o.data, Buffer.from('\nendstream\nendobj\n', 'latin1')];
      for (const p of parts) { chunks.push(p); offset += p.length; }
    });
    const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
    chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`, 'latin1'));
    return Buffer.concat(chunks);
  }

  /** Draw on an earlier page (0-based), e.g. "Page 1 of 3" footers once the page count is known. */
  const setPage = (i) => { cur = pages[i] || cur; return api; };

  const api = { addPage, setPage, text, line, rect, wrap, widthOf, toBuffer, size, get pageCount() { return pages.length; } };
  return api;
}
