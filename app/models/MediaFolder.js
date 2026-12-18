import { DataTypes, Model } from 'sequelize';

/** Hierarchical folders for the media library. */
export default function defineMediaFolder(sequelize) {
  class MediaFolder extends Model {}
  MediaFolder.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(150), allowNull: false },
      parentId: { type: DataTypes.INTEGER, allowNull: true },
    },
    { sequelize, modelName: 'MediaFolder', tableName: 'media_folders' },
  );
  return MediaFolder;
}
