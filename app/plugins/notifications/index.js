/**
 * Email & SMS notifications (MSG91).
 *
 *   Admin  /admin/plugins/notifications   Overview, Rules, Email templates, SMS templates, Delivery log, Settings
 *
 * Any create / update / publish / trash / restore / delete of content, and the booking, payment, wallet, referral,
 * agent, user and enquiry events, can send Email and / or SMS — through admin-written templates and rules.
 * The master switch, channels, MSG91 key, live sending, rules on / off and the shield are for Super Admins only.
 */
import config from '../../config/index.js';
import mailService from '../../services/mailService.js';
import { displayField } from '../../services/entryService.js';
import { ValidationError, HttpError, forbidden, notFound } from '../../services/errors.js';
import chartSvg from '../../services/chartSvg.js';
import { sealSecret, openSecret, ORDER_STATUSES } from '../woocommerce/service.js';
import { BOOKING_STATUSES } from '../woocommerce/hotel/catalog.js';
import { walletDisplayName } from '../woocommerce/wallet.js';
import { defineModels } from './models.js';
import { createNotifyService, LOG_STATUSES, RECIPIENT_TYPES, DEFAULT_SETTINGS, isSuper, maskRecipient } from './service.js';
import { EVENTS, EVENT_GROUPS } from './events.js';

const SUBJECT = 'notifications';
const BASE = '/admin/plugins/notifications';
let models = null;
let svc = null;
const errorsOf = (err) => (err instanceof ValidationError ? err.details?.errors || { _: err.message } : null);

