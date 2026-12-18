/** 404 + global error handler (HTML for the admin panel, JSON for the API). */
import config from '../config/index.js';
import { HttpError } from '../services/errors.js';
import { wantsJson } from './auth.js';
import crypto from 'node:crypto';
import hooks from '../services/hooks.js';

export function notFoundHandler(req, res, next) {
  next(new HttpError(404, 'Page not found'));
}

/** Translate Sequelize / multer errors into HttpErrors. */
function normalize(err) {
  if (err instanceof HttpError) return err;
  if (err?.name === 'SequelizeValidationError' || err?.name === 'SequelizeUniqueConstraintError') {
    const errors = Object.fromEntries((err.errors || []).map((e) => [e.path || 'value', e.message]));
    const e = new HttpError(422, err.name === 'SequelizeUniqueConstraintError' ? 'A record with this value already exists.' : 'Validation failed.', { errors }, 'ValidationError');
    return e;
  }
  if (err?.name === 'MulterError') {
    return new HttpError(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, err.code === 'LIMIT_FILE_SIZE' ? 'File is too large.' : err.message);
  }
  if (err?.type === 'entity.too.large') return new HttpError(413, 'Request body is too large.');
  if (err?.type === 'entity.parse.failed') return new HttpError(400, 'Malformed JSON body.');
  const status = err?.status && err.status < 500 ? err.status : 500;
  // Client errors (4xx, e.g. body-parser 415) keep their message; server errors are hidden when hardened.
  const message = status < 500 || !config.hardened ? err?.message || 'Internal server error' : 'Internal server error';
  const wrapped = new HttpError(status, message);
  wrapped.expose = status < 500;
  wrapped.original = err;
  return wrapped;
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(rawErr, req, res, next) {
  const err = normalize(rawErr);
  // Reference shown on the error page / API answer; the Error Log plugin stores the entry under it.
  const reference = crypto.randomBytes(4).toString('hex');
  hooks.emit('error.captured', { reference, err: rawErr, status: err.status, message: err.message, req });
  if (err.status >= 500) console.error('[error]', rawErr);
  if (res.headersSent) return;

  const isApi = req.originalUrl.startsWith('/api');
  if (isApi || wantsJson(req)) {
    return res.status(err.status).json({
      data: null,
      error: { status: err.status, name: err.name, message: err.message, details: err.status >= 500 ? { ...(err.details || {}), reference } : err.details || {} },
    });
  }
  res.status(err.status).render('errors/error', {
    title: err.status === 404 ? 'Not found' : err.status === 403 ? 'Access denied' : 'Something went wrong',
    status: err.status,
    message: err.message,
    details: err.details,
    stack: config.debug && !config.hardened && err.status >= 500 ? rawErr?.stack : null, // DEBUG (Development only)
    reference: err.status >= 500 ? reference : null,
  });
}
