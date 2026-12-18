/**
 * Media processor: multer disk storage, SHA-256 hashing, image metadata and
 * thumbnail generation (sharp, optional), folders, search and metadata edits.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { Op, fn, col } from 'sequelize';
import config from '../config/index.js';
import { likeOp } from '../config/database.js';
import { Media, MediaFolder } from '../models/index.js';
import { HttpError, notFound, badRequest } from './errors.js';
import settingsService from './settingsService.js';
import imageSizes from './imageSizeService.js';

/** sharp (optional): image sizes & dimensions — loaded once, shared with imageSizeService. */
let warned = false;
async function getSharp() {
  const s = await imageSizes.getSharp();
  if (!s && !warned) { warned = true; console.warn('[media] "sharp" is not installed — image sizes & dimensions are disabled.'); }
  return s;
}

const RASTER = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);

function datedDir() {
  const d = new Date();
  return path.join(String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'));
}

const toPublicUrl = (absPath) => `${config.uploads.publicPath}/${path.relative(config.uploads.dir, absPath).split(path.sep).join('/')}`;
const fromPublicUrl = (url) => path.join(config.uploads.dir, ...String(url).replace(`${config.uploads.publicPath}/`, '').split('/'));

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const dir = path.join(config.uploads.dir, datedDir());
    fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 10);
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: { fileSize: config.uploads.maxBytes, files: 20 },
  fileFilter(req, file, cb) {
    if (config.uploads.allowedMimes.includes(file.mimetype)) return cb(null, true);
    return cb(new HttpError(415, `File type "${file.mimetype}" is not allowed.`));
  },
});

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

const KIND_WHERE = {
  image: { mime: { [Op.like]: 'image/%' } },
  video: { mime: { [Op.like]: 'video/%' } },
  pdf: { mime: 'application/pdf' },
};

