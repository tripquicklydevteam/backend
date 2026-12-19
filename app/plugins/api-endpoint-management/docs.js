/**
 * API Endpoint Management — live documentation and Postman files.
 *
 * Built on every download from the endpoint registry + the switches of the chosen API version:
 * endpoints that are switched off (or whose plugin is off) are left out. Nothing is stored or cached.
 *   markdown(model)            → API.md
 *   docx(model)                → API.docx (Word; see docx.js — no extra npm package)
 *   postmanCollection(model)   → Postman Collection v2.1
 *   postmanEnvironment(model)  → Postman Environment (secrets empty)
 *   openApi(model)             → OpenAPI 3.0 (Swagger / Redoc / code generators)
 */
import { createHash } from 'node:crypto';
import { BLOCKS } from '../website/blocks.js';
import config from '../../config/index.js';
import { ENDPOINTS, SECTIONS, fullPath, legacyPath } from './registry.js';
import { markdownToDocx } from './docx.js';
import { buildGroups, applyRename, GROUP_VARS } from './groups.js';

export const ACCESS_LABEL = {
  public: 'Public — website / app with the API secret',
  customer: 'Signed-in customer (Bearer access token)',
  user: 'Signed-in user (Bearer access token from Sign in)',
  content: 'By the content type permissions of the caller’s role (Roles & Permissions)',
  webhook: 'Payment gateway — checked by signature, no API secret',
};

export const REQUEST_HEADERS = [
  ['x-api-secret', 'The API secret (API_SECRET in the server .env). Needed on every call when it is set — always set in Production — unless a Bearer token is sent.', 'Every call from the website / app'],
  ['Authorization', 'Bearer <access_token> of the signed-in customer (POST /customer/login with phone + password, or POST /customer/login/otp → /login/verify with phone + SMS code), or Bearer <user_token> of a CMS user (POST /auth/local), or an API token tq_….', 'Signed-in calls'],
  ['Content-Type', 'application/json', 'POST / PUT / PATCH with a body'],
  ['Cart-Token', 'Cart token from the Cart-Token response header of POST /store/cart. Where a header cannot be set, send ?cart_token=… or "cartToken" in the JSON body instead.', 'Store cart and checkout'],
  ['Idempotency-Key', 'A new UUID per action (keep it when retrying the same action). The same key + same request returns the first answer again (Idempotent-Replayed: true) instead of a second order / booking / payment; a different request with a used key → 422; still running → 409. Kept 24 hours.', 'Endpoints marked “Idempotency-Key” (checkout, hotel booking, payments)'],
  ['X-Razorpay-Signature', 'Sent by Razorpay.', 'Webhook only'],
];
export const RESPONSE_HEADERS = [
  ['X-API-Version', 'The API version that answered (e.g. v1).'],
  ['X-API-Endpoint', 'The endpoint id from this document (e.g. store.cart.add).'],
  ['RateLimit / RateLimit-Policy / Retry-After', 'Requests left in the window; seconds to wait after a 429.'],
  ['Deprecation, Link', 'On old addresses (/api/store/…, /api/hotels/…): Link points to the new address.'],
  ['Cart-Token', 'Store cart token (cart endpoints).'],
  ['Idempotency-Key, Idempotent-Replayed', 'Echo of the key; “true” when the answer is a replay of the first request.'],
  ['Cache-Control: no-store, X-Content-Type-Options: nosniff', 'Answers are never cached; security header.'],
];

/** Postman variables — the same names in the collection and the environment. */
export const POSTMAN_VARS = [
  { key: 'base_url', description: 'Server address without /api, e.g. http://localhost:1337', base: true },
  { key: 'api_version', description: 'API version, e.g. v1 (or default / latest)', version: true },
  { key: 'api_secret', description: 'API_SECRET from the server .env (x-api-secret header)', secret: true },
  { key: 'customer_phone', description: 'Mobile number of a TEST customer (in Development / UAT a test number of Email & SMS settings)' },
  { key: 'customer_password', description: 'Password of that test customer', secret: true },
  { key: 'otp_code', description: 'The SMS code (Development with OTP_BYPASS=true: any code of the right length)' },
  { key: 'access_token', description: 'Customer access token (15 minutes)', filledBy: 'Register / sign in: verify code, Refresh', secret: true },
  { key: 'refresh_token', description: 'Customer refresh token (rotates on every refresh)', filledBy: 'Register / sign in: verify code, Refresh', secret: true },
  { key: 'customer_id', description: 'Signed-in customer id', filledBy: 'Verify code, The signed-in customer' },
  { key: 'access_token_expires', description: 'When the access token expires (used for the automatic refresh)', filledBy: 'Verify code, Refresh' },
  { cms: true, key: 'login_identifier', description: 'Email of a TEST CMS user for POST /auth/local (never a real customer)' },
  { cms: true, key: 'login_password', description: 'Password of that CMS user', secret: true },
  { cms: true, key: 'user_token', description: 'CMS user token (content writes, /users/me)', filledBy: 'CMS user sign-in', secret: true },
  { key: 'package_type', description: 'group-package | personal-package', value: 'group-package', filledBy: 'List packages' },
  { key: 'package_id', description: 'Package id or slug', filledBy: 'List packages' },
  { key: 'hotel_id', description: 'Hotel id or slug', filledBy: 'Search hotels' },
  { key: 'cart_token', description: 'Store cart', filledBy: 'Create a cart' },
  { key: 'cart_item_key', description: 'Last cart line', filledBy: 'Add to cart' },
  { key: 'order_key', description: 'Secret order key', filledBy: 'Place the order', secret: true },
  { key: 'booking_id', description: 'Hotel booking id', filledBy: 'Book a hotel' },
  { key: 'order_number', description: 'Package booking number (TQ-…)', filledBy: 'Place the order, My package bookings' },
  { key: 'booking_number', description: 'Hotel booking number (HB-…)', filledBy: 'Book a hotel, My hotel bookings' },
  { key: 'booking_key', description: 'Secret hotel booking key', filledBy: 'Book a hotel', secret: true },
  { key: 'wallet_key', description: 'Secret wallet key', filledBy: 'Place the order', secret: true },
  { key: 'payment_id', description: 'Razorpay payment id (pay_…)', filledBy: 'you (from Razorpay test mode)' },
  { key: 'coupon_code', description: 'A coupon code to test', value: 'WELCOME10' },
  { key: 'referral_code', description: 'A referral code to test', value: '' },
  { key: 'agent_code', description: 'An agent code to test', value: '' },
  { cms: true, key: 'reset_token', description: 'Token from a password-reset email' },
  ...GROUP_VARS, // filters and per-type ids of the 12 groups (groups.js)
];

export function rateLimits() {
  const s = config.security || {};
  return { windowSeconds: Math.round((s.rateLimitWindowMs || 60_000) / 1000), max: s.rateLimitMax || 300, authMax: s.authRateLimitMax || 20 };
}

/**
 * The live model: only endpoints that are on for this version (and whose plugin is on).
 * @param {{version: {id:number,name:string}, switches, manager?, baseUrl?}} o
 */
/** Customer sign-in settings of this server (no secrets) — shown in the documentation. */
export function customerSettings(c = config.customer || {}) {
  return { otpRequired: Boolean(c.otpRequired), loginOtpRequired: Boolean(c.loginOtpRequired), otpLogin: c.otpProvider !== 'none', provider: c.otpProvider, codeLength: c.otpLength, ttl: c.otpTtlSeconds, resend: c.otpResendSeconds, attempts: c.otpMaxAttempts, perHour: c.otpMaxPerHour, accessMinutes: c.accessTokenMinutes, refreshDays: c.refreshTokenDays, maxLogin: c.maxLoginAttempts, lockMinutes: c.lockMinutes };
}

export async function buildModel({ version, switches, manager = null, baseUrl = config.appUrl, fields = null, audience = 'full' }) {
  const edition = AUDIENCES[audience] || AUDIENCES.full;
  const state = await switches.stateFor(version.id);
  const pluginOn = (s) => !s.plugin || !manager?.isEnabled || Boolean(manager.isEnabled(s.plugin));
  const off = [];
  const sections = [];
  for (const s of SECTIONS) {
    const all = ENDPOINTS.filter((e) => e.section === s.key && edition.filter(e));
    const on = pluginOn(s);
    const kept = all.filter((e) => { const ok = on && state.get(e.id)?.enabled !== false; if (!ok) off.push(e.id); return ok; });
    // Response fields: the documented example leaves out what this version hides.
    const shaped = fields ? await Promise.all(kept.map(async (e) => ({ ...e, response: await fields.exampleFor(version, e) }))) : kept;
    // Reads are documented as POST + JSON body (GET still works).
    const endpoints = shaped.map(asPost);
    // The frontend edition has no CMS-user sign-in: the core section is only API info and media.
    const sec = audience === 'frontend' && s.key === 'core' ? { ...s, title: 'API info and media files', description: 'Version information and the media library (the images and files used by the content).' } : s;
    if (endpoints.length) sections.push({ ...sec, newBase: `/api/${version.name}${s.mount}`, legacyBase: s.legacy ? `/api${s.legacy}` : null, endpoints });
  }
  // Content types with configured response fields (shown in the Content section).
  const contentFields = [];
  if (fields) {
    for (const [target, cfg] of await fields.forVersion(version.id)) {
      if (target.startsWith('module:')) continue;
      const c = fields.normalize(cfg);
      // "All posts" and "Single post" have their own setting (an older setting counts for both).
      for (const [scope, label] of Object.entries(fields.SCOPES)) if (c?.[scope]) contentFields.push({ uid: target, scope: label, paths: fields.contentPaths(c[scope]) });
    }
  }
  // The 12 groups (Group Package, Personal Package, Hotel, Homestays & Villas, WooCommerce, Customer, Referral,
  // Travel Agent, Forms, Media, Others) — how the documents, Postman folders and OpenAPI tags are organised.
  const groups = buildGroups(sections.flatMap((s) => s.endpoints));
  return {
    contentFields, groups,
    title: edition.title, audience: AUDIENCES[audience] ? audience : 'full', version: version.name, baseUrl: String(baseUrl || '').replace(/\/$/, ''),
    generatedAt: new Date().toISOString(), rateLimits: rateLimits(), sections, customer: customerSettings(), env: config.envInfo?.label || config.appEnv || '',
    total: sections.reduce((n, s) => n + s.endpoints.length, 0), off,
  };
}

