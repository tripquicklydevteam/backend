/**
 * API documentation built from the endpoint catalog — Markdown, a structured model (for the Word file)
 * and OpenAPI 3. Served at GET /api/:version/endpoints and /openapi.json, and downloadable from
 * API Endpoint → Endpoints. `npm run docs:api` writes docs/API.md and docs/openapi.json.
 */
import { createHash } from 'node:crypto';
import config from '../../config/index.js';
import { ENDPOINTS, SECTIONS, SUBJECTS, fullPath, legacyPath, sectionOf } from './catalog.js';

const ACCESS_LABEL = {
  public: 'Public — visitors and signed-in users (by role permission)',
  customer: 'Signed-in customer (Bearer JWT) with the role permission',
  staff: 'Team member (Bearer JWT of a role with admin access) with the admin permission',
  content: 'By the content type permissions of the role (Public for visitors)',
  webhook: 'Payment gateway — checked by signature, no role',
  open: 'Anyone who may call the API',
};

export const REQUEST_HEADERS = [
  ['Content-Type', 'application/json (multipart/form-data for file uploads)', 'POST / PUT / PATCH with a body'],
  ['Authorization', 'Bearer <user JWT> — from POST /auth/local or /auth/register. Bearer <API token> (tq_…) for server integrations. Bearer <API_SECRET> works like x-api-secret.', 'Signed-in calls; staff and My account endpoints'],
  ['x-api-secret', 'The shared API secret (API_SECRET in .env). Required for every call when it is set — always set in Production — unless a Bearer token is sent.', 'Website / app calls without a sign-in'],
  ['Cart-Token', 'The cart token from the Cart-Token response header of POST /store/cart (also ?cart_token=).', 'Store cart and checkout'],
  ['X-Razorpay-Signature', 'Sent by Razorpay.', 'Webhook only'],
  ['Accept', 'application/json', 'Optional'],
];
export const RESPONSE_HEADERS = [
  ['X-API-Version', 'The API version that answered (e.g. v1).'],
  ['X-API-Endpoint', 'The endpoint id from this document (e.g. store.cart.add) — handy in logs.'],
  ['Cache-Control: no-store', 'API answers are never cached by browsers or proxies.'],
  ['X-Content-Type-Options: nosniff', 'Security header.'],
  ['RateLimit / RateLimit-Policy', 'Requests left in the current window (IETF draft 7).'],
  ['Retry-After', 'Seconds to wait after a 429.'],
  ['Deprecation, Link, Sunset, X-API-Deprecation-Message', 'On old addresses and deprecated versions: Link points to the new address.'],
  ['Cart-Token', 'Store cart token (cart endpoints).'],
];

export function rateLimits() {
  const s = config.security || {};
  return {
    windowSeconds: Math.round((s.rateLimitWindowMs || 60_000) / 1000),
    max: s.rateLimitMax || 300,
    authMax: s.authRateLimitMax || 20,
  };
}

/** Plain data for JSON / Word: sections with their endpoints and absolute paths. */
export function model({ version = 'v1', baseUrl = config.appUrl } = {}) {
  return {
    title: 'Trip Quickly API',
    version, baseUrl: `${baseUrl}/api/${version}`,
    generatedAt: new Date().toISOString(),
    rateLimits: rateLimits(),
    requestHeaders: REQUEST_HEADERS, responseHeaders: RESPONSE_HEADERS,
    subjects: SUBJECTS,
    lookupRules: LOOKUP_RULES, lookupRows: lookupRows(version), postmanSteps: POSTMAN_STEPS, postmanVars: POSTMAN_VARS,
    sections: SECTIONS.map((s) => ({
      ...s,
      newBase: `/api/${version}${s.mount}`,
      legacyBase: s.legacy ? `/api${s.legacy}` : null,
      endpoints: ENDPOINTS.filter((e) => e.section === s.key).map((e) => ({ ...describe(e, version), curl: curlFor(e, `${baseUrl}/api/${version}`, version) })),
    })),
  };
}


