/**
 * Agents — agent reference-code booking management.
 *
 *   Admin   /admin/plugins/agents            Dashboard, Agents, Commissions, Payouts, Settings
 *   Portal  /admin/plugins/agents/portal     the agent's own Dashboard, Front desk, Bookings, Coupons, Payouts, Profile
 *   API     /api/store/agents                apply · check an agent code
 *
 * Agents sign in at /admin with the "Agent" role and only see their portal. Bookings made with an agent's
 * coupon (or with `agentCode` at checkout) are credited to the agent with a commission (tiers by sales);
 * commission is earned when the booking is paid / the trip is done, paid out in batches with TDS deducted,
 * and taken back if a paid booking is cancelled. Needs WooCommerce (orders, coupons); hotels count when on.
 */
import cors from 'cors';
import config from '../../config/index.js';
import { apiLimiter, authLimiter } from '../../config/security.js';
import { apiHeaders } from '../../middlewares/securityHeaders.js';
import { apiAuthenticate } from '../../middlewares/apiAuth.js';
import { clientIp } from '../../services/requestContext.js';
import mailService from '../../services/mailService.js';
import passwordService from '../../services/passwordService.js';
import { ValidationError, HttpError, forbidden, notFound } from '../../services/errors.js';
import chartSvg from '../../services/chartSvg.js';
import { sealSecret, openSecret, COUPON_TYPES } from '../woocommerce/service.js';
import { defineModels } from './models.js';
import { createAgentService, AGENT_STATUSES, COMMISSION_STATUSES, PAYOUT_STATUSES, EARN_ON, DEFAULT_SETTINGS } from './service.js';