// ── Example values ────────────────────────────────────────────────────────────
const SAMPLE = {
  identifier: '{{login_identifier}}', password: '{{login_password}}', currentPassword: '{{login_password}}', email: 'ravi@example.com',
  firstname: 'Ravi', lastname: 'Kumar', username: 'ravi_k', token: '{{reset_token}}', passwordConfirmation: 'New#Pass2027',
  type: '{{package_type}}', travelDate: '2027-01-10', quantity: 2, persons: 2, name: 'Ravi Kumar', phone: '+919876543210',
  paymentMethod: 'razorpay', acceptTerms: true, customerNote: 'Window seat please', code: '{{coupon_code}}',
  orderKey: '{{order_key}}', razorpay_order_id: 'order_…', razorpay_payment_id: '{{payment_id}}', razorpay_signature: '…',
  reason: 'Change of plans', rating: 5, title: 'Wonderful trip', body: 'Everything was well organised.', tripType: 'family',
  hotelId: '{{hotel_id}}', checkIn: '2027-01-10', checkOut: '2027-01-12', rooms: [{ roomTypeId: 1, ratePlanId: 1, adults: 2, children: 0, childAges: [] }],
  coupon: '{{coupon_code}}', guests: [{ name: 'Ravi Kumar', age: 34 }], arrivalTime: '15:30', specialRequests: 'High floor', source: 'website',
  walletKey: '{{wallet_key}}', message: 'We are 4 people looking for a Kerala trip in January.', phone_no: '+919876543210', place: 'Pune', website: '',
  data: { title: 'Monsoon in Kerala', slug: 'monsoon-in-kerala' }, publishAt: '2026-12-01T09:00:00+05:30',
  'billing.firstName': 'Ravi', 'billing.lastName': 'Kumar', 'billing.phone': '+919876543210', 'billing.email': 'ravi@example.com',
  travellers: [{ name: 'Ravi Kumar', age: 34, gender: 'male' }, { name: 'Asha Kumar', age: 31, gender: 'female' }],
};
const CUSTOMER_SAMPLE = { phone: '{{customer_phone}}', password: '{{customer_password}}', code: '{{otp_code}}', refreshToken: '{{refresh_token}}', passwordConfirmation: '{{customer_password}}', firstName: 'Ravi', lastName: 'Kumar', email: 'ravi@example.com', purpose: 'login', all: false };
const SAFE_OPTIONAL = new Set(['quantity', 'lastName', 'email', 'travellers', 'customerNote', 'acceptTerms', 'guests', 'specialRequests', 'arrivalTime', 'reason', 'title', 'tripType', 'source', 'firstname', 'lastname', 'passwordConfirmation', 'place', 'phone_no']);
const PAYMENT_BY_ID = { 'store.checkout': 'pay_at_office', 'hotels.book': 'pay_at_hotel' };
const BY_ID = { 'referrals.validate': { code: '{{referral_code}}' }, 'referrals.apply': { code: '{{referral_code}}' }, 'auth.change': { password: 'New#Pass2027' }, 'auth.register': { email: '{{login_identifier}}' }, 'auth.reset': { email: '{{login_identifier}}' } };

/** Path parameter → Postman variable name (or null). */
function pathVar(e, name) {
  if (name === 'key') return /\/orders\//.test(e.path) ? 'order_key' : /\/bookings\//.test(e.path) ? 'booking_key' : /\/wallet\//.test(e.path) ? 'wallet_key' : /\/cart\/items\//.test(e.path) ? 'cart_item_key' : null;
  if (name === 'walletKey') return 'wallet_key';
  if (name === 'idOrSlug') return e.section === 'store' ? 'package_id' : e.section === 'hotels' ? 'hotel_id' : null;
  if (name === 'type' && e.section === 'store') return 'package_type';
  if (name === 'code') return e.section === 'agents' ? 'agent_code' : 'coupon_code';
  if (name === 'ref') return /hotel-bookings/.test(e.path) ? 'booking_number' : 'order_number';
  return null;
}
/** Example value of a path parameter: {{variable}} for Postman, <variable> for curl. */
export function paramExample(e, p, { postman = false } = {}) {
  const pre = e.preset?.[p.name]; // a group fills this value in (e.g. plural: group-packages)
  if (pre !== undefined) return postman ? String(pre) : String(pre).replace(/\{\{(\w+)\}\}/g, '<$1>');
  const v = pathVar(e, p.name);
  if (v) return postman ? `{{${v}}}` : `<${v}>`;
  if (p.example !== undefined) return String(p.example);
  return /id$/i.test(p.name) ? '1' : `<${p.name}>`;
}
/** Path after /api/{version}, with example values: /store/orders/{{order_key}} */
export function examplePath(e, version, opts = {}) {
  let p = fullPath(e, version).replace(new RegExp(`^/api/${version}`), '') || '/';
  for (const prm of e.params || []) p = p.replace(`:${prm.name}`, paramExample(e, prm, opts));
  return p;
}
/** Read examples worth sending in a POST body (page 1, 20 a page …). */
const READ_SAMPLE = { page: 1, pageSize: 20, perPage: 10, inline: false };
const QUERY_OBJECTS = {
  filters: 'Filters by field: { "title": { "$contains": "kerala" }, "slug": { "$eq": "kerala-backwaters" } }. Ops: $eq $ne $lt $lte $gt $gte $in $notIn $contains $startsWith $null.',
  pagination: 'Paging: { "page": 1, "pageSize": 25 } (max 100).',
};
/**
 * A read endpoint as documented: POST <postPath> with the path values and the query parameters in the JSON body
 * (GET <path> still works — `getPath`).
 */
export function asPost(e) {
  if (e.method !== 'GET' || !e.postPath) return e;
  const urlParams = (e.postPath.match(/:[a-zA-Z]+/g) || []).map((x) => x.slice(1));
  const moved = (e.params || []).filter((p) => !urlParams.includes(p.name)).map((p) => {
    const v = pathVar(e, p.name);
    return { ...p, required: true, ...(v ? { sampleVar: `{{${v}}}` } : {}), example: p.example ?? (v ? undefined : /id$/i.test(p.name) ? 1 : undefined) };
  });
  const body = [];
  for (const q of e.query || []) {
    if (q.name.includes('[')) {
      const base = q.name.split('[')[0];
      if (!body.some((x) => x.name === base)) body.push({ ...q, name: base, type: 'object', description: QUERY_OBJECTS[base] || q.description });
      continue;
    }
    for (const raw of q.name.split(' / ')) {
      const name = raw.trim();
      if (!name || /[\s()]/.test(name)) continue;
      const ex = q.example !== undefined && !q.name.includes(' / ') ? q.example : READ_SAMPLE[name];
      body.push({ ...q, name, ...(ex !== undefined ? { example: ex } : {}) });
    }
  }
  return { ...e, method: 'POST', path: e.postPath, getPath: e.path, params: (e.params || []).filter((p) => urlParams.includes(p.name)), query: [], body: [...moved, ...body], readAsPost: true };
}

