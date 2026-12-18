/**
 * Email & SMS notifications (MSG91). When something happens (an entry is created / updated / deleted, an order is
 * placed or cancelled, a payment comes in, a hotel booking changes, a referral is rewarded, an agent is paid …),
 * every enabled rule for that event sends its Email and / or SMS template to its recipients.
 *
 *  Super Admin only ("in the Super Admin's hands"): the master switch, the Email / SMS channels, MSG91 credentials,
 *  live vs test sending, switching rules on / off, and the shield.
 *  Shield: test mode, outside Production only to test numbers, quiet hours for SMS, daily SMS cap, per-recipient
 *  caps, duplicate protection, Indian mobiles only, retries with back-off, full delivery log.
 *  The team (Notifications → update) edits templates and prepares rules; a new rule starts switched off.
 */
import { Op } from 'sequelize';
import { ValidationError, HttpError, notFound } from '../../services/errors.js';
import { render, placeholders, flatten } from './render.js';
import { sendFlow, toMsisdn } from './msg91.js';
import { isDemoPhone } from '../../services/demoContacts.js';
import { EVENTS, COMMON_SAMPLE } from './events.js';

export const LOG_STATUSES = { queued: 'Queued', sent: 'Sent', failed: 'Failed', skipped: 'Stopped by shield', test: 'Test (not sent)' };
export const RECIPIENT_TYPES = { contact: 'Person in the event', actor: 'User who made the change', role: 'Users with a role', team: 'Team contacts (settings)', emails: 'These emails', phones: 'These mobile numbers' };
export const DEFAULT_SETTINGS = {
  enabled: false, // master switch — nothing is sent while off
  email: true,
  sms: false,
  smsMode: 'test', // test = log only · live = send through MSG91
  msg91: { authKey: '', senderId: '', country: '91' },
  testNumbers: [], // outside Production SMS go only to these (others logged as test)
  teamEmails: [],
  teamPhones: [],
  limits: { smsPerDay: 500, smsPerRecipientDay: 5, emailPerRecipientHour: 20, dedupeMinutes: 10 },
  quiet: { enabled: true, from: '21:00', to: '08:00' }, // SMS waits until the quiet hours end (TRAI: promotional; we apply to all)
  allowInternational: false,
  layout: { color: '#4f46e5', footer: 'TripQuickly · You receive this email because of your booking or account with us.' },
};

const clean = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const listOf = (v) => [].concat(v || []).flatMap((x) => String(x).split(/[\n,;]/)).map((s) => s.trim()).filter(Boolean);
const maskEmail = (e) => { const [u, dmn] = String(e).split('@'); return dmn ? `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${dmn}` : e; };
const maskPhone = (p) => (String(p).length > 6 ? `${String(p).slice(0, 4)}${'•'.repeat(String(p).length - 7)}${String(p).slice(-3)}` : p);
export const maskRecipient = (channel, r) => (channel === 'email' ? maskEmail(r) : maskPhone(r));
export const isSuper = (user) => user?.role?.code === 'super-admin';

/**
 * @param {object} d
 *  models, config(), setConfig(c), mail(m) → Promise, fetch (optional), seal / open (secrets),
 *  helpers(): { contentInfo, customer, statusLabel, walletName, adminUrl, site }, users(roleId) → [{ email }],
 *  isProd(), audit(p), now() (tests)
 */