const SUBJECT = 'agents';
const PORTAL = 'agent-portal';
const BASE = '/admin/plugins/agents';
let models = null;
let svc = null;
const errorsOf = (err) => (err instanceof ValidationError ? err.details?.errors || { _: err.message } : null);
const fmt = (minor) => `₹${(Math.round(Number(minor) || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default {
  name: 'agents',
  displayName: 'Agents',
  description: 'Agent reference-code booking management: agent logins with their own portal, agent coupon codes for packages and hotels, commission tiers, earned / paid commission, payouts with TDS, agent Front desk and dashboards for agents and the team.',
  version: '1.0.0',
  icon: '🤝',
  settingsUrl: `${BASE}/settings`,
  defaultConfig: { settings: DEFAULT_SETTINGS },
  nav: [
    { label: 'Agents', url: BASE, iconName: 'users', group: 'WooCommerce', heading: 'Shared by all', perm: ['read', SUBJECT] },
    // Agent portal (only users with the Agent role see these, in a sidebar of their own)
    { label: 'Dashboard', url: `${BASE}/portal`, exact: true, iconName: 'home', group: 'Agent portal', perm: ['read', PORTAL], portalFor: ['agent'] },
    { label: 'Front desk', url: `${BASE}/portal/front-desk`, iconName: 'calendar', group: 'Agent portal', perm: ['read', PORTAL], portalFor: ['agent'] },
    { label: 'My bookings', url: `${BASE}/portal/bookings`, iconName: 'cart', group: 'Agent portal', perm: ['read', PORTAL], portalFor: ['agent'] },
    { label: 'My coupons', url: `${BASE}/portal/coupons`, iconName: 'tag', group: 'Agent portal', perm: ['read', PORTAL], portalFor: ['agent'] },
    { label: 'Payouts', url: `${BASE}/portal/payouts`, iconName: 'archive', group: 'Agent portal', perm: ['read', PORTAL], portalFor: ['agent'] },
    { label: 'My profile', url: `${BASE}/portal/profile`, iconName: 'settings', group: 'Agent portal', perm: ['read', PORTAL], portalFor: ['agent'] },
  ],

  register(ctx) {
    models = defineModels(ctx.sequelize);
    Object.assign(ctx.models, models);
    ctx.permissionService.registerSubject({
      subject: SUBJECT, label: 'Agents', group: 'WooCommerce',
      description: 'Agent reference-code bookings (team side). Read = see agents, commissions and payouts. Create = add agents. Update = edit agents, approve / suspend, coupons, credit bookings. Commission = change / approve / cancel commission. Payout = create and pay payouts (see bank details). Settings = tiers, TDS and rules.',
      actions: ['read', 'create', 'update', 'commission', 'payout', 'settings'],
    });
    ctx.permissionService.registerSubject({
      subject: PORTAL, label: 'Agent portal', group: 'WooCommerce',
      description: 'The agent’s own portal (given to the Agent role). Agents see only their own bookings, commission and payouts.',
      actions: ['read'],
    });
  },

  async bootstrap(ctx) {
    const { hooks, permissionService } = ctx;
    const wcEntry = () => ctx.manager.get('woocommerce');
    const wcOn = () => Boolean(wcEntry()) && ctx.manager.isEnabled('woocommerce');
    svc = createAgentService({
      models,
      core: { User: ctx.models.User, Role: ctx.models.Role, Permission: ctx.models.Permission },
      wc: () => (wcOn() && wcEntry()?.models?.WcOrder ? { models: wcEntry().models, payments: wcEntry().ctx?.payments, seal: sealSecret, open: openSecret } : null),
      hotel: () => (ctx.manager.get('hotel')?.models?.HotelBooking ? ctx.manager.get('hotel').models : null),
      config: () => ctx.config(), setConfig: (c) => ctx.setConfig(c),
      audit: (p) => hooks.run('audit.event', { category: 'agents', ...p }).catch(() => {}),
      mail: (m) => mailService.send(m),
      hashPassword: (p) => passwordService.hash(p),
      appUrl: () => config.appUrl,
      invalidatePerms: (id) => permissionService.invalidate(id),
      emit: (event, payload) => hooks.run(event, payload),
    });
    ctx.agents = svc;
    try { await svc.agentRole(); } catch (err) { console.error('[agents] Agent role:', err.message); }

    const on = () => ctx.enabled() && wcOn();
    const quiet = (fn) => async (p) => { if (!on()) return null; try { return await fn(p); } catch (err) { if (!(err instanceof ValidationError)) console.error('[agents]', err.message); return null; } };
    hooks.register('wc.orderCreated', quiet(({ order, input, user }) => svc.attribute('package', order, { agentCode: input?.agentCode, actor: user || null })), { plugin: 'agents' });
    hooks.register('hotel.bookingCreated', quiet(({ booking, input, user }) => svc.attribute('hotel', booking, { agentCode: input?.agentCode, actor: user || null })), { plugin: 'agents' });
    for (const ev of ['wc.orderStatusChanged', 'wc.paymentReceived', 'wc.orderRefunded']) hooks.register(ev, quiet(({ order }) => (order ? svc.sync('package', order) : null)), { plugin: 'agents' });
    for (const ev of ['hotel.bookingStatus', 'hotel.bookingModified']) hooks.register(ev, quiet(({ booking }) => (booking ? svc.sync('hotel', booking) : null)), { plugin: 'agents' });
    // Agents land on their portal after signing in.
    hooks.register('admin.home', async ({ user }) => (ctx.enabled() && user?.role?.code === 'agent' ? `${BASE}/portal` : null), { plugin: 'agents' });
    // Team dashboard card.
    hooks.register('dashboard.widgets', async ({ user }) => {
      if (!on() || user?.role?.code === 'agent' || !(await permissionService.can(user, 'read', SUBJECT))) return null;
      const d = await svc.dashboard();
      return { id: 'agents', partial: 'plugins/agents/widget', data: { agW: { active: d.agents.active, pending: d.agents.pending, month: d.totals.monthSales, owed: d.totals.earned, payable: d.payable.length }, agFmt: fmt } };
    }, { plugin: 'agents' });

    if (config.jobsEnabled) {
      const tick = () => { if (on()) svc.sweep().catch((err) => console.error('[agents] sweep:', err.message)); };
      setTimeout(tick, 50_000).unref();
      setInterval(tick, 10 * 60_000).unref();
    }
  },

  routes(router, ctx) {
    const { permissionService } = ctx;
    const wcCtx = () => ctx.manager.get('woocommerce')?.ctx;
    router.use(async (req, res, next) => {
      if (!svc || !ctx.manager.get('woocommerce') || !ctx.manager.isEnabled('woocommerce')) return next(notFound('Agents need the WooCommerce plugin to be on.'));
      Object.assign(res.locals, { AGENT_STATUSES, COMMISSION_STATUSES, PAYOUT_STATUSES, EARN_ON, COUPON_TYPES, viz: chartSvg, pageScripts: ['/js/viz.js'] });
      next();
    });
    const page = (req) => Math.max(1, Number(req.query.page) || 1);
    const flashErr = (req, err) => { if (!errorsOf(err) && !(err instanceof HttpError) && !err.status) throw err; req.flash('error', err.message); };

    // ════════ Agent portal (the agent's own pages) ════════
    const portal = async (req, res, next) => {
      if (!(await permissionService.can(req.user, 'read', PORTAL))) return next(forbidden('This page is for agents.'));
      const agent = await svc.agentForUser(req.user.id);
      if (!agent) return next(forbidden('Your login is not linked to an agent account. Please contact the TripQuickly team.'));
      if (agent.status !== 'active') return next(forbidden('Your agent account is not active. Please contact the TripQuickly team.'));
      req.agent = agent;
      const s = svc.settings();
      const name = (n) => { if (s.showContact || !n) return n || 'Customer'; const p = String(n).trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; }; // privacy: "Meera R."
      Object.assign(res.locals, { agent, money: fmt, custName: name, s, tierInfo: await svc.tierOf(agent) });
      next();
    };
    router.get('/portal', portal, async (req, res) => {
      const data = await svc.dashboard(req.agent.id);
      res.render(ctx.view('portal-dashboard'), { title: 'My dashboard', data, coupons: await svc.couponsOf(req.agent.id), payable: await svc.payable(req.agent) });
    });
    router.get('/portal/front-desk', portal, async (req, res) => {
      res.render(ctx.view('portal-front-desk'), { title: 'Front desk', fd: await svc.frontDesk(req.agent.id) });
    });
    router.get('/portal/bookings', portal, async (req, res) => {
      const status = COMMISSION_STATUSES[req.query.status] ? req.query.status : '';
      const type = ['package', 'hotel'].includes(req.query.type) ? req.query.type : '';
      const data = await svc.listBookings({ agentId: req.agent.id, status, type, q: req.query.q, page: page(req) });
      res.render(ctx.view('portal-bookings'), { title: 'My bookings', data, status, type, q: String(req.query.q || ''), page: page(req) });
    });
    router.get('/portal/statement.csv', portal, async (req, res) => {
      const rows = await models.AgentBooking.findAll({ where: { agentId: req.agent.id }, order: [['id', 'ASC']] });
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const name = res.locals.custName;
      const lines = [['Booked', 'Booking', 'Type', 'Package / hotel', 'Customer', 'Travel date', 'Code', 'Booking amount', 'Commission %', 'Commission', 'Status'].map(q).join(',')]
        .concat(rows.map((r) => [new Date(r.bookedAt || r.createdAt).toISOString().slice(0, 10), r.number, r.type, r.title, name(r.customerName), r.travelDate, r.code, r.amount, r.rate, r.commission, COMMISSION_STATUSES[r.status]].map(q).join(',')));
      res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="commission-${req.agent.code}.csv"`).send(`﻿${lines.join('\r\n')}`);
    });
    router.get('/portal/coupons', portal, async (req, res) => {
      res.render(ctx.view('portal-coupons'), { title: 'My coupons', list: await svc.couponsOf(req.agent.id), canCreate: req.agent.canCreateCoupons ?? svc.settings().agentsCreateCoupons, errors: {}, form: {} });
    });
    router.post('/portal/coupons', portal, async (req, res) => {
      try { const { ac } = await svc.createCoupon(req.agent, req.body || {}, req.user, { byAgent: true }); req.flash('success', `Coupon ${ac.code} is ready to share.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/portal/coupons`);
    });
    router.post('/portal/coupons/:couponId', portal, async (req, res) => {
      try { await svc.setCouponEnabled(req.agent, req.params.couponId, req.body.enabled === '1', req.user, { byAgent: true }); req.flash('success', 'Coupon saved.'); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/portal/coupons`);
    });
    router.get('/portal/payouts', portal, async (req, res) => {
      res.render(ctx.view('portal-payouts'), { title: 'Payouts', data: await svc.listPayouts({ agentId: req.agent.id, page: page(req) }), payable: await svc.payable(req.agent), payoutTo: svc.payoutView(req.agent.payout), page: page(req) });
    });
    router.get('/portal/payouts/:id', portal, async (req, res) => {
      const p = await models.AgentPayout.findOne({ where: { id: Number(req.params.id), agentId: req.agent.id } });
      if (!p) throw notFound('Payout');
      res.render(ctx.view('payout'), { title: p.number, p, a: req.agent, portalView: true, money: fmt });
    });
    router.get('/portal/profile', portal, (req, res) => res.render(ctx.view('portal-profile'), { title: 'My profile', errors: {}, form: null, payoutTo: svc.payoutView(req.agent.payout) }));
    router.post('/portal/profile', portal, async (req, res) => {
      try {
        await svc.updateAgent(req.agent, req.body || {}, req.user, { byAgent: true });
        req.flash('success', 'Profile saved.');
        return res.redirect(`${BASE}/portal/profile`);
      } catch (err) {
        const errors = errorsOf(err); if (!errors) throw err;
        return res.status(422).render(ctx.view('portal-profile'), { title: 'My profile', errors, form: req.body, payoutTo: svc.payoutView(req.agent.payout) });
      }
    });

    // ════════ Team (admin) pages ════════
    const need = (action) => async (req, res, next) => {
      if (!(await permissionService.can(req.user, action, SUBJECT))) return next(forbidden(action === 'read' ? 'You cannot view agents.' : 'You do not have permission for this agent action.'));
      if (!res.locals.ap) {
        res.locals.ap = {};
        for (const a of ['read', 'create', 'update', 'commission', 'payout', 'settings']) res.locals.ap[a] = await permissionService.can(req.user, a, SUBJECT);
        const hidden = Boolean(wcCtx()?.access?.moneyHidden?.());
        res.locals.moneyHidden = hidden;
        res.locals.money = (m) => (hidden ? '••••' : fmt(m));
      }
      next();
    };
    const loadAgent = async (req) => { const a = await models.Agent.findByPk(Number(req.params.id)); if (!a) throw notFound('Agent'); return a; };
    const back = (req, fallback) => { const u = String(req.body?.back || ''); return u.startsWith(BASE) ? u : fallback; };

    router.get('/', need('read'), async (req, res) => {
      res.render(ctx.view('dashboard'), { title: 'Agents', data: await svc.dashboard(), s: svc.settings() });
    });
    router.get('/agents', need('read'), async (req, res) => {
      const status = AGENT_STATUSES[req.query.status] ? req.query.status : '';
      res.render(ctx.view('agents'), { title: 'Agents', data: await svc.listAgents({ status, q: req.query.q, page: page(req) }), status, q: String(req.query.q || ''), page: page(req) });
    });
    router.get('/agents/new', need('create'), (req, res) => res.render(ctx.view('agent-form'), { title: 'New agent', a: null, form: {}, errors: {}, s: svc.settings() }));
    router.post('/agents', need('create'), async (req, res) => {
      try {
        const a = await svc.createAgent(req.body || {}, req.user);
        req.flash('success', `Agent ${a.name} added (code ${a.code}).${req.body.invite !== 'off' ? ' An email to set the password was sent.' : ''}`);
        return res.redirect(`${BASE}/agents/${a.id}`);
      } catch (err) {
        const errors = errorsOf(err); if (!errors) throw err;
        return res.status(422).render(ctx.view('agent-form'), { title: 'New agent', a: null, form: req.body, errors, s: svc.settings() });
      }
    });
    router.get('/agents/:id', need('read'), async (req, res) => {
      const a = await loadAgent(req);
      const [coupons, bookings, payouts, payable, tier, user] = await Promise.all([svc.couponsOf(a.id), svc.listBookings({ agentId: a.id, perPage: 15 }), svc.listPayouts({ agentId: a.id, perPage: 10 }), svc.payable(a), svc.tierOf(a), a.userId ? ctx.models.User.findByPk(a.userId) : null]);
      res.render(ctx.view('agent'), { title: a.name, a, coupons, bookings, payouts, payable, tier, user, stats: await svc.dashboard(a.id), payoutTo: svc.payoutView(a.payout, { full: res.locals.ap.payout }), s: svc.settings(), errors: {}, form: null });
    });
    router.get('/agents/:id/edit', need('update'), async (req, res) => { const a = await loadAgent(req); res.render(ctx.view('agent-form'), { title: `Edit ${a.name}`, a, form: null, errors: {}, s: svc.settings() }); });
    router.post('/agents/:id', need('update'), async (req, res) => {
      const a = await loadAgent(req);
      try {
        const body = { ...req.body };
        if (!res.locals.ap.payout) delete body.payout; // bank details: payout right only
        await svc.updateAgent(a, body, req.user);
        req.flash('success', 'Agent saved.');
        return res.redirect(`${BASE}/agents/${a.id}`);
      } catch (err) {
        const errors = errorsOf(err); if (!errors) throw err;
        return res.status(422).render(ctx.view('agent-form'), { title: `Edit ${a.name}`, a, form: req.body, errors, s: svc.settings() });
      }
    });
    router.post('/agents/:id/status', need('update'), async (req, res) => {
      const a = await loadAgent(req);
      try { await svc.setStatus(a, String(req.body.action), req.body.reason, req.user); req.flash('success', `Agent ${AGENT_STATUSES[a.status].toLowerCase()}.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/agents/${a.id}`);
    });
    router.post('/agents/:id/invite', need('update'), async (req, res) => {
      const a = await loadAgent(req);
      try { await svc.invite(a, req.user); req.flash('success', `Sign-in email sent to ${a.email}.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/agents/${a.id}`);
    });
    router.post('/agents/:id/coupons', need('update'), async (req, res) => {
      const a = await loadAgent(req);
      try { const { ac } = await svc.createCoupon(a, req.body || {}, req.user); req.flash('success', `Coupon ${ac.code} created.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/agents/${a.id}#coupons`);
    });
    router.post('/agents/:id/coupons/:couponId', need('update'), async (req, res) => {
      const a = await loadAgent(req);
      try { await svc.setCouponEnabled(a, req.params.couponId, req.body.enabled === '1', req.user); req.flash('success', 'Coupon saved.'); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/agents/${a.id}#coupons`);
    });
    router.post('/agents/:id/assign', need('commission'), async (req, res) => {
      const a = await loadAgent(req);
      try { const r = await svc.assign(a, { type: req.body.type === 'hotel' ? 'hotel' : 'package', number: req.body.number }, req.user); req.flash('success', `${r.number} credited to ${a.name}.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/agents/${a.id}#bookings`);
    });
    router.post('/agents/:id/payouts', need('payout'), async (req, res) => {
      const a = await loadAgent(req);
      try { const p = await svc.createPayout(a, req.user, { note: req.body.note }); req.flash('success', `Payout ${p.number} created — ${fmt(Math.round(Number(p.net) * 100))} to pay.`); return res.redirect(`${BASE}/payouts/${p.id}`); } catch (err) { flashErr(req, err); }
      res.redirect(back(req, `${BASE}/agents/${a.id}#payouts`));
    });

    router.get('/bookings', need('read'), async (req, res) => {
      const status = COMMISSION_STATUSES[req.query.status] ? req.query.status : '';
      const type = ['package', 'hotel'].includes(req.query.type) ? req.query.type : '';
      res.render(ctx.view('bookings'), { title: 'Agent commissions', data: await svc.listBookings({ status, type, q: req.query.q, page: page(req) }), status, type, q: String(req.query.q || ''), page: page(req) });
    });
    router.post('/bookings/:id', need('commission'), async (req, res) => {
      const r = await models.AgentBooking.findByPk(Number(req.params.id));
      if (!r) throw notFound('Commission');
      try { await svc.adjust(r, req.body || {}, req.user); req.flash('success', 'Commission saved.'); } catch (err) { flashErr(req, err); }
      res.redirect(back(req, `${BASE}/bookings`));
    });
    router.post('/bookings/:id/sync', need('read'), async (req, res) => {
      const r = await models.AgentBooking.findByPk(Number(req.params.id));
      if (!r) throw notFound('Commission');
      await svc.syncById(r.type, r.refId);
      req.flash('success', 'Checked against the booking.');
      res.redirect(back(req, `${BASE}/bookings`));
    });

    router.get('/payouts', need('read'), async (req, res) => {
      const status = PAYOUT_STATUSES[req.query.status] ? req.query.status : '';
      res.render(ctx.view('payouts'), { title: 'Agent payouts', data: await svc.listPayouts({ status, page: page(req) }), payable: await svc.payableAgents(), status, page: page(req), s: svc.settings() });
    });
    router.get('/payouts/:id', need('read'), async (req, res) => {
      const p = await models.AgentPayout.findByPk(Number(req.params.id));
      if (!p) throw notFound('Payout');
      const a = await models.Agent.findByPk(p.agentId, { paranoid: false });
      res.render(ctx.view('payout'), { title: p.number, p, a, portalView: false, payoutFull: res.locals.ap.payout ? svc.payoutView(a?.payout, { full: true }) : null });
    });
    router.post('/payouts/:id/paid', need('payout'), async (req, res) => {
      const p = await models.AgentPayout.findByPk(Number(req.params.id));
      if (!p) throw notFound('Payout');
      try { await svc.markPaid(p, req.body || {}, req.user); req.flash('success', `${p.number} marked paid.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/payouts/${p.id}`);
    });
    router.post('/payouts/:id/cancel', need('payout'), async (req, res) => {
      const p = await models.AgentPayout.findByPk(Number(req.params.id));
      if (!p) throw notFound('Payout');
      try { await svc.cancelPayout(p, String(req.body.reason || ''), req.user); req.flash('success', `${p.number} cancelled — the commission is payable again.`); } catch (err) { flashErr(req, err); }
      res.redirect(`${BASE}/payouts/${p.id}`);
    });

    router.get('/settings', need('read'), (req, res) => res.render(ctx.view('settings'), { title: 'Agent settings', s: svc.settings(), errors: {}, canSave: res.locals.ap.settings }));
    router.post('/settings', need('settings'), async (req, res) => {
      try { await svc.saveSettings(req.body || {}, req.user); req.flash('success', 'Agent settings saved.'); return res.redirect(`${BASE}/settings`); } catch (err) {
        const errors = errorsOf(err); if (!errors) throw err;
        return res.status(422).render(ctx.view('settings'), { title: 'Agent settings', s: { ...svc.settings(), ...req.body, tiers: [].concat(req.body.tiers || []), coupon: { ...svc.settings().coupon, ...(req.body.coupon || {}) } }, errors, canSave: true });
      }
    });
  },

  apiMount: '/store/agents',
  apiSection: 'agents', // also at /api/:version/agents (API Endpoint Management)
  apiRoutes(router) {
    const origins = config.security.corsOrigins;
    router.use(cors({ origin(origin, cb) { cb(null, !origin || origins.includes('*') || origins.includes(origin)); }, methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'x-api-secret'], maxAge: 600 }));
    router.use(apiHeaders);
    router.use((req, res, next) => (svc ? next() : res.status(503).json({ data: null, error: { status: 503, name: 'Unavailable', message: 'Agents are starting…' } })));
    router.use(apiLimiter);
    router.use(apiAuthenticate);
    const fail = (res, err) => {
      const errors = errorsOf(err);
      if (errors) return res.status(422).json({ data: null, error: { status: 422, name: 'ValidationError', message: err.message, details: { errors } } });
      const status = err.status || 500;
      if (status >= 500) console.error('[agents api]', err);
      const message = status >= 500 && !err.expose ? 'Something went wrong.' : err.message;
      return res.status(status).json({ data: null, error: { status, name: err.name || 'Error', message, details: err.details || {} } });
    };
    /** Become an agent: { name, email, phone, company?, city?, state?, gstin?, pan?, message? } → waits for the team's approval. */
    router.post('/apply', authLimiter, async (req, res) => {
      try { const a = await svc.apply(req.body || {}, { ip: clientIp(req) }); res.status(201).json({ data: { status: a.status, message: 'Thank you — our team will review your application and email you.' } }); } catch (err) { fail(res, err); }
    });
    /** Check an agent code before checkout (send it as `agentCode` with the checkout / hotel booking). */
    router.get('/code/:code', async (req, res) => {
      const a = await models.Agent.findOne({ where: { code: String(req.params.code || '').trim().toUpperCase().slice(0, 24) } });
      if (!a || a.status !== 'active') return res.status(404).json({ data: null, error: { status: 404, name: 'NotFound', message: 'This agent code is not valid.' } });
      res.json({ data: { valid: true, code: a.code, agent: a.company || a.name } });
    });
  },
};
