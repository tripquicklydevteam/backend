/** Media Library: browse, upload (drag & drop), edit metadata, folders. Also powers the asset picker modal. */
import mediaService, { uploadMiddleware } from '../services/mediaService.js';
import hooks from '../services/hooks.js';
import { badRequest } from '../services/errors.js';
import requestContext from '../services/requestContext.js';
import trashService from '../services/trashService.js';
import permissionService from '../services/permissionService.js';

export const mediaController = {
  async page(req, res) {
    const folderId = req.query.folder || 'root';
    const canDelete = await permissionService.can(req.user, 'delete', 'media');
    const inTrash = folderId === 'trash' && canDelete;
    const [result, folders, stats, trash] = await Promise.all([
      inTrash
        ? mediaService.listTrash({ q: req.query.q, page: req.query.page })
        : mediaService.list({ q: req.query.q, folderId: req.query.q ? undefined : folderId, kind: req.query.kind, page: req.query.page, sort: req.query.sort }),
      mediaService.folders(),
      mediaService.libraryStats(),
      canDelete ? mediaService.trashStats() : null,
    ]);
    res.render('media/index', {
      title: 'Media Library',
      files: result.data,
      pagination: result.meta.pagination,
      folders,
      stats,
      currentFolder: folderId === 'root' ? null : folders.find((f) => String(f.id) === String(folderId)) || null,
      query: { q: req.query.q || '', kind: req.query.kind || '', sort: req.query.sort || 'newest', folder: folderId },
      focus: req.query.focus || null,
      trash,
      inTrash,
      canDeletePermanently: trashService.canDeletePermanently(req.user),
      autoEmptyDays: trashService.autoEmptyDays(),
    });
  },

  /** JSON listing for the picker modal / AJAX. */
  async apiList(req, res) {
    const result = await mediaService.list({
      q: req.query.q,
      folderId: req.query.folder === 'all' ? undefined : req.query.folder,
      kind: req.query.kind,
      page: req.query.page,
      pageSize: req.query.pageSize || 30,
    });
    res.json({ ...result, folders: await mediaService.folders() });
  },

  /** multer runs inside so errors flow to the global handler. */
  upload(req, res, next) {
    const ctx = requestContext.get();
    uploadMiddleware.array('files', 20)(req, res, (err) => requestContext.run(ctx || {}, async () => {
      try {
        if (err) throw err;
        if (!req.files?.length) throw badRequest('No files received.');
        const created = [];
        for (const file of req.files) created.push(await mediaService.processUpload(file, { folderId: req.body.folderId || null, user: req.user }));
        await hooks.run('media.uploaded', { files: created.map((m) => ({ id: m.id, name: m.name })), user: req.user });
        res.status(201).json({ data: created.map((m) => m.toPublicJSON()) });
      } catch (e) {
        next(e);
      }
    }));
  },

  async update(req, res) {
    const m = await mediaService.update(req.params.id, req.body);
    res.json({ data: m.toPublicJSON(), message: 'File updated.' });
  },

  /** Make the sizes of one image again (Media Library → file → Regenerate sizes). */
  async regenerate(req, res) {
    const m = await mediaService.regenerate(req.params.id);
    res.json({ data: m.toPublicJSON(), message: `${Object.keys(m.formats || {}).length} size(s) made.` });
  },

  /** "Delete" → Move to Trash (the file stays on disk until permanently deleted). */
  async remove(req, res) {
    const m = await mediaService.trash(req.params.id, { user: req.user });
    trashService.invalidate();
    res.json({ ok: true, message: `“${m.name}” moved to the Trash.`, undo: `/admin/media/${m.id}/restore` });
  },

  async restore(req, res) {
    const m = await mediaService.restore(req.params.id);
    trashService.invalidate();
    const message = `“${m.name}” restored.`;
    if (req.get('x-requested-with') === 'fetch' || req.is('application/json')) return res.json({ ok: true, message, data: m.toPublicJSON() });
    req.flash('success', message);
    res.redirect('/admin/media?folder=trash');
  },

  async destroyPermanently(req, res) {
    trashService.assertCanDeletePermanently(req.user);
    const m = await mediaService.destroyPermanently(req.params.id);
    trashService.invalidate();
    const message = `“${m.name}” permanently deleted.`;
    if (req.get('x-requested-with') === 'fetch' || req.is('application/json')) return res.json({ ok: true, message });
    req.flash('success', message);
    res.redirect('/admin/media?folder=trash');
  },

  async emptyTrash(req, res) {
    const removed = await trashService.empty(req.user, { type: 'media' });
    req.flash('success', removed ? `Trash emptied — ${removed} file(s) permanently deleted.` : 'The media Trash is already empty.');
    res.redirect('/admin/media?folder=trash');
  },

  async createFolder(req, res) {
    const f = await mediaService.createFolder(req.body);
    if (req.is('application/json')) return res.status(201).json({ data: f });
    req.flash('success', `Folder "${f.name}" created.`);
    res.redirect(`/admin/media?folder=${f.id}`);
  },

  async renameFolder(req, res) {
    const f = await mediaService.renameFolder(req.params.id, req.body.name);
    req.flash('success', 'Folder renamed.');
    res.redirect(`/admin/media?folder=${f.id}`);
  },

  async removeFolder(req, res) {
    await mediaService.removeFolder(req.params.id);
    req.flash('success', 'Folder deleted — its files moved to the parent folder.');
    res.redirect('/admin/media');
  },
};

export default mediaController;