/** JSON body with every required field (and harmless optional ones), plus the values a group fills in. */
export function exampleBody(e) {
  const out = exampleBodyBase(e);
  if (!out || !e.preset) return out;
  for (const [k, v] of Object.entries(e.preset)) {
    if ((e.params || []).some((p) => p.name === k)) continue; // in the address
    if (e.readAsPost || (e.body || []).some((f) => f.name.split(' / ').map((x) => x.trim()).includes(k))) out[k] = v;
  }
  return out;
}
function exampleBodyBase(e) {
  if (e.access === 'webhook') return { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_…', order_id: 'order_…', amount: 1050000 } } } };
  if (e.readAsPost && !e.body?.length) return {};
  if (!e.body?.length || e.contentType === 'multipart/form-data') return null;
  const out = {};
  for (const fld of e.body) {
    const names = fld.name.split(' / ').map((x) => x.trim());
    const prefix = names[0].includes('.') ? names[0].slice(0, names[0].lastIndexOf('.') + 1) : '';
    names.forEach((raw, i) => {
      const name = i > 0 && prefix && !raw.includes('.') ? `${prefix}${raw}` : raw;
      if (/[()\s]/.test(name)) return;
      const short = name.split('.').at(-1);
      // Optional fields: harmless ones are shown — but never on reads (lists / searches), where every extra field is a filter.
      if (!fld.required && fld.example === undefined && (e.readAsPost || !SAFE_OPTIONAL.has(short))) return;
      let v = e.section === 'customer' ? CUSTOMER_SAMPLE[name] : BY_ID[e.id]?.[name];
      if (v === undefined && name === 'paymentMethod') v = PAYMENT_BY_ID[e.id];
      if (v === undefined && fld.sampleVar) v = fld.sampleVar; // Postman variable (moved path value)
      if (v === undefined) v = fld.example !== undefined ? fld.example : SAMPLE[name] ?? SAMPLE[short];
      if (v === undefined && !fld.required) return;
      const num = fld.type === 'integer' || fld.type === 'number';
      if (v === undefined || (num && typeof v !== 'number' && !/^\{\{/.test(String(v)))) v = num ? 1 : fld.type === 'boolean' ? true : fld.type === 'array' ? [] : fld.type === 'object' ? {} : '…';
      const parts = name.split('.');
      let o = out; parts.slice(0, -1).forEach((k) => { o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; o = o[k]; });
      o[parts.at(-1)] = v;
    });
  }
  return out;
}
/** Which token a request sends: access_token (customer), user_token (CMS user) or none. */
const tokenVar = (e) => (e.access === 'customer' ? 'access_token' : e.user || e.access === 'user' || (e.access === 'content' && e.contentAction && e.contentAction !== 'read') ? 'user_token' : null);
const needsBearer = (e) => Boolean(tokenVar(e));

export function curlFor(e, m) {
  const path = examplePath(e, m.version);
  const lines = [`curl -X ${e.method} "${m.baseUrl}/api/${m.version}${path === '/' ? '' : path}"`];
  if (e.access === 'webhook') lines.push('  -H "X-Razorpay-Signature: <signature>"');
  else lines.push('  -H "x-api-secret: <api_secret>"');
  if (needsBearer(e)) lines.push(`  -H "Authorization: Bearer <${tokenVar(e)}>"`);
  if ((e.headers || []).includes('Cart-Token')) lines.push('  -H "Cart-Token: <cart_token>"');
  if (e.idempotent) lines.push('  -H "Idempotency-Key: <new-uuid>"');
  const b = exampleBody(e);
  if (b) lines.push('  -H "Content-Type: application/json"', `  -d '${JSON.stringify(b).replace(/\{\{(\w+)\}\}/g, '<$1>')}'`);
  if (e.produces === 'application/pdf') lines.push('  -o invoice.pdf');
  return applyRename(lines.join(' \\\n'), e.rename);
}

// ── Markdown ──────────────────────────────────────────────────────────────────
const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) => (rows.length ? `| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |\n${rows.map((r) => `| ${r.map(esc).join(' | ')} |`).join('\n')}\n` : '');
const fieldRows = (list) => list.map((x) => [`\`${x.name}\``, x.type, x.required ? 'yes' : 'no', `${x.description || ''}${x.example !== undefined ? ` e.g. \`${typeof x.example === 'string' ? x.example : JSON.stringify(x.example)}\`` : ''}`]);
const anchor = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ── Frontend edition ──────────────────────────────────────────────────────────
/**
 * Endpoints a website / mobile-app front end calls. Left out: CMS-user sign-in and account (team tools), content
 * writes (create / update / delete / publish — done in the CMS) and payment webhooks (server to server).
 */
export function forFrontend(e) {
  if (e.access === 'webhook' || e.access === 'user' || e.user) return false;
  if (e.access === 'content') return !e.contentAction || e.contentAction === 'read';
  return !e.id.startsWith('auth.');
}
/** Editions of the documentation. */
export const AUDIENCES = {
  full: { title: 'Trip Quickly API', filter: () => true },
  frontend: { title: 'Trip Quickly API — Frontend developer guide', filter: forFrontend },
};
/** Postman variables for an edition (the frontend one has no CMS-user sign-in). */
export const varsFor = (audience) => POSTMAN_VARS.filter((v) => audience !== 'frontend' || !v.cms);

const FE_CHAPTERS = ['How the frontend calls the API', 'Screens and the endpoints they use', 'Customer session and tokens', 'Package booking: cart, checkout and payment', 'Online payment with Razorpay', 'Hotel booking', 'Lists, filters and pagination', 'Images and media'];

/** Guide chapters of the frontend edition → [[title, lines]], only for what this version serves. */
function frontendGuide(m) {
  const all = new Map(m.sections.flatMap((s) => s.endpoints).map((e) => [e.id, e]));
  const has = (...ids) => ids.some((id) => all.has(id));
  const rel = (id) => { const e = all.get(id); return e ? fullPath(e, m.version).replace(`/api/${m.version}`, '') || '/' : null; };
  const P = (id) => { const e = all.get(id); return e ? `\`${e.method} ${rel(id)}\`` : null; };
  const list = (...ids) => ids.map(P).filter(Boolean).join(', ');
  const out = [];
  const ch = (title, lines) => out.push([title, lines]);

  ch(FE_CHAPTERS[0], [
    'The API secret identifies your website / app to this server. **Anything shipped to a browser or inside a mobile app can be read by anyone**, so the secret must stay on a server you control:',
    '',
    '- **Website:** call the API from server code (Next.js route handlers / server components, Nuxt server routes, SvelteKit `load`, an Express back end …). Browser code calls *your* server, which adds `x-api-secret` and forwards the request. Never put the secret in a `NEXT_PUBLIC_` / `VITE_` variable.',
    '- **Mobile app:** call the same small proxy on your back end, not this API directly.',
    `- **Base URL:** keep it in an environment variable (\`TQ_API_URL\`), e.g. \`${m.baseUrl}/api/${m.version}\` — one address per environment (Development, UAT, Production).`,
    '- **Every request is `POST` with a JSON body**, reads too (`{}` when there is nothing to send). The old `GET` addresses still answer the same.',
    '',
    '### 1. A pass-through proxy on your web server (Next.js example)',
    '',
    '```js',
    '// app/api/tq/[...path]/route.js — the browser calls /api/tq/<path>; this adds the secret on the server.',
    `const API = process.env.TQ_API_URL;        // e.g. https://cms.example.com/api/${m.version}`,
    'const SECRET = process.env.TQ_API_SECRET;  // server-only, never NEXT_PUBLIC_',
    "const FORWARD = ['authorization', 'cart-token', 'idempotency-key', 'content-type'];",
    "const RETURN = ['content-type', 'content-disposition', 'cart-token', 'retry-after', 'idempotent-replayed'];",
    '',
    'async function handler(req, { params }) {',
    '  const { path } = await params;',
    "  const headers = { 'x-api-secret': SECRET, accept: 'application/json' };",
    '  for (const h of FORWARD) { const v = req.headers.get(h); if (v) headers[h] = v; }',
    "  const res = await fetch(`${API}/${path.join('/')}${new URL(req.url).search}`, {",
    "    method: req.method, headers, cache: 'no-store',",
    "    body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.text(),",
    '  });',
    '  const out = new Headers();',
    '  for (const h of RETURN) { const v = res.headers.get(h); if (v) out.set(h, v); }',
    '  return new Response(res.body, { status: res.status, headers: out });',
    '}',
    'export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };',
    '```',
    '',
    '### 2. One helper for every call',
    '',
    '```js',
    '// lib/api.js — used by pages and components.',
    'export class ApiError extends Error {',
    '  constructor(status, error) {',
    "    super(error?.message || 'Something went wrong. Please try again.');",
    '    this.status = status;',
    '    this.code = error?.name;                    // ValidationError, NotFoundError …',
    '    this.fields = error?.details?.errors || {}; // { "billing.phone": "Enter the mobile / phone number." }',
    '  }',
    '}',
    '',
    "export async function api(path, { body = {}, method = 'POST', token, cartToken, idempotencyKey } = {}) {",
    "  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };",
    '  if (token) headers.Authorization = `Bearer ${token}`;',
    "  if (cartToken) headers['Cart-Token'] = cartToken;",
    "  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;",
    "  const res = await fetch(`/api/tq${path}`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body) });",
    "  if (!(res.headers.get('content-type') || '').includes('json')) {   // invoices (PDF)",
    '    if (!res.ok) throw new ApiError(res.status, null);',
    '    return res;',
    '  }',
    '  const json = await res.json();',
    '  if (!res.ok) throw new ApiError(res.status, json.error);',
    "  return { ...json, cartToken: res.headers.get('Cart-Token') };     // { data, meta, cartToken }",
    '}',
    '```',
    '',
    `Example: \`const { data, meta } = await api('${rel('store.packages') || '/store/packages/list'}', { body: { page: 1, pageSize: 12 } });\``,
    '',
    'An invoice (PDF) comes back as the raw response: `const blob = await (await api(path, { token, body: { key } })).blob();` then open it with `URL.createObjectURL(blob)`.',
    '',
  ]);

  const screens = [
    ['App start / layout (header, footer, settings)', list('store.info', 'customer.config', 'content.single', 'core.info')],
    ['Home and content pages (blogs, pages, destinations …)', list('content.find', 'content.findOne', 'content.single', 'media.one')],
    ['Package list (Group / Personal) with category + destination filters', list('store.packages.meta', 'store.packages', 'store.offers')],
    ['Package page', list('store.package', 'store.package.bySlug', 'store.package.reviews', 'store.waitlist')],
    ['Cart', list('store.cart.create', 'store.cart.view', 'store.cart.add', 'store.cart.update', 'store.cart.remove', 'store.cart.coupon.add', 'store.cart.coupon.remove', 'store.cart.clear')],
    ['Checkout', list('store.checkout', 'customer.coupons.validate', 'referrals.validate', 'agents.code')],
    ['Payment result', list('store.razorpay.verify', 'hotels.booking.verify')],
    ['Order / thank-you page', list('store.order', 'store.order.pay', 'store.order.cancellation', 'store.order.cancel', 'store.order.invoice', 'store.order.review', 'store.wallet', 'store.wallet.withdraw')],
    ['Hotel / Homestays & Villas search with category + location filters', list('hotels.meta', 'hotels.search')],
    ['Hotel page', list('hotels.detail', 'hotels.availability', 'hotels.offers', 'hotels.reviews', 'hotels.waitlist')],
    ['Hotel booking and booking page', list('hotels.quote', 'hotels.book', 'hotels.booking', 'hotels.booking.pay', 'hotels.booking.cancel', 'hotels.booking.invoice', 'hotels.booking.review')],
    ['Sign up, sign in, forgot password', list('customer.config', 'customer.register', 'customer.register.verify', 'customer.login', 'customer.login.otp', 'customer.login.verify', 'customer.otp.resend', 'customer.password.forgot', 'customer.password.reset', 'customer.password.link.check', 'customer.password.link')],
    ['My account and profile', list('customer.me', 'customer.me.update', 'customer.me.password', 'customer.me.phone', 'customer.me.phone.verify', 'customer.logout')],
    ['My package bookings', list('customer.me.packages', 'customer.me.package', 'customer.me.package.cancellation', 'customer.me.package.cancel', 'customer.me.package.pay', 'customer.me.package.invoice', 'customer.me.package.review')],
    ['My hotel bookings', list('customer.me.hotels', 'customer.me.hotel', 'customer.me.hotel.cancellation', 'customer.me.hotel.cancel', 'customer.me.hotel.pay', 'customer.me.hotel.invoice', 'customer.me.hotel.review')],
    ['Wallet, coupons, referrals', list('customer.me.payments', 'customer.me.wallet', 'customer.me.wallet.withdraw', 'customer.me.coupons', 'customer.me.referral', 'customer.me.referral.apply', 'referrals.program', 'referrals.apply', 'referrals.me')],
    ['Reviews and waitlist', list('customer.me.reviews', 'customer.me.waitlist', 'customer.me.waitlist.join', 'customer.me.waitlist.cancel')],
    ['Contact us', list('contact.form', 'contact.send')],
    ['Become an agent', list('agents.apply', 'agents.code')],
  ].filter(([, v]) => v);
  ch(FE_CHAPTERS[1], ['Paths are relative to the base URL. Every endpoint is described in full in the module chapters further down.', '', table(['Screen', 'Endpoints'], screens)]);

  if (has('customer.login', 'customer.register')) {
    const cs = m.customer || {};
    ch(FE_CHAPTERS[2], [
      `1. On the sign-in / sign-up screen read ${P('customer.config') || 'the sign-in settings'}: \`loginMethods\` (which sign-in ways to show), \`otpRequired\` (new accounts verify their number by SMS), \`loginOtpRequired\` (phone + password is followed by an SMS code), \`codeLength\`, \`resendIn\`, \`passwordRules\` and \`phone.defaultCountry\`. Do not hard-code these: Production always verifies new numbers${cs.otpRequired ? '' : ' (this server currently does not)'}.`,
      `2. The sign-in screen offers **two ways** — let the customer pick (e.g. a “Use password” / “Use SMS code” switch under the phone field):`,
      `   - **Phone + password:** ${P('customer.login') || 'Sign in'} with \`{ phone, password }\`. **Check \`data.otpRequired\`:** missing → the answer holds the tokens; \`true\` with \`purpose: "login"\` (always in UAT) → no tokens yet, show the code field and call ${P('customer.login.verify') || 'login verify'}; \`true\` with \`purpose: "register"\` (registered but never verified) → ${P('customer.register.verify') || 'register verify'}. One code screen that uses \`purpose\` covers every case.`,
      `   - **Phone + SMS code:** ${P('customer.login.otp') || 'send the code'} with \`{ phone }\` → show the code field → ${P('customer.login.verify') || 'verify'} with \`{ phone, code }\` → the tokens. The answer to the first call is the same for unknown numbers, so show “If this number has an account, we sent a code”.`,
      `   Registration: ${list('customer.register', 'customer.register.verify')} (when \`data.otpRequired\` is true, show the code field). “Send the code again”: ${P('customer.otp.resend') || '—'} with the \`purpose\` of the challenge, after \`resendIn\` seconds.`,
      `3. The tokens answer holds \`accessToken\` (${cs.accessMinutes || 15} minutes — \`expiresIn\` is in seconds), \`refreshToken\` (${cs.refreshDays || 30} days) and \`customer\`.`,
      '',
      '**Where to keep the tokens**',
      '',
      '- Website: on your web server (its session, or an `HttpOnly; Secure; SameSite=Lax` cookie) — the proxy adds `Authorization: Bearer <accessToken>`. Never in `localStorage`.',
      '- Mobile app: the secure store of the phone (Keychain / Android Keystore).',
      '',
      '**Refreshing** — refresh tokens are single-use and rotate: every refresh returns a **new** refresh token, and sending a used one again signs the customer out everywhere. Refresh **once** even when several requests fail at the same time, and save both new tokens:',
      '',
      '```js',
      'let refreshing = null; // one refresh at a time, shared by every waiting request',
      'export function refreshTokens(session) {',
      `  refreshing ??= api('${rel('customer.token.refresh') || '/customer/token/refresh'}', { body: { refreshToken: session.refreshToken } })`,
      '    .then(({ data }) => session.save({ accessToken: data.accessToken, refreshToken: data.refreshToken, expiresAt: Date.now() + data.expiresIn * 1000 }))',
      '    .catch((err) => { session.clear(); throw err; })   // refresh refused → sign in again',
      '    .finally(() => { refreshing = null; });',
      '  return refreshing;',
      '}',
      '',
      'export async function authed(path, opts, session) {',
      '  if (Date.now() > session.expiresAt - 30_000) await refreshTokens(session);',
      '  try { return await api(path, { ...opts, token: session.accessToken }); } catch (err) {',
      '    if (err.status !== 401) throw err;',
      '    await refreshTokens(session);                     // expired meanwhile: refresh once, retry once',
      '    return api(path, { ...opts, token: session.accessToken });',
      '  }',
      '}',
      '```',
      '',
      `**Signing out:** ${P('customer.logout') || 'sign out'} with the access token (\`{ "all": true }\` signs out every device), then delete both tokens.`,
      '',
      `**Booking while signed in:** send the access token with ${list('store.checkout', 'hotels.book') || 'checkout / booking'} — the booking is linked to the account and appears under My bookings; the customer's own wallet can be used without a wallet key.`,
      '',
    ]);
  }

  if (has('store.checkout')) {
    ch(FE_CHAPTERS[3], [
      `1. **Create the cart** with ${P('store.cart.create')}. The cart token comes in the \`Cart-Token\` response header (and \`data.token\`). Keep it (cookie or local storage — it only opens this cart) and send \`Cart-Token: <token>\` on **every** cart and checkout call.`,
      `2. **Add** a package with ${P('store.cart.add')}: \`{ type, id, travelDate, quantity, variant }\` — \`type\` is \`group-package\` or \`personal-package\`, \`travelDate\` one of the package's dates. Every cart call returns the whole cart: show \`items\`, \`totals\` and the \`errors\` / \`notices\` (a price changed, a date sold out …).`,
      `3. **Coupons:** ${list('store.cart.coupon.add', 'store.cart.coupon.remove') || '—'}. Change or remove a line: ${list('store.cart.update', 'store.cart.remove') || '—'}.`,
      `4. **Checkout** with ${P('store.checkout')}: \`billing\`, \`travellers\`, \`paymentMethod\` (an \`id\` from \`paymentMethods\` of ${P('store.info') || 'the store settings'}), and optionally \`wallet\`, \`referralCode\`, \`agentCode\`, \`customerNote\`, \`acceptTerms\`. Send an **\`Idempotency-Key\`**: a new \`crypto.randomUUID()\` when the customer presses *Book*, the **same** key when retrying after a network error — the customer is never booked or charged twice.`,
      '5. The answer has `data.order` and `data.payment`:',
      '   - keep `order.key` (secret — it opens the order page) and `order.wallet.key`;',
      '   - `payment.required` with `payment.provider === "razorpay"` → open Razorpay (next chapter);',
      '   - otherwise (pay at the office, paid from the wallet …) → go straight to the order page.',
      `6. **Order page:** ${P('store.order') || 'the order page'} with \`{ key }\`. Instalments still due: ${P('store.order.pay') || 'pay'} \`{ which: "due" | "full" }\` starts a new Razorpay payment.`,
      '7. After the order the cart is used up: forget the cart token.',
      '',
      '```js',
      `const cart = await api('${rel('store.cart.create')}');`,
      'saveCartToken(cart.cartToken);',
      `await api('${rel('store.cart.add') || '/store/cart/items'}', { cartToken: cart.cartToken, body: { type: 'group-package', id: 12, travelDate: '2027-01-10', quantity: 2 } });`,
      '',
      'const key = crypto.randomUUID(); // reuse it only to retry this same checkout',
      `const { data } = await api('${rel('store.checkout')}', {`,
      '  cartToken: cart.cartToken, idempotencyKey: key, token: session?.accessToken,',
      "  body: { billing, travellers, paymentMethod: 'razorpay', acceptTerms: true },",
      '});',
      "if (data.payment?.provider === 'razorpay') payWithRazorpay(data.payment, { orderKey: data.order.key });",
      'else router.push(`/booking/${data.order.key}`);',
      '```',
      '',
    ]);
  }

  if (has('store.razorpay.verify', 'hotels.booking.verify')) {
    ch(FE_CHAPTERS[4], [
      'The server creates the Razorpay order; the frontend only opens Razorpay Checkout with what the API returned and sends the result back to be checked. **Never show a booking as paid until the confirm call answers 2xx.** If the customer closes the page after paying, the Razorpay webhook still confirms the payment on the server.',
      '',
      table(['Started by', 'Payment data in the answer', 'Confirm with'], [
        has('store.checkout') && [P('store.checkout'), '`data.payment` → `keyId`, `razorpayOrderId`, `amount`, `currency`, `name`, `description`, `prefill`', `${P('store.razorpay.verify') || '—'} \`{ orderKey, razorpay_order_id, razorpay_payment_id, razorpay_signature }\``],
        has('store.order.pay', 'customer.me.package.pay') && [list('store.order.pay', 'customer.me.package.pay'), '`data.payment` (same keys as checkout)', P('store.razorpay.verify') || '—'],
        has('hotels.book') && [P('hotels.book'), '`data.payment.razorpay` → `keyId`, `orderId`, `amount`, `currency`, `name`, `description`, `prefill`', `${P('hotels.booking.verify') || '—'} with the booking key: \`{ razorpay_order_id, razorpay_payment_id, razorpay_signature }\``],
        has('hotels.booking.pay', 'customer.me.hotel.pay') && [list('hotels.booking.pay', 'customer.me.hotel.pay'), '`data.payment` → `keyId`, `razorpayOrderId`, `amount`, … (`verifyUrl` names the confirm address)', P('hotels.booking.verify') || '—'],
      ].filter(Boolean)),
      '`amount` is in **paise** (₹105.00 = 10500): pass it to Razorpay as it is. The Razorpay key id comes from the API — do not hard-code it (test and live keys differ per server).',
      '',
      '```html',
      '<script src="https://checkout.razorpay.com/v1/checkout.js"></script>',
      '```',
      '',
      '```js',
      '// p = data.payment (packages, hotel balance) or data.payment.razorpay (a new hotel booking)',
      'function openRazorpay(p, onPaid, onClosed) {',
      '  new Razorpay({',
      '    key: p.keyId, order_id: p.razorpayOrderId || p.orderId, amount: p.amount, currency: p.currency,',
      '    name: p.name, description: p.description, prefill: p.prefill,',
      '    handler: (r) => onPaid({ razorpay_order_id: r.razorpay_order_id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }),',
      '    modal: { ondismiss: onClosed }, // not paid: show the order / booking page with a "Pay now" button',
      '  }).open();',
      '}',
      ...(has('store.razorpay.verify') ? [
        '',
        'function payWithRazorpay(payment, { orderKey }) {',
        '  openRazorpay(payment, async (result) => {',
        `    await api('${rel('store.razorpay.verify')}', { idempotencyKey: result.razorpay_payment_id, body: { orderKey, ...result } });`,
        '    router.push(`/booking/${orderKey}`);',
        '  }, () => router.push(`/booking/${orderKey}`));',
        '}',
      ] : []),
      '```',
      '',
    ]);
  }

  if (has('hotels.book')) {
    ch(FE_CHAPTERS[5], [
      `1. **Filters** for the search form: ${P('hotels.meta') || '—'} with \`{ propertyType: "hotel" }\` or \`{ propertyType: "homestay-villa" }\` — categories and locations as trees (\`parentId\`), amenities, meal plans …`,
      `2. **Search** with ${P('hotels.search') || '—'}: \`{ propertyType, category, location, checkIn, checkOut, adults, children, rooms, page, pageSize, … }\`. A category or location also matches everything below it (choose "India" → every hotel in India). With dates, every result carries its lowest price (\`from\`).`,
      `3. **Hotel page:** ${list('hotels.detail', 'hotels.availability', 'hotels.reviews') || '—'} — rooms, rate plans and prices.`,
      `4. **Price the stay** with ${P('hotels.quote') || '—'} whenever the guest changes rooms, dates, coupon or extras: \`{ hotelId, checkIn, checkOut, rooms: [{ roomTypeId, ratePlanId, adults, children, childAges }], coupon, extras: [{ key, qty }] }\`. Show \`totals\`, \`taxes\`, \`payNow\` and \`paymentMethods\`; \`ok: false\` with \`errors\` says what to fix.`,
      `5. **Book** with ${P('hotels.book')} (the same body plus \`customer\`, \`guests\`, \`paymentMethod\` …) and an **\`Idempotency-Key\`**. Keep \`data.booking.key\` (secret — it opens the booking page). With \`paymentMethod: "razorpay"\` open Razorpay with \`data.payment.razorpay\` and confirm with ${P('hotels.booking.verify') || 'the confirm endpoint'}.`,
      `6. **Booking page:** ${P('hotels.booking') || '—'} with \`{ key }\`; pay the rest later with ${P('hotels.booking.pay') || '—'}, cancel with ${P('hotels.booking.cancel') || '—'}.`,
      '',
    ]);
  }

  ch(FE_CHAPTERS[6], [
    `- **Packages and hotels** (${list('store.packages', 'hotels.search') || 'lists'}): send \`page\` and \`pageSize\`; the answer has \`meta.pagination: { page, pageSize, total }\`.`,
    `- **Content types** (${P('content.find') || 'content lists'}): body \`{ pagination: { page, pageSize }, filters, sort, populate, fields }\` → \`meta.pagination: { page, pageSize, pageCount, total }\`. The server caps \`pageSize\` (100 unless changed in the CMS).`,
    '- **Filters:** `{ "filters": { "slug": { "$eq": "kerala" } } }` — operators such as `$eq`, `$ne`, `$contains`, `$in`, `$lt`, `$lte`, `$gt`, `$gte` (see the Content chapter).',
    `- **One entry by slug:** ${P('content.findOne') || '—'} with \`{ "idOrSlug": "kerala-backwaters" }\`. Single types (site settings …): ${P('content.single') || '—'}.`,
    '- **Response fields:** the CMS can limit what a content type sends, separately for the list (“All posts”) and for one entry (“Single post”). A list can therefore carry fewer fields than the detail — use the detail endpoint for a detail page. The settings in force are listed in the Content chapter.',
    '- Only **published** entries are returned to the website; drafts never are.',
    '',
  ]);

  ch(FE_CHAPTERS[7], [
    'A media field is an object (a list of them for galleries):',
    '',
    '```json',
    JSON.stringify({ id: 7, url: '/uploads/kerala.jpg', absoluteUrl: `${m.baseUrl}/uploads/kerala.jpg`, alternativeText: 'Kerala backwaters', width: 1600, height: 900, formats: { thumbnail: { url: '/uploads/thumbnail_kerala.jpg', width: 245, height: 138 } } }, null, 2),
    '```',
    '',
    '- Use `absoluteUrl` (or the server address + `url`). `formats` holds the smaller sizes, when sent.',
    '- Use `alternativeText` as the `alt` text, and `width` / `height` to reserve the space (no layout jump).',
    '- A media field can be `null` (no image chosen): show a placeholder.',
    '- Next.js `<Image>`: add the CMS host to `images.remotePatterns`.',
    '',
  ]);
  return out;
}

/** Frontend tips added to the Errors chapter. */
const FE_ERRORS = [
  '### Handling errors in the frontend',
  '',
  '- **Show `error.message`** — it is written for the customer.',
  '- **422** — put each message of `error.details.errors` under its form field (keys are field paths such as `billing.phone`).',
  '- **401** on a signed-in call — refresh the tokens once and retry once (see *Customer session and tokens*); still 401 → ask the customer to sign in again.',
  '- **404 “This API endpoint is switched off.”** — the feature is off in the CMS: hide it instead of showing an error.',
  '- **409** — not possible right now (sold out, already cancelled, nothing due …): show the message and reload the data.',
  '- **429** — too many requests: wait `Retry-After` seconds and keep the button disabled meanwhile.',
  '- **500 / 502 / 503** — show “Please try again in a moment.”; for checkout, bookings and payments retry with the **same** `Idempotency-Key`.',
  '',
];

/** Last chapter of the frontend edition. */
function goLive(m) {
  return [
    '## Go-live checklist', '',
    `- [ ] \`TQ_API_URL\` points at the Production server over HTTPS, version \`${m.version}\` (or \`default\`).`,
    '- [ ] The API secret is only in server environment variables — search the built JavaScript and the app bundle for it.',
    '- [ ] The website address is in the server’s `CORS_ORIGINS` (only needed when browsers call the API directly).',
    '- [ ] Sign-in and sign-up work **with the SMS code** (Production always asks for it).',
    '- [ ] Tokens are not in `localStorage`; one refresh at a time, and the new refresh token is saved.',
    '- [ ] Checkout, bookings and payments send an `Idempotency-Key`; a double click books once.',
    '- [ ] Razorpay uses the key id from the API (the live key on Production); a booking shows as paid only after the confirm call.',
    '- [ ] The cart token is kept across pages and forgotten after the order.',
    '- [ ] 422 messages appear under the right fields; 404 “switched off” hides the feature; 429 waits `Retry-After`.',
    '- [ ] Images use `alternativeText`, and pages work when a media field is `null`.',
    '- [ ] The Postman collection (frontend edition) runs green against UAT.',
    '',
  ];
}

export function markdown(m) {
  const base = `${m.baseUrl}/api/${m.version}`;
  const L = [];
  L.push(`# ${m.title} — ${m.version}`, '');
  const fe = m.audience === 'frontend';
  if (fe) L.push('**Frontend edition** — for the developers of the website and the mobile app: how to call the API safely, which endpoint each screen uses, sign-in, cart, checkout, payments and hotel booking, then every endpoint the frontend needs. CMS team endpoints (CMS-user sign-in, content writes) and payment webhooks are left out.', '');
  L.push(`Generated by **API Endpoint Management** on ${m.generatedAt.slice(0, 16).replace('T', ' ')} UTC. Base URL: \`${base}\`. ${m.total} endpoints are switched on for ${m.version}${m.off.length ? ` (${m.off.length} switched off and not listed)` : ''}.`, '');
  L.push('## Contents', '');
  const fixed = ['Getting started', 'Prices, tax and totals', 'Customer sign-in and OTP', 'Testing with Postman', 'Security and headers', 'Errors', 'Rate limits', 'Old addresses'];
  const guide = fe ? frontendGuide(m) : [];
  const contents = fe ? ['Getting started', ...guide.map(([t]) => t), 'Prices, tax and totals', 'Customer sign-in and OTP', 'Testing with Postman', 'Security and headers', 'Errors', 'Rate limits', 'Old addresses', 'Go-live checklist'] : fixed;
  [...contents, 'API groups', ...m.groups.map((g) => g.label)].forEach((t, i) => L.push(`${i + 1}. [${t}](#${anchor(t)})`));
  L.push('');

  L.push('## Getting started', '');
  L.push(`- **Base URL:** \`${base}\`. The version can also be written \`default\` or \`latest\` (API Versions page).`);
  L.push('- **Format:** JSON in and out (UTF-8). Dates `YYYY-MM-DD`, times ISO 8601, money in rupees (e.g. `4200.5`).');
  L.push(fe ? '- **API secret:** every call needs `x-api-secret: <api_secret>` — added by **your server / proxy**, never by browser or app code (see the next chapter).' : '- **Website / app:** send `x-api-secret: <api_secret>` on every call.');
  L.push('- **Every request is POST with a JSON body** — reads too: the address holds no ids, keys or filters. Values that used to be in the address or the query go in the body, e.g. `POST /store/orders/get { "key": "wc_order_…" }`, `POST /hotels/search { "city": "Munnar", "page": 1 }`, `POST /articles/list { "filters": { "slug": { "$eq": "kerala" } }, "pagination": { "page": 1 } }`. Send `Content-Type: application/json` (an empty `{}` when there is nothing to send). The old `GET` addresses still answer the same for older apps; one switch covers both.');
  L.push('- **Customers:** sign in with phone + password (`POST /customer/login`) or with phone + SMS code (`POST /customer/login/otp`, then `/customer/login/verify`); send `Authorization: Bearer <access_token>` together with `x-api-secret`. See [Customer sign-in and OTP](#customer-sign-in-and-otp).');
  if (!fe) L.push('- **CMS users** (team tools): `POST /auth/local` returns a `jwt`; send it as `Authorization: Bearer <user_token>`.');
  L.push('- **Switched-off endpoints** answer `404` “This API endpoint is switched off.” They are not in this document.', '');
  L.push('```bash', `curl "${base}/store/packages" -H "x-api-secret: <api_secret>"`, '```', '');
  for (const [title, lines] of guide) L.push(`## ${title}`, '', ...lines);

  L.push('## Prices, tax and totals', '');
  L.push('Every `totals` object (cart, order, hotel quote, hotel booking, `/customer/me/…`) adds up: **subtotal − discount + tax + tcs = total**. When prices include GST (packages by default; hotels when *Prices include GST* is on) the GST is already inside the price, so `subtotal` and `discount` are given **before GST** and the GST is not counted twice.', '');
  L.push(table(['Field', 'Meaning'], [
    ['`subtotal`', 'Items / rooms + stay packages before the discount, **without GST** when prices include it.'],
    ['`discount`', 'Coupons and discounts, without GST when prices include it.'],
    ['`tax`', 'GST (all slabs).'],
    ['`tcs`', 'TCS on international packages (packages only), added on top.'],
    ['`total`', 'What the customer pays (unchanged).'],
    ['`taxIncluded`', 'The GST that was inside the prices (0 when GST is added on top).'],
    ['`subtotalInclTax`, `discountInclTax`', 'Subtotal and discount as the customer saw them on the price (GST included) — for display next to the prices.'],
    ['`rooms`, `extras`', 'Hotels: the subtotal split into rooms and stay packages (same rule).'],
    ['`priceSplit`, `regularPriceSplit`, `salesPriceSplit`, `unitPriceSplit`, `perNightSplit`, `totalSplit`, `fixedDates[].priceSplit`, `variants[].priceSplit`, `availableStayPackages[].priceSplit`, `rooms[].nightly[].totalSplit`', 'Every price also split for display as **Price ₹x + GST ₹y**: `{ price (before GST), tax (GST), total (price + tax), taxRate }`. Show `Price {price} + GST {tax}`; `total` is what is charged.'],
    ['`items[].beforeTax`, `rooms[].beforeTax`', 'Taxable value of a line (after its discount, before GST): `beforeTax + tax (+ tcs) = total`. `unitPrice` and the line `subtotal` / `discount` stay the customer prices.'],
  ]));
  L.push('Example — Sri Lanka, 1 person at ₹43,999 with 5% GST included: `priceSplit: { price: 41903.81, tax: 2095.19, total: 43999, taxRate: 5 }` → show *Price ₹41,903.81 + GST ₹2,095.19*; totals `subtotal 41903.81 + tax 2095.19 = total 43999`, `subtotalInclTax 43999`, `taxIncluded 2095.19`. Nothing is charged differently: only how prices and totals are shown changed.', '');
  // Price rules per section (the same everywhere a section's price appears: list, detail, content entries, cart / quote, order / booking).
  L.push('### Prices by section', '');
  L.push(table(['Section', 'The price shown', 'Where', 'Rules'], [
    ['1 · Group Package', '`price` = per person, the **lowest price of a travel date that can still be booked online**; `fromDate` = that date', 'List packages, One package, Package filters, `pricing` of group-package entries, cart line `unitPrice`', 'Each date: its sale running today, otherwise the Regular price → a festival price for that date → a time offer. `fixedDates[]` has every date with its own price, `bookable` (false once online booking has closed) and `seatsLeft`. An `offer` needs `offer.minPersons` persons — fewer pay `beforeOffer`.'],
    ['2 · Personal Package', '`price` = per person today (sale → festival → offer); price tiers in `variants[]`', 'Same as above, `pricing` of personal-package entries', 'Any travel date from `travelDate.earliest`. A festival price depends on the travel date: ask One package with `travelDate` or add it to the cart. `activeSale` = the sale running today; offers as above.'],
    ['3 · Hotel / 4 · Homestays & Villas', '`fromPrice.perNight` = lowest rate per room-night; with `checkIn` / `checkOut` also the cheapest total for the stay', 'Search, One property, `pricing` of hotel-properties / homestays-villas entries, Quote, booking', '**Without dates** \`perNight\` is the base rate as entered: \`taxesIncluded: false\` = GST comes on top, \`true\` = it is inside. **With dates** \`perNight\` and \`total\` always **include** GST (\`taxesIncluded: true\`) and follow weekend, festival and offer prices. \`perNightSplit\` / \`totalSplit\` { price, tax, total } are the same in both cases — use them to show one kind of price. Extra persons and stay packages come with the Quote: always show it before booking.'],
    ['5 · WooCommerce', '`totals` of the cart, checkout and order', 'Cart, Checkout, Order', 'Coupons, wallet and TCS (international packages) are applied here; the order keeps the prices of the moment it was placed.'],
    ['6 · Customer', 'The totals of the customer\'s own bookings, `paid`, `balance`', 'My package bookings, My hotel & homestay bookings, Payments', 'The same numbers as the order / booking.'],
  ]));
  L.push('### On sale', '', 'Group and personal packages, hotels and homestays / villas carry the same sale fields — in the lists, on one entry, and in `pricing` of their content entries:', '');
  L.push(table(['Field', 'On sale', 'Not on sale'], [
    ['`onSale`', '`true`', '`false`'],
    ['`activeSale`', 'The running sale: `{ price, startDate, endDate }` (price as entered). Group packages add `travelDate` and `bookableOnline`; hotels / homestays add `offer`, `badge`, `endsAt`, `minNights`, `roomType`, `ratePlan`, `regularPrice`', '`null`'],
    ['`sales[]`', 'Every configured sale once: `{ price, startDate, endDate, status }` (running / upcoming / ended); group packages add `travelDates[]`; a time offer adds `offer`', 'Upcoming / ended sales, or `[]`'],
    ['`percentageOfSales`', 'Number, at most 2 decimals: (original price − sale price) ÷ original price × 100', '`null`'],
    ['`salesPriceSplit`', '`{ price, tax, total, taxRate }` of the sale price — per person, or per room-night; GST rate from the settings', '`null`'],
  ]));
  L.push('**Group Package:** every upcoming travel date in `fixedDates[]` is checked each time against today. If today is inside a sale range (`startDate` – `endDate`) of a date, the package is on sale. Dates that can be booked online come first, then dates whose online booking has closed (`activeSale.bookableOnline: false` — the team can still book them); sold-out dates do not count; the lowest sale price wins. '
    + '`price` stays the price of the cheapest date that can be booked online, so it can be higher than `salePrice` when `bookableOnline` is false: show the sale with its `travelDate`. **Hotels, homestays & villas:** without dates `fromPrice` is the regular rate; with dates it already includes the offer. A live offer on top of a sale lowers `salesPriceSplit` further than `activeSale.price`. A festival price alone is not a sale.', '');
  L.push('Every `…Split` object is `{ price, tax, total, taxRate }` with **price + tax = total** — show it as *Price ₹price + GST ₹tax*. Package, hotel and homestay content entries (`/group-packages`, `/personal-packages`, `/hotel-properties`, `/homestays-villas`) carry the same price in `pricing` and their lists take `minPrice`, `maxPrice` and `sort: "price:asc"` / `"price:desc"`, like List packages and Search.', '');

  const cs = m.customer || {};
  L.push('## Customer sign-in and OTP', '');
  L.push('A customer signs in **one of two ways**: **phone + password**, or **phone + SMS code (OTP)**. Both return the same tokens.', '');
  L.push(`This server (${m.env || 'this environment'}): SMS code to verify new numbers **${cs.otpRequired ? 'required' : 'not required'}**, sign-in with SMS code **${cs.otpLogin ? 'available' : 'off (no SMS provider)'}**, provider \`${cs.provider}\`. Production always verifies new numbers and sends codes by MSG91 (the server does not start otherwise).`, '');
  L.push('1. **Register** `POST /customer/register` { phone } — only the mobile number is required (password, firstName, lastName, email optional) → with OTP: `otpRequired: true` and an SMS code; then `POST /customer/register/verify` { phone, code } → tokens. Without OTP: tokens at once.');
  L.push('2. **Sign in** — either way. **UAT always asks for an SMS code at sign-in** (`loginOtpRequired: true` in `GET /customer/auth/config`), whichever way is used:');
  L.push('   - **a) Phone + password:** `POST /customer/login` { phone, password } → tokens — or, when `loginOtpRequired` is true, `otpRequired: true` + `purpose: "login"` and an SMS code: then `POST /customer/login/verify` { phone, code } → tokens. (A number that registered but never verified gets a register code instead: `purpose: "register"` → `POST /customer/register/verify`.)');
  L.push('   - **b) Phone + SMS code:** `POST /customer/login/otp` { phone } → an SMS code; then `POST /customer/login/verify` { phone, code } → tokens. `GET /customer/auth/config` → `loginMethods` says whether this way is offered.');
  L.push('3. **Use** `Authorization: Bearer <accessToken>` (plus `x-api-secret`). The access token lasts ' + `${cs.accessMinutes} minutes.`);
  L.push(`4. **Refresh** \`POST /customer/token/refresh\` { refreshToken } before or after it expires → a new access token **and a new refresh token** (${cs.refreshDays} days). A refresh token works once; sending a used one again ends that sign-in everywhere.`);
  L.push('5. **Forgot password** `POST /customer/password/forgot` { phone } → code; `POST /customer/password/reset` { phone, code, password } → every device is signed out.');
  L.push('6. **Book while signed in:** send the access token with `POST /store/checkout` or `POST /hotels/bookings` — the booking is linked to the account (and `wallet: { amount }` uses the customer’s own wallet, no key needed). It then appears under `GET /customer/me/package-bookings` / `hotel-bookings`.', '');
  L.push(table(['Rule', 'Value'], [
    ['Code', `${cs.codeLength} digits, valid ${Math.round((cs.ttl || 0) / 60)} minutes, ${cs.attempts} tries`],
    ['New code', `after ${cs.resend} seconds (\`POST /customer/otp/resend\`), at most ${cs.perHour} codes per number per hour (429 + Retry-After)`],
    ['Wrong passwords', `${cs.maxLogin} in a row lock password sign-in for ${cs.lockMinutes} minutes (423 + Retry-After); sign-in with an SMS code still works`],
    ['Privacy', 'Register (with OTP), sign-in code requests, forgot password and wrong phone / password give the same answer whether or not the number has an account'],
    ['Stored', 'Passwords (bcrypt), codes (HMAC) and refresh tokens (SHA-256) only as hashes; never returned or logged'],
    ['Store customer', 'After the phone is verified the account is linked to the store customer with the same number (guest bookings with that number belong to the account). With the SMS code switched off (Development / UAT only) the number is trusted as typed.'],
    ['Own data only', 'Every /customer/me/… answer is limited to the customer’s own bookings, payments and wallet; another customer’s id or number answers 404'],
  ]));
  L.push('## Testing with Postman', '');
  L.push('1. Download the **Postman Collection** and the **Postman Environment** from API Endpoint Management → Documentation & Postman, and import both (File → Import).');
  L.push('2. Choose the environment and fill `base_url`, `api_secret`, `customer_phone` and `customer_password` (a test customer).');
  L.push('3. Run **0 · Start here**: Register → put the SMS code in `otp_code` → Verify code; then sign in either with **Sign in (phone + password)** or with **Sign in with SMS code** → `otp_code` → **Verify**. `access_token`, `refresh_token` and `customer_id` are saved. Later requests save `package_id`, `hotel_id`, `cart_token`, `order_key`, `booking_id`, … automatically. An expired access token is refreshed automatically before each request.');
  L.push('4. Every request checks for a 2xx answer and has a saved example response. Payments and webhooks need real Razorpay test data.', '');
  L.push(table(['Variable', 'What it is', 'Filled by'], varsFor(m.audience).map((v) => [`\`${v.key}\``, v.description, v.filledBy || 'you'])));

  L.push('## Security and headers', '', '### Request headers', '');
  L.push(table(['Header', 'Value', 'When'], REQUEST_HEADERS));
  L.push('### Response headers', '');
  L.push(table(['Header', 'Meaning'], RESPONSE_HEADERS));
  L.push('### Good practice', '');
  L.push('- HTTPS only. Keep the API secret and tokens on your website server or app back end, never in a public web page.');
  L.push('- Order, booking and wallet **keys** are secrets: whoever has one can open that order / booking / wallet.');
  L.push('- Browsers may call the API only from the addresses in `CORS_ORIGINS`.', '');

  L.push('## Errors', '');
  L.push('Every error has the same shape:', '', '```json', JSON.stringify({ data: null, error: { status: 422, name: 'ValidationError', message: 'Please fix the highlighted fields.', details: { errors: { 'billing.phone': 'Enter the mobile / phone number.' } } } }, null, 2), '```', '');
  L.push(table(['Status', 'Meaning'], [['400', 'Bad request (message says why).'], ['401', 'API secret or token missing, invalid or expired.'], ['403', 'The role may not do this.'], ['404', 'Not found, unknown endpoint, or the endpoint is switched off.'], ['409', 'Not possible right now (sold out, already cancelled …).'], ['422', 'Validation — `error.details.errors` has a message per field.'], ['429', 'Too many requests — see Retry-After.'], ['500', 'Server error (details are logged, not returned).'], ['503', 'A section is starting or its plugin is off.']]));
  if (fe) L.push(...FE_ERRORS);

  L.push('## Rate limits', '');
  L.push(`- Every call: **${m.rateLimits.max} requests per ${m.rateLimits.windowSeconds} s** per IP (an API version may have its own limit).`);
  L.push(`- Sign-in, password, checkout, payment and other sensitive calls (*strict limit*): **${m.rateLimits.authMax} per 15 minutes** per IP.`);
  L.push('- Payment webhooks are not limited.', '');

  L.push('## Old addresses', '');
  L.push('These keep working, follow the same switches (default API version) and answer with `Deprecation: true` and a `Link` header to the new address.', '');
  L.push(table(['Old', 'New'], m.sections.filter((s) => s.legacyBase).map((s) => [`${s.legacyBase}/…`, `${s.newBase}/…`])));
  if (fe) L.push(...goLive(m));

  // ── The 12 groups ──
  L.push('## API groups', '');
  L.push(`The endpoints are grouped by what a screen deals with. An endpoint can appear in more than one group with different values filled in (for example **List packages** with \`type: "group-package"\` in group 1 and \`type: "personal-package"\` in group 2). Category, destination and location filters use **parent logic**: choosing an entry also matches everything below it.`, '');
  L.push(table(['Group', 'What it covers', 'Requests'], m.groups.map((g) => [`[${g.label}](#${anchor(g.label)})`, g.description.split('. ')[0].replace(/\*\*/g, ''), String(g.endpoints.length)])));
  for (const g of m.groups) {
    L.push(`## ${g.label}`, '', g.description, '');
    if (g.key === 'others' && m.contentFields?.length) {
      L.push(`**Response fields in ${m.version}** — these content types send only the fields below (a path a/b is field b of the related entry or component a).`, '');
      L.push(table(['Content type', 'Response', 'Fields sent'], m.contentFields.map((c) => [`\`${c.uid}\``, c.scope || 'All', c.paths.map((p) => `\`${p}\``).join(', ')])));
    }
    if (g.key === 'website') {
      L.push('**Blocks** — the fields of each `__component` (pictures are media objects, lists are arrays; empty fields are `null`).', '');
      L.push(table(['`__component`', 'Block', 'Fields'], BLOCKS.map((b) => [`\`website.${b.name}\``, b.displayName, b.attributes.map((a) => `\`${a.name}${a.repeatable || a.multiple ? '[]' : ''}\``).join(', ') || '—'])), '');
    }
    for (const f of g.folders) {
      L.push(`### ${f.title}`, '');
      L.push(table(['Method', 'Path', 'What'], f.endpoints.map((e) => [e.method, `\`${fullPath(e, m.version)}\``, e.title])));
      for (const e of f.endpoints) {
        L.push(`#### ${e.title}`, '');
        if (e.groupNote) L.push(`> ${e.groupNote}`, '');
        if (e.preset) L.push(`**Filled in for this group:** ${Object.entries(e.preset).map(([k, v]) => `\`${k}: ${typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, '<$1>') : JSON.stringify(v)}\``).join(', ')}`, '');
        L.push(`\`${e.method} ${fullPath(e, m.version)}\` · id \`${e.id}\`${e.limiter ? ' · *strict limit*' : ''}`, '');
        if (e.description) L.push(e.description, '');
        L.push(`- **Access:** ${ACCESS_LABEL[e.access] || e.access}`);
        if (e.lookup) L.push(`- **Look up by:** ${e.lookup}`);
        const lp = legacyPath(e);
        if (lp) L.push(`- **Old address:** \`${lp}\` (deprecated)`);
        if (e.getPath) L.push(`- **Also:** \`GET ${fullPath({ ...e, path: e.getPath }, m.version)}\`${e.params?.length || e.getPath.includes(':') ? ' with the values in the address' : ''}${e.body?.length ? ' and the other body fields as query parameters' : ''} (older apps; same answer, same switch).`);
        const hdr = [e.access === 'webhook' ? 'X-Razorpay-Signature' : 'x-api-secret', ...(needsBearer(e) ? [`Authorization: Bearer <${tokenVar(e)}>`] : []), ...(e.body?.length ? ['Content-Type: application/json'] : []), ...(e.headers || []).filter((h) => h !== 'X-Razorpay-Signature'), ...(e.idempotent ? ['Idempotency-Key (recommended)'] : [])];
        L.push(`- **Headers:** ${hdr.map((h) => `\`${h}\``).join(', ')}`);
        if (e.notes) L.push(`- **Note:** ${e.notes}`);
        L.push('');
        if (e.params?.length) L.push('**Path parameters**', '', table(['Name', 'Type', 'Required', 'Description'], fieldRows(e.params)));
        if (e.query?.length) L.push('**Query parameters**', '', table(['Name', 'Type', 'Required', 'Description'], fieldRows(e.query)));
        if (e.body?.length) L.push('**Body** (application/json)', '', table(['Field', 'Type', 'Required', 'Description'], fieldRows(e.body)));
        L.push('**Example request**', '', '```bash', curlFor(e, m), '```', '');
        if (e.response != null) L.push(`**Response ${e.status || 200}**`, '', '```json', JSON.stringify(e.response, null, 2), '```', '');
        for (const a of e.altResponses || []) L.push(`**Response ${a.status || 200}** — ${a.title}`, '', '```json', JSON.stringify(a.response, null, 2), '```', '');
        if (e.produces && e.produces !== 'application/json') L.push(`**Response ${e.status || 200}** — a file (\`${e.produces}\`), not JSON. Errors are JSON as usual.`, '');
        if (e.errors?.length) L.push('**Errors**', '', table(['Status', 'When'], e.errors.map(([c, t]) => [String(c), t])));
      }
    }
  }
  return `${L.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

export function docx(m) {
  return markdownToDocx(markdown(m), { title: `${m.title} ${m.version}`, footer: `Trip Quickly API ${m.version} · generated ${m.generatedAt.slice(0, 10)}` });
}

// ── Postman ───────────────────────────────────────────────────────────────────
const uuidFrom = (text) => { const h = createHash('sha1').update(text).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

/** Test script: check 2xx and save values for later requests. */
function pmTests(e) {
  const t = ["pm.test('status is 2xx', () => pm.expect(pm.response.code).to.be.within(200, 299));", 'let j = {}; try { j = pm.response.json(); } catch (err) {}', 'const d = (j && j.data) || {};'];
  if (e.produces === 'application/pdf') return [{ listen: 'test', script: { type: 'text/javascript', exec: [t[0], "pm.test('is a PDF', () => pm.expect(pm.response.headers.get('Content-Type')).to.include('application/pdf'));"] } }];
  const set = (k, expr) => t.push(`if (${expr}) pm.environment.set('${k}', String(${expr}));`);
  if (['auth.login', 'auth.register', 'auth.reset', 'auth.change'].includes(e.id)) set('user_token', 'j.jwt');
  if (['customer.register', 'customer.register.verify', 'customer.login', 'customer.login.verify', 'customer.token.refresh'].includes(e.id)) {
    set('access_token', 'd.accessToken'); set('refresh_token', 'd.refreshToken'); set('customer_id', 'd.customer && d.customer.id');
    t.push("if (d.accessToken) pm.environment.set('access_token_expires', String(Date.now() + (d.expiresIn || 900) * 1000));");
    t.push("if (d.otpRequired) console.log('Code sent (' + d.purpose + '): put it in otp_code, then run the verify request.');");
  }
  if (e.id === 'customer.me') set('customer_id', 'd.id');
  // The slug (in entry.slug) works for "one package" and "by slug"; the id only for the first.
  if (e.id === 'store.packages') { t.push('const p = Array.isArray(j.data) && j.data[0];'); set('package_id', 'p && (p.slug || (p.entry && p.entry.slug) || p.id)'); set('package_type', 'p && p.type'); }
  if (e.id === 'hotels.search') { t.push('const h = Array.isArray(j.data) && j.data[0];'); set('hotel_id', 'h && (h.slug || h.id)'); }
  if (e.id === 'store.cart.create' || e.id === 'store.cart.add') set('cart_token', "pm.response.headers.get('Cart-Token')");
  if (e.id === 'store.cart.add') { t.push('const it = d.items || [];'); set('cart_item_key', 'it.length && it[it.length - 1].key'); }
  if (e.id === 'store.checkout') { set('order_key', 'd.order && d.order.key'); set('order_number', 'd.order && d.order.number'); set('wallet_key', 'd.order && d.order.wallet && d.order.wallet.key'); }
  if (e.id === 'hotels.book') { t.push('const b = d.booking || d;'); set('booking_id', 'b.id'); set('booking_key', 'b.key'); set('booking_number', 'b.number'); }
  if (e.id === 'customer.me.packages') set('order_number', 'Array.isArray(j.data) && j.data[0] && j.data[0].number');
  if (e.id === 'customer.me.hotels') { set('booking_number', 'Array.isArray(j.data) && j.data[0] && j.data[0].number'); set('booking_id', 'Array.isArray(j.data) && j.data[0] && j.data[0].id'); }
  if (e.id === 'customer.me.wallet') set('wallet_key', 'd.key');
  if (e.id === 'customer.me.password') { set('access_token', 'd.accessToken'); set('refresh_token', 'd.refreshToken'); }
  return [{ listen: 'test', script: { type: 'text/javascript', exec: t } }];
}

function pmRequest(e, m, { name } = {}) {
  const rel = examplePath(e, m.version, { postman: true });
  const segs = rel.split('/').filter(Boolean);
  const query = [];
  for (const q of e.query || []) {
    for (const raw of q.name.split(' / ')) {
      const k = raw.trim(); if (/[\s()[\]]/.test(k)) continue;
      const v = q.example ?? SAMPLE[k];
      query.push({ key: k, value: v === undefined ? '' : String(v), description: q.description, ...(q.required ? {} : { disabled: true }) });
    }
  }
  const on = query.filter((q) => !q.disabled);
  const url = {
    raw: `{{base_url}}/api/{{api_version}}${rel === '/' ? '' : rel}${on.length ? `?${on.map((q) => `${q.key}=${q.value}`).join('&')}` : ''}`,
    host: ['{{base_url}}'], path: ['api', '{{api_version}}', ...segs], ...(query.length ? { query } : {}),
  };
  const header = [{ key: 'Accept', value: 'application/json' }];
  if ((e.headers || []).includes('Cart-Token')) header.push({ key: 'Cart-Token', value: '{{cart_token}}' });
  if (e.idempotent) header.push({ key: 'Idempotency-Key', value: '{{$guid}}', description: 'New per action; reuse the same value only to retry the same action.' });
  if (e.access === 'webhook') header.push({ key: 'X-Razorpay-Signature', value: '<signature from Razorpay>' });
  let body;
  const b = exampleBody(e);
  if (b) { header.push({ key: 'Content-Type', value: 'application/json' }); body = { mode: 'raw', raw: JSON.stringify(b, null, 2), options: { raw: { language: 'json' } } }; }
  const auth = e.access === 'webhook' ? { type: 'noauth' } : needsBearer(e) ? { type: 'bearer', bearer: [{ key: 'token', value: `{{${tokenVar(e)}}}`, type: 'string' }] } : undefined;
  const lp = legacyPath(e);
  const description = [
    e.groupNote, e.preset && `Filled in for this group: ${Object.entries(e.preset).map(([k, v]) => `${k} = ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ')}`,
    e.description, e.notes && `Note: ${e.notes}`, `Access: ${ACCESS_LABEL[e.access] || e.access}`, `Endpoint id: ${e.id}`,
    e.lookup && `Look up by: ${e.lookup}`, lp && `Old address (deprecated): ${lp}`,
    e.getPath && `Also GET ${e.getPath} (older apps) — same answer.`,
    e.body?.length && `Body fields:\n${e.body.map((x) => `- ${x.name} (${x.type}${x.required ? ', required' : ''}) — ${x.description || ''}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
  const request = { method: e.method, header, url, description, ...(body ? { body } : {}), ...(auth ? { auth } : {}) };
  const item = { name: name || e.title, id: uuidFrom(`${m.version}:${e.group || ''}:${e.id}:${name || e.title}`), request, event: pmTests(e), response: [] };
  if (e.produces === 'application/pdf') {
    item.response.push({ name: '200 PDF file', originalRequest: request, status: 'OK', code: 200, _postman_previewlanguage: 'text', header: [{ key: 'Content-Type', value: 'application/pdf' }, { key: 'Content-Disposition', value: 'attachment; filename="Invoice-INV-2026-27-0001-TQ-1042.pdf"' }], body: '(PDF file — in Postman use Send and Download, or open the response with Preview)' });
  }
  if (e.response != null) {
    const code = e.status || 200;
    item.response.push({ name: `${code} example`, originalRequest: request, status: code === 201 ? 'Created' : 'OK', code, _postman_previewlanguage: 'json', header: [{ key: 'Content-Type', value: 'application/json' }], body: JSON.stringify(e.response, null, 2) });
    for (const a of e.altResponses || []) item.response.push({ name: `${a.status || 200} ${a.title.replace(/`/g, '')}`, originalRequest: request, status: 'OK', code: a.status || 200, _postman_previewlanguage: 'json', header: [{ key: 'Content-Type', value: 'application/json' }], body: JSON.stringify(a.response, null, 2) });
  }
  const out = e.rename ? JSON.parse(applyRename(JSON.stringify(item), e.rename)) : item;
  // A package list of one type also fills the shared package_id / package_type (used by the WooCommerce cart requests).
  if (e.id === 'store.packages' && e.rename) out.event[0].script.exec.push("const p0 = Array.isArray(j.data) && j.data[0];", "if (p0) { pm.environment.set('package_id', String(p0.slug || (p0.entry && p0.entry.slug) || p0.id)); pm.environment.set('package_type', String(p0.type)); }");
  return out;
}

/**
 * Collection pre-request script: when the customer access token has expired (or is about to), refresh it once with
 * refresh_token and save the new pair — not for the sign-in / refresh requests themselves.
 */
const PM_PREREQUEST = [
  "const url = pm.request.url.toString();",
  "const exp = Number(pm.environment.get('access_token_expires') || 0);",
  "const rt = pm.environment.get('refresh_token');",
  "if (rt && exp && Date.now() > exp - 30000 && !/\\/customer\\/(register|login|token|password|otp)/.test(url)) {",
  "  pm.sendRequest({",
  "    url: pm.environment.get('base_url') + '/api/' + pm.environment.get('api_version') + '/customer/token/refresh',",
  "    method: 'POST',",
  "    header: [{ key: 'Content-Type', value: 'application/json' }, { key: 'x-api-secret', value: pm.environment.get('api_secret') || '' }],",
  "    body: { mode: 'raw', raw: JSON.stringify({ refreshToken: rt }) },",
  "  }, (err, res) => {",
  "    if (err || res.code !== 200) { console.log('Token refresh failed — run Sign in again.'); return; }",
  "    const d = res.json().data || {};",
  "    pm.environment.set('access_token', d.accessToken); pm.environment.set('refresh_token', d.refreshToken);",
  "    pm.environment.set('access_token_expires', String(Date.now() + (d.expiresIn || 900) * 1000));",
  "  });",
  "}",
];

export function postmanCollection(m) {
  const all = m.sections.flatMap((s) => s.endpoints);
  const by = (id) => all.find((e) => e.id === id);
  const start = [
    ['customer.register', '1 · Register (sends a code)'], ['customer.register.verify', '2 · Register: verify code (saves tokens)'],
    ['customer.login', '3a · Sign in: phone + password (saves tokens; UAT: sends a code → run “verify” below)'],
    ['customer.login.otp', '3b · Sign in: phone + SMS code — send the code'], ['customer.login.verify', '3b · Sign in: phone + SMS code — verify (saves tokens)'],
    ['customer.me', '4 · The signed-in customer'], ['customer.token.refresh', '5 · Refresh tokens'],
  ].filter(([id]) => by(id)).map(([id, name]) => pmRequest(by(id), m, { name }));
  // One folder per group (1 · Group Package … 12 · Others), with a sub-folder per topic.
  const folders = m.groups.map((g) => ({
    name: g.label,
    description: g.description.replace(/\*\*/g, ''),
    item: g.folders.map((f) => ({ name: f.title, item: f.endpoints.map((e) => pmRequest(e, m)) })),
  }));
  return {
    info: {
      _postman_id: uuidFrom(`tripquickly-api-${m.audience === 'frontend' ? 'frontend-' : ''}${m.version}`),
      name: m.audience === 'frontend' ? `Trip Quickly Frontend API ${m.version}` : `Trip Quickly API ${m.version}`,
      description: [`Generated by API Endpoint Management on ${m.generatedAt.slice(0, 10)}. ${m.total} endpoints switched on for ${m.version}. Sign-in: phone + password${m.customer?.otpLogin ? ', or phone + SMS code' : ''}. SMS code for new numbers on this server: ${m.customer?.otpRequired ? 'required' : 'not required'}.`, '', 'Import together with the Trip Quickly environment, fill base_url, api_secret, customer_phone and customer_password, then run “0 · Start here” in order (put the SMS code in otp_code before a verify request; sign in with 3a OR 3b).'].join('\n'),
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    auth: { type: 'apikey', apikey: [{ key: 'key', value: 'x-api-secret', type: 'string' }, { key: 'value', value: '{{api_secret}}', type: 'string' }, { key: 'in', value: 'header', type: 'string' }] },
    event: [{ listen: 'prerequest', script: { type: 'text/javascript', exec: PM_PREREQUEST } }],
    item: [...(start.length ? [{ name: '0 · Start here', description: 'Run in order. After 1 (with an SMS code) or 3b, put the code in otp_code and run the verify request. Sign in with 3a (password) or 3b (SMS code). Tokens are saved to the environment for every other request.', item: start }] : []), ...folders],
    variable: [{ key: 'api_version', value: m.version, type: 'string' }],
  };
}

export function postmanEnvironment(m) {
  return {
    id: uuidFrom(`tripquickly-env-${m.audience === 'frontend' ? 'frontend-' : ''}${m.version}`),
    name: m.audience === 'frontend' ? `Trip Quickly Frontend ${m.version}` : `Trip Quickly ${m.version}`,
    values: varsFor(m.audience).map((v) => ({ key: v.key, value: v.base ? m.baseUrl : v.version ? m.version : v.secret ? '' : (v.value ?? ''), type: v.secret ? 'secret' : 'default', enabled: true })),
    _postman_variable_scope: 'environment',
    _postman_exported_using: 'Trip Quickly API Endpoint Management',
  };
}

// ── OpenAPI 3.0 ──────────────────────────────────────────────────────────────
const OA_TYPE = { integer: 'integer', number: 'number', boolean: 'boolean', array: 'array', object: 'object' };
function oaSchema(fields) {
  const props = {};
  const required = [];
  for (const f of fields || []) {
    for (const raw of String(f.name).split(' / ')) {
      const name = raw.trim();
      if (!name || /[\s()]/.test(name)) continue;
      const parts = name.split('.');
      let o = props;
      parts.slice(0, -1).forEach((k) => { o[k] = o[k] || { type: 'object', properties: {} }; o = o[k].properties; });
      const leaf = parts.at(-1);
      const t = OA_TYPE[f.type] || 'string';
      o[leaf] = { type: t, ...(t === 'array' ? { items: {} } : {}), ...(f.description ? { description: f.description } : {}), ...(f.example !== undefined && !/^\{\{/.test(String(f.example)) ? { example: f.example } : {}) };
      if (f.required && parts.length === 1) required.push(leaf);
    }
  }
  return { type: 'object', properties: props, ...(required.length ? { required: [...new Set(required)] } : {}) };
}
/** OpenAPI 3.0 of the switched-on endpoints (reads as POST + JSON body, like the other downloads). */
export function openApi(m) {
  const paths = {};
  // Tags = the 12 groups; an operation is listed under every group that uses it (e.g. List packages under 1 and 2).
  const tagsOf = new Map();
  for (const g of m.groups || []) for (const e of g.endpoints) { const t = tagsOf.get(e.id) || []; if (!t.includes(g.label)) t.push(g.label); tagsOf.set(e.id, t); }
  for (const s of m.sections) {
    for (const e of s.endpoints) {
      // Single types share POST /{name}/get with collection entries (no idOrSlug in the body) — described there.
      if (e.id === 'content.single' && s.endpoints.some((x) => x.id === 'content.findOne')) continue;
      const p = fullPath(e, m.version).replace(new RegExp(`^/api/${m.version}`), '').replace(/:([a-zA-Z]+)/g, '{$1}') || '/';
      const params = [
        ...(e.params || []).map((x) => ({ name: x.name, in: 'path', required: true, description: x.description, schema: { type: OA_TYPE[x.type] || 'string' } })),
        ...(e.query || []).flatMap((x) => String(x.name).split(' / ').map((n) => n.trim()).filter((n) => n && !/[\s()]/.test(n)).map((n) => ({ name: n, in: 'query', required: Boolean(x.required), description: x.description, schema: { type: OA_TYPE[x.type] || 'string' } }))),
        ...((e.headers || []).includes('Cart-Token') ? [{ name: 'Cart-Token', in: 'header', required: false, schema: { type: 'string' } }] : []),
        ...(e.idempotent ? [{ name: 'Idempotency-Key', in: 'header', required: false, description: 'New UUID per action; the same one when retrying it.', schema: { type: 'string' } }] : []),
      ];
      const ok = String(e.status || 200);
      const responses = {
        [ok]: e.produces === 'application/pdf'
          ? { description: 'PDF file', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } }
          : { description: 'OK', ...(e.response != null ? { content: { 'application/json': e.altResponses?.length ? { examples: { default: { summary: 'Usual answer', value: e.response }, ...Object.fromEntries(e.altResponses.map((a, n) => [`case${n + 2}`, { summary: a.title.replace(/`/g, ''), value: a.response }])) } } : { example: e.response } } } : {}) },
      };
      for (const [code, text] of e.errors || []) responses[String(code)] = { description: text, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
      const security = e.access === 'webhook' ? [] : needsBearer(e) ? [{ apiSecret: [], bearer: [] }] : [{ apiSecret: [] }];
      const body = exampleBody(e);
      (paths[p] ||= {})[e.method.toLowerCase()] = {
        operationId: e.id, tags: tagsOf.get(e.id) || [s.title], summary: e.title, description: [e.description, e.id === 'content.findOne' ? 'For a single type (e.g. site-setting) send {} — no idOrSlug — to get its one entry.' : null, e.getPath ? `Also GET ${e.getPath} (older apps).` : null].filter(Boolean).join('\n\n') || undefined,
        ...(params.length ? { parameters: params } : {}),
        ...(e.body?.length || e.readAsPost ? { requestBody: { required: e.id === 'content.findOne' ? false : Boolean(e.body?.some((f) => f.required)), content: { 'application/json': { schema: oaSchema(e.body), ...(body ? { example: JSON.parse(JSON.stringify(body).replace(/\{\{(\w+)\}\}/g, '<$1>')) } : {}) } } } } : {}),
        responses, security,
      };
    }
  }
  return {
    openapi: '3.0.3',
    info: { title: m.title, version: m.version, description: `Generated ${m.generatedAt.slice(0, 10)} by API Endpoint Management. Every request is POST with a JSON body (the old GET reads still answer).` },
    servers: [{ url: `${m.baseUrl}/api/${m.version}` }],
    tags: (m.groups || []).map((g) => ({ name: g.label, description: g.description })),
    paths,
    components: {
      securitySchemes: { apiSecret: { type: 'apiKey', in: 'header', name: 'x-api-secret' }, bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: { Error: { type: 'object', properties: { data: { nullable: true }, error: { type: 'object', properties: { status: { type: 'integer' }, name: { type: 'string' }, message: { type: 'string' }, details: { type: 'object' } } } } } },
    },
  };
}

