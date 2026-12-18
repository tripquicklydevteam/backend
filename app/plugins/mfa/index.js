/**
 * MFA plugin — TOTP two-factor authentication (Google Authenticator / Authy),
 * QR-code enrolment, hashed single-use backup codes, replay protection and
 * role-level enforcement (default: mandatory for Super Admin & Admin).
 */
import { DataTypes, Model } from 'sequelize';
import QRCode from 'qrcode';
import config from '../../config/index.js';
import { authLimiter } from '../../config/security.js';
import { encrypt, decrypt, randomToken, sha256, safeEqual } from '../../services/crypto.js';
import { AuthError, HttpError, forbidden } from '../../services/errors.js';
import { generateSecret, verifyTotp, keyUri } from './totp.js';
import passwordService from '../../services/passwordService.js';

let UserMfa;

function defineModels(sequelize) {
  class UserMfaModel extends Model {}
  UserMfaModel.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      userId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      secretEnc: { type: DataTypes.STRING(500), allowNull: false },
      enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      confirmedAt: { type: DataTypes.DATE, allowNull: true },
      backupCodes: { type: DataTypes.JSON, allowNull: true }, // sha256 hashes
      lastUsedStep: { type: DataTypes.BIGINT, allowNull: true },
    },
    { sequelize, modelName: 'UserMfa', tableName: 'user_mfa' },
  );
  return UserMfaModel;
}

const isSuperAdmin = (u) => u?.role?.code === 'super-admin';

/** QR data URL + grouped secret for a user's MFA record. */
async function qrFor(record, email) {
  const secret = decrypt(record.secretEnc, config.mfa.encryptionKey);
  const uri = keyUri({ secret, label: email, issuer: config.mfa.issuer });
  return { qr: await QRCode.toDataURL(uri, { margin: 1, width: 240 }), secret: secret.match(/.{1,4}/g).join(' ') };
}

function newBackupCodes(count) {
  const plain = Array.from({ length: count }, () => {
    const t = randomToken(4); // 8 hex chars
    return `${t.slice(0, 4)}-${t.slice(4)}`;
  });
  return { plain, hashed: plain.map((c) => sha256(c)) };
}

