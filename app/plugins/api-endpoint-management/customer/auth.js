/**
 * Customer sign-in for the website / app. Two ways to sign in, the customer picks one:
 *   a) phone + password            → tokens at once
 *   b) phone + SMS code (OTP)      → login/otp sends the code, login/verify returns the tokens
 * Registration verifies the number with an SMS code when CUSTOMER_OTP_REQUIRED=true (always in Production:
 * config refuses to start otherwise).
 *
 *   register        { phone, password?, firstName?, lastName?, email? } → OTP challenge (or tokens when OTP is off).
 *                   Only the phone is required: without a password the customer signs in with an SMS code and can
 *                   set a password later (POST /me/password without currentPassword). passwordHash '' = no password.
 *   register/verify { phone, code }                                     → tokens; phone verified, linked to the store customer
 *   login           { phone, password }                                 → tokens (a never-verified number gets a register code);
 *                   with CUSTOMER_LOGIN_OTP_REQUIRED (always in UAT): the right password → an SMS code, login/verify → tokens
 *   login/otp       { phone }                                           → OTP challenge (same answer for unknown numbers)
 *   login/verify    { phone, code }                                     → tokens
 *   otp/resend      { phone, purpose }                                  → new code (cooldown, hourly limit)
 *   password/forgot { phone } → code · password/reset { phone, code, password } → all sessions signed out
 *   token/refresh   { refreshToken } → new pair (rotation; re-use of an old token revokes the sign-in)
 *   logout          (access token) { all? }
 *
 * Security: codes and refresh tokens are stored only as hashes; passwords with bcrypt; the same answer whether
 * or not a phone has an account (register with OTP, forgot password, wrong phone / password); account lock after
 * repeated wrong passwords; codes expire, have a try limit, a resend cooldown and an hourly limit per phone.
 * Tokens come only after the right password or a correct code; a new number never gets tokens before its code
 * when OTP is required.
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import { parsePhone } from '../../contact-form/validate.js';
import { hmac, safeEqual, sha256 } from '../../../services/crypto.js';
import { AuthError, HttpError, ValidationError } from '../../../services/errors.js';
import { maskPhone } from './sender.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PURPOSES = ['register', 'login', 'reset'];
const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** An HttpError that also carries Retry-After seconds. */
function retryError(status, message, seconds) {
  const e = new HttpError(status, message, { retryAfter: Math.max(1, Math.ceil(seconds)) });
  e.retryAfter = Math.max(1, Math.ceil(seconds));
  return e;
}

/**
 * @param {object} d
 *  models: { CustomerAccount, CustomerOtp, CustomerSession }, cfg() → config.customer, jwtSecret, isProd(),
 *  sender: { send }, passwords: passwordService, hooks, storeCustomer() → WcCustomer model | null, now() (tests)
 */
