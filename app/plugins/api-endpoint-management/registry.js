/**
 * API Endpoint Management — registry of every customer-facing REST endpoint.
 *
 * One entry per endpoint (id, section, method, path, access, documentation). It drives:
 *   - the endpoint switches (enable / disable per API version) and the guard,
 *   - the admin pages of the plugin,
 *   - the generated documentation and Postman files (Phase 5).
 * The business logic stays in the existing routers (WooCommerce, Hotel, Referral, Agents, Contact form, content API).
 *
 * access:  public (website / app, API secret) · customer (signed-in customer, Phase 2) ·
 *          user (existing CMS user JWT) · content (generic content-type API) · webhook (payment gateway, checked by signature)
 *
 * response: the documented answer. Most come from examples.js — real answers captured from a running server with the
 * dummy data — and replace any written here (see the end of this file). The ones written here are answers that cannot
 * be captured safely (payments, cancelling, reviews, sign-in tokens…); they use the captured order, booking and cart.
 */
import { EXAMPLES } from './examples.js';

export const SECTIONS = [
  { key: 'customer', title: 'Customer — sign-in and my account', mount: '/customer', legacy: null, plugin: null, description: 'Customer accounts for the website and app: register (new numbers verify an SMS code when the server requires it), sign in two ways — mobile number + password, or mobile number + SMS code (OTP) — access + refresh tokens, forgot password, sign out — and the signed-in customer’s profile, package and hotel bookings (view, cancel, pay), payments, wallet, coupons and referral.' },
  { key: 'core', title: 'User sign-in (existing) & media', mount: '', legacy: null, plugin: null, description: 'The existing user sign-in of the CMS API (email + password, user JWT), passwords, the signed-in user and the media library (read). Customer sign-in (phone + password or phone + SMS code) is the separate “Customer” section.' },
  { key: 'content', title: 'Content (all content types)', mount: '', legacy: null, plugin: null, description: 'Every collection and single type made in the Content-Type Builder: packages (group-packages, personal-packages), hotels (hotel-properties), homestays & villas (homestays-villas), their categories and locations, blogs, pages, destinations…' },
  { key: 'store', title: 'Store — packages, cart, checkout & orders', mount: '/store', legacy: '/store', plugin: 'woocommerce', description: 'Group and personal packages: list, prices and offers, cart, checkout, payments, orders, cancellation, wallet, reviews and waitlist.' },
  { key: 'hotels', title: 'Hotels & Homestays / Villas — search, quote & bookings', mount: '/hotels', legacy: '/hotels', plugin: 'hotel', description: 'Hotel search, details and availability, offers, quote, booking, payment, cancellation, reviews and waitlist. Homestays & Villas use the same endpoints: each result has propertyType (hotel | homestay-villa) and propertyTypeLabel; filter the search and /meta with ?propertyType=hotel | homestay-villa. Each kind has its own categories, locations, settings (booking prefix, payment modes, cancellation policy), taxes, coupons and invoice series; bookings carry hotel.propertyType so apps can show them apart.' },
  { key: 'referrals', title: 'Refer a friend', mount: '/referrals', legacy: '/store/referrals', plugin: 'referral', description: 'Referral programme rules, check and use a code, the customer’s own code and rewards.' },
  { key: 'agents', title: 'Travel agents', mount: '/agents', legacy: '/store/agents', plugin: 'agents', description: 'Apply to become an agent; check an agent code before checkout.' },
  { key: 'contact', title: 'Contact Us form', mount: '/contact', legacy: '/contact', plugin: 'contact-form', description: 'The form settings and sending a message.' },
];

// ── tiny builders ─────────────────────────────────────────────────────────────
const f = (name, type, required, description, example) => ({ name, type, required: Boolean(required), description, ...(example !== undefined ? { example } : {}) });
const P = 'public';

const E = {
  validation: [422, 'ValidationError — `error.details.errors` holds a message per field.'],
  notFound: [404, 'NotFound — no such item (or the key is wrong).'],
  rate: [429, 'Too many requests — wait and retry (see the `RateLimit` / `Retry-After` headers).'],
  auth: [401, 'Unauthorized — sign-in needed or the token is invalid / expired.'],
  forbidden: [403, 'Forbidden — the caller’s role does not have this permission.'],
  conflict: [409, 'Conflict — not possible in the current state (message says why).'],
  unavailable: [503, 'The section is starting or switched off.'],
};

