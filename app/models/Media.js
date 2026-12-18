import { DataTypes, Model } from 'sequelize';
import { absoluteUrl } from '../services/richTextService.js';
import { publicFormats } from '../services/imageSizeService.js';

/** Uploaded asset (image / pdf / video) with metadata and generated thumbnail. */
export default function defineMedia(sequelize) {
  class Media extends Model {
    get kind() {
      if (this.mime?.startsWith('image/')) return 'image';
      if (this.mime?.startsWith('video/')) return 'video';
      if (this.mime === 'application/pdf') return 'pdf';
      return 'file';
    }

    toPublicJSON() {
      const { id, name, alternativeText, caption, width, height, mime, ext, size, url, thumbnailUrl, folderId, createdAt, updatedAt, deletedAt } = this;
      return {
        id, name, alternativeText, caption, width, height, mime, ext, size, url, thumbnailUrl, folderId, kind: this.kind, createdAt, updatedAt,
        ...(deletedAt ? { trashed: true, deletedAt, deletedById: this.deletedById ?? null } : {}),
        // Absolute URLs for React Native / Flutter / other origins.
        absoluteUrl: absoluteUrl(url),
        absoluteThumbnailUrl: absoluteUrl(thumbnailUrl),
        // Resized copies (Settings → Image sizes) and a ready-made srcset for <img srcset>.
        ...publicFormats(this, absoluteUrl),
        focalPoint: this.focalPoint || null,
      };
    }
  }
  Media.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(255), allowNull: false },
      fileName: { type: DataTypes.STRING(255), allowNull: false },
      ext: { type: DataTypes.STRING(20), allowNull: true },
      mime: { type: DataTypes.STRING(120), allowNull: false },
      size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      width: { type: DataTypes.INTEGER, allowNull: true },
      height: { type: DataTypes.INTEGER, allowNull: true },
      url: { type: DataTypes.STRING(500), allowNull: false },
      thumbnailUrl: { type: DataTypes.STRING(500), allowNull: true },
      formats: { type: DataTypes.JSON, allowNull: true }, // { key: { url, width, height, size, mime, ext, srcset, label } }
      focalPoint: { type: DataTypes.JSON, allowNull: true }, // { x, y } 0–1 — centre of interest for cropped sizes
      alternativeText: { type: DataTypes.STRING(500), allowNull: true },
      caption: { type: DataTypes.STRING(1000), allowNull: true },
      hash: { type: DataTypes.STRING(64), allowNull: true },
      folderId: { type: DataTypes.INTEGER, allowNull: true },
      uploadedById: { type: DataTypes.INTEGER, allowNull: true },
      deletedById: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      modelName: 'Media',
      tableName: 'media',
      indexes: [{ fields: ['folder_id'] }, { fields: ['mime'] }],
      // Trash: "Delete" only sets deleted_at and keeps the file on disk.
      paranoid: true,
    },
  );
  return Media;
}
