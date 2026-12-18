/**
 * Contact form validation (server side — the API never trusts the browser or app).
 *
 *   validateContact(body, settings) → { values, errors }
 *     values: { name, email, phone, phoneDisplay, phoneCountry, phoneType, place, message }
 *     errors: { name: '…', email: '…', phone_no: '…', place: '…', message: '…', contact: '…' }
 *
 *   parsePhone('98765 43210')        → { e164: '+919876543210', display: '+91 98765 43210', country: '+91', type: 'mobile' }
 *   parsePhone('+44 20 7946 0958')   → { e164: '+442079460958', display: '+44 20 7946 0958', country: '+44', type: 'international' }
 */

export const FIELD_STATES = ['required', 'optional', 'hidden'];
export const LIMITS = { name: [2, 100], place: [2, 100], message: [10, 2000], email: 254 };

/** ITU-T E.164 country calling codes in use. */
const CODES = new Set(`1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98
211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 244 245 246 247 248 249 250 251 252 253 254 255
256 257 258 260 261 262 263 264 265 266 267 268 269 290 291 297 298 299 350 351 352 353 354 355 356 357 358 359 370 371 372 373 374 375 376 377 378 379 380 381 382
383 385 386 387 389 420 421 423 500 501 502 503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 670 672 673 674 675 676 677 678 679 680 681 682 683
685 686 687 688 689 690 691 692 850 852 853 855 856 870 880 881 882 883 886 888 960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 979 992 993 994
995 996 998`.split(/\s+/));

/** A few well-known names for the admin screen (the code itself is always shown). */
export const COUNTRY_NAMES = {
  '+91': 'India', '+1': 'USA / Canada', '+44': 'United Kingdom', '+971': 'UAE', '+966': 'Saudi Arabia', '+974': 'Qatar', '+968': 'Oman', '+965': 'Kuwait', '+973': 'Bahrain',
  '+61': 'Australia', '+64': 'New Zealand', '+65': 'Singapore', '+60': 'Malaysia', '+66': 'Thailand', '+62': 'Indonesia', '+977': 'Nepal', '+975': 'Bhutan', '+94': 'Sri Lanka',
  '+880': 'Bangladesh', '+960': 'Maldives', '+49': 'Germany', '+33': 'France', '+39': 'Italy', '+34': 'Spain', '+31': 'Netherlands', '+41': 'Switzerland', '+7': 'Russia / Kazakhstan',
  '+81': 'Japan', '+82': 'South Korea', '+86': 'China', '+852': 'Hong Kong', '+27': 'South Africa', '+254': 'Kenya', '+234': 'Nigeria', '+20': 'Egypt', '+90': 'Turkey', '+353': 'Ireland',
};

const CONTROL = new RegExp('[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F\\u200B-\\u200F\\u2028\\u2029\\uFEFF]', 'g');
const clean = (v) => String(v ?? '').replace(CONTROL, '');
const oneLine = (v) => clean(v).replace(/\s+/g, ' ').trim();

/** Indian number from 10 national digits. */
function indian(ten) {
  if (!/^[1-9]\d{9}$/.test(ten)) return null;
  const mobile = /^[6-9]/.test(ten);
  return { e164: `+91${ten}`, display: mobile ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : `+91 ${ten}`, country: '+91', type: mobile ? 'mobile' : 'landline' };
}

/** Returns the parsed number or { error }. */
export function parsePhone(input) {
  const raw = oneLine(input);
  if (!raw) return null;
  if (raw.length > 30) return { error: 'Phone number is too long.' };
  if (/[^\d\s+\-().]/.test(raw)) return { error: 'Use only digits, spaces, + - ( ) in the phone number.' };
  if (raw.lastIndexOf('+') > 0) return { error: 'The + sign can only be at the start of the number.' };
  let digits = raw.replace(/[^\d]/g, '');
  let plus = raw.startsWith('+');
  if (!plus && digits.startsWith('00')) { digits = digits.slice(2); plus = true; } // 00 44 … = +44 …
  if (/^(\d)\1+$/.test(digits)) return { error: 'Enter a real phone number.' };

  if (!plus) {
    // Numbers without a country code are treated as Indian: 98765 43210 · 098765 43210 · 91 98765 43210
    const ten = digits.length === 10 ? digits : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : null;
    const p = ten && indian(ten);
    if (p) return p;
    if (digits.length === 10) return { error: 'Indian numbers have 10 digits and do not start with 0.' };
    return { error: 'Enter a 10-digit Indian number, or add the country code for other countries (e.g. +44 20 7946 0958).' };
  }

  if (digits.startsWith('91')) {
    const p = indian(digits.slice(2));
    return p || { error: 'An Indian number (+91) needs 10 digits after +91, e.g. +91 98765 43210.' };
  }
  const code = [1, 2, 3].map((n) => digits.slice(0, n)).find((c) => CODES.has(c));
  if (!code) return { error: 'Unknown country code. Check the digits after the + sign.' };
  const national = digits.slice(code.length);
  if (digits.length < 8 || digits.length > 15 || national.length < 4) return { error: 'An international number has 8 to 15 digits including the country code.' };
  if (code === '1' && !/^[2-9]\d{2}[2-9]\d{6}$/.test(national)) return { error: 'A US / Canada number (+1) needs 10 digits, e.g. +1 415 555 0132.' };
  if (code === '44' && !/^[1-9]\d{8,9}$/.test(national)) return { error: 'A UK number (+44) needs 9–10 digits after +44 without the leading 0.' };
  if (code === '971' && !/^[1-9]\d{7,8}$/.test(national)) return { error: 'A UAE number (+971) needs 8–9 digits after +971 without the leading 0.' };
  const pretty = raw.replace(/^00/, '+').replace(/[().-]/g, ' ').replace(/\s+/g, ' ').trim();
  return { e164: `+${digits}`, display: pretty.startsWith('+') && pretty.includes(' ') && pretty.replace(/\D/g, '') === digits ? pretty : `+${code} ${national}`, country: `+${code}`, type: 'international' };
}

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const TYPOS = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'yahooo.com': 'yahoo.com', 'yaho.com': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'outlok.com': 'outlook.com', 'rediffmail.co': 'rediffmail.com' };

