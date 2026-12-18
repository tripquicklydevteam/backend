/** Admin authentication: login, self-registration, forgot/reset & forced password change. */
import { User, Role } from '../models/index.js';
import authService, { rememberSettings } from '../services/authService.js';
import passwordService from '../services/passwordService.js';
import passwordResetService, { resetSettings, humanDuration } from '../services/passwordResetService.js';
import settingsService from '../services/settingsService.js';
import hooks from '../services/hooks.js';
import { clientIp } from '../services/requestContext.js';
import { safeNext } from '../middlewares/auth.js';

import { EMAIL_RE } from '../services/passwordResetService.js';
const meta = (req) => ({ ip: clientIp(req), userAgent: req.get('user-agent'), channel: 'admin' });
const errorList = (err) => {
  const e = err?.details?.errors;
  if (Array.isArray(e)) return e;
  if (e && typeof e === 'object') return Object.values(e);
  return [err.message];
};

/** Rules + checklist for the password forms (live hints in /js/password-ui.js). */
async function rulesFor(roleId) {
  const rules = await passwordService.rules({ roleId });
  return { rules, ruleList: passwordService.describeRules(rules) };
}

async function loginLocals(req, extra = {}) {
  return {
    title: 'Sign in',
    next: safeNext(req.query.next),
    email: '',
    error: null,
    remember: false,
    rememberMe: await rememberSettings(),
    registrationEnabled: await settingsService.get('auth.adminRegistration'),
    ...extra,
  };
}

