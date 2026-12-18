/** Dashboard, global search, profile and plugin management. */
import { Media, User, ApiVersion, ApiToken } from '../models/index.js';
import registry from '../models/registry.js';
import entryService, { displayField } from '../services/entryService.js';
import searchService from '../services/searchService.js';
import permissionService from '../services/permissionService.js';
import passwordService from '../services/passwordService.js';
import hooks from '../services/hooks.js';
import authService from '../services/authService.js';
import passwordResetService from '../services/passwordResetService.js';
import { clientIp } from '../services/requestContext.js';
import avatarService, { avatarUpload } from '../services/avatarService.js';
import requestContext from '../services/requestContext.js';

/** Run the avatar multer middleware, keeping the request context (audit) intact. */
function receiveAvatar(req, res) {
  const ctx = requestContext.get();
  return new Promise((resolve, reject) => {
    avatarUpload(req, res, (err) => requestContext.run(ctx || {}, () => (err ? reject(err) : resolve(req.file))));
  });
}


export const adminController = {
  async dashboard(req, res) {
    // A plugin can send some users to their own home page (e.g. agents → Agent portal).
    const home = (await hooks.collect('admin.home', { user: req.user })).find((u) => typeof u === 'string' && u.startsWith('/admin/'));
    if (home) return res.redirect(home);
    const types = [];
    for (const s of registry.all()) {
      if (!(await permissionService.can(req.user, 'read', s.uid))) continue;
      const total = await entryService.count(s.uid);
      const published = s.draftAndPublish ? await entryService.count(s.uid, { status: 'published' }) : null;
      types.push({ schema: s, total, published });
    }

    // Recently updated entries across readable collection types.
    const recent = [];
    for (const { schema } of types.filter((t) => t.schema.kind === 'collectionType').slice(0, 12)) {
      const field = displayField(schema);
      const rows = await registry.getModel(schema.uid).findAll({ order: [['updatedAt', 'DESC']], limit: 5 });
      rows.forEach((r) => recent.push({ schema, id: r.id, title: (field && r[field]) || `#${r.id}`, status: r.status, updatedAt: r.updatedAt }));
    }
    recent.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

    // "Publishing soon" — scheduled entries across readable types (WordPress Activity widget).
    const upcoming = [];
    for (const { schema } of types.filter((t) => t.schema.draftAndPublish)) {
      const field = displayField(schema);
      (await entryService.scheduled(schema.uid, { limit: 10 })).forEach((r) => upcoming.push({ schema, id: r.id, title: (field && r[field]) || `#${r.id}`, scheduledAt: r.scheduledAt }));
    }
    upcoming.sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt));

    const [mediaCount, userCount, versions, tokenCount] = await Promise.all([
      Media.count(),
      permissionService.visibleUsersWhere(req.user).then((where) => User.count({ where })), // users you can see
      ApiVersion.findAll({ order: [['name', 'ASC']] }),
      ApiToken.count({ where: { isActive: true } }),
    ]);
    const widgets = await hooks.collect('dashboard.widgets', { user: req.user });

    res.render('dashboard', {
      title: 'Dashboard',
      types,
      recent: recent.slice(0, 10),
      upcoming: upcoming.slice(0, 8),
      stats: { mediaCount, userCount, tokenCount, typeCount: registry.all().length, componentCount: registry.allComponents().length },
      versions,
      widgets,
    });
  },

  async search(req, res) {
    res.json(await searchService.search(req.user, req.query.q));
  },

  // ── Profile ─────────────────────────────────────────────────────────────────
  async profile(req, res) {
    const sections = await hooks.collect('profile.sections', { user: req.user });
    const rules = await passwordService.rules({ roleId: req.user.roleId });
    res.render('profile', { title: 'My profile', errors: [], sections, rules, ruleList: passwordService.describeRules(rules) });
  },

  async updateProfile(req, res) {
    const user = await User.findByPk(req.user.id);
    user.firstname = String(req.body.firstname || '').trim().slice(0, 120) || null;
    user.lastname = String(req.body.lastname || '').trim().slice(0, 120) || null;
    user.username = String(req.body.username || '').trim().slice(0, 120) || null;
    const mode = ['light', 'dark', 'system'].includes(req.body.themeMode) ? req.body.themeMode : null;
    user.preferences = { ...(user.preferences || {}), themeMode: mode };
    user.changed('preferences', true);
    await user.save();
    req.flash('success', 'Profile updated.');
    res.redirect('/admin/profile');
  },

  async changePassword(req, res) {
    const user = await User.scope('withSecrets').findByPk(req.user.id);
    const { currentPassword, password, passwordConfirm } = req.body;
    const errors = [];
    if (!(await passwordService.compare(currentPassword, user.passwordHash))) errors.push('Current password is incorrect.');
    if (password !== passwordConfirm) errors.push('New passwords do not match.');
    if (!errors.length) {
      try {
        await passwordService.setPassword(user, password);
      } catch (err) {
        if (err.status !== 422) throw err;
        const e = err.details?.errors;
        errors.push(...(Array.isArray(e) ? e : [err.message]));
      }
    }
    if (errors.length) {
      const sections = await hooks.collect('profile.sections', { user: req.user });
      const rules = await passwordService.rules({ roleId: req.user.roleId });
      return res.status(422).render('profile', { title: 'My profile', errors, sections, rules, ruleList: passwordService.describeRules(rules) });
    }
    await passwordResetService.notifyChanged(user, { how: 'changed', ip: clientIp(req), userAgent: req.get('user-agent') });
    // Password change revokes sessions (tokenVersion++): re-issue ours.
    const fresh = await User.findByPk(user.id, { include: ['role'] });
    await authService.setSessionCookie(res, fresh, { remember: req.user.sessionRemember });
    req.flash('success', 'Password changed. Other sessions were signed out.');
    res.redirect('/admin/profile');
  },

  // ── Profile photo ───────────────────────────────────────────────────────────
  async uploadAvatar(req, res) {
    const file = await receiveAvatar(req, res);
    const media = await avatarService.set(req.user.id, file, { actor: req.user });
    res.json({ data: { id: media.id, url: media.thumbnailUrl || media.url }, message: 'Profile photo updated.' });
  },

  async removeAvatar(req, res) {
    await avatarService.clear(req.user.id, { actor: req.user });
    req.flash('success', 'Profile photo removed.');
    res.redirect('/admin/profile');
  },

  // ── Plugins ─────────────────────────────────────────────────────────────────
  plugins(req, res) {
    res.render('plugins/index', { title: 'Plugins', plugins: req.app.locals.plugins.list() });
  },

  async togglePlugin(req, res) {
    const manager = req.app.locals.plugins;
    const enabled = req.body.enabled === 'true' || req.body.enabled === 'on';
    await manager.setEnabled(req.params.name, enabled, { user: req.user });
    req.flash('success', `Plugin ${enabled ? 'enabled' : 'disabled'}.`);
    res.redirect('/admin/plugins');
  },
};

export default adminController;
