/**
 * Contact Us form
 * ───────────────
 * Public API (React / Flutter / website):
 *   GET  /api/contact   → form settings (which fields are required, limits, texts)
 *   POST /api/contact   → { name*, email, phone_no, place, message } — validated on the server
 *        201 { data: { reference, message } } · 422 { error: { details: { errors: { field: '…' } } } } · 429 too many
 * Admin: Enquiries → Contact messages (read, mark replied, notes, Trash) and Contact form settings.
 * Permissions: "Contact messages" (read / update / delete) under Roles & Permissions.
 */
import cors from 'cors';
import { DataTypes, Model, Op } from 'sequelize';
import config from '../../config/index.js';
import { apiHeaders } from '../../middlewares/securityHeaders.js';
import { apiAuthenticate } from '../../middlewares/apiAuth.js';
import { clientIp, requestInfo } from '../../services/requestContext.js';
import { parseUserAgent } from '../../services/userAgent.js';
import mailService from '../../services/mailService.js';
import dataTransferService from '../../services/dataTransferService.js';
import { HttpError, ValidationError, forbidden, notFound } from '../../services/errors.js';
import { validateContact, FIELD_STATES, LIMITS, COUNTRY_NAMES } from './validate.js';

export const STATUSES = { new: 'New', read: 'Read', replied: 'Replied', spam: 'Spam' };
const SUBJECT = 'contact-messages';
const BASE = '/admin/plugins/contact-form';
const FIELD_LABELS = { email: 'Email', phone: 'Phone number', place: 'Place', message: 'Message' };

let models = null;

function defineModels(sequelize) {
  class ContactMessage extends Model {}
  ContactMessage.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    reference: { type: DataTypes.STRING(20), allowNull: true, unique: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    email: { type: DataTypes.STRING(254), allowNull: true },
    phone: { type: DataTypes.STRING(20), allowNull: true }, // E.164, e.g. +919876543210
    phoneDisplay: { type: DataTypes.STRING(30), allowNull: true }, // +91 98765 43210
    phoneCountry: { type: DataTypes.STRING(6), allowNull: true }, // +91
    phoneType: { type: DataTypes.STRING(16), allowNull: true }, // mobile | landline | international
    place: { type: DataTypes.STRING(100), allowNull: true },
    message: { type: DataTypes.TEXT, allowNull: true },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'new' },
    note: { type: DataTypes.TEXT, allowNull: true }, // internal note, never public
    ip: { type: DataTypes.STRING(64), allowNull: true },
    userAgent: { type: DataTypes.STRING(400), allowNull: true },
    device: { type: DataTypes.STRING(120), allowNull: true }, // "Chrome 131 · Android 14 · Mobile"
    source: { type: DataTypes.STRING(120), allowNull: true }, // page or app the form was sent from
    spamReason: { type: DataTypes.STRING(120), allowNull: true },
    readAt: { type: DataTypes.DATE, allowNull: true },
    repliedAt: { type: DataTypes.DATE, allowNull: true },
    handledById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, {
    sequelize, modelName: 'ContactMessage', tableName: 'contact_messages', underscored: true, paranoid: true,
    indexes: [{ fields: ['status'] }, { fields: ['email'] }, { fields: ['phone'] }, { fields: ['created_at'] }],
  });
  return { ContactMessage };
}

/** Simple in-memory limiter per IP: counts saved messages (typos don't lock people out). Resets on restart. */
const hits = new Map();
function tooMany(ip, max) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3_600_000);
  hits.set(ip, list);
  return list.length >= max ? Math.ceil((3_600_000 - (now - list[0])) / 60_000) : 0;
}
function countHit(ip) {
  const now = Date.now();
  hits.set(ip, [...(hits.get(ip) || []), now]);
  if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => now - t < 3_600_000)) hits.delete(k);
  return 0;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const snap = (m) => ({ name: m.name, email: m.email, phone: m.phone, place: m.place, status: m.status });

