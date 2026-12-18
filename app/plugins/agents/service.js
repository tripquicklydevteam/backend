/**
 * Agent reference-code bookings — agents bring customers with their coupon codes (or their reference code);
 * every booking made that way is credited to the agent with a commission.
 *
 *  Commission lifecycle:
 *    pending   booking made with the agent's code
 *    approved  earned — when the booking is paid in full or the trip has happened (setting); payable
 *    paid      included in a payout marked paid (TDS deducted)
 *    cancelled booking cancelled before the commission was paid
 *    reversed  booking cancelled after the commission was paid → taken back from the next payout (recovered)
 *
 *  Rates: tier by the agent's sales in the last 12 months (Silver / Gold / Platinum…), or a fixed rate per agent;
 *  the rate is fixed on the booking when it is made. Money: minor units (paise) inside, rupees in the database.
 */
import { Op } from 'sequelize';
import { randomInt } from 'node:crypto';
import { ValidationError, HttpError, notFound } from '../../services/errors.js';
import { randomToken, sha256 } from '../../services/crypto.js';

export const AGENT_STATUSES = { pending: 'Waiting for approval', active: 'Active', suspended: 'Suspended', rejected: 'Rejected' };
export const COMMISSION_STATUSES = { pending: 'Pending', approved: 'Earned', paid: 'Paid', cancelled: 'Cancelled', reversed: 'Reversed', recovered: 'Recovered' };
export const PAYOUT_STATUSES = { pending: 'To pay', paid: 'Paid', cancelled: 'Cancelled' };
export const EARN_ON = { paid: 'Booking paid in full', travelled: 'Trip done (after the travel / check-out date)' };
export const DEFAULT_SETTINGS = {
  tiers: [
    { name: 'Silver', minSales: 0, packagesRate: 5, hotelsRate: 8 },
    { name: 'Gold', minSales: 500000, packagesRate: 7, hotelsRate: 10 },
    { name: 'Platinum', minSales: 1500000, packagesRate: 9, hotelsRate: 12 },
  ],
  base: 'net', // net = booking total without taxes (after discount) · total = with taxes
  earnOn: 'travelled',
  tdsPercent: 2, // Income-tax section 194H (commission); check with your accountant
  tdsWithoutPan: 20, // when the agent has no PAN on file
  minPayout: 1000, // ₹
  codePrefix: 'AG',
  coupon: { discountType: 'percent', amount: 5, appliesTo: 'all', validDays: 365, usageLimit: null }, // default coupon made for new agents
  autoCoupon: true,
  agentsCreateCoupons: false, // agents may make their own coupons …
  agentMaxPercent: 10, // … up to this % discount
  agentMaxCoupons: 5, // … and this many coupons
  showContact: false, // agents see their customers' phone / email
  applications: true, // agents can apply through the Store API
  notify: true, // emails to agents (welcome, booking, payout)
  terms: 'Commission is paid on bookings made with your codes, after the trip, minus TDS. Cancelled bookings earn no commission.',
};

const toMinor = (v) => Math.round(Number(v || 0) * 100);
const fromMinor = (m) => Math.round(Number(m || 0)) / 100;
const dec = (m) => fromMinor(m).toFixed(2);
const clean = (v, n = 190) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PKG_CANCELLED = ['cancelled', 'refunded', 'failed'];
const HOTEL_CANCELLED = ['cancelled', 'no_show'];
const addDays = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const pad = (n) => String(n).padStart(2, '0');
const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "••••6789" */
export const maskTail = (v, keep = 4) => { const s = String(v || ''); return s ? `${'•'.repeat(Math.max(0, Math.min(6, s.length - keep)))}${s.slice(-keep)}` : ''; };

/**
 * @param {object} d
 * @param {object} d.models      { Agent, AgentCoupon, AgentBooking, AgentPayout }
 * @param {object} d.core        { User, Role, Permission }
 * @param {() => object|null} d.wc     { models: { WcOrder, WcOrderItem, WcCoupon }, payments, seal, open }
 * @param {() => object|null} d.hotel  { HotelBooking }
 * @param {() => object} d.config / d.setConfig
 * @param {(p) => Promise} d.audit · d.mail · d.hashPassword(plain) · d.appUrl · d.invalidatePerms()
 */
