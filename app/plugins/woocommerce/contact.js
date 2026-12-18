/**
 * Customer contact rules (packages & hotels, admin forms and the Store / Hotel APIs):
 *   Phone — required: Indian (98765 43210) or international with + and the country code.
 *   Email — optional; when given it must be valid.
 *   WhatsApp — "this phone number is on WhatsApp" (default yes); if not, an optional separate WhatsApp number.
 */
import { parsePhone, checkEmail } from '../contact-form/validate.js';

const yes = (v) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1 || v === 'yes';
const no = (v) => v === false || v === 'false' || v === 'off' || v === '0' || v === 0 || v === 'no';

/**
 * input = { email, phone, whatsappSame, whatsapp } → { values: { email ('' when none), phone (display), phoneE164, whatsappSame, whatsapp, whatsappE164 }, errors }
 * keys = names to report errors under, e.g. { email: 'billing.email', phone: 'billing.phone', whatsapp: 'billing.whatsapp' }.
 */
export function contactInput(input = {}, { keys = {}, phoneRequired = true } = {}) {
  // An HTML form sends a hidden "no" and, when ticked, "yes" too — the last one wins.
  if (Array.isArray(input.whatsappSame)) input = { ...input, whatsappSame: input.whatsappSame[input.whatsappSame.length - 1] };
  const errors = {};
  const k = { email: 'email', phone: 'phone', whatsapp: 'whatsapp', ...keys };
  const values = { email: '', phone: null, phoneE164: null, whatsappSame: true, whatsapp: null, whatsappE164: null };
  const em = checkEmail(input.email);
  if (em.error) errors[k.email] = em.error; else values.email = em.value || '';
  const ph = parsePhone(input.phone);
  if (!ph) { if (phoneRequired) errors[k.phone] = 'Enter the mobile / phone number.'; }
  else if (ph.error) errors[k.phone] = ph.error;
  else { values.phone = ph.display; values.phoneE164 = ph.e164; }
  // Not sent (e.g. an older app): "on WhatsApp" unless a separate WhatsApp number was given.
  values.whatsappSame = input.whatsappSame === undefined || input.whatsappSame === null || input.whatsappSame === '' ? !input.whatsapp : yes(input.whatsappSame) || !no(input.whatsappSame);
  if (!values.whatsappSame) {
    const wa = parsePhone(input.whatsapp);
    if (wa?.error) errors[k.whatsapp] = `WhatsApp: ${wa.error}`;
    else if (wa) { values.whatsapp = wa.display; values.whatsappE164 = wa.e164; }
  } else if (values.phone) { values.whatsapp = null; values.whatsappE164 = null; }
  return { values, errors };
}

/** The WhatsApp number to message (the phone itself when it is on WhatsApp). */
export const whatsappOf = (c) => (c?.whatsappSame === false ? c?.whatsapp || null : c?.phone || null);
/** wa.me link for a number in E.164 / display form. */
export const waLink = (num) => (num ? `https://wa.me/${String(num).replace(/\D/g, '')}` : null);
