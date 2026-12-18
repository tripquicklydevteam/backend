/**
 * Staff tools for a customer's sign-in account (WooCommerce → Customers → customer → "Sign-in account").
 * Role permission "Customer sign-in accounts" (subject customer-accounts):
 *   read     — see the account (number, status, last sign-in, open links)
 *   password — set a new password for the customer
 *   link     — create a one-time reset link (account exists) or set-password link (creates the account)
 *
 * A link is shown to the staff member once (to copy / send by WhatsApp or email) and stored only as a SHA-256
 * hash. It works once, expires (reset 24 h, set 72 h by default) and a newer link replaces older ones.
 * Setting a password — by staff or through a link — signs the customer out on every device.
 * Passwords and link tokens never appear in the Audit log.
 */
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { HttpError, ValidationError } from '../../../services/errors.js';
import { sha256 } from '../../../services/crypto.js';
import { maskPhone } from './sender.js';

const TOKEN_RE = /^pl_[A-Za-z0-9_-]{40,}$/;

/**
 * @param {object} d  models, cfg() → config.customer, appUrl() → string, passwords: passwordService, hooks, now()
 */
export function createCustomerStaff(d) {
  const { CustomerAccount, CustomerSession, CustomerPasswordLink } = d.models;
  const now = () => (d.now ? d.now() : new Date());

  const audit = (action, account, user, meta = {}) => Promise.resolve(d.hooks?.run?.('audit.event', {
    action, category: 'customer', status: 'success', user: user || null, entityType: 'customer-account', entityId: account?.id || null,
    entityLabel: account?.phoneE164 ? maskPhone(account.phoneE164) : null, meta,
  })).catch(() => {});

  async function checkPassword(password, confirmation, email) {
    const errors = {};
    const pw = String(password ?? '');
    if (!pw) errors.password = 'Enter a password.';
    else {
      const problems = await d.passwords.validate(pw, { user: email ? { email } : null, roleId: null });
      if (problems.length) errors.password = problems.join(' ');
    }
    if (confirmation !== undefined && confirmation !== password) errors.passwordConfirm = 'The passwords do not match.';
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
  }

  async function applyPassword(account, password, reason) {
    account.passwordHash = await d.passwords.hash(String(password));
    account.passwordChangedAt = now();
    account.tokenVersion = (account.tokenVersion || 0) + 1;
    account.failedLoginAttempts = 0;
    account.lockedUntil = null;
    await account.save();
    await CustomerSession.update({ revokedAt: now(), revokedReason: reason }, { where: { accountId: account.id, revokedAt: null } });
  }
  const revokeLinks = (accountId) => CustomerPasswordLink.update({ revokedAt: now() }, { where: { accountId, usedAt: null, revokedAt: null } });

  function linkUrl(token) {
    const base = d.cfg().passwordLinkUrl || `${String(d.appUrl() || '').replace(/\/$/, '')}/account/password`;
    return `${base}${base.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
  }

  async function findLink(token) {
    const t = String(token ?? '');
    if (!TOKEN_RE.test(t)) return null;
    const link = await CustomerPasswordLink.findOne({ where: { tokenHash: sha256(t) } });
    if (!link || link.usedAt || link.revokedAt || new Date(link.expiresAt) <= now()) return null;
    const account = await CustomerAccount.findByPk(link.accountId);
    if (!account || account.status === 'blocked') return null;
    return { link, account };
  }

  return {
    /** Sign-in accounts of a store customer (linked, or with the same mobile number). */
    async accountsFor(customer) {
      const or = [{ wcCustomerId: customer.id }];
      if (customer.phoneE164) or.push({ phoneE164: customer.phoneE164 });
      const accounts = await CustomerAccount.findAll({ where: { [Op.or]: or }, order: [['id', 'ASC']] });
      const ids = accounts.map((a) => a.id);
      const links = ids.length ? await CustomerPasswordLink.findAll({ where: { accountId: { [Op.in]: ids } }, order: [['id', 'DESC']], limit: 20 }) : [];
      const t = now();
      return accounts.map((a) => ({
        account: a,
        links: links.filter((l) => l.accountId === a.id).slice(0, 3).map((l) => ({
          id: l.id, purpose: l.purpose, createdAt: l.createdAt, expiresAt: l.expiresAt, createdById: l.createdById,
          state: l.usedAt ? 'used' : l.revokedAt ? 'replaced' : new Date(l.expiresAt) <= t ? 'expired' : 'open',
        })),
      }));
    },

    /** Staff sets a new password. */
    async setPassword(account, body, { user }) {
      await checkPassword(body.password, body.passwordConfirm, account.email);
      await applyPassword(account, body.password, 'staff');
      await revokeLinks(account.id);
      await audit('customer.password.staff-set', account, user, {});
      return account;
    },

    /**
     * One-time link. purpose "reset" for an existing account; "set" creates the account for a store customer
     * that has none (sign-in name = the customer's mobile number). Returns { url, expiresAt, account } —
     * the url is shown once and never stored.
     */
    async createLink(customer, { user, accountId = null } = {}) {
      let account = accountId ? await CustomerAccount.findByPk(Number(accountId)) : null;
      if (accountId && (!account || (account.wcCustomerId !== customer.id && account.phoneE164 !== customer.phoneE164))) throw new HttpError(404, 'Sign-in account not found for this customer.');
      let purpose = 'reset';
      if (!account) {
        if (!customer.phoneE164) throw new ValidationError({ phone: 'Add a mobile number to the customer first — it is the sign-in name.' }, 'This customer has no mobile number.');
        const taken = await CustomerAccount.findOne({ where: { phoneE164: customer.phoneE164 }, paranoid: false });
        if (taken) { account = taken; } else {
          // New account; its password is unknown to everyone until the customer opens the link.
          account = await CustomerAccount.create({
            phoneE164: customer.phoneE164, phone: customer.phone || customer.phoneE164, firstName: customer.firstName || '', lastName: customer.lastName || null,
            email: customer.email || null, passwordHash: await d.passwords.hash(crypto.randomBytes(32).toString('hex')), status: 'pending',
            wcCustomerId: customer.id, tokenVersion: 0, failedLoginAttempts: 0,
          });
          purpose = 'set';
          await audit('customer.account.staff-create', account, user, { customer: customer.id });
        }
      }
      if (account.deletedAt) throw new HttpError(409, 'This sign-in account is in the Trash.');
      if (account.status === 'blocked') throw new HttpError(409, 'This sign-in account is blocked — unblock it first.');
      if (account.status === 'pending' && purpose === 'reset' && account.wcCustomerId === customer.id && !account.passwordChangedAt) purpose = 'set';
      await revokeLinks(account.id);
      const token = `pl_${crypto.randomBytes(32).toString('base64url')}`;
      const hours = purpose === 'set' ? d.cfg().setLinkHours : d.cfg().resetLinkHours;
      const expiresAt = new Date(now().getTime() + hours * 3600_000);
      await CustomerPasswordLink.create({ accountId: account.id, purpose, tokenHash: sha256(token), expiresAt, usedAt: null, revokedAt: null, createdById: user?.id || null });
      await audit('customer.password.link', account, user, { purpose, hours });
      return { url: linkUrl(token), expiresAt, purpose, account };
    },

    /** For the page / website: is this link usable? (no personal data beyond a masked number) */
    async checkLink(token) {
      const f = await findLink(token);
      if (!f) return { valid: false };
      return { valid: true, purpose: f.link.purpose, phone: maskPhone(f.account.phoneE164), firstName: f.account.firstName || '', expiresAt: new Date(f.link.expiresAt).toISOString() };
    },

    /** The customer chooses the password through the link (once). */
    async useLink(token, body = {}, meta = {}) {
      const f = await findLink(token);
      if (!f) throw new HttpError(400, 'This link is invalid, has already been used or has expired. Please ask us for a new one.');
      await checkPassword(body.password, body.passwordConfirm ?? body.passwordConfirmation, f.account.email);
      const [n] = await CustomerPasswordLink.update({ usedAt: now() }, { where: { id: f.link.id, usedAt: null, revokedAt: null } });
      if (!n) throw new HttpError(400, 'This link has already been used.');
      if (f.account.status === 'pending') f.account.status = 'active';
      await applyPassword(f.account, body.password, 'password');
      await revokeLinks(f.account.id);
      await audit('customer.password.link-used', f.account, null, { purpose: f.link.purpose, ip: meta.ip || null });
      return { ok: true, phone: maskPhone(f.account.phoneE164), message: 'Your password is saved. Sign in with your mobile number and the new password.' };
    },
  };
}

export default createCustomerStaff;
