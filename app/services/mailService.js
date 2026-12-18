/** Outgoing mail. Falls back to console logging when SMTP is not configured. */
import nodemailer from 'nodemailer';
import config from '../config/index.js';
import { isExampleEmail } from './demoContacts.js';

let transport = null;
function getTransport() {
  if (!config.mail.host) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.secure,
      auth: config.mail.user ? { user: config.mail.user, pass: config.mail.password } : undefined,
    });
  }
  return transport;
}

/** Is this address allowed to get real mail outside Production? (MAIL_ALLOWLIST: emails or @domains) */
export function isAllowedRecipient(addr, list = config.mail.allowList) {
  const a = String(addr || '').trim().toLowerCase();
  const m = a.match(/<([^>]+)>/);
  const email = m ? m[1] : a;
  return list.some((x) => (x.startsWith('@') ? email.endsWith(x) : email === x));
}

/**
 * Development / UAT safety net: customers never get mail from a test server.
 * Allowed addresses go through; the rest go to MAIL_REDIRECT_TO (real recipient shown in the subject)
 * or are only logged. Production sends as normal. The subject prefix ([DEV] / [UAT]) is always added.
 */
export function routeForEnvironment(to, subject = '') {
  const prefix = config.mail.subjectPrefix || '';
  const subj = prefix && !String(subject).startsWith(prefix) ? `${prefix}${subject}` : subject;
  const list = (Array.isArray(to) ? to : String(to || '').split(',')).map((x) => x.trim()).filter(Boolean);
  if (config.isProd) return { to: list.some(isExampleEmail) ? list.filter((x) => !isExampleEmail(x)).join(', ') : to, subject: subj }; // demo people (example.com) get nothing
  const allowed = list.filter((x) => isAllowedRecipient(x));
  const blocked = list.filter((x) => !isAllowedRecipient(x));
  if (!blocked.length) return { to: allowed.join(', '), subject: subj };
  if (config.mail.redirectTo) return { to: config.mail.redirectTo, subject: `${subj} (for ${blocked.join(', ')})`, redirected: blocked };
  console.log(`[mail:${config.appEnv}] Not sent to ${blocked.join(', ')} — add MAIL_REDIRECT_TO or MAIL_ALLOWLIST. Subject: ${subj}`);
  return { to: allowed.join(', '), subject: subj };
}

export const mailService = {
  async send({ to, subject, text, html }) {
    ({ to, subject } = routeForEnvironment(to, subject));
    if (!to) return { skipped: true }; // Development / UAT: recipient not on the allow-list and no redirect — logged only
    const t = getTransport();
    if (!t) {
      console.log(`\n[mail:dev] To: ${to}\n[mail:dev] Subject: ${subject}\n[mail:dev] ${text}\n`);
      return { dev: true };
    }
    return t.sendMail({ from: config.mail.from, to, subject, text, html });
  },

  /** Reset link email. opts.validFor e.g. "60 minutes"; opts.byAdmin = the admin who sent it. */
  async sendPasswordReset(user, url, { validFor = '60 minutes', byAdmin = null } = {}) {
    const name = user.firstname || '';
    const who = byAdmin ? `${byAdmin.fullName || byAdmin.email} (an administrator)` : null;
    const subject = `${config.appName} — reset your password`;
    const intro = who ? `${who} sent you a link to set a new password for your account.` : 'A password reset was requested for your account.';
    const text = `Hi ${name},\n\n${intro}\nOpen this link within ${validFor} to choose a new password. It works once.\n\n${url}\n\nIf you did not expect this, ignore this email — your password stays the same.`;
    const html = `<p>Hi ${escapeHtml(name)},</p><p>${escapeHtml(intro)} The link works once and is valid for ${escapeHtml(validFor)}:</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#fff;border-radius:8px;text-decoration:none">Choose a new password</a></p><p style="color:#64748b;font-size:13px">Or paste this address into your browser:<br>${escapeHtml(url)}</p><p>If you did not expect this, ignore this email — your password stays the same.</p>`;
    return this.send({ to: user.email, subject, text, html });
  },

  /** Security notice after a password change or reset. */
  async sendPasswordChanged(user, { how = 'changed', ip = null, device = null, when = new Date() } = {}) {
    const name = user.firstname || '';
    const subject = `${config.appName} — your password was ${how === 'reset' ? 'reset' : 'changed'}`;
    const whenText = when.toUTCString();
    const details = [`Time: ${whenText}`, ip && `IP address: ${ip}`, device && `Device: ${device}`].filter(Boolean);
    const text = `Hi ${name},\n\nThe password for your ${config.appName} account (${user.email}) was just ${how === 'reset' ? 'reset' : 'changed'}. You have been signed out on all devices.\n\n${details.join('\n')}\n\nIf this was you, no action is needed. If it was not, reset your password straight away and contact your administrator.`;
    const html = `<p>Hi ${escapeHtml(name)},</p><p>The password for your ${escapeHtml(config.appName)} account (<strong>${escapeHtml(user.email)}</strong>) was just ${how === 'reset' ? 'reset' : 'changed'}. You have been signed out on all devices.</p><ul>${details.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul><p>If this was you, no action is needed. <strong>If it was not</strong>, reset your password straight away and contact your administrator.</p>`;
    return this.send({ to: user.email, subject, text, html });
  },
};

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export default mailService;