export function createCustomerAuth(d) {
  const { CustomerAccount, CustomerOtp, CustomerSession } = d.models;
  const now = () => (d.now ? d.now() : new Date());
  const cfg = () => d.cfg();
  // Development-only OTP bypass: both the setting AND the running environment must say so (UAT / Production never).
  const bypassActive = () => cfg().otpProvider === 'bypass' && cfg().otpBypass === true && d.appEnv?.() === 'development';
  const otpKey = () => cfg().otpSecret || hmac('customer-otp', d.jwtSecret); // dev fallback; UAT / Production must set CUSTOMER_OTP_SECRET
  const accessKey = () => hmac('customer-access-token', d.jwtSecret); // differs from the CMS user JWT key → tokens cannot be swapped
  let dummyHash = null; // compared when the phone has no account, so both cases take the same time

  const audit = (action, account, meta = {}, status = 'success') => Promise.resolve(d.hooks?.run?.('audit.event', {
    action, category: 'customer', status, user: null, entityType: 'customer-account', entityId: account?.id || null,
    entityLabel: account?.phoneE164 ? maskPhone(account.phoneE164) : meta.phone || null, meta,
  })).catch(() => {});

  // ── input ───────────────────────────────────────────────────────────────────
  function phoneOf(input, errors) {
    const p = parsePhone(input);
    if (!p) { errors.phone = 'Enter your mobile number.'; return null; }
    if (p.error) { errors.phone = p.error; return null; }
    return p;
  }
  function failIf(errors) { if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]); }
  async function checkPassword(password, errors, email = null, key = 'password') {
    const pw = String(password ?? '');
    if (!pw) { errors[key] = 'Enter a password.'; return; }
    const problems = await d.passwords.validate(pw, { user: email ? { email } : null, roleId: null });
    if (problems.length) errors[key] = problems.join(' ');
  }
  function codeOf(input, errors) {
    const c = String(input ?? '').replace(/\s/g, '');
    if (!new RegExp(`^\\d{${cfg().otpLength}}$`).test(c)) { errors.code = `Enter the ${cfg().otpLength}-digit code from the SMS.`; return null; }
    return c;
  }

  // ── OTP ─────────────────────────────────────────────────────────────────────
  const codeHash = (salt, phone, purpose, code) => hmac(`${salt}:${phone}:${purpose}:${code}`, otpKey());
  const challenge = (purpose, phoneE164, message) => ({
    otpRequired: true, purpose, phone: maskPhone(phoneE164), codeLength: cfg().otpLength,
    expiresIn: cfg().otpTtlSeconds, resendIn: cfg().otpResendSeconds, message,
  });

  /** Create and send a code. silent = there is nothing to send to (no account) — same answer, no SMS. */
  async function issueOtp(purpose, phoneE164, accountId, meta = {}, { silent = false } = {}) {
    const c = cfg(); const t = now();
    if (c.otpProvider === 'none') throw new HttpError(503, 'SMS codes are switched off on this server (CUSTOMER_OTP_PROVIDER=none).');
    const last = await CustomerOtp.findOne({ where: { phoneE164, purpose }, order: [['id', 'DESC']] });
    if (last && new Date(last.resendAfter) > t) {
      const s = (new Date(last.resendAfter) - t) / 1000;
      throw retryError(429, `Please wait ${Math.ceil(s)} seconds before asking for a new code.`, s);
    }
    const hourAgo = new Date(t.getTime() - 3600_000);
    const recent = await CustomerOtp.count({ where: { phoneE164, createdAt: { [Op.gte]: hourAgo } } });
    if (recent >= c.otpMaxPerHour) throw retryError(429, 'Too many codes for this number. Please try again in an hour.', 3600);
    // Only the newest code of a purpose works.
    await CustomerOtp.update({ expiresAt: t }, { where: { phoneE164, purpose, consumedAt: null, expiresAt: { [Op.gt]: t } } });
    const code = String(crypto.randomInt(0, 10 ** c.otpLength)).padStart(c.otpLength, '0');
    const salt = crypto.randomBytes(8).toString('hex');
    const row = await CustomerOtp.create({
      accountId: accountId || null, purpose, phoneE164, salt, codeHash: codeHash(salt, phoneE164, purpose, code),
      expiresAt: new Date(t.getTime() + c.otpTtlSeconds * 1000), resendAfter: new Date(t.getTime() + c.otpResendSeconds * 1000),
      attempts: 0, maxAttempts: c.otpMaxAttempts, consumedAt: null, provider: c.otpProvider, delivery: silent ? 'silent' : 'sent', ip: meta.ip || null,
    });
    if (silent) return row;
    const name = meta.name || (accountId ? (await CustomerAccount.findByPk(accountId, { attributes: ['id', 'firstName'], paranoid: false }))?.firstName : null);
    const r = await d.sender.send({ phoneE164, code, purpose, name });
    if (!r.ok) {
      await row.update({ delivery: 'failed', error: String(r.error || '').slice(0, 300), resendAfter: t });
      throw new HttpError(r.status === 422 ? 422 : 503, r.status === 422 ? r.error : 'The SMS code could not be sent. Please try again in a minute.');
    }
    await row.update({ delivery: r.delivery || 'sent', providerRef: r.ref || null });
    return row;
  }

  /** Check a code; uses it up when right. Wrong → attempts + 1. */
  async function useOtp(purpose, phoneE164, code) {
    const t = now();
    const otp = await CustomerOtp.findOne({ where: { phoneE164, purpose, consumedAt: null }, order: [['id', 'DESC']] });
    const expired = { code: 'The code is wrong or has expired. Ask for a new code.' };
    if (!otp || new Date(otp.expiresAt) <= t) throw new ValidationError(expired, expired.code);
    if (otp.attempts >= otp.maxAttempts) {
      await otp.update({ expiresAt: t });
      throw new ValidationError({ code: 'Too many wrong codes. Ask for a new code.' }, 'Too many wrong codes. Ask for a new code.');
    }
    const delivered = otp.delivery !== 'silent' && otp.delivery !== 'failed';
    // Bypass (Development only): a code was asked for and is still valid → any well-formed code is accepted.
    const right = delivered && (otp.delivery === 'bypass' ? bypassActive() : safeEqual(codeHash(otp.salt, phoneE164, purpose, code), otp.codeHash));
    if (!right) {
      await CustomerOtp.increment('attempts', { where: { id: otp.id } });
      const left = otp.maxAttempts - (otp.attempts + 1);
      if (left <= 0) await CustomerOtp.update({ expiresAt: t }, { where: { id: otp.id } });
      const msg = left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Ask for a new code.';
      throw new ValidationError({ code: msg }, msg);
    }
    const [n] = await CustomerOtp.update({ consumedAt: t }, { where: { id: otp.id, consumedAt: null } });
    if (!n) throw new ValidationError(expired, expired.code); // used by a parallel request
    return otp;
  }

  // ── tokens ──────────────────────────────────────────────────────────────────
  async function issueTokens(account, meta = {}, familyId = null) {
    const c = cfg(); const t = now();
    const sid = familyId || crypto.randomBytes(16).toString('hex');
    const refreshToken = `rt_${crypto.randomBytes(32).toString('base64url')}`;
    const refreshExpiresAt = new Date(t.getTime() + c.refreshTokenDays * 86400_000);
    await CustomerSession.create({ accountId: account.id, familyId: sid, refreshHash: sha256(refreshToken), expiresAt: refreshExpiresAt, usedAt: null, revokedAt: null, ip: meta.ip || null, userAgent: meta.ua ? String(meta.ua).slice(0, 200) : null });
    const expiresIn = c.accessTokenMinutes * 60;
    const accessToken = jwt.sign({ sub: String(account.id), typ: 'customer', sid, tv: account.tokenVersion || 0 }, accessKey(), { algorithm: 'HS256', expiresIn, issuer: 'trip-quickly', audience: 'customer' });
    return { tokenType: 'Bearer', accessToken, expiresIn, refreshToken, refreshExpiresAt: refreshExpiresAt.toISOString(), customer: view(account) };
  }

  const revokeFamily = (familyId, reason) => CustomerSession.update({ revokedAt: now(), revokedReason: reason }, { where: { familyId, revokedAt: null } });
  const revokeAll = (accountId, reason) => CustomerSession.update({ revokedAt: now(), revokedReason: reason }, { where: { accountId, revokedAt: null } });

  /** Access token → { account, sid } or null (expired, wrong key, signed out, password changed, blocked). */
  async function verifyAccessToken(token) {
    let p;
    try { p = jwt.verify(String(token), accessKey(), { algorithms: ['HS256'], issuer: 'trip-quickly', audience: 'customer' }); } catch { return null; }
    if (p.typ !== 'customer' || !p.sid) return null;
    const account = await CustomerAccount.findByPk(Number(p.sub));
    if (!account || account.status !== 'active' || (account.tokenVersion || 0) !== p.tv) return null;
    const live = await CustomerSession.findOne({ where: { familyId: p.sid, accountId: account.id, revokedAt: null, usedAt: null } });
    if (!live) return null;
    return { account, sid: p.sid };
  }

  // ── store customer link (orders, hotel bookings, wallet) — only for a verified phone ──
  async function linkStoreCustomer(account, { trust = false } = {}) {
    // A verified phone — or OTP switched off on this server (Development / UAT only: the number is trusted as typed).
    if (account.wcCustomerId || (!account.phoneVerifiedAt && !trust)) return account;
    const Wc = d.storeCustomer?.();
    if (!Wc) return account;
    let c = await Wc.findOne({ where: { phoneE164: account.phoneE164 }, order: [['id', 'ASC']] });
    if (!c) c = await Wc.create({ email: account.email || '', firstName: account.firstName, lastName: account.lastName || null, phone: account.phone, phoneE164: account.phoneE164, whatsappSame: true, source: 'account' });
    account.wcCustomerId = c.id;
    await account.save();
    return account;
  }

  function view(a) {
    return {
      id: a.id, phone: a.phone || a.phoneE164, firstName: a.firstName || '', lastName: a.lastName || '', email: a.email || null,
      status: a.status, phoneVerified: Boolean(a.phoneVerifiedAt), hasPassword: Boolean(a.passwordHash), linkedToStore: Boolean(a.wcCustomerId),
      createdAt: a.createdAt ? new Date(a.createdAt).toISOString() : null,
    };
  }

  async function compareOrDummy(account, password) {
    if (account?.passwordHash) return d.passwords.compare(String(password ?? ''), account.passwordHash);
    dummyHash ||= await d.passwords.hash('timing-dummy-password-not-used');
    await d.passwords.compare(String(password ?? ''), dummyHash);
    return false;
  }

  async function wrongPassword(account) {
    if (!account) return;
    const c = cfg();
    account.failedLoginAttempts = (account.failedLoginAttempts || 0) + 1;
    if (account.failedLoginAttempts >= c.maxLoginAttempts) {
      account.lockedUntil = new Date(now().getTime() + c.lockMinutes * 60_000);
      account.failedLoginAttempts = 0;
      await account.save();
      await audit('customer.locked', account, { minutes: c.lockMinutes }, 'failure');
      return;
    }
    await account.save();
  }

  async function activate(account) {
    account.status = 'active';
    account.phoneVerifiedAt ||= now();
    account.failedLoginAttempts = 0;
    account.lockedUntil = null;
    account.lastLoginAt = now();
    await account.save();
    return linkStoreCustomer(account);
  }

  const findByPhone = (phoneE164) => CustomerAccount.findOne({ where: { phoneE164 }, paranoid: false });

  return {
    maskPhone, view, verifyAccessToken, linkStoreCustomer,

    /** What the website / app needs to build its forms (no secrets). */
    async publicConfig() {
      const c = cfg();
      const rules = await d.passwords.rules?.({ roleId: null });
      return {
        // Sign-in ways: "password" always; "otp" (phone + SMS code) when this server can send codes.
        loginMethods: c.otpProvider === 'none' ? ['password'] : ['password', 'otp'],
        otpRequired: c.otpRequired, // new accounts verify their number with a code
        loginOtpRequired: Boolean(c.loginOtpRequired), // phone + password is followed by a code (login/verify)
        ...(bypassActive() ? { devOtpBypass: true } : {}), // Development only: no SMS, any code of codeLength digits works
        codeLength: c.otpLength, codeExpiresIn: c.otpTtlSeconds, resendIn: c.otpResendSeconds,
        passwordReset: c.otpProvider !== 'none', accessTokenExpiresIn: c.accessTokenMinutes * 60, refreshTokenDays: c.refreshTokenDays,
        passwordRules: rules ? (d.passwords.describeRules?.(rules) || []).filter((r) => !r.server).map((r) => r.text) : [],
        phone: { defaultCountry: '+91', accepts: '10-digit Indian mobile numbers, or + and the country code' },
      };
    },

    async register(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors);
      const firstName = oneLine(body.firstName ?? body.name, 100);
      const lastName = oneLine(body.lastName, 100);
      const email = oneLine(body.email, 190).toLowerCase();
      if (email && !EMAIL_RE.test(email)) errors.email = 'Enter a valid email address, or leave it empty.';
      // Only the phone is required. A password is optional (checked against the rules when given).
      const hasPassword = String(body.password ?? '') !== '';
      if (hasPassword) await checkPassword(body.password, errors, email || null);
      const c = cfg();
      // Without a password the customer signs in with an SMS code — so codes must be available on this server.
      if (!hasPassword && c.otpProvider === 'none') errors.password = 'Enter a password (sign-in by SMS code is switched off on this server).';
      failIf(errors);
      let account = await findByPhone(p.e164);
      if (account && (account.status !== 'pending' || account.deletedAt)) {
        if (!c.otpRequired) throw new HttpError(409, 'An account with this mobile number already exists. Please sign in.');
        // Same answer as for a new number, but nothing is sent (the owner can sign in or reset the password).
        await issueOtp('register', p.e164, null, meta, { silent: true });
        await audit('customer.register.existing', account, { ip: meta.ip }, 'failure');
        return { status: 200, data: challenge('register', p.e164, 'We sent a code by SMS to verify your number.') };
      }
      const fields = {
        phone: p.display, firstName: firstName || null, lastName: lastName || null, email: email || null,
        ...(hasPassword ? { passwordHash: await d.passwords.hash(String(body.password)), passwordChangedAt: now() } : account ? {} : { passwordHash: '', passwordChangedAt: null }),
      };
      if (account) { account.set(fields); await account.save(); } else account = await CustomerAccount.create({ phoneE164: p.e164, status: 'pending', tokenVersion: 0, failedLoginAttempts: 0, ...fields });
      if (c.otpRequired) {
        await issueOtp('register', p.e164, account.id, meta);
        return { status: 200, data: challenge('register', p.e164, 'We sent a code by SMS to verify your number.') };
      }
      // OTP off (Development / UAT only): active at once; the phone stays unverified, so no store customer link.
      account.status = 'active'; account.lastLoginAt = now(); await account.save();
      await linkStoreCustomer(account, { trust: true });
      await audit('customer.register', account, { otp: false, ip: meta.ip });
      return { status: 201, data: await issueTokens(account, meta) };
    },

    async verifyRegistration(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors); const code = codeOf(body.code, errors);
      failIf(errors);
      await useOtp('register', p.e164, code);
      const account = await findByPhone(p.e164);
      if (!account || account.deletedAt || account.status === 'blocked') throw new ValidationError({ code: 'The code is wrong or has expired. Ask for a new code.' }, 'The code is wrong or has expired. Ask for a new code.');
      await activate(account);
      await audit('customer.register', account, { otp: true, ip: meta.ip, linked: Boolean(account.wcCustomerId) });
      return { status: 201, data: await issueTokens(account, meta) };
    },

    /** Sign in, way 1: phone + password → tokens (no SMS code). */
    async login(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors);
      if (!String(body.password ?? '')) errors.password = body.code !== undefined
        ? 'Enter your password — or sign in with the SMS code: POST /customer/login/otp, then /customer/login/verify.'
        : 'Enter your password.';
      failIf(errors);
      const c = cfg(); const t = now();
      const account = await findByPhone(p.e164);
      if (account?.lockedUntil && new Date(account.lockedUntil) > t) {
        const s = (new Date(account.lockedUntil) - t) / 1000;
        throw retryError(423, `Too many wrong passwords. Please try again in ${Math.ceil(s / 60)} minute${Math.ceil(s / 60) === 1 ? '' : 's'}, or reset your password.`, s);
      }
      const right = await compareOrDummy(account?.deletedAt ? null : account, body.password);
      if (!account || account.deletedAt || !right) {
        await wrongPassword(account?.deletedAt ? null : account);
        await audit('customer.login.failed', account, { ip: meta.ip, phone: maskPhone(p.e164) }, 'failure');
        throw new AuthError('Wrong mobile number or password.');
      }
      if (account.status === 'blocked') throw new HttpError(403, 'This account is blocked. Please contact us.');
      account.failedLoginAttempts = 0; account.lockedUntil = null; await account.save();
      if (account.status === 'pending') {
        // Registered but never verified: verify the number now (OTP on), or activate (OTP off).
        if (c.otpRequired) {
          await issueOtp('register', p.e164, account.id, meta);
          return { status: 200, data: challenge('register', p.e164, 'Please verify your number: we sent a code by SMS.') };
        }
        account.status = 'active'; await account.save();
      }
      // The password is right — but this server asks for an SMS code at every sign-in: no tokens before login/verify.
      if (c.loginOtpRequired) {
        await issueOtp('login', p.e164, account.id, meta);
        await audit('customer.login.otp', account, { ip: meta.ip, after: 'password', sent: true });
        return { status: 200, data: challenge('login', p.e164, 'We sent a code by SMS. Enter it to finish signing in.') };
      }
      account.lastLoginAt = t; await account.save();
      // A verified phone links as usual; with OTP off (Development / UAT) the number is trusted as typed.
      await linkStoreCustomer(account, { trust: !c.otpRequired });
      await audit('customer.login', account, { method: 'password', ip: meta.ip });
      return { status: 200, data: await issueTokens(account, meta) };
    },

    /**
     * Sign in, way 2, step 1: phone → an SMS code. The same answer whether or not the number has an account
     * (no SMS is sent when it has none, is blocked or deleted — the verify step then fails).
     */
    async requestLoginOtp(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors);
      failIf(errors);
      const account = await findByPhone(p.e164);
      const ok = account && !account.deletedAt && account.status !== 'blocked';
      await issueOtp('login', p.e164, ok ? account.id : null, meta, { silent: !ok });
      await audit('customer.login.otp', ok ? account : null, { ip: meta.ip, phone: maskPhone(p.e164), sent: Boolean(ok) }, ok ? 'success' : 'failure');
      return { status: 200, data: challenge('login', p.e164, 'If this number has an account, we sent a code by SMS to sign you in.') };
    },

    /** Sign in, way 2, step 2: phone + code → tokens. The code proves the phone (a never-verified account is activated). */
    async verifyLogin(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors); const code = codeOf(body.code, errors);
      failIf(errors);
      await useOtp('login', p.e164, code);
      const account = await findByPhone(p.e164);
      if (!account || account.deletedAt || account.status === 'blocked') throw new AuthError('This account cannot sign in.');
      await activate(account);
      await audit('customer.login', account, { method: 'otp', ip: meta.ip });
      return { status: 200, data: await issueTokens(account, meta) };
    },

    async resend(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors);
      const purpose = String(body.purpose || '');
      if (!PURPOSES.includes(purpose)) errors.purpose = 'purpose must be register, login or reset.';
      failIf(errors);
      // Only after a code was asked for (register, login/otp or forgot password).
      const last = await CustomerOtp.findOne({ where: { phoneE164: p.e164, purpose }, order: [['id', 'DESC']] });
      const t = now();
      if (!last || last.consumedAt || new Date(last.createdAt) < new Date(t.getTime() - 30 * 60_000)) {
        throw new HttpError(409, `Ask for a code first (${purpose === 'reset' ? 'forgot password' : purpose === 'login' ? 'sign in' : 'register'}).`);
      }
      await issueOtp(purpose, p.e164, last.accountId, meta, { silent: last.delivery === 'silent' });
      return { status: 200, data: challenge(purpose, p.e164, 'We sent a new code by SMS.') };
    },

    async forgotPassword(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors);
      failIf(errors);
      const account = await findByPhone(p.e164);
      const ok = account && !account.deletedAt && account.status === 'active';
      await issueOtp('reset', p.e164, ok ? account.id : null, meta, { silent: !ok });
      if (ok) await audit('customer.password.forgot', account, { ip: meta.ip });
      return { status: 200, data: challenge('reset', p.e164, 'If this number has an account, we sent a code by SMS.') };
    },

    async resetPassword(body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors); const code = codeOf(body.code, errors);
      await checkPassword(body.password, errors);
      if (body.passwordConfirmation !== undefined && body.passwordConfirmation !== body.password) errors.passwordConfirmation = 'The passwords do not match.';
      failIf(errors);
      await useOtp('reset', p.e164, code);
      const account = await findByPhone(p.e164);
      if (!account || account.deletedAt || account.status !== 'active') throw new ValidationError({ code: 'The code is wrong or has expired. Ask for a new code.' }, 'The code is wrong or has expired. Ask for a new code.');
      account.passwordHash = await d.passwords.hash(String(body.password));
      account.passwordChangedAt = now();
      account.tokenVersion = (account.tokenVersion || 0) + 1;
      account.failedLoginAttempts = 0; account.lockedUntil = null;
      account.phoneVerifiedAt ||= now(); // the code proved the phone
      await account.save();
      await linkStoreCustomer(account);
      await revokeAll(account.id, 'password');
      await audit('customer.password.reset', account, { ip: meta.ip });
      return { status: 200, data: { ok: true, message: 'Your password was changed and every device was signed out. Please sign in.' } };
    },

    async refresh(body = {}, meta = {}) {
      const token = String(body.refreshToken ?? body.refresh_token ?? '');
      if (!/^rt_[A-Za-z0-9_-]{40,}$/.test(token)) throw new AuthError('Invalid refresh token. Please sign in again.');
      const t = now();
      const s = await CustomerSession.findOne({ where: { refreshHash: sha256(token) } });
      if (!s || s.revokedAt) throw new AuthError('Invalid refresh token. Please sign in again.');
      const reuse = async () => {
        await revokeFamily(s.familyId, 'reuse');
        await audit('customer.token.reuse', { id: s.accountId }, { ip: meta.ip }, 'failure');
        return new AuthError('This refresh token was already used, so this sign-in was ended for safety. Please sign in again.');
      };
      if (s.usedAt) throw await reuse();
      if (new Date(s.expiresAt) <= t) throw new AuthError('The sign-in has expired. Please sign in again.');
      const account = await CustomerAccount.findByPk(s.accountId);
      if (!account || account.status !== 'active') { await revokeFamily(s.familyId, 'blocked'); throw new AuthError('This account cannot sign in.'); }
      const [n] = await CustomerSession.update({ usedAt: t }, { where: { id: s.id, usedAt: null, revokedAt: null } });
      if (!n) throw await reuse(); // a parallel refresh won
      return { status: 200, data: await issueTokens(account, meta, s.familyId) };
    },

    async logout(account, sid, body = {}) {
      const all = body.all === true || body.all === 'true';
      if (all) await revokeAll(account.id, 'logout-all'); else await revokeFamily(sid, 'logout');
      await audit('customer.logout', account, { all });
      return { status: 200, data: { ok: true, message: all ? 'Signed out on every device.' : 'Signed out.' } };
    },

    /** Change the password (current password needed). Every other sign-in ends; this device gets new tokens. */
    async changePassword(account, sid, body = {}, meta = {}) {
      const errors = {};
      const hasPassword = Boolean(account.passwordHash); // registered with the phone only → first password, no current one
      if (hasPassword && !String(body.currentPassword ?? '')) errors.currentPassword = 'Enter your current password.';
      await checkPassword(body.password, errors, account.email);
      if (body.passwordConfirmation !== undefined && body.passwordConfirmation !== body.password) errors.passwordConfirmation = 'The passwords do not match.';
      failIf(errors);
      if (hasPassword && !(await d.passwords.compare(String(body.currentPassword), account.passwordHash))) {
        await wrongPassword(account);
        throw new ValidationError({ currentPassword: 'The current password is wrong.' }, 'The current password is wrong.');
      }
      if (hasPassword && await d.passwords.compare(String(body.password), account.passwordHash)) throw new ValidationError({ password: 'Choose a password different from the current one.' }, 'Choose a different password.');
      account.passwordHash = await d.passwords.hash(String(body.password));
      account.passwordChangedAt = now();
      account.tokenVersion = (account.tokenVersion || 0) + 1;
      account.failedLoginAttempts = 0;
      await account.save();
      await revokeAll(account.id, 'password');
      await audit('customer.password.change', account, { ip: meta.ip });
      return { status: 200, data: { ...(await issueTokens(account, meta)), message: 'Password changed. You were signed out on every other device.' } };
    },

    /** Change the mobile number, step 1: current password + new number → a code is sent to the NEW number. */
    async requestPhoneChange(account, body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors);
      if (account.passwordHash && !String(body.password ?? '')) errors.password = 'Enter your password.';
      failIf(errors);
      if (p.e164 === account.phoneE164) throw new ValidationError({ phone: 'This is already your number.' }, 'This is already your number.');
      // Accounts without a password (phone-only registration) are protected by the code sent to the new number.
      if (account.passwordHash && !(await d.passwords.compare(String(body.password), account.passwordHash))) {
        await wrongPassword(account);
        throw new ValidationError({ password: 'The password is wrong.' }, 'The password is wrong.');
      }
      if (cfg().otpProvider === 'none') throw new HttpError(503, 'SMS codes are switched off on this server, so the number cannot be changed here.');
      const taken = await findByPhone(p.e164);
      // Taken by another account: same answer, nothing sent (the verify step then fails).
      await issueOtp('phone', p.e164, account.id, meta, { silent: Boolean(taken) });
      return { status: 200, data: challenge('phone', p.e164, 'We sent a code by SMS to your new number.') };
    },

    /** Step 2: new number + code → number changed, linked to the store customer of the new number. */
    async verifyPhoneChange(account, body = {}, meta = {}) {
      const errors = {};
      const p = phoneOf(body.phone, errors); const code = codeOf(body.code, errors);
      failIf(errors);
      const otp = await useOtp('phone', p.e164, code);
      const bad = 'The code is wrong or has expired. Ask for a new code.';
      if (otp.accountId !== account.id || (await findByPhone(p.e164))) throw new ValidationError({ code: bad }, bad);
      const before = account.phoneE164;
      account.phoneE164 = p.e164; account.phone = p.display; account.phoneVerifiedAt = now();
      // A store customer that already has the new number becomes the link; otherwise the current link (and history) stays.
      const Wc = d.storeCustomer?.();
      const other = Wc ? await Wc.findOne({ where: { phoneE164: p.e164 }, order: [['id', 'ASC']] }) : null;
      if (other) account.wcCustomerId = other.id;
      await account.save();
      await linkStoreCustomer(account);
      await audit('customer.phone.change', account, { from: maskPhone(before), to: maskPhone(p.e164), ip: meta.ip });
      return { status: 200, data: view(account) };
    },

    /** For tests and the admin: hash helpers (never the code). */
    _internals: { codeHash, issueOtp, useOtp },
  };
}

export default createCustomerAuth;