export default {
  name: 'mfa',
  displayName: 'Multi-Factor Authentication',
  description: 'TOTP two-factor authentication with QR enrolment, backup codes and per-role enforcement.',
  version: '1.0.0',
  icon: '🔐',
  settingsUrl: '/admin/plugins/mfa',
  preAuthMount: '/mfa',
  defaultConfig: {
    enforcedRoles: ['super-admin', 'admin'],
    backupCodeCount: 10,
    window: 1,
    // Super Admins may view any user's authenticator QR code (after re-authenticating; every view is audited).
    superAdminCanViewQr: true,
  },

  register(ctx) {
    UserMfa = defineModels(ctx.sequelize);
    ctx.models.UserMfa = UserMfa;
  },

  async bootstrap(ctx) {
    const { hooks, authService } = ctx;
    authService.registerStep('mfa-setup', { url: '/admin/mfa/setup', order: 1 });
    authService.registerStep('mfa-verify', { url: '/admin/mfa/verify', order: 1 });

    const isEnforced = (user) => (ctx.config().enforcedRoles || []).includes(user.role?.code);
    const recordFor = (userId) => UserMfa.findOne({ where: { userId } });

    ctx.service = {
      isEnforced,
      recordFor,
      /** Verify a TOTP or a backup code and consume it. */
      async verify(user, code) {
        const record = await recordFor(user.id);
        if (!record?.enabled) return false;
        const clean = String(code || '').trim().toLowerCase();
        if (/^[0-9a-f]{4}-[0-9a-f]{4}$/.test(clean)) {
          const hash = sha256(clean);
          const codes = Array.isArray(record.backupCodes) ? record.backupCodes : [];
          const idx = codes.findIndex((h) => safeEqual(h, hash));
          if (idx === -1) return false;
          codes.splice(idx, 1);
          record.backupCodes = codes;
          record.changed('backupCodes', true);
          await record.save();
          await hooks.run('mfa.event', { action: 'backup-code-used', user, remaining: codes.length });
          return true;
        }
        const step = verifyTotp(decrypt(record.secretEnc, config.mfa.encryptionKey), clean, { window: ctx.config().window ?? 1 });
        if (step === null) return false;
        if (record.lastUsedStep && Number(step) <= Number(record.lastUsedStep)) return false; // replay
        record.lastUsedStep = step;
        await record.save();
        return true;
      },
    };

    hooks.register('auth.loginSteps', async ({ user }) => {
      if (!ctx.enabled()) return null;
      const record = await recordFor(user.id);
      if (record?.enabled) return 'mfa-verify';
      if (isEnforced(user)) return 'mfa-setup';
      return null;
    }, { priority: 1, plugin: 'mfa' });

    hooks.register('api.beforeIssueJwt', async ({ user, body }) => {
      if (!ctx.enabled()) return;
      const record = await recordFor(user.id);
      if (!record?.enabled) {
        if (isEnforced(user)) throw new AuthError('This account must enrol in MFA via the admin panel before using the API.', 403);
        return;
      }
      const code = body.otp || body.code;
      if (!code) {
        const err = new AuthError('MFA code required. Resend with an "otp" field.');
        err.details = { mfaRequired: true };
        throw err;
      }
      if (!(await ctx.service.verify(user, code))) throw new AuthError('Invalid MFA code.');
    }, { plugin: 'mfa' });

    hooks.register('profile.sections', async ({ user }) => {
      if (!ctx.enabled()) return null;
      const record = await recordFor(user.id);
      return {
        id: 'mfa',
        partial: ctx.view('profile-section'),
        data: { enabled: Boolean(record?.enabled), enforced: isEnforced(user), remaining: record?.backupCodes?.length ?? 0, confirmedAt: record?.confirmedAt, issuer: config.mfa.issuer },
      };
    }, { plugin: 'mfa' });

    hooks.register('user.adminSections', async ({ user, actor }) => {
      if (!ctx.enabled()) return null;
      const record = await recordFor(user.id);
      const canViewQr = Boolean(record?.enabled) && isSuperAdmin(actor) && ctx.config().superAdminCanViewQr !== false;
      return { id: 'mfa', partial: ctx.view('user-section'), data: { userId: user.id, enabled: Boolean(record?.enabled), enforced: isEnforced(user), canViewQr } };
    }, { plugin: 'mfa' });

    hooks.register('user.deleted', async ({ user }) => {
      await UserMfa.destroy({ where: { userId: user.id } });
    }, { plugin: 'mfa' });
  },

  /** /admin/mfa/* — usable with a pending login cookie OR a full session. */
  preAuthRoutes(router, ctx) {
    const { authService, hooks, models } = ctx;
    const svc = () => ctx.service;

    async function actor(req, step) {
      if (req.user) return { user: req.user, pending: null };
      const pending = await authService.readPending(req);
      if (!pending || (step && !pending.steps.includes(step))) return null;
      return { user: pending.user, pending };
    }

    // ── Verify (login step) ──
    router.get('/verify', async (req, res) => {
      const pending = await authService.readPending(req);
      if (!pending?.steps.includes('mfa-verify')) return res.redirect('/admin/auth/login');
      res.render(ctx.view('verify'), { title: 'Two-factor authentication', error: null, email: pending.user.email });
    });

    router.post('/verify', authLimiter, async (req, res) => {
      const pending = await authService.readPending(req);
      if (!pending?.steps.includes('mfa-verify')) return res.redirect('/admin/auth/login');
      if (!(await svc().verify(pending.user, req.body.code))) {
        await hooks.run('mfa.event', { action: 'verify-failed', user: pending.user });
        return res.status(401).render(ctx.view('verify'), { title: 'Two-factor authentication', error: 'That code is not valid. Try again.', email: pending.user.email });
      }
      await hooks.run('mfa.event', { action: 'verified', user: pending.user });
      const next = await authService.completeStep(res, pending.user, pending, 'mfa-verify');
      if (next) return res.redirect(next);
      await hooks.run('auth.sessionStarted', { user: pending.user });
      res.redirect('/admin');
    });

    // ── Setup (enrolment) ──
    router.get('/setup', async (req, res) => {
      const a = await actor(req, 'mfa-setup');
      if (!a) return res.redirect('/admin/auth/login');
      let record = await svc().recordFor(a.user.id);
      if (record?.enabled) return res.redirect(a.pending ? '/admin/auth/login' : '/admin/profile');
      if (!record) record = await models.UserMfa.create({ userId: a.user.id, secretEnc: encrypt(generateSecret(), config.mfa.encryptionKey), enabled: false });
      const secret = decrypt(record.secretEnc, config.mfa.encryptionKey);
      const uri = keyUri({ secret, label: a.user.email, issuer: config.mfa.issuer });
      res.render(ctx.view('setup'), {
        title: 'Set up two-factor authentication',
        qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }),
        secret: secret.match(/.{1,4}/g).join(' '),
        enforced: svc().isEnforced(a.user),
        pendingFlow: Boolean(a.pending),
        error: null,
      });
    });

    router.post('/setup', authLimiter, async (req, res) => {
      const a = await actor(req, 'mfa-setup');
      if (!a) return res.redirect('/admin/auth/login');
      const record = await svc().recordFor(a.user.id);
      if (!record || record.enabled) return res.redirect('/admin/mfa/setup');
      const secret = decrypt(record.secretEnc, config.mfa.encryptionKey);
      const step = verifyTotp(secret, req.body.code, { window: ctx.config().window ?? 1 });
      if (step === null) {
        const uri = keyUri({ secret, label: a.user.email, issuer: config.mfa.issuer });
        return res.status(422).render(ctx.view('setup'), {
          title: 'Set up two-factor authentication', qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }),
          secret: secret.match(/.{1,4}/g).join(' '), enforced: svc().isEnforced(a.user), pendingFlow: Boolean(a.pending),
          error: 'That code is not valid. Make sure your device clock is correct and try again.',
        });
      }
      const codes = newBackupCodes(ctx.config().backupCodeCount || 10);
      record.set({ enabled: true, confirmedAt: new Date(), lastUsedStep: step, backupCodes: codes.hashed });
      await record.save();
      await hooks.run('mfa.event', { action: 'enabled', user: a.user });
      let continueUrl = '/admin/profile';
      if (a.pending) {
        const next = await authService.completeStep(res, a.user, a.pending, 'mfa-setup');
        continueUrl = next || '/admin';
        if (!next) await hooks.run('auth.sessionStarted', { user: a.user });
      }
      res.render(ctx.view('backup-codes'), { title: 'Save your backup codes', codes: codes.plain, continueUrl });
    });

    // ── Self-service management (requires a full session) ──
    router.post('/backup-codes', async (req, res) => {
      if (!req.user) return res.redirect('/admin/auth/login');
      if (!(await svc().verify(req.user, req.body.code))) {
        req.flash('error', 'Invalid authentication code.');
        return res.redirect('/admin/profile');
      }
      const record = await svc().recordFor(req.user.id);
      const codes = newBackupCodes(ctx.config().backupCodeCount || 10);
      record.backupCodes = codes.hashed;
      record.changed('backupCodes', true);
      await record.save();
      await hooks.run('mfa.event', { action: 'backup-codes-regenerated', user: req.user });
      res.render(ctx.view('backup-codes'), { title: 'New backup codes', codes: codes.plain, continueUrl: '/admin/profile' });
    });

    // ── Show my QR code again (e.g. to add the account to a new phone) ──
    // Only the signed-in user can see their own QR / secret, after re-entering
    // their password (or a current code). Admins never see another user's secret.
    router.post('/show-qr', authLimiter, async (req, res) => {
      if (!req.user) return res.redirect('/admin/auth/login');
      const record = await svc().recordFor(req.user.id);
      if (!record?.enabled) return res.redirect('/admin/mfa/setup');
      const proof = String(req.body.password || '');
      const withSecrets = await models.User.scope('withSecrets').findByPk(req.user.id);
      const passwordOk = proof && withSecrets?.passwordHash ? await passwordService.compare(proof, withSecrets.passwordHash) : false;
      const codeOk = !passwordOk && /^\d{6}$/.test(proof.trim()) ? await svc().verify(req.user, proof.trim()) : false;
      if (!passwordOk && !codeOk) {
        await hooks.run('mfa.event', { action: 'qr-view-failed', user: req.user });
        req.flash('error', 'Wrong password or code — QR code not shown.');
        return res.redirect('/admin/profile#mfa');
      }
      const secret = decrypt(record.secretEnc, config.mfa.encryptionKey);
      const uri = keyUri({ secret, label: req.user.email, issuer: config.mfa.issuer });
      await hooks.run('mfa.event', { action: 'qr-viewed', user: req.user });
      res.set('Cache-Control', 'no-store, private');
      res.render(ctx.view('show-qr'), {
        title: 'Your authenticator QR code',
        crumbs: [{ label: 'Profile', url: '/admin/profile' }, { label: 'Authenticator QR code' }],
        qr: await QRCode.toDataURL(uri, { margin: 1, width: 240 }),
        secret: secret.match(/.{1,4}/g).join(' '),
        issuer: config.mfa.issuer,
        account: req.user.email,
        confirmedAt: record.confirmedAt,
      });
    });

    router.post('/disable', async (req, res) => {
      if (!req.user) return res.redirect('/admin/auth/login');
      if (svc().isEnforced(req.user)) {
        req.flash('error', 'Two-factor authentication is mandatory for your role.');
        return res.redirect('/admin/profile');
      }
      if (!(await svc().verify(req.user, req.body.code))) {
        req.flash('error', 'Invalid authentication code.');
        return res.redirect('/admin/profile');
      }
      await models.UserMfa.destroy({ where: { userId: req.user.id } });
      await hooks.run('mfa.event', { action: 'disabled', user: req.user });
      req.flash('success', 'Two-factor authentication disabled.');
      res.redirect('/admin/profile');
    });
  },

  /** /admin/plugins/mfa/* — settings + admin reset. */
  routes(router, ctx) {
    const { permissionService, hooks, models } = ctx;
    const requirePlugins = async (req, res, next) =>
      (await permissionService.can(req.user, 'manage', 'plugins')) ? next() : next(forbidden());

    router.get('/', requirePlugins, async (req, res) => {
      const roles = await ctx.models.Role.findAll({ order: [['id', 'ASC']] });
      const enrolled = await models.UserMfa.count({ where: { enabled: true } });
      res.render(ctx.view('settings'), {
        title: 'MFA settings', cfg: ctx.config(), roles, enrolled, enabled: ctx.enabled(),
        canViewQr: isSuperAdmin(req.user) && ctx.config().superAdminCanViewQr !== false,
      });
    });

    router.post('/', requirePlugins, async (req, res) => {
      const enforcedRoles = [].concat(req.body.enforcedRoles || []).map(String);
      const backupCodeCount = Math.min(20, Math.max(4, Number(req.body.backupCodeCount) || 10));
      const window = Math.min(2, Math.max(0, Number(req.body.window) || 1));
      // Only a Super Admin may change who can see QR codes.
      const superAdminCanViewQr = isSuperAdmin(req.user) ? req.body.superAdminCanViewQr === 'on' : ctx.config().superAdminCanViewQr !== false;
      await ctx.setConfig({ enforcedRoles, backupCodeCount, window, superAdminCanViewQr });
      req.flash('success', 'MFA settings saved.');
      res.redirect('/admin/plugins/mfa');
    });

    // ── Super Admin: view users' authenticator QR codes ─────────────────────────
    /** Super Admin + feature on + re-authenticated with their own password or a current code. */
    async function superAdminGate(req, res, back) {
      if (!isSuperAdmin(req.user)) throw forbidden('Only a Super Admin can view other users’ MFA QR codes.');
      if (ctx.config().superAdminCanViewQr === false) throw forbidden('Viewing users’ QR codes is switched off in MFA settings.');
      const proof = String(req.body.password || '');
      const me = await ctx.models.User.scope('withSecrets').findByPk(req.user.id);
      const passwordOk = proof && me?.passwordHash ? await passwordService.compare(proof, me.passwordHash) : false;
      const codeOk = !passwordOk && /^\d{6}$/.test(proof.trim()) && ctx.service ? await ctx.service.verify(req.user, proof.trim()) : false;
      if (passwordOk || codeOk) return true;
      await hooks.run('mfa.event', { action: 'admin-qr-view-failed', user: req.user, actor: req.user });
      req.flash('error', 'Wrong password or code — QR codes not shown.');
      res.redirect(back);
      return false;
    }

    router.post('/qr/:userId', authLimiter, async (req, res) => {
      const back = `/admin/users/${Number(req.params.userId) || ''}`;
      if (!(await superAdminGate(req, res, back))) return;
      const target = await ctx.models.User.findByPk(req.params.userId, { include: ['role'] });
      if (!target) throw new HttpError(404, 'User not found');
      const record = await models.UserMfa.findOne({ where: { userId: target.id, enabled: true } });
      if (!record) {
        req.flash('warning', `${target.fullName} has not set up MFA yet — there is no QR code to show.`);
        return res.redirect(back);
      }
      await hooks.run('mfa.event', { action: 'qr-viewed-by-super-admin', user: target, actor: req.user });
      res.set('Cache-Control', 'no-store, private');
      res.render(ctx.view('show-qr'), {
        title: `MFA QR code · ${target.fullName}`,
        crumbs: [{ label: 'Users', url: '/admin/users' }, { label: target.fullName, url: back }, { label: 'MFA QR code' }],
        ...(await qrFor(record, target.email)),
        issuer: config.mfa.issuer, account: target.email, confirmedAt: record.confirmedAt,
        forUser: target.fullName, backUrl: back,
      });
    });

    router.post('/qr-codes', authLimiter, async (req, res) => {
      if (!(await superAdminGate(req, res, '/admin/plugins/mfa'))) return;
      const records = await models.UserMfa.findAll({ where: { enabled: true }, order: [['userId', 'ASC']] });
      const users = new Map((await ctx.models.User.findAll({ where: { id: records.map((r) => r.userId) }, include: ['role'] })).map((u) => [u.id, u]));
      const cards = [];
      for (const r of records) {
        const u = users.get(r.userId);
        if (!u) continue;
        cards.push({ id: u.id, name: u.fullName, email: u.email, role: u.role?.name || '', confirmedAt: r.confirmedAt, ...(await qrFor(r, u.email)) });
      }
      await hooks.run('mfa.event', { action: 'all-qr-viewed-by-super-admin', user: req.user, actor: req.user, count: cards.length });
      res.set('Cache-Control', 'no-store, private');
      res.render(ctx.view('all-qr'), {
        title: 'All users’ MFA QR codes',
        crumbs: [{ label: 'Plugins', url: '/admin/plugins' }, { label: 'MFA', url: '/admin/plugins/mfa' }, { label: 'QR codes' }],
        cards, issuer: config.mfa.issuer,
      });
    });

    router.post('/reset/:userId', async (req, res) => {
      if (!(await permissionService.can(req.user, 'update', 'users'))) throw forbidden();
      const target = await ctx.models.User.findByPk(req.params.userId, { include: ['role'] });
      if (!target) throw new HttpError(404, 'User not found');
      if (target.role?.code === 'super-admin' && req.user.role.code !== 'super-admin') throw forbidden('Only a Super Admin can reset a Super Admin’s MFA.');
      await models.UserMfa.destroy({ where: { userId: target.id } });
      await hooks.run('mfa.event', { action: 'reset-by-admin', user: target, actor: req.user });
      req.flash('success', 'MFA reset — the user will enrol again at next sign-in.');
      res.redirect(`/admin/users/${target.id}`);
    });
  },
};