// Shared answers, captured (examples.js): a package order, a hotel booking, the cart, a cancellation preview, a wallet.
const ORDER_EXAMPLE = (({ notes, ...o }) => o)(EXAMPLES['store.order'].data); // notes: only on GET /orders/:key and My bookings
const BOOKING_EXAMPLE = EXAMPLES['hotels.booking'].data;
const CART_EXAMPLE = EXAMPLES['store.cart.view'].data;
const PACKAGE_CANCELLATION = EXAMPLES['store.order.cancel#preview'].data.preview;
const HOTEL_CANCELLATION = EXAMPLES['hotels.booking.cancel#preview'].data.preview;
const WALLET_EXAMPLE = EXAMPLES['store.wallet'].data;
/** Hotel balance payment (POST …/pay): Razorpay Checkout options. amount in paise. */
const HOTEL_PAYMENT = { provider: 'razorpay', keyId: 'rzp_live_…', razorpayOrderId: 'order_N…', amount: 441000, currency: 'INR', name: 'Trip Quickly', description: 'Pine View Resort · HB-1012 · balance', prefill: { name: 'Ravi Kumar', email: 'ravi@example.com', contact: '+919876543210' }, verifyUrl: '/api/hotels/bookings/hb_…/razorpay/verify' };
/** A content entry as Find one answers it (a blog post) — create, update, publish and restore answer the saved entry. */
const ENTRY_EXAMPLE = EXAMPLES['content.findOne'].data;
/** User.toSafeJSON() — the CMS user in sign-in answers and GET /users/me. */
const USER_EXAMPLE = { id: 7, firstname: 'Ravi', lastname: 'Kumar', email: 'ravi@example.com', username: null, isActive: true, roleId: 5, lastLoginAt: '2026-11-29T10:00:00.000Z', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-29T10:00:00.000Z', avatar: null };
const BILLING = [
  f('billing.firstName', 'string', true, 'First name (≤ 80).', 'Ravi'),
  f('billing.lastName', 'string', false, 'Last name.', 'Kumar'),
  f('billing.phone', 'string', true, 'Mobile number — 10-digit Indian or + country code.', '+919876543210'),
  f('billing.email', 'string', false, 'Email (confirmation and documents are sent here).', 'ravi@example.com'),
  f('billing.whatsappSame', 'boolean', false, 'The phone number is on WhatsApp (default true).', true),
  f('billing.whatsapp', 'string', false, 'Another WhatsApp number when whatsappSame is false.'),
  f('billing.address1 / address2 / city / state / postcode / country', 'string', false, 'Address. country = 2-letter code (default IN).'),
];

// ── Customer sign-in (Phase 2) ────────────────────────────────────────────────
const TOKENS = { tokenType: 'Bearer', accessToken: 'eyJhbGciOiJIUzI1NiIs…', expiresIn: 900, refreshToken: 'rt_…', refreshExpiresAt: '2026-12-29T10:00:00.000Z', customer: { id: 41, phone: '+91 98765 43210', firstName: 'Ravi', lastName: 'Kumar', email: 'ravi@example.com', status: 'active', phoneVerified: true, linkedToStore: true, createdAt: '2026-11-29T10:00:00.000Z' } };
const CHALLENGE = (purpose, message) => ({ otpRequired: true, purpose, phone: '+9198•••••210', codeLength: 6, expiresIn: 300, resendIn: 60, message });
const PHONE = f('phone', 'string', true, 'Mobile number: 10-digit Indian (98765 43210) or + and the country code.', '+919876543210');
const CODE = f('code', 'string', true, 'The code from the SMS (6 digits by default).', '123456');
const OTP_ERRORS = [E.validation, [429, 'Asked for a new code too soon (Retry-After) or too many codes this hour.'], [503, 'The SMS could not be sent, or SMS codes are switched off on this server.'], E.rate];
const customer = [
  { id: 'customer.config', section: 'customer', method: 'GET', path: '/auth/config', title: 'Sign-in settings for the website / app', access: 'public',
    description: 'The sign-in ways this server offers (`loginMethods`: `password` = phone + password, `otp` = phone + SMS code), whether new accounts verify their number by SMS (`otpRequired`), whether phone + password is also followed by an SMS code (`loginOtpRequired` — always true in UAT), code length and timings, token lifetimes and the password rules — build the forms from this. A Development server with the OTP bypass on also sends `devOtpBypass: true` (no SMS; any code of the right length works).' },
  { id: 'customer.register', section: 'customer', method: 'POST', path: '/register', title: 'Register', access: 'public', limiter: 'auth',
    description: '**Only the phone number is required** — `{ "phone": "9876543210" }` is a complete registration; password, name and email are optional. OTP required (always in UAT and Production): answers 200 with `otpRequired: true` and sends a code — call **Register: verify code** next. No tokens are returned here. The answer is the same when the number already has an account (no SMS is sent then; the owner signs in or resets the password). OTP off (Development only): answers 201 with the tokens at once; an existing number gives 409.',
    body: [PHONE, f('password', 'string', false, 'Optional. Without one the customer signs in with an SMS code and can set a password later (**Change password** without currentPassword). When given it must follow the rules of GET /customer/auth/config.', 'Ravi#Trip2026'), f('firstName', 'string', false, 'Optional — can be added later (PATCH /customer/me).', 'Ravi'), f('lastName', 'string', false, 'Last name.', 'Kumar'), f('email', 'string', false, 'Email.', 'ravi@example.com')],
    response: { data: CHALLENGE('register', 'We sent a code by SMS to verify your number.') }, errors: [[409, 'OTP off only: the number already has an account.'], ...OTP_ERRORS] },
  { id: 'customer.register.verify', section: 'customer', method: 'POST', path: '/register/verify', title: 'Register: verify code', access: 'public', limiter: 'auth', status: 201,
    description: 'Checks the code, activates the account, marks the phone verified and links it to the store customer with the same phone (earlier bookings made as a guest become visible). Returns the tokens.',
    body: [PHONE, CODE], response: { data: TOKENS }, errors: [[422, 'Wrong or expired code (`error.details.errors.code` says how many tries are left).'], E.rate] },
  { id: 'customer.login', section: 'customer', method: 'POST', path: '/login', title: 'Sign in with phone + password', access: 'public', limiter: 'auth',
    description: 'Sign-in way 1: mobile number + password. What comes back depends on `loginOtpRequired` in the sign-in settings — **always look at `data.otpRequired`**: **true** (UAT always) = the password was right and a code was sent by SMS: no tokens yet, show the code field and call **Sign in with SMS code — verify** with { phone, code }; **not there** = the tokens are in the answer. The other way is phone + SMS code: **Sign in with SMS code — send the code**, then **Sign in with SMS code — verify**. Exception: a number that registered but never verified its code gets a register code instead (`otpRequired: true`, `purpose: "register"`) — then call **Register: verify code**.',
    body: [PHONE, f('password', 'string', true, 'Password.', 'Ravi#Trip2026')],
    response: { data: TOKENS }, altResponses: [{ title: 'when a code is needed (`loginOtpRequired: true`, always in UAT)', status: 200, response: { data: CHALLENGE('login', 'We sent a code by SMS. Enter it to finish signing in.') } }],
    errors: [[401, 'Wrong mobile number or password (same message for both).'], [403, 'The account is blocked.'], [423, 'Locked after too many wrong passwords (Retry-After) — signing in with an SMS code still works.'], E.validation, E.rate] },
  { id: 'customer.login.otp', section: 'customer', method: 'POST', path: '/login/otp', title: 'Sign in with SMS code — send the code', access: 'public', limiter: 'auth',
    description: 'Sign-in way 2, step 1: mobile number only → an SMS code (no password). Always the same answer, whether or not the number has an account (an SMS is only sent when it has one). Then call **Sign in with SMS code — verify**. Offered when `loginMethods` of the sign-in settings contains `otp`.',
    body: [PHONE], errors: OTP_ERRORS },
  { id: 'customer.login.verify', section: 'customer', method: 'POST', path: '/login/verify', title: 'Sign in with SMS code — verify', access: 'public', limiter: 'auth',
    description: 'Mobile number + SMS code → the tokens. The last step of both sign-in ways: after **Sign in with SMS code — send the code**, and after **Sign in with phone + password** when it answered `otpRequired: true`. The code proves the number, so an account that never verified it is activated here.',
    body: [PHONE, CODE], response: { data: TOKENS }, errors: [[422, 'Wrong or expired code (`error.details.errors.code` says how many tries are left).'], [401, 'The account cannot sign in (blocked or deleted).'], E.rate] },
  { id: 'customer.otp.resend', section: 'customer', method: 'POST', path: '/otp/resend', title: 'Send the code again', access: 'public', limiter: 'auth',
    description: 'After register, sign in (either way) or forgot password. Waits for the resend time (`resendIn`); the earlier code stops working.',
    body: [PHONE, f('purpose', 'string', true, 'register | login | reset', 'login')], response: { data: CHALLENGE('login', 'We sent a new code by SMS.') }, errors: [[409, 'No code was asked for yet.'], ...OTP_ERRORS] },
  { id: 'customer.token.refresh', section: 'customer', method: 'POST', path: '/token/refresh', title: 'Refresh the access token', access: 'public', limiter: 'auth',
    description: 'Exchanges the refresh token for a new access token **and a new refresh token** (keep the new one; the old one stops working). Sending a refresh token a second time ends that sign-in on every device that used it (theft protection).',
    body: [f('refreshToken', 'string', true, 'The refresh token from sign-in or the last refresh.', 'rt_…')], errors: [[401, 'Invalid, used, expired or revoked refresh token — sign in again.'], E.rate] },
  { id: 'customer.password.forgot', section: 'customer', method: 'POST', path: '/password/forgot', title: 'Forgot password — send a code', access: 'public', limiter: 'auth',
    description: 'Always the same answer, whether or not the number has an account (an SMS is only sent when it has one).',
    body: [PHONE], errors: OTP_ERRORS },
  { id: 'customer.password.reset', section: 'customer', method: 'POST', path: '/password/reset', title: 'Reset the password with the code', access: 'public', limiter: 'auth',
    description: 'Sets the new password and signs the account out everywhere (all refresh and access tokens stop working). Sign in again afterwards.',
    body: [PHONE, CODE, f('password', 'string', true, 'New password.', 'New#Trip2027'), f('passwordConfirmation', 'string', false, 'Repeat of the new password.', 'New#Trip2027')],
    response: { data: { ok: true, message: 'Your password was changed and every device was signed out. Please sign in.' } }, errors: [[422, 'Wrong or expired code, or the password does not follow the rules.'], E.rate] },
  { id: 'customer.password.link.check', section: 'customer', method: 'POST', path: '/password/link/check', title: 'Check a password link from staff', access: 'public', limiter: 'auth',
    description: 'For a website that hosts its own password page (CUSTOMER_PASSWORD_LINK_URL): send the `token` from the link it opened. Without that setting the link opens the CMS page /account/password. A wrong, used or expired link answers 200 with `{ "valid": false }` — show “ask us for a new link”.',
    body: [f('token', 'string', true, 'The token from the link (?token=…).', 'pl_…')],
    response: { data: { valid: true, purpose: 'reset', phone: '+9198•••••210', firstName: 'Ravi', expiresAt: '2026-11-30T10:00:00.000Z' } }, errors: [E.rate] },
  { id: 'customer.password.link', section: 'customer', method: 'POST', path: '/password/link', title: 'Set the password with a link from staff', access: 'public', limiter: 'auth',
    description: 'Works once. Activates an account staff created (set link), signs the customer out on every device. Sign in afterwards.',
    body: [f('token', 'string', true, 'The token from the link.', 'pl_…'), f('password', 'string', true, 'New password.', 'New#Trip2027'), f('passwordConfirmation', 'string', false, 'Repeat of the new password.', 'New#Trip2027')],
    response: { data: { ok: true, phone: '+9198•••••210', message: 'Your password is saved. Sign in with your mobile number and the new password.' } }, errors: [[400, 'Invalid, used or expired link.'], [422, 'The password does not follow the rules.'], E.rate] },
  { id: 'customer.logout', section: 'customer', method: 'POST', path: '/logout', title: 'Sign out', access: 'customer',
    description: 'Ends this sign-in (its refresh token and access tokens). `all: true` signs out on every device.',
    body: [f('all', 'boolean', false, 'true = every device.', false)], response: { data: { ok: true, message: 'Signed out.' } }, errors: [E.auth] },
  { id: 'customer.me', section: 'customer', method: 'GET', path: '/me', title: 'The signed-in customer', access: 'customer',
    errors: [E.auth] },
  // ── Phase 3: the customer's own data (only their own — anything else answers 404) ──
  { id: 'customer.me.update', section: 'customer', method: 'PATCH', path: '/me', title: 'Update my profile', access: 'customer',
    description: 'Name and email. The mobile number changes with **Change my mobile number** (it needs a code).',
    body: [f('firstName', 'string', false, 'First name.', 'Ravi'), f('lastName', 'string', false, 'Last name.', 'Kumar'), f('email', 'string', false, 'Email ("" removes it).', 'ravi@example.com')],
    errors: [E.auth, E.validation] },
  { id: 'customer.me.password', section: 'customer', method: 'POST', path: '/me/password', title: 'Change my password', access: 'customer', limiter: 'auth',
    description: 'For the customer’s dashboard (“Change password”): the access token plus the current and the new password. No SMS code is needed — the customer is already signed in. Every other device is signed out; this one gets new tokens (keep the new refresh token). A customer who registered with the phone only (`hasPassword: false` in /customer/me) sets a first password here without currentPassword.',
    body: [f('currentPassword', 'string', false, 'Current password — required when the account has one (`hasPassword: true`).', 'Ravi#Trip2026'), f('password', 'string', true, 'New password.', 'New#Trip2027'), f('passwordConfirmation', 'string', false, 'Repeat of the new password.', 'New#Trip2027')],
    response: { data: { ...TOKENS, message: 'Password changed. You were signed out on every other device.' } }, errors: [E.auth, [422, 'Current password wrong, or the new one does not follow the rules.'], E.rate] },
  { id: 'customer.me.phone', section: 'customer', method: 'POST', path: '/me/phone', title: 'Change my mobile number — send a code', access: 'customer', limiter: 'auth',
    description: 'Needs the password (accounts without one — phone-only registration — skip it). The code goes to the NEW number. A number that belongs to another account gets the same answer but no SMS (the next step then fails).',
    body: [f('phone', 'string', true, 'The new mobile number.', '+919812345678'), f('password', 'string', false, 'Your password — required when the account has one.', 'Ravi#Trip2026')],
    response: { data: CHALLENGE('phone', 'We sent a code by SMS to your new number.') }, errors: [E.auth, ...OTP_ERRORS] },
  { id: 'customer.me.phone.verify', section: 'customer', method: 'POST', path: '/me/phone/verify', title: 'Change my mobile number — verify code', access: 'customer', limiter: 'auth',
    description: 'The number changes and is verified. Bookings made with the old number stay in your history.',
    body: [f('phone', 'string', true, 'The new mobile number.', '+919812345678'), CODE], response: { data: TOKENS.customer }, errors: [E.auth, [422, 'Wrong or expired code.']] },
  { id: 'customer.me.packages', section: 'customer', method: 'GET', path: '/me/package-bookings', title: 'My package bookings', access: 'customer',
    description: 'Orders of my store customer and bookings made with my mobile number, newest first.',
    query: [f('status', 'string', false, 'pending | on-hold | processing | completed | cancelled …'), f('page', 'integer', false, 'Page (default 1).'), f('pageSize', 'integer', false, 'Per page (default 10, max 50).')],
    errors: [E.auth] },
  { id: 'customer.me.package', section: 'customer', method: 'GET', path: '/me/package-bookings/:ref', title: 'One of my package bookings', access: 'customer', lookup: 'id or number',
    params: [f('ref', 'string', true, 'Booking number (TQ-1042) or id.', 'TQ-1042')], errors: [E.auth, E.notFound] },
  { id: 'customer.me.package.cancellation', section: 'customer', method: 'GET', path: '/me/package-bookings/:ref/cancellation', title: 'What cancelling would cost', access: 'customer', lookup: 'id or number',
    params: [f('ref', 'string', true, 'Booking number or id.', 'TQ-1042')], errors: [E.auth, E.notFound] },
  { id: 'customer.me.package.cancel', section: 'customer', method: 'POST', path: '/me/package-bookings/:ref/cancel', title: 'Cancel my package booking', notes: 'After cancelling, `booking.cancellation` is the record of it: { by, at, days, percent, paid, charge, refund, refundTo, reason }.', access: 'customer', lookup: 'id or number', limiter: 'auth',
    description: 'Same policy, charge and wallet refund as the admin and the old address.' + " Without `confirm: true` it changes nothing and answers `{ \"data\": { \"preview\": { … same as **What cancelling would cost** }, \"message\": \"Send { \\\"confirm\\\": true } to cancel.\" } }`.",
    params: [f('ref', 'string', true, 'Booking number or id.', 'TQ-1042')], body: [f('confirm', 'boolean', true, 'true = cancel now.', true), f('reason', 'string', false, 'Why (optional).', 'Change of plans')],
    response: { data: { cancellation: PACKAGE_CANCELLATION, booking: { ...ORDER_EXAMPLE, status: 'cancelled', statusLabel: 'Cancelled' } } }, errors: [E.auth, E.notFound, [409, 'Cannot be cancelled online.']] },
  { id: 'customer.me.package.pay', section: 'customer', method: 'POST', path: '/me/package-bookings/:ref/pay', title: 'Pay the next installment (or all) online', access: 'customer', lookup: 'id or number', limiter: 'auth', idempotent: true,
    params: [f('ref', 'string', true, 'Booking number or id.', 'TQ-1042')], body: [f('which', 'string', false, 'due (default) | full', 'due')],
    response: { data: { payment: { provider: 'razorpay', keyId: 'rzp_live_…', razorpayOrderId: 'order_N…', amount: 3150000, currency: 'INR', name: 'Trip Quickly', description: 'Booking TQ-1042', prefill: { name: 'Ravi Kumar', email: 'ravi@example.com', contact: '+919876543210' }, verifyUrl: '/api/store/payments/razorpay/verify' }, booking: ORDER_EXAMPLE } }, errors: [E.auth, E.notFound, [409, 'Paid in one payment, or nothing due.']] },
  { id: 'customer.me.package.invoice', section: 'customer', method: 'GET', path: '/me/package-bookings/:ref/invoice', title: 'Invoice (PDF) of my package booking', access: 'customer', lookup: 'id or number', produces: 'application/pdf',
    description: 'Tax invoice with the items, GST (CGST + SGST or IGST), TCS, the installment schedule (paid / due / overdue), payments with receipt numbers, refunds and the balance. Answers a PDF file (Content-Type: application/pdf, Content-Disposition: attachment) — not JSON. Add ?inline=1 to open it in the browser / in-app viewer. The invoice number (INV/2026-27/0001) is given the first time and never changes; the PDF always shows the latest payments, installments and refunds.',
    params: [f('ref', 'string', true, 'Booking number (TQ-1042) or id.', 'TQ-1042')], query: [f('inline', 'string', false, '1 = open in the browser instead of downloading.')], response: null,
    errors: [E.auth, E.notFound, [403, 'Customers cannot download invoices of this section (WooCommerce → <section> → Invoices → Settings).'], [409, 'An invoice is available once the booking is confirmed.']] },
  { id: 'customer.me.hotels', section: 'customer', method: 'GET', path: '/me/hotel-bookings', title: 'My hotel and homestay bookings', access: 'customer',
    description: 'Hotel and Homestays & Villas stays together; each booking has hotel.propertyType (hotel | homestay-villa). Use ?propertyType= for one kind.',
    query: [f('propertyType', 'string', false, 'hotel | homestay-villa (default: both).'), f('status', 'string', false, 'pending | confirmed | checked_in | checked_out | cancelled | no_show'), f('when', 'string', false, 'upcoming | past'), f('page', 'integer', false, 'Page.'), f('pageSize', 'integer', false, 'Per page (max 50).')],
    errors: [E.auth] },
  { id: 'customer.me.hotel', section: 'customer', method: 'GET', path: '/me/hotel-bookings/:ref', title: 'One of my hotel bookings', access: 'customer', lookup: 'id or number',
    params: [f('ref', 'string', true, 'Booking number (HB-1012) or id.', 'HB-1012')], errors: [E.auth, E.notFound] },
  { id: 'customer.me.hotel.cancellation', section: 'customer', method: 'GET', path: '/me/hotel-bookings/:ref/cancellation', title: 'What cancelling the stay would cost', access: 'customer', lookup: 'id or number',
    params: [f('ref', 'string', true, 'Booking number or id.', 'HB-1012')], errors: [E.auth, E.notFound] },
  { id: 'customer.me.hotel.cancel', section: 'customer', method: 'POST', path: '/me/hotel-bookings/:ref/cancel', title: 'Cancel my hotel booking', access: 'customer', lookup: 'id or number', limiter: 'auth',
    description: 'Same policy, fee and refund as the hotel booking page.' + " Without `confirm: true` it changes nothing and answers `{ \"data\": { \"preview\": { … fee and refund, as in **What cancelling the stay would cost** }, \"message\": \"Send { \\\"confirm\\\": true } to cancel.\" } }`.",
    params: [f('ref', 'string', true, 'Booking number or id.', 'HB-1012')], body: [f('confirm', 'boolean', true, 'true = cancel now.', true), f('reason', 'string', false, 'Why (optional).', 'Change of plans')],
    response: { data: { booking: { ...BOOKING_EXAMPLE, status: 'cancelled', statusLabel: 'Cancelled' } } }, errors: [E.auth, E.notFound, [409, 'Cannot be cancelled online any more.']] },
  { id: 'customer.me.hotel.invoice', section: 'customer', method: 'GET', path: '/me/hotel-bookings/:ref/invoice', title: 'Invoice (PDF) of my hotel booking', access: 'customer', lookup: 'id or number', produces: 'application/pdf',
    description: 'Rooms × nights, stay packages, discount, GST per slab, payments (at booking, online later, at the hotel), refunds and the balance. Answers a PDF file (Content-Type: application/pdf, Content-Disposition: attachment) — not JSON. Add ?inline=1 to open it in the browser / in-app viewer. The invoice number (INV/2026-27/0001) is given the first time and never changes; the PDF always shows the latest payments, installments and refunds.',
    params: [f('ref', 'string', true, 'Booking number (HB-1012) or id.', 'HB-1012')], query: [f('inline', 'string', false, '1 = open in the browser instead of downloading.')], response: null,
    errors: [E.auth, E.notFound, [403, 'Customers cannot download invoices of this section (WooCommerce → <section> → Invoices → Settings).'], [409, 'An invoice is available once the booking is confirmed.']] },
  { id: 'customer.me.hotel.pay', section: 'customer', method: 'POST', path: '/me/hotel-bookings/:ref/pay', title: 'Pay the rest of my hotel booking online', access: 'customer', lookup: 'id or number', limiter: 'auth', idempotent: true,
    description: 'For bookings paid at the hotel or part paid: starts a Razorpay payment for the balance (or `amount`). Open Razorpay Checkout with `payment`, then call POST /hotels/bookings/:key/razorpay/verify (verifyUrl). The webhook also records it. The same amount asked again within 30 minutes gives the same Razorpay order.',
    params: [f('ref', 'string', true, 'Booking number or id.', 'HB-1012')], body: [f('amount', 'number', false, 'Part of the balance in ₹ (min 1). Default: everything still due.', 4410)],
    response: { data: { payment: HOTEL_PAYMENT, booking: { id: 12, ...BOOKING_EXAMPLE } } },
    errors: [E.auth, E.notFound, E.validation, [400, 'Online payment is not set up / switched off.'], [409, 'Nothing is due, or the booking cannot be paid now.'], E.rate] },
  { id: 'customer.me.payments', section: 'customer', method: 'GET', path: '/me/payments', title: 'My payments and refunds', access: 'customer',
    query: [f('page', 'integer', false, 'Page.'), f('pageSize', 'integer', false, 'Per page (default 20, max 50).')],
    errors: [E.auth] },
  { id: 'customer.me.wallet', section: 'customer', method: 'GET', path: '/me/wallet', title: 'My TripQuickly Wallet', access: 'customer',
    description: 'Balance and statement. The `key` here also works with the Store wallet endpoints (withdrawals). At checkout / hotel booking a signed-in customer sends just `wallet: { amount }`.',
    errors: [E.auth] },
  { id: 'customer.me.coupons', section: 'customer', method: 'GET', path: '/me/coupons', title: 'Coupons chosen for me', access: 'customer',
    description: 'appliesTo: all (everywhere) | packages | hotels | homestays (Homestays & Villas only).',
    description: 'Coupons whose “Allowed emails” include my email and that can still be used. General promo codes are not listed (check one with **Check a coupon code**).',
    response: { data: [{ code: 'RAVI10', description: 'For Ravi', discountType: 'percent', amount: 10, appliesTo: 'all', expiresAt: '2027-03-31', minSpend: null, maxSpend: null, personal: true }], meta: {} }, errors: [E.auth] },
  { id: 'customer.me.referral', section: 'customer', method: 'GET', path: '/me/referral', title: 'My referral code and rewards', access: 'customer',
    errors: [E.auth] },
  { id: 'customer.me.package.review', section: 'customer', method: 'POST', path: '/me/package-bookings/:ref/review', title: 'Review my package trip', access: 'customer', lookup: 'id or number', limiter: 'auth', status: 201,
    description: 'After the trip, once per package of the booking (the same rules as the order-page review). For a booking with several packages send `type` and `id` of the package.',
    params: [f('ref', 'string', true, 'Booking number or id.', 'TQ-1042')], body: [f('type', 'string', false, 'Package type (only when the booking has several packages).'), f('id', 'integer', false, 'Package id (with type).'), ...[f('rating', 'integer', true, 'Stars 1–5.', 5), f('ratings', 'object', false, 'Optional part ratings, e.g. { "value": 5, "service": 4 }.'), f('title', 'string', false, 'Title.', 'Wonderful trip'), f('body', 'string', false, 'Your review.', 'Everything was well organised.'), f('tripType', 'string', false, 'family | couple | solo | business | friends', 'family'), f('name', 'string', false, 'Name shown with the review (default: your name).')]],
    response: { data: { id: 77, status: 'pending', message: 'Thank you! Your review will appear after a quick check.' } }, errors: [E.auth, E.notFound, E.validation, [409, 'Before the trip, or already reviewed.']] },
  { id: 'customer.me.hotel.review', section: 'customer', method: 'POST', path: '/me/hotel-bookings/:ref/review', title: 'Review my hotel stay', access: 'customer', lookup: 'id or number', limiter: 'auth', status: 201,
    description: 'After check-out, once per booking.', params: [f('ref', 'string', true, 'Booking number or id.', 'HB-1012')], body: [f('rating', 'integer', true, 'Stars 1–5.', 5), f('ratings', 'object', false, 'Optional part ratings, e.g. { "value": 5, "service": 4 }.'), f('title', 'string', false, 'Title.', 'Wonderful trip'), f('body', 'string', false, 'Your review.', 'Everything was well organised.'), f('tripType', 'string', false, 'family | couple | solo | business | friends', 'family'), f('name', 'string', false, 'Name shown with the review (default: your name).')],
    response: { data: { id: 78, status: 'pending', message: 'Thank you! Your review will appear after a quick check.' } }, errors: [E.auth, E.notFound, E.validation, [409, 'Before the stay, or already reviewed.']] },
  { id: 'customer.me.reviews', section: 'customer', method: 'GET', path: '/me/reviews', title: 'My reviews', access: 'customer',
    description: 'Package and hotel reviews of my bookings, newest first, with their status and the team’s reply.',
    query: [f('page', 'integer', false, 'Page.'), f('pageSize', 'integer', false, 'Per page (default 20, max 50).')],
    errors: [E.auth] },
  { id: 'customer.me.wallet.withdraw', section: 'customer', method: 'POST', path: '/me/wallet/withdrawals', title: 'Withdraw from my wallet', access: 'customer', limiter: 'auth', status: 201,
    description: 'Same rules as the Store wallet withdrawal (minimum, refundable money only, approved by the team before it is paid out). No wallet key needed.',
    body: [f('amount', 'number', true, 'Rupees.', 1500), f('method', 'string', true, 'upi | bank', 'upi'), f('upiId', 'string', false, 'UPI id (method upi).', 'ravi@okaxis'), f('accountName', 'string', false, 'Account holder (method bank).'), f('accountNumber', 'string', false, 'Account number (method bank).'), f('ifsc', 'string', false, 'IFSC (method bank).'), f('bankName', 'string', false, 'Bank (method bank).'), f('note', 'string', false, 'Note.')],
    response: { data: { id: 9, status: 'pending', amount: 1500, wallet: WALLET_EXAMPLE } }, errors: [E.auth, E.validation, [409, 'Withdrawals are off, or the phone is not verified.']] },
  { id: 'customer.me.referral.apply', section: 'customer', method: 'POST', path: '/me/referral/apply', title: 'Use a friend’s referral code', access: 'customer', limiter: 'auth', status: 201,
    description: 'Links the code to my account (the programme’s rules: new customers only, not my own code). The reward follows my first booking.',
    body: [f('code', 'string', true, 'The friend’s code.', 'RAVI500')], response: { data: { status: 'pending', code: 'RAVI500', expiresAt: '2027-02-28' } }, errors: [E.auth, E.validation, [409, 'Not possible for this account.']] },
  { id: 'customer.me.waitlist', section: 'customer', method: 'GET', path: '/me/waitlist', title: 'My waitlist requests', access: 'customer',
    description: 'Sold-out dates I asked to be told about (by my mobile number or email), newest first.',
    response: { data: [{ id: 5, subject: { type: 'group-package', id: 12, hotelId: null }, date: '2027-01-10', dateTo: null, quantity: 2, status: 'waiting', statusLabel: 'Waiting', offerExpiresAt: null, note: null, createdAt: '2026-11-29T10:00:00.000Z', canCancel: true }] }, errors: [E.auth] },
  { id: 'customer.me.waitlist.join', section: 'customer', method: 'POST', path: '/me/waitlist', title: 'Join a waitlist (sold-out date)', access: 'customer', limiter: 'auth', status: 201,
    description: 'Like the Store / Hotels waitlist, with my name, number and email filled in. Package: `type` = package type, `id`, `date`. Hotel room: `type` = "hotel-room", `id` = room type id, `date` (check-in), `dateTo` (check-out).',
    body: [f('type', 'string', true, 'Package type or hotel-room.', 'group-package'), f('id', 'integer', true, 'Package id or room type id.', 12), f('date', 'string', true, 'Travel date / check-in (YYYY-MM-DD).', '2027-01-10'), f('dateTo', 'string', false, 'Check-out (hotel rooms).'), f('quantity', 'integer', false, 'Persons / rooms (default 1).', 2), f('note', 'string', false, 'Note.')],
    response: { data: { id: 5, status: 'waiting', message: 'You are on the waitlist. We will contact you as soon as there is space.' } }, errors: [E.auth, E.validation, [409, 'The date is not sold out — book it now.']] },
  { id: 'customer.me.waitlist.cancel', section: 'customer', method: 'POST', path: '/me/waitlist/:id/cancel', title: 'Leave a waitlist', access: 'customer', limiter: 'auth',
    params: [f('id', 'integer', true, 'Waitlist request id (from My waitlist requests).', 5)], response: { data: { id: 5, status: 'cancelled' } }, errors: [E.auth, E.notFound, [409, 'Already closed.']] },
  { id: 'customer.coupons.validate', section: 'customer', method: 'POST', path: '/coupons/validate', title: 'Check a coupon code', access: 'public',
    description: 'Exists, switched on, not expired, usage limit, and — when signed in — chosen for this customer. Packages / hotels, minimum spend and once-per-customer are checked in the cart or the hotel quote.',
    body: [f('code', 'string', true, 'Coupon code.', 'WELCOME10')], errors: [E.validation] },
];

// ── Core: auth, me, media ─────────────────────────────────────────────────────
const core = [
  { id: 'core.info', section: 'core', method: 'GET', path: '/', title: 'API information', access: 'public',
    description: 'This version’s status and the content types it offers, with their endpoint and fields (private fields are never listed). `fields[]` describe the type: `name`, `type`, `required`, and by type `enum` / `multiple` (enumeration), `relation` / `target` (relation), `component` / `repeatable` (component). GET /api (without a version) lists all versions.' },
  { id: 'auth.login', section: 'core', method: 'POST', path: '/auth/local', title: 'Sign in', access: 'public', limiter: 'auth',
    description: 'Exchange email (or username) and password for a JWT. Send it as `Authorization: Bearer <jwt>` on later calls. MFA / password-policy plugins may refuse (e.g. a password change is required first).',
    body: [f('identifier', 'string', true, 'Email or username (alias: email).', 'ravi@example.com'), f('password', 'string', true, 'Password.', '••••••••'), f('code', 'string', false, '6-digit authenticator code when the account uses two-factor authentication (alias: otp).')],
    response: { jwt: 'eyJhbGciOiJIUzI1NiIs…', user: USER_EXAMPLE },
    errors: [[401, 'Wrong email or password (same message for both), or the two-factor code is missing / wrong.'], [403, 'The account is disabled, must set up two-factor sign-in in the admin first, or its password has expired.'], [423, 'Locked after too many wrong passwords — try again later.'], E.rate] },
  { id: 'auth.register', section: 'core', method: 'POST', path: '/auth/register', title: 'Register a customer account', access: 'public', limiter: 'auth',
    description: 'Creates a user with the “Authenticated Public” role and returns a JWT. Only when Settings → General → “Public registration” is on.',
    body: [f('email', 'string', true, 'Email address.', 'ravi@example.com'), f('password', 'string', true, 'Must follow the password rules (GET /auth/password-rules).'), f('username', 'string', false, 'Username.'), f('firstname', 'string', false, 'First name.'), f('lastname', 'string', false, 'Last name.')],
    response: { jwt: 'eyJhbGciOiJIUzI1NiIs…', user: { ...USER_EXAMPLE, id: 8, lastLoginAt: null } }, status: 201,
    errors: [[403, 'Public registration is switched off.'], E.validation, E.rate] },
  { id: 'auth.forgot', section: 'core', method: 'POST', path: '/auth/forgot-password', title: 'Forgot password — email a reset link', access: 'public', limiter: 'auth',
    description: 'Always answers the same way (does not reveal whether the email has an account). The link goes to the website reset page set in Settings → Sign-in & passwords.',
    body: [f('email', 'string', true, 'Account email.', 'ravi@example.com')], errors: [E.validation, E.rate] },
  { id: 'auth.reset', section: 'core', method: 'POST', path: '/auth/reset-password', title: 'Reset password with the emailed token', access: 'public', limiter: 'auth',
    description: 'Sets a new password and signs the account out on every other device. Returns a fresh JWT (null when MFA is required — sign in normally).',
    body: [f('email', 'string', true, 'Account email (from the link).'), f('token', 'string', true, 'Token from the link (?token=…).'), f('password', 'string', true, 'New password.'), f('passwordConfirmation', 'string', false, 'Repeat of the new password.')],
    response: { ok: true, message: 'Password updated.', jwt: 'eyJhbGciOiJIUzI1NiIs…', user: USER_EXAMPLE }, errors: [[400, 'The link is invalid, used or expired.'], E.validation, E.rate] },
  { id: 'auth.change', section: 'core', method: 'POST', path: '/auth/change-password', title: 'Change password (signed in)', access: 'user', user: true, limiter: 'auth',
    body: [f('currentPassword', 'string', true, 'Current password.'), f('password', 'string', true, 'New password.'), f('passwordConfirmation', 'string', false, 'Repeat of the new password.')],
    response: { ok: true, message: 'Password changed. Other devices were signed out.', jwt: 'eyJhbGciOiJIUzI1NiIs…', user: USER_EXAMPLE }, errors: [E.auth, E.validation, E.rate] },
  { id: 'auth.rules', section: 'core', method: 'GET', path: '/auth/password-rules', title: 'Password rules for sign-up / reset forms', access: 'public' },
  { id: 'users.me', section: 'core', method: 'GET', path: '/users/me', title: 'The signed-in user', access: 'user', user: true,
    response: { data: USER_EXAMPLE }, errors: [E.auth] },
  { id: 'media.list', section: 'core', method: 'GET', path: '/media', title: 'List media files', access: 'public',
    query: [f('q', 'string', false, 'Search by name.'), f('kind', 'string', false, 'image | video | document | audio'), f('folder', 'integer', false, 'Folder id.'), f('page', 'integer', false, 'Page (default 1).'), f('pageSize', 'integer', false, 'Per page (default 40).')] },
  { id: 'media.one', section: 'core', method: 'GET', path: '/media/:id', title: 'One media file', access: 'public',
    params: [f('id', 'integer', true, 'Media id (files have no slug).', 15)], errors: [E.notFound] },
];

// ── Content (generic, documented once) ────────────────────────────────────────
const CONTENT_Q = [
  f('filters[field][$op]', 'string', false, 'Filter, e.g. filters[slug][$eq]=kerala. Ops: $eq $ne $lt $lte $gt $gte $in $notIn $contains $startsWith $null.'),
  f('sort', 'string', false, 'e.g. sort=createdAt:desc or sort[0]=title:asc'),
  f('pagination[page] / pagination[pageSize]', 'integer', false, 'Page and size (max 100).'),
  f('populate', 'string', false, '* or a list of relation / media / component fields to include.'),
  f('fields', 'string', false, 'Only these fields (plus `id`), comma-separated or a list: title,slug. Packages, hotels and homestays: add `pricing` to keep the prices.'),
  f('q', 'string', false, 'Full-text search.'),
  f('richText', 'string', false, 'html (default) | blocks | json | all'),
  f('status', 'string', false, 'draft | scheduled | all — needs Update permission on the type.'),
  f('publicationState', 'string', false, 'preview = same as status=all (drafts too); needs Update permission.'),
];
const content = [
  { id: 'content.find', section: 'content', method: 'GET', path: '/:plural', title: 'List entries of a collection type', access: 'content', contentAction: 'read',
    description: 'Packages (group-packages, personal-packages), hotels (hotel-properties) and homestays (homestays-villas) also carry **`pricing`** on every entry — the same price as the store / hotel lists: `price` (per person for packages, lowest per night for hotels), `priceSplit` { price before GST, tax, total, taxRate }, sale, festival and offer prices, the sale fields (`onSale`, `activeSale`, `sales[]`, `percentageOfSales`, `salesPriceSplit`), `bookable`. Their lists also take `minPrice`, `maxPrice` and `sort=price:asc` / `price:desc`.',
    query: [...CONTENT_Q, f('minPrice', 'number', false, 'Packages / hotels / homestays only: lowest price (pricing.price).'), f('maxPrice', 'number', false, 'Packages / hotels / homestays only: highest price.'),
      f('level', 'integer', false, 'Categories, locations and destinations only (package-categories, destinations, hotel-categories, hotel-locations, homestay-categories, homestay-locations): entries of this level, 1 = top. Several: 1,2. Destinations: 1 Country, 2 Zone, 3 State, 4 Place (the names work too).')],
    params: [f('plural', 'string', true, 'Plural API ID, e.g. group-packages, personal-packages, hotel-properties, homestays-villas, blogs, pages, destinations.', 'group-packages')],
    errors: [E.forbidden, E.notFound] },
  { id: 'content.findOne', section: 'content', method: 'GET', path: '/:plural/:idOrSlug', title: 'One entry (by id or slug)', lookup: 'id or slug', access: 'content', contentAction: 'read', description: 'A package, hotel or homestay entry also carries `pricing` (see List entries).', query: CONTENT_Q.slice(3),
    params: [f('plural', 'string', true, 'Plural API ID.', 'group-packages'), f('idOrSlug', 'string', true, 'Numeric id (12) or the entry’s slug (kerala-backwaters).', 'kerala-backwaters')], errors: [E.forbidden, E.notFound] },
  { id: 'content.create', section: 'content', method: 'POST', path: '/:plural', title: 'Create an entry', access: 'content', contentAction: 'create', status: 201, params: [f('plural', 'string', true, 'Plural API ID.', 'blogs')],
    body: [f('data', 'object', true, 'Field values ({ "data": { … } } or the bare object). Unknown fields are ignored.')], response: { data: { ...ENTRY_EXAMPLE, status: 'draft', publishedAt: null }, meta: {} }, errors: [E.forbidden, E.validation] },
  { id: 'content.update', section: 'content', method: 'PUT', path: '/:plural/:idOrSlug', title: 'Update an entry (PATCH works too)', access: 'content', contentAction: 'update', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')], 
    body: [f('data', 'object', true, 'Only the fields to change.')], response: { data: ENTRY_EXAMPLE, meta: {} }, errors: [E.forbidden, E.validation, E.notFound] },
  { id: 'content.delete', section: 'content', method: 'DELETE', path: '/:plural/:idOrSlug', title: 'Move an entry to the Trash', access: 'content', contentAction: 'delete', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')],  response: { data: { id: 13 }, meta: { trashed: true, restore: '/api/v1/blogs/13/restore' } }, errors: [E.forbidden, E.notFound] },
  { id: 'content.restore', section: 'content', method: 'POST', path: '/:plural/:idOrSlug/restore', title: 'Restore an entry from the Trash', access: 'content', contentAction: 'delete', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')],  response: { data: ENTRY_EXAMPLE, meta: { restored: true } }, errors: [E.forbidden, E.notFound] },
  { id: 'content.publish', section: 'content', method: 'POST', path: '/:plural/:idOrSlug/publish', title: 'Publish (or schedule) an entry', access: 'content', contentAction: 'publish', lookup: 'id or slug', description: 'Answers the entry. With `publishAt` in the future it is scheduled: `status` is `scheduled` and `meta` is `{ "scheduled": true, "publishAt": "…" }`.', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')], 
    body: [f('publishAt', 'string', false, 'ISO date-time to schedule instead of publishing now.', '2026-12-01T09:00:00+05:30')], response: { data: ENTRY_EXAMPLE, meta: {} }, errors: [E.forbidden, E.notFound] },
  { id: 'content.unpublish', section: 'content', method: 'POST', path: '/:plural/:idOrSlug/unpublish', title: 'Unpublish an entry (also cancels a schedule)', access: 'content', contentAction: 'publish', lookup: 'id or slug', params: [f('plural', 'string', true, 'Plural API ID.', 'blogs'), f('idOrSlug', 'string', true, 'Numeric id or slug of the entry.', '13')],  response: { data: { ...ENTRY_EXAMPLE, status: 'draft', publishedAt: null }, meta: {} }, errors: [E.forbidden, E.notFound] },
  { id: 'content.single', section: 'content', method: 'GET', path: '/:singular', title: 'Read a single type (e.g. site-setting)', access: 'content', contentAction: 'read', params: [f('singular', 'string', true, 'Singular API ID of a single type, e.g. site-setting, website-layout (header & footer of the website).', 'site-setting')], notes: 'PUT /:singular updates it, DELETE /:singular clears it, POST /:singular/publish | /unpublish.',
    errors: [E.forbidden, E.notFound] },
];


// ── Store (WooCommerce) ───────────────────────────────────────────────────────
const CART_TOKEN = 'Cart-Token';
const store = [
  { id: 'store.webhook.razorpay', section: 'store', method: 'POST', path: '/webhooks/razorpay', title: 'Razorpay webhook', access: 'webhook', headers: ['X-Razorpay-Signature'],
    description: 'Set this address in the Razorpay dashboard (events: payment.captured, payment.failed, refund.processed, order.paid). Verified with the webhook secret — no API secret or role.',
    body: [f('(raw Razorpay event JSON)', 'object', true, 'Sent by Razorpay.')], response: { ok: true } },
  { id: 'store.info', section: 'store', method: 'GET', path: '/', title: 'Store settings for the website', access: 'public' },
  { id: 'store.packages.meta', section: 'store', method: 'GET', path: '/packages/meta', title: 'Package filters: categories & destinations (trees)', access: 'public',
    description: 'For the filter panel of a package list: the Package Categories and Destinations as trees (parents first, `parentId` and `depth`), each with `packages` = live packages of this type in it **or anywhere below it**, and `filters` — the choices of the other filters: price and duration ranges, hotel ratings, hotel categories and trip types (the type has those fields), train / flight included, how many are on sale, and the sort orders. `level=1` answers only the main categories and countries (destinations name their level: Country = 1, Zone = 2, State = 3, Place = 4). Send the chosen values to **List packages**.',
    query: [f('type', 'string', false, 'group-package | personal-package (default: the first package type).', 'group-package'),
      f('level', 'integer', false, 'Only the categories and destinations of this level: 1 = main categories and countries, 2 = sub-categories and zones, 3 = their sub-categories and states, 4 = … and places. Several: 1,2. Empty = the whole tree. `packages` still counts everything below.')],
    errors: [[400, 'level is not a number from 1 (or Country / Zone / State / Place).']] },
  { id: 'store.packages', section: 'store', method: 'GET', path: '/packages', title: 'List packages with prices', access: 'public',
    description: 'Packages of one type with prices. Filters use **parent logic**: a category or destination also matches everything below it (Adventure → Trekking → Himalayan Treks; India → South India → Kerala → Munnar). The lists of categories and destinations: **Package filters**. `meta.filters` repeats the filters and sort that were applied. Filled only when they apply (otherwise `null` / `[]`): `rating` { average, count }, `activeSale` { price, startDate, endDate }, `percentageOfSales` (e.g. 20) and `salesPriceSplit` { price, tax, total, taxRate } while `onSale` is true, `sales[]` (status running | upcoming | ended), `festival` { id, name, badge }, `offer` { id, name, badge, key, endsAt, minPersons, maxPersons } with `beforeOffer`, `variants[]` (price tiers). Group packages have `fixedDates[]` and `fromDate`; personal packages have `travelDate.earliest` instead.',
    query: [f('type', 'string', false, 'group-package | personal-package'), f('category', 'string', false, 'Package Category ids or slugs, comma-separated. The package must be in **every** listed category — each including its sub-categories. E.g. adventure.'), f('destination', 'string', false, 'Destination ids or slugs, comma-separated. The package must go to **any** of them — each including the places below it. E.g. kerala.'),
      f('minPrice', 'number', false, 'Lowest price per person in ₹ (the price shown, sale and festival prices included).'), f('maxPrice', 'number', false, 'Highest price per person in ₹.'),
      f('minDays', 'integer', false, 'Shortest duration in days.'), f('maxDays', 'integer', false, 'Longest duration in days.'), f('minNights', 'integer', false, 'Fewest nights.'), f('maxNights', 'integer', false, 'Most nights.'),
      f('hotelRating', 'string', false, 'Hotel category rating, comma-separated: 3 or "3 Star" (any of them). E.g. 3,4.'),
      f('hotelCategory', 'string', false, 'Personal packages: Budget | Standard | Deluxe | Luxury, comma-separated (any).'),
      f('tripType', 'string', false, 'Personal packages: Family | Honeymoon | Friends | Solo | Corporate, comma-separated (any).'),
      f('trainIncluded', 'boolean', false, 'true = train tickets included, false = not included.'), f('flightIncluded', 'boolean', false, 'true = flight tickets included, false = not included.'),
      f('onSale', 'boolean', false, 'true = only packages on sale / with an offer now.'), f('minRating', 'number', false, 'Lowest average guest rating (1–5).'),
      f('sort', 'string', false, 'featured | price:asc | price:desc | duration:asc | duration:desc | rating:desc | newest | name:asc'),
      f('q', 'string', false, 'Search.'), f('featured', 'boolean', false, 'true = featured only.'), f('page', 'integer', false, 'Page.'), f('pageSize', 'integer', false, 'Per page (default 20).')] },
  { id: 'store.offers', section: 'store', method: 'GET', path: '/offers', title: 'Festival prices & sale offers (current and upcoming)', access: 'public',
    description: 'Two kinds of rule. `kind: "festival"`: the price change (`change` { mode, value }) for travel dates `travelFrom`–`travelTo`, on `weekdays` (empty = every day). `kind: "offer"`: a time-limited sale `saleFrom`–`saleTo` with its time slots (`slots[]`: from, to, mode, value, label, personsLeft) and `minPersons`. `packages` / `packageTypes` null = every package.' },
  { id: 'store.package', section: 'store', method: 'GET', path: '/packages/:type/:idOrSlug', title: 'One package with prices, tiers and travel dates', access: 'public', lookup: 'id or slug',
    description: 'Filled only when they apply (otherwise `null` / `[]`): `rating` { average, count }, `activeSale` { price, startDate, endDate }, `percentageOfSales` (e.g. 20) and `salesPriceSplit` { price, tax, total, taxRate } while `onSale` is true, `sales[]` (status running | upcoming | ended), `festival` { id, name, badge }, `offer` { id, name, badge, key, endsAt, minPersons, maxPersons } with `beforeOffer`, `variants[]` (price tiers). Group packages have `fixedDates[]` and `fromDate`; personal packages have `travelDate.earliest` instead.',
    params: [f('type', 'string', true, 'group-package | personal-package', 'group-package'), f('idOrSlug', 'string', true, 'Package id (12) or slug (kerala-backwaters).', 'kerala-backwaters')],
    errors: [E.notFound] },
  { id: 'store.package.bySlug', section: 'store', method: 'GET', path: '/packages/by-slug/:slug', title: 'One package by slug (any package type)', access: 'public', lookup: 'slug',
    description: 'For website addresses that carry only the slug (e.g. /tour/kerala-backwaters): looks in every package type. Same answer as /packages/:type/:idOrSlug.',
    params: [f('slug', 'string', true, 'Package slug.', 'kerala-backwaters')],
    errors: [E.notFound] },
  { id: 'store.package.reviews', section: 'store', method: 'GET', path: '/packages/:type/:idOrSlug/reviews', title: 'Approved reviews of a package', access: 'public', lookup: 'id or slug',
    params: [f('type', 'string', true, 'Package type.', 'group-package'), f('idOrSlug', 'string', true, 'Package id or slug.', 'kerala-backwaters')], query: [f('page', 'integer', false, 'Page.'), f('perPage', 'integer', false, 'Per page.'), f('sort', 'string', false, 'newest | highest | lowest')],
    errors: [E.notFound] },
  { id: 'store.waitlist', section: 'store', method: 'POST', path: '/waitlist', title: 'Join the waitlist for a sold-out travel date', access: 'public', status: 201,
    body: [f('type', 'string', true, 'Package type.'), f('id', 'integer', true, 'Package id.'), f('travelDate', 'string', true, 'YYYY-MM-DD.'), f('persons', 'integer', true, 'Number of travellers.'), f('name', 'string', true, 'Name.'), f('phone', 'string', true, 'Phone.'), f('email', 'string', false, 'Email.'), f('source', 'string', false, 'website | app')],
    response: { data: { id: 21, status: 'waiting', message: 'You are on the waitlist. We will contact you as soon as seats free up.' } }, errors: [E.validation, [409, 'The date is not sold out — book it now.']] },
  // Cart
  { id: 'store.cart.create', section: 'store', method: 'POST', path: '/cart', title: 'Create a cart (or continue one)', access: 'public', headers: [CART_TOKEN], status: 201,
    description: 'Returns the cart and a `Cart-Token` response header. Send that token as the `Cart-Token` request header (or ?cart_token=) on every cart / checkout call.' },
  { id: 'store.cart.view', section: 'store', method: 'GET', path: '/cart', title: 'View the cart', access: 'public', headers: [CART_TOKEN], errors: [E.notFound] },
  { id: 'store.cart.clear', section: 'store', method: 'DELETE', path: '/cart', title: 'Empty the cart', access: 'public', headers: [CART_TOKEN], errors: [E.notFound] },
  { id: 'store.cart.add', section: 'store', method: 'POST', path: '/cart/items', title: 'Add a package to the cart', access: 'public', headers: [CART_TOKEN],
    body: [f('type', 'string', true, 'group-package | personal-package'), f('id', 'integer', true, 'Package id.'), f('travelDate', 'string', true, 'YYYY-MM-DD (one of the package’s departures for group packages).'), f('quantity', 'integer', false, 'Travellers (default 1; package min / max apply).'), f('variant', 'string', false, 'Price tier key, e.g. deluxe (default tier when empty).')],
    errors: [E.validation, [409, 'Not enough seats / booking closed for that date.']] },
  { id: 'store.cart.update', section: 'store', method: 'PATCH', path: '/cart/items/:key', title: 'Change a cart line', access: 'public', headers: [CART_TOKEN],
    params: [f('key', 'string', true, 'Line key from the cart.')], body: [f('quantity', 'integer', false, 'New traveller count.'), f('travelDate', 'string', false, 'New date.'), f('variant', 'string', false, 'New tier.')], errors: [E.validation, E.notFound] },
  { id: 'store.cart.remove', section: 'store', method: 'DELETE', path: '/cart/items/:key', title: 'Remove a cart line', access: 'public', headers: [CART_TOKEN], params: [f('key', 'string', true, 'Line key.')], errors: [E.notFound] },
  { id: 'store.cart.coupon.add', section: 'store', method: 'POST', path: '/cart/coupons', title: 'Apply a coupon', access: 'public', headers: [CART_TOKEN],
    body: [f('code', 'string', true, 'Coupon code.', 'WELCOME10')], errors: [E.validation] },
  { id: 'store.cart.coupon.remove', section: 'store', method: 'DELETE', path: '/cart/coupons/:code', title: 'Remove a coupon', access: 'public', headers: [CART_TOKEN], params: [f('code', 'string', true, 'Coupon code.')] },
  // Checkout & orders
  { id: 'store.checkout', idempotent: true, section: 'store', method: 'POST', path: '/checkout', title: 'Place the order', access: 'public', headers: [CART_TOKEN], limiter: 'auth', status: 201,
    description: 'Creates the order from the cart. `data.payment` depends on the method — **razorpay**: the Checkout options (`keyId`, `razorpayOrderId`, `amount` in paise …) to open on the website / app, then call POST /payments/razorpay/verify; **bacs / pay_at_office**: `instructions` to show (also `order.paymentInstructions`). With an installment plan only the first part is due now: `order.payments` has the plan and `payments.next` { label, dueDate, amount } the next one (null when nothing is left).',
    body: [...BILLING,
      f('travellers', 'array', false, '[{ name, age, gender }] — required when the store asks for traveller names.'),
      f('paymentMethod', 'string', true, 'One of GET /store → paymentMethods: razorpay, bacs (bank transfer) or pay_at_office (not needed when the wallet covers everything).'),
      f('payInFull', 'boolean', false, 'Pay everything now instead of the installment plan.'),
      f('wallet', 'object', false, '{ key, amount | "max" } — pay part or all from the wallet.'),
      f('referralCode', 'string', false, 'Refer-a-friend code.'), f('agentCode', 'string', false, 'Travel agent code.'),
      f('customerNote', 'string', false, 'Note for the team (≤ 2000).'), f('acceptTerms', 'boolean', false, 'Required when the store has a terms page.')],
    response: { data: { order: ORDER_EXAMPLE, payment: { method: 'razorpay', required: true, provider: 'razorpay', keyId: 'rzp_live_…', razorpayOrderId: 'order_N…', amount: 1050000, currency: 'INR', name: 'Trip Quickly', description: 'Order TQ-1042', prefill: { name: 'Ravi Kumar', email: 'ravi@example.com', contact: '+919876543210' }, verifyUrl: '/api/store/payments/razorpay/verify' } } },
    errors: [[400, 'The cart is empty.'], E.validation, E.rate] },
  { id: 'store.razorpay.verify', idempotent: true, section: 'store', method: 'POST', path: '/payments/razorpay/verify', title: 'Confirm a Razorpay payment (orders)', access: 'public', limiter: 'auth',
    body: [f('orderKey', 'string', false, 'Order key (recommended).'), f('razorpay_order_id', 'string', true, 'From Razorpay Checkout.'), f('razorpay_payment_id', 'string', true, 'From Razorpay Checkout.'), f('razorpay_signature', 'string', true, 'From Razorpay Checkout.')],
    response: { data: ORDER_EXAMPLE }, errors: [[400, 'Payment could not be verified.'], E.notFound, E.rate] },
  { id: 'store.order', section: 'store', method: 'GET', path: '/orders/:key', title: 'Order page (thank-you / my booking)', access: 'public',
    lookup: 'secret key',
    params: [f('key', 'string', true, 'The secret order key (wc_order_…). Orders are never looked up by id or number here — the key proves it is the customer’s own order.', undefined)], errors: [E.notFound] },
  { id: 'store.order.invoice', section: 'store', method: 'GET', path: '/orders/:key/invoice', title: 'Invoice (PDF) of the order', access: 'public', lookup: 'secret key', produces: 'application/pdf',
    description: 'Tax invoice of a package booking: items, GST (CGST + SGST or IGST), TCS, installment schedule, payments with receipt numbers, refunds and the balance. Also in the order: `invoice.url`. Answers a PDF file (Content-Type: application/pdf, Content-Disposition: attachment) — not JSON. Add ?inline=1 to open it in the browser / in-app viewer. The invoice number (INV/2026-27/0001) is given the first time and never changes; the PDF always shows the latest payments, installments and refunds.',
    params: [f('key', 'string', true, 'Order key.')], query: [f('inline', 'string', false, '1 = open in the browser instead of downloading.')], response: null,
    errors: [E.notFound, [403, 'Customers cannot download invoices of this section (WooCommerce → <section> → Invoices → Settings).'], [409, 'An invoice is available once the booking is confirmed.']] },
  { id: 'store.order.pay', idempotent: true, section: 'store', method: 'POST', path: '/orders/:key/pay', title: 'Pay the next installment (or everything) online', access: 'public', limiter: 'auth',
    params: [f('key', 'string', true, 'Order key.')], body: [f('which', 'string', false, 'due (default) | full')], response: { data: { payment: { provider: 'razorpay', keyId: 'rzp_live_…', razorpayOrderId: 'order_N…', amount: 3150000, currency: 'INR', name: 'Trip Quickly', description: 'Booking TQ-1042', prefill: { name: 'Ravi Kumar', email: 'ravi@example.com', contact: '+919876543210' }, verifyUrl: '/api/store/payments/razorpay/verify' }, order: ORDER_EXAMPLE } }, errors: [E.notFound, [409, 'This order is paid in one payment.'], E.rate] },
  { id: 'store.order.cancellation', section: 'store', method: 'GET', path: '/orders/:key/cancellation', title: 'What cancelling now would cost', access: 'public',
    params: [f('key', 'string', true, 'Order key.')], errors: [E.notFound] },
  { id: 'store.order.cancel', section: 'store', method: 'POST', path: '/orders/:key/cancel', title: 'Cancel the order (refund to the wallet)', notes: 'After cancelling, `order.cancellation` is the record of it: { by, at, days, percent, paid, charge, refund, refundTo, reason }.', access: 'public', limiter: 'auth',
    description: "Without `confirm: true` it changes nothing and answers `{ \"data\": { \"preview\": { … same as **What cancelling now would cost** }, \"message\": \"Send { \\\"confirm\\\": true } to cancel.\" } }`.", params: [f('key', 'string', true, 'Order key.')], body: [f('confirm', 'boolean', true, 'true to cancel.'), f('reason', 'string', false, 'Reason.')],
    response: { data: { cancellation: PACKAGE_CANCELLATION, order: { ...ORDER_EXAMPLE, status: 'cancelled', statusLabel: 'Cancelled' } } }, errors: [E.notFound, E.conflict, E.rate] },
  { id: 'store.order.review', section: 'store', method: 'POST', path: '/orders/:key/reviews', title: 'Review a package of the order (after the trip)', access: 'public', status: 201,
    params: [f('key', 'string', true, 'Order key.')], body: [f('type', 'string', true, 'Package type.'), f('id', 'integer', true, 'Package id.'), f('rating', 'integer', true, '1–5.'), f('ratings', 'object', false, '{ itinerary, guide, stay, transport, value } each 1–5.'), f('title', 'string', false, 'Title.'), f('body', 'string', true, 'Review text.'), f('tripType', 'string', false, 'family | couple | solo | business | friends'), f('name', 'string', false, 'Shown name.')],
    response: { data: { id: 31, status: 'pending', message: 'Thank you! Your review will appear after a quick check.' } }, errors: [E.validation, E.notFound, E.conflict] },
  // Wallet
  { id: 'store.wallet', section: 'store', method: 'GET', path: '/wallet/:key', title: 'Wallet balance and statement', access: 'public',
    params: [f('key', 'string', true, 'Private wallet key (from the order / booking).')], errors: [E.notFound] },
  { id: 'store.wallet.withdraw', section: 'store', method: 'POST', path: '/wallet/:key/withdrawals', title: 'Ask to withdraw wallet money', access: 'public', limiter: 'auth', status: 201,
    params: [f('key', 'string', true, 'Wallet key.')], body: [f('amount', 'number', true, 'Amount (₹).'), f('method', 'string', true, 'upi | bank'), f('upiId', 'string', false, 'For UPI.'), f('accountName / accountNumber / ifsc / bankName', 'string', false, 'For bank transfer.'), f('note', 'string', false, 'Note.')],
    response: { data: { id: 5, status: 'pending', amount: 2500, wallet: WALLET_EXAMPLE } }, errors: [E.validation, E.notFound, E.rate] },
];

// ── Hotels ────────────────────────────────────────────────────────────────────
const ROOMS = f('rooms', 'array', true, '[{ roomTypeId, ratePlanId, adults, children, childAges: [4, 9] }] — one object per room. roomTypeId = rooms[].id and ratePlanId = rooms[].offers[].ratePlanId of **Hotel details** (without ratePlanId the room’s first active rate is used).');
const hotels = [
  { id: 'hotels.meta', section: 'hotels', method: 'GET', path: '/meta', title: 'Filters: categories, locations, amenities, meal plans…', access: 'public',
    description: 'Hotels and Homestays & Villas have their own categories and locations; each one has propertyType (hotel | homestay-villa). Both are trees: `parentId` points one level up and `level` is 1 at the top (locations also have `depth`, which starts at 0, and `path`). `level=1` answers only the main categories and countries. Use their ids / slugs with the search of the same type — a category or location also matches everything below it.',
    query: [f('propertyType', 'string', false, 'hotel | homestay-villa — only the categories and locations of that type. Empty = both.'),
      f('level', 'integer', false, 'Only the categories and locations of this level: 1 = main categories and countries, 2 = one level below (sub-categories, states) … Several: 1,2. Empty = the whole tree.')],
    errors: [[400, 'level is not a number from 1.']] },
  { id: 'hotels.search', section: 'hotels', method: 'GET', path: '/', title: 'Search hotels and homestays / villas (with prices for dates)', access: 'public',
    description: 'Each result has `fromPrice`. **Without dates:** the lowest base rate per night, as entered — check `taxesIncluded`: false = GST comes on top (`perNightSplit` shows it). **With `checkIn` + `checkOut`:** the cheapest real stay (`roomType`, `ratePlan`) for the party — `total` and `perNight` **include GST** (`taxesIncluded: true`) and follow weekend, festival and offer prices; sold-out properties are left out. To show one kind of price everywhere use `perNightSplit` { price, tax, total }. `minPrice` / `maxPrice` compare `perNight`. **On sale:** while a time offer is live for any of its rooms, `onSale` is true and `activeSale` (with the room and rate), `sales[]`, `percentageOfSales` and `salesPriceSplit` (per room-night) are filled, like on packages.',
    query: [f('propertyType', 'string', false, 'hotel | homestay-villa — only Hotels or only Homestays & Villas. Comma-separated for both. Empty = both.'), f('minPrice / maxPrice', 'number', false, 'Price per night in ₹ (needs checkIn / checkOut for live prices).'), f('q', 'string', false, 'Name / city / state.'), f('city', 'string', false, 'City.'), f('location', 'string', false, 'Location id or slug (includes sub-locations).'), f('destination', 'string', false, 'Destination ids or slugs, comma-separated (any): properties whose location — or a location above it — is linked to that destination or one below it. E.g. kerala.'), f('minRating', 'number', false, 'Lowest average guest rating (1–5).'), f('category', 'string', false, 'Category slugs / ids, comma-separated. The property must be in every listed category — each including its sub-categories.'), f('stars', 'string', false, 'Comma list 1–5.'), f('amenities', 'string', false, 'Comma list.'), f('featured', 'boolean', false, 'Featured only.'), f('checkIn / checkOut', 'string', false, 'YYYY-MM-DD — prices and only hotels with rooms.'), f('adults', 'integer', false, 'Default 2.'), f('children', 'integer', false, 'Default 0.'), f('rooms', 'integer', false, '1–10.'), f('sort / page / pageSize', 'string', false, 'sort: price:asc (cheapest first) | price:desc | rating:desc | stars:desc | name:asc (the older price / -price / rating / stars work too); page; pageSize (max 50)')] },
  { id: 'hotels.quote', section: 'hotels', method: 'POST', path: '/quote', title: 'Price a stay before booking', access: 'public',
    body: [f('hotelId', 'integer', true, 'Hotel id.'), f('checkIn', 'string', true, 'YYYY-MM-DD.'), f('checkOut', 'string', true, 'YYYY-MM-DD.'), ROOMS, f('coupon', 'string', false, 'Coupon code.'), f('extras', 'array', false, 'Stay packages: [{ key, qty }].'), f('payMode', 'string', false, 'How the guest pays: online (all now) | part (part now, rest later) | hotel (at the property). Only modes allowed by the rate plans and the section’s settings; /quote → paymentMethods / payModes shows them. Default: the first allowed.')],
    description: 'Totals add up: subtotal − discount + taxes = total. With “Prices include GST” on, subtotal, discount, rooms and stay packages (`amountBeforeTax`) are given before GST; `subtotalInclTax` / `discountInclTax` keep the prices as shown.' },
  { id: 'hotels.book', idempotent: true, section: 'hotels', method: 'POST', path: '/bookings', title: 'Book a hotel or homestay / villa', access: 'public', status: 201,
    description: 'Same body as /quote plus the guest. The booking number uses the prefix of the property’s section (Hotels or Homestays & Villas settings), and that section’s payment modes, taxes, coupons and cancellation policy apply.',
    body: [f('hotelId', 'integer', true, 'Hotel id.'), f('checkIn', 'string', true, 'YYYY-MM-DD.'), f('checkOut', 'string', true, 'YYYY-MM-DD.'), ROOMS,
      f('customer.name', 'string', true, 'Guest name.'), f('customer.phone', 'string', true, 'Phone.'), f('customer.email', 'string', false, 'Email (confirmation is emailed).'), f('customer.whatsappSame / customer.whatsapp', 'boolean/string', false, 'WhatsApp.'),
      f('guests', 'array', false, '[{ name, age }].'), f('specialRequests', 'string', false, 'Requests.'), f('arrivalTime', 'string', false, '24-hour time, e.g. 15:30.'),
      f('paymentMethod', 'string', true, 'One id from /quote → paymentMethods: razorpay (pay now) or pay_at_hotel (when nothing is due now).'), f('payMode', 'string', false, 'How the guest pays: online (all now) | part (part now, rest later) | hotel (at the property). Only modes allowed by the rate plans and the section’s settings; /quote → paymentMethods / payModes shows them. Default: the first allowed.'), f('coupon', 'string', false, 'Coupon.'), f('extras', 'array', false, 'Stay packages [{ key, qty }].'), f('wallet', 'object', false, '{ key, amount } to pay from the wallet.'), f('referralCode / agentCode', 'string', false, 'Codes.'), f('source', 'string', false, 'website (default) | app')],
    response: { data: { booking: BOOKING_EXAMPLE, payment: { method: 'razorpay', required: true, amount: 2205, razorpay: { keyId: 'rzp_live_…', orderId: 'order_N…', amount: 220500, currency: 'INR', name: 'Trip Quickly', description: 'Pine View Resort · HB-1012', prefill: { name: 'Ravi Kumar', email: 'ravi@example.com', contact: '+919876543210' } } } } }, errors: [E.validation, [409, 'Rooms are no longer available.']] },
  { id: 'hotels.booking', section: 'hotels', method: 'GET', path: '/bookings/:key', title: 'Booking page', access: 'public',
    params: [f('key', 'string', true, 'Secret booking key (hb_…).')], errors: [E.notFound] },
  { id: 'hotels.booking.verify', idempotent: true, section: 'hotels', method: 'POST', path: '/bookings/:key/razorpay/verify', title: 'Confirm a Razorpay payment (hotel booking)', access: 'public',
    params: [f('key', 'string', true, 'Booking key.')], body: [f('razorpay_order_id', 'string', true, 'From Razorpay.'), f('razorpay_payment_id', 'string', true, 'From Razorpay.'), f('razorpay_signature', 'string', true, 'From Razorpay.')], response: { data: { ...BOOKING_EXAMPLE, paymentStatus: 'paid' } }, errors: [[400, 'Payment could not be verified.'], E.notFound] },
  { id: 'hotels.booking.invoice', section: 'hotels', method: 'GET', path: '/bookings/:key/invoice', title: 'Invoice (PDF) of the booking', access: 'public', produces: 'application/pdf',
    description: 'Rooms × nights, stay packages, GST per slab, payments, refunds and the balance. Also in the booking: `invoice.url`. Answers a PDF file (Content-Type: application/pdf, Content-Disposition: attachment) — not JSON. Add ?inline=1 to open it in the browser / in-app viewer. The invoice number (INV/2026-27/0001) is given the first time and never changes; the PDF always shows the latest payments, installments and refunds.',
    params: [f('key', 'string', true, 'Booking key.')], query: [f('inline', 'string', false, '1 = open in the browser instead of downloading.')], response: null,
    errors: [E.notFound, [403, 'Customers cannot download invoices.'], [409, 'An invoice is available once the booking is confirmed.']] },
  { id: 'hotels.booking.pay', idempotent: true, section: 'hotels', method: 'POST', path: '/bookings/:key/pay', title: 'Pay the rest of the booking online (later)', access: 'public', limiter: 'auth',
    description: 'Pay-at-the-hotel and part-paid bookings can pay what is still due online at any time before check-out: the answer holds the Razorpay Checkout options; then call POST /bookings/:key/razorpay/verify. The booking shows `payOnline.canPay` and `payOnline.balance`. Switch: Hotel settings → Guests can pay the rest online later.',
    params: [f('key', 'string', true, 'Booking key.')], body: [f('amount', 'number', false, 'Part of the balance in ₹ (min 1). Default: everything still due.', 4410)],
    response: { data: { payment: HOTEL_PAYMENT, booking: BOOKING_EXAMPLE } },
    errors: [E.notFound, E.validation, [400, 'Online payment is not set up / switched off.'], [409, 'Nothing is due, or the booking cannot be paid now.'], E.rate] },
  { id: 'hotels.booking.cancel', section: 'hotels', method: 'POST', path: '/bookings/:key/cancel', title: 'Cancel a booking', access: 'public',
    description: "Without `confirm: true` it changes nothing and answers `{ \"data\": { \"preview\": { … canCancel, fee, refund and the policy }, \"message\": \"Send { \\\"confirm\\\": true } to cancel.\" } }`. A booking that can no longer be cancelled online answers 409 in both cases.", params: [f('key', 'string', true, 'Booking key.')], body: [f('confirm', 'boolean', true, 'true to cancel.'), f('reason', 'string', false, 'Reason.')],
    response: { data: { ...BOOKING_EXAMPLE, status: 'cancelled', statusLabel: 'Cancelled' } }, errors: [E.notFound, [409, 'Can no longer be cancelled online.']] },
  { id: 'hotels.booking.review', section: 'hotels', method: 'POST', path: '/bookings/:key/review', title: 'Review the stay', access: 'public', status: 201,
    params: [f('key', 'string', true, 'Booking key.')], body: [f('rating', 'integer', true, '1–5.'), f('ratings', 'object', false, '{ rooms, service, cleanliness, location, value } 1–5.'), f('title', 'string', false, 'Title.'), f('body', 'string', true, 'Text.'), f('tripType', 'string', false, 'Trip type.'), f('name', 'string', false, 'Shown name.')],
    response: { data: { id: 40, status: 'pending', message: 'Thank you! Your review will appear after a quick check.' } }, errors: [E.validation, E.notFound, E.conflict] },
  { id: 'hotels.waitlist', section: 'hotels', method: 'POST', path: '/waitlist', title: 'Waitlist for a sold-out room', access: 'public', status: 201,
    body: [f('roomTypeId', 'integer', true, 'Room type.'), f('checkIn / checkOut', 'string', true, 'YYYY-MM-DD.'), f('rooms', 'integer', true, 'Rooms wanted.'), f('name', 'string', true, 'Name.'), f('phone', 'string', true, 'Phone.'), f('email', 'string', false, 'Email.'), f('source', 'string', false, 'website (default) | app.')],
    response: { data: { id: 22, status: 'waiting', message: 'You are on the waitlist. We will contact you as soon as a room frees up.' } }, errors: [E.validation, [409, 'The room is not sold out for these dates — book it now.']] },
  { id: 'hotels.detail', section: 'hotels', method: 'GET', path: '/:idOrSlug', title: 'Hotel or homestay / villa details with rooms and prices', lookup: 'id or slug', access: 'public',
    description: 'Works for both kinds (see propertyType). `details` is the content entry: a hotel has `hotel_location` and Hotel Categories; a homestay / villa has `homestay_location` and Homestays & Villas Categories. `rooms[].offers[]` are the rate plans (`ratePlanId`, meal plan, `acType`, `payment` = full | deposit | at_hotel). **Without dates** an offer has only `fromPerNight` and `dates` is null. **With `checkIn` + `checkOut`** (shown in the example) it also has `available` (and `reasons` when not), `total`, `totalSplit`, `perNight`, `perNightSplit`, `taxes`, `payNow`, `savings`, `festival`, `offer`, `cancellationPolicy` and `freeCancellationUntil`.',
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], query: [f('checkIn / checkOut', 'string', false, 'Dates for prices and rooms left.'), f('adults / children / rooms', 'integer', false, 'Party.')],
    errors: [E.notFound] },
  { id: 'hotels.availability', section: 'hotels', method: 'GET', path: '/:idOrSlug/availability', lookup: 'id or slug', title: 'Rooms left for dates', access: 'public',
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], query: [f('checkIn', 'string', true, 'YYYY-MM-DD.'), f('checkOut', 'string', true, 'YYYY-MM-DD.'), f('adults / children / rooms', 'integer', false, 'Party — offers and prices are worked out for it.')],
    errors: [E.validation, E.notFound] },
  { id: 'hotels.offers', section: 'hotels', method: 'GET', path: '/:idOrSlug/offers', lookup: 'id or slug', title: 'Festival prices and sale offers of a hotel', access: 'public',
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], errors: [E.notFound] },
  { id: 'hotels.reviews', section: 'hotels', method: 'GET', path: '/:idOrSlug/reviews', lookup: 'id or slug', title: 'Approved reviews of a hotel', access: 'public',
    params: [f('idOrSlug', 'string', true, 'Hotel id (3) or slug (pine-view-resort).', 'pine-view-resort')], query: [f('page', 'integer', false, 'Page.'), f('perPage', 'integer', false, 'Per page (default 20).'), f('sort', 'string', false, 'newest | highest | lowest')],
    errors: [E.notFound] },
];

