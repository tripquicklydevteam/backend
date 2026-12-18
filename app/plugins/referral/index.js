/**
 * Referral codes — admin-managed refer-a-friend programme on top of the TripQuickly Wallet.
 *
 *   Admin  /admin/plugins/referral            Dashboard (charts), Referrals, Codes, Settings
 *   API    /api/store/referrals/*             program · validate · apply · my code (by wallet key)
 *
 * Every customer gets a unique code. A new customer who uses it (at checkout with `referralCode`, or via the API)
 * and makes a qualifying first booking gets the "receiver" reward, and the code owner gets the "sender" reward —
 * both credited to their TripQuickly Wallet automatically, usable on any future package or hotel booking.
 * Cancelling the qualifying booking (within the reverse window) debits both rewards again.
 * Needs the WooCommerce plugin (customers, orders, wallet); hotel bookings count when the Hotel module is on.
 */
import cors from 'cors';
import config from '../../config/index.js';
import { apiLimiter, authLimiter } from '../../config/security.js';
import { apiHeaders } from '../../middlewares/securityHeaders.js';
import { apiAuthenticate } from '../../middlewares/apiAuth.js';
import { clientIp } from '../../services/requestContext.js';
import mailService from '../../services/mailService.js';
import { ValidationError, forbidden, notFound } from '../../services/errors.js';
import { parsePhone } from '../contact-form/validate.js';
import chartSvg from '../../services/chartSvg.js';
import { defineModels } from './models.js';
import { createReferralService, REFERRAL_STATUSES, TRIGGERS, DEFAULT_SETTINGS } from './service.js';

const SUBJECT = 'referrals';
const BASE = '/admin/plugins/referral';
let models = null;
let svc = null;

const errorsOf = (err) => (err instanceof ValidationError ? err.details?.errors || { _: err.message } : null);

