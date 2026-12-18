import { DataTypes, Model } from 'sequelize';

/** Admin + API users. Secrets are hidden by the default scope. */
export default function defineUser(sequelize) {
  class User extends Model {
    get fullName() {
      return [this.firstname, this.lastname].filter(Boolean).join(' ') || this.email;
    }

    /** Safe JSON representation for APIs / views. */
    get initials() {
      const first = (this.firstname || this.email || '?')[0] || '?';
      const last = this.lastname ? this.lastname[0] : '';
      return `${first}${last}`.toUpperCase();
    }

    /** Thumbnail (or original) URL of the profile photo, if any. */
    get avatarUrl() {
      return this.avatar ? this.avatar.thumbnailUrl || this.avatar.url : null;
    }

    toSafeJSON() {
      const { id, firstname, lastname, email, username, isActive, roleId, lastLoginAt, createdAt, updatedAt } = this;
      return {
        id, firstname, lastname, email, username, isActive, roleId, lastLoginAt, createdAt, updatedAt,
        avatar: this.avatar ? { id: this.avatar.id, url: this.avatar.url, thumbnailUrl: this.avatar.thumbnailUrl } : null,
        role: this.role ? { id: this.role.id, name: this.role.name, code: this.role.code } : undefined,
      };
    }
  }

  User.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      firstname: { type: DataTypes.STRING(120), allowNull: true },
      lastname: { type: DataTypes.STRING(120), allowNull: true },
      email: { type: DataTypes.STRING(190), allowNull: false, unique: true, validate: { isEmail: true } },
      username: { type: DataTypes.STRING(120), allowNull: true, unique: true },
      passwordHash: { type: DataTypes.STRING(255), allowNull: false },
      roleId: { type: DataTypes.INTEGER, allowNull: false },
      /** Profile photo (Media id). */
      avatarId: { type: DataTypes.INTEGER, allowNull: true },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      lastLoginAt: { type: DataTypes.DATE, allowNull: true },
      passwordChangedAt: { type: DataTypes.DATE, allowNull: true },
      failedLoginAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lockedUntil: { type: DataTypes.DATE, allowNull: true },
      /** Incremented on password change / forced logout to revoke all issued JWTs. */
      tokenVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      createdById: { type: DataTypes.INTEGER, allowNull: true }, // who added this user (role hierarchy)
      resetTokenHash: { type: DataTypes.STRING(128), allowNull: true },
      resetTokenExpiresAt: { type: DataTypes.DATE, allowNull: true },
      preferences: { type: DataTypes.JSON, allowNull: true },
    },
    {
      sequelize,
      modelName: 'User',
      tableName: 'users',
      defaultScope: { attributes: { exclude: ['passwordHash', 'resetTokenHash'] } },
      scopes: { withSecrets: { attributes: { include: ['passwordHash', 'resetTokenHash'] } } },
      hooks: {
        beforeValidate(user) {
          if (user.email) user.email = String(user.email).trim().toLowerCase();
          if (user.username === '') user.username = null;
        },
      },
    },
  );
  return User;
}
