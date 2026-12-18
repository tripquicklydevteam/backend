import { DataTypes, Model } from 'sequelize';

export const THEME_DEFAULTS = Object.freeze({
  primaryColor: '#4f46e5',
  secondaryColor: '#0ea5e9',
  sidebarColor: '#0f1117',
  surfaceColor: '#ffffff',
  fontFamily: 'Inter',
  baseFontSize: 14,
  density: 'comfortable',
  mode: 'system',
  borderRadius: 10,
  sidebarStyle: 'adaptive',
});

export const THEME_FONTS = ['Inter', 'Plus Jakarta Sans', 'Roboto', 'JetBrains Mono', 'IBM Plex Sans', 'DM Sans', 'System UI'];
export const THEME_DENSITIES = ['compact', 'comfortable', 'spacious'];
export const THEME_MODES = ['light', 'dark', 'system'];
/** adaptive = the sidebar follows light / dark mode; color = always the Sidebar colour. */
export const THEME_SIDEBAR_STYLES = ['adaptive', 'color'];

const hex = { is: /^#[0-9a-fA-F]{6}$/ };

/** Singleton row (id = 1) holding the admin UI theme. */
export default function defineThemeSetting(sequelize) {
  class ThemeSetting extends Model {}
  ThemeSetting.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      primaryColor: { type: DataTypes.STRING(7), allowNull: false, defaultValue: THEME_DEFAULTS.primaryColor, validate: hex },
      secondaryColor: { type: DataTypes.STRING(7), allowNull: false, defaultValue: THEME_DEFAULTS.secondaryColor, validate: hex },
      sidebarColor: { type: DataTypes.STRING(7), allowNull: false, defaultValue: THEME_DEFAULTS.sidebarColor, validate: hex },
      surfaceColor: { type: DataTypes.STRING(7), allowNull: false, defaultValue: THEME_DEFAULTS.surfaceColor, validate: hex },
      fontFamily: { type: DataTypes.STRING(60), allowNull: false, defaultValue: THEME_DEFAULTS.fontFamily, validate: { isIn: [THEME_FONTS] } },
      baseFontSize: { type: DataTypes.INTEGER, allowNull: false, defaultValue: THEME_DEFAULTS.baseFontSize, validate: { min: 12, max: 18 } },
      density: { type: DataTypes.STRING(20), allowNull: false, defaultValue: THEME_DEFAULTS.density, validate: { isIn: [THEME_DENSITIES] } },
      mode: { type: DataTypes.STRING(10), allowNull: false, defaultValue: THEME_DEFAULTS.mode, validate: { isIn: [THEME_MODES] } },
      borderRadius: { type: DataTypes.INTEGER, allowNull: false, defaultValue: THEME_DEFAULTS.borderRadius, validate: { min: 0, max: 20 } },
      sidebarStyle: { type: DataTypes.STRING(12), allowNull: false, defaultValue: THEME_DEFAULTS.sidebarStyle, validate: { isIn: [THEME_SIDEBAR_STYLES] } },
    },
    { sequelize, modelName: 'ThemeSetting', tableName: 'theme_settings' },
  );
  return ThemeSetting;
}