export default {
  name: 'notifications',
  displayName: 'Email & SMS notifications',
  description: 'Send Email and SMS (MSG91) when content is created, updated, published, trashed, restored or deleted, and on orders, payments, hotel bookings, the TripQuickly Wallet, referrals, agents, users and enquiries — with admin-written templates and rules. Switched on / off by Super Admins, with a shield against wrong or excessive messages.',
  version: '1.0.0',
  icon: '✉️',
  settingsUrl: `${BASE}/settings`,
  defaultConfig: { settings: DEFAULT_SETTINGS },
  nav: [{ label: 'Email & SMS', url: BASE, iconName: 'mail', perm: ['read', SUBJECT] }],

  register(ctx) {
    models = defineModels(ctx.sequelize);
    Object.assign(ctx.models, models);
    ctx.permissionService.registerSubject({
      subject: SUBJECT, label: 'Email & SMS notifications', group: 'Settings',
      description: 'Read = see rules, templates and the delivery log. Update = write templates, prepare rules, send tests and resend messages. Switching notifications, channels and rules on / off, MSG91 keys and the shield are for Super Admins only.',
      actions: ['read', 'update'],
    });
  },

  async bootstrap(ctx) {
    const { hooks } = ctx;
    const wcModels = () => ctx.manager.get('woocommerce')?.models;
    svc = createNotifyService({
      models,
      config: () => ctx.config(), setConfig: (c) => ctx.setConfig(c),
      mail: (m) => mailService.send(m),
      seal: sealSecret, open: openSecret,
      isProd: () => config.isProd,
      audit: (p) => hooks.run('audit.event', { category: 'notifications', ...p }).catch(() => {}),
      users: async (roleId) => (await ctx.models.User.findAll({ where: { roleId, isActive: true } })).map((u) => ({ email: u.email, name: [u.firstname, u.lastname].filter(Boolean).join(' ') || null })),
      helpers: () => ({
        site: { name: config.brand?.name || config.appName || 'TripQuickly', url: config.publicUrl || config.appUrl, adminUrl: `${config.appUrl}/admin` },
        adminUrl: (p) => `${config.appUrl}${p}`,
        statusLabel: (kind, k) => (k ? (kind === 'hotel' ? BOOKING_STATUSES[k] : ORDER_STATUSES[k]) || k : null),
        walletName: () => walletDisplayName(),
        contentInfo: (uid, fields) => { const s = ctx.registry.getSchema(uid); const f = s ? displayField(s) : null; return { typeName: s?.displayName || uid, title: (f && fields?.[f]) || fields?.title || fields?.name || `#${fields?.id ?? ''}` }; },
        customer: async (id) => { const C = wcModels()?.WcCustomer; const c = id && C ? await C.findByPk(id, { paranoid: false }) : null; return c ? { id: c.id, name: [c.firstName, c.lastName].filter(Boolean).join(' ') || null, firstName: c.firstName || null, email: c.email || null, phone: c.phoneE164 || c.phone || null } : null; },
      }),
    });
    ctx.notify = svc;
    try { await svc.seed(); } catch (err) { console.error('[notifications] seed:', err.message); }
    // Listen to every event in the catalogue (each handler checks the switches itself).
    for (const [key, def] of Object.entries(EVENTS)) hooks.register(def.hook, (p) => (ctx.enabled() ? svc.handle(key, p || {}) : null), { plugin: 'notifications' });
    if (config.jobsEnabled) {
      const tick = () => { if (ctx.enabled()) svc.sweep().catch((err) => console.error('[notifications] sweep:', err.message)); };
      setInterval(tick, 60_000).unref();
    }
  },

  routes(router, ctx) {
    const { permissionService } = ctx;
    const need = (action) => async (req, res, next) => {
      if (!(await permissionService.can(req.user, action, SUBJECT))) return next(forbidden(action === 'read' ? 'You cannot view notifications.' : 'You cannot change notifications.'));
      if (!res.locals.np) {
        res.locals.np = { read: await permissionService.can(req.user, 'read', SUBJECT), update: await permissionService.can(req.user, 'update', SUBJECT), super: isSuper(req.user) };
        Object.assign(res.locals, { EVENTS, EVENT_GROUPS, LOG_STATUSES, RECIPIENT_TYPES, maskRecipient, viz: chartSvg, pageScripts: ['/js/viz.js'], ns: svc.publicSettings() });
      }
      next();
    };
    const superOnly = (req, res, next) => (isSuper(req.user) ? next() : next(forbidden('Only a Super Admin can do this.')));
    const flashErr = (req, err) => { if (!errorsOf(err) && !err.status) throw err; req.flash('error', err.message); };
    const page = (req) => Math.max(1, Number(req.query.page) || 1);
    const roles = () => ctx.models.Role.findAll({ order: [['name', 'ASC']] });
    const templates = async () => ({ emailTemplates: await models.NotifyEmailTemplate.findAll({ order: [['name', 'ASC']] }), smsTemplates: await models.NotifySmsTemplate.findAll({ order: [['name', 'ASC']] }) });
    const contentTypes = () => ctx.registry.all().map((s) => ({ uid: s.uid, name: s.displayName }));

    router.get('/', need('read'), async (req, res) => res.render(ctx.view('dashboard'), { title: 'Email & SMS', data: await svc.dashboard() }));

    // Rules
    router.get('/rules', need('read'), async (req, res) => {
      const rules = await models.NotifyRule.findAll({ order: [['event', 'ASC'], ['id', 'ASC']] });
      res.render(ctx.view('rules'), { title: 'Notification rules', rules, ...(await templates()) });
    });
    const ruleForm = async (res, rule, form, errors = {}, status = 200) => res.status(status).render(ctx.view('rule-form'), { title: rule ? rule.name : 'New rule', rule, form: form || (rule ? rule.get({ plain: true }) : { recipients: [{ type: 'contact', value: '' }] }), errors, roles: await roles(), contentTypes: contentTypes(), ORDER_STATUSES, BOOKING_STATUSES, ...(await templates()) });
    router.get('/rules/new', need('update'), async (req, res) => ruleForm(res, null, req.query.event ? { event: req.query.event, recipients: [{ type: 'contact', value: '' }] } : null));
    router.post('/rules', need('update'), async (req, res) => {
      try { const r = await svc.saveRule(null, req.body || {}, req.user); req.flash('success', `Rule “${r.name}” saved. ${isSuper(req.user) ? 'Switch it on in the list when ready.' : 'A Super Admin switches it on.'}`); return res.redirect(`${BASE}/rules`); } catch (err) {
        const errors = errorsOf(err); if (!errors) throw err;
        return ruleForm(res, null, { ...req.body, recipients: [].concat(req.body.recipients || []) }, errors, 422);
      }
    });
    router.get('/rules/:id', need('read'), async (req, res) => {
      const r = await models.NotifyRule.findByPk(Number(req.params.id)); if (!r) throw notFound('Rule');
      const plain = r.get({ plain: true });
      return ruleForm(res, r, EVENTS[req.query.event] && req.query.event !== r.event ? { ...plain, event: req.query.event, filterValue: null } : plain); // event changed in the form
    });
    router.post('/rules/:id', need('update'), async (req, res) => {
      const r = await models.NotifyRule.findByPk(Number(req.params.id)); if (!r) throw notFound('Rule');
      try { await svc.saveRule(r.id, req.body || {}, req.user); req.flash('success', 'Rule saved.'); return res.redirect(`${BASE}/rules`); } catch (err) {
        const errors = errorsOf(err); if (!errors) throw err;
        return ruleForm(res, r, { ...req.body, recipients: [].concat(req.body.recipients || []) }, errors, 422);
      }
    });
    router.post('/rules/:id/enabled', need('read'), superOnly, async (req, res) => {
      const r = await models.NotifyRule.findByPk(Number(req.params.id)); if (!r) throw notFound('Rule');
      await svc.setRuleEnabled(r, req.body.enabled === '1', req.user);
      req.flash('success', `“${r.name}” is ${r.enabled ? 'on' : 'off'}.`);
      res.redirect(`${BASE}/rules`);
    });
    router.post('/rules/:id/trash', need('update'), async (req, res) => {
      const r = await models.NotifyRule.findByPk(Number(req.params.id)); if (!r) throw notFound('Rule');
      if (r.enabled && !isSuper(req.user)) { req.flash('error', 'A Super Admin must switch the rule off first.'); return res.redirect(`${BASE}/rules`); }
      r.enabled = false; r.deletedById = req.user.id; await r.save(); await r.destroy();
      req.flash('success', `“${r.name}” moved to the Trash.`);
      res.redirect(`${BASE}/rules`);
    });

    // Templates (email + SMS)
    for (const kind of ['email', 'sms']) {
      const M = () => (kind === 'email' ? models.NotifyEmailTemplate : models.NotifySmsTemplate);
      const view = kind === 'email' ? 'email-form' : 'sms-form';
      const form = async (res, t, f, errors = {}, status = 200, event = '') => {
        const ev = EVENTS[event] ? event : (t ? (await models.NotifyRule.findOne({ where: kind === 'email' ? { emailTemplateId: t.id } : { smsTemplateId: t.id } }))?.event : null) || 'wc.orderCreated';
        const sample = svc.sampleFor(ev);
        const preview = t ? (kind === 'email' ? svc.renderEmail(t, sample) : svc.renderSms(t, sample)) : null;
        const usedBy = t ? await models.NotifyRule.findAll({ where: kind === 'email' ? { emailTemplateId: t.id } : { smsTemplateId: t.id } }) : [];
        res.status(status).render(ctx.view(view), { title: t ? t.name : `New ${kind === 'email' ? 'email' : 'SMS'} template`, t, form: f || (t ? t.get({ plain: true }) : { enabled: true, useLayout: true, variables: [{ name: 'var1', value: '' }] }), errors, event: ev, variables: svc.variablesFor(ev), preview, usedBy });
      };
      router.get(`/${kind}`, need('read'), async (req, res) => {
        const list = await M().findAll({ order: [['name', 'ASC']] });
        const rules = await models.NotifyRule.findAll();
        res.render(ctx.view('templates'), { title: kind === 'email' ? 'Email templates' : 'SMS templates', kind, list, rules });
      });
      router.get(`/${kind}/new`, need('update'), (req, res) => form(res, null, null, {}, 200, req.query.event));
      router.post(`/${kind}`, need('update'), async (req, res) => {
        try { const t = await svc.saveTemplate(kind, null, req.body || {}, req.user); req.flash('success', 'Template saved.'); return res.redirect(`${BASE}/${kind}/${t.id}`); } catch (err) {
          const errors = errorsOf(err); if (!errors) throw err;
          return form(res, null, { ...req.body, variables: [].concat(req.body.variables || []) }, errors, 422, req.body.previewEvent);
        }
      });
      router.get(`/${kind}/:id`, need('read'), async (req, res) => { const t = await M().findByPk(Number(req.params.id)); if (!t) throw notFound('Template'); return form(res, t, null, {}, 200, req.query.event); });
      router.post(`/${kind}/:id`, need('update'), async (req, res) => {
        const t = await M().findByPk(Number(req.params.id)); if (!t) throw notFound('Template');
        try { await svc.saveTemplate(kind, t.id, req.body || {}, req.user); req.flash('success', 'Template saved.'); return res.redirect(`${BASE}/${kind}/${t.id}${req.body.previewEvent ? `?event=${encodeURIComponent(req.body.previewEvent)}` : ''}`); } catch (err) {
          const errors = errorsOf(err); if (!errors) throw err;
          return form(res, t, { ...req.body, variables: [].concat(req.body.variables || []) }, errors, 422, req.body.previewEvent);
        }
      });
      router.post(`/${kind}/:id/test`, need('update'), async (req, res) => {
        const t = await M().findByPk(Number(req.params.id)); if (!t) throw notFound('Template');
        t._event = EVENTS[req.body.event] ? req.body.event : 'wc.orderCreated';
        try {
          const log = await svc.sendTest(kind, t, req.body.to, req.user);
          req.flash(log.status === 'failed' || log.status === 'skipped' ? 'error' : 'success', log.status === 'sent' ? `Test sent to ${req.body.to}.` : `${LOG_STATUSES[log.status]}: ${log.reason || ''}`);
        } catch (err) { flashErr(req, err); }
        res.redirect(`${BASE}/${kind}/${t.id}?event=${encodeURIComponent(t._event)}`);
      });
    }
    // Email preview (sandboxed page in an iframe: no scripts, inline styles only).
    router.get('/email/:id/preview', need('read'), async (req, res) => {
      const t = await models.NotifyEmailTemplate.findByPk(Number(req.params.id)); if (!t) throw notFound('Template');
      const m = svc.renderEmail(t, svc.sampleFor(EVENTS[req.query.event] ? req.query.event : 'wc.orderCreated'));
      res.removeHeader('X-Frame-Options');
      res.set('Content-Security-Policy', "default-src 'none'; img-src * data:; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox");
      res.type('html').send(m.html);
    });

    // Delivery log
    router.get('/logs', need('read'), async (req, res) => {
      const q = { channel: ['email', 'sms'].includes(req.query.channel) ? req.query.channel : '', status: LOG_STATUSES[req.query.status] ? req.query.status : '', event: EVENTS[req.query.event] || req.query.event === 'test' ? req.query.event : '', q: String(req.query.q || '') };
      res.render(ctx.view('logs'), { title: 'Delivery log', data: await svc.logs({ ...q, page: page(req) }), query: q, page: page(req) });
    });
    router.get('/logs/:id', need('read'), async (req, res) => { const l = await models.NotifyLog.findByPk(Number(req.params.id)); if (!l) throw notFound('Message'); res.render(ctx.view('log'), { title: `Message #${l.id}`, l }); });
    router.get('/logs/:id/body', need('read'), async (req, res) => {
      const l = await models.NotifyLog.findByPk(Number(req.params.id)); if (!l || l.channel !== 'email') throw notFound('Email');
      res.removeHeader('X-Frame-Options');
      res.set('Content-Security-Policy', "default-src 'none'; img-src * data:; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox");
      res.type('html').send(l.body || '');
    });
    router.post('/logs/:id/retry', need('update'), async (req, res) => {
      const l = await models.NotifyLog.findByPk(Number(req.params.id)); if (!l) throw notFound('Message');
      try { await svc.retry(l, req.user); req.flash('success', `Message #${l.id}: ${LOG_STATUSES[l.status]}${l.reason ? ` — ${l.reason}` : ''}.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/logs/${l.id}`);
    });

    // Settings (everyone with read sees them; only Super Admins change them)
    router.get('/settings', need('read'), (req, res) => res.render(ctx.view('settings'), { title: 'Email & SMS settings', s: svc.publicSettings(), errors: {}, isProd: config.isProd, mailReady: Boolean(config.mail.host), envLabel: config.envInfo?.label || '' }));
    router.post('/settings', need('read'), superOnly, async (req, res) => {
      try { await svc.saveSettings(req.body || {}, req.user); req.flash('success', 'Settings saved.'); return res.redirect(`${BASE}/settings`); } catch (err) {
        const errors = errorsOf(err); if (!errors) throw err;
        const b = req.body || {};
        return res.status(422).render(ctx.view('settings'), { title: 'Email & SMS settings', s: { ...svc.publicSettings(), ...b, msg91: { ...svc.publicSettings().msg91, senderId: b.msg91?.senderId, country: b.msg91?.country }, limits: { ...svc.publicSettings().limits, ...(b.limits || {}) }, quiet: { ...svc.publicSettings().quiet, ...(b.quiet || {}) }, layout: { ...svc.publicSettings().layout, ...(b.layout || {}) }, testNumbers: [].concat(b.testNumbers || []), teamEmails: [].concat(b.teamEmails || []), teamPhones: [].concat(b.teamPhones || []) }, errors, isProd: config.isProd, mailReady: Boolean(config.mail.host), envLabel: config.envInfo?.label || '' });
      }
    });
  },
};
