/**
 * Multi-size images (Settings → Image sizes)
 * ──────────────────────────────────────────
 * Every uploaded image (JPEG, PNG, WebP, AVIF, GIF) gets a set of resized copies ("formats"), defined in the admin:
 *   key, label, width, height (optional), fit (inside = keep ratio · cover = crop to the box · contain = fit inside the box
 *   with padding), output format (WebP / AVIF / JPEG / PNG / same as the original), quality, in srcset, on/off.
 * Defaults follow common practice (thumbnail 245×156 crop, small 500, medium 750, large 1000, xlarge 1920).
 * Cover crops use the image's focal point (set in the Media Library) so the important part stays in the frame.
 * Copies are never made bigger than the original. The original file is always kept.
 *
 * The result is stored on the Media record (`formats`) and returned by every API that returns media:
 *   formats: { small: { url, absoluteUrl, width, height, size, mime }, … }, srcset: "… 500w, … 750w, …"
 * Changing the sizes does not touch existing images until you press "Regenerate" (one image or all).
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { HttpError, ValidationError } from './errors.js';
import settingsService from './settingsService.js';

export const FITS = { inside: 'Keep ratio', cover: 'Crop to size', contain: 'Fit + pad' };
export const OUTPUT_FORMATS = { default: 'Default', webp: 'WebP', avif: 'AVIF', jpeg: 'JPEG', png: 'PNG', original: 'As uploaded' };
export const DEFAULT_IMAGE_SIZES = [
  { key: 'thumbnail', label: 'Thumbnail', width: 245, height: 156, fit: 'cover', format: 'default', quality: null, srcset: false, enabled: true },
  { key: 'small', label: 'Small', width: 500, height: null, fit: 'inside', format: 'default', quality: null, srcset: true, enabled: true },
  { key: 'medium', label: 'Medium', width: 750, height: null, fit: 'inside', format: 'default', quality: null, srcset: true, enabled: true },
  { key: 'large', label: 'Large', width: 1000, height: null, fit: 'inside', format: 'default', quality: null, srcset: true, enabled: true },
  { key: 'xlarge', label: 'Extra large', width: 1920, height: null, fit: 'inside', format: 'default', quality: null, srcset: true, enabled: true },
];
export const DEFAULT_IMAGE_OPTIONS = {
  enabled: true, // make sizes on upload
  format: 'webp', // default output format
  quality: 80,
  stripMetadata: true, // remove EXIF / GPS (privacy) — orientation is applied first
  padColor: '#ffffff', // "contain" background
  adminThumbnail: 'thumbnail', // the size the admin grid uses
};
const MIMES = { webp: 'image/webp', avif: 'image/avif', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif' };
const EXT = { webp: '.webp', avif: '.avif', jpeg: '.jpg', png: '.png', gif: '.gif' };
const FROM_MIME = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' };
export const RESIZABLE = new Set(Object.keys(FROM_MIME));

let sharpModule;
export async function getSharp() {
  if (sharpModule !== undefined) return sharpModule;
  try { sharpModule = (await import('sharp')).default; } catch { sharpModule = null; }
  return sharpModule;
}
/** Tests / other installs can hand a sharp module in. */
export function useSharp(mod) { sharpModule = mod; }

export async function getSizes() {
  const v = await settingsService.get('media.imageSizes');
  return Array.isArray(v) && v.length ? v : DEFAULT_IMAGE_SIZES;
}
export async function getOptions() {
  const v = await settingsService.get('media.imageOptions');
  return { ...DEFAULT_IMAGE_OPTIONS, ...(v && typeof v === 'object' ? v : {}) };
}

