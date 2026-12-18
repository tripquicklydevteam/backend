/**
 * Admin-driven validation & messages (Store → Validation)
 * ───────────────────────────────────────────────────────
 * 1. Form rules — for the booking and customer forms (package checkout, travellers, hotel guest, customer):
 *    per field: required on/off, minimum / maximum (length, or value for numbers), a format (preset or own pattern)
 *    and the error message for each rule. They run on top of the built-in checks (valid phone, valid email…).
 * 2. System messages — the texts customers see for common situations (booking closed, sold out, wallet, cancel…),
 *    with {placeholders}. An empty text means the default.
 * Content-Type Builder fields have their own error messages (field → Advanced → Error messages).
 */
import { ValidationError } from '../../services/errors.js';

export const PATTERNS = {
  lettersSpaces: { label: 'Letters and spaces only', regex: "^[A-Za-z\\u00C0-\\u024F .'-]+$" },
  indianMobile: { label: 'Indian mobile (10 digits, starts 6–9)', regex: '^(\\+?91[\\s-]?)?0?[6-9]\\d{4}[\\s-]?\\d{5}$' },
  indianPincode: { label: 'Indian PIN code (6 digits)', regex: '^[1-9][0-9]{5}$' },
  pan: { label: 'PAN (ABCDE1234F)', regex: '^[A-Z]{5}[0-9]{4}[A-Z]$' },
  passport: { label: 'Indian passport (A1234567)', regex: '^[A-PR-WYa-pr-wy][1-9]\\d{6}$' },
  alphanumeric: { label: 'Letters and numbers only', regex: '^[A-Za-z0-9]+$' },
  custom: { label: 'My own pattern (regular expression)', regex: null },
};

/** Forms and their fields (defaults keep today's behaviour). type: text | email | number */
export const FORMS = {
  checkout: {
    label: 'Package booking — customer', where: 'Website / app checkout and manual orders (billing).',
    fields: {
      firstName: { label: 'First name', required: true, max: 80 },
      lastName: { label: 'Last name', max: 80 },
      email: { label: 'Email', type: 'email', max: 190 },
      phone: { label: 'Phone', required: true, locked: ['required'] },
      address1: { label: 'Address', max: 200 },
      city: { label: 'City', max: 100 },
      state: { label: 'State', max: 100 },
      postcode: { label: 'PIN / postcode', max: 20 },
    },
  },
  traveller: {
    label: 'Package booking — travellers', where: 'Each traveller of a package booking.',
    fields: {
      name: { label: 'Traveller name', max: 120 },
      age: { label: 'Age', type: 'number', min: 0, max: 120 },
      gender: { label: 'Gender', max: 20 },
    },
  },
  hotelGuest: {
    label: 'Hotel booking — guest', where: 'Website / app hotel bookings and the front desk.',
    fields: {
      name: { label: 'Guest name', required: true, min: 2, max: 160, locked: ['required'] },
      email: { label: 'Email', type: 'email', max: 190 },
      phone: { label: 'Phone', required: true, locked: ['required'] },
      specialRequests: { label: 'Special requests', max: 2000 },
    },
  },
  customer: {
    label: 'Customers (admin form)', where: 'Add / edit a customer in WooCommerce → Customers.',
    fields: {
      firstName: { label: 'First name', required: true, max: 100, locked: ['required'] },
      lastName: { label: 'Last name', max: 100 },
      email: { label: 'Email', type: 'email', max: 190 },
      phone: { label: 'Phone', required: true, locked: ['required'] },
      company: { label: 'Company', max: 150 },
      postcode: { label: 'PIN / postcode', max: 20 },
    },
  },
};

export const RULE_MESSAGES = {
  required: '{label} is required.',
  min: '{label} must be at least {min} characters.',
  max: '{label} can be at most {max} characters.',
  minNumber: '{label} must be at least {min}.',
  maxNumber: '{label} can be at most {max}.',
  pattern: '{label} is not in the right format.',
};

