import { DataTypes, Model } from 'sequelize';

/**
 * Schema definition of a dynamic Collection Type or Single Type.
 * `attributes` is an ordered object: { fieldName: { type, required, ...options } }.
 * `collectionName` is the logical (un-prefixed) table name; physical = DB_TABLE_PREFIX + collectionName.
 */
export default function defineContentType(sequelize) {
  class ContentType extends Model {
    get isSingle() {
      return this.kind === 'singleType';
    }
  }
  ContentType.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      uid: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'collectionType', validate: { isIn: [['collectionType', 'singleType']] } },
      displayName: { type: DataTypes.STRING(150), allowNull: false },
      singularName: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      pluralName: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      collectionName: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      description: { type: DataTypes.STRING(500), allowNull: true },
      icon: { type: DataTypes.STRING(40), allowNull: true },
      draftAndPublish: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      attributes: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
      isSystem: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      /** Display order in the admin panel (sidebar, dashboard, builder). Set by drag & drop. */
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'ContentType', tableName: 'content_types' },
  );
  return ContentType;
}
