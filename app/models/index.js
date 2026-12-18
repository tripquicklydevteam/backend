/**
 * Core model loader + associations.
 * Plugins register their own models through the plugin manager; dynamic
 * content-type models live in ./registry.js.
 */
import sequelize from '../config/database.js';
import defineUser from './User.js';
import defineRole from './Role.js';
import definePermission from './Permission.js';
import defineContentType from './ContentType.js';
import defineComponent from './Component.js';
import defineApiVersion from './ApiVersion.js';
import defineApiToken from './ApiToken.js';
import defineApiTokenUsage from './ApiTokenUsage.js';
import defineMedia from './Media.js';
import defineMediaFolder from './MediaFolder.js';
import defineThemeSetting from './ThemeSetting.js';
import defineSetting from './Setting.js';
import definePluginState from './PluginState.js';

export const User = defineUser(sequelize);
export const Role = defineRole(sequelize);
export const Permission = definePermission(sequelize);
export const ContentType = defineContentType(sequelize);
export const Component = defineComponent(sequelize);
export const ApiVersion = defineApiVersion(sequelize);
export const ApiToken = defineApiToken(sequelize);
export const ApiTokenUsage = defineApiTokenUsage(sequelize);
export const Media = defineMedia(sequelize);
export const MediaFolder = defineMediaFolder(sequelize);
export const ThemeSetting = defineThemeSetting(sequelize);
export const Setting = defineSetting(sequelize);
export const PluginState = definePluginState(sequelize);

// ── Associations (no DB-level FK constraints: keeps dialect portability and
//    lets SQLite rebuild tables during schema alters safely) ──────────────────
const noFk = { constraints: false };
Role.hasMany(User, { foreignKey: 'roleId', as: 'users', ...noFk });
User.belongsTo(Role, { foreignKey: 'roleId', as: 'role', ...noFk });
Role.hasMany(Permission, { foreignKey: 'roleId', as: 'permissions', ...noFk });
Permission.belongsTo(Role, { foreignKey: 'roleId', as: 'role', ...noFk });
ApiToken.hasMany(ApiTokenUsage, { foreignKey: 'tokenId', as: 'usages', ...noFk });
ApiTokenUsage.belongsTo(ApiToken, { foreignKey: 'tokenId', as: 'token', ...noFk });
ApiToken.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy', ...noFk });
MediaFolder.hasMany(Media, { foreignKey: 'folderId', as: 'files', ...noFk });
Media.belongsTo(MediaFolder, { foreignKey: 'folderId', as: 'folder', ...noFk });
MediaFolder.hasMany(MediaFolder, { foreignKey: 'parentId', as: 'children', ...noFk });
MediaFolder.belongsTo(MediaFolder, { foreignKey: 'parentId', as: 'parent', ...noFk });
Media.belongsTo(User, { foreignKey: 'uploadedById', as: 'uploadedBy', ...noFk });
User.belongsTo(Media, { foreignKey: 'avatarId', as: 'avatar', ...noFk });

export const models = {
  User, Role, Permission, ContentType, Component, ApiVersion, ApiToken, ApiTokenUsage,
  Media, MediaFolder, ThemeSetting, Setting, PluginState,
};

export { sequelize };
export default models;