export const authController = {
  async loginForm(req, res) {
    res.render('auth/login', await loginLocals(req));
  },

  async login(req, res) {
    const { email, password } = req.body;
    const next = safeNext(req.body.next);
    const remember = ['on', 'true', '1'].includes(String(req.body.remember || ''));
    try {
      const user = await authService.verifyCredentials(email, password, meta(req));
      if (!user.role?.adminAccess) {
        return res.status(403).render('auth/login', await loginLocals(req, { next, email, remember, error: 'Your account does not have access to the admin panel.' }));
      }
      const stepUrl = await authService.beginLogin(req, res, user, { remember });
      if (stepUrl) return res.redirect(stepUrl);
      await hooks.run('auth.sessionStarted', { user, remember, ...meta(req) });
      return res.redirect(next);
    } catch (err) {
      if (!err.status || err.status >= 500) throw err;
      return res.status(err.status === 423 ? 423 : 401).render('auth/login', await loginLocals(req, { next, email, remember, error: err.message }));
    }
  },

  async logout(req, res) {
    if (req.user) await hooks.run('auth.logout', { user: req.user, ...meta(req) });
    authService.clearSession(res);
    req.flash('success', 'You have been signed out.');
    res.redirect('/admin/auth/login');
  },

  // ── Registration ────────────────────────────────────────────────────────────
  async registerForm(req, res) {
    if (!(await settingsService.get('auth.adminRegistration'))) return res.redirect('/admin/auth/login');
    res.render('auth/register', { title: 'Create account', values: {}, errors: [] });
  },

  async register(req, res) {
    if (!(await settingsService.get('auth.adminRegistration'))) return res.redirect('/admin/auth/login');
    const values = {
      firstname: String(req.body.firstname || '').trim(),
      lastname: String(req.body.lastname || '').trim(),
      email: String(req.body.email || '').trim().toLowerCase(),
    };
    const errors = [];
    if (!values.firstname) errors.push('First name is required.');
    if (!EMAIL_RE.test(values.email)) errors.push('A valid email is required.');
    if (req.body.password !== req.body.passwordConfirm) errors.push('Passwords do not match.');

    const roleCode = await settingsService.get('auth.adminRegistrationRole');
    const role = await Role.findOne({ where: { code: roleCode === 'super-admin' ? 'author' : roleCode } });
    if (!role) errors.push('Registration is misconfigured (default role missing).');
    if (role) errors.push(...(await passwordService.validate(req.body.password, { roleId: role.id, user: values })));
    if (await User.count({ where: { email: values.email } })) errors.push('An account with this email already exists.');
    if (errors.length) return res.status(422).render('auth/register', { title: 'Create account', values, errors });

    const user = await User.create({
      ...values,
      roleId: role.id,
      passwordHash: await passwordService.hash(req.body.password),
      passwordChangedAt: new Date(),
    });
    await hooks.run('password.changed', { user, hash: user.passwordHash });
    await hooks.run('user.registered', { user, channel: 'admin', ...meta(req) });
    req.flash('success', 'Account created — you can sign in now.');
    res.redirect('/admin/auth/login');
  },

  // ── Forgot / reset ──────────────────────────────────────────────────────────
  async forgotForm(req, res) {
    const { linkMinutes } = await resetSettings();
    res.render('auth/forgot', { title: 'Forgot password', sent: false, email: String(req.query.email || '').slice(0, 190), validFor: humanDuration(linkMinutes) });
  },

  async forgot(req, res) {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 190);
    const { linkMinutes } = await resetSettings();
    await passwordResetService.requestByEmail(email, { channel: 'admin', meta: meta(req) });
    // Same response whether or not the account exists (no account discovery).
    res.render('auth/forgot', { title: 'Forgot password', sent: true, email, validFor: humanDuration(linkMinutes) });
  },

  async resetForm(req, res) {
    const user = await passwordResetService.findUser(req.query.token, req.query.email);
    res.render('auth/reset', {
      title: 'Reset password', valid: Boolean(user), token: user ? req.query.token : '', email: user ? user.email : '', errors: [],
      ...(await rulesFor(user?.roleId || null)),
    });
  },

  async reset(req, res) {
    const { token, email, password, passwordConfirm } = req.body;
    const user = await passwordResetService.findUser(token, email);
    if (!user) return res.status(400).render('auth/reset', { title: 'Reset password', valid: false, token: '', email: '', errors: [], ...(await rulesFor(null)) });
    const again = async (errors) => res.status(422).render('auth/reset', { title: 'Reset password', valid: true, token, email: user.email, errors, ...(await rulesFor(user.roleId)) });
    if (password !== passwordConfirm) return again(['Passwords do not match.']);
    try {
      await passwordResetService.complete(user, password, { channel: 'admin', meta: meta(req) });
    } catch (err) {
      if (err.status !== 422) throw err;
      return again(errorList(err));
    }
    authService.clearSession(res); // any session in this browser belonged to the old password
    req.flash('success', 'Your password was updated and you were signed out on all devices. Please sign in.');
    res.redirect(`/admin/auth/login`);
  },

  // ── Forced password change (login step) ─────────────────────────────────────
  async changeForm(req, res) {
    const pending = await authService.readPending(req);
    if (!pending?.steps.includes('password-change')) return res.redirect('/admin/auth/login');
    res.render('auth/change-password', { title: 'Update your password', errors: [], reason: pending.user.preferences?.mustChangePassword ? 'required' : 'expired', ...(await rulesFor(pending.user.roleId)) });
  },

  async change(req, res) {
    const pending = await authService.readPending(req);
    if (!pending?.steps.includes('password-change')) return res.redirect('/admin/auth/login');
    const user = await User.scope('withSecrets').findByPk(pending.user.id, { include: [{ model: Role, as: 'role' }] });
    const { currentPassword, password, passwordConfirm } = req.body;
    const errors = [];
    if (!(await passwordService.compare(currentPassword, user.passwordHash))) errors.push('Current password is incorrect.');
    if (password !== passwordConfirm) errors.push('New passwords do not match.');
    if (currentPassword && password === currentPassword) errors.push('The new password must differ from the current one.');
    if (!errors.length) {
      try {
        await passwordService.setPassword(user, password);
      } catch (err) {
        if (err.status !== 422) throw err;
        errors.push(...errorList(err));
      }
    }
    if (errors.length) return res.status(422).render('auth/change-password', { title: 'Update your password', errors, reason: user.preferences?.mustChangePassword ? 'required' : 'expired', ...(await rulesFor(user.roleId)) });
    if (user.preferences?.mustChangePassword) await passwordResetService.setMustChange(user, false, null);
    await passwordResetService.notifyChanged(user, { how: 'changed', ...meta(req) });
    const nextUrl = await authService.completeStep(res, user, pending, 'password-change');
    if (nextUrl) return res.redirect(nextUrl);
    await hooks.run('auth.sessionStarted', { user, ...meta(req) });
    req.flash('success', 'Password updated.');
    res.redirect('/admin');
  },
};

export default authController;
