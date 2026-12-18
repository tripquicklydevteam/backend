/**
 * Authentication: credential verification, JWT sessions (HTTP-only cookies),
 * multi-step login (MFA / forced password change) and API JWTs.
 *
 * Multi-step login
 * ────────────────
 * After a correct password, `auth.loginSteps` hooks may require extra steps
 * (e.g. "mfa-verify", "password-change"). The user then receives a short-lived
 * *pending* cookie listing the remaining steps; a full session is only issued
 * once every step has been completed.
 */
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import config from '../config/index.js';
import { User, Role, Media } from '../models/index.js';
import hooks from './hooks.js';
import settingsService from './settingsService.js';
import { AuthError } from './errors.js';

const ISSUER = 'trip-quickly-cms';
const steps = new Map(); // step name → { url, order }
let dummyHash = null;

/** maxAgeMs null → a browser-session cookie (gone when the browser is closed). */
const cookieOpts = (maxAgeMs) => ({
  httpOnly: true,
  secure: config.auth.cookieSecure,
  sameSite: 'lax',
  path: '/',
  ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
});

/** "Remember me" settings (Super Admin → Settings → General → Sign-in). */
export const REMEMBER_LIMITS = Object.freeze({ minDays: 1, maxDays: 90, defaultDays: 30 });
export async function rememberSettings() {
  const enabled = (await settingsService.get('auth.rememberMe')) !== false;
  const raw = Number(await settingsService.get('auth.rememberMeDays'));
  const days = Number.isFinite(raw) && raw >= REMEMBER_LIMITS.minDays ? Math.min(REMEMBER_LIMITS.maxDays, Math.round(raw)) : REMEMBER_LIMITS.defaultDays;
  return { enabled, days };
}

/** Parse "8h" / "30m" / "7d" / seconds → ms (for cookie max-age). */
export function durationMs(value) {
  const m = /^(\d+)\s*([smhd])?$/.exec(String(value).trim());
  if (!m) return 8 * 3600 * 1000;
  const n = Number(m[1]);
  return n * ({ s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] || 's']);
}

async function loadUser(id) {
  return User.findByPk(id, { include: [{ model: Role, as: 'role' }, { model: Media, as: 'avatar' }] });
}

