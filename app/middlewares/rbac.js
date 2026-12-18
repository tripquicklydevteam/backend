/** Role-based access control middleware for admin routes. */
import permissionService from '../services/permissionService.js';
import registry from '../models/registry.js';
import { forbidden, notFound } from '../services/errors.js';

/**
 * @param {string} action
 * @param {string|((req) => string)} subject  static subject or resolver (e.g. req => req.params.uid)
 */
export function can(action, subject) {
  return async (req, res, next) => {
    const subj = typeof subject === 'function' ? subject(req) : subject;
    if (!(await permissionService.can(req.user, action, subj))) {
      return next(forbidden(`You need the "${action}" permission on "${subj}".`));
    }
    next();
  };
}

/** Super Admin only. */
export function superAdminOnly(req, res, next) {
  if (req.user?.role?.code === 'super-admin') return next();
  next(forbidden('Only a Super Admin can do this.'));
}

/** Resolve :uid to a registered content type (404 otherwise). */
export function contentTypeParam(req, res, next) {
  const entry = registry.get(req.params.uid);
  if (!entry) return next(notFound('Content type'));
  req.contentType = entry.schema;
  next();
}