// ── Referrals, agents, contact ────────────────────────────────────────────────
const referrals = [
  { id: 'referrals.program', section: 'referrals', method: 'GET', path: '/program', title: 'Programme rules', access: 'public' },
  { id: 'referrals.validate', section: 'referrals', method: 'POST', path: '/validate', title: 'Check a code before checkout', access: 'public', limiter: 'auth',
    body: [f('code', 'string', true, 'Referral code.'), f('email', 'string', false, 'Buyer email (self-referral check).'), f('phone', 'string', false, 'Buyer phone.')], errors: [E.validation, E.rate] },
  { id: 'referrals.apply', section: 'referrals', method: 'POST', path: '/apply', title: 'Use a code (e.g. at sign-up)', access: 'public', limiter: 'auth', status: 201,
    description: 'At checkout simply send `referralCode` with the checkout / hotel booking instead.',
    body: [f('code', 'string', true, 'Code.'), f('email / phone', 'string', true, 'At least one.'), f('name', 'string', false, 'Name.'), f('walletKey', 'string', false, 'Existing wallet key of the new customer.')], response: { data: { status: 'pending', label: 'Waiting for the first trip', code: 'RAVI500', expiresAt: '2027-05-28' } }, errors: [E.validation, E.rate] },
  { id: 'referrals.me', section: 'referrals', method: 'GET', path: '/me/:walletKey', title: 'My code, share link and rewards', access: 'public',
    params: [f('walletKey', 'string', true, 'The customer’s private wallet key.')], errors: [E.notFound] },
];
const agents = [
  { id: 'agents.apply', section: 'agents', method: 'POST', path: '/apply', title: 'Apply to become an agent', access: 'public', limiter: 'auth', status: 201,
    body: [f('name', 'string', true, 'Name.'), f('email', 'string', true, 'Email.'), f('phone', 'string', true, 'Phone.'), f('company / city / state / gstin / pan / message', 'string', false, 'Details.')], response: { data: { status: 'pending', message: 'Thank you — our team will review your application and email you.' } }, errors: [E.validation, E.rate] },
  { id: 'agents.code', section: 'agents', method: 'GET', path: '/code/:code', title: 'Check an agent code', access: 'public',
    params: [f('code', 'string', true, 'Agent code — send it as `agentCode` with checkout / hotel booking.')], errors: [E.notFound] },
];
const contact = [
  { id: 'contact.form', section: 'contact', method: 'GET', path: '/', title: 'Contact form settings', access: 'public' },
  { id: 'contact.send', section: 'contact', method: 'POST', path: '/', title: 'Send a message', access: 'public', status: 201,
    body: [f('name', 'string', true, 'Name.'), f('email', 'string', false, 'Email (email or phone required by default).'), f('phone_no', 'string', false, 'Phone.'), f('place', 'string', false, 'City / place.'), f('message', 'string', true, 'Message.'), f('website', 'string', false, 'Honeypot — keep it empty and hidden.'), f('source', 'string', false, 'Page the form was on.')],
    description: 'The same message from the same person within a day is not saved twice: it answers **200** (not 201) with the first `reference` and `duplicate: true`.',
    response: { data: { reference: 'CQ-000123', message: 'Thank you! We will get back to you soon.' } }, errors: [E.validation, [429, 'Too many messages from this network.']] },
];

