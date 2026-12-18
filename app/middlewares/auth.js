/** Admin session middlewares (JWT in HTTP-only cookie). */
import config from '../config/index.js';
import authService from '../services/authService.js';
import requestContext from '../services/requestContext.js';

export const wantsJson = (req) =>
  req.xhr || req.get('accept')?.includes('application/json') || req.is('application/json') || req.get('x-requested-with') === 'fetch';

/** Populate req.user when a valid session cookie is present. */
export async function loadAdminUser(req, res, next) {
  const token = req.cookies?.[config.auth.cookieName];
  req.user = token ? await authService.userFromSession(token) : null;
  if (token && !req.user) res.clearCookie(config.auth.cookieName, { path: '/' });
  if (req.user) requestContext.set({ user: { id: req.user.id, email: req.user.email, role: req.user.role?.code } });
  next();
}

/** Require an authenticated admin-panel user. */
export function requireAdmin(req, res, next) {
  if (req.user) return next();
  if (wantsJson(req)) return res.status(401).json({ error: { status: 401, message: 'Authentication required.' } });
  const nextUrl = req.method === 'GET' ? `?next=${encodeURIComponent(req.originalUrl)}` : '';
  return res.redirect(`/admin/auth/login${nextUrl}`);
}

export function redirectIfAuthenticated(req, res, next) {
  if (req.user) return res.redirect('/admin');
  next();
}

/** Only allow internal redirects after login. */
export function safeNext(value) {
  const v = String(value || '');
  return v.startsWith('/admin') && !v.startsWith('//') && !v.includes('\\') ? v : '/admin';
}
