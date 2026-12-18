/**
 * /api/:version/customer/… — customer sign-in for the website / app.
 * Every call needs the API secret (x-api-secret) like the rest of the API; signed-in calls also send
 * `Authorization: Bearer <access token>`. Sign-in, code and password calls use the strict (auth) rate limit.
 */
import { apiHeaders } from '../../../middlewares/securityHeaders.js';
import { apiAuthenticate } from '../../../middlewares/apiAuth.js';
import { authLimiter, createLimiter } from '../../../config/security.js';
import { clientIp } from '../../../services/requestContext.js';
import { AuthError } from '../../../services/errors.js';

/** Signed-in customer required. */
export function requireCustomer(req, res, next) {
  if (req.apiAuth?.kind === 'customer' && req.customer) return next();
  throw new AuthError('Sign in first: send Authorization: Bearer <access token>.');
}

export function buildCustomerRoutes(router, ctx) {
  const auth = () => ctx.customerAuth;
  const meta = (req) => ({ ip: clientIp(req), ua: req.get('user-agent') || '' });
  // Runs a service call; adds Retry-After to 423 / 429 answers.
  const h = (fn) => async (req, res) => {
    try {
      const out = await fn(req);
      res.status(out.status || 200).json(out.meta ? { data: out.data, meta: out.meta } : { data: out.data });
    } catch (err) {
      if (err?.retryAfter) res.set('Retry-After', String(err.retryAfter));
      throw err;
    }
  };

  const data = (fn) => h(async (req) => ({ data: await fn(req) }));
  // PDF download (invoices): ?inline=1 opens it in the browser / app viewer instead of saving it.
  const pdf = (fn) => async (req, res) => {
    const out = await fn(req);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Length': String(out.pdf.length), 'Content-Disposition': `${['1', 'true'].includes(String(req.query.inline)) ? 'inline' : 'attachment'}; filename="${out.fileName}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(out.pdf);
  };
  router.use(apiHeaders);
  router.use(apiAuthenticate);

  router.get('/auth/config', h(async () => ({ data: await auth().publicConfig() })));
  router.post('/register', authLimiter, h((req) => auth().register(req.body || {}, meta(req))));
  router.post('/register/verify', authLimiter, h((req) => auth().verifyRegistration(req.body || {}, meta(req))));
  router.post('/login', authLimiter, h((req) => auth().login(req.body || {}, meta(req))));
  router.post('/login/otp', authLimiter, h((req) => auth().requestLoginOtp(req.body || {}, meta(req))));
  router.post('/login/verify', authLimiter, h((req) => auth().verifyLogin(req.body || {}, meta(req))));
  router.post('/otp/resend', authLimiter, h((req) => auth().resend(req.body || {}, meta(req))));
  router.post('/token/refresh', authLimiter, h((req) => auth().refresh(req.body || {}, meta(req))));
  router.post('/password/forgot', authLimiter, h((req) => auth().forgotPassword(req.body || {}, meta(req))));
  router.post('/password/reset', authLimiter, h((req) => auth().resetPassword(req.body || {}, meta(req))));
  // Links shared by staff (reset / set password) — for a website that hosts its own password page.
  router.post('/password/link/check', authLimiter, data((req) => ctx.customerStaff.checkLink((req.body || {}).token)));
  router.post('/password/link', authLimiter, data((req) => ctx.customerStaff.useLink((req.body || {}).token, req.body || {}, meta(req))));
  router.post('/logout', requireCustomer, h((req) => auth().logout(req.customer, req.apiAuth.sid, req.body || {})));

  // ── the signed-in customer (Phase 3) ──
  const acct = () => ctx.customerAccount;
  router.get('/me', requireCustomer, data((req) => auth().view(req.customer)));
  router.patch('/me', requireCustomer, data(async (req) => auth().view(await acct().updateProfile(req.customer, req.body || {}))));
  router.post('/me/password', authLimiter, requireCustomer, h((req) => auth().changePassword(req.customer, req.apiAuth.sid, req.body || {}, meta(req))));
  router.post('/me/phone', authLimiter, requireCustomer, h((req) => auth().requestPhoneChange(req.customer, req.body || {}, meta(req))));
  router.post('/me/phone/verify', authLimiter, requireCustomer, h((req) => auth().verifyPhoneChange(req.customer, req.body || {}, meta(req))));

  router.get('/me/package-bookings', requireCustomer, h(async (req) => { const r = await acct().packageBookings(req.customer, req.query); return { data: r.data, meta: r.meta }; }));
  router.get('/me/package-bookings/:ref', requireCustomer, data((req) => acct().packageBooking(req.customer, req.params.ref)));
  router.get('/me/package-bookings/:ref/invoice', requireCustomer, pdf((req) => acct().packageInvoice(req.customer, req.params.ref)));
  router.get('/me/package-bookings/:ref/cancellation', requireCustomer, data((req) => acct().packageCancellation(req.customer, req.params.ref)));
  router.post('/me/package-bookings/:ref/cancel', authLimiter, requireCustomer, h((req) => acct().cancelPackageBooking(req.customer, req.params.ref, req.body || {})));
  router.post('/me/package-bookings/:ref/pay', authLimiter, requireCustomer, h((req) => acct().payPackageBooking(req.customer, req.params.ref, req.body || {})));

  router.get('/me/hotel-bookings', requireCustomer, h(async (req) => { const r = await acct().hotelBookings(req.customer, req.query); return { data: r.data, meta: r.meta }; }));
  router.get('/me/hotel-bookings/:ref', requireCustomer, data((req) => acct().hotelBooking(req.customer, req.params.ref)));
  router.get('/me/hotel-bookings/:ref/invoice', requireCustomer, pdf((req) => acct().hotelInvoice(req.customer, req.params.ref)));
  router.post('/me/hotel-bookings/:ref/pay', authLimiter, requireCustomer, h((req) => acct().payHotelBooking(req.customer, req.params.ref, req.body || {})));
  router.get('/me/hotel-bookings/:ref/cancellation', requireCustomer, data((req) => acct().hotelCancellation(req.customer, req.params.ref)));
  router.post('/me/hotel-bookings/:ref/cancel', authLimiter, requireCustomer, h((req) => acct().cancelHotelBooking(req.customer, req.params.ref, req.body || {})));

  router.get('/me/payments', requireCustomer, h(async (req) => { const r = await acct().payments(req.customer, req.query); return { data: r.data, meta: r.meta }; }));
  router.get('/me/wallet', requireCustomer, data((req) => acct().wallet(req.customer)));
  router.get('/me/coupons', requireCustomer, h(async (req) => { const r = await acct().coupons(req.customer); return { data: r.data, meta: r.meta }; }));
  router.get('/me/referral', requireCustomer, data((req) => acct().referral(req.customer)));
  router.post('/me/referral/apply', authLimiter, requireCustomer, h((req) => acct().applyReferral(req.customer, req.body || {}, meta(req))));
  router.post('/me/wallet/withdrawals', authLimiter, requireCustomer, h((req) => acct().requestWithdrawal(req.customer, req.body || {})));
  router.get('/me/reviews', requireCustomer, h(async (req) => { const r = await acct().reviews(req.customer, req.query); return { data: r.data, meta: r.meta }; }));
  router.post('/me/package-bookings/:ref/review', authLimiter, requireCustomer, h((req) => acct().reviewPackageBooking(req.customer, req.params.ref, req.body || {})));
  router.post('/me/hotel-bookings/:ref/review', authLimiter, requireCustomer, h((req) => acct().reviewHotelBooking(req.customer, req.params.ref, req.body || {})));
  router.get('/me/waitlist', requireCustomer, data(async (req) => (await acct().waitlist(req.customer)).data));
  router.post('/me/waitlist', authLimiter, requireCustomer, h((req) => acct().joinWaitlist(req.customer, req.body || {})));
  router.post('/me/waitlist/:id/cancel', authLimiter, requireCustomer, h((req) => acct().leaveWaitlist(req.customer, req.params.id)));
  // Anyone (signed in or not): is this code usable? Signed in → also the "chosen customers" check.
  // Own limit (60 checks / 15 min per IP): enough for a checkout page, too slow to guess codes.
  const couponLimiter = createLimiter({ windowMs: 15 * 60_000, limit: 60, keyPrefix: 'coupon-check' });
  router.post('/coupons/validate', couponLimiter, data((req) => acct().validateCoupon(req.apiAuth?.kind === 'customer' ? req.customer : null, req.body || {})));
  return router;
}

export default buildCustomerRoutes;
