/**
 * Plugin loader / manager
 * ───────────────────────
 * Every sub-folder of /plugins with an index.js default-exporting a plugin
 * definition is discovered automatically:
 *
 *   export default {
 *     name: 'audit-log', displayName, description, version, icon,
 *     defaultConfig: {...},                 // persisted in tq_plugin_states
 *     register(ctx)       {}                // sync — define models, register RBAC subjects
 *     async bootstrap(ctx){}                // after DB sync — subscribe hooks, timers
 *     routes(router, ctx) {}                // admin routes → /admin/plugins/<name>/*
 *     preAuthRoutes(router, ctx) {}         // routes usable before a full session (e.g. MFA)
 *     preAuthMount: '/mfa',                 // mount point for preAuthRoutes under /admin
 *     apiRoutes(router, ctx) {}             // public REST routes → /api/:version/<apiSection> and /api<apiMount>
 *     publicRoutes(router, ctx) {}          // public pages (no sign-in) → /account<publicMount>
 *     siteRoutes(router, ctx) {}            // public website pages at the root (/about-us …), after every other route
 *     apiSection: 'store',                  // section key in API Endpoint Management (switches, docs)
 *     apiMount: '/store',                   // old address /api<apiMount> — still served
 *     apiSections: { key: (router, ctx) {} } // extra versioned sections (e.g. customer)
 *     alwaysOn: true,                       // cannot be disabled
 *     nav: [{ label, url, icon, perm: ['read','audit'] }],
 *     settingsUrl: '/admin/plugins/<name>',
 *     modules: [otherDef],                  // parts shipped inside this plugin (e.g. WooCommerce → Hotel): each keeps its own
 *                                           // name, config, models, routes (/admin/plugins/<module>) and views, but has no
 *                                           // entry on the Plugins page and is on / off together with this plugin
 *   }
 *
 * Hook handlers must check `ctx.enabled()` at call time, so plugins can be
 * toggled from the admin panel without a restart.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { PluginState } from '../models/index.js';
import hooks from '../services/hooks.js';

const PLUGINS_DIR = path.dirname(fileURLToPath(import.meta.url));

export class PluginManager {
  constructor(services) {
    this.services = services; // { sequelize, models, registry, authService, ... }
    this.plugins = new Map();
  }

  async discover() {
    const dirs = fs
      .readdirSync(PLUGINS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(PLUGINS_DIR, d.name, 'index.js')))
      .map((d) => d.name)
      .sort();
    for (const dir of dirs) {
      const mod = await import(pathToFileURL(path.join(PLUGINS_DIR, dir, 'index.js')).href);
      const def = mod.default;
      if (def?.movedTo) { console.warn(`[plugins] app/plugins/${dir} moved to app/plugins/${def.movedTo} — delete the old folder.`); continue; }
      if (def?.removed) { console.warn(`[plugins] app/plugins/${dir} was removed — delete the old folder.`); continue; }
      if (!def?.name) {
        console.warn(`[plugins] ${dir}/index.js has no default export with a "name" — skipped.`);
        continue;
      }
      // ctx.models = core models + the plugin's own models (added in register()).
      this.plugins.set(def.name, {
        def,
        state: { enabled: def.enabledByDefault !== false, config: { ...(def.defaultConfig || {}) } },
        models: { ...(this.services.models || {}) },
      });
      for (const m of def.modules || []) {
        if (!m?.name || this.plugins.has(m.name)) continue;
        this.plugins.set(m.name, { def: m, parent: def.name, state: { enabled: true, config: { ...(m.defaultConfig || {}) } }, models: { ...(this.services.models || {}) } });
      }
    }
    return [...this.plugins.keys()];
  }

  contextFor(name) {
    const entry = this.plugins.get(name);
    return {
      name,
      ...this.services,
      hooks,
      models: entry.models,
      enabled: () => this.isEnabled(name),
      config: () => this.getConfig(name),
      setConfig: (cfg) => this.setConfig(name, cfg),
      view: (file) => `plugins/${name}/${file}`,
      manager: this,
    };
  }

  /** Phase 1 (before sequelize.sync): define models. */
  register() {
    for (const [name, entry] of this.plugins) {
      entry.ctx = this.contextFor(name);
      entry.def.register?.(entry.ctx);
    }
  }

  /** Phase 2 (after sync): load persisted state, run bootstrap. */
  async bootstrap() {
    for (const [name, entry] of this.plugins) {
      let state = await PluginState.findOne({ where: { name } });
      if (!state) state = await PluginState.create({ name, enabled: entry.def.enabledByDefault !== false, config: entry.def.defaultConfig || {} });
      entry.state = { enabled: state.enabled, config: { ...(entry.def.defaultConfig || {}), ...(state.config || {}) } };
      await entry.def.bootstrap?.(entry.ctx);
      console.log(`[plugins] ${name}${entry.parent ? ` (part of ${entry.parent})` : ''} ${this.isEnabled(name) ? 'enabled' : 'disabled'}`);
    }
  }

  /** Mount routes that run before requireAdmin (pending-login flows). */
  mountPreAuth(adminRouter) {
    for (const [, entry] of this.plugins) {
      if (!entry.def.preAuthRoutes) continue;
      const router = express.Router();
      entry.def.preAuthRoutes(router, entry.ctx);
      adminRouter.use(entry.def.preAuthMount || `/plugins/${entry.def.name}/auth`, router);
    }
  }

  /** Public pages (no sign-in) under /account<publicMount>, e.g. a customer's set-password page. */
  mountPublic(accountRouter) {
    for (const [name, entry] of this.plugins) {
      if (!entry.def.publicRoutes) continue;
      const router = express.Router();
      entry.def.publicRoutes(router, entry.ctx);
      accountRouter.use(entry.def.publicMount || `/${name}`, router);
    }
  }

  /** Public website pages at the root (a plugin's siteRoutes, e.g. /about-us): mount last, after every other route. */
  mountSite(app) {
    for (const [, entry] of this.plugins) {
      if (!entry.def.siteRoutes) continue;
      const router = express.Router();
      entry.def.siteRoutes(router, entry.ctx);
      app.use(router);
    }
  }

  /** Mount authenticated admin routes under /admin/plugins/<name>. */
  mount(adminRouter) {
    for (const [name, entry] of this.plugins) {
      if (!entry.def.routes) continue;
      const router = express.Router();
      entry.def.routes(router, entry.ctx);
      adminRouter.use(`/plugins/${name}`, router);
    }
  }

  /**
   * Endpoint guard supplied by the API Endpoint Management plugin:
   *   { section(key, { legacy }) → middleware, core → middleware }
   * Until a guard is set (or without that plugin) requests pass straight through.
   */
  useApiGuard(guard) { this.apiGuard = guard; this.apiGuardCache = new Map(); }
  guardFor(key, opts = {}) {
    return (req, res, next) => {
      if (!this.apiGuard) return next();
      const k = `${key}|${opts.legacy ? 1 : 0}`;
      if (!this.apiGuardCache.has(k)) this.apiGuardCache.set(k, this.apiGuard.section(key, opts));
      return this.apiGuardCache.get(k)(req, res, next);
    };
  }
  coreGuard() { return (req, res, next) => (this.apiGuard?.core ? this.apiGuard.core(req, res, next) : next()); }

  /** One router per plugin API (built once; served at the old address and at /api/:version/<apiSection>). */
  apiRouterFor(name) {
    const entry = this.plugins.get(name);
    if (!entry?.def.apiRoutes) return null;
    if (entry.apiRouter) return entry.apiRouter;
    const router = express.Router();
    // Disabled plugin → its API answers 404, toggling needs no restart.
    router.use((req, res, next) => (this.isEnabled(name) ? next() : res.status(404).json({ data: null, error: { status: 404, name: 'NotFound', message: 'Not found' } })));
    entry.def.apiRoutes(router, entry.ctx);
    entry.apiRouter = router;
    return router;
  }

  /**
   * Old plugin API addresses /api<apiMount> (e.g. /api/store) — kept working.
   * Longest mount first, so /store/referrals is not taken by /store.
   */
  mountApi(apiRouter) {
    const list = [...this.plugins].filter(([, e]) => e.def.apiRoutes).sort(([, a], [, b]) => (b.def.apiMount || '').length - (a.def.apiMount || '').length);
    for (const [name, entry] of list) {
      const router = this.apiRouterFor(name);
      const mount = entry.def.apiMount || `/plugins/${name}`;
      if (entry.def.apiSection) apiRouter.use(mount, this.guardFor(entry.def.apiSection, { legacy: true }), router);
      else apiRouter.use(mount, router);
    }
  }

  /** Sections of the versioned API (/api/:version/<apiSection>) and extra sections (`apiSections: { key: (router, ctx) => {} }`). */
  apiSections() {
    const out = [];
    for (const [name, entry] of this.plugins) {
      if (entry.def.apiRoutes && entry.def.apiSection) out.push({ key: entry.def.apiSection, plugin: name, router: this.apiRouterFor(name) });
      for (const [key, build] of Object.entries(entry.def.apiSections || {})) {
        entry.sectionRouters ||= {};
        if (!entry.sectionRouters[key]) {
          const router = express.Router();
          router.use((req, res, next) => (this.isEnabled(name) ? next() : res.status(404).json({ data: null, error: { status: 404, name: 'NotFound', message: 'Not found' } })));
          build(router, entry.ctx);
          entry.sectionRouters[key] = router;
        }
        out.push({ key, plugin: name, router: entry.sectionRouters[key] });
      }
    }
    return out;
  }

  get(name) {
    return this.plugins.get(name) || null;
  }

  isEnabled(name) {
    const entry = this.plugins.get(name);
    if (entry?.parent) return this.isEnabled(entry.parent); // a module is on / off with its plugin
    if (entry?.def.alwaysOn) return true; // e.g. API Endpoint Management: every API depends on it
    return Boolean(entry?.state.enabled);
  }

  getConfig(name) {
    return this.plugins.get(name)?.state.config || {};
  }

  async setConfig(name, config) {
    const entry = this.plugins.get(name);
    if (!entry) throw new Error(`Unknown plugin ${name}`);
    const before = entry.state.config;
    entry.state.config = { ...(entry.def.defaultConfig || {}), ...config };
    const row = await PluginState.findOne({ where: { name } });
    row.config = entry.state.config;
    row.changed('config', true);
    await row.save();
    await hooks.run('plugin.configured', { name, before, after: entry.state.config });
    return entry.state.config;
  }

  async setEnabled(name, enabled, { user = null } = {}) {
    const entry = this.plugins.get(name);
    if (!entry) throw new Error(`Unknown plugin ${name}`);
    if (entry.parent) return this.setEnabled(entry.parent, enabled, { user });
    if (entry.def.alwaysOn && !enabled) throw Object.assign(new Error(`${entry.def.displayName || name} is always on — every API uses it.`), { status: 400 });
    entry.state.enabled = Boolean(enabled);
    await PluginState.update({ enabled: entry.state.enabled }, { where: { name } });
    await hooks.run('plugin.toggled', { name, enabled: entry.state.enabled, user });
  }

  list() {
    return [...this.plugins.values()].filter((e) => !e.parent).map(({ def, state }) => ({
      name: def.name,
      displayName: def.displayName || def.name,
      description: def.description || '',
      version: def.version || '1.0.0',
      icon: def.icon || '◆',
      enabled: def.alwaysOn ? true : state.enabled,
      alwaysOn: Boolean(def.alwaysOn),
      settingsUrl: def.settingsUrl || null,
    }));
  }

  navItems() {
    const items = [];
    for (const [name, { def }] of this.plugins) {
      if (!this.isEnabled(name)) continue;
      for (const item of def.nav || []) items.push(item);
    }
    return items;
  }
}

export default PluginManager;
