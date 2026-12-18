/**
 * Password hashing + validation. Validation is extensible: the password-policy
 * plugin contributes rules through the `password.validate` hook.
 */
import bcrypt from 'bcryptjs';
import config from '../config/index.js';
import hooks from './hooks.js';
import { ValidationError } from './errors.js';

export const passwordService = {
  hash(password) {
    return bcrypt.hash(String(password), config.auth.bcryptRounds);
  },

  compare(password, hash) {
    if (!hash) return Promise.resolve(false);
    return bcrypt.compare(String(password), hash);
  },

  /** @returns {Promise<string[]>} list of human readable rule violations */
  async validate(password, { user = null, roleId = null } = {}) {
    const errors = [];
    const pw = String(password ?? '');
    if (pw.length < 8) errors.push('Password must be at least 8 characters long.');
    if (pw.length > 128) errors.push('Password must be at most 128 characters long.');
    if (user?.email && pw.toLowerCase() === String(user.email).toLowerCase()) errors.push('Password must not equal your email address.');
    const pluginErrors = await hooks.collect('password.validate', { password: pw, user, roleId: roleId ?? user?.roleId ?? null });
    for (const e of pluginErrors) if (!errors.includes(e)) errors.push(e);
    return errors;
  },

  /**
   * The password rules for a role, for showing (and live-checking) on forms:
   * { minLength, maxLength, requireUppercase, requireLowercase, requireNumber, requireSymbol, historyCount, notEmail }.
   * The password-policy plugin contributes its rules through the `password.rules` hook.
   */
  async rules({ roleId = null } = {}) {
    const out = { minLength: 8, maxLength: 128, requireUppercase: false, requireLowercase: false, requireNumber: false, requireSymbol: false, historyCount: 0, notEmail: true };
    for (const r of await hooks.collect('password.rules', { roleId })) {
      out.minLength = Math.max(out.minLength, Number(r.minLength) || 0);
      for (const k of ['requireUppercase', 'requireLowercase', 'requireNumber', 'requireSymbol']) out[k] = out[k] || Boolean(r[k]);
      out.historyCount = Math.max(out.historyCount, Number(r.historyCount) || 0);
    }
    return out;
  },

  /** Human-readable list for a rules object (same wording as the validation messages). */
  describeRules(r) {
    return [
      { key: 'length', text: `At least ${r.minLength} characters` },
      r.requireUppercase && { key: 'upper', text: 'An uppercase letter (A–Z)' },
      r.requireLowercase && { key: 'lower', text: 'A lowercase letter (a–z)' },
      r.requireNumber && { key: 'number', text: 'A number (0–9)' },
      r.requireSymbol && { key: 'symbol', text: 'A symbol, e.g. ! @ # $' },
      r.notEmail && { key: 'email', text: 'Not the same as your email address' },
      r.historyCount > 0 && { key: 'history', text: `Not one of your last ${r.historyCount} passwords`, server: true },
    ].filter(Boolean);
  },

  async assertValid(password, ctx) {
    const errors = await this.validate(password, ctx);
    if (errors.length) throw new ValidationError(errors, errors[0]);
  },

  /** Validate, hash and persist a new password; revokes existing sessions. */
  async setPassword(user, password, { skipValidation = false } = {}) {
    if (!skipValidation) await this.assertValid(password, { user, roleId: user.roleId });
    const hash = await this.hash(password);
    user.passwordHash = hash;
    user.passwordChangedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.resetTokenHash = null;
    user.resetTokenExpiresAt = null;
    await user.save();
    await hooks.run('password.changed', { user, hash });
    return user;
  },
};

export default passwordService;
