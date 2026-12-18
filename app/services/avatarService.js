/**
 * Profile photos. Stored as regular Media records (so thumbnails are generated)
 * in an auto-created "Avatars" folder. Uploading your own photo does not
 * require Media Library permissions.
 */
import multer from 'multer';
import config from '../config/index.js';
import { Media, MediaFolder, User } from '../models/index.js';
import mediaService from './mediaService.js';
import hooks from './hooks.js';
import { HttpError, badRequest, notFound } from './errors.js';

const AVATAR_FOLDER = 'Avatars';
const AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const MAX_BYTES = 5 * 1024 * 1024;

// Reuse the media library's disk storage (dated folders, random names).
const storage = mediaService.storage;

export const avatarUpload = multer({
  storage,
  limits: { fileSize: Math.min(MAX_BYTES, config.uploads.maxBytes), files: 1 },
  fileFilter(req, file, cb) {
    if (AVATAR_MIMES.has(file.mimetype)) return cb(null, true);
    return cb(new HttpError(415, 'Profile photos must be JPG, PNG, WebP, GIF or AVIF images.'));
  },
}).single('avatar');

async function avatarFolderId() {
  const [folder] = await MediaFolder.findOrCreate({ where: { name: AVATAR_FOLDER, parentId: null }, defaults: { name: AVATAR_FOLDER, parentId: null } });
  return folder.id;
}

export const avatarService = {
  /** Replace a user's photo with an uploaded file; the previous photo is deleted. */
  async set(userId, file, { actor = null } = {}) {
    if (!file) throw badRequest('Choose an image to upload.');
    const user = await User.findByPk(userId);
    if (!user) throw notFound('User');
    const media = await mediaService.processUpload(file, { folderId: await avatarFolderId(), user: actor });
    const previous = user.avatarId;
    user.avatarId = media.id;
    await user.save();
    if (previous) await this.removeMedia(previous);
    await hooks.run('user.avatarChanged', { user, actor, media: { id: media.id, name: media.name } });
    return media;
  },

  async clear(userId, { actor = null } = {}) {
    const user = await User.findByPk(userId);
    if (!user) throw notFound('User');
    const previous = user.avatarId;
    if (!previous) return;
    user.avatarId = null;
    await user.save();
    await this.removeMedia(previous);
    await hooks.run('user.avatarChanged', { user, actor, media: null });
  },

  /** Delete an old avatar file, but only if it lives in the Avatars folder and nobody else uses it. */
  async removeMedia(mediaId) {
    const media = await Media.findByPk(mediaId, { include: [{ model: MediaFolder, as: 'folder' }] });
    if (!media || media.folder?.name !== AVATAR_FOLDER) return;
    if (await User.count({ where: { avatarId: mediaId } })) return;
    await mediaService.remove(mediaId).catch(() => {});
  },
};

export default avatarService;