export default {
  name: 'contact-form',
  displayName: 'Contact Us Form',
  description: 'Contact form for your website and apps: name, email, phone (Indian and international), place and message, validated on the server, with spam protection, email alerts and an inbox for your team.',
  version: '1.0.0',
  icon: '✉️',
  settingsUrl: `${BASE}/settings`,
  apiMount: '/contact',
  apiSection: 'contact', // also at /api/:version/contact (API Endpoint Management)
  nav: [
    { label: 'Contact messages', url: BASE, iconName: 'mail', group: 'Enquiries', perm: ['read', SUBJECT] },
    { label: 'Contact form settings', url: `${BASE}/settings`, iconName: 'settings', group: 'Enquiries', perm: ['update', SUBJECT] },
  ],
  defaultConfig: {
    fields: { email: 'optional', phone: 'optional', place: 'optional', message: 'required' },
    requireReplyChannel: true, // email or phone needed when both are optional
    maxLinks: 2,
    perHour: 5, // messages per hour from one IP address
    notifyEmails: '', // comma-separated; empty = no email alert
    successMessage: 'Thank you! We have received your message and will get back to you within 24 hours.',
  },

  register(ctx) {
    models = defineModels(ctx.sequelize);
    Object.assign(ctx.models, models);
    ctx.permissionService.registerSubject({
      subject: SUBJECT, label: 'Contact messages', group: 'Enquiries',
      description: 'Messages sent with the Contact Us form. Update = mark read / replied / spam, add notes and change the form settings. Delete = move to the Trash and restore.',
      actions: ['read', 'update', 'delete'],
    });
  },

  async bootstrap(ctx) {
    const { hooks, permissionService } = ctx;
    hooks.register('dashboard.widgets', async ({ user }) => {
      if (!ctx.enabled() || !(await permissionService.can(user, 'read', SUBJECT))) return null;
      const { ContactMessage } = models;
      const [unread, latest] = await Promise.all([
        ContactMessage.count({ where: { status: 'new' } }),
        ContactMessage.findAll({ where: { status: { [Op.ne]: 'spam' } }, order: [['createdAt', 'DESC']], limit: 5 }),
      ]);
      return { id: 'contact-form', partial: 'plugins/contact-form/widget', data: { cfUnread: unread, cfLatest: latest } };
    }, { plugin: 'contact-form' });

    // Export (Import / Export) — messages come in through the form, so export only.
    const COLS = [['reference', 'Reference'], ['date', 'Received'], ['status', 'Status'], ['name', 'Name'], ['email', 'Email'], ['phone_no', 'Phone'], ['phone_country', 'Country code'],
      ['phone_type', 'Phone type'], ['place', 'Place'], ['message', 'Message'], ['note', 'Internal note'], ['replied_at', 'Replied at'], ['source', 'Sent from'], ['device', 'Device'], ['ip', 'IP']]
      .map(([key, label]) => ({ key, label }));
    dataTransferService.register({
      key: 'contact-messages', label: 'Contact messages', group: 'Enquiries', url: BASE, enabled: () => ctx.enabled(),
      description: 'Messages from the Contact Us form (the list’s tab, search and dates are kept). Export only.',
      canExport: (user) => permissionService.can(user, 'read', SUBJECT), canImport: async () => false,
      columns: () => COLS,
      pdfColumns: () => ['reference', 'date', 'status', 'name', 'email', 'phone_no', 'place', 'message'].map((k) => COLS.find((c) => c.key === k)),
      async rows({ query, limit }) {
        const { where, trash } = listWhere(query);
        const rows = await models.ContactMessage.findAll({ where, order: [['createdAt', 'DESC']], limit, paranoid: !trash });
        return rows.map((m) => ({
          reference: m.reference, date: m.createdAt, status: STATUSES[m.status] || m.status, name: m.name, email: m.email, phone_no: m.phoneDisplay || m.phone,
          phone_country: m.phoneCountry, phone_type: m.phoneType, place: m.place, message: m.message, note: m.note, replied_at: m.repliedAt, source: m.source, device: m.device, ip: m.ip,
        }));
      },
    });
  },

  // ── Admin ───────────────────────────────────────────────────────────────────
  routes(router, ctx) {
    const { permissionService, hooks } = ctx;
    const need = (action) => async (req, res, next) => ((await permissionService.can(req.user, action, SUBJECT)) ? next() : next(forbidden(`You do not have permission to ${action === 'read' ? 'view' : action} contact messages.`)));
    const say = (req, kind, msg) => req.flash && req.flash(kind, msg);
    const audit = (p) => hooks.run('audit.event', { category: 'contact', ...p, action: `contact.${p.action}` }).catch(() => {});
    router.use(async (req, res, next) => {
      res.locals.cfPerms = req.user ? {
        read: await permissionService.can(req.user, 'read', SUBJECT),
        update: await permissionService.can(req.user, 'update', SUBJECT),
        delete: await permissionService.can(req.user, 'delete', SUBJECT),
      } : {};
      res.locals.STATUSES = STATUSES;
      res.locals.COUNTRY_NAMES = COUNTRY_NAMES;
      next();
    });
    const find = async (id, { trashed = false } = {}) => {
      const m = await models.ContactMessage.findByPk(Number(id) || 0, { paranoid: !trashed });
      if (!m) throw notFound('Message');
      return m;
    };

    router.get('/', need('read'), async (req, res) => {
      const { ContactMessage } = models;
      const { where, trash, tab } = listWhere(req.query);
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = 25;
      const { rows, count } = await ContactMessage.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize, paranoid: !trash });
      const counts = {};
      for (const s of Object.keys(STATUSES)) counts[s] = await ContactMessage.count({ where: { status: s } });
      counts.trash = await ContactMessage.count({ where: { deletedAt: { [Op.ne]: null } }, paranoid: false });
      const q = String(req.query.q || '').slice(0, 100);
      const listQueryString = new URLSearchParams(Object.entries({ status: tab, q, from: req.query.from || '', to: req.query.to || '' }).filter(([, v]) => v)).toString();
      res.render(ctx.view('index'), {
        title: 'Contact messages', messages: rows, counts, tab, trash, q, from: req.query.from || '', to: req.query.to || '', listQueryString,
        pagination: { page, pageSize, total: count, pageCount: Math.max(1, Math.ceil(count / pageSize)) },
      });
    });

    router.get('/settings', need('update'), async (req, res) => res.render(ctx.view('settings'), { title: 'Contact form settings', cfg: ctx.config(), errors: {}, FIELD_STATES, FIELD_LABELS, apiUrl: `${config.appUrl || ''}/api/contact` }));
    router.post('/settings', need('update'), async (req, res) => {
      const b = req.body || {};
      const before = ctx.config();
      const errors = {};
      const fields = {};
      for (const k of Object.keys(FIELD_LABELS)) fields[k] = FIELD_STATES.includes(b[`field_${k}`]) ? b[`field_${k}`] : before.fields?.[k] || 'optional';
      const emails = String(b.notifyEmails || '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      const badEmail = emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));
      if (badEmail) errors.notifyEmails = `“${badEmail}” is not a valid email.`;
      if (emails.length > 10) errors.notifyEmails = 'At most 10 addresses.';
      const perHour = Number(b.perHour);
      if (!Number.isInteger(perHour) || perHour < 1 || perHour > 100) errors.perHour = 'Enter a number from 1 to 100.';
      const maxLinks = Number(b.maxLinks);
      if (!Number.isInteger(maxLinks) || maxLinks < 0 || maxLinks > 10) errors.maxLinks = 'Enter a number from 0 to 10.';
      const successMessage = String(b.successMessage || '').trim();
      if (!successMessage) errors.successMessage = 'Enter the text people see after sending.';
      else if (successMessage.length > 300) errors.successMessage = 'At most 300 characters.';
      if (fields.email === 'hidden' && fields.phone === 'hidden') errors.field_email = 'Keep email or phone so you can reply.';
      const next = { ...before, fields, notifyEmails: emails.join(', '), perHour, maxLinks, successMessage, requireReplyChannel: b.requireReplyChannel === 'on' };
      if (Object.keys(errors).length) {
        return res.status(422).render(ctx.view('settings'), { title: 'Contact form settings', cfg: { ...next, perHour: b.perHour, maxLinks: b.maxLinks }, errors, FIELD_STATES, FIELD_LABELS, apiUrl: `${config.appUrl || ''}/api/contact` });
      }
      await ctx.setConfig(next);
      const pick = (c) => ({ fields: c.fields, requireReplyChannel: c.requireReplyChannel, maxLinks: c.maxLinks, perHour: c.perHour, notifyEmails: c.notifyEmails, successMessage: c.successMessage });
      await audit({ action: 'settings', user: req.user, entityType: 'contact-form', entityLabel: 'Contact form settings', before: pick(before), after: pick(next), category: 'settings' });
      say(req, 'success', 'Contact form settings saved.');
      res.redirect(`${BASE}/settings`);
    });

    router.get('/:id', need('read'), async (req, res) => {
      const m = await find(req.params.id, { trashed: true });
      if (m.status === 'new' && !m.deletedAt && res.locals.cfPerms.update) {
        await m.update({ status: 'read', readAt: new Date(), handledById: m.handledById || req.user.id });
      }
      const others = m.email || m.phone
        ? await models.ContactMessage.findAll({ where: { id: { [Op.ne]: m.id }, [Op.or]: [m.email && { email: m.email }, m.phone && { phone: m.phone }].filter(Boolean) }, order: [['createdAt', 'DESC']], limit: 10 })
        : [];
      res.render(ctx.view('show'), { title: `Message from ${m.name}`, m, others, whatsapp: m.phone ? `https://wa.me/${m.phone.replace(/\D/g, '')}` : null });
    });

    router.post('/:id/status', need('update'), async (req, res) => {
      const m = await find(req.params.id);
      const to = String(req.body.status || '');
      if (!STATUSES[to]) throw new HttpError(400, 'Unknown status.');
      const from = m.status;
      await m.update({ status: to, repliedAt: to === 'replied' ? new Date() : m.repliedAt, readAt: m.readAt || new Date(), handledById: req.user.id, spamReason: to === 'spam' ? 'Marked by team' : null });
      await audit({ action: 'status', user: req.user, entityType: 'contact-message', entityId: m.id, entityLabel: `${m.reference} · ${m.name}`, before: { status: from }, after: { status: to } });
      say(req, 'success', `Marked as ${STATUSES[to].toLowerCase()}.`);
      res.redirect(req.body.back === 'list' ? BASE : `${BASE}/${m.id}`);
    });

    router.post('/:id/note', need('update'), async (req, res) => {
      const m = await find(req.params.id);
      const note = String(req.body.note || '').replace(/\r\n?/g, '\n').trim().slice(0, 5000) || null;
      const before = m.note;
      await m.update({ note });
      await audit({ action: 'note', user: req.user, entityType: 'contact-message', entityId: m.id, entityLabel: `${m.reference} · ${m.name}`, before: { note: before }, after: { note } });
      say(req, 'success', 'Note saved.');
      res.redirect(`${BASE}/${m.id}`);
    });

    router.post('/:id/trash', need('delete'), async (req, res) => {
      const m = await find(req.params.id);
      await m.update({ deletedById: req.user.id });
      await m.destroy();
      await audit({ action: 'trash', user: req.user, entityType: 'contact-message', entityId: m.id, entityLabel: `${m.reference} · ${m.name}`, before: snap(m) });
      say(req, 'success', `Message from ${m.name} moved to the Trash.`);
      res.redirect(BASE);
    });

    router.post('/:id/restore', need('delete'), async (req, res) => {
      const m = await find(req.params.id, { trashed: true });
      await m.restore();
      await m.update({ deletedById: null });
      await audit({ action: 'restore', user: req.user, entityType: 'contact-message', entityId: m.id, entityLabel: `${m.reference} · ${m.name}`, after: snap(m) });
      say(req, 'success', `Message from ${m.name} restored.`);
      res.redirect(`${BASE}/${m.id}`);
    });
  },

  // ── Public API: /api/contact ──────────────────────────────────────────────────
  apiRoutes(router, ctx) {
    const origins = config.security.corsOrigins;
    router.use(cors({
      origin(origin, cb) { if (!origin || origins.includes('*') || origins.includes(origin)) return cb(null, true); return cb(null, false); },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-secret', 'Accept-Version'],
      maxAge: 600,
    }));
    router.use(apiHeaders);
    router.use(apiAuthenticate);

    router.get('/', (req, res) => {
      const c = ctx.config();
      const fields = { name: 'required', ...c.fields };
      res.json({
        data: {
          fields: Object.fromEntries(Object.entries(fields).map(([k, state]) => [k === 'phone' ? 'phone_no' : k, state])),
          requireEmailOrPhone: c.requireReplyChannel !== false && fields.email !== 'hidden' && fields.phone !== 'hidden' && fields.email !== 'required' && fields.phone !== 'required',
          limits: { name: { min: LIMITS.name[0], max: LIMITS.name[1] }, place: { min: LIMITS.place[0], max: LIMITS.place[1] }, message: { min: LIMITS.message[0], max: LIMITS.message[1], maxLinks: c.maxLinks } },
          phone: { defaultCountry: '+91', accepts: '10-digit Indian numbers (with or without +91 / 0) or international numbers with + and the country code, e.g. +44 20 7946 0958' },
          honeypotField: 'website',
          successMessage: c.successMessage,
        },
      });
    });

    router.post('/', async (req, res) => {
      const { status, data } = await submitContact(ctx, req, req.body && typeof req.body === 'object' ? req.body : {}, ctx.config());
      res.status(status).json({ data });
    });
  },
};

