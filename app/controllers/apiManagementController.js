/** Admin UI for API versions and API tokens. */
import { ApiToken, User } from '../models/index.js';
import registry from '../models/registry.js';
import versionService from '../services/versionService.js';
import apiTokenService from '../services/apiTokenService.js';
import { notFound } from '../services/errors.js';
import config from '../config/index.js';

/** Validation / conflict errors on form posts → flash message + redirect back. */
async function flashOnError(req, res, back, fn) {
  try {
    return await fn();
  } catch (err) {
    if (![400, 409, 422].includes(err.status)) throw err;
    req.flash('error', err.message);
    return res.redirect(back);
  }
}

const versionInput = (body) => ({
  name: body.name,
  label: body.label,
  description: body.description,
  status: body.status,
  rateLimitMax: body.rateLimitMax,
  rateLimitWindowMs: body.rateLimitWindowMs,
  sunsetAt: body.sunsetAt,
  deprecationMessage: body.deprecationMessage,
  exposeAll: body.exposeAll === 'on',
  contentTypes: [].concat(body.contentTypes || []),
});

export const apiManagementController = {
  // ── Versions ────────────────────────────────────────────────────────────────
  async versions(req, res) {
    res.render('api/versions', {
      title: 'API Versions',
      versions: await versionService.list(),
      types: registry.all(),
      appUrl: config.appUrl,
    });
  },

  createVersion(req, res) {
    return flashOnError(req, res, '/admin/api-versions', async () => {
      const v = await versionService.create(versionInput(req.body), { user: req.user });
      req.flash('success', `API ${v.name} created.`);
      res.redirect('/admin/api-versions');
    });
  },

  updateVersion(req, res) {
    return flashOnError(req, res, '/admin/api-versions', async () => {
      const v = await versionService.update(req.params.id, versionInput(req.body), { user: req.user });
      req.flash('success', `API ${v.name} saved.`);
      res.redirect('/admin/api-versions');
    });
  },

  setDefaultVersion(req, res) {
    return flashOnError(req, res, '/admin/api-versions', async () => {
    const v = await versionService.setDefault(req.params.id, { user: req.user });
    req.flash('success', `${v.name} is now the default API version.`);
    res.redirect('/admin/api-versions');
    });
  },

  async snapshotVersion(req, res) {
    const clear = req.body.clear === 'true';
    const v = await versionService.snapshot(req.params.id, { clear, user: req.user });
    req.flash('success', clear ? `${v.name} now follows the live schema.` : `${v.name} schema frozen at ${new Date().toISOString()}.`);
    res.redirect('/admin/api-versions');
  },

  deleteVersion(req, res) {
    return flashOnError(req, res, '/admin/api-versions', async () => {
      await versionService.remove(req.params.id, { user: req.user });
      req.flash('success', 'API version deleted.');
      res.redirect('/admin/api-versions');
    });
  },

  // ── Tokens ──────────────────────────────────────────────────────────────────
  async tokens(req, res) {
    const tokens = await ApiToken.findAll({ order: [['createdAt', 'DESC']], include: [{ model: User, as: 'createdBy' }] });
    res.render('api/tokens', { title: 'API Tokens', tokens, types: registry.all(), actions: apiTokenService.ACTIONS, newToken: null });
  },

  async createToken(req, res) {
    let created;
    try {
      created = await apiTokenService.create(req.body, { user: req.user });
    } catch (err) {
      if (err.status !== 422) throw err;
      req.flash('error', err.message);
      return res.redirect('/admin/api-tokens');
    }
    const { token, record } = created;
    const tokens = await ApiToken.findAll({ order: [['createdAt', 'DESC']], include: [{ model: User, as: 'createdBy' }] });
    // The plain token is rendered exactly once — it is not stored.
    res.status(201).render('api/tokens', { title: 'API Tokens', tokens, types: registry.all(), actions: apiTokenService.ACTIONS, newToken: { token, record } });
  },

  async regenerateToken(req, res) {
    const { token, record } = await apiTokenService.regenerate(req.params.id, { user: req.user });
    const tokens = await ApiToken.findAll({ order: [['createdAt', 'DESC']], include: [{ model: User, as: 'createdBy' }] });
    res.render('api/tokens', { title: 'API Tokens', tokens, types: registry.all(), actions: apiTokenService.ACTIONS, newToken: { token, record } });
  },

  async toggleToken(req, res) {
    const record = await apiTokenService.setActive(req.params.id, req.body.active === 'true', { user: req.user });
    req.flash('success', `Token "${record.name}" ${record.isActive ? 'activated' : 'revoked'}.`);
    res.redirect('/admin/api-tokens');
  },

  async deleteToken(req, res) {
    await apiTokenService.remove(req.params.id, { user: req.user });
    req.flash('success', 'Token deleted.');
    res.redirect('/admin/api-tokens');
  },

  async tokenUsage(req, res) {
    const token = await ApiToken.findByPk(req.params.id);
    if (!token) throw notFound('API token');
    const usage = await apiTokenService.usage(token.id, { page: Math.max(1, Number(req.query.page) || 1) });
    res.render('api/token-usage', { title: `Usage · ${token.name}`, token, usage });
  },
};

export default apiManagementController;
