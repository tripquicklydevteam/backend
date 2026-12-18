/**
 * /account/* — public pages for customers (no admin sign-in), e.g. the page a customer opens from a
 * reset / set-password link shared by staff. Same CSRF, flash and branding as the sign-in pages.
 */
import express from 'express';
import { loadAdminUser } from '../middlewares/auth.js';
import { csrfProtection } from '../middlewares/csrf.js';
import { flash } from '../middlewares/flash.js';
import { viewLocals } from '../middlewares/locals.js';
import { noStore } from '../middlewares/securityHeaders.js';
import { authLimiter } from '../config/security.js';

export function buildAccountRouter({ plugins }) {
  const router = express.Router();
  router.use(noStore);
  router.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); res.set('Referrer-Policy', 'no-referrer'); next(); }); // the link carries a token
  router.use(authLimiter);
  router.use(loadAdminUser);
  router.use(csrfProtection);
  router.use(flash);
  router.use(viewLocals);
  plugins.mountPublic(router);
  return router;
}

export default buildAccountRouter;
