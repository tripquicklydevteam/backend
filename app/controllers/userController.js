/** User management (admin panel). */
import { Op } from 'sequelize';
import { likeOp } from '../config/database.js';
import { User, Role, Media } from '../models/index.js';
import avatarService, { avatarUpload } from '../services/avatarService.js';
import requestContext from '../services/requestContext.js';
import passwordService from '../services/passwordService.js';
import passwordResetService, { resetSettings } from '../services/passwordResetService.js';
import { clientIp } from '../services/requestContext.js';
import hooks from '../services/hooks.js';
import permissionService from '../services/permissionService.js';
import { HttpError, notFound, forbidden } from '../services/errors.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Run the avatar multer middleware, keeping the request context (audit) intact. */
function receiveAvatar(req, res) {
  const ctx = requestContext.get();
  return new Promise((resolve, reject) => {
    avatarUpload(req, res, (err) => requestContext.run(ctx || {}, () => (err ? reject(err) : resolve(req.file))));
  });
}

const PAGE_SIZE = 25;
const wantsMustChange = (body) => body.mustChangePassword === 'on' || body.mustChangePassword === 'true';

/** Extra locals for the user form: password rules (live checklist) and reset settings. */
async function passwordLocals(roleId) {
  const rules = await passwordService.rules({ roleId: roleId || null });
  return { rules, ruleList: passwordService.describeRules(rules), reset: await resetSettings() };
}

async function superAdminCount() {
  const role = await Role.findOne({ where: { code: 'super-admin' } });
  return role ? User.count({ where: { roleId: role.id, isActive: true } }) : 0;
}

/** Roles this user may give: only roles BELOW their own level (Super Admin: all). Highest first. */
async function assignableRoles(actor) {
  const roles = await Role.findAll({ order: [['id', 'ASC']] });
  // "Public" is the API role of visitors who are not signed in — never given to an account.
  return roles.filter((r) => r.code !== 'public' && permissionService.outranks(actor, r)).sort((a, b) => b.rank - a.rank);
}
/** Other users can be changed only when their role is below yours. */
function assertCanManage(actor, target) {
  if (target.id === actor.id) return;
  if (!permissionService.outranks(actor, target.role)) throw forbidden(`Only a user above ${target.role?.name || 'this role'} can change this account.`);
}

function readForm(body) {
  return {
    firstname: String(body.firstname || '').trim().slice(0, 120),
    lastname: String(body.lastname || '').trim().slice(0, 120),
    email: String(body.email || '').trim().toLowerCase(),
    username: String(body.username || '').trim().slice(0, 120) || null,
    roleId: Number(body.roleId),
    isActive: body.isActive === 'on' || body.isActive === 'true',
  };
}

