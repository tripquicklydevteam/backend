/**
 * Global dashboard search (Cmd/Ctrl + K): content types, entries, media,
 * users and settings pages — filtered by the caller's permissions.
 */
import { Op } from 'sequelize';
import { likeOp } from '../config/database.js';
import { Media, User } from '../models/index.js';
import registry from '../models/registry.js';
import permissionService from './permissionService.js';
import { displayField } from './entryService.js';

const PAGES = [
  { title: 'Dashboard', url: '/admin', keywords: 'home overview stats', perm: null },
  { title: 'Content-Type Builder', url: '/admin/builder', keywords: 'schema fields collection single component', perm: ['manage', 'schema'] },
  { title: 'Media Library', url: '/admin/media', keywords: 'files images upload assets', perm: ['read', 'media'] },
  { title: 'Users', url: '/admin/users', keywords: 'accounts people members', perm: ['read', 'users'] },
  { title: 'Roles & Permissions', url: '/admin/roles', keywords: 'rbac access matrix', perm: ['read', 'roles'] },
  { title: 'API Versions', url: '/admin/api-versions', keywords: 'v1 v2 deprecate rest endpoints', perm: ['read', 'api'] },
  { title: 'API Tokens', url: '/admin/api-tokens', keywords: 'keys access integration', perm: ['read', 'api'] },
  { title: 'General Settings', url: '/admin/settings', keywords: 'registration site configuration', perm: ['manage', 'settings'] },
  { title: 'Theme Customizer', url: '/admin/settings/theme', keywords: 'colors font dark light density appearance', perm: ['manage', 'settings'] },
  { title: 'Plugins', url: '/admin/plugins', keywords: 'extensions mfa audit history password', perm: ['manage', 'plugins'] },
  { title: 'My Profile', url: '/admin/profile', keywords: 'account password me', perm: null },
];

export const searchService = {
  async search(user, rawQuery) {
    const q = String(rawQuery || '').trim().slice(0, 100);
    if (!q) return { query: q, groups: [] };
    const L = likeOp();
    const needle = q.toLowerCase();
    const groups = [];

    // Settings / pages
    const pages = [];
    for (const p of PAGES) {
      if (!`${p.title} ${p.keywords}`.toLowerCase().includes(needle)) continue;
      if (p.perm && !(await permissionService.can(user, p.perm[0], p.perm[1]))) continue;
      pages.push({ title: p.title, subtitle: 'Go to page', url: p.url, icon: '↗' });
    }
    if (pages.length) groups.push({ label: 'Pages & Settings', items: pages });

    // Content types
    const readable = [];
    for (const s of registry.all()) if (await permissionService.can(user, 'read', s.uid)) readable.push(s);
    const types = readable
      .filter((s) => `${s.displayName} ${s.pluralName}`.toLowerCase().includes(needle))
      .map((s) => ({ title: s.displayName, subtitle: s.kind === 'singleType' ? 'Single type' : 'Collection type', url: `/admin/content/${s.uid}`, icon: '▤' }));
    if (types.length) groups.push({ label: 'Content Types', items: types });

    // Entries (top 4 per searchable collection type, max 8 types)
    const entries = [];
    for (const s of readable.filter((t) => t.kind === 'collectionType').slice(0, 8)) {
      const field = displayField(s);
      if (!field) continue;
      const model = registry.getModel(s.uid);
      const rows = await model.findAll({ where: { [field]: { [L]: `%${q}%` } }, limit: 4, order: [['updatedAt', 'DESC']] });
      rows.forEach((r) => entries.push({ title: r[field] || `#${r.id}`, subtitle: s.displayName + (s.draftAndPublish ? ` · ${r.status}` : ''), url: `/admin/content/${s.uid}/${r.id}`, icon: '✎' }));
    }
    if (entries.length) groups.push({ label: 'Entries', items: entries.slice(0, 12) });

    // Media
    if (await permissionService.can(user, 'read', 'media')) {
      const media = await Media.findAll({ where: { name: { [L]: `%${q}%` } }, limit: 6, order: [['createdAt', 'DESC']] });
      if (media.length) {
        groups.push({
          label: 'Media',
          items: media.map((m) => ({ title: m.name, subtitle: `${m.mime} · ${Math.round(m.size / 1024)} KB`, url: `/admin/media?focus=${m.id}`, thumb: m.thumbnailUrl, icon: '🖼' })),
        });
      }
    }

    // Users
    if (await permissionService.can(user, 'read', 'users')) {
      const users = await User.findAll({
        where: { ...(await permissionService.visibleUsersWhere(user)), [Op.or]: [{ email: { [L]: `%${q}%` } }, { firstname: { [L]: `%${q}%` } }, { lastname: { [L]: `%${q}%` } }] },
        limit: 6,
      });
      if (users.length) {
        groups.push({ label: 'Users', items: users.map((u) => ({ title: u.fullName, subtitle: u.email, url: `/admin/users/${u.id}`, icon: '👤' })) });
      }
    }
    return { query: q, groups };
  },
};

export default searchService;
