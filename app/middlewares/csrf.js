/**
 * CSRF protection for the admin panel (synchronizer token stored in an
 * HTTP-only, SameSite=Strict cookie). Every state-changing request must echo
 * the token in `_csrf` (form field) or the `x-csrf-token` header (fetch).
 */
import config from '../config/index.js';
import { randomToken, safeEqual } from '../services/crypto.js';
import { HttpError } from '../services/errors.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function csrfProtection(req, res, next) {
  let token = req.cookies?.[config.auth.csrfCookieName];
  if (!token || token.length !== 64) {
    token = randomToken(32);
    res.cookie(config.auth.csrfCookieName, token, {
      httpOnly: true,
      secure: config.auth.cookieSecure,
      sameSite: 'strict',
      path: '/admin',
    });
    // A request that arrives without the cookie cannot be legitimate if it mutates.
    if (!SAFE.has(req.method)) return next(new HttpError(403, 'Your session form expired. Please reload the page and try again.'));
  }
  req.csrfToken = token;
  res.locals.csrfToken = token;
  if (SAFE.has(req.method)) return next();

  // Multipart uploads are sent with fetch(), so they carry the token in the header.
  const sent = req.get('x-csrf-token') || req.body?._csrf;
  if (!sent || !safeEqual(sent, token)) {
    return next(new HttpError(403, 'Invalid CSRF token. Please reload the page and try again.'));
  }
  if (req.body && typeof req.body === 'object') delete req.body._csrf;
  next();
}