export function checkEmail(input) {
  const v = oneLine(input).toLowerCase();
  if (!v) return { value: null };
  if (v.length > LIMITS.email) return { error: 'Email address is too long.' };
  const [local, domain] = [v.slice(0, v.lastIndexOf('@')), v.slice(v.lastIndexOf('@') + 1)];
  if (!EMAIL_RE.test(v) || local.length > 64 || local.startsWith('.') || local.endsWith('.') || v.includes('..') || !/\.[a-z]{2,}$/.test(domain)) {
    return { error: 'Enter a valid email address, e.g. name@example.com.' };
  }
  if (TYPOS[domain]) return { error: `Did you mean ${local}@${TYPOS[domain]}?` };
  return { value: v };
}

const LINK_RE = /(https?:\/\/|www\.)\S+/gi;
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;
const PLACE_RE = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'’()/&-]*$/u;

/** Read a field by any of its accepted names (phone_no, phoneNo, phone…). */
const pick = (body, ...keys) => { for (const k of keys) if (body?.[k] !== undefined && body[k] !== null) return body[k]; return undefined; };
const tooLong = (v) => typeof v === 'string' && v.length > 5000;

export function validateContact(body = {}, settings = {}) {
  const fields = { email: 'optional', phone: 'optional', place: 'optional', message: 'required', ...(settings.fields || {}) };
  const errors = {};
  const values = { name: null, email: null, phone: null, phoneDisplay: null, phoneCountry: null, phoneType: null, place: null, message: null };
  const raw = {
    name: pick(body, 'name', 'full_name', 'fullName'),
    email: pick(body, 'email', 'email_address'),
    phone: pick(body, 'phone_no', 'phoneNo', 'phone', 'mobile'),
    place: pick(body, 'place', 'city', 'location'),
    message: pick(body, 'message', 'msg', 'comments'),
  };
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && typeof v !== 'string' && typeof v !== 'number') errors[k === 'phone' ? 'phone_no' : k] = 'Must be text.';
    else if (tooLong(v)) errors[k === 'phone' ? 'phone_no' : k] = 'Too long.';
  }
  if (Object.keys(errors).length) return { values, errors };

  // Name — always required
  const name = oneLine(raw.name);
  if (!name) errors.name = 'Name is required.';
  else if (name.length < LIMITS.name[0]) errors.name = `Name must be at least ${LIMITS.name[0]} characters.`;
  else if (name.length > LIMITS.name[1]) errors.name = `Name can be at most ${LIMITS.name[1]} characters.`;
  else if (!NAME_RE.test(name)) errors.name = 'Name can contain only letters, spaces and . \' -';
  else values.name = name;

  // Email
  if (fields.email !== 'hidden') {
    const e = checkEmail(raw.email);
    if (e.error) errors.email = e.error;
    else if (!e.value && fields.email === 'required') errors.email = 'Email is required.';
    else values.email = e.value;
  }

  // Phone (Indian + international)
  if (fields.phone !== 'hidden') {
    const p = parsePhone(raw.phone);
    if (p?.error) errors.phone_no = p.error;
    else if (!p && fields.phone === 'required') errors.phone_no = 'Phone number is required.';
    else if (p) Object.assign(values, { phone: p.e164, phoneDisplay: p.display, phoneCountry: p.country, phoneType: p.type });
  }

  // At least one way to reply
  if (settings.requireReplyChannel !== false && fields.email !== 'hidden' && fields.phone !== 'hidden'
    && !values.email && !values.phone && !errors.email && !errors.phone_no) {
    errors.contact = 'Enter your email or phone number so we can reply.';
    errors.email = errors.email || 'Enter your email or phone number.';
  }

  // Place
  if (fields.place !== 'hidden') {
    const place = oneLine(raw.place);
    if (!place) { if (fields.place === 'required') errors.place = 'Place is required.'; }
    else if (place.length < LIMITS.place[0]) errors.place = `Place must be at least ${LIMITS.place[0]} characters.`;
    else if (place.length > LIMITS.place[1]) errors.place = `Place can be at most ${LIMITS.place[1]} characters.`;
    else if (!PLACE_RE.test(place)) errors.place = 'Place can contain letters, numbers, spaces and , . - ( ) /';
    else values.place = place;
  }

  // Message
  if (fields.message !== 'hidden') {
    const message = clean(raw.message).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const maxLinks = Number.isInteger(settings.maxLinks) ? settings.maxLinks : 2;
    if (!message) { if (fields.message === 'required') errors.message = 'Message is required.'; }
    else if (message.length < LIMITS.message[0]) errors.message = `Message must be at least ${LIMITS.message[0]} characters.`;
    else if (message.length > LIMITS.message[1]) errors.message = `Message can be at most ${LIMITS.message[1]} characters (now ${message.length}).`;
    else if (/<\s*\/?\s*(script|iframe|object|embed|style|a|img)\b/i.test(message)) errors.message = 'HTML is not allowed in the message.';
    else if ((message.match(LINK_RE) || []).length > maxLinks) errors.message = maxLinks ? `Please include at most ${maxLinks} link${maxLinks === 1 ? '' : 's'}.` : 'Links are not allowed in the message.';
    else values.message = message;
  }

  return { values, errors };
}
