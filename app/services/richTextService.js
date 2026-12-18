/**
 * Rich text delivery for web, React and Flutter clients.
 *
 * Rich text is stored as sanitised HTML. The public API can return it as:
 *   ?richText=html    (default) clean HTML, relative /uploads URLs made absolute
 *   ?richText=blocks  Strapi 5 "Blocks" JSON — render in React with
 *                     @strapi/blocks-react-renderer, or natively in Flutter
 *   ?richText=json    generic DOM tree { type:'element', tag, attrs, children }
 *   ?richText=all     { html, blocks } for clients that want both
 */
import { parseDocument } from 'htmlparser2';
import config from '../config/index.js';

export const RICH_TEXT_FORMATS = ['html', 'blocks', 'json', 'all'];

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'img', 'figure', 'hr', 'div', 'table', 'video']);
const MARKS = { strong: 'bold', b: 'bold', em: 'italic', i: 'italic', u: 'underline', s: 'strikethrough', strike: 'strikethrough', del: 'strikethrough', code: 'code' };
const SAFE_ATTRS = new Set(['href', 'src', 'alt', 'title', 'width', 'height', 'target', 'rel', 'poster', 'type', 'controls', 'colspan', 'rowspan']);

/** Base URL used to make /uploads/... links absolute (mobile apps cannot resolve relative URLs). */
const publicBase = () => (process.env.PUBLIC_URL || config.appUrl).replace(/\/$/, '');

export function absoluteUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('/') && !url.startsWith('//')) return `${publicBase()}${url}`;
  return url;
}

/** Make every relative src/href/poster in an HTML string absolute. */
export function absolutizeHtml(html) {
  if (!html) return html;
  return String(html).replace(/\b(src|href|poster)=("|')\/(?!\/)/g, (m, attr, q) => `${attr}=${q}${publicBase()}/`);
}

const textOf = (node) => {
  if (node.type === 'text') return node.data;
  return (node.children || []).map(textOf).join('');
};

// ── Generic JSON tree ─────────────────────────────────────────────────────────
function toTreeNode(node) {
  if (node.type === 'text') {
    return node.data.trim() || node.data.includes(' ') ? { type: 'text', text: decode(node.data) } : null;
  }
  if (node.type !== 'tag') return null;
  const attrs = {};
  for (const [k, v] of Object.entries(node.attribs || {})) {
    if (!SAFE_ATTRS.has(k)) continue;
    attrs[k] = ['href', 'src', 'poster'].includes(k) ? absoluteUrl(v) : v;
  }
  return { type: 'element', tag: node.name, attrs, children: (node.children || []).map(toTreeNode).filter(Boolean) };
}

export function htmlToJson(html) {
  if (!html) return [];
  return parseDocument(String(html)).children.map(toTreeNode).filter(Boolean);
}

// ── Strapi 5 Blocks ───────────────────────────────────────────────────────────
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
function decode(s) {
  return String(s).replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m]).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)));
}

/** Inline nodes → [{type:'text', text, bold?, ...} | {type:'link', url, children}] */
function inlineChildren(nodes, marks = {}) {
  const out = [];
  for (const node of nodes || []) {
    if (node.type === 'text') {
      const text = decode(node.data.replace(/\s+/g, ' '));
      if (text) out.push({ type: 'text', text, ...marks });
      continue;
    }
    if (node.type !== 'tag') continue;
    if (node.name === 'br') {
      out.push({ type: 'text', text: '\n', ...marks });
    } else if (node.name === 'a') {
      const children = inlineChildren(node.children, marks);
      out.push({ type: 'link', url: absoluteUrl(node.attribs?.href || ''), children: children.length ? children : [{ type: 'text', text: '' }] });
    } else if (MARKS[node.name]) {
      out.push(...inlineChildren(node.children, { ...marks, [MARKS[node.name]]: true }));
    } else {
      out.push(...inlineChildren(node.children, marks)); // span, small, etc.
    }
  }
  return mergeText(out);
}

/** Merge adjacent text nodes that carry identical marks; trim paragraph edges. */
function mergeText(nodes) {
  const out = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (prev && prev.type === 'text' && n.type === 'text' && sameMarks(prev, n)) prev.text += n.text;
    else out.push({ ...n });
  }
  if (out[0]?.type === 'text') out[0].text = out[0].text.replace(/^\s+/, '');
  const last = out[out.length - 1];
  if (last?.type === 'text') last.text = last.text.replace(/\s+$/, '');
  const cleaned = out.filter((n) => n.type !== 'text' || n.text !== '');
  return cleaned.length ? cleaned : [{ type: 'text', text: '' }];
}
const MARK_KEYS = ['bold', 'italic', 'underline', 'strikethrough', 'code'];
const sameMarks = (a, b) => MARK_KEYS.every((k) => Boolean(a[k]) === Boolean(b[k]));