export const mediaService = {
  /** Shared multer disk storage (used by the avatar uploader too). */
  storage,

  /** Persist one multer file as a Media record. */
  async processUpload(file, { folderId = null, user = null } = {}) {
    const record = {
      name: file.originalname.slice(0, 255),
      fileName: file.filename,
      ext: path.extname(file.originalname).toLowerCase().slice(0, 20),
      mime: file.mimetype,
      size: file.size,
      url: toPublicUrl(file.path),
      hash: await hashFile(file.path),
      folderId: folderId ? Number(folderId) : null,
      uploadedById: user?.id ?? null,
    };

    if (RASTER.has(file.mimetype)) {
      const sharp = await getSharp();
      if (sharp) {
        try {
          const meta = await sharp(file.path).metadata();
          const swap = (meta.orientation || 1) >= 5;
          record.width = (swap ? meta.height : meta.width) || null;
          record.height = (swap ? meta.width : meta.height) || null;
          // Multi-size: every size from Settings → Image sizes.
          if ((await imageSizes.getOptions()).enabled) Object.assign(record, await this.makeFormats(file.path, file.mimetype, null));
        } catch (err) {
          console.warn(`[media] image sizes failed for ${file.originalname}: ${err.message}`);
        }
      }
    }
    if (!record.thumbnailUrl && file.mimetype.startsWith('image/')) record.thumbnailUrl = record.url;
    return Media.create(record);
  },

  /** Generate the sizes of an image file → { formats, thumbnailUrl } (public URLs). */
  async makeFormats(absPath, mime, focal, { only = null, version = '' } = {}) {
    // A new version gets new file names, so browsers and CDNs never show an old copy.
    const base = `${path.parse(absPath).name}${version ? `-${version}` : ''}`;
    const { formats } = await imageSizes.generate(absPath, { outDir: path.join(path.dirname(absPath), 'formats'), base, mime, focal, only });
    const sizes = await imageSizes.getSizes();
    const opt = await imageSizes.getOptions();
    const out = {};
    for (const [k, v] of Object.entries(formats)) {
      const s = sizes.find((x) => x.key === k) || {};
      out[k] = { url: toPublicUrl(v.file), width: v.width, height: v.height, size: v.size, mime: v.mime, ext: v.ext, label: s.label || k, srcset: Boolean(s.srcset) };
    }
    const thumbKey = opt.adminThumbnail && out[opt.adminThumbnail] ? opt.adminThumbnail : Object.keys(out).sort((a, b) => out[a].width - out[b].width)[0];
    return { formats: Object.keys(out).length ? out : null, thumbnailUrl: thumbKey ? out[thumbKey].url : null };
  },

  /**
   * Make the sizes of one image again (after the sizes or its focal point changed).
   * Old generated copies are replaced; the original file is never touched.
   */
  async regenerate(id) {
    const m = typeof id === 'object' ? id : await Media.findByPk(Number(id), { paranoid: false });
    if (!m) throw notFound('File');
    if (!RASTER.has(m.mime)) throw badRequest('Only JPEG, PNG, WebP, AVIF and GIF images have sizes.');
    const abs = fromPublicUrl(m.url);
    if (!abs.startsWith(config.uploads.dir) || !fs.existsSync(abs)) throw notFound('Original file');
    const old = Object.values(m.formats || {}).map((f) => f.url).filter(Boolean);
    const made = await this.makeFormats(abs, m.mime, m.focalPoint || null, { version: Date.now().toString(36) });
    m.formats = made.formats;
    m.changed('formats', true);
    if (made.thumbnailUrl) m.thumbnailUrl = made.thumbnailUrl;
    await m.save({ silent: true });
    // Copies that are no longer made (a size was switched off / its format changed) are removed — they are generated files.
    const keep = new Set(Object.values(m.formats || {}).map((f) => f.url));
    for (const u of old) {
      if (keep.has(u) || !u.startsWith(config.uploads.publicPath)) continue;
      const a = fromPublicUrl(u);
      if (a.startsWith(config.uploads.dir) && a.includes(`${path.sep}formats${path.sep}`)) await fsp.rm(a, { force: true }).catch(() => {});
    }
    return m;
  },

  /** Regenerate every image in the background (Settings → Image sizes → Regenerate all). */
  regenJob: { running: false, total: 0, done: 0, failed: 0, startedAt: null, finishedAt: null, errors: [] },
  async startRegenerateAll() {
    const job = this.regenJob;
    if (job.running) return job;
    const ids = (await Media.findAll({ where: { mime: { [Op.in]: [...RASTER] } }, attributes: ['id'], paranoid: false })).map((r) => r.id);
    Object.assign(job, { running: true, total: ids.length, done: 0, failed: 0, startedAt: new Date(), finishedAt: null, errors: [] });
    const run = async () => {
      for (const id of ids) {
        try { await this.regenerate(id); } catch (err) { job.failed += 1; if (job.errors.length < 20) job.errors.push(`#${id}: ${err.message}`); }
        job.done += 1;
      }
      job.running = false;
      job.finishedAt = new Date();
    };
    this.regenPromise = run();
    return job;
  },

  async list({ q = '', folderId, kind, page = 1, pageSize = 40, sort = 'newest' } = {}) {
    const where = {};
    if (q) where.name = { [likeOp()]: `%${String(q).slice(0, 100)}%` };
    if (folderId === 'root' || folderId === null) where.folderId = null;
    else if (folderId && folderId !== 'all' && Number.isInteger(Number(folderId))) where.folderId = Number(folderId);
    if (kind && KIND_WHERE[kind]) Object.assign(where, KIND_WHERE[kind]);
    const order = { newest: [['createdAt', 'DESC']], oldest: [['createdAt', 'ASC']], name: [['name', 'ASC']], size: [['size', 'DESC']] }[sort] || [['createdAt', 'DESC']];
    const size = Math.min(100, Math.max(1, Number(pageSize) || 40));
    const p = Math.max(1, Number(page) || 1);
    const { rows, count } = await Media.findAndCountAll({ where, order, limit: size, offset: (p - 1) * size });
    return { data: rows.map((m) => m.toPublicJSON()), meta: { pagination: { page: p, pageSize: size, total: count, pageCount: Math.ceil(count / size) } } };
  },

  async get(id) {
    const m = await Media.findByPk(id);
    if (!m) throw notFound('File');
    return m;
  },

  async update(id, { name, alternativeText, caption, folderId, focalPoint } = {}) {
    const m = await this.get(id);
    if (name !== undefined) {
      const n = String(name).trim();
      if (!n) throw badRequest('Name cannot be empty.');
      m.name = n.slice(0, 255);
    }
    if (alternativeText !== undefined) m.alternativeText = String(alternativeText).slice(0, 500) || null;
    if (caption !== undefined) m.caption = String(caption).slice(0, 1000) || null;
    if (folderId !== undefined) {
      const fid = folderId === '' || folderId === null || folderId === 'root' ? null : Number(folderId);
      if (fid && !(await MediaFolder.findByPk(fid))) throw notFound('Folder');
      m.folderId = fid;
    }
    // Focal point (0–1): the part of the image cropped sizes keep. Changing it remakes the sizes.
    let refocus = false;
    if (focalPoint !== undefined && m.kind === 'image') {
      const fp = focalPoint === null || focalPoint === '' ? null : typeof focalPoint === 'string' ? JSON.parse(focalPoint) : focalPoint;
      const next = fp ? { x: Math.round(Math.min(1, Math.max(0, Number(fp.x))) * 1000) / 1000, y: Math.round(Math.min(1, Math.max(0, Number(fp.y))) * 1000) / 1000 } : null;
      if (next && (!Number.isFinite(next.x) || !Number.isFinite(next.y))) throw badRequest('Focal point: x and y must be numbers from 0 to 1.');
      refocus = JSON.stringify(next) !== JSON.stringify(m.focalPoint || null);
      m.focalPoint = next;
      m.changed('focalPoint', true);
    }
    await m.save();
    if (refocus && RASTER.has(m.mime) && (await getSharp())) await this.regenerate(m).catch((err) => console.warn(`[media] sizes not remade for #${m.id}: ${err.message}`));
    return m;
  },

  // ── Trash ──────────────────────────────────────────────────────────────────
  /** "Delete" = move to Trash. The file stays on disk and can be restored. */
  async trash(id, { user = null } = {}) {
    const m = await this.get(id);
    m.deletedById = user?.id ?? null;
    await m.save({ silent: true });
    await m.destroy();
    return m;
  },

  /** Kept for callers that "delete": moves the file to the Trash. */
  async remove(id, opts = {}) {
    return this.trash(id, opts);
  },

  async getTrashed(id) {
    const m = await Media.findByPk(Number(id), { paranoid: false });
    if (!m || !m.deletedAt) throw notFound('File in Trash');
    return m;
  },

  async restore(id) {
    const m = await this.getTrashed(id);
    await m.restore();
    m.deletedById = null;
    // Its folder may have been deleted meanwhile → back to the root.
    if (m.folderId && !(await MediaFolder.findByPk(m.folderId))) m.folderId = null;
    await m.save({ silent: true });
    return m;
  },

  /** Permanently delete a trashed file: the record and the files on disk. */
  async destroyPermanently(id) {
    const m = await this.getTrashed(id);
    const files = [m.url, m.thumbnailUrl, ...Object.values(m.formats || {}).map((f) => f.url)].filter((u) => u && u.startsWith(config.uploads.publicPath));
    await m.destroy({ force: true });
    for (const u of new Set(files)) {
      // Never remove a file another (live or trashed) record still points at.
      const shared = await Media.count({ where: { [Op.or]: [{ url: u }, { thumbnailUrl: u }] }, paranoid: false });
      if (shared) continue;
      const abs = fromPublicUrl(u);
      if (abs.startsWith(config.uploads.dir)) await fsp.rm(abs, { force: true }).catch(() => {});
    }
    return m;
  },

  async listTrash({ q = '', page = 1, pageSize = 40 } = {}) {
    const where = { deletedAt: { [Op.ne]: null } };
    if (q) where.name = { [likeOp()]: `%${String(q).slice(0, 100)}%` };
    const size = Math.min(100, Math.max(1, Number(pageSize) || 40));
    const p = Math.max(1, Number(page) || 1);
    const { rows, count } = await Media.findAndCountAll({ where, paranoid: false, order: [['deletedAt', 'DESC']], limit: size, offset: (p - 1) * size });
    return { data: rows.map((m) => m.toPublicJSON()), meta: { pagination: { page: p, pageSize: size, total: count, pageCount: Math.ceil(count / size) } } };
  },

  async trashStats() {
    const [row] = await Media.findAll({
      where: { deletedAt: { [Op.ne]: null } },
      paranoid: false,
      attributes: [[fn('COUNT', col('id')), 'count'], [fn('SUM', col('size')), 'bytes']],
      raw: true,
    });
    return { files: Number(row?.count) || 0, bytes: Number(row?.bytes) || 0 };
  },

  async trashedIds({ olderThan = null } = {}) {
    const where = { deletedAt: olderThan ? { [Op.ne]: null, [Op.lt]: olderThan } : { [Op.ne]: null } };
    return (await Media.findAll({ where, paranoid: false, attributes: ['id'] })).map((m) => m.id);
  },

  // ── Folders ────────────────────────────────────────────────────────────────
  /** Files + bytes per folder id (null = root), from one aggregate query. */
  async folderUsage() {
    const rows = await Media.findAll({
      attributes: ['folderId', [fn('COUNT', col('id')), 'count'], [fn('SUM', col('size')), 'bytes']],
      group: [col('folder_id')],
      raw: true,
    });
    // COUNT/SUM come back as strings on MySQL/MariaDB/PostgreSQL → normalise.
    return new Map(rows.map((r) => [r.folderId ?? null, { count: Number(r.count) || 0, bytes: Number(r.bytes) || 0 }]));
  },

  /**
   * Every folder, depth-first in tree order, with:
   *   fileCount / totalSize        — files directly inside the folder
   *   allFileCount / allTotalSize  — including every sub-folder (recursive)
   *   depth, path, childCount
   */
  async folders() {
    const [rows, usage] = await Promise.all([MediaFolder.findAll({ order: [['name', 'ASC']] }), this.folderUsage()]);
    const nodes = rows.map((f) => {
      const u = usage.get(f.id) || { count: 0, bytes: 0 };
      return { ...f.get({ plain: true }), fileCount: u.count, totalSize: u.bytes, children: [] };
    });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const roots = [];
    for (const n of nodes) {
      const parent = n.parentId ? byId.get(n.parentId) : null;
      if (parent && parent !== n) parent.children.push(n);
      else roots.push(n); // orphaned folders are shown at the top level
    }
    const out = [];
    const walk = (n, depth, trail, seen) => {
      if (seen.has(n.id)) return { count: 0, bytes: 0 }; // guard against cycles
      seen.add(n.id);
      const path = [...trail, n.name];
      const entry = { ...n, depth, path: path.join(' / '), childCount: n.children.length };
      delete entry.children;
      out.push(entry);
      let count = n.fileCount;
      let bytes = n.totalSize;
      for (const c of n.children) {
        const sub = walk(c, depth + 1, path, seen);
        count += sub.count;
        bytes += sub.bytes;
      }
      entry.allFileCount = count;
      entry.allTotalSize = bytes;
      return { count, bytes };
    };
    const seen = new Set();
    roots.forEach((r) => walk(r, 0, [], seen));
    return out;
  },

  /** Library-wide totals for the overview. */
  async libraryStats() {
    const usage = await this.folderUsage();
    let files = 0;
    let bytes = 0;
    for (const u of usage.values()) { files += u.count; bytes += u.bytes; }
    const root = usage.get(null) || { count: 0, bytes: 0 };
    return { files, bytes, rootFiles: root.count, rootBytes: root.bytes, folders: await MediaFolder.count() };
  },

  async createFolder({ name, parentId = null }) {
    const n = String(name || '').trim();
    if (!n || n.length > 150) throw badRequest('Folder name is required (≤ 150 chars).');
    const pid = parentId ? Number(parentId) : null;
    if (pid && !(await MediaFolder.findByPk(pid))) throw notFound('Parent folder');
    return MediaFolder.create({ name: n, parentId: pid });
  },

  async renameFolder(id, name) {
    const f = await MediaFolder.findByPk(id);
    if (!f) throw notFound('Folder');
    const n = String(name || '').trim();
    if (!n) throw badRequest('Folder name is required.');
    f.name = n.slice(0, 150);
    await f.save();
    return f;
  },

  /** Delete a folder; its files and sub-folders move up to the parent. */
  async removeFolder(id) {
    const f = await MediaFolder.findByPk(id);
    if (!f) throw notFound('Folder');
    await Media.update({ folderId: f.parentId }, { where: { folderId: f.id }, paranoid: false, silent: true }); // trashed files too
    await MediaFolder.update({ parentId: f.parentId }, { where: { parentId: f.id } });
    await f.destroy();
    return true;
  },
};

export default mediaService;