/** Validate the Settings form. body: { sizes: [{ key, label, width, height, fit, format, quality, srcset, enabled }], options: {…} } */
export function readSettings(body = {}) {
  const errors = {};
  const on = (v) => v === true || v === 'on' || v === 'true';
  const rows = (Array.isArray(body.sizes) ? body.sizes : Object.values(body.sizes || {})).filter((r) => r && String(r.key || r.width || '').trim() !== '');
  const seen = new Set();
  const sizes = rows.map((r, i) => {
    const key = String(r.key || '').trim().toLowerCase();
    const p = `sizes.${i}`;
    if (!/^[a-z][a-z0-9_-]{0,29}$/.test(key)) errors[`${p}.key`] = `Row ${i + 1}: the key must start with a letter (a–z, 0–9, - or _; up to 30).`;
    else if (seen.has(key)) errors[`${p}.key`] = `Row ${i + 1}: "${key}" is used twice.`;
    seen.add(key);
    const width = Number(r.width);
    const height = r.height === '' || r.height === undefined || r.height === null ? null : Number(r.height);
    if (!Number.isInteger(width) || width < 16 || width > 8000) errors[`${p}.width`] = `Row ${i + 1}: width must be 16–8000 px.`;
    if (height !== null && (!Number.isInteger(height) || height < 16 || height > 8000)) errors[`${p}.height`] = `Row ${i + 1}: height must be 16–8000 px (or empty).`;
    const fit = FITS[r.fit] ? r.fit : 'inside';
    if (fit !== 'inside' && height === null) errors[`${p}.height`] = `Row ${i + 1}: “${FITS[fit]}” needs a height.`;
    const quality = r.quality === '' || r.quality === undefined || r.quality === null ? null : Number(r.quality);
    if (quality !== null && (!Number.isInteger(quality) || quality < 20 || quality > 100)) errors[`${p}.quality`] = `Row ${i + 1}: quality must be 20–100 (or empty).`;
    return { key, label: String(r.label || '').trim().slice(0, 60) || key, width, height, fit, format: OUTPUT_FORMATS[r.format] ? r.format : 'default', quality, srcset: on(r.srcset), enabled: on(r.enabled) };
  });
  if (sizes.length > 12) errors.sizes = 'At most 12 sizes.';
  const o = body.options || {};
  const quality = Number(o.quality);
  if (!Number.isInteger(quality) || quality < 20 || quality > 100) errors['options.quality'] = 'Default quality must be 20–100.';
  const padColor = /^#[0-9a-fA-F]{6}$/.test(String(o.padColor || '')) ? o.padColor : '#ffffff';
  const options = {
    enabled: on(o.enabled), format: ['webp', 'avif', 'jpeg', 'png', 'original'].includes(o.format) ? o.format : 'webp', quality: Number.isInteger(quality) ? quality : 80,
    stripMetadata: on(o.stripMetadata), padColor, adminThumbnail: sizes.some((s) => s.key === o.adminThumbnail) ? o.adminThumbnail : sizes.find((s) => s.enabled)?.key || null,
  };
  if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
  return { sizes, options };
}

