/** General settings + dynamic theme customiser. */
import { Role } from '../models/index.js';
import settingsService from '../services/settingsService.js';
import themeService from '../services/themeService.js';
import hooks from '../services/hooks.js';
import imageSizes from '../services/imageSizeService.js';
import mediaService from '../services/mediaService.js';
import { ValidationError } from '../services/errors.js';
import { THEME_FONTS, THEME_DENSITIES, THEME_MODES, THEME_DEFAULTS } from '../models/ThemeSetting.js';

const on = (v) => v === 'on' || v === 'true' || v === true;

export const settingsController = {
  /** Settings → Image sizes: the sizes every uploaded image is resized to. */
  async imageSizes(req, res, { errors = {}, form = null } = {}) {
    const [sizes, options, sharp] = await Promise.all([imageSizes.getSizes(), imageSizes.getOptions(), imageSizes.getSharp()]);
    res.status(Object.keys(errors).length ? 422 : 200).render('settings/image-sizes', {
      title: 'Image sizes', sizes: form?.sizes || sizes, options: form?.options || options, errors, FITS: imageSizes.FITS, OUTPUT_FORMATS: imageSizes.OUTPUT_FORMATS,
      sharpReady: Boolean(sharp), job: mediaService.regenJob,
    });
  },

  async saveImageSizes(req, res) {
    try {
      const before = { sizes: await imageSizes.getSizes(), options: await imageSizes.getOptions() };
      const after = await imageSizes.saveSettings(req.body || {});
      await hooks.run('settings.changed', { before: { 'media.imageSizes': before.sizes, 'media.imageOptions': before.options }, after: { 'media.imageSizes': after.sizes, 'media.imageOptions': after.options }, user: req.user });
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      const body = req.body || {};
      return settingsController.imageSizes(req, res, { errors: err.details?.errors || {}, form: { sizes: Object.values(body.sizes || {}), options: { ...(await imageSizes.getOptions()), ...(body.options || {}) } } });
    }
    req.flash('success', 'Image sizes saved. New uploads use them; press “Regenerate all images” to update existing images.');
    res.redirect('/admin/settings/image-sizes');
  },

  async regenerateImages(req, res) {
    if (!(await imageSizes.getSharp())) { req.flash('error', 'Image resizing needs the "sharp" package (npm install sharp).'); return res.redirect('/admin/settings/image-sizes'); }
    const job = await mediaService.startRegenerateAll();
    if (req.get('x-requested-with') === 'fetch') return res.json({ data: job });
    req.flash('success', `Regenerating ${job.total} image(s) in the background — this page shows the progress.`);
    res.redirect('/admin/settings/image-sizes#regenerate');
  },

  async regenerateStatus(req, res) {
    res.json({ data: mediaService.regenJob });
  },

  async general(req, res) {
    res.render('settings/general', {
      title: 'Settings',
      settings: await settingsService.getAll(),
      roles: (await Role.findAll({ order: [['id', 'ASC']] })).filter((r) => r.code !== 'super-admin'),
    });
  },

  async saveGeneral(req, res) {
    const before = await settingsService.getAll();
    const roleCode = String(req.body.adminRegistrationRole || 'author');
    const role = await Role.findOne({ where: { code: roleCode } });
    const pageSize = Math.min(500, Math.max(1, Number(req.body.defaultPageSize) || 25));
    const next = {
      'general.siteName': String(req.body.siteName || '').slice(0, 150),
      'general.siteUrl': String(req.body.siteUrl || '').slice(0, 300),
      'auth.adminRegistration': on(req.body.adminRegistration),
      'auth.adminRegistrationRole': role && role.code !== 'super-admin' ? role.code : 'author',
      'auth.apiRegistration': on(req.body.apiRegistration),
      'api.defaultPageSize': pageSize,
      'api.maxPageSize': Math.max(pageSize, Math.min(1000, Number(req.body.maxPageSize) || 100)),
      'media.thumbnailWidth': Math.min(2000, Math.max(64, Number(req.body.thumbnailWidth) || 400)),
    };
    // Sign-in & passwords: Super Admin only (others keep the current values).
    if (req.user.role?.code === 'super-admin') {
      const num = (v, min, max, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : d; };
      const url = String(req.body.apiResetUrl || '').trim().slice(0, 300);
      Object.assign(next, {
        'auth.rememberMe': on(req.body.rememberMe),
        'auth.rememberMeDays': num(req.body.rememberMeDays, 1, 90, 30),
        'auth.resetLinkMinutes': num(req.body.resetLinkMinutes, 10, 1440, 60),
        'auth.resetAdminLinkHours': num(req.body.resetAdminLinkHours, 1, 72, 24),
        'auth.passwordChangedEmail': on(req.body.passwordChangedEmail),
        'auth.apiResetUrl': /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : '',
      });
    }
    await settingsService.setMany(next);
    await hooks.run('settings.changed', { before, after: next, user: req.user });
    req.flash('success', 'Settings saved.');
    res.redirect('/admin/settings');
  },

  async theme(req, res) {
    res.render('settings/theme', {
      title: 'Theme',
      fonts: THEME_FONTS,
      densities: THEME_DENSITIES,
      modes: THEME_MODES,
      defaults: THEME_DEFAULTS,
      errors: [],
    });
  },

  async saveTheme(req, res) {
    const before = await themeService.get();
    try {
      const after = await themeService.update(req.body);
      await hooks.run('theme.changed', { before, after, user: req.user });
    } catch (err) {
      if (err.status !== 422) throw err;
      res.locals.theme = { ...before, ...req.body };
      return res.status(422).render('settings/theme', {
        title: 'Theme', fonts: THEME_FONTS, densities: THEME_DENSITIES, modes: THEME_MODES, defaults: THEME_DEFAULTS,
        errors: Object.values(err.details?.errors || { theme: err.message }),
      });
    }
    req.flash('success', 'Theme updated.');
    res.redirect('/admin/settings/theme');
  },

  async resetTheme(req, res) {
    await themeService.reset();
    req.flash('success', 'Theme reset to defaults.');
    res.redirect('/admin/settings/theme');
  },

  /** GET /admin/theme.css — CSS custom properties injected into :root. */
  async themeCss(req, res) {
    const theme = await themeService.get();
    res.type('text/css');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(themeService.css(theme));
  },
};

export default settingsController;
