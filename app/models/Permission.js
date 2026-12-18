import { DataTypes, Model } from 'sequelize';

/**
 * A single granted permission: (role, subject, action [, conditions]).
 *  subject = content-type uid (e.g. "blog") or a system subject ("schema", "plugins", "users" ...)
 *  action  = create | read | update | delete | publish | manage
 *  conditions = optional array, e.g. ["isCreator"] restricts to entries the user created.
 */
export default function definePermission(sequelize) {
  class Permission extends Model {}
  Permission.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      roleId: { type: DataTypes.INTEGER, allowNull: false },
      subject: { type: DataTypes.STRING(150), allowNull: false },
      action: { type: DataTypes.STRING(40), allowNull: false },
      conditions: { type: DataTypes.JSON, allowNull: true },
    },
    {
      sequelize,
      modelName: 'Permission',
      tableName: 'permissions',
      indexes: [{ unique: true, fields: ['role_id', 'subject', 'action'] }],
    },
  );
  return Permission;
}
