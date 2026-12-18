/**
 * Password Policy plugin — complexity rules, expiry, failed-login lockout and
 * password-reuse prevention. A global policy applies to everyone; per-role
 * overrides take precedence. Enforced on registration, login, resets and
 * admin-initiated password changes.
 */
import { DataTypes, Model } from 'sequelize';
import bcrypt from 'bcryptjs';
import { AuthError, HttpError, forbidden, notFound } from '../../services/errors.js';

let PasswordPolicy;
let PasswordHistory;

export const POLICY_DEFAULTS = Object.freeze({
  enabled: true,
  minLength: 10,
  requireUppercase: true,
  requireLowercase: true,
  requireNumber: true,
  requireSymbol: false,
  expiryDays: 0,
  maxFailedAttempts: 5,
  lockoutMinutes: 15,
  historyCount: 5,
});

function defineModels(sequelize) {
  class PasswordPolicyModel extends Model {}
  PasswordPolicyModel.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      roleId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // null = global
      enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      minLength: { type: DataTypes.INTEGER, allowNull: false, defaultValue: POLICY_DEFAULTS.minLength },
      requireUppercase: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      requireLowercase: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      requireNumber: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      requireSymbol: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      expiryDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      maxFailedAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
      lockoutMinutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 15 },
      historyCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
    },
    { sequelize, modelName: 'PasswordPolicy', tableName: 'password_policies' },
  );

  class PasswordHistoryModel extends Model {}
  PasswordHistoryModel.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      hash: { type: DataTypes.STRING(255), allowNull: false },
    },
    { sequelize, modelName: 'PasswordHistory', tableName: 'password_histories', updatedAt: false, indexes: [{ fields: ['user_id', 'created_at'] }] },
  );
  return { PasswordPolicyModel, PasswordHistoryModel };
}

const RULE_FIELDS = Object.keys(POLICY_DEFAULTS);

function readPolicyForm(body) {
  const b = (k) => body[k] === 'on' || body[k] === 'true';
  const n = (k, min, max, d) => Math.max(min, Math.min(max, Number.isFinite(Number(body[k])) && body[k] !== '' ? Number(body[k]) : d));
  return {
    enabled: b('enabled'),
    minLength: n('minLength', 6, 128, 10),
    requireUppercase: b('requireUppercase'),
    requireLowercase: b('requireLowercase'),
    requireNumber: b('requireNumber'),
    requireSymbol: b('requireSymbol'),
    expiryDays: n('expiryDays', 0, 3650, 0),
    maxFailedAttempts: n('maxFailedAttempts', 0, 100, 5),
    lockoutMinutes: n('lockoutMinutes', 1, 10_080, 15),
    historyCount: n('historyCount', 0, 24, 5),
  };
}

