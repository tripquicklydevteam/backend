/**
 * Public website: every published Page → GET /<slug>.
 * Mounted last (after /admin, /api, /account and the files of /public), so it never takes an existing address.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import config from '../../config/index.js';
import { HttpError, ValidationError } from '../../services/errors.js';
import { submitContact } from '../contact-form/index.js';
import { BLOCK_BY_UID, pageAssets } from './blocks.js';
import { pageHelpers } from './helpers.js';
import { ICONS, spriteOf } from './icons.js';
import { siteOn, pageOn, disabledPaths } from './visibility.js';
import { toContact, FIELD_RULES } from './enquiry.js';

export const PAGE_UID = 'page';
export const LAYOUT_UID = 'website-layout';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FRAMES = "frame-src 'self' https://www.youtube.com https://www.facebook.com https://www.google.com";

/** Changes whenever a stylesheet or script changes, so browsers never use an old copy. */
function assetVersion() {
  const h = crypto.createHash('sha1');
  for (const dir of ['css', 'js']) {
    const full = path.join(config.root, 'public', 'site', dir);
    for (const f of fs.readdirSync(full).sort()) h.update(f).update(fs.readFileSync(path.join(full, f)));
  }
  return h.digest('hex').slice(0, 8);
}

/** Blocks of a page. A page without blocks shows its title and text. */
export function blocksOf(page) {
  const blocks = (page.sections || []).filter((s) => BLOCK_BY_UID.has(s?.__component));
  return blocks.length ? blocks : [{ __component: 'website.rich-text', heading: page.title, body: page.content || '' }];
}

export function siteRoutes(router, ctx) {
  const { entryService, registry } = ctx;
  const version = assetVersion();
  const siteName = config.brand?.name || 'Trip Quickly';

  const render = (res, view, locals) => new Promise((resolve, reject) => { res.app.render(view, locals, (err, html) => (err ? reject(err) : resolve(html))); });

  async function show(req, res, next, slug) {
    if (!ctx.enabled() || !registry.has(PAGE_UID) || !(await siteOn())) return next();
    const page = await entryService.findOne(PAGE_UID, slug, {}, { live: true });
    if (!page || page.slug !== slug) return next(); // (a number would be read as an entry id)
    if (!(await pageOn(page.id))) return next(); // switched off by the Super Admin
    const off = await disabledPaths();
    const site = (registry.has(LAYOUT_UID) && (await entryService.getSingle(LAYOUT_UID))) || {};
    const isShown = (url) => !off.has(String(url ?? '').split(/[?#]/)[0].replace(/(?<=.)\/$/, ''));
    for (const k of ['menu', 'footer_links', 'policy_links']) if (site[k]) site[k] = site[k].filter((l) => isShown(l.url)); // no links to pages that are off

    const sections = blocksOf(page);
    const assets = pageAssets(sections);
    const h = { ...pageHelpers({ path: `/${slug}`, under: assets.under }), isShown };
    const blocks = sections.map(({ __component, ...data }) => ({ name: BLOCK_BY_UID.get(__component).name, data }));
    const html = await render(res, 'website/page', { h, site, siteName, assets, blocks });

    const seo = page.seo || {};
    const meta = {
      title: seo.meta_title || `${page.title} | ${siteName}`,
      description: seo.meta_description || '',
      keywords: seo.keywords || '',
      noIndex: Boolean(seo.no_index) || config.noIndex,
      canonical: /^https?:\/\//.test(seo.canonical_url || '') ? seo.canonical_url : `${config.appUrl}/${slug}`,
      image: seo.og_image?.url ? new URL(seo.og_image.url, config.appUrl).href : '',
    };
    const sprite = spriteOf(assets.allIcons ? Object.keys(ICONS) : [...h.used]);
    const full = await render(res, 'website/layout', { h, site, assets, off: [...off], meta, version, html, sprite });

    const csp = res.getHeader('Content-Security-Policy');
    if (csp) res.set('Content-Security-Policy', `${csp};${FRAMES}`); // videos and the map
    res.set('Cache-Control', 'no-cache'); // an edit in the admin shows at once
    res.type('html').send(full);
  }

  router.post('/site/enquiry', async (req, res) => {
    const fail = (status, message) => res.status(status).json({ data: null, error: { status, message } });
    const contact = ctx.manager.get('contact-form');
    if (!ctx.enabled() || !(await siteOn()) || !contact || !ctx.manager.isEnabled('contact-form')) return fail(503, 'This form is not available right now. Please call us.');
    // Only our own pages: other websites cannot send JSON here, and their Origin header does not match.
    if (!req.is('application/json')) return fail(415, 'Please send the form from our website.');
    const origin = req.get('origin');
    if (origin && origin !== config.appUrl) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* not an address */ }
      if (host !== req.get('host')) return fail(403, 'Please send the form from our website.');
    }
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    try {
      const { status, data } = await submitContact(contact.ctx, req, toContact(body), { ...contact.ctx.config(), fields: FIELD_RULES });
      return res.status(status).json({ data });
    } catch (err) {
      if (err instanceof ValidationError) return fail(422, Object.values(err.details?.errors || {})[0] || err.message);
      if (err instanceof HttpError) return fail(err.status, err.message);
      throw err;
    }
  });

  router.get('/', (req, res, next) => show(req, res, () => res.redirect('/admin'), 'home')); // only reached with WEBSITE_AT_ROOT=true (app.js)
  router.get(/^\/([a-z0-9-]{1,200})\/?$/, (req, res, next) => (SLUG.test(req.params[0]) ? show(req, res, next, req.params[0]) : next()));
}
