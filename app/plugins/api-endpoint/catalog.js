/**
 * API Endpoint catalog — the single list of every REST endpoint of Trip Quickly.
 *
 * One entry per endpoint. It drives:
 *   - the permission check (guard.js): which role may call it (Roles & Permissions → API Endpoint),
 *   - the admin page (API Endpoint → Endpoints) and the downloadable docs (.md / .docx / OpenAPI),
 *   - the old-URL aliases (/api/store/… → /api/v1/store/…).
 *
 * access:
 *   public    – website / app visitors. Allowed when the caller's role has `subject:action`
 *               (visitors without a sign-in use the "Public" role).
 *   customer  – needs a signed-in user (Bearer JWT) whose role has `subject:action`.
 *   staff     – needs a signed-in team member whose role has the admin permission `perm` ([action, subject]),
 *               exactly like the admin screen. Assigned hotels / packages and "Sensitive data" apply.
 *   content   – the generic content-type API; uses the content type permissions of the role.
 *   webhook   – called by a payment gateway; checked by signature, no role.
 *
 * defaults: roles that get the permission when the endpoint first appears ('public', 'authenticated').
 *           The team changes them afterwards in Roles & Permissions.
 */

export const SECTIONS = [
  { key: 'core', title: 'Authentication, account basics & media', mount: '', legacy: null, plugin: null, description: 'Sign in, register, passwords, the signed-in user and the media library (read).' },
  { key: 'content', title: 'Content (all content types)', mount: '', legacy: null, plugin: null, description: 'Every collection and single type made in the Content-Type Builder: packages, hotels, blogs, pages, destinations…' },
  { key: 'account', title: 'My account (customers)', mount: '/account', legacy: null, plugin: 'api-endpoint', description: 'The signed-in customer’s profile, orders, hotel bookings and wallet.' },
  { key: 'store', title: 'Store — packages, cart, checkout & orders', mount: '/store', legacy: '/store', plugin: 'woocommerce', description: 'Group and personal packages: list, prices and offers, cart, checkout, payments, orders, cancellation, wallet, reviews and waitlist.' },
  { key: 'hotels', title: 'Hotels — search, quote & bookings', mount: '/hotels', legacy: '/hotels', plugin: 'hotel', description: 'Hotel search, details and availability, offers, quote, booking, payment, cancellation, reviews and waitlist.' },
  { key: 'referrals', title: 'Refer a friend', mount: '/referrals', legacy: '/store/referrals', plugin: 'referral', description: 'Referral programme rules, check and use a code, the customer’s own code and rewards.' },
  { key: 'agents', title: 'Travel agents', mount: '/agents', legacy: '/store/agents', plugin: 'agents', description: 'Apply to become an agent; check an agent code before checkout.' },
  { key: 'contact', title: 'Contact Us form', mount: '/contact', legacy: '/contact', plugin: 'contact-form', description: 'The form settings and sending a message.' },
  { key: 'staff', title: 'Back office (team)', mount: '/staff', legacy: null, plugin: 'api-endpoint', description: 'For the team’s own tools and integrations: orders, customers, coupons, reviews, wallets, hotel bookings, contact messages, agents, referrals, users and media upload. Same permissions as the admin screens.' },
];

/** Permission subjects shown in Roles & Permissions → API Endpoint (one row each, one tick per endpoint). */
export const SUBJECTS = {
  'api-auth': { label: 'Sign-in & passwords', description: 'Login, registration and password endpoints.' },
  'api-account': { label: 'My account', description: 'The signed-in customer’s own profile, orders, bookings and wallet (needs a sign-in).' },
  'api-media': { label: 'Media (read)', description: 'Read files of the Media Library.' },
  'api-store': { label: 'Store · packages & offers', description: 'Package list and details, festival prices / offers, reviews, waitlist.' },
  'api-store-cart': { label: 'Store · cart', description: 'Create and change a cart, coupons.' },
  'api-store-orders': { label: 'Store · checkout & orders', description: 'Checkout, payment, the order page, pay the next installment, cancel, review.' },
  'api-store-wallet': { label: 'Store · wallet', description: 'Wallet balance and statement by its private key, withdrawal requests.' },
  'api-hotels': { label: 'Hotels · search & details', description: 'Filters, search, details, availability, offers, reviews, waitlist, quote.' },
  'api-hotel-bookings': { label: 'Hotels · bookings', description: 'Book, payment, the booking page, cancel, review.' },
  'api-referrals': { label: 'Refer a friend', description: 'Programme, check / use a code, my referrals.' },
  'api-agents': { label: 'Travel agents', description: 'Apply, check an agent code.' },
  'api-contact': { label: 'Contact Us form', description: 'Form settings and sending a message.' },
};

// ── tiny builders ─────────────────────────────────────────────────────────────
const f = (name, type, required, description, example) => ({ name, type, required: Boolean(required), description, ...(example !== undefined ? { example } : {}) });
const P = 'public';
const BOTH = ['public', 'authenticated'];
const AUTH_ONLY = ['authenticated'];

const E = {
  validation: [422, 'ValidationError — `error.details.errors` holds a message per field.'],
  notFound: [404, 'NotFound — no such item (or the key is wrong).'],
  rate: [429, 'Too many requests — wait and retry (see the `RateLimit` / `Retry-After` headers).'],
  auth: [401, 'Unauthorized — sign-in needed or the token is invalid / expired.'],
  forbidden: [403, 'Forbidden — the caller’s role does not have this permission.'],
  conflict: [409, 'Conflict — not possible in the current state (message says why).'],
  unavailable: [503, 'The section is starting or switched off.'],
};

const ORDER_EXAMPLE = { number: 'TQ-1042', key: 'wc_order_9f2c…', status: 'processing', statusLabel: 'Processing', currency: 'INR', totals: { subtotal: 42000, discount: 2000, tax: 2000, tcs: 0, total: 42000, refunded: 0 }, items: [{ type: 'group-package', id: 12, name: 'Kerala Backwaters — Deluxe', travelDate: '2027-01-10', quantity: 2, unitPrice: 21000, total: 42000 }], payments: { paid: 10500, due: 31500, nextDueDate: '2026-12-10' }, wallet: { key: 'wk_…', balance: 0 }, paid: false, createdAt: '2026-11-28T10:00:00.000Z' };
const BOOKING_EXAMPLE = { number: 'HB-1012', key: 'hb_…', status: 'confirmed', hotel: { id: 3, name: 'Pine View Resort' }, checkIn: '2026-12-20', checkOut: '2026-12-22', nights: 2, rooms: [{ roomType: 'Deluxe Room', ratePlan: 'Room only', adults: 2, children: 0 }], totals: { subtotal: 8400, tax: 420, total: 8820 }, paymentStatus: 'unpaid' };
const CART_EXAMPLE = { token: 'ct_…', items: [{ key: 'a1b2', type: 'group-package', id: 12, name: 'Kerala Backwaters', variant: 'deluxe', travelDate: '2027-01-10', quantity: 2, unitPrice: 21000, total: 42000 }], coupons: ['WELCOME10'], totals: { subtotal: 42000, discount: 4200, tax: 1890, total: 39690 }, errors: [], notices: [] };
const BILLING = [
  f('billing.firstName', 'string', true, 'First name (≤ 80).', 'Ravi'),
  f('billing.lastName', 'string', false, 'Last name.', 'Kumar'),
  f('billing.phone', 'string', true, 'Mobile number — 10-digit Indian or + country code.', '+919876543210'),
  f('billing.email', 'string', false, 'Email (confirmation and documents are sent here).', 'ravi@example.com'),
  f('billing.whatsappSame', 'boolean', false, 'The phone number is on WhatsApp (default true).', true),
  f('billing.whatsapp', 'string', false, 'Another WhatsApp number when whatsappSame is false.'),
  f('billing.address1 / address2 / city / state / postcode / country', 'string', false, 'Address. country = 2-letter code (default IN).'),
];

