/** /admin/auth/* — public authentication routes (CSRF-protected forms). */
import express from 'express';
import { authLimiter } from '../config/security.js';
import { redirectIfAuthenticated } from '../middlewares/auth.js';
import authController from '../controllers/authController.js';

export function buildAuthRouter() {
  const router = express.Router();
  router.get('/login', redirectIfAuthenticated, authController.loginForm);
  router.post('/login', authLimiter, authController.login);
  router.post('/logout', authController.logout);

  router.get('/register', redirectIfAuthenticated, authController.registerForm);
  router.post('/register', authLimiter, authController.register);

  router.get('/forgot-password', authController.forgotForm);
  router.post('/forgot-password', authLimiter, authController.forgot);
  router.get('/reset-password', authController.resetForm);
  router.post('/reset-password', authLimiter, authController.reset);

  router.get('/change-password', authController.changeForm);
  router.post('/change-password', authLimiter, authController.change);
  return router;
}

export default buildAuthRouter;