export const authService = {
  /** Plugins register login steps: authService.registerStep('mfa-verify', { url, order }). */
  registerStep(name, { url, order = 10 }) {
    steps.set(name, { url, order });
  },

  stepUrl(name) {
    return steps.get(name)?.url || '/admin';
  },

  // ── Credentials ───────────────────────────────────────────────────────────
  async verifyCredentials(email, password, meta = {}) {
    const normalized = String(email || '').trim().toLowerCase();
    const user = await User.scope('withSecrets').findOne({
      where: { email: normalized },
      include: [{ model: Role, as: 'role' }],
    });

    if (!user) {
      dummyHash ||= await bcrypt.hash('timing-safe-dummy', 10);
      await bcrypt.compare(String(password || ''), dummyHash); // equalise timing
      await hooks.run('auth.loginFailed', { user: null, email: normalized, reason: 'unknown-user', ...meta });
      throw new AuthError('Invalid email or password.');
    }

    await hooks.run('auth.beforeLogin', { user, ...meta }); // lockout checks may throw

    const ok = await bcrypt.compare(String(password || ''), user.passwordHash);
    if (!ok) {
      await hooks.run('auth.loginFailed', { user, email: normalized, reason: 'bad-password', ...meta });
      throw new AuthError('Invalid email or password.');
    }
    if (!user.isActive) {
      await hooks.run('auth.loginFailed', { user, email: normalized, reason: 'inactive', ...meta });
      throw new AuthError('This account is disabled. Contact an administrator.', 403);
    }

    user.lastLoginAt = new Date();
    await user.save();
    await hooks.run('auth.loginSucceeded', { user, ...meta });
    return user;
  },

  // ── Admin sessions ────────────────────────────────────────────────────────
  // Normal sign-in: the cookie lasts until the browser closes, and the session
  // itself ends after JWT_EXPIRES_IN (8h). "Remember me": a persistent cookie
  // and a session of N days (Settings). Either way, a password change, a
  // password reset or "Revoke sessions" ends it at once (tokenVersion).
  signSession(user, { rememberDays = 0 } = {}) {
    return jwt.sign({ sub: user.id, tv: user.tokenVersion || 0, ...(rememberDays ? { rm: 1 } : {}) }, config.auth.jwtSecret, {
      expiresIn: rememberDays ? `${rememberDays}d` : config.auth.jwtExpiresIn,
      audience: 'admin',
      issuer: ISSUER,
    });
  },

  /** opts.remember: keep the user signed in for the configured number of days (only when enabled). */
  async setSessionCookie(res, user, { remember = false } = {}) {
    const rs = remember ? await rememberSettings() : null;
    const rememberDays = rs?.enabled ? rs.days : 0;
    res.cookie(config.auth.cookieName, this.signSession(user, { rememberDays }), cookieOpts(rememberDays ? rememberDays * 86_400_000 : null));
    res.clearCookie(config.auth.pendingCookieName, { path: '/' });
    return { remembered: Boolean(rememberDays), days: rememberDays };
  },

  clearSession(res) {
    res.clearCookie(config.auth.cookieName, { path: '/' });
    res.clearCookie(config.auth.pendingCookieName, { path: '/' });
  },

  /** Resolve the admin user for a session token, or null. */
  async userFromSession(token) {
    if (!token) return null;
    try {
      const payload = jwt.verify(token, config.auth.jwtSecret, { audience: 'admin', issuer: ISSUER });
      const user = await loadUser(payload.sub);
      if (!user || !user.isActive || (user.tokenVersion || 0) !== payload.tv) return null;
      if (!user.role?.adminAccess) return null;
      user.sessionRemember = Boolean(payload.rm); // so a re-issued cookie (e.g. after a password change) keeps the choice
      return user;
    } catch {
      return null;
    }
  },

  // ── Pending (multi-step) login ────────────────────────────────────────────
  setPending(res, user, remaining, { remember = false } = {}) {
    const token = jwt.sign({ sub: user.id, tv: user.tokenVersion || 0, steps: remaining, ...(remember ? { rm: 1 } : {}) }, config.auth.jwtSecret, {
      expiresIn: '10m',
      audience: 'admin-pending',
      issuer: ISSUER,
    });
    res.cookie(config.auth.pendingCookieName, token, cookieOpts(10 * 60 * 1000));
  },

  async readPending(req) {
    const token = req.cookies?.[config.auth.pendingCookieName];
    if (!token) return null;
    try {
      const payload = jwt.verify(token, config.auth.jwtSecret, { audience: 'admin-pending', issuer: ISSUER });
      const user = await loadUser(payload.sub);
      if (!user || !user.isActive || (user.tokenVersion || 0) !== payload.tv) return null;
      return { user, steps: Array.isArray(payload.steps) ? payload.steps : [], remember: Boolean(payload.rm) };
    } catch {
      return null;
    }
  },

  /**
   * After a successful password check: decide steps and return the next URL.
   * The "remember me" choice travels with the pending login through MFA and
   * forced password change, and is applied when the session is issued.
   */
  async beginLogin(req, res, user, { remember = false } = {}) {
    const required = await hooks.collect('auth.loginSteps', { user, req });
    const ordered = [...new Set(required)].filter((s) => steps.has(s)).sort((a, b) => steps.get(a).order - steps.get(b).order);
    if (!ordered.length) {
      await this.setSessionCookie(res, user, { remember });
      return null;
    }
    this.setPending(res, user, ordered, { remember });
    return this.stepUrl(ordered[0]);
  },

  /**
   * Mark a step complete. `user` may have changed (e.g. password change bumps
   * tokenVersion) so the pending token is re-issued for the fresh instance.
   * @returns {string|null} next URL, or null when the session was issued
   */
  async completeStep(res, user, pending, stepName) {
    const remaining = pending.steps.filter((s) => s !== stepName);
    const fresh = await loadUser(user.id);
    if (!remaining.length) {
      await this.setSessionCookie(res, fresh, { remember: pending.remember });
      return null;
    }
    this.setPending(res, fresh, remaining, { remember: pending.remember });
    return this.stepUrl(remaining[0]);
  },

  // ── Public API user JWTs ──────────────────────────────────────────────────
  signApiJwt(user) {
    return jwt.sign({ sub: user.id, tv: user.tokenVersion || 0 }, config.auth.jwtSecret, {
      expiresIn: config.auth.apiJwtExpiresIn,
      audience: 'api',
      issuer: ISSUER,
    });
  },

  async userFromApiJwt(token) {
    try {
      const payload = jwt.verify(token, config.auth.jwtSecret, { audience: 'api', issuer: ISSUER });
      const user = await loadUser(payload.sub);
      if (!user || !user.isActive || (user.tokenVersion || 0) !== payload.tv) return null;
      return user;
    } catch {
      return null;
    }
  },
};

export default authService;
