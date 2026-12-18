/**
 * Roles + granular permissions matrix, with a hierarchy: every role has a level (Super Admin 100 › Admin 80 › …).
 * A user manages only roles BELOW their own level and can only give the permissions they hold themselves.
 */
import { fn, col } from 'sequelize';
import { Role, User, Permission } from '../models/index.js';
import permissionService, { MATRIX_ACTIONS, CONDITIONS } from '../services/permissionService.js';
import hooks from '../services/hooks.js';
import { slugify } from '../services/crypto.js';
import { HttpError, notFound, forbidden } from '../services/errors.js';

async function matrixFor(roleId) {
  const perms = await Permission.findAll({ where: { roleId } });
  const granted = {};
  const conditions = {};
  for (const p of perms) {
    (granted[p.subject] ||= {})[p.action] = true;
    if (Array.isArray(p.conditions) && p.conditions.includes('isCreator')) (conditions[p.subject] ||= {})[p.action] = true;
  }
  return { granted, conditions };
}

/** Level from the form, kept below the editor's own level. */
function readLevel(body, user, fallback) {
  const max = permissionService.maxGrantLevel(user);
  const n = Number(body.level);
  if (body.level === undefined || body.level === '' || !Number.isInteger(n)) return { level: Math.min(fallback ?? max, max) };
  if (n < 1 || n > max) return { error: `Level must be between 1 and ${max} (below your own level).`, level: n };
  return { level: n };
}

async function formData(req, role, extra = {}) {
  const grantable = await permissionService.grantable(req.user);
  return {
    subjects: permissionService.subjects(), actions: MATRIX_ACTIONS, conditionsCatalog: CONDITIONS,
    grantable: grantable ? [...grantable] : null, maxLevel: permissionService.maxGrantLevel(req.user), myLevel: permissionService.levelOf(req.user),
    canEditRole: role ? permissionService.outranks(req.user, role) : true, ...extra,
  };
}

export const roleController = {
  async list(req, res) {
    const roles = await Role.findAll({ order: [['id', 'ASC']] });
    roles.sort((a, b) => b.rank - a.rank || a.id - b.id);
    const counts = await User.findAll({ attributes: ['roleId', [fn('COUNT', col('id')), 'count']], group: [col('role_id')], raw: true });
    const byRole = new Map(counts.map((c) => [Number(c.roleId), Number(c.count)]));
    res.render('roles/list', {
      title: 'Roles & Permissions', myLevel: permissionService.levelOf(req.user),
      roles: roles.map((r) => ({ role: r, users: byRole.get(r.id) || 0, manageable: permissionService.outranks(req.user, r) })),
    });
  },

  async newForm(req, res) {
    res.render('roles/edit', { title: 'New role', role: null, granted: {}, conditions: {}, errors: [], values: { level: Math.min(20, permissionService.maxGrantLevel(req.user)) }, ...(await formData(req, null)) });
  },

  async create(req, res) {
    const name = String(req.body.name || '').trim();
    const code = slugify(req.body.code || name);
    const errors = [];
    const lv = readLevel(req.body, req.user, 20);
    if (lv.error) errors.push(lv.error);
    if (!name) errors.push('Name is required.');
    if (!code) errors.push('Code is required.');
    if (code && (await Role.count({ where: { code } }))) errors.push(`A role with code "${code}" already exists.`);
    if (errors.length) {
      return res.status(422).render('roles/edit', {
        title: 'New role', role: null, granted: req.body.perm || {}, conditions: req.body.cond || {}, errors, values: { level: lv.level }, ...(await formData(req, null)),
      });
    }
    const role = await Role.create({ name, code, description: req.body.description || null, adminAccess: req.body.adminAccess === 'on', level: lv.level, createdById: req.user.id });
    const { matrix, conditions } = await permissionService.mergeGrant(req.user, null, req.body.perm, req.body.cond);
    await permissionService.setRolePermissions(role.id, matrix, conditions);
    await hooks.run('role.changed', { action: 'create', role, actor: req.user });
    req.flash('success', `Role "${name}" created.`);
    res.redirect(`/admin/roles/${role.id}`);
  },

  async editForm(req, res) {
    const role = await Role.findByPk(req.params.id);
    if (!role) throw notFound('Role');
    const { granted, conditions } = await matrixFor(role.id);
    res.render('roles/edit', { title: role.name, role, granted, conditions, errors: [], values: { level: role.rank }, ...(await formData(req, role)) });
  },

  async update(req, res) {
    const role = await Role.findByPk(req.params.id);
    if (!role) throw notFound('Role');
    if (!permissionService.outranks(req.user, role)) throw forbidden('You can only change roles below your own level.');
    const lv = role.code === 'super-admin' ? { level: 100 } : readLevel(req.body, req.user, role.rank);
    if (lv.error) {
      const { granted, conditions } = await matrixFor(role.id);
      return res.status(422).render('roles/edit', { title: role.name, role, granted, conditions, errors: [lv.error], values: { level: lv.level }, ...(await formData(req, role)) });
    }
    const before = await matrixFor(role.id);
    role.name = String(req.body.name || role.name).trim();
    role.description = req.body.description || null;
    role.level = lv.level;
    if (!role.isSystem || !['super-admin', 'admin'].includes(role.code)) role.adminAccess = req.body.adminAccess === 'on';
    await role.save();
    if (role.code !== 'super-admin') {
      const { matrix, conditions } = await permissionService.mergeGrant(req.user, role.id, req.body.perm, req.body.cond);
      await permissionService.setRolePermissions(role.id, matrix, conditions);
    }
    const after = await matrixFor(role.id);
    await hooks.run('role.changed', { action: 'update', role, before: before.granted, after: after.granted, actor: req.user });
    req.flash('success', 'Role saved.');
    res.redirect(`/admin/roles/${role.id}`);
  },

  async remove(req, res) {
    const role = await Role.findByPk(req.params.id);
    if (!role) throw notFound('Role');
    if (role.isSystem) throw new HttpError(409, 'System roles cannot be deleted.');
    if (!permissionService.outranks(req.user, role)) throw forbidden('You can only delete roles below your own level.');
    if (await User.count({ where: { roleId: role.id } })) throw new HttpError(409, 'Reassign this role’s users before deleting it.');
    await Permission.destroy({ where: { roleId: role.id } });
    await role.destroy();
    permissionService.invalidate(role.id);
    await hooks.run('role.changed', { action: 'delete', role, actor: req.user });
    req.flash('success', 'Role deleted.');
    res.redirect('/admin/roles');
  },
};

export default roleController;
