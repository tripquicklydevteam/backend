/**
 * Sends a customer OTP code. Provider (derived from OTP_ENABLED / OTP_BYPASS, see app/config/index.js):
 *   none   — nothing can be sent (sign-in without OTP; password reset is unavailable)
 *   bypass — Development only: nothing is sent and any code of the right length is accepted (auth.js).
 *            The code itself is never written anywhere.
 *   msg91  — SMS through the MSG91 Flow API with the auth key of Email & SMS settings (stored encrypted)
 *           and the template CUSTOMER_OTP_MSG91_TEMPLATE_ID (default 66156552d6fc054e8c17da22:
 *           "Hi ##var1## , ##var2## is the OTP for Login. OTP valid for ##var3## Minutes. …" → var1 name,
 *           var2 code, var3 minutes valid). Outside Production only the test numbers of
 *           Email & SMS settings receive an SMS (same shield as the notifications).
 * The code is never stored or logged anywhere else (not in the notification log).
 */
import { sendFlow } from '../../notifications/msg91.js';

export const maskPhone = (e164) => {
  const s = String(e164 || '');
  if (s.length < 8) return '••••';
  return `${s.slice(0, 5)}•••••${s.slice(-3)}`; // +9198•••••210
};

/** Template variables: name (var1), code (var2), minutes valid (var3). DLT variables take up to 30 characters. */
export function otpVars(cfg, { code, name }) {
  const vars = {};
  const first = String(name || '').trim().split(/\s+/)[0].replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 30);
  if (cfg.msg91NameVar) vars[cfg.msg91NameVar] = first || 'Customer';
  vars[cfg.msg91OtpVar || 'var2'] = String(code);
  if (cfg.msg91MinutesVar) vars[cfg.msg91MinutesVar] = String(Math.max(1, Math.ceil((Number(cfg.otpTtlSeconds) || 300) / 60)));
  return vars;
}

/**
 * @param {object} d  cfg() → config.customer, isProd() → boolean, msg91() → { authKey, senderId, testNumbers[] },
 *                    isDemoPhone(mobile) → Promise<boolean> (demo data, never gets an SMS on Production), log(line) (default console.info), fetchImpl (tests)
 */
export function createSender(d) {
  const log = d.log || ((line) => console.info(line));
  return {
    /** → { ok, delivery: 'logged' | 'sent', ref?, error? } — never throws. */
    async send({ phoneE164, code, purpose, name = null }) {
      const cfg = d.cfg();
      if (cfg.otpProvider === 'bypass') {
        // Development only (config refuses OTP_BYPASS elsewhere; checked again here). No SMS, no code in the log.
        if (d.appEnv?.() !== 'development') return { ok: false, error: 'OTP bypass is only allowed in Development.' };
        log(`[customer-otp] ${purpose}: no SMS sent to ${maskPhone(phoneE164)} (Development, OTP_BYPASS=true — any ${cfg.otpLength}-digit code is accepted).`);
        return { ok: true, delivery: 'bypass' };
      }
      if (cfg.otpProvider === 'log') {
        return { ok: false, error: 'CUSTOMER_OTP_PROVIDER=log is no longer used — use OTP_BYPASS=true in Development.' };
      }
      if (cfg.otpProvider === 'msg91') {
        const m = d.msg91() || {};
        const mobile = String(phoneE164).replace(/^\+/, '');
        if (!d.isProd() && !(m.testNumbers || []).includes(mobile)) {
          return { ok: false, error: 'Outside Production, OTP SMS go only to the test numbers in Email & SMS settings.', status: 422 };
        }
        if (d.isProd() && await d.isDemoPhone?.(mobile)) return { ok: false, error: 'This number belongs to the demo data — no SMS is sent to it on Production.', status: 422 };
        const vars = otpVars(cfg, { code, name });
        const r = await sendFlow({ authKey: m.authKey, templateId: cfg.msg91TemplateId, mobile, vars, senderId: m.senderId || null, fetchImpl: d.fetchImpl || globalThis.fetch });
        return r.ok ? { ok: true, delivery: 'sent', ref: r.id || null } : { ok: false, error: r.error || 'MSG91 did not accept the SMS.' };
      }
      return { ok: false, error: 'OTP sending is switched off (CUSTOMER_OTP_PROVIDER=none).' };
    },
  };
}

export default createSender;