export default {
  name: 'password-policy',
  displayName: 'Password Policy',
  description: 'Complexity rules, expiry, failed-login lockout and password-history rules — configurable per role.',
  version: '1.0.0',
  icon: '🛡',
  settingsUrl: '/admin/plugins/password-policy',
  defaultConfig: {},

  register(ctx) {
    const m = defineModels(ctx.sequelize);
    PasswordPolicy = m.PasswordPolicyModel;
    PasswordHistory = m.PasswordHistoryModel;
    ctx.models.PasswordPolicy = PasswordPolicy;
    ctx.models.PasswordHistory = PasswordHistory;
  },

  async bootstrap(ctx) {
    const { hooks, authService } = ctx;
    authService.registerStep('password-change', { url: '/admin/auth/change-password', order: 2 });
    if (!(await PasswordPolicy.findOne({ where: { roleId: null } }))) await PasswordPolicy.create({ roleId: null, ...POLICY_DEFAULTS });

    /** Effective policy for a role: enabled role override → global → null. */
    const policyFor = async (roleId) => {
      if (!ctx.enabled()) return null;
      if (roleId) {
        const p = await PasswordPolicy.findOne({ where: { roleId } });
        if (p?.enabled) return p;
      }
      const g = await PasswordPolicy.findOne({ where: { roleId: null } });
      return g?.enabled ? g : null;
    };
    ctx.policyFor = policyFor;

    const isExpired = (user, policy) =>
      Boolean(policy?.expiryDays) &&
      (!user.passwordChangedAt || Date.now() - new Date(user.passwordChangedAt).getTime() > policy.expiryDays * 86_400_000);

    // Complexity + history
    hooks.register('password.validate', async ({ password, user, roleId }) => {
      const p = await policyFor(roleId);
      if (!p) return null;
      const errors = [];
      if (password.length < p.minLength) errors.push(`Password must be at least ${p.minLength} characters long.`);
      if (p.requireUppercase && !/[A-Z]/.test(password)) errors.push('Password must contain an uppercase letter.');
      if (p.requireLowercase && !/[a-z]/.test(password)) errors.push('Password must contain a lowercase letter.');
      if (p.requireNumber && !/[0-9]/.test(password)) errors.push('Password must contain a number.');
      if (p.requireSymbol && !/[^A-Za-z0-9]/.test(password)) errors.push('Password must contain a symbol (e.g. ! @ # $).');
      if (p.historyCount > 0 && user?.id) {
        const recent = await PasswordHistory.findAll({ where: { userId: user.id }, order: [['createdAt', 'DESC']], limit: p.historyCount });
        for (const h of recent) {
          if (await bcrypt.compare(password, h.hash)) {
            errors.push(`You cannot reuse any of your last ${p.historyCount} passwords.`);
            break;
          }
        }
      }
      return errors;
    }, { plugin: 'password-policy' });

    // Rules shown on reset / change forms (live checklist)
    hooks.register('password.rules', async ({ roleId }) => {
      const p = await policyFor(roleId);
      return p ? { minLength: p.minLength, requireUppercase: p.requireUppercase, requireLowercase: p.requireLowercase, requireNumber: p.requireNumber, requireSymbol: p.requireSymbol, historyCount: p.historyCount } : null;
    }, { plugin: 'password-policy' });

    hooks.register('password.changed', async ({ user, hash }) => {
      await PasswordHistory.create({ userId: user.id, hash });
      const rows = await PasswordHistory.findAll({ where: { userId: user.id }, order: [['createdAt', 'DESC']], offset: 24, attributes: ['id'] });
      if (rows.length) await PasswordHistory.destroy({ where: { id: rows.map((r) => r.id) } });
    }, { plugin: 'password-policy' });

    // Lockout
    hooks.register('auth.beforeLogin', async ({ user }) => {
      if (!ctx.enabled()) return;
      if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
        const minutes = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 60_000);
        throw new AuthError(`Account temporarily locked after too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, 423);
      }
    }, { plugin: 'password-policy', priority: 1 });

    hooks.register('auth.loginFailed', async ({ user }) => {
      if (!user || !ctx.enabled()) return;
      const p = await policyFor(user.roleId);
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (p?.maxFailedAttempts && user.failedLoginAttempts >= p.maxFailedAttempts) {
        user.lockedUntil = new Date(Date.now() + p.lockoutMinutes * 60_000);
        user.failedLoginAttempts = 0;
        await user.save();
        await hooks.run('password.lockout', { user, until: user.lockedUntil });
        return;
      }
      await user.save();
    }, { plugin: 'password-policy', priority: 1 });

    hooks.register('auth.loginSucceeded', async ({ user }) => {
      if (user.failedLoginAttempts || user.lockedUntil) {
        user.failedLoginAttempts = 0;
        user.lockedUntil = null;
        await user.save();
      }
    }, { plugin: 'password-policy' });

    // Expiry
    hooks.register('auth.loginSteps', async ({ user }) => {
      const p = await policyFor(user.roleId);
      return isExpired(user, p) ? 'password-change' : null;
    }, { plugin: 'password-policy', priority: 2 });

    hooks.register('api.beforeIssueJwt', async ({ user }) => {
      const p = await policyFor(user.roleId);
      if (isExpired(user, p)) throw new HttpError(403, 'Your password has expired. Reset it before using the API.');
    }, { plugin: 'password-policy' });

    // Profile hint
    hooks.register('profile.sections', async ({ user }) => {
      const p = await policyFor(user.roleId);
      if (!p) return null;
      const expiresAt = p.expiryDays && user.passwordChangedAt ? new Date(new Date(user.passwordChangedAt).getTime() + p.expiryDays * 86_400_000) : null;
      return { id: 'password-policy', partial: ctx.view('profile-section'), data: { policy: p.get({ plain: true }), expiresAt } };
    }, { plugin: 'password-policy' });
  },

  routes(router, ctx) {
    const { permissionService, models } = ctx;
    const guard = async (req, res, next) => ((await permissionService.can(req.user, 'manage', 'plugins')) ? next() : next(forbidden()));

    router.get('/', guard, async (req, res) => {
      const roles = await models.Role.findAll({ order: [['id', 'ASC']] });
      const policies = await PasswordPolicy.findAll();
      const global = policies.find((p) => p.roleId === null);
      const byRole = new Map(policies.filter((p) => p.roleId !== null).map((p) => [p.roleId, p]));
      res.render(ctx.view('index'), { title: 'Password Policy', roles, global, byRole, fields: RULE_FIELDS, enabled: ctx.enabled(), defaults: POLICY_DEFAULTS });
    });

    /** :scope = "global" or a role id */
    router.post('/:scope', guard, async (req, res) => {
      const roleId = req.params.scope === 'global' ? null : Number(req.params.scope);
      if (roleId !== null && !(await models.Role.findByPk(roleId))) throw notFound('Role');
      const values = readPolicyForm(req.body);
      const existing = await PasswordPolicy.findOne({ where: { roleId } });
      if (existing) await existing.update(values);
      else await PasswordPolicy.create({ roleId, ...values });
      await ctx.hooks.run('plugin.configured', { name: 'password-policy', before: existing?.get({ plain: true }) || null, after: { roleId, ...values } });
      req.flash('success', roleId === null ? 'Global password policy saved.' : 'Role policy saved.');
      res.redirect('/admin/plugins/password-policy');
    });

    router.post('/:scope/delete', guard, async (req, res) => {
      const roleId = Number(req.params.scope);
      if (!roleId) throw new HttpError(400, 'The global policy cannot be deleted.');
      await PasswordPolicy.destroy({ where: { roleId } });
      req.flash('success', 'Role override removed — the global policy now applies.');
      res.redirect('/admin/plugins/password-policy');
    });
  },
};
