import { DataTypes, Model } from 'sequelize';

/** Persisted enabled-flag + configuration for each plugin. */
export default function definePluginState(sequelize) {
  class PluginState extends Model {}
  PluginState.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      config: { type: DataTypes.JSON, allowNull: true },
    },
    { sequelize, modelName: 'PluginState', tableName: 'plugin_states' },
  );
  return PluginState;
}