export function createNotifyService(d) {
  const { NotifyEmailTemplate, NotifySmsTemplate, NotifyRule, NotifyLog } = d.models;
  const audit = d.audit || (async () => {});
  const now = () => (d.now ? d.now() : new Date());
  const fail = (errors) => { throw new ValidationError(errors, Object.values(errors)[0]); };
  let pending = Promise.resolve();

  // ── settings (Super Admin) ──────────────────────────────────────────────────
  function settings() {
    const c = d.config()?.settings || {};
    return {
      ...DEFAULT_SETTINGS, ...c,
      msg91: { ...DEFAULT_SETTINGS.msg91, ...(c.msg91 || {}) }, limits: { ...DEFAULT_SETTINGS.limits, ...(c.limits || {}) },
      quiet: { ...DEFAULT_SETTINGS.quiet, ...(c.quiet || {}) }, layout: { ...DEFAULT_SETTINGS.layout, ...(c.layout || {}) },
      testNumbers: c.testNumbers || [], teamEmails: c.teamEmails || [], teamPhones: c.teamPhones || [],
    };
  }
  /** Settings for the page: the MSG91 key is never shown. */
  function publicSettings() { const s = settings(); return { ...s, msg91: { ...s.msg91, authKey: '', hasKey: Boolean(s.msg91.authKey) } }; }
  async function saveSettings(body = {}, actor) {
    if (!isSuper(actor)) throw new HttpError(403, 'Only a Super Admin can change notification settings.');
    const on = (v) => v === true || v === 'on' || v === 'true' || v === '1';
    const errors = {};
    const int = (k, v, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) { errors[k] = `Enter a whole number from ${min} to ${max}.`; return min; } return n; };
    const prev = settings();
    const key = String(body.msg91?.authKey ?? '').trim();
    const senderId = String(body.msg91?.senderId ?? '').trim().toUpperCase();
    if (senderId && !/^[A-Z]{6}$/.test(senderId)) errors['msg91.senderId'] = 'A DLT sender ID has exactly 6 letters, e.g. TRIPQK.';
    if (key && !/^[A-Za-z0-9]{16,64}$/.test(key)) errors['msg91.authKey'] = 'The MSG91 auth key is 16–64 letters and numbers.';
    const country = String(body.msg91?.country ?? '91').replace(/\D/g, '').slice(0, 4) || '91';
    const testNumbers = listOf(body.testNumbers).map((p) => ({ p, m: toMsisdn(p, country) }));
    if (testNumbers.some((x) => !x.m)) errors.testNumbers = `“${testNumbers.find((x) => !x.m).p}” is not a mobile number.`;
    const teamEmails = listOf(body.teamEmails).map((e) => e.toLowerCase());
    if (teamEmails.some((e) => !EMAIL_RE.test(e))) errors.teamEmails = 'One of the team emails is not valid.';
    const teamPhones = listOf(body.teamPhones).map((p) => ({ p, m: toMsisdn(p, country) }));
    if (teamPhones.some((x) => !x.m)) errors.teamPhones = `“${teamPhones.find((x) => !x.m).p}” is not a mobile number.`;
    const time = (k, v) => { const t = String(v || ''); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) errors[k] = 'Use 24-hour time, e.g. 21:00.'; return t; };
    const color = String(body.layout?.color || '#4f46e5');
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) errors['layout.color'] = 'Use a colour like #4f46e5.';
    const next = {
      enabled: on(body.enabled), email: on(body.email), sms: on(body.sms), smsMode: body.smsMode === 'live' ? 'live' : 'test',
      msg91: { authKey: key ? (d.seal ? d.seal(key) : key) : prev.msg91.authKey, senderId, country },
      testNumbers: testNumbers.map((x) => x.m), teamEmails, teamPhones: teamPhones.map((x) => x.m),
      limits: { smsPerDay: int('limits.smsPerDay', body.limits?.smsPerDay, 0, 1_000_000), smsPerRecipientDay: int('limits.smsPerRecipientDay', body.limits?.smsPerRecipientDay, 1, 100), emailPerRecipientHour: int('limits.emailPerRecipientHour', body.limits?.emailPerRecipientHour, 1, 1000), dedupeMinutes: int('limits.dedupeMinutes', body.limits?.dedupeMinutes, 0, 1440) },
      quiet: { enabled: on(body.quiet?.enabled), from: time('quiet.from', body.quiet?.from), to: time('quiet.to', body.quiet?.to) },
      allowInternational: on(body.allowInternational),
      layout: { color, footer: clean(body.layout?.footer, 500) },
    };
    if (body.removeKey === 'on') next.msg91.authKey = '';
    if (next.sms && next.smsMode === 'live' && !next.msg91.authKey) errors['msg91.authKey'] = 'Add the MSG91 auth key before sending live SMS.';
    if (Object.keys(errors).length) fail(errors);
    await d.setConfig({ ...d.config(), settings: next });
    const { msg91, ...shown } = next;
    await audit({ action: 'notifications.settings', user: actor, entityType: 'notify-settings', entityLabel: 'Notification settings', after: { ...shown, msg91: { senderId: msg91.senderId, country: msg91.country, authKey: msg91.authKey ? 'set' : 'not set' } } });
    return publicSettings();
  }

  // ── templates ───────────────────────────────────────────────────────────────
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  function templateErrors(kind, v) {
    const errors = {};
    if (v.name.length < 2) errors.name = 'Give the template a name.';
    if (!/^[a-z0-9][a-z0-9-]{1,79}$/.test(v.key)) errors.key = 'Use 2–80 lower-case letters, numbers and dashes.';
    if (kind === 'email') {
      if (v.subject.length < 2) errors.subject = 'Enter a subject.';
      if (String(v.html).trim().length < 2) errors.html = 'Write the email.';
      if (/<script|javascript:|on\w+\s*=/i.test(v.html)) errors.html = 'Scripts and event handlers are not allowed in emails.';
    } else {
      if (v.templateId && !/^[A-Za-z0-9_-]{6,64}$/.test(v.templateId)) errors.templateId = 'Copy the template ID from MSG91 (letters and numbers).';
      if (v.senderId && !/^[A-Z]{6}$/.test(v.senderId)) errors.senderId = 'A DLT sender ID has exactly 6 letters.';
      v.variables.forEach((x, i) => { if (!/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(x.name)) errors[`variables.${i}.name`] = 'Use the MSG91 variable name, e.g. var1 or name.'; });
      if (new Set(v.variables.map((x) => x.name)).size !== v.variables.length) errors.variables = 'Each variable name once.';
    }
    return errors;
  }
  async function saveTemplate(kind, id, body = {}, actor) {
    const M = kind === 'email' ? NotifyEmailTemplate : NotifySmsTemplate;
    const row = id ? await M.findByPk(id) : null;
    if (id && !row) throw notFound('Template');
    const v = { name: clean(body.name, 150), key: slug(body.key || body.name), enabled: body.enabled === 'on' || body.enabled === true };
    if (kind === 'email') Object.assign(v, { subject: clean(body.subject, 250), html: String(body.html || '').slice(0, 100_000), useLayout: body.useLayout === 'on' || body.useLayout === true });
    else Object.assign(v, { templateId: clean(body.templateId, 64) || null, senderId: clean(body.senderId, 6).toUpperCase() || null, body: String(body.body || '').slice(0, 2000),
      variables: [].concat(body.variables || []).map((x) => ({ name: clean(x?.name, 31), value: String(x?.value ?? '').slice(0, 300) })).filter((x) => x.name || x.value) });
    const errors = templateErrors(kind, v);
    const taken = await M.findOne({ where: { key: v.key }, paranoid: false });
    if (taken && taken.id !== row?.id) errors.key = 'Another template already uses this key.';
    if (Object.keys(errors).length) fail(errors);
    let out;
    if (row) { Object.assign(row, v, { updatedById: actor?.id || null }); out = await row.save(); } else out = await M.create({ ...v, updatedById: actor?.id || null });
    await audit({ action: `notifications.${kind}Template`, user: actor, entityType: `notify-${kind}-template`, entityId: out.id, entityLabel: out.name });
    return out;
  }

  /** Branded email around a body. */
  function layout(html, { title = '' } = {}) {
    const s = settings();
    const site = d.helpers().site;
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:${s.layout.color};padding:18px 24px;color:#ffffff;font-size:20px;font-weight:bold">${esc(site.name)}</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.6">${html}</td></tr>
<tr><td style="padding:16px 24px;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb">${esc(s.layout.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  }
  const htmlToText = (h) => String(h).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|h\d|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();

  function renderEmail(t, data) {
    const subject = render(t.subject, data).text.slice(0, 250);
    const body = render(t.html, data, { html: true });
    const html = t.useLayout ? layout(body.text, { title: subject }) : body.text;
    return { subject, html, text: htmlToText(body.text), missing: [...new Set([...render(t.subject, data).missing, ...body.missing])] };
  }
  function renderSms(t, data) {
    const vars = {}; const missing = new Set();
    for (const v of t.variables || []) { const r = render(v.value, data); r.missing.forEach((m) => missing.add(m)); vars[v.name] = r.text.slice(0, 30); } // DLT: 30 characters per variable
    const text = String(t.body || '').replace(/##\s*([A-Za-z][A-Za-z0-9_]*)\s*##/g, (_, n) => vars[n] ?? '').replace(/\{#var#\}/g, '…');
    return { vars, text, missing: [...missing] };
  }
  const eventData = (key, data, actor) => ({ ...COMMON_SAMPLE, site: d.helpers().site, actor: actor ? { name: [actor.firstname, actor.lastname].filter(Boolean).join(' ') || actor.email, email: actor.email } : { name: 'System', email: null }, today: new Date().toISOString().slice(0, 10), ...data });
  /** Example data for an event (preview). */
  const sampleFor = (key) => ({ ...COMMON_SAMPLE, site: d.helpers().site, event: EVENTS[key]?.label || 'Test', ...(EVENTS[key]?.sample || {}) });
  function variablesFor(key) { return flatten(sampleFor(key)); }

  // ── rules ───────────────────────────────────────────────────────────────────
  async function saveRule(id, body = {}, actor) {
    const row = id ? await NotifyRule.findByPk(id) : null;
    if (id && !row) throw notFound('Rule');
    const errors = {};
    const event = EVENTS[body.event] ? body.event : null;
    if (!event) errors.event = 'Choose when this rule sends.';
    const v = {
      name: clean(body.name, 150) || (event ? EVENTS[event].label : ''), event, filterValue: clean(body.filterValue, 120) || null,
      email: body.email === 'on' || body.email === true, sms: body.sms === 'on' || body.sms === true,
      emailTemplateId: Number(body.emailTemplateId) || null, smsTemplateId: Number(body.smsTemplateId) || null,
      recipients: [].concat(body.recipients || []).map((r) => ({ type: RECIPIENT_TYPES[r?.type] ? r.type : null, value: clean(r?.value, 1000) })).filter((r) => r.type),
    };
    if (!v.email && !v.sms) errors.email = 'Send an email, an SMS or both.';
    if (v.email && !(v.emailTemplateId && (await NotifyEmailTemplate.findByPk(v.emailTemplateId)))) errors.emailTemplateId = 'Choose the email template.';
    if (v.sms && !(v.smsTemplateId && (await NotifySmsTemplate.findByPk(v.smsTemplateId)))) errors.smsTemplateId = 'Choose the SMS template.';
    if (!v.recipients.length) errors.recipients = 'Add at least one recipient.';
    for (const [i, r] of v.recipients.entries()) {
      if (r.type === 'contact' && event && !EVENTS[event].contacts?.[r.value]) errors[`recipients.${i}`] = 'Choose who in the event receives it.';
      if (r.type === 'emails' && (!listOf(r.value).length || listOf(r.value).some((e) => !EMAIL_RE.test(e)))) errors[`recipients.${i}`] = 'Enter valid email addresses, separated by commas.';
      if (r.type === 'phones' && (!listOf(r.value).length || listOf(r.value).some((p) => !toMsisdn(p, settings().msg91.country)))) errors[`recipients.${i}`] = 'Enter valid mobile numbers, separated by commas.';
      if (r.type === 'role' && !(Number(r.value) > 0)) errors[`recipients.${i}`] = 'Choose the role.';
    }
    if (Object.keys(errors).length) fail(errors);
    let out;
    if (row) { Object.assign(row, v, { updatedById: actor?.id || null }); out = await row.save(); } else out = await NotifyRule.create({ ...v, enabled: false, createdById: actor?.id || null });
    await audit({ action: row ? 'notifications.rule.update' : 'notifications.rule.create', user: actor, entityType: 'notify-rule', entityId: out.id, entityLabel: out.name, after: { event: out.event, filter: out.filterValue, email: out.email, sms: out.sms } });
    return out;
  }
  /** Super Admin only. */
  async function setRuleEnabled(rule, enabled, actor) {
    if (!isSuper(actor)) throw new HttpError(403, 'Only a Super Admin can switch notification rules on or off.');
    Object.assign(rule, { enabled: Boolean(enabled), enabledAt: enabled ? now() : rule.enabledAt, enabledById: actor?.id || null });
    await rule.save();
    await audit({ action: enabled ? 'notifications.rule.on' : 'notifications.rule.off', user: actor, entityType: 'notify-rule', entityId: rule.id, entityLabel: rule.name });
    return rule;
  }

  // ── the event → messages ─────────────────────────────────────────────────────
  /** Who receives it: [{ channel, to, name }] */
  async function recipientsOf(rule, built, payload) {
    const s = settings();
    const out = [];
    const add = (channel, to, name = null) => { if (to) out.push({ channel, to: String(to).trim(), name }); };
    for (const r of rule.recipients || []) {
      if (r.type === 'contact') { const c = built.contacts?.[r.value]; if (c) { add('email', c.email, c.name); add('sms', c.phone, c.name); } }
      if (r.type === 'actor') { const u = payload.user || payload.actor; if (u?.email) add('email', u.email, [u.firstname, u.lastname].filter(Boolean).join(' ') || null); }
      if (r.type === 'role') for (const u of await d.users(Number(r.value))) add('email', u.email, u.name);
      if (r.type === 'team') { s.teamEmails.forEach((e) => add('email', e)); s.teamPhones.forEach((p) => add('sms', p)); }
      if (r.type === 'emails') listOf(r.value).forEach((e) => add('email', e));
      if (r.type === 'phones') listOf(r.value).forEach((p) => add('sms', p));
    }
    const seen = new Set();
    return out.filter((x) => { const k = `${x.channel}:${x.to.toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  /** An event happened: queue the messages of every enabled rule. Never throws. */
  async function handle(eventKey, payload = {}) {
    try {
      const s = settings();
      if (!s.enabled) return [];
      const def = EVENTS[eventKey];
      if (!def) return [];
      const rules = await NotifyRule.findAll({ where: { event: eventKey, enabled: true } });
      if (!rules.length) return [];
      const built = await def.build(payload, d.helpers());
      const data = eventData(eventKey, { event: def.label, ...built.data }, payload.user || payload.actor || null);
      const created = [];
      for (const rule of rules) {
        if (rule.filterValue && String(rule.filterValue) !== String(built.filterValue ?? '')) continue;
        const people = await recipientsOf(rule, built, payload);
        if (rule.email && s.email) {
          const t = await NotifyEmailTemplate.findByPk(rule.emailTemplateId);
          if (t?.enabled) {
            const m = renderEmail(t, data);
            for (const p of people.filter((x) => x.channel === 'email' && EMAIL_RE.test(x.to))) created.push(await NotifyLog.create({ channel: 'email', event: eventKey, ruleId: rule.id, templateId: t.id, recipient: p.to.toLowerCase(), subject: m.subject, body: m.html, textBody: m.text, status: 'queued', attempts: 0, ref: built.ref || null, test: false }));
          }
        }
        if (rule.sms && s.sms) {
          const t = await NotifySmsTemplate.findByPk(rule.smsTemplateId);
          if (t?.enabled) {
            const m = renderSms(t, data);
            for (const p of people.filter((x) => x.channel === 'sms')) {
              const msisdn = toMsisdn(p.to, s.msg91.country);
              created.push(await NotifyLog.create({ channel: 'sms', event: eventKey, ruleId: rule.id, templateId: t.id, recipient: msisdn || String(p.to).slice(0, 40), body: m.text, vars: m.vars, providerTemplateId: t.templateId, senderId: t.senderId || s.msg91.senderId || null, status: msisdn ? 'queued' : 'skipped', reason: msisdn ? null : 'Not a valid mobile number.', attempts: 0, ref: built.ref || null, test: false }));
            }
          }
        }
      }
      if (created.length) { pending = pending.then(() => processAll(created.filter((x) => x.status === 'queued'))).catch((err) => console.error('[notifications]', err.message)); }
      return created;
    } catch (err) {
      console.error(`[notifications] ${eventKey}:`, err.message);
      return [];
    }
  }
  /** Wait for queued sending (tests, shutdown). */
  const flush = () => pending;

  // ── shield & sending ─────────────────────────────────────────────────────────
  const startOfDay = () => { const x = now(); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); };
  /** End of quiet hours if now is inside them (local time), else null. */
  function quietUntil() {
    const s = settings();
    if (!s.quiet.enabled) return null;
    const t = now(); const mins = t.getHours() * 60 + t.getMinutes();
    const [fh, fm] = s.quiet.from.split(':').map(Number); const [th, tm] = s.quiet.to.split(':').map(Number);
    const from = fh * 60 + fm; const to = th * 60 + tm;
    const inside = from > to ? mins >= from || mins < to : mins >= from && mins < to;
    if (!inside) return null;
    const until = new Date(t); until.setHours(th, tm, 0, 0);
    if (until <= t) until.setDate(until.getDate() + 1);
    return until;
  }
  async function shield(log) {
    const s = settings();
    if (!s.enabled && !log.test) return { stop: 'skipped', reason: 'Notifications are switched off (Super Admin).' };
    if (log.channel === 'email') {
      if (!s.email && !log.test) return { stop: 'skipped', reason: 'Email channel is switched off.' };
      const hour = new Date(now().getTime() - 3600_000);
      const recent = await NotifyLog.count({ where: { channel: 'email', recipient: log.recipient, status: { [Op.in]: ['sent', 'test'] }, sentAt: { [Op.gte]: hour } } });
      if (recent >= s.limits.emailPerRecipientHour) return { stop: 'skipped', reason: `More than ${s.limits.emailPerRecipientHour} emails to this address in an hour.` };
    } else {
      if (!s.sms && !log.test) return { stop: 'skipped', reason: 'SMS channel is switched off.' };
      if (!log.recipient || !/^\d{11,15}$/.test(log.recipient)) return { stop: 'skipped', reason: 'Not a valid mobile number.' };
      if (!s.allowInternational && !log.recipient.startsWith(s.msg91.country || '91')) return { stop: 'skipped', reason: 'International numbers are not allowed (shield).' };
      const day = startOfDay();
      if (s.limits.smsPerDay >= 0 && (await NotifyLog.count({ where: { channel: 'sms', status: 'sent', sentAt: { [Op.gte]: day } } })) >= s.limits.smsPerDay) return { stop: 'skipped', reason: `Daily SMS limit of ${s.limits.smsPerDay} reached.` };
      if ((await NotifyLog.count({ where: { channel: 'sms', recipient: log.recipient, status: { [Op.in]: ['sent', 'test'] }, sentAt: { [Op.gte]: day } } })) >= s.limits.smsPerRecipientDay) return { stop: 'skipped', reason: `More than ${s.limits.smsPerRecipientDay} SMS to this number today.` };
      if (!log.test) { const q = quietUntil(); if (q) return { wait: q, reason: `Quiet hours — sends at ${s.quiet.to}.` }; }
    }
    if (!log.test && s.limits.dedupeMinutes > 0 && log.ref) {
      const since = new Date(now().getTime() - s.limits.dedupeMinutes * 60_000);
      const dup = await NotifyLog.findOne({ where: { id: { [Op.ne]: log.id }, channel: log.channel, recipient: log.recipient, templateId: log.templateId, ref: log.ref, status: { [Op.in]: ['sent', 'test'] }, sentAt: { [Op.gte]: since } } });
      if (dup) return { stop: 'skipped', reason: `Same message to the same person within ${s.limits.dedupeMinutes} minutes.` };
    }
    return null;
  }
  async function deliver(log) {
    const s = settings();
    if (log.channel === 'email') {
      await d.mail({ to: log.recipient, subject: log.subject, html: log.body, text: log.textBody || htmlToText(log.body || '') });
      return { ok: true };
    }
    // SMS: test mode, or outside Production to anyone but the test numbers → logged only.
    const testOnly = s.smsMode !== 'live' || (!d.isProd() && !s.testNumbers.includes(log.recipient));
    if (testOnly) return { ok: true, test: true, reason: s.smsMode !== 'live' ? 'SMS test mode — logged, not sent.' : 'Not Production — only test numbers get real SMS.' };
    if (await isDemoPhone(log.recipient)) return { ok: true, test: true, reason: 'Demo customer — logged, not sent.' };
    const key = d.open ? d.open(s.msg91.authKey) : s.msg91.authKey;
    return sendFlow({ authKey: key, templateId: log.providerTemplateId, mobile: log.recipient, vars: log.vars || {}, senderId: log.senderId, fetchImpl: d.fetch || globalThis.fetch });
  }
  /** Send one queued message (shield first). */
  async function process(log) {
    if (!['queued', 'failed'].includes(log.status)) return log;
    if (log.sendAfter && new Date(log.sendAfter) > now()) return log;
    const sh = await shield(log);
    if (sh?.stop) { Object.assign(log, { status: sh.stop, reason: sh.reason }); await log.save(); return log; }
    if (sh?.wait) { Object.assign(log, { sendAfter: sh.wait, reason: sh.reason }); await log.save(); return log; }
    let r;
    try { r = await deliver(log); } catch (err) { r = { ok: false, error: err.message }; }
    log.attempts = (log.attempts || 0) + 1;
    if (r.ok) Object.assign(log, { status: r.test ? 'test' : 'sent', sentAt: now(), providerId: r.id || null, reason: r.reason || null, sendAfter: null });
    else Object.assign(log, { status: 'failed', reason: String(r.error || 'Failed').slice(0, 300), sendAfter: log.attempts < 3 ? new Date(now().getTime() + log.attempts * 5 * 60_000) : null });
    await log.save();
    return log;
  }
  async function processAll(list) { for (const l of list) await process(l); }
  /** Background: queued (quiet hours) and failed messages (retries 3×, 5 / 10 minutes apart). */
  async function sweep() {
    const due = (await NotifyLog.findAll({ where: { status: { [Op.in]: ['queued', 'failed'] } }, order: [['id', 'ASC']], limit: 200 }))
      .filter((l) => (l.status === 'queued' || (l.attempts < 3 && l.sendAfter)) && (!l.sendAfter || new Date(l.sendAfter) <= now()));
    await processAll(due);
    return due.length;
  }
  async function retry(log, actor) {
    if (!['failed', 'skipped'].includes(log.status)) throw new HttpError(409, 'Only failed or stopped messages can be sent again.');
    Object.assign(log, { status: 'queued', reason: `Sent again by ${actor?.email || 'the team'}`, sendAfter: null, attempts: 0 });
    await log.save();
    return process(log);
  }

  /** "Send test" from a template page — to one address / number, with example data. */
  async function sendTest(kind, template, to, actor) {
    const s = settings();
    const data = sampleFor(template._event || 'wc.orderCreated');
    if (kind === 'email') {
      if (!EMAIL_RE.test(String(to || ''))) fail({ to: 'Enter an email address.' });
      const m = renderEmail(template, data);
      const log = await NotifyLog.create({ channel: 'email', event: 'test', templateId: template.id, recipient: String(to).toLowerCase(), subject: `[Test] ${m.subject}`, body: m.html, textBody: m.text, status: 'queued', attempts: 0, test: true, createdById: actor?.id || null });
      return process(log);
    }
    const msisdn = toMsisdn(to, s.msg91.country);
    if (!msisdn) fail({ to: 'Enter a mobile number.' });
    const m = renderSms(template, data);
    const log = await NotifyLog.create({ channel: 'sms', event: 'test', templateId: template.id, recipient: msisdn, body: m.text, vars: m.vars, providerTemplateId: template.templateId, senderId: template.senderId || s.msg91.senderId || null, status: 'queued', attempts: 0, test: true, createdById: actor?.id || null });
    return process(log);
  }

  // ── lists, numbers ───────────────────────────────────────────────────────────
  async function logs({ channel = '', status = '', event = '', q = '', page = 1, perPage = 50 } = {}) {
    const where = {};
    if (['email', 'sms'].includes(channel)) where.channel = channel;
    if (LOG_STATUSES[status]) where.status = status;
    if (event) where.event = event;
    const qq = clean(q, 100);
    if (qq) where[Op.or] = [{ recipient: { [Op.like]: `%${qq.toLowerCase().replace(/[^\w@.+-]/g, '')}%` } }, { subject: { [Op.like]: `%${qq}%` } }, { ref: { [Op.like]: `%${qq}%` } }];
    const [rows, total] = await Promise.all([NotifyLog.findAll({ where, order: [['id', 'DESC']], limit: perPage, offset: (page - 1) * perPage }), NotifyLog.count({ where })]);
    const counts = {}; for (const k of Object.keys(LOG_STATUSES)) counts[k] = await NotifyLog.count({ where: { status: k } });
    return { rows, total, counts };
  }
  async function dashboard({ days = 14 } = {}) {
    const since = new Date(startOfDay().getTime() - (days - 1) * 86_400_000);
    const all = await NotifyLog.findAll({ where: { createdAt: { [Op.gte]: since } }, attributes: ['channel', 'status', 'event', 'createdAt', 'sentAt'] });
    const key = (dt) => { const x = new Date(dt); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    const perDay = Array.from({ length: days }, (_, i) => { const dt = new Date(since.getTime() + i * 86_400_000); const k = key(dt); const rows = all.filter((r) => key(r.createdAt) === k && ['sent', 'test'].includes(r.status)); return { date: k, email: rows.filter((r) => r.channel === 'email').length, sms: rows.filter((r) => r.channel === 'sms').length }; });
    const today = key(now());
    const t = all.filter((r) => key(r.createdAt) === today);
    const byStatus = Object.fromEntries(Object.keys(LOG_STATUSES).map((k) => [k, all.filter((r) => r.status === k).length]));
    const byEvent = {};
    for (const r of all.filter((x) => ['sent', 'test'].includes(x.status))) byEvent[r.event] = (byEvent[r.event] || 0) + 1;
    const s = settings();
    return {
      perDay, byStatus,
      byEvent: Object.entries(byEvent).map(([k, v]) => ({ label: EVENTS[k]?.label || (k === 'test' ? 'Test messages' : k), value: v })).sort((a, b) => b.value - a.value).slice(0, 8),
      today: { email: t.filter((r) => r.channel === 'email' && r.status === 'sent').length, sms: t.filter((r) => r.channel === 'sms' && r.status === 'sent').length, test: t.filter((r) => r.status === 'test').length, failed: t.filter((r) => r.status === 'failed').length, skipped: t.filter((r) => r.status === 'skipped').length },
      smsCap: s.limits.smsPerDay,
      failures: await NotifyLog.findAll({ where: { status: 'failed' }, order: [['id', 'DESC']], limit: 8 }),
      queued: await NotifyLog.count({ where: { status: 'queued' } }),
      rules: { total: await NotifyRule.count(), on: await NotifyRule.count({ where: { enabled: true } }) },
    };
  }

  // ── starter templates & rules (switched off) ────────────────────────────────
  async function seed() {
    if (await NotifyEmailTemplate.count({ paranoid: false })) return false;
    const E = (key, name, subject, html) => NotifyEmailTemplate.create({ key, name, subject, html, useLayout: true, enabled: true });
    const S = (key, name, body, variables) => NotifySmsTemplate.create({ key, name, templateId: null, senderId: null, body, variables, enabled: true });
    const btn = (url, label) => `<p><a href="${url}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${label}</a></p>`;
    const e = {
      orderReceived: await E('order-received', 'Package order received (customer)', 'Your booking {{order.number}} is received', '<p>Hi {{order.customerName|first|default:"there"}},</p><p>Thank you for booking with {{site.name}}. Your order <strong>{{order.number}}</strong> is received.</p><p>Travel date: <strong>{{order.travelDate|date}}</strong><br>Total: <strong>{{order.total|money}}</strong><br>Paid: {{order.amountPaid|money}} · Balance: {{order.balance|money}}</p><p>We will contact you with the next steps.</p>'),
      orderStatus: await E('order-status', 'Package order status (customer)', 'Your booking {{order.number}} is now {{to}}', '<p>Hi {{order.customerName|first|default:"there"}},</p><p>The status of your booking <strong>{{order.number}}</strong> changed from {{from}} to <strong>{{to}}</strong>.</p><p>Total: {{order.total|money}} · Paid: {{order.amountPaid|money}}</p>'),
      payment: await E('payment-received', 'Payment received (customer)', 'We received {{payment.amount|money}} for {{order.number}}', '<p>Hi {{order.customerName|first|default:"there"}},</p><p>We received your payment of <strong>{{payment.amount|money}}</strong> for booking {{order.number}}.</p><p>Balance still to pay: <strong>{{order.balance|money}}</strong></p>'),
      hotel: await E('hotel-booking', 'Hotel booking made (guest)', 'Your stay at {{booking.hotelName}} — {{booking.number}}', '<p>Hi {{booking.customerName|first|default:"there"}},</p><p>Your booking <strong>{{booking.number}}</strong> at <strong>{{booking.hotelName}}</strong> is {{booking.statusLabel}}.</p><p>Check-in {{booking.checkIn|date}} · Check-out {{booking.checkOut|date}} · {{booking.nights}} night(s), {{booking.rooms}} room(s)<br>Total {{booking.total|money}} · Paid {{booking.amountPaid|money}}</p>'),
      hotelStatus: await E('hotel-status', 'Hotel booking status (guest)', 'Your hotel booking {{booking.number}} is now {{to}}', '<p>Hi {{booking.customerName|first|default:"there"}},</p><p>Your booking {{booking.number}} at {{booking.hotelName}} changed from {{from}} to <strong>{{to}}</strong>.</p>'),
      wallet: await E('wallet-credit', 'TripQuickly Wallet credit (customer)', '{{wallet.amount|money}} added to your {{wallet.name}}', '<p>Hi {{customer.firstName|default:"there"}},</p><p><strong>{{wallet.amount|money}}</strong> was added to your {{wallet.name}} ({{wallet.reason}}). Your balance is now <strong>{{wallet.balance|money}}</strong>, ready for your next package or hotel booking.</p>'),
      refSender: await E('referral-sender', 'Referral reward (sender)', 'You earned {{referral.referrerReward|money}} for referring {{referee.firstName|default:"a friend"}}', '<p>Hi {{referrer.firstName|default:"there"}},</p><p>{{referee.firstName|default:"Your friend"}} booked with your code <strong>{{referral.code}}</strong>. <strong>{{referral.referrerReward|money}}</strong> is now in your {{referral.wallet}}.</p>'),
      refReceiver: await E('referral-receiver', 'Referral reward (receiver)', 'Welcome reward: {{referral.refereeReward|money}} in your {{referral.wallet}}', '<p>Hi {{referee.firstName|default:"there"}},</p><p>Thanks for joining with code {{referral.code}}. <strong>{{referral.refereeReward|money}}</strong> is now in your {{referral.wallet}} for your next booking.</p>'),
      agentBooking: await E('agent-booking', 'New booking with agent code (agent)', 'New booking {{booking.number}} with your code', '<p>Hi {{agent.firstName}},</p><p>{{booking.customerName}} booked {{booking.title}} ({{booking.number}}) with your code. Commission: <strong>{{booking.commission|money}}</strong> (pending).</p>'),
      agentPayout: await E('agent-payout', 'Agent commission paid (agent)', 'Commission paid — {{payout.number}}', '<p>Hi {{agent.firstName}},</p><p>We paid <strong>{{payout.net|money}}</strong> (commission {{payout.gross|money}}, TDS {{payout.tds|money}}). Reference: {{payout.reference}}.</p>'),
      contact: await E('contact-team', 'New enquiry (team)', 'New enquiry {{message.reference}} from {{message.name}}', '<p><strong>{{message.name}}</strong> ({{message.email}} · {{message.phone}}, {{message.place}}) wrote:</p><blockquote style="border-left:3px solid #e5e7eb;margin:0;padding:4px 12px">{{message.message}}</blockquote>'),
      content: await E('content-change', 'Content changed (team)', '{{contentType.name}} “{{entry.title}}” — {{event}}', '<p>{{actor.name}} changed <strong>{{entry.title}}</strong> ({{contentType.name}}, #{{entry.id}}).</p>' + btn('{{entry.adminUrl}}', 'Open in the admin')),
    };
    const s = {
      order: await S('order-received-sms', 'Order received (SMS)', 'Dear ##var1##, your TripQuickly booking ##var2## for ##var3## is received. Total Rs ##var4##.', [{ name: 'var1', value: '{{order.customerName|first}}' }, { name: 'var2', value: '{{order.number}}' }, { name: 'var3', value: '{{order.travelDate|date}}' }, { name: 'var4', value: '{{order.total}}' }]),
      cancelled: await S('order-cancelled-sms', 'Order cancelled (SMS)', 'Dear ##var1##, your TripQuickly booking ##var2## is cancelled. Refund details are in your email.', [{ name: 'var1', value: '{{order.customerName|first}}' }, { name: 'var2', value: '{{order.number}}' }]),
      payment: await S('payment-received-sms', 'Payment received (SMS)', 'Received Rs ##var1## for booking ##var2##. Balance Rs ##var3##. - TripQuickly', [{ name: 'var1', value: '{{payment.amount}}' }, { name: 'var2', value: '{{order.number}}' }, { name: 'var3', value: '{{order.balance}}' }]),
      hotel: await S('hotel-booking-sms', 'Hotel booking (SMS)', 'Dear ##var1##, booking ##var2## at ##var3## for ##var4## is confirmed. - TripQuickly', [{ name: 'var1', value: '{{booking.customerName|first}}' }, { name: 'var2', value: '{{booking.number}}' }, { name: 'var3', value: '{{booking.hotelName}}' }, { name: 'var4', value: '{{booking.checkIn|date}}' }]),
      hotelCancelled: await S('hotel-cancelled-sms', 'Hotel booking cancelled (SMS)', 'Dear ##var1##, your hotel booking ##var2## is cancelled. - TripQuickly', [{ name: 'var1', value: '{{booking.customerName|first}}' }, { name: 'var2', value: '{{booking.number}}' }]),
      wallet: await S('wallet-credit-sms', 'Wallet credit (SMS)', 'Rs ##var1## added to your TripQuickly Wallet. Balance Rs ##var2##.', [{ name: 'var1', value: '{{wallet.amount}}' }, { name: 'var2', value: '{{wallet.balance}}' }]),
      payout: await S('agent-payout-sms', 'Agent payout (SMS)', 'Dear ##var1##, commission Rs ##var2## paid. Ref ##var3##. - TripQuickly', [{ name: 'var1', value: '{{agent.firstName}}' }, { name: 'var2', value: '{{payout.net}}' }, { name: 'var3', value: '{{payout.reference}}' }]),
    };
    const R = (name, event, opts) => NotifyRule.create({ name, event, filterValue: opts.filter || null, email: Boolean(opts.e), sms: Boolean(opts.s), emailTemplateId: opts.e?.id || null, smsTemplateId: opts.s?.id || null, recipients: opts.to, enabled: false });
    const customer = [{ type: 'contact', value: 'customer' }];
    await R('Package order placed → customer', 'wc.orderCreated', { e: e.orderReceived, s: s.order, to: customer });
    await R('Package order cancelled → customer', 'wc.orderStatusChanged', { filter: 'cancelled', e: e.orderStatus, s: s.cancelled, to: customer });
    await R('Payment received → customer', 'wc.paymentReceived', { e: e.payment, s: s.payment, to: customer });
    await R('Hotel booking made → guest', 'hotel.bookingCreated', { e: e.hotel, s: s.hotel, to: customer });
    await R('Hotel booking cancelled → guest', 'hotel.bookingStatus', { filter: 'cancelled', e: e.hotelStatus, s: s.hotelCancelled, to: customer });
    await R('Wallet credited → customer', 'wc.walletChanged', { filter: 'credit', e: e.wallet, s: s.wallet, to: customer });
    await R('Referral rewarded → sender', 'referral.rewarded', { e: e.refSender, to: [{ type: 'contact', value: 'referrer' }] });
    await R('Referral rewarded → receiver', 'referral.rewarded', { e: e.refReceiver, to: [{ type: 'contact', value: 'referee' }] });
    await R('Agent booking → agent', 'agents.booking', { e: e.agentBooking, to: [{ type: 'contact', value: 'agent' }] });
    await R('Agent commission paid → agent', 'agents.payoutPaid', { e: e.agentPayout, s: s.payout, to: [{ type: 'contact', value: 'agent' }] });
    await R('Enquiry received → team', 'contact.received', { e: e.contact, to: [{ type: 'team' }] });
    await R('Entry created (any type) → team', 'content.created', { e: e.content, to: [{ type: 'team' }] });
    await R('Entry deleted permanently → team', 'content.deleted', { e: e.content, to: [{ type: 'team' }] });
    return true;
  }

  return {
    settings, publicSettings, saveSettings, saveTemplate, renderEmail, renderSms, layout, sampleFor, variablesFor, placeholders,
    saveRule, setRuleEnabled, recipientsOf, handle, flush, process, sweep, retry, sendTest, logs, dashboard, seed, quietUntil,
  };
}

export default createNotifyService;
