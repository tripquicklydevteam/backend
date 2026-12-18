/**
 * API Token Validator / API secret guard for the public REST API.
 *
 * Accepted credentials (first match wins):
 *  1. `Authorization: Bearer tq_...`      → scoped API token (IP allowlist, expiry, usage log)
 *  2. `Authorization: Bearer <API_SECRET>` → shared secret (read published content)
 *  3. `Authorization: Bearer <customer access token>` → signed-in customer (/api/:v/customer/login…);
 *     the x-api-secret header is still required when API_SECRET is set (website / app + customer)
 *  4. `Authorization: Bearer <user JWT>`   → end-user JWT from /api/:v/auth/local (role permissions)
 *  5. `x-api-secret: <API_SECRET>`         → shared secret
 * When API_SECRET is configured, anonymous requests are rejected (anti-scraping).
 */
import config from '../config/index.js';
import apiTokenService from '../services/apiTokenService.js';
import authService from '../services/authService.js';
import requestContext, { clientIp } from '../services/requestContext.js';
import { safeEqual } from '../services/crypto.js';
import { HttpError } from '../services/errors.js';

// Customer access tokens are checked by API Endpoint Management (customer sign-in); registered at start-up.
let customerVerifier = null;
export function useCustomerTokenVerifier(fn) { customerVerifier = fn; }
/** A JWT whose payload says typ "customer" (checked properly by the verifier). */
function looksLikeCustomerToken(t) {
  const parts = String(t).split('.');
  if (parts.length !== 3) return false;
  try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))?.typ === 'customer'; } catch { return false; }
}

export async function apiAuthenticate(req, res, next) {
  // Runs once per request (the versioned API router and a module's own router may both call it).
  if (req.apiAuthDone) return next();
  req.apiAuthDone = true;
  const secret = config.security.apiSecret;
  const bearer = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '')?.[1]?.trim();
  const secretHeader = req.get('x-api-secret');
  req.apiAuth = { kind: 'anonymous' };

  if (bearer && apiTokenService.looksLikeToken(bearer)) {
    const token = await apiTokenService.verify(bearer, clientIp(req));
    req.apiAuth = { kind: 'token', token };
    requestContext.set({ apiToken: { id: token.id, name: token.name } });
    const started = Date.now();
    res.on('finish', () =>
      apiTokenService.recordUsage(token, {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        apiVersion: req.apiVersion?.name,
        statusCode: res.statusCode,
        ip: clientIp(req),
        userAgent: req.get('user-agent'),
        durationMs: Date.now() - started,
      }),
    );
    return next();
  }

  if (bearer && secret && safeEqual(bearer, secret)) {
    req.apiAuth = { kind: 'secret' };
    return next();
  }

  if (bearer && looksLikeCustomerToken(bearer)) {
    const found = customerVerifier ? await customerVerifier(bearer) : null;
    if (!found) throw new HttpError(401, 'Invalid or expired access token. Refresh it or sign in again.');
    req.apiAuth = { kind: 'customer', customer: found.account, sid: found.sid };
    req.customer = found.account;
    requestContext.set({ customer: { id: found.account.id } });
  } else if (bearer) {
    const user = await authService.userFromApiJwt(bearer);
    if (!user) throw new HttpError(401, 'Invalid or expired bearer token.');
    req.apiAuth = { kind: 'user', user };
    req.apiUser = user;
    requestContext.set({ user: { id: user.id, email: user.email, role: user.role?.code } });
  }

  if (secretHeader !== undefined) {
    if (!secret || !safeEqual(secretHeader, secret)) throw new HttpError(401, 'Invalid API secret.');
    if (req.apiAuth.kind === 'anonymous') req.apiAuth = { kind: 'secret' };
  }

  if (req.apiAuth.kind === 'customer' && secret && secretHeader === undefined) {
    throw new HttpError(401, 'Missing API secret. Send the x-api-secret header together with the customer access token.');
  }

  if (req.apiAuth.kind === 'anonymous' && secret) {
    throw new HttpError(401, 'Missing API credentials. Send an x-api-secret header or a Bearer token.');
  }
  next();
}