export async function saveSettings(body) {
  const { sizes, options } = readSettings(body);
  await settingsService.setMany({ 'media.imageSizes': sizes, 'media.imageOptions': options });
  return { sizes, options };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Make the sizes of one image file.
 * src: absolute path · outDir: where to write · base: file name stem · focal: { x, y } (0–1) · only: list of keys (optional)
 * → { formats: { key: { file, width, height, size, mime, ext } }, width, height } (width/height = original, oriented)
 */
export async function generate(src, { outDir, base, mime, focal = null, only = null } = {}) {
  const sharp = await getSharp();
  if (!sharp) throw new HttpError(501, 'Image resizing needs the "sharp" package (npm install sharp).');
  const [sizes, opt] = await Promise.all([getSizes(), getOptions()]);
  const meta = await sharp(src).metadata();
  const swap = (meta.orientation || 1) >= 5;
  const W = swap ? meta.height : meta.width;
  const H = swap ? meta.width : meta.height;
  const srcFormat = FROM_MIME[mime] || meta.format;
  const animated = (meta.pages || 1) > 1;
  await fsp.mkdir(outDir, { recursive: true });
  const formats = {};
  for (const s of sizes) {
    if (!s.enabled || (only && !only.includes(s.key))) continue;
    if (!W || !H) continue;
    const isThumb = s.key === opt.adminThumbnail;
    // Never upscale: skip a size the original is too small for (the admin thumbnail is still made, as big as possible).
    const tooSmall = s.fit === 'inside' ? W <= s.width && (!s.height || H <= s.height) : W < s.width && H < (s.height || 0);
    if (tooSmall && !isThumb) continue;
    let fmt = s.format === 'default' ? opt.format : s.format;
    if (fmt === 'original') fmt = srcFormat;
    if (!MIMES[fmt] || fmt === 'gif') fmt = animated ? 'webp' : fmt === 'gif' ? 'png' : 'webp';
    const quality = s.quality || opt.quality || 80;
    let img = sharp(src, { animated: animated && fmt === 'webp' }).rotate();
    let outW;
    let outH;
    if (s.fit === 'cover' && s.height) {
      const tw = Math.min(s.width, W);
      const th = Math.min(s.height, H);
      const scale = Math.max(tw / W, th / H);
      const rw = Math.max(tw, Math.round(W * scale));
      const rh = Math.max(th, Math.round(H * scale));
      const fx = clamp(Number(focal?.x ?? 0.5), 0, 1);
      const fy = clamp(Number(focal?.y ?? 0.5), 0, 1);
      const left = clamp(Math.round(fx * rw - tw / 2), 0, rw - tw);
      const top = clamp(Math.round(fy * rh - th / 2), 0, rh - th);
      img = img.resize(rw, rh).extract({ left, top, width: tw, height: th });
      outW = tw; outH = th;
    } else if (s.fit === 'contain' && s.height) {
      img = img.resize({ width: s.width, height: s.height, fit: 'contain', background: opt.padColor || '#ffffff', withoutEnlargement: true });
    } else {
      img = img.resize({ width: s.width, height: s.height || undefined, fit: 'inside', withoutEnlargement: true });
    }
    if (!opt.stripMetadata) img = img.keepMetadata?.() || img.withMetadata();
    img = fmt === 'jpeg' ? img.jpeg({ quality, mozjpeg: true }) : fmt === 'png' ? img.png({ compressionLevel: 9 }) : fmt === 'avif' ? img.avif({ quality: Math.max(20, quality - 20) }) : img.webp({ quality });
    const file = path.join(outDir, `${s.key}_${base}${EXT[fmt]}`);
    const info = await img.toFile(file);
    formats[s.key] = { file, width: info.width || outW, height: info.height || outH, size: info.size, mime: MIMES[fmt], ext: EXT[fmt] };
  }
  return { formats, width: W, height: H };
}

/** Public shape of a Media record's formats (+ srcset) — used by Media.toPublicJSON. */
export function publicFormats(m, absoluteUrl) {
  const f = m.formats && typeof m.formats === 'object' ? m.formats : null;
  if (!f) return { formats: null, srcset: null };
  const formats = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { url: v.url, absoluteUrl: absoluteUrl(v.url), width: v.width, height: v.height, size: v.size, mime: v.mime, label: v.label || k }]));
  const parts = Object.values(f).filter((v) => v.srcset && v.width).sort((a, b) => a.width - b.width).map((v) => `${absoluteUrl(v.url)} ${v.width}w`);
  if (parts.length && m.width && ['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(m.mime)) parts.push(`${absoluteUrl(m.url)} ${m.width}w`);
  return { formats, srcset: parts.length ? parts.join(', ') : null };
}

export default { getSizes, getOptions, readSettings, saveSettings, generate, publicFormats, getSharp, useSharp, DEFAULT_IMAGE_SIZES, DEFAULT_IMAGE_OPTIONS, FITS, OUTPUT_FORMATS, RESIZABLE };
