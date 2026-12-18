/**
 * Password reset — one place for every way a password gets reset:
 *
 *   self-service (admin login page)  /admin/auth/forgot-password → email link → /admin/auth/reset-password
 *   self-service (website / apps)    POST /api/:v/auth/forgot-password → email link to the front end
 *                                    POST /api/:v/auth/reset-password  { email, token, password, passwordConfirmation }
 *   admin-initiated                  Users → a user → "Email a reset link" (valid longer)
 *                                    Users → a user → "Ask for a new password at next sign-in"
 *
 * Rules
 *   - Only a SHA-256 hash of the token is stored; one live link per account (a new link replaces the old one).
 *   - Links are single-use and expire (Settings → Sign-in & passwords).
 *   - Requests always answer the same way whether or not the email exists (no account discovery),
 *     and an account gets at most RESET_MAX_PER_WINDOW self-service emails per RESET_WINDOW_MS.
 *   - Completing a reset signs the account out everywhere (tokenVersion), clears a lockout,
 *     and sends a "your password was changed" security email (can be turned off).
 */
import { Op } from 'sequelize';
import config from '../config/index.js';
import { User, Role } from '../models/index.js';
import passwordService from './passwordService.js';
import settingsService from './settingsService.js';
import mailService from './mailService.js';
import hooks from './hooks.js';
import { randomToken, sha256 } from './crypto.js';
import { parseUserAgent } from './userAgent.js';
import { HttpError } from './errors.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const RESET_MAX_PER_WINDOW = 3;
export const RESET_WINDOW_MS = 15 * 60 * 1000;
const sent = new Map(); // userId → [timestamps] (self-service throttle)

const clamp = (v, min, max, d) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : d;
};

export async function resetSettings() {
  return {
    linkMinutes: clamp(await settingsService.get('auth.resetLinkMinutes'), 10, 1440, 60),
    adminLinkHours: clamp(await settingsService.get('auth.resetAdminLinkHours'), 1, 72, 24),
    changedEmail: (await settingsService.get('auth.passwordChangedEmail')) !== false,
    apiResetUrl: String((await settingsService.get('auth.apiResetUrl')) || '').trim(),
    siteUrl: String((await settingsService.get('general.siteUrl')) || '').trim(),
  };
}