// ── Core: auth, me, media ─────────────────────────────────────────────────────
const core = [
  { id: 'auth.login', section: 'core', method: 'POST', path: '/auth/local', title: 'Sign in', access: 'public', subject: 'api-auth', action: 'login', defaults: BOTH, limiter: 'auth',
    description: 'Exchange email (or username) and password for a JWT. Send it as `Authorization: Bearer <jwt>` on later calls. MFA / password-policy plugins may refuse (e.g. a password change is required first).',
    body: [f('identifier', 'string', true, 'Email or username (alias: email).', 'ravi@example.com'), f('password', 'string', true, 'Password.', '••••••••'), f('code', 'string', false, '6-digit authenticator code when the account uses two-factor authentication (alias: otp).')],
    response: { jwt: 'eyJhbGciOiJIUzI1NiIs…', user: { id: 7, email: 'ravi@example.com', firstname: 'Ravi', roleId: 5 } },
    errors: [[400, 'Wrong email or password, or the account is locked / inactive.'], E.rate] },
  { id: 'auth.register', section: 'core', method: 'POST', path: '/auth/register', title: 'Register a customer account', access: 'public', subject: 'api-auth', action: 'register', defaults: BOTH, limiter: 'auth',
    description: 'Creates a user with the “Authenticated Public” role and returns a JWT. Only when Settings → General → “Public registration” is on.',
    body: [f('email', 'string', true, 'Email address.', 'ravi@example.com'), f('password', 'string', true, 'Must follow the password rules (GET /auth/password-rules).'), f('username', 'string', false, 'Username.'), f('firstname', 'string', false, 'First name.'), f('lastname', 'string', false, 'Last name.')],
    response: { jwt: 'eyJ…', user: { id: 8, email: 'ravi@example.com' } }, status: 201,
    errors: [[403, 'Public registration is switched off.'], E.validation, E.rate] },
  { id: 'auth.forgot', section: 'core', method: 'POST', path: '/auth/forgot-password', title: 'Forgot password — email a reset link', access: 'public', subject: 'api-auth', action: 'forgot-password', defaults: BOTH, limiter: 'auth',
    description: 'Always answers the same way (does not reveal whether the email has an account). The link goes to the website reset page set in Settings → Sign-in & passwords.',
    body: [f('email', 'string', true, 'Account email.', 'ravi@example.com')], response: { ok: true, message: 'If an account exists for this email, a reset link has been sent. It expires in 60 minutes.' }, errors: [E.validation, E.rate] },
  { id: 'auth.reset', section: 'core', method: 'POST', path: '/auth/reset-password', title: 'Reset password with the emailed token', access: 'public', subject: 'api-auth', action: 'reset-password', defaults: BOTH, limiter: 'auth',
    description: 'Sets a new password and signs the account out on every other device. Returns a fresh JWT (null when MFA is required — sign in normally).',
    body: [f('email', 'string', true, 'Account email (from the link).'), f('token', 'string', true, 'Token from the link (?token=…).'), f('password', 'string', true, 'New password.'), f('passwordConfirmation', 'string', false, 'Repeat of the new password.')],
    response: { ok: true, message: 'Password updated.', jwt: 'eyJ…', user: { id: 7 } }, errors: [[400, 'The link is invalid, used or expired.'], E.validation, E.rate] },
  { id: 'auth.change', section: 'core', method: 'POST', path: '/auth/change-password', title: 'Change password (signed in)', access: 'customer', subject: 'api-auth', action: 'change-password', defaults: AUTH_ONLY, user: true, limiter: 'auth',
    body: [f('currentPassword', 'string', true, 'Current password.'), f('password', 'string', true, 'New password.'), f('passwordConfirmation', 'string', false, 'Repeat of the new password.')],
    response: { ok: true, message: 'Password changed. Other devices were signed out.', jwt: 'eyJ…' }, errors: [E.auth, E.validation, E.rate] },
  { id: 'auth.rules', section: 'core', method: 'GET', path: '/auth/password-rules', title: 'Password rules for sign-up / reset forms', access: 'public', subject: 'api-auth', action: 'password-rules', defaults: BOTH,
    response: { data: { minLength: 12, requireUpper: true, requireNumber: true, requireSymbol: true, list: ['At least 12 characters', 'An upper-case letter', 'A number', 'A symbol'] } } },
  { id: 'users.me', section: 'core', method: 'GET', path: '/users/me', title: 'The signed-in user', access: 'customer', subject: 'api-account', action: 'me', defaults: AUTH_ONLY, user: true,
    response: { data: { id: 7, email: 'ravi@example.com', username: null, firstname: 'Ravi', lastname: 'Kumar', isActive: true, roleId: 5 } }, errors: [E.auth] },
  { id: 'media.list', section: 'core', method: 'GET', path: '/media', title: 'List media files', access: 'public', subject: 'api-media', action: 'list', defaults: BOTH,
    query: [f('q', 'string', false, 'Search by name.'), f('kind', 'string', false, 'image | video | document | audio'), f('folder', 'integer', false, 'Folder id.'), f('page', 'integer', false, 'Page (default 1).'), f('pageSize', 'integer', false, 'Per page (default 40).')],
    response: { data: [{ id: 15, name: 'kerala.jpg', url: '/uploads/kerala.jpg', mime: 'image/jpeg', width: 1600, height: 900, formats: { thumbnail: { url: '/uploads/thumbnail_kerala.jpg' } } }], meta: { pagination: { page: 1, pageSize: 40, total: 1 } } } },
  { id: 'media.one', section: 'core', method: 'GET', path: '/media/:id', title: 'One media file', access: 'public', subject: 'api-media', action: 'view', defaults: BOTH,
    params: [f('id', 'integer', true, 'Media id (files have no slug).', 15)], response: { data: { id: 15, name: 'kerala.jpg', url: '/uploads/kerala.jpg' }, meta: {} }, errors: [E.notFound] },
];

