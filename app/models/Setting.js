import { DataTypes, Model } from 'sequelize';

/** Generic key/value store for system settings (registration toggles, etc.). */
export default function defineSetting(sequelize) {
  class Setting extends Model {}
  Setting.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      key: { type: DataTypes.STRING(150), allowNull: false, unique: true },
      value: { type: DataTypes.JSON, allowNull: true },
    },
    { sequelize, modelName: 'Setting', tableName: 'settings' },
  );
  return Setting;
}
