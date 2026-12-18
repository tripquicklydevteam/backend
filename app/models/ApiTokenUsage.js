import { DataTypes, Model } from 'sequelize';

/** One row per API request authenticated with a token (usage log). */
export default function defineApiTokenUsage(sequelize) {
  class ApiTokenUsage extends Model {}
  ApiTokenUsage.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      tokenId: { type: DataTypes.INTEGER, allowNull: false },
      method: { type: DataTypes.STRING(10), allowNull: false },
      path: { type: DataTypes.STRING(500), allowNull: false },
      apiVersion: { type: DataTypes.STRING(20), allowNull: true },
      statusCode: { type: DataTypes.INTEGER, allowNull: true },
      ip: { type: DataTypes.STRING(64), allowNull: true },
      userAgent: { type: DataTypes.STRING(300), allowNull: true },
      durationMs: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      modelName: 'ApiTokenUsage',
      tableName: 'api_token_usages',
      updatedAt: false,
      indexes: [{ fields: ['token_id', 'created_at'] }],
    },
  );
  return ApiTokenUsage;
}