// ── Content (generic, documented once) ────────────────────────────────────────
const CONTENT_Q = [
  f('filters[field][$op]', 'string', false, 'Filter, e.g. filters[slug][$eq]=kerala. Ops: $eq $ne $lt $lte $gt $gte $in $notIn $contains $startsWith $null.'),
  f('sort', 'string', false, 'e.g. sort=createdAt:desc or sort[0]=title:asc'),
  f('pagination[page] / pagination[pageSize]', 'integer', false, 'Page and size (max 100).'),
  f('populate', 'string', false, '* or a list of relation / media / component fields to include.'),
  f('fields', 'string', false, 'Only these fields.'),
  f('q', 'string', false, 'Full-text search.'),
  f('richText', 'string', false, 'html (default) | blocks | json | all'),
  f('status', 'string', false, 'draft | scheduled | all — needs Update permission on the type.'),
];
const content = [
  { id: 'content.find', section: 'content', method: 'GET', path: '/:plural', title: 'List entries of a collection type', access: 'content', contentAction: 'read', defaults: BOTH, query: CONTENT_Q,
    params: [f('plural', 'string', true, 'Plural API ID, e.g. group-packages, hotel-properties, blogs, pages, destinations.', 'group-packages')],
    response: { data: [{ id: 12, documentId: 'k3…', title: 'Kerala Backwaters', slug: 'kerala-backwaters', publishedAt: '2026-10-01T00:00:00.000Z' }], meta: { pagination: { page: 1, pageSize: 25, pageCount: 1, total: 1 } } }, errors: [E.forbidden, E.notFound] },
  { id: 'content.findOne', section: 'content', method: 'GET', path: '/:plural/:idOrSlug', title: 'One entry (by id or slug)', lookup: 'id or slug', access: 'content', contentAction: 'read', defaults: BOTH, query: CONTENT_Q.slice(3),
    params: [f('plural', 'string', true, 'Plural API ID.', 'group-packages'), f('idOrSlug', 'string', true, 'Numeric id (12) or the entry’s slug (kerala-backwaters).', 'kerala-backwaters')], response: { data: { id: 12, title: 'Kerala Backwaters' }, meta: {} }, errors: [E.forbidden, E.notFound] },
  { id: 'content.create', section: 'content', method: 'POST', path: '/:plural', title: 'Create an entry', access: 'content', contentAction: 'create', status: 201, params: [f('plural', 'string', true, 'Plural API ID.', 'blogs')],
    body: [f('data', 'object', true, 'Field values ({ "data": { … } } or the bare object). Unknown fields are ignored.')], response: { data: { id: 13 }, meta: {} }, errors: [E.forbidden, E.validation] },
  { id: 'content.update', section: 'content', method: 'PUT', path: '/:plural/:idOrSlug', title: 'Update an entry (PATCH works too)', access: 'content', contentAction: 'update', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')], 
    body: [f('data', 'object', true, 'Only the fields to change.')], response: { data: { id: 13 }, meta: {} }, errors: [E.forbidden, E.validation, E.notFound] },
  { id: 'content.delete', section: 'content', method: 'DELETE', path: '/:plural/:idOrSlug', title: 'Move an entry to the Trash', access: 'content', contentAction: 'delete', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')],  response: { data: { id: 13 }, meta: { trashed: true } }, errors: [E.forbidden, E.notFound] },
  { id: 'content.restore', section: 'content', method: 'POST', path: '/:plural/:idOrSlug/restore', title: 'Restore an entry from the Trash', access: 'content', contentAction: 'delete', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')],  response: { data: { id: 13 } }, errors: [E.forbidden, E.notFound] },
  { id: 'content.publish', section: 'content', method: 'POST', path: '/:plural/:idOrSlug/publish', title: 'Publish (or schedule) an entry', access: 'content', contentAction: 'publish', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')], 
    body: [f('publishAt', 'string', false, 'ISO date-time to schedule instead of publishing now.', '2026-12-01T09:00:00+05:30')], response: { data: { id: 13, status: 'published' }, meta: {} }, errors: [E.forbidden, E.notFound] },
  { id: 'content.unpublish', section: 'content', method: 'POST', path: '/:plural/:idOrSlug/unpublish', title: 'Unpublish an entry (also cancels a schedule)', access: 'content', contentAction: 'publish', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')],  response: { data: { id: 13, status: 'draft' } }, errors: [E.forbidden, E.notFound] },
  { id: 'content.single', section: 'content', method: 'GET', path: '/:singular', title: 'Read a single type (e.g. site-setting)', access: 'content', contentAction: 'read', defaults: BOTH, params: [f('singular', 'string', true, 'Singular API ID of a single type.', 'site-setting')], notes: 'PUT /:singular updates it, DELETE /:singular clears it, POST /:singular/publish | /unpublish.',
    response: { data: { siteName: 'Trip Quickly' }, meta: {} }, errors: [E.forbidden, E.notFound] },
];

// ── My account ────────────────────────────────────────────────────────────────
const account = [
  { id: 'account.profile', section: 'account', method: 'GET', path: '/profile', title: 'My profile', access: 'customer', subject: 'api-account', action: 'profile', defaults: AUTH_ONLY, user: true,
    response: { data: { id: 7, email: 'ravi@example.com', username: null, firstname: 'Ravi', lastname: 'Kumar', createdAt: '2026-11-01T10:00:00.000Z' } }, errors: [E.auth] },
  { id: 'account.profile.update', section: 'account', method: 'PUT', path: '/profile', title: 'Update my profile', access: 'customer', subject: 'api-account', action: 'profile-update', defaults: AUTH_ONLY, user: true,
    description: 'Changes the name and username. The email and the password cannot be changed here (use change-password).',
    body: [f('firstname', 'string', false, 'First name (≤ 120).'), f('lastname', 'string', false, 'Last name (≤ 120).'), f('username', 'string', false, 'Username (3–60, letters, digits . _ -). Must be free.')],
    response: { data: { id: 7, firstname: 'Ravi', lastname: 'K' } }, errors: [E.auth, E.validation] },
  { id: 'account.orders', section: 'account', method: 'GET', path: '/orders', title: 'My package orders', access: 'customer', subject: 'api-account', action: 'orders', defaults: AUTH_ONLY, user: true,
    description: 'Orders placed while signed in with this account (checkout with the Bearer JWT). Older guest orders are opened with their order key (GET /store/orders/:key).',
    query: [f('status', 'string', false, 'Order status, e.g. processing.'), f('page', 'integer', false, 'Page (default 1).'), f('pageSize', 'integer', false, '1–50 (default 20).')],
    response: { data: [{ id: 42, number: 'TQ-1042', key: 'wc_order_…', status: 'processing', total: 42000, currency: 'INR', createdAt: '2026-11-28T10:00:00.000Z' }], meta: { pagination: { page: 1, pageSize: 20, total: 1, pageCount: 1 } } }, errors: [E.auth] },
  { id: 'account.order', section: 'account', method: 'GET', path: '/orders/:idOrNumber', title: 'One of my orders', lookup: 'id or order number', access: 'customer', subject: 'api-account', action: 'order', defaults: AUTH_ONLY, user: true,
    params: [f('idOrNumber', 'string', true, 'Order id (42) or order number (TQ-1042). Only orders of my account.', 'TQ-1042')], response: { data: ORDER_EXAMPLE }, errors: [E.auth, E.notFound] },
  { id: 'account.bookings', section: 'account', method: 'GET', path: '/bookings', title: 'My hotel bookings', access: 'customer', subject: 'api-account', action: 'bookings', defaults: AUTH_ONLY, user: true,
    description: 'Hotel bookings made while signed in with this account.',
    query: [f('status', 'string', false, 'pending | confirmed | checked_in | checked_out | cancelled | no_show'), f('page', 'integer', false, 'Page.'), f('pageSize', 'integer', false, '1–50 (default 20).')],
    response: { data: [{ id: 12, number: 'HB-1012', key: 'hb_…', status: 'confirmed', hotel: 'Pine View Resort', checkIn: '2026-12-20', checkOut: '2026-12-22', total: 8820 }], meta: { pagination: { page: 1, pageSize: 20, total: 1, pageCount: 1 } } }, errors: [E.auth] },
  { id: 'account.booking', section: 'account', method: 'GET', path: '/bookings/:idOrNumber', title: 'One of my hotel bookings', lookup: 'id or booking number', access: 'customer', subject: 'api-account', action: 'booking', defaults: AUTH_ONLY, user: true,
    params: [f('idOrNumber', 'string', true, 'Booking id (12) or booking number (HB-1012). Only bookings of my account.', 'HB-1012')], response: { data: BOOKING_EXAMPLE }, errors: [E.auth, E.notFound] },
  { id: 'account.wallet', section: 'account', method: 'GET', path: '/wallet', title: 'My wallet', access: 'customer', subject: 'api-account', action: 'wallet', defaults: AUTH_ONLY, user: true,
    description: 'Balance and statement of the wallet that belongs to my orders / bookings (null when there is none yet). The `key` works with GET /store/wallet/:key and withdrawals.',
    response: { data: { key: 'wk_…', balance: 2500, currency: 'INR', transactions: [{ kind: 'refund', amount: 2500, at: '2026-11-20T10:00:00.000Z', note: 'Order TQ-1001 cancelled' }] } }, errors: [E.auth] },
  { id: 'account.wallet.sheet', section: 'account', method: 'GET', path: '/wallet/balance-sheet', title: 'My wallet balance sheet', access: 'customer', subject: 'api-account', action: 'wallet-sheet', defaults: AUTH_ONLY, user: true,
    description: 'Opening balance + credits − debits = closing balance for a period, with every entry and its running balance. Periods follow the Indian financial year (1 April – 31 March) in the store’s time zone.',
    query: [f('period', 'string', false, 'fy (this financial year, default) | last-fy | month | last-month | quarter | all | custom', 'fy'), f('from', 'string', false, 'First day YYYY-MM-DD (with period=custom).'), f('to', 'string', false, 'Last day YYYY-MM-DD (default today).')],
    response: { data: { customer: { id: 9, name: 'Ravi Kumar' }, wallet: { status: 'active', currency: 'INR', balance: 2500 }, opening: 0, credits: 3000, debits: 500, closing: 2500, entries: 2, lines: [{ id: 101, at: '2026-11-20T10:00:00.000Z', type: 'credit', kind: 'cancellation', label: 'Cancellation refund', details: 'Order TQ-1001 cancelled', credit: 3000, debit: 0, balance: 3000, reference: { kind: 'order', label: 'TQ-1001' }, expiresAt: '2027-11-20T10:00:00.000Z' }, { id: 102, at: '2026-11-25T10:00:00.000Z', type: 'debit', kind: 'payment', label: 'Paid for a booking', details: null, credit: 0, debit: 500, balance: 2500, reference: { kind: 'booking', label: 'HB-1012' }, expiresAt: null }], kinds: [{ type: 'credit', kind: 'cancellation', label: 'Cancellation refund', count: 1, amount: 3000 }] }, meta: { period: { period: 'fy', label: 'This financial year', from: '2026-04-01', to: '2026-11-28', timezone: 'Asia/Kolkata' } } }, errors: [E.auth] },
];

// ── Store (WooCommerce) ───────────────────────────────────────────────────────
const CART_TOKEN = 'Cart-Token';
const store = [
  { id: 'store.webhook.razorpay', section: 'store', method: 'POST', path: '/webhooks/razorpay', title: 'Razorpay webhook', access: 'webhook', headers: ['X-Razorpay-Signature'],
    description: 'Set this address in the Razorpay dashboard (events: payment.captured, payment.failed, refund.processed, order.paid). Verified with the webhook secret — no API secret or role.',
    body: [f('(raw Razorpay event JSON)', 'object', true, 'Sent by Razorpay.')], response: { ok: true } },
  { id: 'store.info', section: 'store', method: 'GET', path: '/', title: 'Store settings for the website', access: 'public', subject: 'api-store', action: 'info', defaults: BOTH,
    response: { data: { name: 'Trip Quickly', currency: 'INR', pricesIncludeTax: true, taxLabel: 'GST', packageTypes: ['group-package', 'personal-package'], paymentMethods: [{ id: 'razorpay', title: 'Razorpay (UPI, cards, netbanking, wallets)' }], couponsEnabled: true, requireTravellerNames: false, termsUrl: null } } },
  { id: 'store.packages', section: 'store', method: 'GET', path: '/packages', title: 'List packages with prices', access: 'public', subject: 'api-store', action: 'packages', defaults: BOTH,
    query: [f('type', 'string', false, 'group-package | personal-package'), f('q', 'string', false, 'Search.'), f('featured', 'boolean', false, 'true = featured only.'), f('page', 'integer', false, 'Page.'), f('pageSize', 'integer', false, 'Per page (default 20).')],
    response: { data: [{ type: 'group-package', id: 12, name: 'Kerala Backwaters', price: 21000, regularPrice: 24000, onSale: true, stockStatus: 'instock', departures: ['2027-01-10'] }], meta: { pagination: { page: 1, pageSize: 20, total: 1 } } } },
  { id: 'store.offers', section: 'store', method: 'GET', path: '/offers', title: 'Festival prices & sale offers (current and upcoming)', access: 'public', subject: 'api-store', action: 'offers', defaults: BOTH,
    response: { data: [{ id: 4, kind: 'offer', name: 'Diwali flash sale', badge: '🔥', status: 'live', saleFrom: '2026-11-01', saleTo: '2026-11-05', slots: [{ from: '10:00', to: '12:00', mode: 'percent', value: 15, personsLeft: 8, liveNow: true }] }], meta: { now: '2026-11-01T05:00:00.000Z', timezone: 'Asia/Kolkata' } } },
  { id: 'store.package', section: 'store', method: 'GET', path: '/packages/:type/:idOrSlug', title: 'One package with prices, tiers and travel dates', access: 'public', subject: 'api-store', action: 'package', defaults: BOTH, lookup: 'id or slug',
    params: [f('type', 'string', true, 'group-package | personal-package', 'group-package'), f('idOrSlug', 'string', true, 'Package id (12) or slug (kerala-backwaters).', 'kerala-backwaters')],
    response: { data: { type: 'group-package', id: 12, name: 'Kerala Backwaters', price: 21000, variants: [{ key: 'deluxe', name: 'Deluxe', price: 25000, extra: 4000, hotelCategory: 'Deluxe', isDefault: false }], departures: [{ date: '2027-01-10', seatsLeft: 12 }] } }, errors: [E.notFound] },
  { id: 'store.package.bySlug', section: 'store', method: 'GET', path: '/packages/by-slug/:slug', title: 'One package by slug (any package type)', access: 'public', subject: 'api-store', action: 'package-by-slug', defaults: BOTH, lookup: 'slug',
    description: 'For website addresses that carry only the slug (e.g. /tour/kerala-backwaters): looks in every package type. Same answer as /packages/:type/:idOrSlug.',
    params: [f('slug', 'string', true, 'Package slug.', 'kerala-backwaters')],
    response: { data: { type: 'group-package', id: 12, slug: 'kerala-backwaters', name: 'Kerala Backwaters', price: 21000 } }, errors: [E.notFound] },
  { id: 'store.package.reviews', section: 'store', method: 'GET', path: '/packages/:type/:idOrSlug/reviews', title: 'Approved reviews of a package', access: 'public', subject: 'api-store', action: 'package-reviews', defaults: BOTH, lookup: 'id or slug',
    params: [f('type', 'string', true, 'Package type.', 'group-package'), f('idOrSlug', 'string', true, 'Package id or slug.', 'kerala-backwaters')], query: [f('page', 'integer', false, 'Page.'), f('perPage', 'integer', false, 'Per page.'), f('sort', 'string', false, 'newest | highest | lowest')],
    response: { data: [{ id: 3, name: 'Asha', rating: 5, title: 'Wonderful', body: '…', tripType: 'family', createdAt: '2026-10-02T00:00:00.000Z' }], meta: { summary: { average: 4.7, count: 18 }, pagination: { page: 1, pageCount: 2 } } }, errors: [E.notFound] },
  { id: 'store.waitlist', section: 'store', method: 'POST', path: '/waitlist', title: 'Join the waitlist for a sold-out travel date', access: 'public', subject: 'api-store', action: 'waitlist', defaults: BOTH, status: 201,
    body: [f('type', 'string', true, 'Package type.'), f('id', 'integer', true, 'Package id.'), f('travelDate', 'string', true, 'YYYY-MM-DD.'), f('persons', 'integer', true, 'Number of travellers.'), f('name', 'string', true, 'Name.'), f('phone', 'string', true, 'Phone.'), f('email', 'string', false, 'Email.'), f('source', 'string', false, 'website | app')],
    response: { data: { id: 21, status: 'waiting', message: 'You are on the waitlist. We will contact you as soon as seats free up.' } }, errors: [E.validation] },
  // Cart
  { id: 'store.cart.create', section: 'store', method: 'POST', path: '/cart', title: 'Create a cart (or continue one)', access: 'public', subject: 'api-store-cart', action: 'cart-create', defaults: BOTH, headers: [CART_TOKEN], status: 201,
    description: 'Returns the cart and a `Cart-Token` response header. Send that token as the `Cart-Token` request header (or ?cart_token=) on every cart / checkout call.', response: { data: CART_EXAMPLE } },
  { id: 'store.cart.view', section: 'store', method: 'GET', path: '/cart', title: 'View the cart', access: 'public', subject: 'api-store-cart', action: 'cart-view', defaults: BOTH, headers: [CART_TOKEN], response: { data: CART_EXAMPLE }, errors: [E.notFound] },
  { id: 'store.cart.clear', section: 'store', method: 'DELETE', path: '/cart', title: 'Empty the cart', access: 'public', subject: 'api-store-cart', action: 'cart-clear', defaults: BOTH, headers: [CART_TOKEN], response: { data: { ...CART_EXAMPLE, items: [], coupons: [] } }, errors: [E.notFound] },
  { id: 'store.cart.add', section: 'store', method: 'POST', path: '/cart/items', title: 'Add a package to the cart', access: 'public', subject: 'api-store-cart', action: 'item-add', defaults: BOTH, headers: [CART_TOKEN],
    body: [f('type', 'string', true, 'group-package | personal-package'), f('id', 'integer', true, 'Package id.'), f('travelDate', 'string', true, 'YYYY-MM-DD (one of the package’s departures for group packages).'), f('quantity', 'integer', false, 'Travellers (default 1; package min / max apply).'), f('variant', 'string', false, 'Price tier key, e.g. deluxe (default tier when empty).')],
    response: { data: CART_EXAMPLE }, errors: [E.validation, [409, 'Not enough seats / booking closed for that date.']] },
  { id: 'store.cart.update', section: 'store', method: 'PATCH', path: '/cart/items/:key', title: 'Change a cart line', access: 'public', subject: 'api-store-cart', action: 'item-update', defaults: BOTH, headers: [CART_TOKEN],
    params: [f('key', 'string', true, 'Line key from the cart.')], body: [f('quantity', 'integer', false, 'New traveller count.'), f('travelDate', 'string', false, 'New date.'), f('variant', 'string', false, 'New tier.')], response: { data: CART_EXAMPLE }, errors: [E.validation, E.notFound] },
  { id: 'store.cart.remove', section: 'store', method: 'DELETE', path: '/cart/items/:key', title: 'Remove a cart line', access: 'public', subject: 'api-store-cart', action: 'item-remove', defaults: BOTH, headers: [CART_TOKEN], params: [f('key', 'string', true, 'Line key.')], response: { data: CART_EXAMPLE }, errors: [E.notFound] },
  { id: 'store.cart.coupon.add', section: 'store', method: 'POST', path: '/cart/coupons', title: 'Apply a coupon', access: 'public', subject: 'api-store-cart', action: 'coupon-apply', defaults: BOTH, headers: [CART_TOKEN],
    body: [f('code', 'string', true, 'Coupon code.', 'WELCOME10')], response: { data: CART_EXAMPLE }, errors: [E.validation] },
  { id: 'store.cart.coupon.remove', section: 'store', method: 'DELETE', path: '/cart/coupons/:code', title: 'Remove a coupon', access: 'public', subject: 'api-store-cart', action: 'coupon-remove', defaults: BOTH, headers: [CART_TOKEN], params: [f('code', 'string', true, 'Coupon code.')], response: { data: CART_EXAMPLE } },
  // Checkout & orders
  { id: 'store.checkout', section: 'store', method: 'POST', path: '/checkout', title: 'Place the order', access: 'public', subject: 'api-store-orders', action: 'checkout', defaults: BOTH, headers: [CART_TOKEN], limiter: 'auth', status: 201,
    description: 'Creates the order from the cart. With a Bearer JWT of a customer the order is also linked to that account (GET /account/orders). For Razorpay the response holds the Checkout options to open on the website / app, then call POST /payments/razorpay/verify.',
    body: [...BILLING,
      f('travellers', 'array', false, '[{ name, age, gender }] — required when the store asks for traveller names.'),
      f('paymentMethod', 'string', true, 'One of GET /store → paymentMethods: razorpay, bacs (bank transfer) or pay_at_office (not needed when the wallet covers everything).'),
      f('payInFull', 'boolean', false, 'Pay everything now instead of the installment plan.'),
      f('wallet', 'object', false, '{ key, amount | "max" } — pay part or all from the wallet.'),
      f('referralCode', 'string', false, 'Refer-a-friend code.'), f('agentCode', 'string', false, 'Travel agent code.'),
      f('customerNote', 'string', false, 'Note for the team (≤ 2000).'), f('acceptTerms', 'boolean', false, 'Required when the store has a terms page.')],
    response: { data: { order: ORDER_EXAMPLE, payment: { method: 'razorpay', razorpay: { key: 'rzp_live_…', order_id: 'order_N…', amount: 1050000, currency: 'INR', name: 'Trip Quickly' } } } },
    errors: [[400, 'The cart is empty.'], E.validation, E.rate] },
  { id: 'store.razorpay.verify', section: 'store', method: 'POST', path: '/payments/razorpay/verify', title: 'Confirm a Razorpay payment (orders)', access: 'public', subject: 'api-store-orders', action: 'razorpay-verify', defaults: BOTH, limiter: 'auth',
    body: [f('orderKey', 'string', false, 'Order key (recommended).'), f('razorpay_order_id', 'string', true, 'From Razorpay Checkout.'), f('razorpay_payment_id', 'string', true, 'From Razorpay Checkout.'), f('razorpay_signature', 'string', true, 'From Razorpay Checkout.')],
    response: { data: ORDER_EXAMPLE }, errors: [[400, 'Payment could not be verified.'], E.notFound, E.rate] },
  { id: 'store.order', section: 'store', method: 'GET', path: '/orders/:key', title: 'Order page (thank-you / my booking)', access: 'public', subject: 'api-store-orders', action: 'order-view', defaults: BOTH,
    lookup: 'secret key',
    params: [f('key', 'string', true, 'The secret order key (wc_order_…). Orders are never looked up by id or number here — the key proves it is the customer’s own order (signed-in customers can use GET /account/orders/:idOrNumber).', '{{orderKey}}')], response: { data: { ...ORDER_EXAMPLE, notes: [{ note: 'Your hotel vouchers are attached.', at: '2026-12-01T10:00:00.000Z' }] } }, errors: [E.notFound] },
  { id: 'store.order.pay', section: 'store', method: 'POST', path: '/orders/:key/pay', title: 'Pay the next installment (or everything) online', access: 'public', subject: 'api-store-orders', action: 'order-pay', defaults: BOTH, limiter: 'auth',
    params: [f('key', 'string', true, 'Order key.')], body: [f('which', 'string', false, 'due (default) | full')], response: { data: { payment: { razorpay: { order_id: 'order_N…', amount: 3150000 } }, order: ORDER_EXAMPLE } }, errors: [E.notFound, [409, 'This order is paid in one payment.'], E.rate] },
  { id: 'store.order.cancellation', section: 'store', method: 'GET', path: '/orders/:key/cancellation', title: 'What cancelling now would cost', access: 'public', subject: 'api-store-orders', action: 'cancellation-preview', defaults: BOTH,
    params: [f('key', 'string', true, 'Order key.')], response: { data: { canCancel: true, daysBefore: 43, percent: 10, paid: 10500, charge: 1050, refund: 9450, refundTo: 'wallet' } }, errors: [E.notFound] },
  { id: 'store.order.cancel', section: 'store', method: 'POST', path: '/orders/:key/cancel', title: 'Cancel the order (refund to the wallet)', access: 'public', subject: 'api-store-orders', action: 'order-cancel', defaults: BOTH, limiter: 'auth',
    description: 'Without { "confirm": true } it only returns the preview.', params: [f('key', 'string', true, 'Order key.')], body: [f('confirm', 'boolean', true, 'true to cancel.'), f('reason', 'string', false, 'Reason.')],
    response: { data: { cancellation: { charge: 1050, refund: 9450, refundTo: 'wallet' }, order: { ...ORDER_EXAMPLE, status: 'cancelled' } } }, errors: [E.notFound, E.conflict, E.rate] },
  { id: 'store.order.review', section: 'store', method: 'POST', path: '/orders/:key/reviews', title: 'Review a package of the order (after the trip)', access: 'public', subject: 'api-store-orders', action: 'order-review', defaults: BOTH, status: 201,
    params: [f('key', 'string', true, 'Order key.')], body: [f('type', 'string', true, 'Package type.'), f('id', 'integer', true, 'Package id.'), f('rating', 'integer', true, '1–5.'), f('ratings', 'object', false, '{ itinerary, guide, stay, transport, value } each 1–5.'), f('title', 'string', false, 'Title.'), f('body', 'string', true, 'Review text.'), f('tripType', 'string', false, 'family | couple | solo | business | friends'), f('name', 'string', false, 'Shown name.')],
    response: { data: { id: 31, status: 'pending', message: 'Thank you! Your review will appear after a quick check.' } }, errors: [E.validation, E.notFound, E.conflict] },
  // Wallet
  { id: 'store.wallet', section: 'store', method: 'GET', path: '/wallet/:key', title: 'Wallet balance and statement', access: 'public', subject: 'api-store-wallet', action: 'wallet-view', defaults: BOTH,
    params: [f('key', 'string', true, 'Private wallet key (from the order / booking).')], response: { data: { key: 'wk_…', balance: 2500, currency: 'INR', transactions: [] } }, errors: [E.notFound] },
  { id: 'store.wallet.withdraw', section: 'store', method: 'POST', path: '/wallet/:key/withdrawals', title: 'Ask to withdraw wallet money', access: 'public', subject: 'api-store-wallet', action: 'withdrawal', defaults: BOTH, limiter: 'auth', status: 201,
    params: [f('key', 'string', true, 'Wallet key.')], body: [f('amount', 'number', true, 'Amount (₹).'), f('method', 'string', true, 'upi | bank'), f('upiId', 'string', false, 'For UPI.'), f('accountName / accountNumber / ifsc / bankName', 'string', false, 'For bank transfer.'), f('note', 'string', false, 'Note.')],
    response: { data: { id: 5, status: 'pending', amount: 2500, wallet: { balance: 0 } } }, errors: [E.validation, E.notFound, E.rate] },
];

// ── Hotels ────────────────────────────────────────────────────────────────────
const ROOMS = f('rooms', 'array', true, '[{ roomTypeId, ratePlanId, adults, children, childAges: [4, 9] }] — one object per room.');
const hotels = [
  { id: 'hotels.meta', section: 'hotels', method: 'GET', path: '/meta', title: 'Filters: categories, locations, amenities, meal plans…', access: 'public', subject: 'api-hotels', action: 'meta', defaults: BOTH,
    response: { data: { currency: 'INR', pricesIncludeTax: false, childFreeAge: 5, maxNights: 30, maxRooms: 10, categories: [{ id: 1, name: 'Resort', slug: 'resort' }], locations: [{ id: 2, name: 'Munnar', slug: 'munnar', depth: 2 }], amenities: { hotel: ['wifi', 'pool'], room: ['ac', 'tv'] }, mealPlans: {}, starRatings: [1, 2, 3, 4, 5] } } },
  { id: 'hotels.search', section: 'hotels', method: 'GET', path: '/', title: 'Search hotels (with prices for dates)', access: 'public', subject: 'api-hotels', action: 'search', defaults: BOTH,
    query: [f('q', 'string', false, 'Name / city / state.'), f('city', 'string', false, 'City.'), f('location', 'string', false, 'Location id or slug (includes sub-locations).'), f('category', 'string', false, 'Comma list of category slugs / ids.'), f('stars', 'string', false, 'Comma list 1–5.'), f('amenities', 'string', false, 'Comma list.'), f('featured', 'boolean', false, 'Featured only.'), f('checkIn / checkOut', 'string', false, 'YYYY-MM-DD — prices and only hotels with rooms.'), f('adults', 'integer', false, 'Default 2.'), f('children', 'integer', false, 'Default 0.'), f('rooms', 'integer', false, '1–10.'), f('sort / page / pageSize', 'string', false, 'Sorting and paging.')],
    response: { data: [{ id: 3, slug: 'pine-view-resort', name: 'Pine View Resort', starRating: 4, city: 'Munnar', from: { price: 4200, regular: 5000, ratePlan: 'Room only' }, rating: { average: 4.5, count: 40 } }], meta: { pagination: { page: 1, pageSize: 20, total: 1 } } } },
  { id: 'hotels.quote', section: 'hotels', method: 'POST', path: '/quote', title: 'Price a stay before booking', access: 'public', subject: 'api-hotels', action: 'quote', defaults: BOTH,
    body: [f('hotelId', 'integer', true, 'Hotel id.'), f('checkIn', 'string', true, 'YYYY-MM-DD.'), f('checkOut', 'string', true, 'YYYY-MM-DD.'), ROOMS, f('coupon', 'string', false, 'Coupon code.'), f('extras', 'array', false, 'Stay packages: [{ key, qty }].')],
    response: { data: { ok: true, nights: 2, totals: { subtotal: 8400, discount: 0, tax: 420, total: 8820 }, payNow: 2205, stayPackages: [], availableStayPackages: [{ key: 'airport-pickup', name: 'Airport pickup', price: 1500, charge: 'per_stay' }], errors: {}, paymentMethods: [{ id: 'razorpay', title: 'Pay online' }, { id: 'pay_at_hotel', title: 'Pay at the hotel' }] } } },
  { id: 'hotels.book', section: 'hotels', method: 'POST', path: '/bookings', title: 'Book a hotel', access: 'public', subject: 'api-hotel-bookings', action: 'booking-create', defaults: BOTH, status: 201,
    description: 'Same body as /quote plus the guest. With a Bearer JWT of a customer the booking is also linked to that account (GET /account/bookings).',
    body: [f('hotelId', 'integer', true, 'Hotel id.'), f('checkIn', 'string', true, 'YYYY-MM-DD.'), f('checkOut', 'string', true, 'YYYY-MM-DD.'), ROOMS,
      f('customer.name', 'string', true, 'Guest name.'), f('customer.phone', 'string', true, 'Phone.'), f('customer.email', 'string', false, 'Email (confirmation is emailed).'), f('customer.whatsappSame / customer.whatsapp', 'boolean/string', false, 'WhatsApp.'),
      f('guests', 'array', false, '[{ name, age }].'), f('specialRequests', 'string', false, 'Requests.'), f('arrivalTime', 'string', false, '24-hour time, e.g. 15:30.'),
      f('paymentMethod', 'string', true, 'One id from /quote → paymentMethods: razorpay (pay now) or pay_at_hotel (when nothing is due now).'), f('coupon', 'string', false, 'Coupon.'), f('extras', 'array', false, 'Stay packages [{ key, qty }].'), f('wallet', 'object', false, '{ key, amount } to pay from the wallet.'), f('referralCode / agentCode', 'string', false, 'Codes.'), f('source', 'string', false, 'website (default) | app')],
    response: { data: { booking: BOOKING_EXAMPLE, payment: { razorpay: { order_id: 'order_N…', amount: 220500 } } } }, errors: [E.validation, [409, 'Rooms are no longer available.']] },
  { id: 'hotels.booking', section: 'hotels', method: 'GET', path: '/bookings/:key', title: 'Booking page', access: 'public', subject: 'api-hotel-bookings', action: 'booking-view', defaults: BOTH,
    params: [f('key', 'string', true, 'Secret booking key (hb_…).')], response: { data: BOOKING_EXAMPLE }, errors: [E.notFound] },
  { id: 'hotels.booking.verify', section: 'hotels', method: 'POST', path: '/bookings/:key/razorpay/verify', title: 'Confirm a Razorpay payment (hotel booking)', access: 'public', subject: 'api-hotel-bookings', action: 'razorpay-verify', defaults: BOTH,
    params: [f('key', 'string', true, 'Booking key.')], body: [f('razorpay_order_id', 'string', true, 'From Razorpay.'), f('razorpay_payment_id', 'string', true, 'From Razorpay.'), f('razorpay_signature', 'string', true, 'From Razorpay.')], response: { data: { ...BOOKING_EXAMPLE, paymentStatus: 'paid' } }, errors: [[400, 'Payment could not be verified.'], E.notFound] },
  { id: 'hotels.booking.cancel', section: 'hotels', method: 'POST', path: '/bookings/:key/cancel', title: 'Cancel a booking', access: 'public', subject: 'api-hotel-bookings', action: 'booking-cancel', defaults: BOTH,
    description: 'Without { "confirm": true } it only returns the preview (fee and refund).', params: [f('key', 'string', true, 'Booking key.')], body: [f('confirm', 'boolean', true, 'true to cancel.'), f('reason', 'string', false, 'Reason.')],
    response: { data: { ...BOOKING_EXAMPLE, status: 'cancelled' } }, errors: [E.notFound, [409, 'Can no longer be cancelled online.']] },
  { id: 'hotels.booking.review', section: 'hotels', method: 'POST', path: '/bookings/:key/review', title: 'Review the stay', access: 'public', subject: 'api-hotel-bookings', action: 'booking-review', defaults: BOTH, status: 201,
    params: [f('key', 'string', true, 'Booking key.')], body: [f('rating', 'integer', true, '1–5.'), f('ratings', 'object', false, '{ rooms, service, cleanliness, location, value } 1–5.'), f('title', 'string', false, 'Title.'), f('body', 'string', true, 'Text.'), f('tripType', 'string', false, 'Trip type.'), f('name', 'string', false, 'Shown name.')],
    response: { data: { id: 40, status: 'pending', message: 'Thank you! Your review will appear after a quick check.' } }, errors: [E.validation, E.notFound, E.conflict] },
  { id: 'hotels.waitlist', section: 'hotels', method: 'POST', path: '/waitlist', title: 'Waitlist for a sold-out room', access: 'public', subject: 'api-hotels', action: 'waitlist', defaults: BOTH, status: 201,
    body: [f('roomTypeId', 'integer', true, 'Room type.'), f('checkIn / checkOut', 'string', true, 'YYYY-MM-DD.'), f('rooms', 'integer', true, 'Rooms wanted.'), f('name', 'string', true, 'Name.'), f('phone', 'string', true, 'Phone.'), f('email', 'string', false, 'Email.')],
    response: { data: { id: 22, status: 'waiting', message: 'You are on the waitlist. We will contact you as soon as a room frees up.' } }, errors: [E.validation] },
  { id: 'hotels.detail', section: 'hotels', method: 'GET', path: '/:idOrSlug', title: 'Hotel details with rooms and prices', lookup: 'id or slug', access: 'public', subject: 'api-hotels', action: 'detail', defaults: BOTH,
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], query: [f('checkIn / checkOut', 'string', false, 'Dates for prices and rooms left.'), f('adults / children / rooms', 'integer', false, 'Party.')],
    response: { data: { id: 3, slug: 'pine-view-resort', name: 'Pine View Resort', starRating: 4, rooms: [{ id: 1, name: 'Deluxe Room', roomsLeft: 5, ratePlans: [{ id: 1, name: 'Room only', price: 4200 }] }], stayPackages: [{ key: 'airport-pickup', name: 'Airport pickup', price: 1500 }] } }, errors: [E.notFound] },
  { id: 'hotels.availability', section: 'hotels', method: 'GET', path: '/:idOrSlug/availability', lookup: 'id or slug', title: 'Rooms left for dates', access: 'public', subject: 'api-hotels', action: 'availability', defaults: BOTH,
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], query: [f('checkIn', 'string', true, 'YYYY-MM-DD.'), f('checkOut', 'string', true, 'YYYY-MM-DD.')],
    response: { data: { hotel: { id: 3, slug: 'pine-view-resort', name: 'Pine View Resort' }, dates: ['2026-12-20', '2026-12-21'], rooms: [{ id: 1, name: 'Deluxe Room', roomsLeft: 5 }] } }, errors: [E.validation, E.notFound] },
  { id: 'hotels.offers', section: 'hotels', method: 'GET', path: '/:idOrSlug/offers', lookup: 'id or slug', title: 'Festival prices and sale offers of a hotel', access: 'public', subject: 'api-hotels', action: 'offers', defaults: BOTH,
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], response: { data: [{ id: 2, kind: 'festival', name: 'New Year', stayFrom: '2026-12-30', stayTo: '2027-01-02', change: { mode: 'percent', value: 20 } }], meta: { now: '…', timezone: 'Asia/Kolkata' } }, errors: [E.notFound] },
  { id: 'hotels.reviews', section: 'hotels', method: 'GET', path: '/:idOrSlug/reviews', lookup: 'id or slug', title: 'Approved reviews of a hotel', access: 'public', subject: 'api-hotels', action: 'reviews', defaults: BOTH,
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], query: [f('page', 'integer', false, 'Page.'), f('perPage', 'integer', false, 'Per page (default 20).'), f('sort', 'string', false, 'newest | highest | lowest')],
    response: { data: [{ id: 9, name: 'Asha', rating: 5, body: '…', date: '2026-10-02T00:00:00.000Z' }], meta: { rating: { average: 4.5, count: 40 } } }, errors: [E.notFound] },
];

