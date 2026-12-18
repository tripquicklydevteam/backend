/**
 * API Version Router middleware: resolves /api/:version, rejects inactive
 * versions, advertises deprecation (RFC 8594 Deprecation/Sunset/Link headers)
 * and applies the version's own rate limit.
 */
import versionService from '../services/versionService.js';
import { HttpError } from '../services/errors.js';

export async function resolveApiVersion(req, res, next) {
  const requested = req.params.version;
  const version = await versionService.resolve(requested);
  if (!version || version.status === 'inactive') {
    return next(new HttpError(404, `API version "${requested}" is not available.`));
  }
  req.apiVersion = version;
  res.set('X-API-Version', version.name);

  if (version.status === 'deprecated') {
    res.set('Deprecation', 'true');
    if (version.sunsetAt) res.set('Sunset', new Date(version.sunsetAt).toUTCString());
    const successor = await versionService.resolve('default');
    if (successor && successor.id !== version.id) res.set('Link', `</api/${successor.name}>; rel="successor-version"`);
    if (version.deprecationMessage) res.set('X-API-Deprecation-Message', version.deprecationMessage.replace(/[\r\n]/g, ' '));
  }

  const limiter = versionService.limiterFor(version);
  if (limiter) return limiter(req, res, next);
  next();
}
