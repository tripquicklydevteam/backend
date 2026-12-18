import { DataTypes, Model } from 'sequelize';

/**
 * Reusable field group (e.g. shared.seo, travel.itinerary-day).
 * Component values are stored as JSON on the owning entry's row, so
 * creating/editing a component never requires DDL.
 */
export default function defineComponent(sequelize) {
  class Component extends Model {}
  Component.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      uid: { type: DataTypes.STRING(150), allowNull: false, unique: true },
      category: { type: DataTypes.STRING(80), allowNull: false },
      name: { type: DataTypes.STRING(80), allowNull: false },
      displayName: { type: DataTypes.STRING(150), allowNull: false },
      description: { type: DataTypes.STRING(500), allowNull: true },
      icon: { type: DataTypes.STRING(40), allowNull: true },
      attributes: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
    },
    { sequelize, modelName: 'Component', tableName: 'components' },
  );
  return Component;
}