// ── Referrals, agents, contact ────────────────────────────────────────────────
const referrals = [
  { id: 'referrals.program', section: 'referrals', method: 'GET', path: '/program', title: 'Programme rules', access: 'public', subject: 'api-referrals', action: 'program', defaults: BOTH, response: { data: { enabled: true, referrerReward: 500, refereeReward: 500, terms: '…' } } },
  { id: 'referrals.validate', section: 'referrals', method: 'POST', path: '/validate', title: 'Check a code before checkout', access: 'public', subject: 'api-referrals', action: 'validate', defaults: BOTH, limiter: 'auth',
    body: [f('code', 'string', true, 'Referral code.'), f('email', 'string', false, 'Buyer email (self-referral check).'), f('phone', 'string', false, 'Buyer phone.')], response: { data: { valid: true, code: 'RAVI500', referrer: 'Ravi K.', reward: 500, message: 'You get ₹500 in your wallet after the trip.' } }, errors: [E.validation, E.rate] },
  { id: 'referrals.apply', section: 'referrals', method: 'POST', path: '/apply', title: 'Use a code (e.g. at sign-up)', access: 'public', subject: 'api-referrals', action: 'apply', defaults: BOTH, limiter: 'auth', status: 201,
    description: 'At checkout simply send `referralCode` with the checkout / hotel booking instead.',
    body: [f('code', 'string', true, 'Code.'), f('email / phone', 'string', true, 'At least one.'), f('name', 'string', false, 'Name.'), f('walletKey', 'string', false, 'Existing wallet key of the new customer.')], response: { data: { status: 'pending', label: 'Waiting for the first trip', code: 'RAVI500', expiresAt: '2027-05-28' } }, errors: [E.validation, E.rate] },
  { id: 'referrals.me', section: 'referrals', method: 'GET', path: '/me/:walletKey', title: 'My code, share link and rewards', access: 'public', subject: 'api-referrals', action: 'my-referrals', defaults: BOTH,
    params: [f('walletKey', 'string', true, 'The customer’s private wallet key.')], response: { data: { code: 'RAVI500', shareUrl: 'https://tripquickly.com/?ref=RAVI500', earned: 1000, referrals: [{ name: 'A•••', status: 'rewarded' }] } }, errors: [E.notFound] },
];
const agents = [
  { id: 'agents.apply', section: 'agents', method: 'POST', path: '/apply', title: 'Apply to become an agent', access: 'public', subject: 'api-agents', action: 'apply', defaults: BOTH, limiter: 'auth', status: 201,
    body: [f('name', 'string', true, 'Name.'), f('email', 'string', true, 'Email.'), f('phone', 'string', true, 'Phone.'), f('company / city / state / gstin / pan / message', 'string', false, 'Details.')], response: { data: { status: 'pending', message: 'Thank you — our team will review your application and email you.' } }, errors: [E.validation, E.rate] },
  { id: 'agents.code', section: 'agents', method: 'GET', path: '/code/:code', title: 'Check an agent code', access: 'public', subject: 'api-agents', action: 'code-check', defaults: BOTH,
    params: [f('code', 'string', true, 'Agent code — send it as `agentCode` with checkout / hotel booking.')], response: { data: { valid: true, code: 'AG1024', agent: 'Sunrise Travels' } }, errors: [E.notFound] },
];
const contact = [
  { id: 'contact.form', section: 'contact', method: 'GET', path: '/', title: 'Contact form settings', access: 'public', subject: 'api-contact', action: 'form', defaults: BOTH,
    response: { data: { fields: { name: 'required', email: 'optional', phone_no: 'optional', place: 'optional', message: 'required' }, requireEmailOrPhone: true, limits: { message: { min: 10, max: 2000, maxLinks: 2 } }, honeypotField: 'website', successMessage: 'Thank you! We will get back to you soon.' } } },
  { id: 'contact.send', section: 'contact', method: 'POST', path: '/', title: 'Send a message', access: 'public', subject: 'api-contact', action: 'send', defaults: BOTH, status: 201,
    body: [f('name', 'string', true, 'Name.'), f('email', 'string', false, 'Email (email or phone required by default).'), f('phone_no', 'string', false, 'Phone.'), f('place', 'string', false, 'City / place.'), f('message', 'string', true, 'Message.'), f('website', 'string', false, 'Honeypot — keep it empty and hidden.'), f('source', 'string', false, 'Page the form was on.')],
    response: { data: { reference: 'CQ-000123', message: 'Thank you! We will get back to you soon.' } }, errors: [E.validation, [429, 'Too many messages from this network.']] },
];

