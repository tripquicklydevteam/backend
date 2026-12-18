/**
 * Website forms → contact message (admin: Enquiries → Contact messages).
 *   enquiry      enquiry form: tour / hotel / general
 *   callback     "Get a Call Back?" on a tour or hotel page (mobile number only)
 *   custom-tour  "Customized Tour" on the home page
 */
const text = (v, max = 120) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');
const date = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(v));
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
};
const count = (v, max) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n >= 0 ? Math.min(n, max) : null; };

export const FORMS = ['enquiry', 'callback', 'custom-tour'];

/** The website asks for name and phone only, whatever the settings of the contact form require. */
export const FIELD_RULES = { email: 'hidden', phone: 'required', place: 'hidden', message: 'required' };

/** → { name, phone_no, message, website, source } for the contact form plugin. */
export function toContact(body = {}) {
  const form = FORMS.includes(body.form) ? body.form : 'enquiry';
  const page = /^\/[a-z0-9/-]*$/i.test(text(body.page)) ? text(body.page) : '/';
  const out = { name: text(body.name, 101), phone_no: text(body.phone, 31), website: text(body.website), source: `Website ${page}` };

  if (form === 'callback') {
    const about = text(body.about, 200);
    return { ...out, name: 'Call back request', phone_no: text(body.mobile, 31), message: `Call back request${about ? ` about: ${about}` : ''}` };
  }

  const type = form === 'custom-tour' ? 'custom' : ['tour', 'hotel', 'general'].includes(body.type) ? body.type : 'tour';
  if (type === 'general') {
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 1000) : '';
    return { ...out, message: query ? `General enquiry\n\n${query}` : '' };
  }

  const rows = [{ custom: 'Customized tour enquiry', tour: 'Tour enquiry', hotel: 'Hotel enquiry' }[type]];
  if (type === 'hotel') rows.push(['Location', text(body.location || body.from)]);
  else rows.push(['Starting city', text(body.from)], ['Going to', text(body.to)]);
  rows.push(['Start date', date(body.start)], ['End date', date(body.end)]);
  const adults = count(body.adults, 99);
  const children = count(body.children, 99);
  if (adults !== null) rows.push(['Guests', `${adults} adult${adults === 1 ? '' : 's'}${children ? `, ${children} child${children === 1 ? '' : 'ren'}` : ''}`]);
  return { ...out, message: rows.filter((r) => typeof r === 'string' || r[1]).map((r) => (typeof r === 'string' ? r : `${r[0]}: ${r[1]}`)).join('\n') };
}