// ── Example values (shared by curl in .md / .docx and the Postman collection) ─────
const SAMPLE_BY_NAME = {
  identifier: '{{customerEmail}}', password: '{{customerPassword}}', email: 'ravi@example.com', username: 'ravi_k', firstname: 'Ravi', lastname: 'Kumar',
  token: '{{resetToken}}', currentPassword: '{{customerPassword}}', passwordConfirmation: 'New#Pass2027', code: 'WELCOME10',
  type: 'group-package', id: 12, travelDate: '2027-01-10', quantity: 2, persons: 2, variant: 'deluxe', name: 'Ravi Kumar', phone: '+919876543210',
  paymentMethod: 'razorpay', payInFull: false, acceptTerms: true, customerNote: 'Window seat please', referralCode: 'RAVI500', agentCode: 'AG1024',
  orderKey: '{{orderKey}}', razorpay_order_id: 'order_N…', razorpay_payment_id: 'pay_N…', razorpay_signature: '…',
  which: 'due', confirm: true, reason: 'Change of plans', rating: 5, title: 'Wonderful trip', body: 'Everything was well organised.', tripType: 'family',
  amount: 500, method: 'upi', upiId: 'ravi@okaxis', note: 'Please call before travel', hotelId: 3, checkIn: '2027-01-10', checkOut: '2027-01-12',
  roomTypeId: 1, rooms: [{ roomTypeId: 1, ratePlanId: 1, adults: 2, children: 0, childAges: [] }], coupon: 'WELCOME10', extras: [{ key: 'airport-pickup', qty: 1 }],
  guests: [{ name: 'Ravi Kumar', age: 34 }], arrivalTime: '15:30', specialRequests: 'High floor', source: 'website', walletKey: '{{walletKey}}',
  company: 'Sunrise Travels', city: 'Pune', message: 'We are 4 people looking for a Kerala trip in January.', phone_no: '+919876543210', place: 'Pune', website: '',
  status: 'completed', restock: true, reply: 'Thank you for travelling with us!', data: { title: 'Monsoon in Kerala', slug: 'monsoon-in-kerala' }, publishAt: '2026-12-01T09:00:00+05:30',
  'billing.firstName': 'Ravi', 'billing.lastName': 'Kumar', 'billing.phone': '+919876543210', 'billing.email': 'ravi@example.com',
  'customer.name': 'Ravi Kumar', 'customer.phone': '+919876543210', 'customer.email': 'ravi@example.com',
  travellers: [{ name: 'Ravi Kumar', age: 34, gender: 'male' }, { name: 'Asha Kumar', age: 31, gender: 'female' }],
};
/** Optional fields filled in examples — they never make a request fail. */
const SAFE_OPTIONAL = new Set(['quantity', 'lastName', 'email', 'whatsappSame', 'travellers', 'customerNote', 'acceptTerms', 'guests', 'specialRequests', 'arrivalTime', 'note', 'reason', 'title', 'tripType', 'source', 'firstname', 'lastname', 'username', 'passwordConfirmation', 'place', 'phone_no', 'restock']);
/** Payment methods that work without Razorpay (offline) — change in Postman to test online payment. */
const PAYMENT_BY_ID = { 'store.checkout': 'pay_at_office', 'hotels.book': 'pay_at_hotel' };
// Status values that fit each endpoint (the generic "completed" is for orders).
const STATUS_BY_ID = { 'staff.hotel.booking.status': 'checked_in', 'staff.contact.status': 'replied', 'staff.review.status': 'approved' };
/** Path variable → Postman variable (secret keys and values captured by earlier requests). */
function pathVar(e, name) {
  if (name === 'key') return /\/orders\//.test(e.path) ? 'orderKey' : /\/bookings\//.test(e.path) ? 'bookingKey' : /\/wallet\//.test(e.path) ? 'walletKey' : /\/cart\/items\//.test(e.path) ? 'cartItemKey' : 'key';
  return { walletKey: 'walletKey' }[name] || null;
}
/** Example value of one path parameter (for curl: placeholders for secrets; for Postman: {{variables}}). */
export function paramExample(e, p, { postman = false } = {}) {
  const v = pathVar(e, p.name);
  if (v) return postman ? `{{${v}}}` : `<${v}>`;
  if (p.example !== undefined && !/^\{\{/.test(String(p.example))) return String(p.example);
  if (p.name === 'code') return e.section === 'agents' ? 'AG1024' : 'WELCOME10';
  if (p.name === 'type') return 'group-package';
  return /id$/i.test(p.name) ? '12' : `<${p.name}>`;
}
/** The address with example values in place of :params. */
export function examplePath(e, version = 'v1', opts = {}) {
  let path = fullPath(e, version);
  for (const p of e.params || []) { const v = paramExample(e, p, opts); path = path.replace(`:${p.name}`, /^(<\w+>|\{\{\w+\}\})$/.test(v) ? v : encodeURI(v)); }
  return path;
}
/** A JSON body with every required field (and optional ones that have an example). */
export function exampleBody(e) {
  if (!e.body?.length || e.access === 'webhook' || e.contentType === 'multipart/form-data') return e.access === 'webhook' ? { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_N…', order_id: 'order_N…', amount: 1050000 } } } } : null;
  const out = {};
  for (const fld of e.body) {
    const parts0 = fld.name.split(' / ').map((x) => x.trim());
    const prefix = parts0[0].includes('.') ? parts0[0].slice(0, parts0[0].lastIndexOf('.') + 1) : '';
    for (const [i, raw] of parts0.entries()) {
      // "billing.address1 / address2 / city" → billing.address1, billing.address2, billing.city
      const name = i > 0 && prefix && !raw.includes('.') ? `${prefix}${raw}` : raw;
      if (/[()\s]/.test(name)) continue;
      const short = name.split('.').at(-1);
      // Optional fields: only harmless ones (codes, coupons, tiers, wallet would make a test request fail when they do not exist).
      if (!fld.required && fld.example === undefined && !SAFE_OPTIONAL.has(short)) continue;
      let v = fld.example !== undefined ? fld.example : SAMPLE_BY_NAME[name] !== undefined ? SAMPLE_BY_NAME[name] : SAMPLE_BY_NAME[short];
      if (name === 'status' && STATUS_BY_ID[e.id]) v = STATUS_BY_ID[e.id];
      if (name === 'paymentMethod' && PAYMENT_BY_ID[e.id]) v = PAYMENT_BY_ID[e.id];
      if (v === undefined && !fld.required) continue;
      const num = fld.type === 'integer' || fld.type === 'number';
      if (v === undefined || (num && typeof v !== 'number')) v = num ? 1 : fld.type === 'boolean' ? true : fld.type === 'array' ? [] : fld.type === 'object' ? {} : '…';
      if (e.id === 'auth.register' && name === 'password') v = '{{customerPassword}}';
      if (e.id === 'auth.register' && name === 'email') v = '{{customerEmail}}';
      if (e.id === 'auth.reset' && name === 'email') v = '{{customerEmail}}';
      if (e.id === 'auth.change' && name === 'password') v = 'New#Pass2027';
      if (e.id === 'referrals.validate' && name === 'code') v = 'RAVI500';
      if (e.id === 'referrals.apply' && name === 'code') v = 'RAVI500';
      if (e.id === 'store.wallet.withdraw' && name === 'method') v = 'upi';
      const parts = name.split('.');
      let o = out; parts.slice(0, -1).forEach((k) => { o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; o = o[k]; });
      o[parts.at(-1)] = v;
    }
  }
  return out;
}
const authHeaderOf = (d) => (d.access === 'webhook' ? 'X-Razorpay-Signature: <signature>' : d.access === 'staff' ? 'Authorization: Bearer <staffJwt>' : d.signIn ? 'Authorization: Bearer <jwt>' : 'x-api-secret: <API_SECRET>');
/** curl example (also used by the Word file). */
export function curlFor(e, base, version = 'v1') {
  const d = describe(e, version);
  const path = examplePath(e, version).replace(new RegExp(`^/api/${version}`), '');
  const q = (e.query || []).filter((x) => x.required && !/[ /]/.test(x.name)).map((x) => `${x.name}=${encodeURIComponent(x.example ?? SAMPLE_BY_NAME[x.name] ?? '')}`);
  const parts = [`curl -X ${d.method} "${base}${path}${q.length ? `?${q.join('&')}` : ''}"`, `  -H "${authHeaderOf(d)}"`];
  if (d.headers.includes('Cart-Token')) parts.push('  -H "Cart-Token: <cartToken>"');
  if (d.contentType === 'multipart/form-data') parts.push('  -F "files=@photo.jpg"');
  else {
    const b = exampleBody(e);
    if (b) parts.push('  -H "Content-Type: application/json"', `  -d '${JSON.stringify(b).replace(/\{\{(\w+)\}\}/g, '<$1>')}'`);
  }
  return parts.join(' \\\n');
}

export function describe(e, version = 'v1') {
  return {
    id: e.id, method: e.method, path: fullPath(e, version), legacyPath: legacyPath(e), title: e.title, description: e.description || '', notes: e.notes || '',
    access: e.access, accessLabel: ACCESS_LABEL[e.access] || e.access,
    permission: permissionText(e), defaults: e.defaults || [],
    signIn: Boolean(e.user), headers: e.headers || [], contentType: e.contentType || (e.body ? 'application/json' : null),
    params: e.params || [], query: e.query || [], body: e.body || [],
    status: e.status || 200, response: e.response ?? null, errors: e.errors || [], limiter: e.limiter || null,
    lookup: e.lookup || null,
  };
}

export function permissionText(e) {
  if (e.access === 'staff') return `Admin permission “${e.perm[0]}” on “${e.perm[1]}” (Roles & Permissions, same as the admin screen)`;
  if (e.access === 'content') return `Content type permission “${e.contentAction}” (Roles & Permissions → the content type row)`;
  if (e.access === 'webhook') return 'None — Razorpay signature';
  if (e.access === 'open') return 'None';
  const s = SUBJECTS[e.subject];
  return `API Endpoint → ${s ? s.label : e.subject} → “${e.title}” (${e.subject}:${e.action})`;
}

// ── Markdown ──────────────────────────────────────────────────────────────────
const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) => (rows.length ? `| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |\n${rows.map((r) => `| ${r.map(esc).join(' | ')} |`).join('\n')}\n` : '');
const fieldRows = (list) => list.map((x) => [`\`${x.name}\``, x.type, x.required ? 'yes' : 'no', `${x.description || ''}${x.example !== undefined ? ` e.g. \`${typeof x.example === 'string' ? x.example : JSON.stringify(x.example)}\`` : ''}`]);
const anchor = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const LOOKUP_RULES = [
  'Where an address has `:idOrSlug`, `:idOrNumber`, `:idOrCode` or `:idOrReference`, send **either** the numeric id **or** the readable value — a value of only digits is read as the id.',
  'Content types and packages: id or **slug** (`/api/v1/group-packages/kerala-backwaters`, `/api/v1/store/packages/group-package/kerala-backwaters`). `/api/v1/store/packages/by-slug/:slug` finds a package when the website knows only the slug.',
  'Hotels: id or slug (`/api/v1/hotels/3` = `/api/v1/hotels/pine-view-resort`), also for availability, offers and reviews.',
  'Orders and hotel bookings: id or number (`TQ-1042`, `HB-1012`) under My account (own only) and Back office. Coupons: id or code. Contact messages: id or reference (`CQ-000005`). Agents: id or agent code.',
  'Public order / booking / wallet pages use only their **secret key** (`wc_order_…`, `hb_…`, `wlt_…`) — never an id or number, so nobody can open someone else’s order by guessing.',
  'Media, customers, reviews, referrals and users: id only (they have no slug).',
];
function lookupRows(version) {
  return ENDPOINTS.filter((e) => e.lookup).map((e) => [`\`${e.method} ${fullPath(e, version)}\``, e.lookup, `\`${examplePath(e, version)}\``]);
}
export const POSTMAN_STEPS = [
  '**Easiest:** admin → **API Endpoint → Endpoints & docs → Postman** → *Download ready-to-use collection*. Choose the server address and API version; the address, test e-mails and (for a Super Admin or a role with *API Versions & Tokens → Manage*, when ticked) the server’s API secret are filled in. Import the file, choose **No environment**, type the test passwords in the collection’s **Variables** tab — done. A file with the API secret is private; each download is in the Audit log.',
  '**Or** use the generic files (the `docs` folder, or *Generic collection* / *Environment only* on the same page): import **TripQuickly-API.postman_collection.json** and **TripQuickly.postman_environment.json**, choose the **Trip Quickly** environment and fill `baseUrl`, `apiSecret`, `customerEmail` / `customerPassword` and `staffEmail` / `staffPassword` (use a test account, never a real customer).',
  'Run **0 · Start here → Sign in as customer** and **Sign in as team**: the tokens are saved to `jwt` and `staffJwt` automatically (to the collection in the ready-to-use file, to the environment otherwise).',
  'Requests then fill the next variables themselves: creating a cart saves `cartToken`, adding an item `cartItemKey`, checkout `orderKey`, a hotel booking `bookingKey`, My wallet `walletKey`.',
  'Each folder is a section; every request has the right headers and an example body, and every request checks that the answer is 2xx. Saved examples show the expected response.',
  'Collection Runner: run the **Store** or **Hotels** folder in order for an end-to-end test. Payments and webhooks need real Razorpay data — skip them in the runner.',
  'Visitors use the collection’s `x-api-secret` header (Public role); signed-in requests use `Authorization: Bearer {{jwt}}`, Back office uses `{{staffJwt}}`.',
];
export const POSTMAN_VARS = [
  { key: 'baseUrl', value: '', description: 'API base address, e.g. https://cms.tripquickly.com/api/v1' },
  { key: 'apiSecret', value: '', description: 'API_SECRET from the server .env (x-api-secret header)', secret: true },
  { key: 'customerEmail', value: '', description: 'Test customer email (Authenticated Public role)' },
  { key: 'customerPassword', value: '', description: 'Test customer password', secret: true },
  { key: 'staffEmail', value: '', description: 'Test team member email (Admin / Editor …)' },
  { key: 'staffPassword', value: '', description: 'Test team member password', secret: true },
  { key: 'jwt', value: '', description: 'Customer token', filledBy: 'Sign in as customer', secret: true },
  { key: 'staffJwt', value: '', description: 'Team token', filledBy: 'Sign in as team', secret: true },
  { key: 'cartToken', value: '', description: 'Store cart', filledBy: 'Create a cart' },
  { key: 'cartItemKey', value: '', description: 'First cart line', filledBy: 'Add a package to the cart' },
  { key: 'orderKey', value: '', description: 'Secret order key', filledBy: 'Place the order', secret: true },
  { key: 'bookingKey', value: '', description: 'Secret hotel booking key', filledBy: 'Book a hotel', secret: true },
  { key: 'walletKey', value: '', description: 'Secret wallet key', filledBy: 'My wallet', secret: true },
  { key: 'resetToken', value: '', description: 'Token from a reset email (for Reset password)' },
];