// ── Staff (back office) ───────────────────────────────────────────────────────


export const ENDPOINTS = [...customer, ...core, ...content, ...store, ...hotels, ...referrals, ...agents, ...contact];
// Real answers captured from a running server (examples.js) are the documented responses wherever there is one.
for (const e of ENDPOINTS) if (EXAMPLES[e.id]) e.response = EXAMPLES[e.id];

/**
 * Every read (GET) endpoint is also served as POST with a JSON body — the documented way (2026-11-29). The address
 * holds no ids / keys / filters: path values and query parameters go in the body, e.g.
 *   GET  /store/orders/:key            →  POST /store/orders/get { "key": "wc_order_…" }
 *   GET  /hotels?city=Munnar&page=2    →  POST /hotels/search { "city": "Munnar", "page": 2 }
 * GET keeps working for older apps (same switch, same answer). Paths are relative to the section (like `path`).
 * `:plural` / `:singular` (content types) stay in the address.
 */
export const POST_ALIASES = {
  'customer.config': '/auth/config/get', 'customer.me': '/me/get',
  'customer.me.packages': '/me/package-bookings/list', 'customer.me.package': '/me/package-bookings/get', 'customer.me.package.cancellation': '/me/package-bookings/cancellation', 'customer.me.package.invoice': '/me/package-bookings/invoice',
  'customer.me.hotels': '/me/hotel-bookings/list', 'customer.me.hotel': '/me/hotel-bookings/get', 'customer.me.hotel.cancellation': '/me/hotel-bookings/cancellation', 'customer.me.hotel.invoice': '/me/hotel-bookings/invoice',
  'customer.me.payments': '/me/payments/list', 'customer.me.wallet': '/me/wallet/get', 'customer.me.coupons': '/me/coupons/list', 'customer.me.referral': '/me/referral/get', 'customer.me.reviews': '/me/reviews/list', 'customer.me.waitlist': '/me/waitlist/list',
  'core.info': '/info/get', 'auth.rules': '/auth/password-rules/get', 'users.me': '/users/me/get', 'media.list': '/media/list', 'media.one': '/media/get',
  'content.find': '/:plural/list', 'content.findOne': '/:plural/get', 'content.single': '/:singular/get',
  'store.info': '/info/get', 'store.packages': '/packages/list', 'store.packages.meta': '/packages/meta/get', 'store.offers': '/offers/list', 'store.package': '/packages/get', 'store.package.bySlug': '/packages/get-by-slug', 'store.package.reviews': '/packages/reviews/list',
  'store.cart.view': '/cart/get', 'store.order': '/orders/get', 'store.order.invoice': '/orders/invoice', 'store.order.cancellation': '/orders/cancellation', 'store.wallet': '/wallet/get',
  'hotels.meta': '/meta/get', 'hotels.search': '/search', 'hotels.booking': '/bookings/get', 'hotels.booking.invoice': '/bookings/invoice', 'hotels.detail': '/get', 'hotels.availability': '/availability', 'hotels.offers': '/offers/list', 'hotels.reviews': '/reviews/list',
  'referrals.program': '/program/get', 'referrals.me': '/me/get', 'agents.code': '/code/check', 'contact.form': '/form/get',
};
for (const e of ENDPOINTS) if (e.method === 'GET' && POST_ALIASES[e.id]) e.postPath = POST_ALIASES[e.id];


export const sectionOf = (key) => SECTIONS.find((s) => s.key === key) || null;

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
