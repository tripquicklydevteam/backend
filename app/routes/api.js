/**
 * Versioned REST API router.
 *
 *  GET    /api                               available versions
 *  GET    /api/:version                      version info + exposed endpoints
 *  POST   /api/:version/auth/local           end-user login → JWT
 *  POST   /api/:version/auth/register        end-user registration (toggle in Settings)
 *  POST   /api/:version/auth/forgot-password  { email } → emails a reset link to the website
 *  POST   /api/:version/auth/reset-password   { email, token, password, passwordConfirmation } → jwt
 *  POST   /api/:version/auth/change-password  (user JWT) { currentPassword, password, passwordConfirmation }
 *  GET    /api/:version/auth/password-rules   rules to show on sign-up / reset forms
 *  GET    /api/:version/users/me
 *  GET    /api/:version/media[/:id]
 *  GET    /api/:version/:plural              list   (filters, sort, pagination, populate, q)
 *  GET    /api/:version/:plural/:idOrSlug    one
 *  POST   /api/:version/:plural              create
 *  PUT    /api/:version/:plural/:id          update (PATCH alias)
 *  DELETE /api/:version/:plural/:id          move to Trash (soft delete — restorable)
 *  POST   /api/:version/:plural/:id/restore  restore from Trash
 *  POST   /api/:version/:plural/:id/publish | /unpublish   (publish body { publishAt } = schedule)
 *  GET|PUT|DELETE /api/:version/:singular    single types (+ POST /:singular/publish)
 *
 *  Module sections (API Endpoint Management): /api/:version/store, /hotels, /referrals, /agents, /contact
 *  — the same routers as the old addresses /api/store, /api/hotels, /api/store/referrals, /api/store/agents, /api/contact.
 *
 * `:version` may be "v1", "v2", … or the aliases "default" / "latest".
 */
import express from 'express';
import { apiCors, apiLimiter, authLimiter } from '../config/security.js';
import { apiHeaders } from '../middlewares/securityHeaders.js';
import { resolveApiVersion } from '../middlewares/apiVersion.js';
import { apiAuthenticate } from '../middlewares/apiAuth.js';
import { auditLogger } from '../middlewares/auditLogger.js';
import apiController from '../controllers/apiController.js';

export function buildApiRouter({ plugins = null } = {}) {
  const router = express.Router();
  router.use(apiCors());
  router.use(apiHeaders);
  // Payment webhooks are not rate-limited (as at the old address /api/store/webhooks/…).
  router.use((req, res, next) => (/\/webhooks\//.test(req.path) ? next() : apiLimiter(req, res, next)));

  router.get('/', apiController.versions);

  const v = express.Router({ mergeParams: true });
  v.use(auditLogger);
  // Module sections (store, hotels, referrals, agents, contact, customer …) before the content routes, so their
  // names are never read as content types. Each checks the API secret itself — after its payment webhooks.
  for (const s of plugins?.apiSections?.() || []) {
    if (!s.router) continue;
    v.use(`/${s.key}`, plugins.guardFor(s.key), s.router);
  }
  v.use(apiAuthenticate);
  if (plugins?.coreGuard) v.use(plugins.coreGuard()); // endpoint switches for sign-in, media and content routes

  v.get('/', apiController.info);
  v.post('/auth/local', authLimiter, apiController.login);
  v.post('/auth/register', authLimiter, apiController.register);
  v.post('/auth/forgot-password', authLimiter, apiController.forgotPassword);
  v.post('/auth/reset-password', authLimiter, apiController.resetPassword);
  v.post('/auth/change-password', authLimiter, apiController.changePassword);
  v.get('/auth/password-rules', apiController.passwordRules);
  v.get('/users/me', apiController.me);
  v.get('/media', apiController.mediaList);
  v.get('/media/:id', apiController.mediaOne);

  v.get('/:resource', apiController.find);
  v.post('/:resource', apiController.create);
  v.put('/:resource', apiController.upsertSingle);
  v.delete('/:resource', apiController.remove);
  v.post('/:resource/publish', apiController.publish);
  v.post('/:resource/unpublish', apiController.publish);

  v.get('/:resource/:id', apiController.findOne);
  v.put('/:resource/:id', apiController.update);
  v.patch('/:resource/:id', apiController.update);
  v.delete('/:resource/:id', apiController.remove);
  v.post('/:resource/:id/publish', apiController.publish);
  v.post('/:resource/:id/unpublish', apiController.publish);
  v.post('/:resource/:id/restore', apiController.restore);

  router.use('/:version', resolveApiVersion, v);
  router.use((req, res) => res.status(404).json({ data: null, error: { status: 404, name: 'NotFound', message: 'Endpoint not found' } }));
  return router;
}

export default buildApiRouter;
