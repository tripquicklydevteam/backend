/**
 * Security middleware factories: Helmet (CSP), CORS and rate limiters.
 */
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import config from './index.js';

export function helmetMiddleware() {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        // Inline style attributes are used by the theme customiser previews.
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
        'img-src': ["'self'", 'data:', 'blob:'],
        'media-src': ["'self'", 'blob:'],
        'connect-src': ["'self'"],
        'frame-ancestors': ["'none'"],
        'form-action': ["'self'"],
        // Only on an https:// site: on http:// it would turn every file request into https:// and break the page.
        'upgrade-insecure-requests': config.hardened && config.https ? [] : null,
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' }, // uploaded media is consumed by front-ends
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: config.hardened && config.https ? { maxAge: 31_536_000, includeSubDomains: true } : false, // never on http://
  });
}

/** CORS for the public REST API (admin panel is same-origin and needs none). */
export function apiCors() {
  const origins = config.security.corsOrigins;
  return cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true); // server-to-server / curl
      if (origins.includes('*') || origins.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // Cart-Token: store cart (/api/v1/store/…), which runs behind this router too.
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-secret', 'Accept-Version', 'Cart-Token', 'Idempotency-Key'],
    exposedHeaders: ['Deprecation', 'Sunset', 'Link', 'RateLimit', 'RateLimit-Policy', 'Retry-After', 'X-API-Version', 'X-API-Endpoint', 'Cart-Token', 'Idempotency-Key', 'Idempotent-Replayed'],
    maxAge: 600,
  });
}

const jsonLimitHandler = (req, res) =>
  res.status(429).json({ data: null, error: { status: 429, name: 'TooManyRequests', message: 'Too many requests, slow down.', details: {} } });

const apiLimiterOnce = rateLimit({
  windowMs: config.security.rateLimitWindowMs,
  limit: config.security.rateLimitMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: jsonLimitHandler,
});
/** Counts a request once even when the API router and a module's own router both apply it. */
export const apiLimiter = (req, res, next) => {
  if (req.apiLimited) return next();
  req.apiLimited = true;
  return apiLimiterOnce(req, res, next);
};

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.security.authRateLimitMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler(req, res) {
    if (req.accepts(['html', 'json']) === 'json' || req.originalUrl.startsWith('/api')) return jsonLimitHandler(req, res);
    res.status(429).render('errors/error', { title: 'Too many attempts', status: 429, message: 'Too many attempts. Please wait a few minutes and try again.' });
  },
});

/** Create a limiter at runtime (per-API-version limits). */
export function createLimiter({ windowMs, limit, keyPrefix }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: jsonLimitHandler,
    keyGenerator: (req) => `${keyPrefix}:${req.ip}`,
    validate: { creationStack: false },
  });
}