function imageBlock(node, caption = '') {
  const a = node.attribs || {};
  return {
    type: 'image',
    image: {
      url: absoluteUrl(a.src || ''),
      alternativeText: a.alt || null,
      caption: caption || a.title || null,
      width: a.width ? Number(a.width) || null : null,
      height: a.height ? Number(a.height) || null : null,
      name: (a.src || '').split('/').pop() || null,
    },
    children: [{ type: 'text', text: '' }],
  };
}

const isBlank = (children) => children.length === 1 && children[0].type === 'text' && !children[0].text.trim();

/** Block-level nodes → Strapi blocks; loose inline content is wrapped in paragraphs. */
function toBlocks(nodes) {
  const blocks = [];
  let pendingInline = [];
  const flushInline = () => {
    if (!pendingInline.length) return;
    const children = inlineChildren(pendingInline);
    if (!isBlank(children)) blocks.push({ type: 'paragraph', children });
    pendingInline = [];
  };

  for (const node of nodes || []) {
    if (node.type === 'text' || (node.type === 'tag' && !BLOCK_TAGS.has(node.name))) {
      pendingInline.push(node);
      continue;
    }
    if (node.type !== 'tag') continue;
    flushInline();
    const name = node.name;
    if (name === 'p') {
      // Paragraphs can contain images in contenteditable output — lift them out.
      let buffer = [];
      const emit = () => {
        const children = inlineChildren(buffer);
        if (!isBlank(children)) blocks.push({ type: 'paragraph', children });
        buffer = [];
      };
      for (const child of node.children || []) {
        if (child.type === 'tag' && child.name === 'img') { emit(); blocks.push(imageBlock(child)); } else buffer.push(child);
      }
      emit();
    } else if (/^h[1-6]$/.test(name)) {
      blocks.push({ type: 'heading', level: Number(name[1]), children: inlineChildren(node.children) });
    } else if (name === 'ul' || name === 'ol') {
      blocks.push({
        type: 'list',
        format: name === 'ol' ? 'ordered' : 'unordered',
        children: (node.children || [])
          .filter((c) => c.type === 'tag' && c.name === 'li')
          .map((li) => ({ type: 'list-item', children: inlineChildren((li.children || []).filter((c) => !(c.type === 'tag' && (c.name === 'ul' || c.name === 'ol')))) })),
      });
    } else if (name === 'li') {
      blocks.push({ type: 'list', format: 'unordered', children: [{ type: 'list-item', children: inlineChildren(node.children) }] });
    } else if (name === 'blockquote') {
      blocks.push({ type: 'quote', children: inlineChildren(node.children) });
    } else if (name === 'pre') {
      blocks.push({ type: 'code', children: [{ type: 'text', text: decode(textOf(node)) }] });
    } else if (name === 'img') {
      blocks.push(imageBlock(node));
    } else if (name === 'figure') {
      const img = (node.children || []).find((c) => c.type === 'tag' && c.name === 'img');
      const cap = (node.children || []).find((c) => c.type === 'tag' && c.name === 'figcaption');
      if (img) blocks.push(imageBlock(img, cap ? decode(textOf(cap)).trim() : ''));
    } else if (name === 'div' || name === 'table') {
      blocks.push(...toBlocks(node.children)); // flatten containers
    }
    // hr / video: no Strapi block equivalent — omitted (available via ?richText=html|json)
  }
  flushInline();
  return blocks;
}

export function htmlToBlocks(html) {
  if (!html) return [];
  return toBlocks(parseDocument(String(html)).children);
}

/** Convert one stored rich-text value to the requested API format. */
export function formatRichText(value, attr, format = 'html') {
  if (value === null || value === undefined || value === '') return format === 'blocks' || format === 'json' ? [] : value ?? null;
  if (attr?.format === 'markdown') return value; // markdown is returned as-is
  switch (format) {
    case 'blocks': return htmlToBlocks(value);
    case 'json': return htmlToJson(value);
    case 'all': return { html: absolutizeHtml(value), blocks: htmlToBlocks(value) };
    default: return absolutizeHtml(value);
  }
}