export const userController = {
  async list(req, res) {
    const page = Math.max(1, Number(req.query.page) || 1);
    const where = {};
    const q = String(req.query.q || '').trim();
    if (q) {
      const L = likeOp();
      where[Op.or] = [{ email: { [L]: `%${q}%` } }, { firstname: { [L]: `%${q}%` } }, { lastname: { [L]: `%${q}%` } }];
    }
    // Only users in roles BELOW your own level are listed (Super Admin: everyone).
    const visible = await permissionService.visibleRoleIds(req.user);
    const roleIds = visible === null ? null : visible;
    if (req.query.role) where.roleId = roleIds === null || roleIds.includes(Number(req.query.role)) ? Number(req.query.role) : -1;
    else if (roleIds !== null) where.roleId = roleIds.length ? roleIds : [-1];
    const { rows, count } = await User.findAndCountAll({
      where,
      include: [{ model: Role, as: 'role' }, { model: Media, as: 'avatar' }],
      order: [['createdAt', 'DESC']],
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    });
    res.render('users/list', {
      title: 'Users',
      users: rows,
      roles: (await Role.findAll({ order: [['id', 'ASC']] })).filter((r) => roleIds === null || roleIds.includes(r.id)),
      onlyLower: roleIds !== null,
      manageable: (u) => u.id === req.user.id || permissionService.outranks(req.user, u.role),
      q,
      roleFilter: req.query.role || '',
      pagination: { page, pageCount: Math.ceil(count / PAGE_SIZE), total: count },
    });
  },

  async newForm(req, res) {
    const roles = await assignableRoles(req.user);
    res.render('users/edit', { title: 'New user', editUser: null, values: { isActive: true, mustChangePassword: true }, roles, errors: [], ...(await passwordLocals(roles[roles.length - 1]?.id)) });
  },

  async create(req, res) {
    const values = readForm(req.body);
    const roles = await assignableRoles(req.user);
    const errors = [];
    if (!EMAIL_RE.test(values.email)) errors.push('A valid email is required.');
    if (!roles.find((r) => r.id === values.roleId)) errors.push('Choose a valid role.');
    if (await User.count({ where: { email: values.email } })) errors.push('Email is already in use.');
    if (req.body.password !== req.body.passwordConfirm) errors.push('Passwords do not match.');
    errors.push(...(await passwordService.validate(req.body.password, { roleId: values.roleId, user: values })));
    if (errors.length) return res.status(422).render('users/edit', { title: 'New user', editUser: null, values: { ...values, mustChangePassword: wantsMustChange(req.body) }, roles, errors, ...(await passwordLocals(values.roleId)) });

    const user = await User.create({
      ...values, createdById: req.user.id, passwordHash: await passwordService.hash(req.body.password), passwordChangedAt: new Date(),
      preferences: wantsMustChange(req.body) ? { mustChangePassword: true } : null, // "choose your own password at first sign-in"
    });
    await hooks.run('password.changed', { user, hash: user.passwordHash });
    await hooks.run('user.created', { user, actor: req.user });
    req.flash('success', `User ${user.email} created.`);
    res.redirect(`/admin/users/${user.id}`);
  },

  async editForm(req, res) {
    const editUser = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }, { model: Media, as: 'avatar' }] });
    // Users at your level or above are not shown to you at all (same answer as a missing user).
    if (!editUser || !permissionService.canSeeUser(req.user, editUser)) throw notFound('User');
    const sections = await hooks.collect('user.adminSections', { user: editUser, actor: req.user });
    const canManage = editUser.id === req.user.id || permissionService.outranks(req.user, editUser.role);
    let roles = await assignableRoles(req.user);
    if (editUser.id === req.user.id && !roles.some((r) => r.id === editUser.roleId)) roles = [editUser.role, ...roles]; // your own role (cannot be raised)
    res.render('users/edit', { title: editUser.fullName, editUser, values: { ...editUser.get({ plain: true }), mustChangePassword: Boolean(editUser.preferences?.mustChangePassword) }, roles, errors: [], sections, canManage, ...(await passwordLocals(editUser.roleId)) });
  },

  async update(req, res) {
    const editUser = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!editUser) throw notFound('User');
    const values = readForm(req.body);
    let roles = await assignableRoles(req.user);
    const errors = [];
    if (editUser.role.code === 'super-admin' && req.user.role.code !== 'super-admin') throw forbidden('Only a Super Admin can edit a Super Admin.');
    assertCanManage(req.user, editUser);
    // Editing yourself here: you keep your own role (you cannot raise or change it).
    if (editUser.id === req.user.id && req.user.role.code !== 'super-admin') { values.roleId = editUser.roleId; roles = [editUser.role, ...roles]; }
    if (!EMAIL_RE.test(values.email)) errors.push('A valid email is required.');
    if (!roles.find((r) => r.id === values.roleId)) errors.push('Choose a valid role.');
    if (await User.count({ where: { email: values.email, id: { [Op.ne]: editUser.id } } })) errors.push('Email is already in use.');
    const losingSuper = editUser.role.code === 'super-admin' && (roles.find((r) => r.id === values.roleId)?.code !== 'super-admin' || !values.isActive);
    if (losingSuper && (await superAdminCount()) <= 1) errors.push('You cannot demote or deactivate the last active Super Admin.');
    if (editUser.id === req.user.id && !values.isActive) errors.push('You cannot deactivate your own account.');
    if (req.body.password) {
      if (req.body.password !== req.body.passwordConfirm) errors.push('Passwords do not match.');
      errors.push(...(await passwordService.validate(req.body.password, { roleId: values.roleId, user: editUser })));
    }
    if (errors.length) {
      return res.status(422).render('users/edit', { title: editUser.fullName, editUser, values: { ...editUser.get({ plain: true }), ...values, mustChangePassword: wantsMustChange(req.body) }, roles, errors, sections: [], ...(await passwordLocals(values.roleId)) });
    }
    const previousRoleId = editUser.roleId;
    editUser.set(values);
    if (!values.isActive) editUser.tokenVersion = (editUser.tokenVersion || 0) + 1;
    await editUser.save();
    if (req.body.password) {
      const withSecrets = await User.scope('withSecrets').findByPk(editUser.id);
      await passwordService.setPassword(withSecrets, req.body.password, { skipValidation: true });
    }
    // "Ask for a new password at next sign-in" (not for your own account).
    if (editUser.id !== req.user.id) {
      const fresh = await User.findByPk(editUser.id);
      const want = wantsMustChange(req.body);
      if (want !== Boolean(fresh.preferences?.mustChangePassword)) await passwordResetService.setMustChange(fresh, want, req.user);
    }
    if (previousRoleId !== values.roleId) await hooks.run('user.roleChanged', { user: editUser, from: previousRoleId, to: values.roleId, actor: req.user });
    req.flash('success', 'User saved.');
    res.redirect(`/admin/users/${editUser.id}`);
  },

  async remove(req, res) {
    const editUser = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!editUser) throw notFound('User');
    if (editUser.id === req.user.id) throw new HttpError(409, 'You cannot delete your own account.');
    assertCanManage(req.user, editUser);
    if (editUser.role.code === 'super-admin') {
      if (req.user.role.code !== 'super-admin') throw forbidden('Only a Super Admin can delete a Super Admin.');
      if ((await superAdminCount()) <= 1) throw new HttpError(409, 'You cannot delete the last Super Admin.');
    }
    await editUser.destroy();
    await hooks.run('user.deleted', { user: editUser, actor: req.user });
    req.flash('success', 'User deleted.');
    res.redirect('/admin/users');
  },

  /** Admin sets / removes another user's profile photo. */
  async uploadAvatar(req, res) {
    const target = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!target) throw notFound('User');
    if (target.role?.code === 'super-admin' && req.user.role.code !== 'super-admin') throw forbidden('Only a Super Admin can edit a Super Admin.');
    assertCanManage(req.user, target);
    const file = await receiveAvatar(req, res);
    const media = await avatarService.set(target.id, file, { actor: req.user });
    res.json({ data: { id: media.id, url: media.thumbnailUrl || media.url }, message: 'Profile photo updated.' });
  },

  async removeAvatar(req, res) {
    const target = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!target) throw notFound('User');
    if (target.role?.code === 'super-admin' && req.user.role.code !== 'super-admin') throw forbidden('Only a Super Admin can edit a Super Admin.');
    assertCanManage(req.user, target);
    await avatarService.clear(target.id, { actor: req.user });
    req.flash('success', 'Profile photo removed.');
    res.redirect(`/admin/users/${target.id}`);
  },

  async unlock(req, res) {
    const editUser = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!editUser) throw notFound('User');
    assertCanManage(req.user, editUser);
    editUser.failedLoginAttempts = 0;
    editUser.lockedUntil = null;
    await editUser.save();
    req.flash('success', 'Account unlocked.');
    res.redirect(`/admin/users/${editUser.id}`);
  },

  /** Email the user a link to choose a new password (valid for Settings → "admin reset link" hours). */
  async sendReset(req, res) {
    const editUser = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!editUser) throw notFound('User');
    assertCanManage(req.user, editUser);
    if (!editUser.isActive) throw new HttpError(409, 'This account is disabled. Activate it before sending a reset link.');
    const out = await passwordResetService.sendByAdmin(editUser, req.user, { ip: clientIp(req), userAgent: req.get('user-agent') });
    if (!out.sent) throw new HttpError(409, 'Could not send a reset link to this account.');
    req.flash('success', `Reset link emailed to ${editUser.email}. It works once and is valid until ${out.expiresAt.toLocaleString('en-IN', { timeZone: res.locals.appTimezone || 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}.`);
    res.redirect(`/admin/users/${editUser.id}`);
  },

  /** Cancel a reset link that was sent and not used yet. */
  async cancelReset(req, res) {
    const editUser = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!editUser) throw notFound('User');
    assertCanManage(req.user, editUser);
    const full = await User.scope('withSecrets').findByPk(editUser.id);
    full.resetTokenHash = null;
    full.resetTokenExpiresAt = null;
    await full.save();
    await hooks.run('auth.passwordResetCancelled', { user: full, actor: req.user });
    req.flash('success', 'The reset link was cancelled.');
    res.redirect(`/admin/users/${editUser.id}`);
  },

  async revokeSessions(req, res) {
    const editUser = await User.findByPk(req.params.id, { include: [{ model: Role, as: 'role' }] });
    if (!editUser) throw notFound('User');
    assertCanManage(req.user, editUser);
    editUser.tokenVersion = (editUser.tokenVersion || 0) + 1;
    await editUser.save();
    req.flash('success', 'All sessions for this user were revoked.');
    res.redirect(editUser.id === req.user.id ? '/admin/auth/login' : `/admin/users/${editUser.id}`);
  },
};

export default userController;