export default {
  name: 'referral',
  displayName: 'Referral codes',
  description: 'Refer-a-friend: a unique code for every customer. When a new customer books with it, the sender and the receiver both get TripQuickly Wallet money for a future package or hotel booking — credited and reversed automatically, fully managed by the team.',
  version: '1.0.0',
  icon: '🎁',
  settingsUrl: `${BASE}/settings`,
  defaultConfig: { settings: DEFAULT_SETTINGS },
  nav: [
    { label: 'Referrals', url: BASE, iconName: 'users', group: 'WooCommerce', heading: 'Shared by all', perm: ['read', SUBJECT] },
  ],

  register(ctx) {
    models = defineModels(ctx.sequelize);
    Object.assign(ctx.models, models);
    ctx.permissionService.registerSubject({
      subject: SUBJECT, label: 'Referral codes', group: 'WooCommerce',
      description: 'Refer-a-friend programme. Read = see referrals and codes. Update = add a referral, change / disable codes, reject. Reward = approve, credit and reverse wallet rewards. Settings = change the programme rules.',
      actions: ['read', 'update', 'reward', 'settings'],
    });
  },

  async bootstrap(ctx) {
    const { hooks, permissionService } = ctx;
    const wcEntry = () => ctx.manager.get('woocommerce');
    const wcOn = () => Boolean(wcEntry()) && ctx.manager.isEnabled('woocommerce');
    svc = createReferralService({
      models,
      config: () => ctx.config(),
      setConfig: (c) => ctx.setConfig(c),
      wc: () => {
        const e = wcEntry();
        if (!e?.ctx?.wallet || !wcOn()) return null;
        return { models: e.models, wallet: e.ctx.wallet, money: (minor) => `₹${(Math.round(minor) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, phone: (p) => parsePhone(p)?.e164 || null };
      },
      hotel: () => ctx.manager.get('hotel')?.models?.HotelBooking ? ctx.manager.get('hotel').models : null,
      audit: (p) => hooks.run('audit.event', { category: 'referral', ...p }).catch(() => {}),
      mail: (m) => mailService.send(m),
      emit: (event, payload) => hooks.run(event, payload),
    });
    ctx.referrals = svc;

    const on = () => ctx.enabled() && wcOn() && svc.settings().active;
    const quiet = (fn) => async (p) => { if (!on()) return null; try { return await fn(p); } catch (err) { if (!(err instanceof ValidationError)) console.error('[referral]', err.message); return null; } };

    // New package order / hotel booking: use the code given at checkout, else link a referral started by email / phone.
    const onCreated = (type) => quiet(async ({ order, booking, input, user }) => {
      const b = order || booking;
      if (!b?.customerId) return null;
      const code = input?.referralCode;
      if (code) {
        await svc.apply({ code, customerId: b.customerId, email: b.customerEmail, phone: b.customerPhone, name: b.customerName, source: user ? 'admin' : 'checkout', orderId: type === 'package' ? b.id : null, bookingId: type === 'hotel' ? b.id : null, actor: user || null });
      } else {
        await svc.linkCustomer({ customerId: b.customerId, email: b.customerEmail, phone: b.customerPhone });
      }
      return svc.evaluateFor(b.customerId);
    });
    hooks.register('wc.orderCreated', onCreated('package'), { plugin: 'referral' });
    hooks.register('hotel.bookingCreated', onCreated('hotel'), { plugin: 'referral' });
    // Payments / status changes: qualify, or reverse when the qualifying booking is cancelled.
    hooks.register('wc.paymentReceived', quiet(async ({ order }) => svc.evaluateFor(order?.customerId)), { plugin: 'referral' });
    hooks.register('wc.orderStatusChanged', quiet(async ({ order, to, user }) => {
      if (['cancelled', 'refunded', 'failed'].includes(to)) return svc.onCancelled('package', order.id, { actor: user || null, reason: `order ${order.number || order.id} ${to}` });
      return svc.evaluateFor(order.customerId);
    }), { plugin: 'referral' });
    hooks.register('wc.orderRefunded', quiet(async ({ order, user }) => {
      if (order && ['refunded', 'cancelled'].includes(order.status)) return svc.onCancelled('package', order.id, { actor: user || null, reason: `order ${order.number || order.id} refunded` });
      return null;
    }), { plugin: 'referral' });
    hooks.register('hotel.bookingStatus', quiet(async ({ booking, to, user }) => {
      if (['cancelled', 'no_show'].includes(to)) return svc.onCancelled('hotel', booking.id, { actor: user || null, reason: `hotel booking ${booking.number || booking.id} ${to === 'no_show' ? 'was a no-show' : 'cancelled'}` });
      return svc.evaluateFor(booking.customerId);
    }), { plugin: 'referral' });

    const maskMoney = (fmt) => (wcEntry()?.ctx?.access?.viewMoney ? wcEntry().ctx.access.viewMoney(fmt) : fmt); // hidden for roles without money access
    // Customer page → "Referral code" panel.
    hooks.register('wc.customerPanels', async ({ customer, user }) => {
      if (!ctx.enabled() || !wcOn() || !(await permissionService.can(user, 'read', SUBJECT))) return null;
      const sum = await svc.customerSummary(customer.id, { create: false });
      const refCustomers = sum.referredBy ? await wcEntry().models.WcCustomer.findByPk(sum.referredBy.referrerId, { paranoid: false }) : null;
      return { partial: 'plugins/referral/customer-panel', data: { rf: sum, rfReferrer: refCustomers, rfStatuses: REFERRAL_STATUSES, rfCan: { update: await permissionService.can(user, 'update', SUBJECT) }, rfMoney: maskMoney((m) => `₹${(Math.round(m) / 100).toLocaleString('en-IN')}`) } };
    }, { plugin: 'referral' });

    // Background check: pay out referrals whose booking qualified without an event (e.g. office payments), expire old ones.
    if (config.jobsEnabled) {
      const tick = () => { if (on()) svc.sweep().catch((err) => console.error('[referral] sweep:', err.message)); };
      setTimeout(tick, 45_000).unref();
      setInterval(tick, 10 * 60_000).unref();
    }
  },

  routes(router, ctx) {
    const { permissionService } = ctx;
    const need = (action) => async (req, res, next) => ((await permissionService.can(req.user, action, SUBJECT)) ? next() : next(forbidden(action === 'read' ? 'You cannot view referrals.' : 'You do not have permission for this referral action.')));
    router.use(async (req, res, next) => {
      if (!svc || !ctx.manager.get('woocommerce') || !ctx.manager.isEnabled('woocommerce')) return next(notFound('Referrals need the WooCommerce plugin to be on.'));
      res.locals.rp = {};
      for (const a of ['read', 'update', 'reward', 'settings']) res.locals.rp[a] = await permissionService.can(req.user, a, SUBJECT);
      const wcCtx = ctx.manager.get('woocommerce').ctx;
      res.locals.walletName = wcCtx.wallet?.name?.() || 'TripQuickly Wallet';
      res.locals.moneyHidden = Boolean(wcCtx.access?.moneyHidden?.());
      res.locals.rMoney = (minor) => (res.locals.moneyHidden ? '••••' : `₹${(Math.round(Number(minor) || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
      res.locals.REFERRAL_STATUSES = REFERRAL_STATUSES;
      res.locals.TRIGGERS = TRIGGERS;
      res.locals.rfName = (c) => (c ? [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone || `Customer #${c.id}` : '—');
      next();
    });
    const page = (req) => Math.max(1, Number(req.query.page) || 1);
    const back = (req, fallback) => { const u = String(req.body?.back || ''); return u.startsWith(`${BASE}`) || u.startsWith('/admin/plugins/woocommerce/customers/') ? u : fallback; };
    const act = (fn, msg) => async (req, res) => {
      const r = await models.Referral.findByPk(Number(req.params.id));
      if (!r) throw notFound('Referral');
      try { await fn(r, req); req.flash('success', typeof msg === 'function' ? msg(r) : msg); } catch (err) { req.flash('error', err.message); }
      res.redirect(back(req, `${BASE}/referrals/${r.id}`));
    };

    // Dashboard with charts
    router.get('/', need('read'), async (req, res) => {
      const data = await svc.dashboard();
      res.render(ctx.view('dashboard'), { title: 'Referrals', data, s: svc.settings(), viz: chartSvg, rewardText: svc.rewardText, pageScripts: ['/js/viz.js'] });
    });

    // Referrals
    router.get('/referrals', need('read'), async (req, res) => {
      const status = REFERRAL_STATUSES[req.query.status] ? req.query.status : '';
      const data = await svc.list({ status, q: req.query.q, page: page(req) });
      res.render(ctx.view('referrals'), { title: 'Referrals', data, status, q: String(req.query.q || ''), page: page(req), errors: {}, form: {} });
    });
    router.post('/referrals', need('update'), async (req, res) => {
      const b = req.body || {};
      try {
        const customerId = Number(b.customerId) || null;
        const cust = customerId ? await ctx.manager.get('woocommerce').models.WcCustomer.findByPk(customerId) : null;
        if (customerId && !cust) throw new ValidationError({ customerId: 'No customer with this number.' }, 'No customer with this number.');
        const r = await svc.apply({ code: b.code, customerId, email: cust?.email || b.email, phone: cust?.phone || b.phone, name: cust ? [cust.firstName, cust.lastName].filter(Boolean).join(' ') : b.name, source: 'admin', actor: req.user, ip: clientIp(req) });
        req.flash('success', `Referral added (${REFERRAL_STATUSES[r.status]}).`);
        return res.redirect(back(req, `${BASE}/referrals/${r.id}`));
      } catch (err) {
        if (!errorsOf(err)) throw err;
        req.flash('error', err.message);
        return res.redirect(back(req, `${BASE}/referrals`));
      }
    });
    router.get('/referrals/:id', need('read'), async (req, res) => {
      const r = await models.Referral.findByPk(Number(req.params.id));
      if (!r) throw notFound('Referral');
      const C = ctx.manager.get('woocommerce').models.WcCustomer;
      const [referrer, referee] = await Promise.all([C.findByPk(r.referrerId, { paranoid: false }), r.refereeId ? C.findByPk(r.refereeId, { paranoid: false }) : null]);
      res.render(ctx.view('show'), { title: `Referral #${r.id}`, r, referrer, referee, s: svc.settings() });
    });
    router.post('/referrals/:id/approve', need('reward'), act(async (r, req) => { await svc.reward(r, { actor: req.user }); }, 'Rewards credited to both wallets.'));
    router.post('/referrals/:id/recheck', need('update'), act(async (r) => { await svc.evaluate(r); }, (r) => `Checked: ${REFERRAL_STATUSES[r.status]}.`));
    router.post('/referrals/:id/reject', need('update'), act(async (r, req) => { await svc.reject(r, String(req.body.reason || '').trim(), req.user); }, 'Referral rejected.'));
    router.post('/referrals/:id/reverse', need('reward'), act(async (r, req) => {
      const reason = String(req.body.reason || '').trim();
      if (!reason) throw new ValidationError({ reason: 'Enter a reason.' }, 'Enter a reason for reversing the rewards.');
      await svc.reverse(r, reason, { actor: req.user });
    }, 'Rewards reversed (taken back from the wallets).'));

    // Codes
    router.get('/codes', need('read'), async (req, res) => {
      const status = ['active', 'disabled'].includes(req.query.status) ? req.query.status : '';
      const data = await svc.listCodes({ q: req.query.q, status, page: page(req) });
      res.render(ctx.view('codes'), { title: 'Referral codes', data, status, q: String(req.query.q || ''), page: page(req) });
    });
    router.post('/codes/generate', need('update'), async (req, res) => {
      const n = await svc.generateAll(req.user);
      req.flash('success', n ? `Created ${n} referral code${n === 1 ? '' : 's'}.` : 'Every customer already has a code.');
      res.redirect(`${BASE}/codes`);
    });
    router.post('/codes/for/:customerId', need('update'), async (req, res) => {
      const c = await svc.codeFor(Number(req.params.customerId), { actor: req.user });
      req.flash('success', `Referral code ${c.code} is ready.`);
      res.redirect(back(req, `${BASE}/codes`));
    });
    router.post('/codes/:id', need('update'), async (req, res) => {
      const id = Number(req.params.id);
      try {
        if (req.body.code !== undefined) await svc.setCode(id, req.body.code, req.user);
        if (req.body.status) await svc.setCodeStatus(id, req.body.status, req.body.reason, req.user);
        req.flash('success', 'Referral code saved.');
      } catch (err) { if (!errorsOf(err) && err.status !== 404) throw err; req.flash('error', err.message); }
      res.redirect(back(req, `${BASE}/codes`));
    });

    // Settings
    router.get('/settings', need('read'), (req, res) => res.render(ctx.view('settings'), { title: 'Referral settings', s: svc.settings(), errors: {}, canSave: res.locals.rp.settings }));
    router.post('/settings', need('settings'), async (req, res) => {
      try {
        await svc.saveSettings(req.body || {}, req.user);
        req.flash('success', 'Referral settings saved.');
        return res.redirect(`${BASE}/settings`);
      } catch (err) {
        const errors = errorsOf(err);
        if (!errors) throw err;
        const b = req.body || {};
        return res.status(422).render(ctx.view('settings'), { title: 'Referral settings', s: { ...svc.settings(), ...b, referrer: { ...svc.settings().referrer, ...(b.referrer || {}) }, referee: { ...svc.settings().referee, ...(b.referee || {}) } }, errors, canSave: true });
      }
    });
  },

  apiMount: '/store/referrals',
  apiSection: 'referrals', // also at /api/:version/referrals (API Endpoint Management)
  apiRoutes(router, ctx) {
    const wallet = () => { const w = ctx.manager.get('woocommerce')?.ctx?.wallet; if (!w || !ctx.manager.isEnabled('woocommerce')) throw Object.assign(new Error('The TripQuickly Wallet is not available.'), { status: 503, expose: true }); return w; };
    const origins = config.security.corsOrigins;
    router.use(cors({ origin(origin, cb) { cb(null, !origin || origins.includes('*') || origins.includes(origin)); }, methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'x-api-secret'], maxAge: 600 }));
    router.use(apiHeaders);
    router.use((req, res, next) => (svc ? next() : res.status(503).json({ data: null, error: { status: 503, name: 'Unavailable', message: 'Referrals are starting…' } })));
    router.use(apiLimiter);
    router.use(apiAuthenticate);
    const fail = (res, err) => {
      const errors = errorsOf(err);
      if (errors) return res.status(422).json({ data: null, error: { status: 422, name: 'ValidationError', message: err.message, details: { errors } } });
      const status = err.status || 500;
      if (status >= 500) console.error('[referral api]', err);
      const message = status >= 500 && !err.expose ? 'Something went wrong.' : err.message;
      return res.status(status).json({ data: null, error: { status, name: err.name || 'Error', message, details: err.details || {} } });
    };
    /** Programme rules for the website (rewards, when they are given, terms). */
    router.get('/program', (req, res) => res.json({ data: svc.program() }));
    /** Check a code before checkout: { code, email?, phone? } → reward preview. */
    router.post('/validate', authLimiter, async (req, res) => {
      try {
        const v = await svc.validate(req.body?.code, { email: req.body?.email, phone: req.body?.phone });
        res.json({ data: { valid: true, code: v.code, referrer: v.referrer, reward: v.reward, message: v.message } });
      } catch (err) { fail(res, err); }
    });
    /**
     * Use a code before booking (e.g. at sign-up): { code, email | phone, name?, walletKey? }.
     * At checkout, simply send `referralCode` with POST /api/store/checkout (or the hotel booking).
     */
    router.post('/apply', authLimiter, async (req, res) => {
      try {
        const b = req.body || {};
        let customerId = null;
        if (b.walletKey) customerId = (await wallet().byKey(b.walletKey)).customerId;
        const r = await svc.apply({ code: b.code, customerId, email: b.email, phone: b.phone, name: b.name, source: 'api', ip: clientIp(req) });
        res.status(201).json({ data: { status: r.status, label: REFERRAL_STATUSES[r.status], code: r.code, expiresAt: r.expiresAt } });
      } catch (err) { fail(res, err); }
    });
    /** The customer's own code, share link, rewards and referrals (by their private wallet key). */
    router.get('/me/:walletKey', async (req, res) => {
      try { res.json({ data: await svc.publicInfo(req.params.walletKey) }); } catch (err) { fail(res, err); }
    });
  },
};
