/** /admin/* — server-rendered admin dashboard (MVC). */
import express from 'express';
import { loadAdminUser, requireAdmin } from '../middlewares/auth.js';
import { csrfProtection } from '../middlewares/csrf.js';
import { flash } from '../middlewares/flash.js';
import { viewLocals } from '../middlewares/locals.js';
import { noStore } from '../middlewares/securityHeaders.js';
import { auditLogger } from '../middlewares/auditLogger.js';
import { can, contentTypeParam } from '../middlewares/rbac.js';
import { buildAuthRouter } from './auth.js';
import adminController from '../controllers/adminController.js';
import contentBuilderController from '../controllers/contentBuilderController.js';
import dynamicContentController from '../controllers/dynamicContentController.js';
import mediaController from '../controllers/mediaController.js';
import userController from '../controllers/userController.js';
import roleController from '../controllers/roleController.js';
import settingsController from '../controllers/settingsController.js';
import demoDataController from '../controllers/demoDataController.js';
import apiManagementController from '../controllers/apiManagementController.js';
import apiExplorerController from '../controllers/apiExplorerController.js';
import trashController from '../controllers/trashController.js';
import dataTransferController from '../controllers/dataTransferController.js';

const byUid = (req) => req.params.uid;

export function buildAdminRouter({ plugins }) {
  const router = express.Router();

  // Theme CSS is cacheable and public (versioned URL).
  router.get('/theme.css', settingsController.themeCss);

  router.use(noStore);
  router.use(loadAdminUser);
  router.use(csrfProtection);
  router.use(flash);
  router.use(viewLocals);
  router.use(auditLogger);

  // ── Public (pre-session) ──
  router.use('/auth', buildAuthRouter());
  plugins.mountPreAuth(router);

  // ── Everything below requires a session ──
  router.use(requireAdmin);

  router.get('/', adminController.dashboard);
  router.get('/search', adminController.search);
  router.get('/trash', trashController.page);
  router.post('/trash/empty', trashController.empty);
  router.get('/profile', adminController.profile);
  router.post('/profile', adminController.updateProfile);
  router.post('/profile/password', adminController.changePassword);
  router.post('/profile/avatar', adminController.uploadAvatar);
  router.post('/profile/avatar/delete', adminController.removeAvatar);

  // Import / Export (every section checks its own permissions)
  router.get('/data', dataTransferController.page);
  router.get('/data/:key/info', dataTransferController.info);
  router.get('/data/:key/export', dataTransferController.exportFile);
  router.get('/data/:key/template', dataTransferController.template);
  router.post('/data/:key/import', dataTransferController.importFile);

  // Content-Type Builder
  const schema = can('manage', 'schema');
  router.get('/builder', schema, contentBuilderController.page);
  router.post('/builder/content-types', schema, contentBuilderController.createType);
  router.put('/builder/order', schema, contentBuilderController.reorderTypes);
  router.put('/builder/content-types/:uid', schema, contentBuilderController.updateType);
  router.delete('/builder/content-types/:uid', schema, contentBuilderController.deleteType);
  router.post('/builder/components', schema, contentBuilderController.createComponent);
  router.put('/builder/components/:uid', schema, contentBuilderController.updateComponent);
  router.delete('/builder/components/:uid', schema, contentBuilderController.deleteComponent);

  // Content Manager (order matters: static segments before :id)
  const readType = [contentTypeParam, can('read', byUid)];
  router.get('/content/:uid', ...readType, dynamicContentController.list);
  router.get('/content/:uid/new', ...readType, dynamicContentController.newForm);
  router.get('/content/:uid/relation-options', ...readType, dynamicContentController.relationOptions);
  router.post('/content/:uid', contentTypeParam, dynamicContentController.create);
  router.post('/content/:uid/single', contentTypeParam, dynamicContentController.saveSingle);
  // Trash (WordPress-style): delete = move to Trash; restore; Super Admin-only permanent delete.
  router.post('/content/:uid/enum-values', contentTypeParam, dynamicContentController.addEnumValue); // add an Enumeration value from the entry editor
  router.post('/content/:uid/bulk-trash', contentTypeParam, dynamicContentController.bulkTrash);
  router.post('/content/:uid/trash/bulk', contentTypeParam, dynamicContentController.bulkTrashAction);
  router.post('/content/:uid/trash/empty', contentTypeParam, dynamicContentController.emptyTrash);
  router.get('/content/:uid/:id', ...readType, dynamicContentController.editForm);
  router.put('/content/:uid/:id', contentTypeParam, dynamicContentController.update);
  router.post('/content/:uid/:id', contentTypeParam, dynamicContentController.update);
  router.post('/content/:uid/:id/delete', contentTypeParam, dynamicContentController.remove);
  router.delete('/content/:uid/:id', contentTypeParam, dynamicContentController.remove);
  router.post('/content/:uid/:id/restore', contentTypeParam, dynamicContentController.restore);
  router.post('/content/:uid/:id/duplicate', contentTypeParam, dynamicContentController.duplicate);
  router.post('/content/:uid/:id/featured', contentTypeParam, dynamicContentController.featured);
  router.post('/content/:uid/:id/delete-permanently', contentTypeParam, dynamicContentController.destroyPermanently);
  router.post('/content/:uid/:id/publish', contentTypeParam, dynamicContentController.setPublication);
  router.post('/content/:uid/:id/unpublish', contentTypeParam, dynamicContentController.setPublication);

  // Media Library
  router.get('/media', can('read', 'media'), mediaController.page);
  router.get('/media/api/list', can('read', 'media'), mediaController.apiList);
  router.post('/media/upload', can('create', 'media'), mediaController.upload);
  router.put('/media/:id', can('update', 'media'), mediaController.update);
  router.post('/media/:id/regenerate', can('update', 'media'), mediaController.regenerate);
  router.delete('/media/:id', can('delete', 'media'), mediaController.remove);
  router.post('/media/trash/empty', can('delete', 'media'), mediaController.emptyTrash);
  router.post('/media/:id/restore', can('delete', 'media'), mediaController.restore);
  router.post('/media/:id/delete-permanently', can('delete', 'media'), mediaController.destroyPermanently);
  router.post('/media/folders', can('create', 'media'), mediaController.createFolder);
  router.post('/media/folders/:id/rename', can('update', 'media'), mediaController.renameFolder);
  router.post('/media/folders/:id/delete', can('delete', 'media'), mediaController.removeFolder);

  // Users
  router.get('/users', can('read', 'users'), userController.list);
  router.get('/users/new', can('create', 'users'), userController.newForm);
  router.post('/users', can('create', 'users'), userController.create);
  router.get('/users/:id', can('read', 'users'), userController.editForm);
  router.post('/users/:id', can('update', 'users'), userController.update);
  router.post('/users/:id/delete', can('delete', 'users'), userController.remove);
  router.post('/users/:id/unlock', can('update', 'users'), userController.unlock);
  router.post('/users/:id/avatar', can('update', 'users'), userController.uploadAvatar);
  router.post('/users/:id/avatar/delete', can('update', 'users'), userController.removeAvatar);
  router.post('/users/:id/revoke-sessions', can('update', 'users'), userController.revokeSessions);
  router.post('/users/:id/send-reset', can('update', 'users'), userController.sendReset);
  router.post('/users/:id/cancel-reset', can('update', 'users'), userController.cancelReset);

  // Roles & permissions
  router.get('/roles', can('read', 'roles'), roleController.list);
  router.get('/roles/new', can('manage', 'roles'), roleController.newForm);
  router.post('/roles', can('manage', 'roles'), roleController.create);
  router.get('/roles/:id', can('read', 'roles'), roleController.editForm);
  router.post('/roles/:id', can('manage', 'roles'), roleController.update);
  router.post('/roles/:id/delete', can('manage', 'roles'), roleController.remove);

  // API versions & tokens
  router.get('/api-versions', can('read', 'api'), apiManagementController.versions);
  router.post('/api-versions', can('manage', 'api'), apiManagementController.createVersion);
  router.post('/api-versions/:id', can('manage', 'api'), apiManagementController.updateVersion);
  router.post('/api-versions/:id/default', can('manage', 'api'), apiManagementController.setDefaultVersion);
  router.post('/api-versions/:id/snapshot', can('manage', 'api'), apiManagementController.snapshotVersion);
  router.post('/api-versions/:id/delete', can('manage', 'api'), apiManagementController.deleteVersion);
  // API Explorer ("Open REST API"): see live responses. GET needs read; other methods are checked in the controller (execute).
  router.get('/api-explorer', can('read', 'api-explorer'), apiExplorerController.page);
  router.post('/api-explorer/run', can('read', 'api-explorer'), apiExplorerController.limiter, apiExplorerController.run);
  router.get('/api-tokens', can('read', 'api'), apiManagementController.tokens);
  router.post('/api-tokens', can('manage', 'api'), apiManagementController.createToken);
  router.get('/api-tokens/:id/usage', can('read', 'api'), apiManagementController.tokenUsage);
  router.post('/api-tokens/:id/regenerate', can('manage', 'api'), apiManagementController.regenerateToken);
  router.post('/api-tokens/:id/toggle', can('manage', 'api'), apiManagementController.toggleToken);
  router.post('/api-tokens/:id/delete', can('manage', 'api'), apiManagementController.deleteToken);

  // Settings & theme
  const settings = can('manage', 'settings');
  router.get('/settings', settings, settingsController.general);
  router.post('/settings', settings, settingsController.saveGeneral);
  router.get('/settings/image-sizes', settings, settingsController.imageSizes);
  router.post('/settings/image-sizes', settings, settingsController.saveImageSizes);
  router.post('/settings/image-sizes/regenerate', settings, settingsController.regenerateImages);
  router.get('/settings/image-sizes/regenerate', settings, settingsController.regenerateStatus);
  router.get('/settings/theme', settings, settingsController.theme);
  router.post('/settings/theme', settings, settingsController.saveTheme);
  router.post('/settings/theme/reset', settings, settingsController.resetTheme);
  router.get('/settings/demo-data', settings, demoDataController.page);
  router.post('/settings/demo-data/import', settings, demoDataController.import);
  router.post('/settings/demo-data/clear', settings, demoDataController.clear);
  router.post('/settings/demo-data/save', settings, demoDataController.save);

  // Plugins
  router.get('/plugins', can('manage', 'plugins'), adminController.plugins);
  router.post('/plugins/:name/toggle', can('manage', 'plugins'), adminController.togglePlugin);
  plugins.mount(router);

  return router;
}

export default buildAdminRouter;