/**
 * Check and save one message: POST /api/contact and the forms of the website (app/plugins/website).
 * → { status: 201 | 200 (sent before), data }; throws ValidationError (422) or HttpError 429.
 */
export async function submitContact(ctx, req, body, c) {
  const ip = clientIp(req);
  const wait = tooMany(ip, Number(c.perHour) || 5);
  if (wait) {
    req.res.set('Retry-After', String(wait * 60));
    throw new HttpError(429, `Too many messages from your network. Please try again in ${wait} minute${wait === 1 ? '' : 's'}.`);
  }
  const { values, errors } = validateContact(body, c);
  if (Object.keys(errors).length) throw new ValidationError(errors, 'Please fix the highlighted fields.');

  const { ContactMessage } = models;
  // Same person sending the same message again within a day → answer with the first one.
  const contact = [values.email && { email: values.email }, values.phone && { phone: values.phone }].filter(Boolean);
  if (contact.length) {
    const dup = await ContactMessage.findOne({ where: { [Op.or]: contact, message: values.message, createdAt: { [Op.gte]: new Date(Date.now() - 86_400_000) } } });
    if (dup) return { status: 200, data: { reference: dup.reference, message: c.successMessage, duplicate: true } };
  }

  const info = requestInfo(req);
  const ua = String(req.get('user-agent') || '').slice(0, 400);
  const d = parseUserAgent(ua, info.hints);
  const device = [d.browser && `${d.browser}${d.browserVersion ? ` ${String(d.browserVersion).split('.')[0]}` : ''}`, d.os && `${d.os}${d.osVersion ? ` ${d.osVersion}` : ''}`, d.deviceType && d.deviceType !== 'unknown' ? d.deviceType : null].filter(Boolean).join(' · ').slice(0, 120) || null;
  const honeypot = String(body.website ?? body.company_website ?? '').trim();
  const source = String(body.source || info.referer || info.origin || '').slice(0, 120) || null;

  const m = await ContactMessage.create({ ...values, status: honeypot ? 'spam' : 'new', spamReason: honeypot ? 'Hidden field was filled (bot)' : null, ip, userAgent: ua || null, device, source });
  countHit(ip);
  const reference = `CQ-${String(m.id).padStart(6, '0')}`;
  await m.update({ reference });

  await ctx.hooks.run('audit.event', { action: 'contact.received', category: 'contact', status: honeypot ? 'failure' : 'success', entityType: 'contact-message', entityId: m.id, entityLabel: `${reference} · ${m.name}`, meta: { place: m.place, phoneCountry: m.phoneCountry, spam: Boolean(honeypot) } }).catch(() => {});
  await ctx.hooks.run('contact.received', { message: m }).catch(() => {});
  if (!honeypot && c.notifyEmails) notify(c, m).catch((err) => console.error('[contact-form] email alert failed:', err.message));

  return { status: 201, data: { reference, message: c.successMessage } };
}

