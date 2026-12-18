import { DataTypes, Model } from 'sequelize';

/**
 * An admin-managed public API version (/api/v1, /api/v2 ...).
 *  status         active | deprecated | inactive
 *  contentTypes   null → expose every type, otherwise an array of content-type uids
 *  schemaSnapshot null → live schema; otherwise { uid: { attributes: {...} } } frozen field set
 */
export default function defineApiVersion(sequelize) {
  class ApiVersion extends Model {}
  ApiVersion.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(20), allowNull: false, unique: true, validate: { is: /^v[0-9]+(\.[0-9]+)?$/ } },
      label: { type: DataTypes.STRING(120), allowNull: true },
      description: { type: DataTypes.STRING(500), allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active', validate: { isIn: [['active', 'deprecated', 'inactive']] } },
      isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      rateLimitWindowMs: { type: DataTypes.INTEGER, allowNull: true },
      rateLimitMax: { type: DataTypes.INTEGER, allowNull: true },
      contentTypes: { type: DataTypes.JSON, allowNull: true },
      schemaSnapshot: { type: DataTypes.JSON, allowNull: true },
      snapshotAt: { type: DataTypes.DATE, allowNull: true },
      sunsetAt: { type: DataTypes.DATE, allowNull: true },
      deprecationMessage: { type: DataTypes.STRING(500), allowNull: true },
    },
    { sequelize, modelName: 'ApiVersion', tableName: 'api_versions' },
  );
  return ApiVersion;
}
