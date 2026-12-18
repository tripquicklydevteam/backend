/**
 * API Explorer — runs one request against this server's own REST API (/api/…) on behalf of an admin user
 * and returns the response for the admin's JSON viewer.
 *
 * Safety:
 *  - Only paths under /api on this server (no other hosts: the URL is always http://127.0.0.1:<port>).
 *  - The caller's credentials are added on the server: the API secret and the admin's own API JWT never
 *    reach the browser. A custom Bearer token (e.g. a customer access token) can be pasted for testing.
 *  - Tokens, passwords, secrets and hashes in the response are masked before they are returned.
 *  - Responses are capped (MAX_RESPONSE_BYTES) and requests time out (TIMEOUT_MS).
 * Permission checks (api-explorer read / execute) are done by the controller.
 */
import config from '../config/index.js';
import authService from './authService.js';
import { HttpError, ValidationError } from './errors.js';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const AUTH_MODES = {
  me: 'My account (my role’s permissions)',
  public: 'Website / app (API secret only)',
  custom: 'Custom Bearer token',
};

const MAX_BODY_CHARS = 1024 * 1024; // request body sent to the API
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // response kept for the viewer
const MAX_TEXT_CHARS = 200_000; // non-JSON text shown
const TIMEOUT_MS = 30_000;
const MASK = '•••• hidden';

// Response keys whose values are masked (matched on the end of the key: accessToken, passwordHash, x-api-secret …).
const SENSITIVE_KEY = /(pass(word)?|secret|jwt|token|authorization|api[-_]?key|auth[-_]?key|otp|salt|hash|cookie)$/i;
// Response headers shown in the viewer (others are internal or irrelevant).
const SHOWN_HEADERS = ['content-type', 'content-length', 'content-disposition', 'x-api-version', 'x-api-endpoint', 'x-api-read-via', 'ratelimit', 'ratelimit-policy', 'retry-after', 'deprecation', 'sunset', 'link', 'x-api-deprecation-message', 'idempotency-key', 'idempotent-replayed', 'cart-token'];
// Request headers the admin may add.
const EXTRA_HEADERS = { cartToken: 'Cart-Token', idempotencyKey: 'Idempotency-Key' };

const baseUrl = () => `http://127.0.0.1:${config.port}`;

/** Only /api/… on this server; returns the normalised path + query. */
export function cleanPath(raw) {
  const p = String(raw ?? '').trim();
  const bad = (msg) => new ValidationError({ path: msg }, msg);
  if (!p) throw bad('Enter the API address, e.g. /api/v1/store/packages.');
  if (p.length > 2000) throw bad('The address is too long.');
  if (!p.startsWith('/api')) throw bad('The address must start with /api (only this server’s REST API can be opened).');
  if (/[\s\\]/.test(p) || p.includes('//')) throw bad('The address contains spaces, backslashes or "//".');
  if (/\/:[A-Za-z]/.test(p.split('?')[0])) throw bad('Fill in the path values first (the parts that start with ":", e.g. :plural or :key).');
  let url;
  try { url = new URL(p, baseUrl()); } catch { throw bad('Not a valid address.'); }
  if (url.origin !== baseUrl() || !/^\/api(\/|$)/.test(url.pathname)) throw bad('Only addresses under /api can be opened.');
  return `${url.pathname}${url.search}`;
}

/** Mask sensitive values anywhere in a JSON value. */
export function redact(value, depth = 0) {
  if (depth > 64 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_KEY.test(k) && v !== null && v !== '' && typeof v !== 'boolean' ? MASK : redact(v, depth + 1);
  }
  return out;
}

/** Mask "key": "value" pairs with sensitive keys in raw text (JSON cut at the size cap, other text answers). */
const SENSITIVE_PAIR = /"([A-Za-z0-9_-]*(?:password|secret|jwt|token|authorization|api[-_]?key|auth[-_]?key|otp|salt|hash|cookie))"(\s*:\s*)"(?:[^"\\]|\\.)*"/gi;
export const redactText = (text) => String(text).replace(SENSITIVE_PAIR, `"$1"$2"${MASK}"`);