/** List filters shared by the inbox and the export. */
function listWhere(query = {}) {
  const tab = STATUSES[query.status] || query.status === 'trash' ? query.status : '';
  const trash = tab === 'trash';
  const where = {};
  if (trash) where.deletedAt = { [Op.ne]: null };
  else if (tab) where.status = tab;
  else where.status = { [Op.ne]: 'spam' }; // "All" hides spam
  const q = String(query.q || '').trim().slice(0, 100);
  if (q) {
    const digits = q.replace(/\D/g, '');
    where[Op.or] = [{ name: { [Op.like]: `%${q}%` } }, { email: { [Op.like]: `%${q.toLowerCase()}%` } }, { place: { [Op.like]: `%${q}%` } }, { message: { [Op.like]: `%${q}%` } }, { reference: { [Op.like]: `%${q.toUpperCase()}%` } },
      ...(digits.length >= 4 ? [{ phone: { [Op.like]: `%${digits.slice(-10)}%` } }] : [])];
  }
  const day = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? new Date(`${s}T00:00:00`) : null);
  const from = day(query.from);
  const to = day(query.to);
  if (from || to) where.createdAt = { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lt]: new Date(to.getTime() + 86_400_000) } : {}) };
  return { where, trash, tab };
}

async function notify(c, m) {
  const to = String(c.notifyEmails || '').split(/[\s,;]+/).filter(Boolean).join(', ');
  if (!to) return;
  const url = `${config.appUrl || ''}${BASE}/${m.id}`;
  const lines = [['Name', m.name], ['Email', m.email], ['Phone', m.phoneDisplay], ['Place', m.place], ['Reference', m.reference]].filter(([, v]) => v);
  const text = `New message from the Contact Us form\n\n${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${m.message || ''}\n\nOpen: ${url}`;
  const html = `<p><strong>New message from the Contact Us form</strong></p><table>${lines.map(([k, v]) => `<tr><td style="color:#666;padding-right:12px">${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>`
    + `<p style="white-space:pre-wrap;border-left:3px solid #ddd;padding-left:10px">${esc(m.message || '')}</p><p><a href="${esc(url)}">Open in the admin panel</a></p>`;
  await mailService.send({ to, subject: `Contact: ${m.name}${m.place ? ` (${m.place})` : ''} — ${m.reference}`, text, html });
}
