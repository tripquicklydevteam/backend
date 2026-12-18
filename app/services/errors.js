/** Typed HTTP errors understood by the global error handler. */
export class HttpError extends Error {
  constructor(status, message, details = undefined, name = undefined) {
    super(message);
    this.status = status;
    this.details = details;
    this.name = name || HttpError.nameFor(status);
    this.expose = true;
  }

  static nameFor(status) {
    return (
      {
        400: 'BadRequest', 401: 'Unauthorized', 403: 'Forbidden', 404: 'NotFound', 409: 'Conflict',
        410: 'Gone', 422: 'ValidationError', 423: 'Locked', 429: 'TooManyRequests',
      }[status] || 'Error'
    );
  }
}

export class ValidationError extends HttpError {
  /** @param {string|string[]|Record<string,string>} errors */
  constructor(errors, message = 'Validation failed') {
    super(422, message, { errors }, 'ValidationError');
  }
}

export class AuthError extends HttpError {
  constructor(message = 'Invalid credentials', status = 401) {
    super(status, message, undefined, status === 423 ? 'Locked' : 'Unauthorized');
  }
}

export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found`);
export const forbidden = (msg = 'You do not have permission to perform this action') => new HttpError(403, msg);
export const badRequest = (msg, details) => new HttpError(400, msg, details);
