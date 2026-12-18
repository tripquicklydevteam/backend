/**
 * Website — the HTML templates of the Trip Quickly website as reusable page blocks.
 *
 *   blocks.js     catalogue: the blocks (components "website.*"), the pages' stylesheets and scripts
 *   content/      texts and pictures of the templates, imported once into Content → Page
 *   install.js    creates missing components, the "Sections" field, pages, Header & Footer
 *   site.js       GET /<slug> → published Page, POST /site/enquiry → Contact messages
 *   visibility.js website and single pages on / off (Super Admin)
 *   helpers.js, icons.js   used by the views
 *   views         app/views/website (layout, page, partials, blocks) · files: public/site (css, js, images)
 */
import { forbidden, notFound } from '../../services/errors.js';
import { siteRoutes, PAGE_UID, LAYOUT_UID } from './site.js';
import * as visibility from './visibility.js';
import { installWebsite, pageStates, templatePages } from './install.js';

const BASE = '/admin/plugins/website';
const isSuper = (user) => user?.role?.code === 'super-admin';

export default {
  name: 'website',
  displayName: 'Website pages',
  description: 'Shows the entries of Content → Page as website pages, built from reusable blocks in the Trip Quickly design. The enquiry and call-back forms arrive in Contact messages.',
  version: '1.0.0',
  icon: '🌐',
  nav: [{ label: 'Website pages', url: BASE, iconName: 'globe', perm: ['read', PAGE_UID] }],
  defaultConfig: {},

  async bootstrap(ctx) {
    const install = (o) => installWebsite(o).catch((err) => console.error('[website] install failed:', err));
    ctx.hooks.register('system.ready', async () => { if (ctx.enabled()) await install(); }, { plugin: 'website', priority: 50 });
    // Demo data replaces the pages: fill in the ones it does not have. "Clear" leaves an empty site.
    ctx.hooks.register('demo.imported', async ({ cleared } = {}) => { if (ctx.enabled() && !cleared) await install({ again: templatePages().map((p) => p.slug) }); await visibility.remap(); }, { plugin: 'website', priority: 50 });

    ctx.hooks.register('entry.editorPanels', async ({ uid, id }) => {
      if (!ctx.enabled() || uid !== PAGE_UID) return null;
      const row = await ctx.entryService.findRow(uid, id);
      return row ? { id: 'website', placement: 'main', partial: 'plugins/website/panel', data: { slug: row.slug, live: row.status === 'published', siteOn: await visibility.siteOn(), pageOn: await visibility.pageOn(row.id) } } : null;
    }, { plugin: 'website' });

    ctx.hooks.register('dashboard.widgets', async ({ user }) => (ctx.enabled() && isSuper(user) ? { id: 'website', partial: 'plugins/website/widget', data: { website: await visibility.summary() } } : null), { plugin: 'website' });
  },

  siteRoutes,

  routes(router, ctx) {
    const can = (req, action, subject) => ctx.permissionService.can(req.user, action, subject);

    router.get('/', async (req, res) => {
      if (!(await can(req, 'read', PAGE_UID))) throw forbidden();
      res.render(ctx.view('index'), {
        title: 'Website pages',
        enabled: ctx.enabled(),
        siteOn: await visibility.siteOn(),
        canSwitch: isSuper(req.user),
        pages: await pageStates(),
        canInstall: (await can(req, 'create', PAGE_UID)) && (await can(req, 'update', PAGE_UID)),
        layoutUrl: ctx.registry.has(LAYOUT_UID) && (await can(req, 'read', LAYOUT_UID)) ? `/admin/content/${LAYOUT_UID}` : null,
      });
    });

    // ── On / off: Super Admin only ──
    const superOnly = (req, res, next) => (isSuper(req.user) ? next() : next(forbidden('Only a Super Admin can enable or disable website pages.')));
    const audit = (label, on) => ctx.hooks.emit('audit.event', { action: on ? 'website.enabled' : 'website.disabled', category: 'plugin', entityType: 'website', entityLabel: label });
    const wanted = (req) => { if (!['on', 'off'].includes(req.body?.state)) throw notFound('State'); return req.body.state === 'on'; };

    router.post('/visibility', superOnly, async (req, res) => {
      const on = wanted(req);
      await visibility.setSite(on);
      audit('Whole website', on);
      req.flash?.('success', on ? 'The website is enabled.' : 'The website is disabled. Visitors see “Page not found”.');
      res.redirect(req.body.from === 'dashboard' ? '/admin' : BASE);
    });

    router.post('/pages/:id/visibility', superOnly, async (req, res) => {
      const on = wanted(req);
      const row = /^\d+$/.test(req.params.id) ? await ctx.entryService.findRow(PAGE_UID, req.params.id) : null;
      if (!row) throw notFound('Page');
      await visibility.setPage(row, on);
      audit(`${row.title} (/${row.slug})`, on);
      req.flash?.('success', `“${row.title}” is ${on ? 'enabled' : 'disabled'}.`);
      res.redirect(BASE);
    });

    router.post('/install', async (req, res) => {
      if (!(await can(req, 'create', PAGE_UID)) || !(await can(req, 'update', PAGE_UID))) throw forbidden();
      const made = await installWebsite({ again: templatePages().map((p) => p.slug) });
      req.flash?.('success', made.length ? `Done: ${made.join(', ')}.` : 'Nothing was missing.');
      res.redirect(BASE);
    });
  },
};
