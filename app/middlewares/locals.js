/** View locals shared by every admin template: user, permissions, nav, theme, helpers. */
import config from '../config/index.js';
import registry from '../models/registry.js';
import permissionService from '../services/permissionService.js';
import themeService from '../services/themeService.js';
import brandService from '../services/brandService.js';
import trashService from '../services/trashService.js';

// The admin menu is split into three businesses. heading = the nav heading their plugin pages use.
const SECTIONS = [
  { label: 'Packages', heading: 'Packages', uids: ['group-package', 'personal-package', 'package-category', 'destination'] },
  { label: 'Hotels', heading: 'Hotels', uids: ['hotel-property', 'hotel-category', 'hotel-location'] },
  { label: 'Homestays & Villas', heading: 'Homestays & Villas', uids: ['homestay-villa', 'homestay-category', 'homestay-location'] },
];

const dateFmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: config.timezone });

export async function viewLocals(req, res, next) {
  const theme = await themeService.get();
  res.locals.appName = config.appName;
  res.locals.appTimezone = config.timezone;
  res.locals.brand = await brandService.get(); // .env text + Site Settings favicon
  res.locals.currentPath = req.path === '/' ? req.baseUrl || '/' : `${req.baseUrl}${req.path}`;
  res.locals.currentQuery = String(req.originalUrl || '').split('?')[1] || '';
  res.locals.theme = theme;
  res.locals.themeVersion = themeService.version();
  res.locals.fontHref = themeService.fontHref(theme.fontFamily);
  res.locals.user = req.user || null;
  res.locals.csrfToken = req.csrfToken || '';
  res.locals.flash ||= [];
  res.locals.formatDate = (d) => (d ? dateFmt.format(new Date(d)) : '—');
  res.locals.formatBytes = (b) => {
    const n = Number(b) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
    return `${(n / 1024 ** 3).toFixed(2)} GB`;
  };
  res.locals.json = (v) => JSON.stringify(v ?? null).replace(/</g, '\\u003c');

  const perms = await permissionService.snapshot(req.user);
  const isSuper = Boolean(perms['*']);
  const can = (action, subject) =>
    isSuper || perms[`${subject}:${action}`] !== undefined || (action !== 'manage' && perms[`${subject}:manage`] !== undefined);
  res.locals.can = can;
  res.locals.isSuperAdmin = isSuper;

  if (req.user) {
    const types = registry.all().filter((s) => can('read', s.uid));
    const collections = types.filter((s) => s.kind === 'collectionType');
    const byUid = new Map(collections.map((t) => [t.uid, t]));
    const grouped = new Set(SECTIONS.flatMap((sec) => sec.uids));
    res.locals.nav = {
      collections: collections.filter((t) => !grouped.has(t.uid)),
      singles: types.filter((s) => s.kind === 'singleType'),
    };
    // links: [{ url, perm }] → the first page this user may open (merged menu items such as "Festival & offers").
    res.locals.pluginNav = (req.app.locals.plugins?.navItems() || []).map((item) => {
      if (!item.links) return item;
      const hit = item.links.find((l) => !l.perm || can(l.perm[0], l.perm[1]));
      return hit ? { ...item, url: hit.url, perm: null } : null;
    }).filter((item) => item && (!item.perm || can(item.perm[0], item.perm[1])));
    // Portal roles (e.g. Agent): items with portalFor are shown only to those roles, and those users get
    // a sidebar with only their portal pages (res.locals.portalNav).
    const roleCode = req.user.role?.code;
    const portal = res.locals.pluginNav.filter((item) => Array.isArray(item.portalFor) && item.portalFor.includes(roleCode));
    res.locals.pluginNav = res.locals.pluginNav.filter((item) => !Array.isArray(item.portalFor) || item.portalFor.includes(roleCode));
    res.locals.portalNav = portal.length ? portal : null;
    // Top-level business sections: each gets its content types and the store pages filed under its heading.
    const headings = new Set(SECTIONS.map((sec) => sec.heading));
    res.locals.navSections = SECTIONS.map((sec) => ({
      label: sec.label,
      types: sec.uids.map((uid) => byUid.get(uid)).filter(Boolean),
      items: res.locals.pluginNav.filter((item) => item.url && item.heading === sec.heading),
    })).filter((sec) => sec.types.length || sec.items.length);
    res.locals.pluginNav = res.locals.pluginNav.filter((item) => !headings.has(item.heading));
    res.locals.trashBadge = req.method === 'GET' ? await trashService.badgeFor(req.user) : 0;
  } else {
    res.locals.navSections = [];
    res.locals.nav = { collections: [], singles: [] };
    res.locals.pluginNav = [];
  }
  next();
}
