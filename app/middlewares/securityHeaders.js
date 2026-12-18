/** Extra security headers on top of Helmet. */

/** Admin pages must never be cached by shared caches / back-forward cache. */
export function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store, max-age=0');
  res.set('Pragma', 'no-cache');
  next();
}

/**
 * Uploaded files are user-controlled: forbid script execution (e.g. inside
 * SVGs) and MIME sniffing when they are opened directly.
 */
export function uploadHeaders(res) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
}

/** JSON-only responses for the API surface. */
export function apiHeaders(req, res, next) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'no-store');
  next();
}