// ── Staff (back office) ───────────────────────────────────────────────────────
const LIST_Q = [f('q', 'string', false, 'Search.'), f('page', 'integer', false, 'Page (default 1).'), f('pageSize', 'integer', false, '1–100 (default 25).')];
const PAGED = (row) => ({ data: [row], meta: { pagination: { page: 1, pageSize: 25, total: 1, pageCount: 1 } } });
const st = (id, method, path, title, perm, extra = {}) => ({ id, section: 'staff', method, path, title, access: 'staff', perm, user: true, ...extra });
const staff = [
  st('staff.orders', 'GET', '/orders', 'Package orders', ['read', 'wc-orders'], { query: [f('status', 'string', false, 'Order status or trash.'), f('method', 'string', false, 'Payment method.'), f('from / to', 'string', false, 'Created between (YYYY-MM-DD).'), ...LIST_Q],
    notes: 'Only orders with the user’s assigned packages. Amounts are null and `moneyHidden: true` without “See prices”; phone / email masked without “See customer phone & email”.',
    response: PAGED({ id: 42, number: 'TQ-1042', status: 'processing', customerName: 'Ravi Kumar', customerEmail: 'r•••@e•••', total: 42000, amountPaid: 10500, createdAt: '2026-11-28T10:00:00.000Z' }) }),
  st('staff.order', 'GET', '/orders/:idOrNumber', 'One order with lines, payments and notes', ['read', 'wc-orders'], { lookup: 'id or order number', params: [f('idOrNumber', 'string', true, 'Order id (42) or number (TQ-1042).', 'TQ-1042')], response: { data: { id: 42, number: 'TQ-1042', status: 'processing', items: [], payments: [], notes: [] } }, errors: [E.notFound, E.forbidden] }),
  st('staff.order.status', 'POST', '/orders/:idOrNumber/status', 'Change the order status', ['update', 'wc-orders'], { lookup: 'id or order number', params: [f('idOrNumber', 'string', true, 'Order id or number.', 'TQ-1042')], body: [f('status', 'string', true, 'pending | processing | on-hold | completed | cancelled | refunded | failed …'), f('note', 'string', false, 'Note.'), f('restock', 'boolean', false, 'Give seats back (default true).')],
    notes: 'cancelled also needs “Cancel orders”, refunded needs “Refund”. Cancelling an order with money on it follows the cancellation policy.', response: { ok: true, status: 'completed' }, errors: [E.forbidden, E.validation, E.notFound] }),
  st('staff.order.note', 'POST', '/orders/:idOrNumber/notes', 'Add a note to an order', ['update', 'wc-orders'], { status: 201, lookup: 'id or order number', params: [f('idOrNumber', 'string', true, 'Order id or number.', 'TQ-1042')], body: [f('note', 'string', true, 'Text.'), f('type', 'string', false, 'private (default) | customer — customer notes are emailed.')], response: { ok: true }, errors: [E.validation, E.notFound] }),
  st('staff.customers', 'GET', '/customers', 'Customers', ['read', 'wc-customers'], { query: LIST_Q, response: PAGED({ id: 9, name: 'Ravi Kumar', email: 'ravi@example.com', phone: '+919876543210', orders: 3, spent: 92000 }) }),
  st('staff.customer', 'GET', '/customers/:id', 'One customer', ['read', 'wc-customers'], { lookup: 'id', params: [f('id', 'integer', true, 'Customer id (customers have no slug; search by name / email / phone with GET /staff/customers?q=).', 9)], response: { data: { id: 9, firstName: 'Ravi', lastName: 'Kumar', email: 'ravi@example.com', phone: '+919876543210' } }, errors: [E.notFound] }),
  st('staff.coupons', 'GET', '/coupons', 'Coupons', ['read', 'wc-coupons'], { query: LIST_Q, response: PAGED({ id: 3, code: 'WELCOME10', discountType: 'percent', amount: 10, enabled: true, usageCount: 12, expiresAt: null }) }),
  st('staff.coupon', 'GET', '/coupons/:idOrCode', 'One coupon', ['read', 'wc-coupons'], { lookup: 'id or code', params: [f('idOrCode', 'string', true, 'Coupon id (3) or code (WELCOME10).', 'WELCOME10')], response: { data: { id: 3, code: 'WELCOME10' } }, errors: [E.notFound] }),
  st('staff.reviews', 'GET', '/reviews', 'Reviews of packages and hotels', ['read', 'wc-reviews'], { query: [f('status', 'string', false, 'pending (default) | approved | rejected | spam | all'), f('for', 'string', false, 'packages | hotels'), f('rating', 'integer', false, '1–5'), ...LIST_Q],
    response: PAGED({ id: 31, subjectType: 'group-package', subjectId: 12, subject: 'Kerala Backwaters', rating: 5, status: 'pending', name: 'Asha', body: '…' }) }),
  st('staff.review.status', 'POST', '/reviews/:id', 'Approve / reject / reply to a review', ['update', 'wc-reviews'], { lookup: 'id', params: [f('id', 'integer', true, 'Review id.', 31)], body: [f('status', 'string', false, 'pending | approved | rejected | spam'), f('reply', 'string', false, 'Public reply (needs “Reply”).')], response: { data: { id: 31, status: 'approved' } }, errors: [E.validation, E.notFound] }),
  st('staff.wallets', 'GET', '/wallets', 'Wallets with money', ['read', 'wc-wallet'], { query: LIST_Q, response: { data: [{ customerId: 9, customer: 'Ravi Kumar', balance: 2500 }], meta: { total: 1, sum: 2500 } } }),
  st('staff.wallet.sheet', 'GET', '/wallets/balance-sheet', 'Wallet balance sheet — all customers', ['read', 'wc-wallet'], {
    description: 'Every customer’s opening balance, credits, debits and closing balance for a period, with totals, movement by kind and a ledger check (closing = opening + credits − debits; matches the wallets today).',
    query: [...[f('period', 'string', false, 'fy (this financial year, default) | last-fy | month | last-month | quarter | all | custom', 'fy'), f('from', 'string', false, 'First day YYYY-MM-DD (with period=custom).'), f('to', 'string', false, 'Last day YYYY-MM-DD (default today).')], f('q', 'string', false, 'Name, phone, email or #id.'), f('show', 'string', false, 'active (default: balance or entries) | balance | moved | all'), f('sort', 'string', false, 'closing (default) | name | credits | debits | entries'), f('page', 'integer', false, 'Page.'), f('pageSize', 'integer', false, '1–100 (default 25).')],
    notes: 'Amounts are null with meta.moneyHidden without “See prices”. Also exportable as CSV / Excel / PDF from the admin page.',
    response: { data: [{ customerId: 9, name: 'Ravi Kumar', phone: '+919876543210', walletStatus: 'active', opening: 0, credits: 3000, debits: 500, closing: 2500, entries: 2, lastEntryAt: '2026-11-25T10:00:00.000Z', byKind: { 'credit:cancellation': 3000, 'debit:payment': 500 } }], meta: { pagination: { page: 1, pageSize: 25, total: 1, pageCount: 1 }, period: { period: 'fy', from: '2026-04-01', to: '2026-11-28', timezone: 'Asia/Kolkata' }, totals: { opening: 0, credits: 3000, debits: 500, closing: 2500, entries: 2, customers: 1 }, kinds: [{ type: 'credit', kind: 'cancellation', label: 'Cancellation refund', count: 1, amount: 3000 }], check: { ok: true, walletsTotal: 2500, mismatches: [] } } } }),
  st('staff.wallet.statement', 'GET', '/wallets/balance-sheet/:customerId', 'Wallet balance sheet — one customer', ['read', 'wc-wallet'], { lookup: 'id',
    params: [f('customerId', 'integer', true, 'Customer id (find it with GET /staff/customers?q=).', 9)], query: [f('period', 'string', false, 'fy (this financial year, default) | last-fy | month | last-month | quarter | all | custom', 'fy'), f('from', 'string', false, 'First day YYYY-MM-DD (with period=custom).'), f('to', 'string', false, 'Last day YYYY-MM-DD (default today).')],
    description: 'Opening balance, every entry with its running balance and reference (order / hotel booking / withdrawal), closing balance.',
    response: { data: { customer: { id: 9, name: 'Ravi Kumar', phone: '+919876543210', email: 'ravi@example.com' }, opening: 0, credits: 3000, debits: 500, closing: 2500, entries: 2, lines: [{ id: 101, at: '2026-11-20T10:00:00.000Z', type: 'credit', kind: 'cancellation', label: 'Cancellation refund', credit: 3000, debit: 0, balance: 3000, reference: { kind: 'order', label: 'TQ-1001' } }] }, meta: { period: { period: 'fy', from: '2026-04-01', to: '2026-11-28' }, check: { ok: true, issues: [] } } }, errors: [E.notFound] }),
  st('staff.hotel.bookings', 'GET', '/hotel-bookings', 'Hotel bookings', ['read', 'hotel-bookings'], { query: [f('status', 'string', false, 'Status, upcoming or trash.'), f('hotel', 'integer', false, 'Hotel id.'), f('from / to', 'string', false, 'Stay overlapping (YYYY-MM-DD).'), ...LIST_Q],
    notes: 'Only the user’s assigned hotels.', response: PAGED({ id: 12, number: 'HB-1012', hotelName: 'Pine View Resort', status: 'confirmed', checkIn: '2026-12-20', checkOut: '2026-12-22', total: 8820 }) }),
  st('staff.hotel.booking', 'GET', '/hotel-bookings/:idOrNumber', 'One hotel booking', ['read', 'hotel-bookings'], { lookup: 'id or booking number', params: [f('idOrNumber', 'string', true, 'Booking id (12) or number (HB-1012).', 'HB-1012')], response: { data: { id: 12, number: 'HB-1012', rooms: [], payments: [], notes: [] } }, errors: [E.notFound, E.forbidden] }),
  st('staff.hotel.booking.status', 'POST', '/hotel-bookings/:idOrNumber/status', 'Confirm, check in / out, no-show or cancel', ['update', 'hotel-bookings'], { lookup: 'id or booking number', params: [f('idOrNumber', 'string', true, 'Booking id or number.', 'HB-1012')], body: [f('status', 'string', true, 'confirmed | checked_in | checked_out | no_show | cancelled'), f('note', 'string', false, 'Note.'), f('reason', 'string', false, 'Cancel reason.'), f('fee', 'number', false, 'Cancellation fee override.')],
    notes: 'Check in / out and no-show need “Check in / out”; cancelled needs “Cancel bookings”.', response: { ok: true, status: 'checked_in' }, errors: [E.forbidden, E.validation, E.notFound] }),
  st('staff.hotel.booking.note', 'POST', '/hotel-bookings/:idOrNumber/notes', 'Add a note to a hotel booking', ['update', 'hotel-bookings'], { status: 201, lookup: 'id or booking number', params: [f('idOrNumber', 'string', true, 'Booking id or number.', 'HB-1012')], body: [f('note', 'string', true, 'Text.')], response: { ok: true }, errors: [E.validation, E.notFound] }),
  st('staff.contact', 'GET', '/contact-messages', 'Contact messages', ['read', 'contact-messages'], { query: [f('status', 'string', false, 'new | read | replied | spam'), ...LIST_Q], response: PAGED({ id: 5, reference: 'CQ-000005', name: 'Ravi', email: 'ravi@example.com', status: 'new', createdAt: '…' }) }),
  st('staff.contact.one', 'GET', '/contact-messages/:idOrReference', 'One contact message', ['read', 'contact-messages'], { lookup: 'id or reference', params: [f('idOrReference', 'string', true, 'Message id (5) or reference (CQ-000005).', 'CQ-000005')], response: { data: { id: 5, reference: 'CQ-000005', message: '…' } }, errors: [E.notFound] }),
  st('staff.contact.status', 'POST', '/contact-messages/:idOrReference/status', 'Mark read / replied / spam', ['update', 'contact-messages'], { lookup: 'id or reference', params: [f('idOrReference', 'string', true, 'Message id or reference.', 'CQ-000005')], body: [f('status', 'string', true, 'new | read | replied | spam')], response: { data: { id: 5, status: 'replied' } }, errors: [E.validation, E.notFound] }),
  st('staff.agents', 'GET', '/agents', 'Travel agents', ['read', 'agents'], { query: [f('status', 'string', false, 'pending | active | suspended | rejected'), ...LIST_Q], notes: 'Bank / payout details are never returned.', response: PAGED({ id: 2, code: 'AG1024', name: 'Sunrise Travels', status: 'active', tier: 'gold' }) }),
  st('staff.agent', 'GET', '/agents/:idOrCode', 'One travel agent', ['read', 'agents'], { lookup: 'id or agent code', params: [f('idOrCode', 'string', true, 'Agent id (2) or agent code (AG1024).', 'AG1024')], notes: 'Bank / payout details and PAN are never returned.', response: { data: { id: 2, code: 'AG1024', name: 'Sunrise Travels', status: 'active', tier: 'gold', packagesRate: 5, hotelsRate: 8 } }, errors: [E.notFound] }),
  st('staff.referral', 'GET', '/referrals/:id', 'One referral', ['read', 'referrals'], { lookup: 'id', params: [f('id', 'integer', true, 'Referral id (a code can have many referrals — list them with ?q=CODE).', 4)], response: { data: { id: 4, code: 'RAVI500', refereeName: 'Asha', status: 'rewarded', referrerReward: 500, refereeReward: 500 } }, errors: [E.notFound] }),
  st('staff.referrals', 'GET', '/referrals', 'Referrals', ['read', 'referrals'], { query: [f('status', 'string', false, 'Referral status.'), ...LIST_Q], response: PAGED({ id: 4, code: 'RAVI500', refereeName: 'Asha', status: 'rewarded', referrerReward: 500 }) }),
  st('staff.users', 'GET', '/users', 'Admin users (only roles below yours)', ['read', 'users'], { query: LIST_Q, response: PAGED({ id: 4, email: 'editor@tripquickly.com', firstname: 'Neha', role: { code: 'editor', name: 'Editor' }, isActive: true }) }),
  st('staff.user', 'GET', '/users/:id', 'One user', ['read', 'users'], { lookup: 'id', params: [f('id', 'integer', true, 'User id (only users below your role).', 4)], response: { data: { id: 4, email: 'editor@tripquickly.com' } }, errors: [E.notFound] }),
  st('staff.media.upload', 'POST', '/media', 'Upload files to the Media Library', ['create', 'media'], { status: 201, contentType: 'multipart/form-data', body: [f('files', 'file[]', true, 'Up to 20 files (field name "files").'), f('folderId', 'integer', false, 'Folder.')], response: { data: [{ id: 51, name: 'kerala.jpg', url: '/uploads/kerala.jpg' }] }, errors: [[400, 'No files / type not allowed / too large.']] }),
  st('staff.media.trash', 'DELETE', '/media/:id', 'Move a media file to the Trash', ['delete', 'media'], { lookup: 'id', params: [f('id', 'integer', true, 'Media id.', 51)], response: { data: { id: 51, trashed: true } }, errors: [E.notFound] }),
];