export function markdown(opts = {}) {
  const m = model(opts);
  const base = m.baseUrl;
  const L = [];
  L.push(`# ${m.title} — ${m.version}`, '');
  L.push(`Generated from the API Endpoint plugin catalog on ${m.generatedAt.slice(0, 10)}. Base URL: \`${base}\`.`, '');
  L.push('Every endpoint is part of the **API Endpoint** plugin and is checked against **Roles & Permissions** on every request. This document is also available as Word (API.docx), as JSON (`GET /api/v1/endpoints`) and as OpenAPI 3 (`GET /api/v1/openapi.json`, import into Postman or Swagger).', '');
  L.push('## Contents', '');
  L.push('1. [Getting started](#getting-started)', '2. [Testing with Postman](#testing-with-postman)', '3. [Security & headers](#security-headers)', '4. [Who may call what (Roles & Permissions)](#who-may-call-what-roles-permissions)', '5. [Errors](#errors)', '6. [Rate limits](#rate-limits)', '7. [Old addresses](#old-addresses)', '8. [Finding one item: :id or :slug](#finding-one-item-id-or-slug)');
  m.sections.forEach((s, i) => L.push(`${i + 9}. [${s.title}](#${anchor(s.title)})`));
  L.push('');

  L.push('## Getting started', '');
  L.push(`- **Base URL:** \`${base}\` — \`v1\` can also be written \`default\` or \`latest\` (API Versions page).`);
  L.push('- **Format:** JSON in and out (UTF-8). Dates are `YYYY-MM-DD`, times ISO 8601. Money is in rupees with paise as decimals (e.g. `4200.5`).');
  L.push('- **Website / app without a sign-in:** send `x-api-secret: <API_SECRET>` on every call. The caller then has the permissions of the **Public** role.');
  L.push('- **Customers:** `POST /auth/local` (or `/auth/register`) returns a `jwt`; send `Authorization: Bearer <jwt>`. The caller then has the permissions of their role (normally **Authenticated Public**). Checkout and hotel bookings made with the JWT appear under **My account**.');
  L.push('- **Team tools:** a team member signs in with `POST /auth/local` and calls the **Back office** endpoints with that JWT; the admin permissions of their role apply.');
  L.push('- **Server integrations:** API tokens (API Endpoint → API Tokens) read and write content by the token’s own scope; for other endpoints a token has the permissions of the Public role.', '');
  L.push('```bash', `curl "${base}/store/packages?type=group-package" -H "x-api-secret: <API_SECRET>"`, '```', '');

  L.push('## Testing with Postman', '');
  for (const t of POSTMAN_STEPS) L.push(`- ${t}`);
  L.push('');
  L.push(table(['Variable', 'What to put', 'Filled by'], POSTMAN_VARS.map((v) => [`\`${v.key}\``, v.description, v.filledBy || 'you'])));

  L.push('## Security & headers', '', '### Request headers', '');
  L.push(table(['Header', 'Value', 'When'], m.requestHeaders));
  L.push('### Response headers', '');
  L.push(table(['Header', 'Meaning'], m.responseHeaders));
  L.push('### Good practice', '');
  L.push('- Call the API over **HTTPS** only; never put the API secret, API tokens or JWTs in a web page that visitors can read — keep `x-api-secret` on your website server or app back end where possible.');
  L.push('- JWTs expire; a password change, a reset or “Revoke sessions” signs every device out (`401`) — sign in again.');
  L.push('- Order and booking **keys** (`wc_order_…`, `hb_…`) and **wallet keys** are secrets: whoever has one can open that order / booking / wallet. Show them only to their owner.');
  L.push('- Browsers may call the API only from the addresses in `CORS_ORIGINS`.', '');

  L.push('## Who may call what (Roles & Permissions)', '');
  L.push('| Caller | Role used | Change it in |', '| --- | --- | --- |');
  L.push('| No sign-in (only `x-api-secret`, or nothing in Development) | **Public** | Roles & Permissions → Public |');
  L.push('| Customer with a JWT | their role, normally **Authenticated Public** | Roles & Permissions → Authenticated Public |');
  L.push('| Team member with a JWT | their role (Admin, Editor, …) | Roles & Permissions → that role |');
  L.push('| API token | the token’s own content scope; Public for other endpoints | API Endpoint → API Tokens |', '');
  L.push('Each role has an **API Endpoint** group with one row per area and a tick per endpoint. Untick to switch an endpoint off for that role; the API then answers `401` (visitors, when signed-in users may use it) or `403`. Content types use their normal row (Read / Create / Update / Delete / Publish). Back-office endpoints use the same permissions as the admin screens, including assigned hotels / packages and “Sensitive data”.', '');
  L.push('Default ticks: the Public role has every public endpoint and Read on every content type; Authenticated Public has the same plus Change password and My account. Admin, Editor and Author have all public and customer endpoints so they can test the website and give these permissions.', '');
  L.push(table(['Permission row', 'What it covers'], Object.entries(m.subjects).map(([k, v]) => [`API · ${v.label} (${k})`, v.description])));

  L.push('## Errors', '');
  L.push('Every error has the same shape:', '', '```json', JSON.stringify({ data: null, error: { status: 422, name: 'ValidationError', message: 'Please fix the highlighted fields.', details: { errors: { 'billing.phone': 'Enter the mobile / phone number.' } } } }, null, 2), '```', '');
  L.push(table(['Status', 'Meaning'], [['400', 'Bad request (message says why).'], ['401', 'Sign in needed, or the JWT / API secret / token is invalid or expired.'], ['403', 'The role may not use this endpoint (Roles & Permissions).'], ['404', 'Not found — or a disabled section / unknown endpoint.'], ['409', 'Not possible right now (sold out, already cancelled …).'], ['422', 'Validation — `error.details.errors` has a message per field.'], ['429', 'Too many requests — see Retry-After.'], ['500', 'Server error (details are logged, not returned).'], ['503', 'A section is starting or switched off.']]));

  L.push('## Rate limits', '');
  L.push(`- Every API call: **${m.rateLimits.max} requests per ${m.rateLimits.windowSeconds} s** per IP address (RATE_LIMIT_MAX / RATE_LIMIT_WINDOW_MS). An API version may have its own limit.`);
  L.push(`- Sign-in, password, checkout, payment, cancellation and other sensitive calls (marked *strict limit*): **${m.rateLimits.authMax} per 15 minutes** per IP (AUTH_RATE_LIMIT_MAX).`);
  L.push('- Contact form: messages per hour per network (Contact form settings). Payment webhooks are not limited.', '');

  L.push('## Old addresses', '');
  L.push('Before the API Endpoint plugin some sections had their own addresses. They **keep working** (same permissions), and answer with `Deprecation: true` and a `Link` header to the new address. Move to the new addresses when convenient.', '');
  L.push(table(['Old', 'New'], m.sections.filter((s) => s.legacyBase).map((s) => [`${s.legacyBase}/…`, `${s.newBase}/…`])));
  L.push('Razorpay webhook: both `/api/store/webhooks/razorpay` and `/api/v1/store/webhooks/razorpay` work.', '');

  L.push('## Finding one item: :id or :slug', '');
  for (const t of LOOKUP_RULES) L.push(`- ${t}`);
  L.push('');
  L.push(table(['Endpoint', 'Look up by', 'Example'], lookupRows(m.version)));

  for (const s of m.sections) {
    L.push(`## ${s.title}`, '', s.description, '');
    if (s.key === 'content') L.push('Replace `:plural` with the plural API ID of the type (Content-Type Builder → API ID). Responses follow the Strapi style `{ data, meta }`. Whether a role may call these depends on the type’s row in Roles & Permissions.', '');
    L.push(table(['Method', 'Path', 'What', 'Who'], s.endpoints.map((d) => [d.method, `\`${d.path}\``, d.title, d.access])));
    for (const d of s.endpoints) {
      L.push(`### ${d.title}`, '');
      L.push(`\`${d.method} ${d.path}\`  ·  id \`${d.id}\`${d.limiter ? '  ·  *strict limit*' : ''}`, '');
      if (d.description) L.push(d.description, '');
      L.push(`- **Access:** ${d.accessLabel}${d.signIn ? ' — sign-in required' : ''}`);
      L.push(`- **Permission:** ${d.permission}`);
      if (d.lookup) L.push(`- **Look up by:** ${d.lookup}`);
      if (d.defaults.length) L.push(`- **Ticked by default for:** ${d.defaults.map((r) => (r === 'public' ? 'Public' : 'Authenticated Public')).join(', ')}`);
      if (d.legacyPath) L.push(`- **Old address:** \`${d.legacyPath}\` (deprecated)`);
      const hdr = [d.access === 'webhook' ? 'X-Razorpay-Signature' : d.signIn || d.access === 'staff' ? 'Authorization: Bearer <jwt>' : 'x-api-secret or Authorization', ...(d.contentType ? [`Content-Type: ${d.contentType}`] : []), ...d.headers.filter((h) => h !== 'X-Razorpay-Signature')];
      L.push(`- **Headers:** ${hdr.map((h) => `\`${h}\``).join(', ')}`);
      if (d.notes) L.push(`- **Note:** ${d.notes}`);
      L.push('');
      if (d.params.length) L.push('**Path parameters**', '', table(['Name', 'Type', 'Required', 'Description'], fieldRows(d.params)));
      if (d.query.length) L.push('**Query parameters**', '', table(['Name', 'Type', 'Required', 'Description'], fieldRows(d.query)));
      if (d.body.length) L.push(`**Body** (${d.contentType})`, '', table(['Field', 'Type', 'Required', 'Description'], fieldRows(d.body)));
      L.push('**Example request**', '', '```bash', curlFor(ENDPOINTS.find((x) => x.id === d.id), base, m.version), '```', '');
      if (d.response !== null) L.push(`**Response ${d.status}**`, '', '```json', JSON.stringify(d.response, null, 2), '```', '');
      if (d.errors.length) L.push('**Errors**', '', table(['Status', 'When'], d.errors.map(([c, t]) => [String(c), t])));
    }
  }
  return `${L.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// ── OpenAPI 3 ─────────────────────────────────────────────────────────────────
const oaType = (t) => (['integer', 'number', 'boolean', 'array', 'object'].includes(t) ? t : t === 'file[]' ? 'array' : 'string');
export function openApi({ version = 'v1', baseUrl = config.appUrl } = {}) {
  const paths = {};
  for (const e of ENDPOINTS) {
    const d = describe(e, version);
    const p = d.path.replace(new RegExp(`^/api/${version}`), '').replace(/:([a-zA-Z]+)/g, '{$1}') || '/';
    const op = {
      operationId: e.id, summary: e.title, description: [d.description, d.notes, `Permission: ${d.permission}`].filter(Boolean).join('\n\n'),
      tags: [sectionOf(e.section)?.title || e.section],
      parameters: [
        ...d.params.map((x) => ({ name: x.name, in: 'path', required: true, description: x.description, schema: { type: oaType(x.type) } })),
        ...d.query.filter((x) => !/[ /]/.test(x.name)).map((x) => ({ name: x.name, in: 'query', required: x.required, description: x.description, schema: { type: oaType(x.type) } })),
        ...(d.headers.includes('Cart-Token') ? [{ name: 'Cart-Token', in: 'header', required: false, schema: { type: 'string' } }] : []),
      ],
      security: e.access === 'webhook' || e.access === 'open' ? [] : d.signIn || e.access === 'staff' ? [{ bearer: [] }] : [{ apiSecret: [] }, { bearer: [] }],
      responses: { [String(d.status)]: { description: 'OK', content: d.response !== null ? { 'application/json': { example: d.response } } : undefined }, ...Object.fromEntries(d.errors.map(([c, t]) => [String(c), { description: t }])) },
    };
    if (d.body.length) {
      const props = {}; const required = [];
      for (const x of d.body) { if (/[ /(]/.test(x.name)) continue; props[x.name] = { type: oaType(x.type), description: x.description, ...(x.example !== undefined ? { example: x.example } : {}) }; if (x.required) required.push(x.name); }
      op.requestBody = { required: required.length > 0, content: { [d.contentType || 'application/json']: { schema: { type: 'object', properties: props, ...(required.length ? { required } : {}) } } } };
    }
    paths[p] ||= {};
    paths[p][e.method.toLowerCase()] = op;
  }
  return {
    openapi: '3.0.3',
    info: { title: 'Trip Quickly API', version, description: 'Generated from the API Endpoint plugin. Every endpoint is checked against Roles & Permissions.' },
    servers: [{ url: `${baseUrl}/api/${version}` }],
    components: { securitySchemes: { apiSecret: { type: 'apiKey', in: 'header', name: 'x-api-secret' }, bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT or tq_ API token' } } },
    tags: SECTIONS.map((s) => ({ name: s.title, description: s.description })),
    paths,
  };
}

// ── Postman (collection v2.1 + environment) ───────────────────────────────────
const uuidFrom = (text) => { const h = createHash('sha1').update(text).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const CONTENT_WRITE = ['content.create', 'content.update', 'content.delete', 'content.restore', 'content.publish', 'content.unpublish'];
const sampleQuery = (name) => SAMPLE_BY_NAME[name];
/** Test script lines per endpoint: check 2xx and save values for the next requests. */
function pmTests(e, saveAs = null) {
  const t = ["pm.test('status is 2xx', () => pm.expect(pm.response.code).to.be.within(200, 299));"];
  const j = 'const j = pm.response.json();';
  if (saveAs === 'staffJwt') t.push(j, "if (j.jwt) pm.environment.set('staffJwt', j.jwt);");
  else if (['auth.login', 'auth.register', 'auth.reset', 'auth.change'].includes(e.id)) t.push(j, "if (j.jwt) pm.environment.set('jwt', j.jwt);");
  if (e.id === 'store.cart.create' || e.id === 'store.cart.add') t.push("const ct = pm.response.headers.get('Cart-Token'); if (ct) pm.environment.set('cartToken', ct);");
  if (e.id === 'store.cart.add') t.push(j, "const it = (j.data && j.data.items) || []; if (it.length) pm.environment.set('cartItemKey', it[it.length - 1].key);");
  if (e.id === 'store.checkout') t.push(j, "if (j.data && j.data.order) pm.environment.set('orderKey', j.data.order.key);");
  if (e.id === 'hotels.book') t.push(j, "if (j.data && j.data.booking) pm.environment.set('bookingKey', j.data.booking.key);");
  if (e.id === 'account.wallet') t.push(j, "if (j.data && j.data.key) pm.environment.set('walletKey', j.data.key);");
  return [{ listen: 'test', script: { type: 'text/javascript', exec: t } }];
}
function pmRequest(e, version, { name, body: bodyOverride, auth: authOverride } = {}) {
  const d = describe(e, version);
  const rel = fullPath(e, version).replace(new RegExp(`^/api/${version}`), '') || '/';
  const query = [];
  for (const q of e.query || []) for (const raw of q.name.split(' / ')) {
    const k = raw.trim(); if (/[\s()[\]]/.test(k)) continue;
    const v = q.example ?? sampleQuery(k);
    query.push({ key: k, value: v === undefined ? '' : String(v), description: q.description, ...(q.required ? {} : { disabled: true }) });
  }
  const on = query.filter((q) => !q.disabled);
  const url = {
    raw: `{{baseUrl}}${rel}${on.length ? `?${on.map((q) => `${q.key}=${q.value}`).join('&')}` : ''}`,
    host: ['{{baseUrl}}'], path: rel.split('/').filter(Boolean),
    ...(query.length ? { query } : {}),
    ...((e.params || []).length ? { variable: e.params.map((p) => ({ key: p.name, value: paramExample(e, p, { postman: true }), description: `${p.description}${p.type ? ` (${p.type})` : ''}` })) } : {}),
  };
  const header = [{ key: 'Accept', value: 'application/json' }];
  if (d.headers.includes('Cart-Token')) header.push({ key: 'Cart-Token', value: '{{cartToken}}' });
  if (e.access === 'webhook') header.push({ key: 'X-Razorpay-Signature', value: '<signature from Razorpay>' });
  let body;
  if (d.contentType === 'multipart/form-data') body = { mode: 'formdata', formdata: [{ key: 'files', type: 'file', src: [], description: 'Choose one or more files' }, { key: 'folderId', value: '', type: 'text', disabled: true }] };
  else {
    const b = bodyOverride || exampleBody(e);
    if (b) { header.push({ key: 'Content-Type', value: 'application/json' }); body = { mode: 'raw', raw: JSON.stringify(b, null, 2), options: { raw: { language: 'json' } } }; }
  }
  let auth;
  if (authOverride) auth = authOverride;
  else if (e.access === 'webhook') auth = { type: 'noauth' };
  else if (e.access === 'staff' || CONTENT_WRITE.includes(e.id)) auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{staffJwt}}', type: 'string' }] };
  else if (e.user) auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{jwt}}', type: 'string' }] };
  const description = [
    d.description, d.notes && `Note: ${d.notes}`,
    `Access: ${d.accessLabel}${d.signIn ? ' — sign-in required' : ''}`, `Permission: ${d.permission}`,
    d.lookup && `Look up by: ${d.lookup}`, d.legacyPath && `Old address (deprecated): ${d.legacyPath}`,
    d.body.length && `Body fields:\n${d.body.map((x) => `- ${x.name} (${x.type}${x.required ? ', required' : ''}) — ${x.description || ''}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
  const request = { method: e.method, header, url, description, ...(body ? { body } : {}), ...(auth ? { auth } : {}) };
  const item = { name: name || `${e.title}`, id: uuidFrom(`${e.id}:${name || ''}`), request, event: pmTests(e, authOverride?.saveAs), response: [] };
  if (d.response !== null) {
    item.response.push({ name: `${d.status} example`, originalRequest: request, status: d.status === 201 ? 'Created' : 'OK', code: d.status, _postman_previewlanguage: 'json', header: [{ key: 'Content-Type', value: 'application/json' }], body: JSON.stringify(d.response, null, 2) });
  }
  return item;
}

/**
 * Postman collection.
 *  values: { baseUrl?, apiSecret?, customerEmail?, staffEmail? } → "ready to use": every variable is stored in the
 *  collection itself with these values, and tokens / keys are saved to the collection — import and send, no environment.
 */
export function postmanCollection({ version = 'v1', baseUrl = config.appUrl, values = null, name = null } = {}) {
  const login = ENDPOINTS.find((e) => e.id === 'auth.login');
  const start = {
    name: '0 · Start here', description: 'Sign in once; the tokens are saved to the environment (jwt, staffJwt) for every other request.',
    item: [
      pmRequest(login, version, { name: 'Sign in as customer (saves jwt)', body: { identifier: '{{customerEmail}}', password: '{{customerPassword}}' } }),
      (() => { const it = pmRequest(login, version, { name: 'Sign in as team (saves staffJwt)', body: { identifier: '{{staffEmail}}', password: '{{staffPassword}}' } }); it.event = pmTests(login, 'staffJwt'); return it; })(),
      pmRequest(ENDPOINTS.find((e) => e.id === 'meta.endpoints'), version, { name: 'List all endpoints' }),
    ],
  };
  const folders = SECTIONS.map((s, i) => ({
    name: `${i + 1} · ${s.title}`,
    description: `${s.description}\n\nNew address: /api/${version}${s.mount || ''}${s.legacy ? `\nOld address (still works): /api${s.legacy}` : ''}`,
    item: ENDPOINTS.filter((e) => e.section === s.key).map((e) => pmRequest(e, version)),
  })).filter((f) => f.item.length);
  const collection = {
    info: {
      _postman_id: uuidFrom(`tripquickly-api-${version}`),
      name: `Trip Quickly API ${version}`,
      description: [`Generated from the API Endpoint plugin. ${ENDPOINTS.length} endpoints.`, `Base URL: ${baseUrl}/api/${version}`, '', '## How to use', ...POSTMAN_STEPS.map((t) => `- ${t}`), '', '## Finding one item', ...LOOKUP_RULES.map((t) => `- ${t}`)].join('\n'),
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    auth: { type: 'apikey', apikey: [{ key: 'key', value: 'x-api-secret', type: 'string' }, { key: 'value', value: '{{apiSecret}}', type: 'string' }, { key: 'in', value: 'header', type: 'string' }] },
    item: [start, ...folders],
    variable: [{ key: 'baseUrl', value: `${baseUrl}/api/${version}`, type: 'string' }],
  };
  if (!values) return collection;
  // Ready to use: all variables live in the collection, filled in; scripts save to the collection.
  collection.info.name = name || `Trip Quickly API ${version} — ${String(values.baseUrl || baseUrl).replace(/^https?:\/\//, '')}`;
  collection.info._postman_id = uuidFrom(`tripquickly-ready-${collection.info.name}`);
  collection.info.description = [
    'Ready to use: the server address' + (values.apiSecret ? ', the API secret' : '') + ' and test accounts are already filled in (Variables tab of this collection).',
    'Import, choose “No environment” (top right — an environment with the same variable names would win), then run 0 · Start here → Sign in. Type the test passwords in the Variables tab first.',
    values.apiSecret ? 'This file contains the API secret of the server: keep it private, do not share or commit it.' : 'No API secret inside: if the server has API_SECRET, fill apiSecret in the Variables tab.',
    '', collection.info.description,
  ].join('\n');
  const filled = { ...values, baseUrl: `${String(values.baseUrl || baseUrl).replace(/\/+$/, '')}/api/${version}` };
  collection.variable = POSTMAN_VARS.map((v) => ({ key: v.key, value: filled[v.key] ? String(filled[v.key]) : '', type: 'string', description: v.description }));
  collection.item[0].description = 'Type the test passwords in the collection’s Variables tab, then sign in once; the tokens are saved to the collection (jwt, staffJwt) for every other request.';
  const toCollection = (items) => items.forEach((it) => {
    if (it.item) return toCollection(it.item);
    for (const ev of it.event || []) ev.script.exec = ev.script.exec.map((line) => line.replace(/pm\.environment\.set\(/g, 'pm.collectionVariables.set('));
  });
  toCollection(collection.item);
  return collection;
}

/** Postman environment; `values` pre-fills apiSecret / customerEmail / staffEmail. */
export function postmanEnvironment({ version = 'v1', baseUrl = config.appUrl, name = 'Trip Quickly', values = {} } = {}) {
  return {
    id: uuidFrom(`tripquickly-env-${name}`),
    name,
    values: POSTMAN_VARS.map((v) => ({ key: v.key, value: v.key === 'baseUrl' ? `${String(baseUrl).replace(/\/+$/, '')}/api/${version}` : values[v.key] ? String(values[v.key]) : '', type: v.secret ? 'secret' : 'default', enabled: true })),
    _postman_variable_scope: 'environment',
  };
}

export default {
  model, markdown, openApi, describe, postmanCollection, postmanEnvironment, curlFor, examplePath, exampleBody,
  /** GET /api/:version/endpoints */
  endpointsJson(req, res) {
    const v = req.apiVersion?.name || 'v1';
    res.json({ data: ENDPOINTS.map((e) => { const d = describe(e, v); return { id: d.id, section: e.section, method: d.method, path: d.path, legacyPath: d.legacyPath, title: d.title, access: d.access, permission: d.permission, signIn: d.signIn }; }), meta: { version: v, total: ENDPOINTS.length } });
  },
  /** GET /api/:version/openapi.json */
  openApiJson(req, res) {
    res.json(openApi({ version: req.apiVersion?.name || 'v1' }));
  },
};