/** System messages customers see: key → { group, label, text (default), vars } */
export const MESSAGES = {
  'cart.empty': { group: 'Booking', label: 'Cart is empty', text: 'Your cart is empty.' },
  'booking.closedGroup': { group: 'Booking', label: 'Group date closed (booking window)', text: 'Online booking for {date} has closed (it closes {days} days before travel). Please contact us to book.', vars: ['date', 'days'] },
  'booking.closedPersonal': { group: 'Booking', label: 'Personal date too close (booking window)', text: 'Online booking closes {days} days before travel — choose a travel date from {earliest}, or contact us to book.', vars: ['days', 'earliest'] },
  'booking.soldOut': { group: 'Booking', label: 'Travel date sold out', text: '{date} is sold out.', vars: ['date', 'left'] },
  'checkout.paymentMethod': { group: 'Booking', label: 'No payment method chosen', text: 'Choose a payment method: {methods}.', vars: ['methods'] },
  'checkout.terms': { group: 'Booking', label: 'Terms not accepted', text: 'Please accept the terms and conditions.' },
  'checkout.travellers': { group: 'Booking', label: 'Traveller names missing', text: 'Enter the names of all {count} travellers.', vars: ['count'] },
  'contact.phoneRequired': { group: 'Contact', label: 'Phone missing', text: 'Enter the mobile / phone number.' },
  'payment.notSetUp': { group: 'Payment', label: 'Online payment not set up', text: 'Online payment is not set up — please pay at our office.' },
  'payment.nothingDue': { group: 'Payment', label: 'Nothing to pay', text: 'Nothing is due on this booking.' },
  'payment.paidInFull': { group: 'Payment', label: 'Already paid', text: 'This booking is paid in full.' },
  'wallet.low': { group: 'Wallet', label: 'Not enough balance', text: 'Not enough money in your {wallet} (balance {balance}).', vars: ['balance', 'wallet'] },
  'wallet.empty': { group: 'Wallet', label: 'No wallet money', text: 'There is no money in your {wallet}.', vars: ['wallet'] },
  'wallet.frozen': { group: 'Wallet', label: 'Wallet on hold', text: 'Your {wallet} is on hold. Please contact us.', vars: ['wallet'] },
  'wallet.notAllowed': { group: 'Wallet', label: 'Wallet not allowed for this booking', text: 'Your {wallet} cannot be used for this booking.', vars: ['wallet'] },
  'wallet.minWithdrawal': { group: 'Wallet', label: 'Below minimum withdrawal', text: 'The minimum withdrawal from your {wallet} is {min}.', vars: ['min', 'wallet'] },
  'wallet.noWithdrawals': { group: 'Wallet', label: 'Withdrawals off', text: 'Withdrawals are not available — use your {wallet} balance for your next booking.', vars: ['wallet'] },
  'cancel.notOnline': { group: 'Cancellation', label: 'Online cancellation off', text: 'This booking cannot be cancelled online. Please contact us.' },
  'cancel.notAllowed': { group: 'Cancellation', label: 'Cannot be cancelled', text: 'This booking can no longer be cancelled.', vars: ['status'] },
  'hotel.cancelNotOnline': { group: 'Cancellation', label: 'Hotel: cannot cancel online', text: 'This booking can no longer be cancelled online. Please contact us.' },
};

const fill = (t, vars = {}) => String(t).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));