export function createAgentService(d) {
  const { Agent, AgentCoupon, AgentBooking, AgentPayout } = d.models;
  const audit = d.audit || (async () => {});
  const money = (minor) => `₹${fromMinor(minor).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const WC = () => { const w = d.wc(); if (!w?.models?.WcOrder) throw new HttpError(503, 'Agents need the WooCommerce plugin.'); return w; };
  const fail = (errors) => { throw new ValidationError(errors, Object.values(errors)[0]); };
  const seal = (v) => (d.wc()?.seal ? d.wc().seal(v) : v);
  const open = (v) => (d.wc()?.open ? d.wc().open(v) : v);
  /** Tell other plugins (e.g. Notifications) — never fails the caller. */
  const emit = async (event, payload) => { try { if (d.emit) await d.emit(event, payload); } catch (err) { console.error(`[agents] ${event}:`, err.message); } };
  const agentFacts = (a) => ({ id: a.id, name: a.name, firstName: String(a.name || '').split(' ')[0], company: a.company, code: a.code, email: a.email, phone: a.phone, city: a.city, status: a.status });

  // ── settings ────────────────────────────────────────────────────────────────
  function settings() {
    const c = d.config()?.settings || {};
    const s = { ...DEFAULT_SETTINGS, ...c, coupon: { ...DEFAULT_SETTINGS.coupon, ...(c.coupon || {}) } };
    s.tiers = (Array.isArray(c.tiers) && c.tiers.length ? c.tiers : DEFAULT_SETTINGS.tiers).map((t) => ({ ...t })).sort((a, b) => a.minSales - b.minSales);
    return s;
  }
  async function saveSettings(body = {}, actor = null) {
    const on = (v) => v === true || v === 'on' || v === 'true' || v === '1';
    const errors = {};
    const num = (k, v, min, max) => { const n = Number(v); if (v === '' || v === undefined || !Number.isFinite(n) || n < min || n > max) { errors[k] = `Enter a number from ${min} to ${max}.`; return min; } return Math.round(n * 100) / 100; };
    const int = (k, v, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) { errors[k] = `Enter a whole number from ${min} to ${max}.`; return min; } return n; };
    const tiers = [].concat(body.tiers || []).map((t, i) => ({ i, name: clean(t?.name, 40), minSales: t?.minSales, packagesRate: t?.packagesRate, hotelsRate: t?.hotelsRate }))
      .filter((t) => t.name).map((t) => ({ name: t.name, minSales: num(`tiers.${t.i}.minSales`, t.minSales, 0, 1e10), packagesRate: num(`tiers.${t.i}.packagesRate`, t.packagesRate, 0, 50), hotelsRate: num(`tiers.${t.i}.hotelsRate`, t.hotelsRate, 0, 50) }));
    if (!tiers.length) errors.tiers = 'Keep at least one tier.';
    if (tiers.length && !tiers.some((t) => t.minSales === 0)) errors.tiers = 'One tier must start at ₹0 sales (the starting tier).';
    if (new Set(tiers.map((t) => t.name.toLowerCase())).size !== tiers.length) errors.tiers = 'Tier names must be different.';
    const c = body.coupon || {};
    const next = {
      tiers: tiers.sort((a, b) => a.minSales - b.minSales),
      base: body.base === 'total' ? 'total' : 'net', earnOn: EARN_ON[body.earnOn] ? body.earnOn : 'travelled',
      tdsPercent: num('tdsPercent', body.tdsPercent, 0, 30), tdsWithoutPan: num('tdsWithoutPan', body.tdsWithoutPan, 0, 30), minPayout: num('minPayout', body.minPayout, 0, 1e7),
      codePrefix: String(body.codePrefix ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6),
      coupon: { discountType: c.discountType === 'fixed_cart' ? 'fixed_cart' : 'percent', amount: num('coupon.amount', c.amount, 0.01, c.discountType === 'fixed_cart' ? 1e6 : 100), appliesTo: ['all', 'packages', 'hotels', 'homestays'].includes(c.appliesTo) ? c.appliesTo : 'all', validDays: int('coupon.validDays', Number(c.validDays ?? 0), 0, 3650), usageLimit: c.usageLimit === '' || c.usageLimit == null ? null : int('coupon.usageLimit', Number(c.usageLimit), 1, 1e6) },
      autoCoupon: on(body.autoCoupon), agentsCreateCoupons: on(body.agentsCreateCoupons), agentMaxPercent: num('agentMaxPercent', body.agentMaxPercent, 0, 100), agentMaxCoupons: int('agentMaxCoupons', Number(body.agentMaxCoupons), 0, 100),
      showContact: on(body.showContact), applications: on(body.applications), notify: on(body.notify), terms: String(body.terms || '').trim().slice(0, 2000),
    };
    if (Object.keys(errors).length) fail(errors);
    await d.setConfig({ ...d.config(), settings: next });
    await audit({ action: 'agents.settings', user: actor, entityType: 'agent-settings', entityLabel: 'Agent settings', after: next });
    return settings();
  }

  // ── tiers & rates ───────────────────────────────────────────────────────────
  /** Agent sales (minor) in the last 365 days, cancelled bookings excluded. */
  async function sales12m(agentId) {
    const since = new Date(Date.now() - 365 * 86_400_000);
    const rows = await AgentBooking.findAll({ where: { agentId, bookedAt: { [Op.gte]: since } }, attributes: ['amount', 'status'] });
    return rows.filter((r) => !['cancelled', 'reversed', 'recovered'].includes(r.status)).reduce((t, r) => t + toMinor(r.amount), 0);
  }
  /** { tier, next, sales, toNext } — fixed tier wins over the automatic one. */
  async function tierOf(agent) {
    const s = settings();
    const sales = await sales12m(agent.id);
    const auto = [...s.tiers].reverse().find((t) => sales >= toMinor(t.minSales)) || s.tiers[0];
    const tier = (agent.tier && s.tiers.find((t) => t.name === agent.tier)) || auto;
    const next = s.tiers.find((t) => toMinor(t.minSales) > sales && toMinor(t.minSales) > toMinor(tier.minSales)) || null;
    return { tier, next, sales, toNext: next ? toMinor(next.minSales) - sales : 0, fixed: Boolean(agent.tier && s.tiers.some((t) => t.name === agent.tier)) };
  }
  async function rateFor(agent, type) {
    const own = type === 'hotel' ? agent.hotelsRate : agent.packagesRate;
    if (own !== null && own !== undefined && own !== '') return Number(own);
    const { tier } = await tierOf(agent);
    return Number(type === 'hotel' ? tier.hotelsRate : tier.packagesRate) || 0;
  }

  // ── agents ──────────────────────────────────────────────────────────────────
  function randomCode() {
    const s = settings();
    let r = '';
    for (let i = 0; i < 6; i++) r += ALPHABET[randomInt(ALPHABET.length)];
    return s.codePrefix ? `${s.codePrefix}-${r}` : r;
  }
  async function uniqueCode(wanted) {
    if (wanted) {
      const code = String(wanted).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
      if (!/^[A-Z0-9][A-Z0-9-]{3,19}$/.test(code)) fail({ code: 'Use 4–20 letters, numbers or dashes.' });
      if (await Agent.findOne({ where: { code }, paranoid: false })) fail({ code: `${code} is already used by another agent.` });
      return code;
    }
    for (let i = 0; i < 20; i++) { const c = randomCode(); if (!(await Agent.findOne({ where: { code: c }, paranoid: false }))) return c; }
    throw new HttpError(500, 'Could not make a unique agent code.');
  }
  /** Validate profile fields (team or agent). */
  function profileInput(b = {}, { forAgent = false, current = null } = {}) {
    const errors = {};
    const v = {
      name: clean(b.name, 150), company: clean(b.company, 150) || null, email: clean(b.email, 190).toLowerCase(), phone: clean(b.phone, 40) || null,
      city: clean(b.city, 100) || null, state: clean(b.state, 100) || null,
      gstin: clean(b.gstin, 15).toUpperCase() || null, pan: clean(b.pan, 10).toUpperCase() || null,
    };
    if (v.name.length < 2) errors.name = 'Enter the agent’s name.';
    if (!EMAIL_RE.test(v.email)) errors.email = 'Enter a valid email address.';
    if (v.phone && v.phone.replace(/\D/g, '').length < 10) errors.phone = 'Enter a mobile number with at least 10 digits.';
    if (v.pan && !PAN_RE.test(v.pan)) errors.pan = 'PAN looks like ABCDE1234F.';
    if (v.gstin && !GSTIN_RE.test(v.gstin)) errors.gstin = 'GSTIN has 15 characters, e.g. 27ABCDE1234F1Z5.';
    if (forAgent && current) { v.email = current.email; } // agents cannot change their login email
    // Payout details
    if (b.payout && typeof b.payout === 'object') {
      const p = b.payout;
      const method = p.method === 'bank' ? 'bank' : p.method === 'upi' ? 'upi' : null;
      const prev = current?.payout || {};
      if (method === 'upi') {
        const upiId = clean(p.upiId, 100);
        if (!UPI_RE.test(upiId)) errors['payout.upiId'] = 'Enter a UPI ID like name@bank.';
        v.payout = { method, upiId };
      } else if (method === 'bank') {
        const acct = String(p.accountNumber || '').replace(/\s/g, '');
        const keep = !acct && prev.accountNumber; // empty = keep the saved number
        if (!keep && !/^\d{6,18}$/.test(acct)) errors['payout.accountNumber'] = 'Enter the account number (6–18 digits).';
        const ifsc = clean(p.ifsc, 11).toUpperCase();
        if (!IFSC_RE.test(ifsc)) errors['payout.ifsc'] = 'IFSC looks like HDFC0001234.';
        const accountName = clean(p.accountName, 120);
        if (accountName.length < 2) errors['payout.accountName'] = 'Enter the account holder’s name.';
        v.payout = { method, accountName, ifsc, bankName: clean(p.bankName, 100) || null, accountNumber: keep ? prev.accountNumber : seal(acct), last4: keep ? prev.last4 : acct.slice(-4) };
      } else v.payout = null;
    }
    return { v, errors };
  }
  /** Payout details safe to show (account number masked). */
  const payoutView = (p, { full = false } = {}) => {
    if (!p) return null;
    if (p.method === 'upi') return { method: 'upi', label: `UPI ${full ? p.upiId : maskTail(String(p.upiId).split('@')[0], 2) + '@' + String(p.upiId).split('@')[1]}`, upiId: full ? p.upiId : null };
    return { method: 'bank', label: `${p.bankName ? `${p.bankName} · ` : ''}A/c ${full ? open(p.accountNumber) : `••••${p.last4 || ''}`} · ${p.ifsc}`, accountName: p.accountName, ifsc: p.ifsc, accountNumber: full ? open(p.accountNumber) : null, last4: p.last4 };
  };

  async function agentRole() {
    const { Role, Permission } = d.core;
    let role = await Role.findOne({ where: { code: 'agent' } });
    if (!role) role = await Role.create({ name: 'Agent', code: 'agent', description: 'Travel agents: sign in to their own Agent portal (bookings, commission, payouts). No other admin access.', isSystem: false, adminAccess: true, level: 15 });
    if (!(await Permission.findOne({ where: { roleId: role.id, subject: 'agent-portal', action: 'read' } }))) {
      await Permission.create({ roleId: role.id, subject: 'agent-portal', action: 'read' });
      d.invalidatePerms?.(role.id);
    }
    return role;
  }

  /** Login for an agent (admin user with the Agent role) + an email to set the password. */
  async function ensureLogin(agent, actor = null) {
    const { User } = d.core;
    const role = await agentRole();
    let user = agent.userId ? await User.findByPk(agent.userId) : null;
    if (!user) {
      const taken = await User.findOne({ where: { email: agent.email } });
      if (taken) fail({ email: 'A user with this email already exists. Use another email for the agent login.' });
      const [firstname, ...rest] = agent.name.split(' ');
      user = await User.create({ firstname, lastname: rest.join(' ') || null, email: agent.email, roleId: role.id, isActive: agent.status === 'active', passwordHash: await d.hashPassword(randomToken(24)), createdById: actor?.id || null });
      agent.userId = user.id;
      await agent.save();
    }
    return user;
  }
  /** Email a link to choose a password (valid 7 days). */
  async function invite(agent, actor = null) {
    const { User } = d.core;
    if (agent.status !== 'active') throw new HttpError(409, 'Only active agents can sign in.');
    await ensureLogin(agent, actor);
    const user = await (typeof User.scope === 'function' ? User.scope('withSecrets') : User).findByPk(agent.userId); // reset token fields are secret
    const token = randomToken(32);
    user.resetTokenHash = sha256(token);
    user.resetTokenExpiresAt = new Date(Date.now() + 7 * 86_400_000);
    await user.save();
    agent.invitedAt = new Date();
    await agent.save();
    const url = `${d.appUrl()}/admin/auth/reset-password?token=${token}&email=${encodeURIComponent(user.email)}`;
    if (d.mail) {
      await d.mail({
        to: user.email, subject: 'Your TripQuickly agent account',
        text: `Hi ${agent.name},\n\nYour agent account is ready. Your agent code is ${agent.code}.\nChoose your password within 7 days:\n${url}\n\nThen sign in at ${d.appUrl()}/admin to see your bookings, commission and payouts.`,
        html: `<p>Hi ${esc(agent.name)},</p><p>Your agent account is ready. Your agent code is <strong>${esc(agent.code)}</strong>.</p><p><a href="${esc(url)}">Choose your password</a> (valid for 7 days), then sign in at ${esc(d.appUrl())}/admin to see your bookings, commission and payouts.</p>`,
      }).catch(() => {});
    }
    await audit({ action: 'agents.invite', user: actor, entityType: 'agent', entityId: agent.id, entityLabel: agent.name });
    return url;
  }

  async function createAgent(body, actor = null, { source = 'admin' } = {}) {
    const { v, errors } = profileInput(body);
    if (await Agent.findOne({ where: { email: v.email }, paranoid: false })) errors.email = 'An agent with this email already exists.';
    if (Object.keys(errors).length) fail(errors);
    const code = await uniqueCode(body.code);
    const rate = (k) => (body[k] === '' || body[k] === undefined || body[k] === null ? null : Number(body[k]));
    const pr = rate('packagesRate'); const hr = rate('hotelsRate');
    if ((pr !== null && !(pr >= 0 && pr <= 50)) || (hr !== null && !(hr >= 0 && hr <= 50))) fail({ packagesRate: 'Commission rates are 0 to 50 %.' });
    const active = source === 'admin';
    const agent = await Agent.create({
      ...v, code, status: active ? 'active' : 'pending', source, tier: clean(body.tier, 40) || null, packagesRate: pr, hotelsRate: hr,
      canCreateCoupons: body.canCreateCoupons === 'on' ? true : body.canCreateCoupons === 'off' ? false : null, notes: String(body.notes || '').slice(0, 5000) || null,
      approvedAt: active ? new Date() : null, approvedById: active ? actor?.id || null : null, createdById: actor?.id || null,
    });
    await audit({ action: source === 'admin' ? 'agents.create' : 'agents.apply', user: actor, entityType: 'agent', entityId: agent.id, entityLabel: agent.name, after: { code, email: agent.email } });
    if (active) await onActivated(agent, actor, { invite: body.invite !== 'off' });
    await emit(source === 'application' ? 'agents.applied' : 'agents.created', { agent: agentFacts(agent), user: actor });
    return agent;
  }
  async function onActivated(agent, actor, { invite: sendInvite = true } = {}) {
    await ensureLogin(agent, actor);
    const s = settings();
    if (s.autoCoupon && !(await AgentCoupon.findOne({ where: { agentId: agent.id } }))) {
      await createCoupon(agent, { code: agent.code.toLowerCase() }, actor).catch((err) => console.error('[agents] default coupon:', err.message));
    }
    if (sendInvite) await invite(agent, actor);
  }
  async function updateAgent(agent, body, actor = null, { byAgent = false } = {}) {
    // Payout details are only checked when they are sent (the stored account number is encrypted).
    const { payout: _stored, ...plain } = agent.get?.({ plain: true }) || {};
    const { v, errors } = profileInput({ ...plain, ...body, payout: body.payout && typeof body.payout === 'object' && body.payout.method ? body.payout : undefined }, { forAgent: byAgent, current: agent });
    if (!byAgent && v.email !== agent.email && (await Agent.findOne({ where: { email: v.email }, paranoid: false }))) errors.email = 'An agent with this email already exists.';
    if (Object.keys(errors).length) fail(errors);
    const before = { name: agent.name, email: agent.email, phone: agent.phone, pan: agent.pan, gstin: agent.gstin, payout: payoutView(agent.payout)?.label || null };
    Object.assign(agent, v);
    if (!byAgent) {
      const rate = (k) => (body[k] === '' || body[k] === undefined || body[k] === null ? null : Number(body[k]));
      const pr = rate('packagesRate'); const hr = rate('hotelsRate');
      if ((pr !== null && !(pr >= 0 && pr <= 50)) || (hr !== null && !(hr >= 0 && hr <= 50))) fail({ packagesRate: 'Commission rates are 0 to 50 %.' });
      Object.assign(agent, { packagesRate: pr, hotelsRate: hr, tier: clean(body.tier, 40) || null, notes: String(body.notes ?? agent.notes ?? '').slice(0, 5000) || null,
        canCreateCoupons: body.canCreateCoupons === 'on' ? true : body.canCreateCoupons === 'off' ? false : null });
      if (body.code && String(body.code).toUpperCase() !== agent.code) agent.code = await uniqueCode(body.code);
    }
    await agent.save();
    if (agent.userId && d.core.User) { const u = await d.core.User.findByPk(agent.userId); if (u && !byAgent && u.email !== agent.email) { u.email = agent.email; await u.save(); } }
    await audit({ action: byAgent ? 'agents.profile' : 'agents.update', user: actor, entityType: 'agent', entityId: agent.id, entityLabel: agent.name, before, after: { name: agent.name, email: agent.email, phone: agent.phone, pan: agent.pan, gstin: agent.gstin, payout: payoutView(agent.payout)?.label || null } });
    return agent;
  }
  /** approve | reject | suspend | reactivate */
  async function setStatus(agent, action, reason = '', actor = null) {
    const to = { approve: 'active', reactivate: 'active', reject: 'rejected', suspend: 'suspended' }[action];
    if (!to) fail({ action: 'Unknown action.' });
    if (action === 'approve' && agent.status !== 'pending') throw new HttpError(409, 'Only waiting applications can be approved.');
    if (action === 'reject' && agent.status !== 'pending') throw new HttpError(409, 'Only waiting applications can be rejected.');
    if (action === 'suspend' && agent.status !== 'active') throw new HttpError(409, 'Only active agents can be suspended.');
    if (action === 'reactivate' && agent.status !== 'suspended') throw new HttpError(409, 'Only suspended agents can be reactivated.');
    const from = agent.status;
    Object.assign(agent, { status: to, statusReason: to === 'active' ? null : clean(reason, 300) || null });
    if (action === 'approve') Object.assign(agent, { approvedAt: new Date(), approvedById: actor?.id || null });
    await agent.save();
    // Login and coupons follow the status.
    if (agent.userId) { const u = await d.core.User.findByPk(agent.userId); if (u) { u.isActive = to === 'active'; if (to !== 'active') u.tokenVersion = (u.tokenVersion || 0) + 1; await u.save(); } }
    const W = d.wc();
    // Suspended / rejected: switch the agent's coupons off (marked [auto-off]); reactivated: switch those back on.
    if (W?.models?.WcCoupon) for (const ac of await AgentCoupon.findAll({ where: { agentId: agent.id } })) {
      const c = await W.models.WcCoupon.findByPk(ac.couponId);
      if (!c) continue;
      const desc = String(c.description || '');
      if (to === 'active' && !c.enabled && desc.includes('[auto-off]')) { c.enabled = true; c.description = desc.replace(/\s*\[auto-off\]/, '').slice(0, 300); await c.save(); }
      if (to !== 'active' && c.enabled) { c.enabled = false; c.description = `${desc} [auto-off]`.trim().slice(0, 300); await c.save(); }
    }
    await audit({ action: `agents.${action}`, user: actor, entityType: 'agent', entityId: agent.id, entityLabel: agent.name, before: { status: from }, after: { status: to }, meta: { reason: reason || null } });
    if (action === 'approve') await onActivated(agent, actor);
    await emit('agents.statusChanged', { agent: agentFacts(agent), from, to, action, reason: reason || null, user: actor });
    return agent;
  }
  const agentForUser = (userId) => (userId ? Agent.findOne({ where: { userId } }) : null);

  // ── coupons ─────────────────────────────────────────────────────────────────
  /** Make a WooCommerce coupon for the agent. Agents (byAgent) are held to the limits in Settings. */
  async function createCoupon(agent, body = {}, actor = null, { byAgent = false } = {}) {
    const W = WC();
    const s = settings();
    if (agent.status !== 'active') throw new HttpError(409, 'Coupons can only be made for active agents.');
    const errors = {};
    const code = String(body.code || `${agent.code}-${randomInt(100, 999)}`).trim().toLowerCase().replace(/\s+/g, '').slice(0, 64);
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(code)) errors.code = 'Use 2–64 letters, numbers, - or _.';
    else if (await W.models.WcCoupon.findOne({ where: { code }, paranoid: false })) errors.code = 'This coupon code already exists.';
    const discountType = ['percent', 'fixed_cart'].includes(body.discountType) ? body.discountType : s.coupon.discountType;
    const amount = body.amount === undefined || body.amount === '' ? Number(s.coupon.amount) : Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) errors.amount = 'Enter a discount greater than 0.';
    if (discountType === 'percent' && amount > 100) errors.amount = 'A percentage cannot exceed 100.';
    const appliesTo = ['all', 'packages', 'hotels', 'homestays'].includes(body.appliesTo) ? body.appliesTo : s.coupon.appliesTo;
    const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt || '') ? body.expiresAt : s.coupon.validDays > 0 ? addDays(todayStr(), s.coupon.validDays) : null;
    if (expiresAt && expiresAt < todayStr()) errors.expiresAt = 'The end date is in the past.';
    const usageLimit = body.usageLimit === undefined ? s.coupon.usageLimit : body.usageLimit === '' || body.usageLimit === null ? null : Number(body.usageLimit);
    if (usageLimit !== null && (!Number.isInteger(usageLimit) || usageLimit < 1)) errors.usageLimit = 'Enter a whole number of uses (or leave empty for no limit).';
    const minSpend = body.minSpend === undefined || body.minSpend === '' ? null : Number(body.minSpend);
    if (minSpend !== null && (!Number.isFinite(minSpend) || minSpend < 0)) errors.minSpend = 'Enter a positive amount.';
    if (byAgent) {
      const allowed = agent.canCreateCoupons ?? s.agentsCreateCoupons;
      if (!allowed) throw new HttpError(403, 'Ask the TripQuickly team to create coupons for you.');
      if (discountType !== 'percent') errors.discountType = 'Agents can make percentage coupons only.';
      if (amount > s.agentMaxPercent) errors.amount = `The most you can give is ${s.agentMaxPercent}%.`;
      if ((await AgentCoupon.count({ where: { agentId: agent.id } })) >= s.agentMaxCoupons) errors.code = `You can have up to ${s.agentMaxCoupons} coupons.`;
    }
    if (Object.keys(errors).length) fail(errors);
    const coupon = await W.models.WcCoupon.create({
      code, description: `Agent ${agent.code} — ${agent.name}`.slice(0, 300), discountType, amount, enabled: true, expiresAt, minSpend, maxSpend: null,
      usageLimit, usageLimitPerUser: null, usageCount: 0, individualUse: true, appliesTo, packages: [], excludePackages: [], allowedEmails: [], hotelIds: [], roomTypeIds: [],
    });
    const ac = await AgentCoupon.create({ agentId: agent.id, couponId: coupon.id, code, byAgent, createdById: actor?.id || null });
    await audit({ action: 'agents.coupon', user: actor, entityType: 'agent', entityId: agent.id, entityLabel: agent.name, after: { code, discountType, amount, appliesTo, expiresAt } });
    return { ac, coupon };
  }
  async function setCouponEnabled(agent, couponId, enabled, actor = null, { byAgent = false } = {}) {
    const ac = await AgentCoupon.findOne({ where: { agentId: agent.id, couponId: Number(couponId) } });
    if (!ac) throw notFound('Coupon');
    if (byAgent && !ac.byAgent) throw new HttpError(403, 'This coupon is managed by the TripQuickly team.');
    const c = await WC().models.WcCoupon.findByPk(ac.couponId);
    if (!c) throw notFound('Coupon');
    c.enabled = Boolean(enabled);
    await c.save();
    await audit({ action: enabled ? 'agents.coupon.enable' : 'agents.coupon.disable', user: actor, entityType: 'agent', entityId: agent.id, entityLabel: ac.code });
    return c;
  }
  async function couponsOf(agentId) {
    const list = await AgentCoupon.findAll({ where: { agentId }, order: [['id', 'ASC']] });
    if (!list.length) return [];
    const W = d.wc();
    const coupons = W?.models?.WcCoupon ? new Map((await W.models.WcCoupon.findAll({ where: { id: list.map((x) => x.couponId) }, paranoid: false })).map((c) => [c.id, c])) : new Map();
    const bookings = await AgentBooking.findAll({ where: { agentId }, attributes: ['code', 'amount', 'status'] });
    return list.map((ac) => {
      const c = coupons.get(ac.couponId);
      const mine = bookings.filter((b) => b.code === ac.code && !['cancelled', 'reversed', 'recovered'].includes(b.status));
      return { ac, coupon: c, bookings: mine.length, sales: mine.reduce((t, b) => t + toMinor(b.amount), 0), state: !c || c.deletedAt ? 'deleted' : !c.enabled ? 'off' : c.expiresAt && c.expiresAt < todayStr() ? 'expired' : c.usageLimit && c.usageCount >= c.usageLimit ? 'used up' : 'active' };
    });
  }

  // ── bookings & commission ───────────────────────────────────────────────────
  function note(row, by, text) { row.notes = [...(Array.isArray(row.notes) ? row.notes : []), { at: new Date().toISOString(), by, text: String(text).slice(0, 500) }]; }
  /** Facts about a package order / hotel booking used for commission. */
  async function facts(type, ref) {
    if (type === 'hotel') {
      return {
        number: ref.number || `#${ref.id}`, title: ref.hotelName || null, customerId: ref.customerId || null, customerName: ref.customerName || null,
        travellers: (Number(ref.adults) || 0) + (Number(ref.children) || 0), travelDate: ref.checkIn || null, endDate: ref.checkOut || null,
        amount: toMinor(ref.total) - toMinor(ref.refundedTotal || 0), discount: toMinor(ref.discountTotal), tax: toMinor(ref.taxTotal),
        cancelled: HOTEL_CANCELLED.includes(ref.status), paid: ref.paymentStatus === 'paid' || toMinor(ref.amountPaid) >= toMinor(ref.total),
        done: ref.status === 'checked_out' || (ref.checkOut && ref.checkOut <= todayStr() && ['confirmed', 'checked_in', 'checked_out'].includes(ref.status)), status: ref.status, coupon: ref.couponCode ? String(ref.couponCode).toLowerCase() : null,
        bookedAt: ref.createdAt,
      };
    }
    const items = await WC().models.WcOrderItem.findAll({ where: { orderId: ref.id } });
    const dates = items.map((i) => i.travelDate).filter(Boolean).sort();
    return {
      number: ref.number || `#${ref.id}`, title: [...new Set(items.map((i) => i.name))].join(', ').slice(0, 255) || null, customerId: ref.customerId || null, customerName: ref.customerName || null,
      travellers: items.reduce((n, i) => n + (Number(i.quantity) || 0), 0), travelDate: dates[0] || ref.travelDate || null, endDate: dates[dates.length - 1] || ref.travelDate || null,
      amount: toMinor(ref.total) - toMinor(ref.refundedTotal || 0), discount: toMinor(ref.discountTotal), tax: toMinor(ref.taxTotal) + toMinor(ref.tcsTotal || 0),
      cancelled: PKG_CANCELLED.includes(ref.status), paid: ['processing', 'completed'].includes(ref.status) || (toMinor(ref.amountPaid) >= toMinor(ref.total) && toMinor(ref.total) > 0),
      done: ref.status === 'completed' || (Boolean(dates[dates.length - 1] || ref.travelDate) && (dates[dates.length - 1] || ref.travelDate) < todayStr() && !PKG_CANCELLED.includes(ref.status) && ['processing', 'completed'].includes(ref.status)),
      status: ref.status, coupons: (ref.couponLines || []).map((c) => String(c.code || '').toLowerCase()).filter(Boolean), bookedAt: ref.createdAt,
    };
  }
  const baseOf = (f) => (settings().base === 'total' ? f.amount : Math.max(0, f.amount - f.tax));

  /**
   * Credit a booking to an agent (by one of their coupon codes, their agent code, or by the team).
   * Idempotent: a booking belongs to one agent only.
   */
  async function attribute(type, ref, { couponCode = null, agentCode = null, agentId = null, actor = null } = {}) {
    if (!ref?.id) return null;
    const existing = await AgentBooking.findOne({ where: { type, refId: ref.id } });
    if (existing) return sync(type, ref);
    const f = await facts(type, ref);
    let agent = null; let via = 'coupon'; let code = null;
    const codes = [couponCode, ...(f.coupons || []), f.coupon].filter(Boolean).map((c) => String(c).toLowerCase());
    for (const c of codes) { const ac = await AgentCoupon.findOne({ where: { code: c } }); if (ac) { agent = await Agent.findByPk(ac.agentId); code = c; break; } }
    if (!agent && agentCode) { agent = await Agent.findOne({ where: { code: String(agentCode).trim().toUpperCase() } }); via = 'reference'; code = agent?.code || null; }
    if (!agent && agentId) { agent = await Agent.findByPk(agentId); via = 'manual'; code = null; }
    if (!agent || agent.status !== 'active') return null;
    if (agent.userId && ref.createdById && agent.userId === ref.createdById && via !== 'manual') return null; // not for bookings an agent makes in the admin for themself
    const rate = await rateFor(agent, type);
    const base = baseOf(f);
    const row = await AgentBooking.create({
      agentId: agent.id, type, refId: ref.id, number: f.number, via, code, title: f.title, customerId: f.customerId, customerName: f.customerName, travellers: f.travellers,
      travelDate: f.travelDate, endDate: f.endDate, amount: dec(f.amount), discount: dec(f.discount), base: dec(base), rate, commission: dec(Math.round((base * rate) / 100)),
      status: 'pending', bookingStatus: f.status, bookedAt: f.bookedAt || new Date(), adjusted: false, payoutId: null, recoveryPayoutId: null,
      notes: [{ at: new Date().toISOString(), by: actor?.email || 'System', text: `${type === 'hotel' ? 'Hotel booking' : 'Order'} ${f.number} credited to ${agent.name} (${via === 'coupon' ? `coupon ${code}` : via === 'reference' ? `agent code ${code}` : 'by the team'}) at ${rate}%.` }],
    });
    await audit({ action: 'agents.booking', user: actor, entityType: 'agent', entityId: agent.id, entityLabel: agent.name, after: { booking: f.number, via, commission: row.commission } });
    if (settings().notify && d.mail) {
      d.mail({ to: agent.email, subject: `New booking with your code — ${f.number}`, text: `Hi ${agent.name},\n\n${f.customerName || 'A customer'} booked ${f.title || 'a trip'} (${f.number}) with your code ${code || agent.code}. Commission: ${money(toMinor(row.commission))} (${COMMISSION_STATUSES.pending.toLowerCase()}).`, html: `<p>Hi ${esc(agent.name)},</p><p>${esc(f.customerName || 'A customer')} booked ${esc(f.title || 'a trip')} (${esc(f.number)}) with your code <strong>${esc(code || agent.code)}</strong>. Commission: <strong>${esc(money(toMinor(row.commission)))}</strong> (pending).</p>` }).catch(() => {});
    }
    await emit('agents.booking', { agent: agentFacts(agent), booking: row.get ? row.get({ plain: true }) : row, type, number: f.number, customerName: f.customerName, commission: Number(row.commission), user: actor });
    return sync(type, ref, row);
  }

  /** Bring a commission in line with its booking (amounts while unpaid, earned / cancelled state). */
  async function sync(type, ref, row = null) {
    row = row || (await AgentBooking.findOne({ where: { type, refId: ref.id } }));
    if (!row) return null;
    const f = await facts(type, ref);
    const s = settings();
    let changed = false;
    if (row.bookingStatus !== f.status) { row.bookingStatus = f.status; changed = true; }
    // Dates and travellers always follow the booking (date changes, rooms added …).
    for (const k of ['travelDate', 'endDate', 'travellers', 'customerName']) if (f[k] !== undefined && f[k] !== null && row[k] !== f[k]) { row[k] = f[k]; changed = true; }
    if (['pending', 'approved'].includes(row.status) && !row.adjusted && !f.cancelled) {
      const base = baseOf(f);
      const comm = Math.round((base * Number(row.rate)) / 100);
      if (toMinor(row.amount) !== f.amount || toMinor(row.commission) !== comm) {
        Object.assign(row, { amount: dec(f.amount), base: dec(base), commission: dec(comm) });
        changed = true;
      }
    }
    if (f.cancelled && ['pending', 'approved'].includes(row.status)) {
      Object.assign(row, { status: 'cancelled', cancelledAt: new Date() });
      note(row, 'System', `Booking ${f.status} — no commission.`);
      changed = true;
    } else if (f.cancelled && row.status === 'paid') {
      Object.assign(row, { status: 'reversed', cancelledAt: new Date() });
      note(row, 'System', `Booking ${f.status} after the commission was paid — ${money(toMinor(row.commission))} will be taken from the next payout.`);
      changed = true;
    } else if (row.status === 'pending' && (s.earnOn === 'paid' ? f.paid : f.done)) {
      Object.assign(row, { status: 'approved', approvedAt: new Date() });
      note(row, 'System', s.earnOn === 'paid' ? 'Booking paid in full — commission earned.' : 'Trip done — commission earned.');
      changed = true;
    }
    if (changed) await row.save();
    return row;
  }
  async function syncById(type, id) {
    const ref = type === 'hotel' ? await d.hotel()?.HotelBooking?.findByPk(id) : await WC().models.WcOrder.findByPk(id);
    return ref ? sync(type, ref) : null;
  }

  /** Team: credit an existing booking to an agent by its number. */
  async function assign(agent, { type, number }, actor = null) {
    const n = clean(number, 40);
    const ref = type === 'hotel' ? await d.hotel()?.HotelBooking?.findOne({ where: { number: n } }) : await WC().models.WcOrder.findOne({ where: { number: n } });
    if (!ref) fail({ number: `No ${type === 'hotel' ? 'hotel booking' : 'order'} with number ${n}.` });
    const prev = await AgentBooking.findOne({ where: { type, refId: ref.id } });
    if (prev) fail({ number: `${n} is already credited to ${prev.agentId === agent.id ? 'this agent' : 'another agent'}.` });
    const row = await attribute(type, ref, { agentId: agent.id, actor });
    if (!row) fail({ number: 'The agent must be active.' });
    return row;
  }
  /** Team: change a commission (amount or %), approve early, or cancel it. */
  async function adjust(row, { action, commission, rate, reason }, actor = null) {
    const r = clean(reason, 300);
    if (!r) fail({ reason: 'Enter a reason.' });
    if (action === 'amount') {
      if (!['pending', 'approved'].includes(row.status)) throw new HttpError(409, 'Only pending or earned commission can be changed.');
      let comm;
      if (rate !== undefined && rate !== '') { const p = Number(rate); if (!(p >= 0 && p <= 50)) fail({ rate: 'Enter 0 to 50 %.' }); row.rate = p; comm = Math.round((toMinor(row.base) * p) / 100); } else { comm = toMinor(commission); if (!(comm >= 0)) fail({ commission: 'Enter an amount.' }); }
      const before = row.commission;
      Object.assign(row, { commission: dec(comm), adjusted: true });
      note(row, actor?.email || 'Team', `Commission changed from ${money(toMinor(before))} to ${money(comm)}: ${r}`);
    } else if (action === 'approve') {
      if (row.status !== 'pending') throw new HttpError(409, 'Only pending commission can be approved.');
      Object.assign(row, { status: 'approved', approvedAt: new Date() });
      note(row, actor?.email || 'Team', `Approved early: ${r}`);
    } else if (action === 'cancel') {
      if (!['pending', 'approved'].includes(row.status)) throw new HttpError(409, 'Only pending or earned commission can be cancelled.');
      Object.assign(row, { status: 'cancelled', cancelledAt: new Date() });
      note(row, actor?.email || 'Team', `Cancelled: ${r}`);
    } else fail({ action: 'Unknown action.' });
    await row.save();
    await audit({ action: `agents.commission.${action}`, user: actor, entityType: 'agent', entityId: row.agentId, entityLabel: row.number, meta: { reason: r, commission: row.commission } });
    return row;
  }

  /** Background: approve trips that are done, catch bookings made with agent coupons that were missed. */
  async function sweep() {
    const out = { checked: 0, approved: 0, found: 0 };
    for (const row of await AgentBooking.findAll({ where: { status: { [Op.in]: ['pending', 'approved', 'paid'] } }, limit: 2000 })) {
      const before = row.status;
      try { await syncById(row.type, row.refId); } catch (err) { console.error(`[agents] sync ${row.number}:`, err.message); continue; }
      out.checked += 1;
      const now = await AgentBooking.findByPk(row.id);
      if (before === 'pending' && now?.status === 'approved') out.approved += 1;
    }
    const W = d.wc();
    const since = new Date(Date.now() - 3 * 86_400_000);
    const codes = new Set((await AgentCoupon.findAll({ attributes: ['code'] })).map((c) => c.code));
    if (codes.size && W?.models?.WcOrder) {
      for (const o of await W.models.WcOrder.findAll({ where: { createdAt: { [Op.gte]: since } }, limit: 2000 })) {
        if (!(o.couponLines || []).some((c) => codes.has(String(c.code || '').toLowerCase()))) continue;
        if (await AgentBooking.findOne({ where: { type: 'package', refId: o.id } })) continue;
        if (await attribute('package', o)) out.found += 1;
      }
    }
    const H = d.hotel()?.HotelBooking;
    if (codes.size && H) {
      for (const b of await H.findAll({ where: { createdAt: { [Op.gte]: since } }, limit: 2000 })) {
        if (!b.couponCode || !codes.has(String(b.couponCode).toLowerCase())) continue;
        if (await AgentBooking.findOne({ where: { type: 'hotel', refId: b.id } })) continue;
        if (await attribute('hotel', b)) out.found += 1;
      }
    }
    return out;
  }

  // ── payouts ─────────────────────────────────────────────────────────────────
  /** What would be paid now: earned commission minus reversed commission to recover, TDS deducted. */
  async function payable(agent) {
    const s = settings();
    const earned = await AgentBooking.findAll({ where: { agentId: agent.id, status: 'approved', payoutId: null }, order: [['approvedAt', 'ASC']] });
    const recover = await AgentBooking.findAll({ where: { agentId: agent.id, status: 'reversed', recoveryPayoutId: null } });
    const gross = earned.reduce((t, r) => t + toMinor(r.commission), 0);
    const deductions = recover.reduce((t, r) => t + toMinor(r.commission), 0);
    const tdsPercent = agent.pan ? Number(s.tdsPercent) : Number(s.tdsWithoutPan);
    const taxable = Math.max(0, gross - deductions);
    const tds = Math.round((taxable * tdsPercent) / 100);
    return { earned, recover, gross, deductions, tdsPercent, tds, net: taxable - tds, minPayout: toMinor(s.minPayout), canPay: taxable - tds >= toMinor(s.minPayout) && taxable > 0 };
  }
  async function nextNumber() {
    const y = new Date().getFullYear();
    const n = (await AgentPayout.count({ where: { number: { [Op.like]: `AP-${y}-%` } } })) + 1;
    return `AP-${y}-${String(n).padStart(4, '0')}`;
  }
  async function createPayout(agent, actor = null, { note: why = '' } = {}) {
    const p = await payable(agent);
    if (!p.earned.length && !p.recover.length) throw new HttpError(409, 'Nothing to pay.');
    if (!p.canPay) throw new HttpError(409, `The amount to pay (${money(p.net)}) is below the minimum payout of ${money(p.minPayout)}.`);
    if (!agent.payout) throw new HttpError(409, 'Add the agent’s bank or UPI details first.');
    const payout = await AgentPayout.create({
      agentId: agent.id, number: await nextNumber(), gross: dec(p.gross), deductions: dec(p.deductions), tdsPercent: p.tdsPercent, tds: dec(p.tds), net: dec(p.net),
      items: [...p.earned.map((r) => ({ id: r.id, number: r.number, type: r.type, commission: Number(r.commission), sign: 1 })), ...p.recover.map((r) => ({ id: r.id, number: r.number, type: r.type, commission: Number(r.commission), sign: -1 }))],
      status: 'pending', payoutTo: { ...payoutView(agent.payout) }, method: agent.payout.method, note: clean(why, 500) || null, createdById: actor?.id || null,
    });
    for (const r of p.earned) { r.payoutId = payout.id; await r.save(); }
    for (const r of p.recover) { r.recoveryPayoutId = payout.id; await r.save(); }
    await audit({ action: 'agents.payout.create', user: actor, entityType: 'agent', entityId: agent.id, entityLabel: payout.number, after: { gross: payout.gross, tds: payout.tds, net: payout.net } });
    return payout;
  }
  async function markPaid(payout, { reference, paidAt }, actor = null) {
    if (payout.status !== 'pending') throw new HttpError(409, 'Only payouts waiting to be paid can be marked paid.');
    const ref = clean(reference, 120);
    if (ref.length < 4) fail({ reference: 'Enter the bank / UPI reference (UTR).' });
    Object.assign(payout, { status: 'paid', reference: ref, paidAt: /^\d{4}-\d{2}-\d{2}$/.test(paidAt || '') ? new Date(`${paidAt}T12:00:00`) : new Date(), paidById: actor?.id || null });
    await payout.save();
    for (const it of payout.items || []) {
      const r = await AgentBooking.findByPk(it.id);
      if (!r) continue;
      if (it.sign > 0 && r.status === 'approved') { r.status = 'paid'; note(r, actor?.email || 'Team', `Paid in ${payout.number}.`); await r.save(); }
      if (it.sign < 0 && r.status === 'reversed') { r.status = 'recovered'; note(r, actor?.email || 'Team', `Taken back in ${payout.number}.`); await r.save(); }
    }
    await audit({ action: 'agents.payout.paid', user: actor, entityType: 'agent', entityId: payout.agentId, entityLabel: payout.number, after: { reference: ref, net: payout.net } });
    const agent = await Agent.findByPk(payout.agentId);
    if (agent) await emit('agents.payoutPaid', { agent: agentFacts(agent), payout: payout.get ? payout.get({ plain: true }) : payout, net: Number(payout.net), tds: Number(payout.tds), gross: Number(payout.gross), reference: ref, user: actor });
    if (agent && settings().notify && d.mail) d.mail({ to: agent.email, subject: `Commission paid — ${payout.number}`, text: `Hi ${agent.name},\n\nWe paid ${money(toMinor(payout.net))} (commission ${money(toMinor(payout.gross))}${toMinor(payout.deductions) ? `, less ${money(toMinor(payout.deductions))} reversed` : ''}, TDS ${money(toMinor(payout.tds))}). Reference: ${ref}.`, html: `<p>Hi ${esc(agent.name)},</p><p>We paid <strong>${esc(money(toMinor(payout.net)))}</strong> (commission ${esc(money(toMinor(payout.gross)))}${toMinor(payout.deductions) ? `, less ${esc(money(toMinor(payout.deductions)))} reversed` : ''}, TDS ${esc(money(toMinor(payout.tds)))}). Reference: ${esc(ref)}.</p>` }).catch(() => {});
    return payout;
  }
  async function cancelPayout(payout, reason, actor = null) {
    if (payout.status !== 'pending') throw new HttpError(409, 'Only payouts waiting to be paid can be cancelled.');
    Object.assign(payout, { status: 'cancelled', cancelledAt: new Date(), note: clean(`${payout.note || ''} Cancelled: ${reason || ''}`, 500) });
    await payout.save();
    for (const it of payout.items || []) {
      const r = await AgentBooking.findByPk(it.id);
      if (!r) continue;
      if (it.sign > 0 && r.payoutId === payout.id) { r.payoutId = null; await r.save(); }
      if (it.sign < 0 && r.recoveryPayoutId === payout.id) { r.recoveryPayoutId = null; await r.save(); }
    }
    await audit({ action: 'agents.payout.cancel', user: actor, entityType: 'agent', entityId: payout.agentId, entityLabel: payout.number, meta: { reason: reason || null } });
    return payout;
  }

  // ── lists ───────────────────────────────────────────────────────────────────
  const ALIVE = ['pending', 'approved', 'paid'];
  async function listAgents({ status = '', q = '', page = 1, perPage = 30 } = {}) {
    const where = {};
    if (AGENT_STATUSES[status]) where.status = status;
    const qq = clean(q, 80);
    if (qq) where[Op.or] = [{ name: { [Op.like]: `%${qq}%` } }, { company: { [Op.like]: `%${qq}%` } }, { email: { [Op.like]: `%${qq.toLowerCase()}%` } }, { code: { [Op.like]: `%${qq.toUpperCase()}%` } }, { phone: { [Op.like]: `%${qq}%` } }];
    const [rows, total] = await Promise.all([Agent.findAll({ where, order: [['id', 'DESC']], limit: perPage, offset: (page - 1) * perPage }), Agent.count({ where })]);
    const counts = {}; for (const k of Object.keys(AGENT_STATUSES)) counts[k] = await Agent.count({ where: { status: k } });
    const stats = new Map();
    for (const a of rows) {
      const bk = await AgentBooking.findAll({ where: { agentId: a.id }, attributes: ['amount', 'commission', 'status'] });
      const alive = bk.filter((b) => ALIVE.includes(b.status));
      stats.set(a.id, { bookings: alive.length, sales: alive.reduce((t, b) => t + toMinor(b.amount), 0), owed: bk.filter((b) => b.status === 'approved').reduce((t, b) => t + toMinor(b.commission), 0), tier: (await tierOf(a)).tier.name });
    }
    return { rows, total, counts, stats };
  }
  async function listBookings({ agentId = null, status = '', type = '', q = '', page = 1, perPage = 30 } = {}) {
    const where = {};
    if (agentId) where.agentId = agentId;
    if (COMMISSION_STATUSES[status]) where.status = status;
    if (['package', 'hotel'].includes(type)) where.type = type;
    const qq = clean(q, 80);
    if (qq) where[Op.or] = [{ number: { [Op.like]: `%${qq}%` } }, { customerName: { [Op.like]: `%${qq}%` } }, { code: { [Op.like]: `%${qq.toLowerCase()}%` } }, { title: { [Op.like]: `%${qq}%` } }];
    const [rows, total] = await Promise.all([AgentBooking.findAll({ where, order: [['id', 'DESC']], limit: perPage, offset: (page - 1) * perPage }), AgentBooking.count({ where })]);
    const counts = {}; for (const k of Object.keys(COMMISSION_STATUSES)) counts[k] = await AgentBooking.count({ where: { ...(agentId ? { agentId } : {}), status: k } });
    const agents = new Map((rows.length ? await Agent.findAll({ where: { id: [...new Set(rows.map((r) => r.agentId))] }, paranoid: false }) : []).map((a) => [a.id, a]));
    return { rows, total, counts, agents };
  }
  async function listPayouts({ agentId = null, status = '', page = 1, perPage = 30 } = {}) {
    const where = {};
    if (agentId) where.agentId = agentId;
    if (PAYOUT_STATUSES[status]) where.status = status;
    const [rows, total] = await Promise.all([AgentPayout.findAll({ where, order: [['id', 'DESC']], limit: perPage, offset: (page - 1) * perPage }), AgentPayout.count({ where })]);
    const agents = new Map((rows.length ? await Agent.findAll({ where: { id: [...new Set(rows.map((r) => r.agentId))] }, paranoid: false }) : []).map((a) => [a.id, a]));
    return { rows, total, agents };
  }
  /** Agents with money to pay now (admin dashboard / payouts page). */
  async function payableAgents() {
    const ids = [...new Set((await AgentBooking.findAll({ where: { status: { [Op.in]: ['approved', 'reversed'] } }, attributes: ['agentId', 'payoutId', 'recoveryPayoutId', 'status'] }))
      .filter((r) => (r.status === 'approved' && !r.payoutId) || (r.status === 'reversed' && !r.recoveryPayoutId)).map((r) => r.agentId))];
    const out = [];
    for (const id of ids) { const a = await Agent.findByPk(id); if (!a) continue; const p = await payable(a); if (p.gross || p.deductions) out.push({ agent: a, ...p }); }
    return out.sort((a, b) => b.net - a.net);
  }

  // ── dashboards ──────────────────────────────────────────────────────────────
  const monthKey = (dt) => { const x = new Date(dt); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; };
  function months(n = 12) {
    const now = new Date();
    return Array.from({ length: n }, (_, i) => { const x = new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1); return { key: monthKey(x), label: x.toLocaleDateString('en-GB', { month: 'short' }) + (x.getMonth() === 0 || i === 0 ? ` ${String(x.getFullYear()).slice(2)}` : '') }; });
  }
  function sumBy(rows, f) { return rows.reduce((t, r) => t + toMinor(r[f]), 0); }
  /** Numbers + chart data for one agent (portal) or all agents (agentId = null). */
  async function dashboard(agentId = null) {
    const where = agentId ? { agentId } : {};
    const all = await AgentBooking.findAll({ where });
    const alive = all.filter((r) => ALIVE.includes(r.status));
    const m = months(12);
    const byMonth = m.map((x) => {
      const rows = alive.filter((r) => monthKey(r.bookedAt || r.createdAt) === x.key);
      return { ...x, bookings: rows.length, packages: sumBy(rows.filter((r) => r.type === 'package'), 'amount'), hotels: sumBy(rows.filter((r) => r.type === 'hotel'), 'amount'), commission: sumBy(rows, 'commission') };
    });
    const status = Object.fromEntries(Object.keys(COMMISSION_STATUSES).map((k) => [k, sumBy(all.filter((r) => r.status === k), 'commission')]));
    const count = Object.fromEntries(Object.keys(COMMISSION_STATUSES).map((k) => [k, all.filter((r) => r.status === k).length]));
    const top = new Map();
    for (const r of alive) { const k = `${r.type}:${r.title || r.number}`; const x = top.get(k) || { label: r.title || r.number, type: r.type, value: 0, bookings: 0 }; x.value += toMinor(r.amount); x.bookings += 1; top.set(k, x); }
    const thisMonth = byMonth[byMonth.length - 1];
    const lastMonth = byMonth[byMonth.length - 2];
    const out = {
      totals: {
        bookings: alive.length, customers: new Set(alive.map((r) => r.customerId || r.customerName)).size, sales: sumBy(alive, 'amount'), travellers: alive.reduce((n, r) => n + (r.travellers || 0), 0),
        pending: status.pending, earned: status.approved, paid: status.paid, toRecover: status.reversed, cancelled: count.cancelled + count.reversed + count.recovered,
        monthSales: thisMonth.packages + thisMonth.hotels, lastMonthSales: lastMonth.packages + lastMonth.hotels,
        packages: alive.filter((r) => r.type === 'package').length, hotels: alive.filter((r) => r.type === 'hotel').length,
      },
      byMonth, status, count,
      split: { packages: sumBy(alive.filter((r) => r.type === 'package'), 'amount'), hotels: sumBy(alive.filter((r) => r.type === 'hotel'), 'amount') },
      top: [...top.values()].sort((a, b) => b.value - a.value).slice(0, 8),
      recent: all.slice().sort((a, b) => b.id - a.id).slice(0, 8),
    };
    if (!agentId) {
      const agents = await Agent.findAll();
      const per = new Map();
      for (const r of alive) { const x = per.get(r.agentId) || { sales: 0, bookings: 0, commission: 0 }; x.sales += toMinor(r.amount); x.bookings += 1; x.commission += toMinor(r.commission); per.set(r.agentId, x); }
      out.agents = { total: agents.length, active: agents.filter((a) => a.status === 'active').length, pending: agents.filter((a) => a.status === 'pending').length, suspended: agents.filter((a) => a.status === 'suspended').length };
      out.topAgents = [...per.entries()].map(([id, x]) => ({ agent: agents.find((a) => a.id === id), ...x })).filter((x) => x.agent).sort((a, b) => b.sales - a.sales).slice(0, 8);
      const tiers = {};
      for (const a of agents.filter((x) => x.status === 'active')) { const t = (await tierOf(a)).tier.name; tiers[t] = (tiers[t] || 0) + 1; }
      out.tiers = tiers;
      out.applications = agents.filter((a) => a.status === 'pending').slice(0, 10);
      out.payable = await payableAgents();
      out.tdsYear = sumBy((await AgentPayout.findAll({ where: { status: 'paid' } })).filter((p) => new Date(p.paidAt) >= fyStart()), 'tds');
    }
    return out;
  }
  /** Start of the Indian financial year (1 April). */
  function fyStart() { const n = new Date(); return new Date(n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1, 3, 1); }

  /** Agent Front desk: their customers' trips in the next 14 days + balances still due. */
  async function frontDesk(agentId, { days = 14 } = {}) {
    const t = todayStr();
    const end = addDays(t, days);
    const rows = (await AgentBooking.findAll({ where: { agentId, status: { [Op.in]: ALIVE } } })).filter((r) => r.travelDate && ((r.travelDate >= t && r.travelDate < end) || (r.type === 'hotel' && r.travelDate < t && r.endDate > t)));
    const window = Array.from({ length: days }, (_, i) => addDays(t, i));
    const perDay = window.map((dte) => ({ date: dte, packages: rows.filter((r) => r.type === 'package' && r.travelDate === dte).reduce((n, r) => n + r.travellers, 0), hotels: rows.filter((r) => r.type === 'hotel' && r.travelDate === dte).reduce((n, r) => n + r.travellers, 0) }));
    // Live balances from the bookings themselves.
    const due = [];
    const W = d.wc(); const H = d.hotel()?.HotelBooking;
    const live = await AgentBooking.findAll({ where: { agentId, status: { [Op.in]: ['pending', 'approved'] } } });
    for (const r of live) {
      const ref = r.type === 'hotel' ? (H ? await H.findByPk(r.refId) : null) : W?.models?.WcOrder ? await W.models.WcOrder.findByPk(r.refId) : null;
      if (!ref) continue;
      const bal = Math.max(0, toMinor(ref.total) - toMinor(ref.amountPaid || 0));
      if (bal > 0 && !PKG_CANCELLED.includes(ref.status) && !HOTEL_CANCELLED.includes(ref.status)) {
        let nextDue = null;
        if (r.type === 'package' && W?.payments?.state) { const st = W.payments.state(ref); nextDue = st.overdue > 0 ? { date: 'overdue', amount: st.overdue } : st.next ? { date: st.next.dueDate, amount: toMinor(st.next.open) } : null; }
        due.push({ row: r, balance: bal, nextDue, status: ref.status });
      }
    }
    due.sort((a, b) => String(a.nextDue?.date || 'z').localeCompare(String(b.nextDue?.date || 'z')));
    return {
      today: t, days, perDay, trips: rows.sort((a, b) => a.travelDate.localeCompare(b.travelDate)),
      todayTrips: rows.filter((r) => r.travelDate === t), due, dueTotal: due.reduce((s, x) => s + x.balance, 0),
      next7: rows.filter((r) => r.travelDate >= t && r.travelDate < addDays(t, 7)).reduce((n, r) => n + r.travellers, 0),
    };
  }

  /** Public application (Store API). */
  async function apply(body, { ip = null } = {}) {
    if (!settings().applications) throw new HttpError(403, 'Agent applications are closed.');
    const b = { name: body?.name, company: body?.company, email: body?.email, phone: body?.phone, city: body?.city, state: body?.state, gstin: body?.gstin, pan: body?.pan };
    if (!b.phone) fail({ phone: 'Enter your mobile number.' });
    const a = await createAgent(b, null, { source: 'application' });
    a.notes = `Applied online${ip ? ` from ${ip}` : ''}${body?.message ? `: ${clean(body.message, 1000)}` : ''}`;
    await a.save();
    return a;
  }

  return {
    settings, saveSettings, tierOf, rateFor, sales12m, createAgent, updateAgent, setStatus, invite, ensureLogin, agentRole, agentForUser, payoutView,
    createCoupon, setCouponEnabled, couponsOf, attribute, sync, syncById, assign, adjust, sweep, payable, createPayout, markPaid, cancelPayout,
    listAgents, listBookings, listPayouts, payableAgents, dashboard, frontDesk, apply, money,
  };
}

export default createAgentService;
