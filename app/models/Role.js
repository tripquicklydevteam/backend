import { DataTypes, Model } from 'sequelize';

/**
 * Roles. `code` is the stable machine identifier:
 * super-admin | admin | editor | author | authenticated (+ custom roles).
 * `adminAccess` controls whether the role may sign into the admin panel.
 */
/** Default levels (higher = more senior). A user manages only users and roles BELOW their own level. */
export const DEFAULT_ROLE_LEVELS = { 'super-admin': 100, admin: 80, editor: 50, author: 30, authenticated: 10 };
export const roleRank = (role) => (role ? (role.level ?? DEFAULT_ROLE_LEVELS[role.code] ?? 20) : 0);

export default function defineRole(sequelize) {
  class Role extends Model {
    get isSuperAdmin() {
      return this.code === 'super-admin';
    }

    /** Level used for the hierarchy (Super Admin 100 › Admin 80 › Editor 50 › Author 30 …). */
    get rank() {
      return roleRank(this);
    }
  }
  Role.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      code: { type: DataTypes.STRING(120), allowNull: false, unique: true, validate: { is: /^[a-z0-9-]+$/ } },
      description: { type: DataTypes.STRING(500), allowNull: true },
      isSystem: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      adminAccess: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      level: { type: DataTypes.INTEGER, allowNull: true }, // hierarchy level 1–100 (null = default for the code)
      createdById: { type: DataTypes.INTEGER, allowNull: true },
    },
    { sequelize, modelName: 'Role', tableName: 'roles' },
  );
  return Role;
}