export function createValidation({ ctx, wc }) {
  const cfg = () => ctx.config();
  const stored = () => cfg().validation || {};

  /** Rules of a form: defaults + admin changes. */
  function rules(form) {
    const def = FORMS[form];
    if (!def) return {};
    const saved = stored().forms?.[form] || {};
    return Object.fromEntries(Object.entries(def.fields).map(([k, d]) => {
      const s = saved[k] || {};
      const r = { ...d, ...s, label: d.label, type: d.type || 'text', locked: d.locked || [] };
      for (const l of r.locked) r[l] = d[l]; // e.g. phone is always required
      r.messages = { ...(s.messages || {}) };
      return [k, r];
    }));
  }

  /** System message text (admin text or default) with {vars} filled in. */
  function text(key, vars = {}) {
    const m = MESSAGES[key];
    const own = stored().messages?.[key];
    return fill(own && String(own).trim() ? own : m ? m.text : key, vars);
  }

  /**
   * Check values against a form's rules. keyOf(field) → error key (e.g. 'billing.firstName').
   * Returns errors (only for fields that have no error yet in `existing`).
   */
  function check(form, values, { keyOf = (k) => k, existing = {}, skip = [] } = {}) {
    const errors = {};
    for (const [k, r] of Object.entries(rules(form))) {
      if (skip.includes(k)) continue;
      const key = keyOf(k);
      if (existing[key] || errors[key]) continue;
      const raw = values[k];
      const empty = raw === undefined || raw === null || String(raw).trim() === '';
      const vars = { label: r.label, min: r.min, max: r.max };
      const say = (rule, fallbackKey = rule) => fill(r.messages[rule] || RULE_MESSAGES[fallbackKey], vars);
      if (empty) { if (r.required) errors[key] = say('required'); continue; }
      const v = String(raw).trim();
      if (r.type === 'number') {
        const n = Number(v);
        if (r.min !== undefined && r.min !== null && r.min !== '' && n < Number(r.min)) errors[key] = say('min', 'minNumber');
        else if (r.max !== undefined && r.max !== null && r.max !== '' && n > Number(r.max)) errors[key] = say('max', 'maxNumber');
      } else {
        if (r.min !== undefined && r.min !== null && r.min !== '' && v.length < Number(r.min)) errors[key] = say('min');
        else if (r.max !== undefined && r.max !== null && r.max !== '' && v.length > Number(r.max)) errors[key] = say('max');
      }
      if (errors[key]) continue;
      const pattern = r.pattern === 'custom' ? r.regex : PATTERNS[r.pattern]?.regex;
      if (pattern) {
        let re = null;
        try { re = new RegExp(pattern); } catch { re = null; }
        if (re && !re.test(v)) errors[key] = say('pattern');
      }
    }
    return errors;
  }

  /** Save from the admin page. body: { forms: { form: { field: { required, min, max, pattern, regex, messages } } }, messages: { key: text } } */
  async function save(body = {}, actor = null) {
    const errors = {};
    const forms = {};
    const on = (v) => v === true || v === 'on' || v === 'true';
    const num = (v) => (v === '' || v === undefined || v === null ? null : Number(v));
    for (const [form, def] of Object.entries(FORMS)) {
      forms[form] = {};
      for (const [k, d] of Object.entries(def.fields)) {
        // A field not sent keeps what it has (only the forms on the page are changed).
        if (!body.forms?.[form]?.[k]) { const keep = stored().forms?.[form]?.[k]; if (keep) forms[form][k] = keep; continue; }
        const x = body.forms[form][k];
        const r = { required: (d.locked || []).includes('required') ? d.required : on(x.required), min: num(x.min), max: num(x.max), pattern: PATTERNS[x.pattern] ? x.pattern : '', regex: String(x.regex || '').trim().slice(0, 300), messages: {} };
        const p = `forms.${form}.${k}`;
        if (r.min !== null && (!Number.isFinite(r.min) || r.min < 0)) errors[`${p}.min`] = `${def.label} → ${d.label}: minimum must be 0 or more.`;
        if (r.max !== null && (!Number.isFinite(r.max) || r.max < 0)) errors[`${p}.max`] = `${def.label} → ${d.label}: maximum must be 0 or more.`;
        if (r.min !== null && r.max !== null && r.min > r.max) errors[`${p}.max`] = `${def.label} → ${d.label}: maximum is below the minimum.`;
        if (d.type !== 'number' && r.max !== null && d.max && r.max > d.max) errors[`${p}.max`] = `${def.label} → ${d.label}: at most ${d.max} characters can be stored.`;
        if (r.pattern === 'custom') {
          if (!r.regex) errors[`${p}.regex`] = `${def.label} → ${d.label}: write the pattern, or choose another format.`;
          else { try { new RegExp(r.regex); } catch { errors[`${p}.regex`] = `${def.label} → ${d.label}: the pattern is not a valid regular expression.`; } }
        }
        for (const m of ['required', 'min', 'max', 'pattern']) { const t = String(x.messages?.[m] || '').trim(); if (t) r.messages[m] = t.slice(0, 300); }
        forms[form][k] = r;
      }
    }
    const messages = {};
    for (const key of Object.keys(MESSAGES)) { const t = String(body.messages?.[key] || '').trim(); if (t) messages[key] = t.slice(0, 500); }
    if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
    const next = { forms, messages };
    await ctx.setConfig({ ...cfg(), validation: next });
    await wc.audit({ action: 'validation.update', user: actor, entityType: 'wc-settings', entityLabel: 'Validation & messages', after: { forms: Object.keys(forms), messages: Object.keys(messages) } });
    return next;
  }

  return { rules, text, check, save, FORMS, MESSAGES, PATTERNS, RULE_MESSAGES };
}
