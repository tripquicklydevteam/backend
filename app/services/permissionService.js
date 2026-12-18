/**
 * RBAC engine. Permissions are (role, subject, action, conditions) rows,
 * cached per role in memory and invalidated whenever a role is edited.
 */
import { Permission, Role } from '../models/index.js';
import { roleRank } from '../models/Role.js';
import registry from '../models/registry.js';

export const CONTENT_ACTIONS = ['create', 'read', 'update', 'delete', 'publish'];
export const MATRIX_ACTIONS = ['create', 'read', 'update', 'delete', 'publish', 'manage'];
export const CONDITIONS = { isCreator: 'Only entries they created' };

/** Non-content subjects ("system features"). Plugins may append to this list. */
export const SYSTEM_SUBJECTS = [
  { subject: 'schema', label: 'Content-Type Builder', description: 'Manage Schema', actions: ['manage'] },
  { subject: 'plugins', label: 'Plugins', description: 'Manage Plugins', actions: ['manage'] },
  { subject: 'media', label: 'Media Library', actions: ['create', 'read', 'update', 'delete'] },
  { subject: 'users', label: 'Users', actions: ['create', 'read', 'update', 'delete'] },
  { subject: 'roles', label: 'Roles & Permissions', actions: ['read', 'manage'] },
  { subject: 'api', label: 'API Versions & Tokens', actions: ['read', 'manage'] },
  {
    subject: 'api-explorer', label: 'API Explorer (Open REST API)',
    description: 'Open the REST API viewer from the admin and see the live JSON response of any endpoint',
    actions: ['read', 'execute'], actionLabels: { read: 'Open & send GET', execute: 'Send POST / PUT / PATCH / DELETE' },
  },
  { subject: 'settings', label: 'Settings & Theme', actions: ['manage'] },
];

const cache = new Map(); // roleId → Map("subject:action" → conditions[])

async function loadRole(roleId) {
  if (cache.has(roleId)) return cache.get(roleId);
  const rows = await Permission.findAll({ where: { roleId } });
  const map = new Map(rows.map((p) => [`${p.subject}:${p.action}`, Array.isArray(p.conditions) ? p.conditions : []]));
  cache.set(roleId, map);
  return map;
}

const isSuper = (user) => user?.role?.code === 'super-admin';