function parseBody(method, raw) {
  if (method === 'GET') return undefined;
  const text = typeof raw === 'string' ? raw.trim() : raw && typeof raw === 'object' ? JSON.stringify(raw) : '';
  if (!text) return undefined;
  if (text.length > MAX_BODY_CHARS) throw new ValidationError({ body: 'The request body is larger than 1 MB.' }, 'The request body is larger than 1 MB.');
  try {
    return JSON.stringify(JSON.parse(text));
  } catch (err) {
    const msg = `The request body is not valid JSON: ${String(err.message).slice(0, 160)}`;
    throw new ValidationError({ body: msg }, msg);
  }
}

function headerValue(v, name) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (s.length > 4096 || /[\r\n]/.test(s)) throw new ValidationError({ [name]: `${name} is not a valid header value.` }, `${name} is not a valid header value.`);
  return s;
}

/** Read the response body up to the cap. → { buf, size, truncated } */
async function readCapped(res) {
  if (!res.body) return { buf: Buffer.alloc(0), size: 0, truncated: false };
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_RESPONSE_BYTES) { truncated = true; await reader.cancel().catch(() => {}); break; }
    chunks.push(value);
  }
  return { buf: Buffer.concat(chunks), size, truncated };
}

export const apiExplorerService = {
  /**
   * @param {object} user          the signed-in admin (req.user)
   * @param {object} input         { method, path, body, auth: me|public|custom, token, cartToken, idempotencyKey }
   */
  async run(user, input = {}) {
    const method = String(input.method || 'GET').toUpperCase();
    if (!METHODS.includes(method)) throw new ValidationError({ method: 'Choose GET, POST, PUT, PATCH or DELETE.' }, 'Choose GET, POST, PUT, PATCH or DELETE.');
    const path = cleanPath(input.path);
    const auth = Object.hasOwn(AUTH_MODES, input.auth) ? input.auth : 'me';
    const body = parseBody(method, input.body);

    const headers = { Accept: 'application/json', 'User-Agent': 'TripQuickly-API-Explorer' };
    if (config.security.apiSecret) headers['x-api-secret'] = config.security.apiSecret;
    if (auth === 'me') headers.Authorization = `Bearer ${authService.signApiJwt(user)}`;
    if (auth === 'custom') {
      const t = headerValue(String(input.token || '').replace(/^Bearer\s+/i, ''), 'Token');
      if (!t) throw new ValidationError({ token: 'Paste the Bearer token to send.' }, 'Paste the Bearer token to send.');
      headers.Authorization = `Bearer ${t}`;
    }
    for (const [key, name] of Object.entries(EXTRA_HEADERS)) {
      const v = headerValue(input[key], name);
      if (v) headers[name] = v;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const started = Date.now();
    let res;
    try {
      res = await fetch(`${baseUrl()}${path}`, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      throw new HttpError(504, timeout ? `The API did not answer within ${TIMEOUT_MS / 1000} seconds.` : 'The API could not be reached from the server.');
    }
    const { buf, size, truncated } = await readCapped(res);
    const durationMs = Date.now() - started;

    const shownHeaders = {};
    for (const name of SHOWN_HEADERS) {
      const v = res.headers.get(name);
      if (v !== null) shownHeaders[name] = name === 'cart-token' ? MASK : v;
    }
    const contentType = res.headers.get('content-type') || '';
    const out = {
      request: { method, path, auth, authLabel: AUTH_MODES[auth] },
      status: res.status,
      statusText: res.statusText,
      ok: res.ok,
      durationMs,
      size,
      truncated,
      headers: shownHeaders,
      contentType,
      kind: 'empty',
    };
    if (!buf.length) return out;

    if (/json/i.test(contentType) && !truncated) {
      try {
        out.kind = 'json';
        out.json = redact(JSON.parse(buf.toString('utf8')));
        return out;
      } catch { /* not JSON after all → shown as text */ }
    }
    if (/^(text\/|application\/(json|xml|javascript))/i.test(contentType) || (!contentType && buf.length)) {
      const text = redactText(buf.toString('utf8'));
      out.kind = 'text';
      out.text = text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n… (cut)` : text;
      if (truncated) out.note = `The response is larger than ${MAX_RESPONSE_BYTES / 1024 / 1024} MB — only the first part is shown, as text.`;
      return out;
    }
    out.kind = 'binary';
    out.note = `Binary response (${contentType || 'unknown type'}). Not shown in the viewer.`;
    return out;
  },
};

export default apiExplorerService;