/** "60 minutes" / "24 hours" */
export function humanDuration(minutes) {
  if (minutes % 60 === 0 && minutes >= 60) { const h = minutes / 60; return `${h} hour${h === 1 ? '' : 's'}`; }
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

function throttled(userId, now = Date.now()) {
  const list = (sent.get(userId) || []).filter((t) => now - t < RESET_WINDOW_MS);
  sent.set(userId, list);
  return list.length >= RESET_MAX_PER_WINDOW;
}

/** Where the link points: the admin reset page, or the website's reset page for API users. */
async function linkFor(channel, token, email) {
  const q = `token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
  if (channel !== 'api') return `${config.appUrl}/admin/auth/reset-password?${q}`;
  const s = await resetSettings();
  const base = s.apiResetUrl || `${(s.siteUrl || config.appUrl).replace(/\/+$/, '')}/reset-password`;
  if (base.includes('{token}')) return base.replace('{token}', encodeURIComponent(token)).replace('{email}', encodeURIComponent(email));
  return `${base}${base.includes('?') ? '&' : '?'}${q}`;
}

export const passwordResetService = {
  /**
   * Self-service request (login page or API). Never reveals whether the account exists.
   * @returns {Promise<{ sent: boolean, reason?: string }>} — for logs/tests only; callers show the same message.
   */
  async requestByEmail(rawEmail, { channel = 'admin', meta = {} } = {}) {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return { sent: false, reason: 'invalid-email' };
    const user = await User.scope('withSecrets').findOne({ where: { email, isActive: true }, include: [{ model: Role, as: 'role' }] });
    if (!user) return { sent: false, reason: 'no-account' };
    // The admin login page only resets admin-panel accounts; the API resets anyone.
    const role = user.role || (await Role.findByPk(user.roleId));
    if (channel === 'admin' && !role?.adminAccess) return { sent: false, reason: 'no-admin-access' };
    if (throttled(user.id)) {
      await hooks.run('auth.passwordResetThrottled', { user, channel, ...meta });
      return { sent: false, reason: 'throttled' };
    }
    const s = await resetSettings();
    await this.issue(user, { channel, minutes: s.linkMinutes, meta });
    sent.get(user.id).push(Date.now());
    return { sent: true };
  },

  /** Create (replace) the account's reset token and email the link. */
  async issue(user, { channel = 'admin', minutes = 60, byAdmin = null, meta = {} } = {}) {
    const token = randomToken(32);
    user.resetTokenHash = sha256(token);
    user.resetTokenExpiresAt = new Date(Date.now() + minutes * 60_000);
    await user.save();
    const url = await linkFor(channel, token, user.email);
    await mailService.sendPasswordReset(user, url, { validFor: humanDuration(minutes), byAdmin });
    if (!sent.has(user.id)) sent.set(user.id, []);
    await hooks.run('auth.passwordResetRequested', { user, channel, byAdmin, expiresAt: user.resetTokenExpiresAt, ...meta });
    return { url, expiresAt: user.resetTokenExpiresAt };
  },

  /** Admin: "Email a reset link" from Users. The caller checks permissions and role level. */
  async sendByAdmin(user, actor, meta = {}) {
    const s = await resetSettings();
    const full = await User.scope('withSecrets').findByPk(user.id);
    if (!full || !full.isActive) return { sent: false, reason: 'inactive' };
    const role = user.role || (await Role.findByPk(user.roleId));
    const channel = role?.adminAccess === false ? 'api' : 'admin'; // website users get the website's reset page
    const out = await this.issue(full, { channel, minutes: s.adminLinkHours * 60, byAdmin: actor, meta });
    return { sent: true, expiresAt: out.expiresAt };
  },

  /** Admin: require a new password at the next sign-in (or clear that requirement). */
  async setMustChange(user, on, actor) {
    const prefs = { ...(user.preferences || {}) };
    if (on) prefs.mustChangePassword = true;
    else delete prefs.mustChangePassword;
    user.preferences = prefs;
    user.changed('preferences', true);
    await user.save();
    await hooks.run('auth.passwordChangeRequired', { user, on: Boolean(on), actor });
    return user;
  },

  /** The account for a link, or null when the link is wrong, used or expired. */
  async findUser(token, email) {
    if (!token || !email || typeof token !== 'string') return null;
    return User.scope('withSecrets').findOne({
      where: { email: String(email).trim().toLowerCase(), resetTokenHash: sha256(token), resetTokenExpiresAt: { [Op.gt]: new Date() }, isActive: true },
      include: [{ model: Role, as: 'role' }],
    });
  },

  /**
   * Finish a reset: validate against the password policy, save (signs out everywhere, clears
   * lockout and the link), drop "must change" and send the security email.
   * Throws a 422 ValidationError with the policy messages when the password is not allowed.
   */
  async complete(user, password, { channel = 'admin', meta = {} } = {}) {
    await passwordService.setPassword(user, password);
    if (user.preferences?.mustChangePassword) await this.setMustChange(user, false, null);
    await hooks.run('auth.passwordReset', { user, channel, ...meta });
    await this.notifyChanged(user, { how: 'reset', ...meta });
    return user;
  },

  /** "Your password was changed" security email (Settings can turn it off). Never throws. */
  async notifyChanged(user, { how = 'changed', ip = null, userAgent = null } = {}) {
    try {
      if (!(await resetSettings()).changedEmail || !user?.email) return false;
      const ua = userAgent ? parseUserAgent(userAgent) : null;
      const device = ua?.browser ? [ua.browser, ua.os && `on ${ua.os}`].filter(Boolean).join(' ') : null;
      await mailService.sendPasswordChanged(user, { how, ip, device, when: new Date() });
      return true;
    } catch (err) {
      console.error('[password] could not send the password-changed email:', err.message);
      return false;
    }
  },

  /** Test helper. */
  _resetThrottle() { sent.clear(); },
};

/** Core login step: an admin asked this user to choose a new password. */
export function registerMustChangeStep(authService) {
  authService.registerStep('password-change', { url: '/admin/auth/change-password', order: 2 });
  hooks.register('auth.loginSteps', async ({ user }) => (user.preferences?.mustChangePassword ? 'password-change' : null), { plugin: 'core' });
  hooks.register('api.beforeIssueJwt', async ({ user }) => {
    if (user.preferences?.mustChangePassword) {
      throw new HttpError(403, 'You must choose a new password. Use "Forgot password" to set one.');
    }
  }, { plugin: 'core' });
}

export default passwordResetService;