export const permissionService = {
  // ── Role hierarchy ──────────────────────────────────────────────────────────
  /** The user's level (Super Admin above everyone). */
  levelOf(user) {
    if (isSuper(user)) return 1000;
    return roleRank(user?.role);
  },
  /** May this user manage (create / edit / delete / assign) this role and its users? Only roles BELOW their own. */
  outranks(user, role) {
    if (!user || !role) return false;
    if (isSuper(user)) return true;
    if (role.code === 'super-admin') return false;
    return roleRank(role) < this.levelOf(user);
  },
  /**
   * Roles whose users this user may SEE in the Users list, search and exports: only roles below
   * their own level. → null for a Super Admin (everyone), else an array of role ids (may be empty).
   */
  async visibleRoleIds(user) {
    if (isSuper(user)) return null;
    if (!user?.role) return [];
    const roles = await Role.findAll();
    return roles.filter((r) => this.outranks(user, r)).map((r) => r.id);
  },
  /** Sequelize where-fragment for the users this user may see ({} = everyone). */
  async visibleUsersWhere(user) {
    const ids = await this.visibleRoleIds(user);
    return ids === null ? {} : { roleId: ids.length ? ids : [-1] };
  },
  /** May this user see (open) this account in Users? Themselves always; others only below their level. */
  canSeeUser(user, target) {
    if (!user || !target) return false;
    return target.id === user.id || this.outranks(user, target.role);
  },
  /** Highest level this user may give a role they create / edit. */
  maxGrantLevel(user) {
    return isSuper(user) ? 99 : Math.max(0, this.levelOf(user) - 1);
  },
  /**
   * Permissions the user may hand out: only what they hold themselves.
   * → null for "everything" (Super Admin), else Set of "subject:action" (manage expands to every action of the subject).
   */
  async grantable(user) {
    if (isSuper(user)) return null;
    if (!user?.role) return new Set();
    const perms = await loadRole(user.roleId);
    const out = new Set(perms.keys());
    for (const s of this.subjects()) if (perms.has(`${s.subject}:manage`)) s.actions.forEach((a) => out.add(`${s.subject}:${a}`));
    return out;
  },
  /**
   * New permission matrix for a role edited by `user`: what they ticked (limited to what they may grant)
   * plus every permission the role already had that they cannot see or change.
   */
  async mergeGrant(user, roleId, matrix, conditionsMatrix = {}) {
    const allowed = await this.grantable(user);
    if (allowed === null) return { matrix: matrix || {}, conditions: conditionsMatrix || {} };
    const outM = {}; const outC = {};
    const put = (s, a, cond) => { (outM[s] ||= {})[a] = 'on'; if (cond) (outC[s] ||= {})[a] = 'on'; };
    for (const [s, acts] of Object.entries(matrix || {})) for (const [a, on] of Object.entries(acts || {})) if (on && allowed.has(`${s}:${a}`)) put(s, a, conditionsMatrix?.[s]?.[a]);
    if (roleId) {
      const existing = await Permission.findAll({ where: { roleId } });
      for (const p of existing) if (!allowed.has(`${p.subject}:${p.action}`)) put(p.subject, p.action, Array.isArray(p.conditions) && p.conditions.includes('isCreator'));
    }
    return { matrix: outM, conditions: outC };
  },

  registerSubject(def) {
    if (!SYSTEM_SUBJECTS.find((s) => s.subject === def.subject)) SYSTEM_SUBJECTS.push(def);
  },

  /** Every subject for the permissions matrix (content types first). */
  subjects() {
    const content = registry.all().map((s) => ({
      subject: s.uid,
      label: s.displayName,
      description: s.kind === 'singleType' ? 'Single type' : 'Collection type',
      actions: s.draftAndPublish ? CONTENT_ACTIONS : CONTENT_ACTIONS.filter((a) => a !== 'publish'),
      isContent: true,
    }));
    return [...content, ...SYSTEM_SUBJECTS.map((s) => ({ ...s, isContent: false }))];
  },

  /**
   * @param {object} user  User instance with `role` loaded
   * @param {string} action
   * @param {string} subject
   * @param {object} [entity] optional entry (for condition checks)
   */
  async can(user, action, subject, entity = null) {
    if (!user || !user.role) return false;
    if (isSuper(user)) return true;
    const perms = await loadRole(user.roleId);
    const key = `${subject}:${action}`;
    if (!perms.has(key)) {
      // "manage" implies every action on the subject.
      if (action !== 'manage' && perms.has(`${subject}:manage`)) return true;
      return false;
    }
    const conditions = perms.get(key);
    if (conditions.includes('isCreator') && entity) {
      const owner = entity.createdById ?? entity.created_by_id ?? entity.createdBy?.id;
      return Number(owner) === Number(user.id);
    }
    return true;
  },

  /** Conditions attached to a granted permission (or null when not granted). */
  async conditions(user, action, subject) {
    if (isSuper(user)) return [];
    const perms = await loadRole(user.roleId);
    return perms.get(`${subject}:${action}`) ?? null;
  },

  /** Plain { "subject:action": conditions } map for views (sidebar, buttons). */
  async snapshot(user) {
    if (!user) return {};
    if (isSuper(user)) return { '*': true };
    const perms = await loadRole(user.roleId);
    return Object.fromEntries(perms.entries());
  },

  /** Replace a role's permissions from a matrix payload { subject: { action: "on" | {conditions} } }. */
  async setRolePermissions(roleId, matrix, conditionsMatrix = {}) {
    const role = await Role.findByPk(roleId);
    if (!role) throw new Error('Role not found');
    const valid = new Map(this.subjects().map((s) => [s.subject, new Set(s.actions)]));
    const rows = [];
    for (const [subject, actions] of Object.entries(matrix || {})) {
      if (!valid.has(subject)) continue;
      for (const [action, on] of Object.entries(actions || {})) {
        if (!on || !valid.get(subject).has(action)) continue;
        const conds = conditionsMatrix?.[subject]?.[action] ? ['isCreator'] : null;
        rows.push({ roleId, subject, action, conditions: conds });
      }
    }
    await Permission.sequelize.transaction(async (transaction) => {
      await Permission.destroy({ where: { roleId }, transaction });
      if (rows.length) await Permission.bulkCreate(rows, { transaction });
    });
    this.invalidate(roleId);
    return rows.length;
  },

  invalidate(roleId) {
    if (roleId === undefined) cache.clear();
    else cache.delete(Number(roleId));
  },
};

export default permissionService;
