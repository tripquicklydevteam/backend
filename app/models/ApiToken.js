import { DataTypes, Model } from 'sequelize';

/**
 * Scoped API tokens. Only an HMAC of the token is stored; the plain value
 * is displayed exactly once at creation time.
 *  type         read-only | full-access | custom
 *  permissions  (custom) { "<content-type uid>": ["read","create","update","delete","publish"] }
 *  ipAllowlist  ["203.0.113.4", "10.0.0.0/8"] — empty/null = any IP
 */
export default function defineApiToken(sequelize) {
  class ApiToken extends Model {
    get isExpired() {
      return Boolean(this.expiresAt && new Date(this.expiresAt).getTime() < Date.now());
    }
  }
  ApiToken.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(150), allowNull: false },
      description: { type: DataTypes.STRING(500), allowNull: true },
      type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'read-only', validate: { isIn: [['read-only', 'full-access', 'custom']] } },
      tokenHash: { type: DataTypes.STRING(128), allowNull: false, unique: true },
      tokenPrefix: { type: DataTypes.STRING(20), allowNull: false },
      permissions: { type: DataTypes.JSON, allowNull: true },
      ipAllowlist: { type: DataTypes.JSON, allowNull: true },
      expiresAt: { type: DataTypes.DATE, allowNull: true },
      lastUsedAt: { type: DataTypes.DATE, allowNull: true },
      usageCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      createdById: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      modelName: 'ApiToken',
      tableName: 'api_tokens',
      defaultScope: { attributes: { exclude: ['tokenHash'] } },
    },
  );
  return ApiToken;
}
