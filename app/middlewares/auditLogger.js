/**
 * Request-level audit middleware. Emits an `http.mutation` hook for every
 * state-changing admin/API request once the response is finished. The
 * audit-log plugin decides (by its configuration) whether to persist it — it
 * always persists denied (401/403) attempts.
 */
import hooks from '../services/hooks.js';
import { clientIp } from '../services/requestContext.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function auditLogger(req, res, next) {
  if (!MUTATING.has(req.method)) return next();
  const started = Date.now();
  res.on('finish', () => {
    hooks.emit('http.mutation', {
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Date.now() - started,
      ip: clientIp(req),
      userAgent: req.get('user-agent'),
      user: req.user ? { id: req.user.id, email: req.user.email } : null,
      apiToken: req.apiAuth?.token ? { id: req.apiAuth.token.id, name: req.apiAuth.token.name } : null,
    });
  });
  next();
}
