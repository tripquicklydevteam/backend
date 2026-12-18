/**
 * Default permission sets per seeded role. Also applied automatically when a
 * new content type is created in the builder, so Admin / Editor / Author can
 * work with it immediately (adjust afterwards in Roles & Permissions).
 */
import { Permission, Role } from '../models/index.js';
import permissionService from '../services/permissionService.js';

const CONTENT_FULL = ['create', 'read', 'update', 'delete', 'publish'];

/** Content permissions for one content type, keyed by role code. */
export function contentPermissionsFor(uid, { draftAndPublish = true } = {}) {
  const full = draftAndPublish ? CONTENT_FULL : CONTENT_FULL.filter((a) => a !== 'publish');
  return {
    admin: full.map((action) => ({ subject: uid, action })),
    editor: full.map((action) => ({ subject: uid, action })),
    author: [
      { subject: uid, action: 'create' },
      { subject: uid, action: 'read' },
      { subject: uid, action: 'update', conditions: ['isCreator'] },
      { subject: uid, action: 'delete', conditions: ['isCreator'] },
    ],
    authenticated: [{ subject: uid, action: 'read' }],
  };
}

export const SYSTEM_PERMISSIONS = {
  admin: [
    ['schema', 'manage'],
    ['media', 'create'], ['media', 'read'], ['media', 'update'], ['media', 'delete'],
    ['users', 'create'], ['users', 'read'], ['users', 'update'], ['users', 'delete'],
    ['roles', 'read'],
    ['api', 'read'], ['api', 'manage'],
    ['settings', 'manage'],
    ['audit', 'read'],
  ],
  editor: [['media', 'create'], ['media', 'read'], ['media', 'update'], ['media', 'delete'], ['users', 'read']],
  author: [['media', 'create'], ['media', 'read'], ['media', 'update']],
  authenticated: [],
};

async function grant(roleId, rows) {
  for (const row of rows) {
    const [perm, created] = await Permission.findOrCreate({
      where: { roleId, subject: row.subject, action: row.action },
      defaults: { roleId, subject: row.subject, action: row.action, conditions: row.conditions || null },
    });
    if (!created && row.conditions && !perm.conditions) {
      perm.conditions = row.conditions;
      await perm.save();
    }
  }
}

/** Grant default content permissions for a (new) content type. */
export async function grantDefaultContentPermissions(schema, { includeAuthenticated = false } = {}) {
  const sets = contentPermissionsFor(schema.uid, schema);
  const roles = await Role.findAll({ where: { code: Object.keys(sets) } });
  for (const role of roles) {
    if (role.code === 'authenticated' && !includeAuthenticated) continue;
    await grant(role.id, sets[role.code]);
  }
  permissionService.invalidate();
}

export async function grantSystemPermissions() {
  const roles = await Role.findAll({ where: { code: Object.keys(SYSTEM_PERMISSIONS) } });
  for (const role of roles) {
    await grant(role.id, SYSTEM_PERMISSIONS[role.code].map(([subject, action]) => ({ subject, action })));
  }
  permissionService.invalidate();
}