const meta = [
  { id: 'meta.endpoints', section: 'core', method: 'GET', path: '/endpoints', title: 'This list of endpoints (JSON)', access: 'open', response: { data: [{ id: 'store.cart.add', method: 'POST', path: '/api/v1/store/cart/items' }] } },
  { id: 'meta.openapi', section: 'core', method: 'GET', path: '/openapi.json', title: 'OpenAPI 3 description (for Postman / Swagger)', access: 'open', response: { openapi: '3.0.3' } },
];

export const ENDPOINTS = [...core, ...meta, ...content, ...account, ...store, ...hotels, ...referrals, ...agents, ...contact, ...staff];

export const sectionOf = (key) => SECTIONS.find((s) => s.key === key) || null;

/** Permission subjects for Roles & Permissions (one row per subject, an action per endpoint). */
export function permissionSubjects() {
  const out = [];
  for (const [subject, d] of Object.entries(SUBJECTS)) {
    const eps = ENDPOINTS.filter((e) => e.subject === subject);
    out.push({
      subject, label: `API · ${d.label}`, group: 'API Endpoint',
      description: d.description,
      actions: eps.map((e) => e.action),
      actionLabels: Object.fromEntries(eps.map((e) => [e.action, `${e.title} — ${e.method} ${fullPath(e, 'v1')}`])),
    });
  }
  return out;
}

/** /api/v1/store/cart/items */
export function fullPath(e, version = 'v1') {
  const s = sectionOf(e.section);
  const p = `${s?.mount || ''}${e.path === '/' && s?.mount ? '' : e.path}`;
  return `/api/${version}${p || '/'}`;
}
/** Old address (before the API Endpoint plugin), when there was one: /api/store/cart/items */
export function legacyPath(e) {
  const s = sectionOf(e.section);
  if (!s?.legacy) return null;
  return `/api${s.legacy}${e.path === '/' ? '' : e.path}`;
}

export default ENDPOINTS;