export const FILES = {
  md: { label: 'Markdown', name: (v) => `TripQuickly-API-${v}.md`, type: 'text/markdown; charset=utf-8' },
  docx: { label: 'Word (.docx)', name: (v) => `TripQuickly-API-${v}.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  'postman-collection': { label: 'Postman Collection v2.1', name: (v) => `TripQuickly-API-${v}.postman_collection.json`, type: 'application/json; charset=utf-8' },
  'postman-environment': { label: 'Postman Environment', name: (v) => `TripQuickly-${v}.postman_environment.json`, type: 'application/json; charset=utf-8' },
  openapi: { label: 'OpenAPI 3 (Swagger)', name: (v) => `TripQuickly-API-${v}.openapi.json`, type: 'application/json; charset=utf-8' },
  // Frontend edition: only what the website / mobile app calls, with the frontend guide.
  'frontend-md': { label: 'Frontend guide (Markdown)', audience: 'frontend', format: 'md', name: (v) => `TripQuickly-Frontend-API-${v}.md`, type: 'text/markdown; charset=utf-8' },
  'frontend-docx': { label: 'Frontend guide (Word)', audience: 'frontend', format: 'docx', name: (v) => `TripQuickly-Frontend-API-${v}.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  'frontend-postman-collection': { label: 'Frontend Postman Collection', audience: 'frontend', format: 'postman-collection', name: (v) => `TripQuickly-Frontend-API-${v}.postman_collection.json`, type: 'application/json; charset=utf-8' },
  'frontend-postman-environment': { label: 'Frontend Postman Environment', audience: 'frontend', format: 'postman-environment', name: (v) => `TripQuickly-Frontend-${v}.postman_environment.json`, type: 'application/json; charset=utf-8' },
  'frontend-openapi': { label: 'Frontend OpenAPI 3', audience: 'frontend', format: 'openapi', name: (v) => `TripQuickly-Frontend-API-${v}.openapi.json`, type: 'application/json; charset=utf-8' },
};

/** The bytes of one download. */
export function render(file, m) {
  if (FILES[file]?.format) file = FILES[file].format; // frontend-md → md (the model is already the frontend edition)
  if (file === 'md') return Buffer.from(markdown(m), 'utf8');
  if (file === 'docx') return docx(m);
  if (file === 'postman-collection') return Buffer.from(JSON.stringify(postmanCollection(m), null, 2), 'utf8');
  if (file === 'postman-environment') return Buffer.from(JSON.stringify(postmanEnvironment(m), null, 2), 'utf8');
  if (file === 'openapi') return Buffer.from(JSON.stringify(openApi(m), null, 2), 'utf8');
  return null;
}

export default { buildModel, forFrontend, AUDIENCES, varsFor, markdown, docx, postmanCollection, postmanEnvironment, openApi, render, FILES };
