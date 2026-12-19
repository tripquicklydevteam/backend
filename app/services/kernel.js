/**
 * Boot kernel shared by the HTTP server (app.js) and the CLI seeder.
 *  1. validate config + connect DB
 *  2. discover & register plugins (defines plugin models)
 *  3. sync core + plugin tables (prefixed)
 *  4. bootstrap plugins (hooks, timers)
 *  5. load dynamic content types into the runtime model registry
 */
import fs from 'node:fs';
import config, { assertProductionConfig } from '../config/index.js';
import sequelize, { connectDatabase } from '../config/database.js';
import models from '../models/index.js';
import registry from '../models/registry.js';
import PluginManager from '../plugins/index.js';
import hooks from './hooks.js';
import authService from './authService.js';
import { registerMustChangeStep } from './passwordResetService.js';
import { registerAuthorField } from './authorFieldService.js';
import passwordService from './passwordService.js';
import permissionService from './permissionService.js';
import entryService from './entryService.js';
import contentTypeService from './contentTypeService.js';
import settingsService from './settingsService.js';
import mediaService from './mediaService.js';
import tableSyncService from './tableSyncService.js';
import { grantDefaultContentPermissions } from '../seeders/permissions.js';
import brandService from './brandService.js';
import destinationService from './destinationService.js';
import packageCategoryService from './packageCategoryService.js';
import packagePricingService from './packagePricingService.js';
import { assertDatabaseEnvironment } from './dbEnvGuard.js';

/**
 * Safe additive migration: sequelize.sync() creates missing tables but never
 * alters existing ones. When a release adds a column to a core/plugin model
 * (e.g. ContentType.position), add it here if it has a default or is nullable.
 */
async function addMissingColumns(quiet) {
  const qi = sequelize.getQueryInterface();
  for (const model of Object.values(sequelize.models)) {
    if (model.contentTypeUid || model.isLinkModel) continue; // dynamic tables are managed by tableSyncService
    let live;
    try {
      live = await qi.describeTable(model.getTableName());
    } catch {
      continue;
    }
    for (const attr of Object.values(model.rawAttributes)) {
      const column = attr.field || attr.fieldName;
      if (live[column] || attr.type?.key === 'VIRTUAL') continue;
      if (attr.allowNull === false && attr.defaultValue === undefined) {
        console.warn(`[db] cannot auto-add NOT NULL column ${model.getTableName()}.${column} (no default) — add it manually.`);
        continue;
      }
      await qi.addColumn(model.getTableName(), column, { type: attr.type, allowNull: attr.allowNull !== false, defaultValue: attr.defaultValue });
      if (!quiet) console.log(`[db] added column ${model.getTableName()}.${column}`);
    }
  }
}

let coreListenersRegistered = false;
function registerCoreListeners() {
  if (coreListenersRegistered) return;
  coreListenersRegistered = true;
  // New content types get sensible default permissions for Admin/Editor/Author.
  hooks.register('schema.changed', async ({ action, kind, after }) => {
    if (action === 'create' && kind === 'content-type' && after) await grantDefaultContentPermissions(after);
  }, { priority: 1, plugin: 'core' });
  brandService.registerHooks();
  registerMustChangeStep(authService); // Users → "Ask for a new password at next sign-in"
  packagePricingService.registerHooks(); // dynamic-pricing-pp mirrors dynamic-pricing
  registerAuthorField(); // Author field on packages & hotels (once)
}

export async function boot({ fresh = false, quiet = false } = {}) {
  assertProductionConfig();
  fs.mkdirSync(config.uploads.dir, { recursive: true });
  await connectDatabase();
  if (!quiet) console.log(`[db] connected (${config.db.dialect}) — table prefix "${config.db.tablePrefix}"`);
  // The database must belong to this environment (stamped on its first start) — see dbEnvGuard.js.
  const stamp = await assertDatabaseEnvironment(sequelize, { prefix: config.db.tablePrefix, appEnv: config.appEnv, label: config.envInfo.label });
  if (stamp.created && !quiet) console.log(`[db] database marked as the ${config.envInfo.label} database`);
  // Dropping every table is never allowed on Production, and on UAT only with ALLOW_DB_RESET=true.
  if (fresh && config.isProd) throw new Error('--fresh (drop every table) is refused on Production.');
  if (fresh && config.isUat && process.env.ALLOW_DB_RESET !== 'true') throw new Error('--fresh on UAT drops every table: set ALLOW_DB_RESET=true for this one run if you really mean it.');

  const plugins = new PluginManager({
    sequelize, models, registry, authService, passwordService, permissionService,
    entryService, contentTypeService, settingsService, mediaService,
  });
  await plugins.discover();
  plugins.register();

  if (fresh) {
    try {
      await registry.loadAll(); // read existing definitions so their tables can be dropped
      for (const s of registry.all()) {
        await tableSyncService.dropForType(s).catch(() => {});
        registry.unregister(s.uid);
      }
    } catch {
      /* first run — nothing to drop */
    }
    await sequelize.drop();
    settingsService.invalidate();
    console.log('[db] all tables dropped (--fresh)');
  }

  // Add new columns to existing tables first: sync() also creates indexes, and an index on a
  // column added in a release (e.g. tq_audit_logs.device_type) would fail if the column were missing.
  await addMissingColumns(quiet);
  await sequelize.sync();
  await addMissingColumns(quiet);
  registerCoreListeners();
  await plugins.bootstrap();
  destinationService.register(); // Country › Zone › State › Place rules for the Destination type
  packageCategoryService.register(); // unlimited Main › Sub › Sub-item nesting for Package Category
  const loaded = await registry.loadAll();
  if (!quiet) console.log(`[registry] ${loaded.types} content types, ${loaded.components} components loaded`);
  // Existing installs: add the Trash columns (deleted_at, deleted_by_id) to every content table.
  for (const schema of registry.all()) {
    const added = await tableSyncService.ensureSystemColumns(schema);
    if (added.length && !quiet) console.log(`[db] ${schema.collectionName}: added ${added.join(', ')}`);
  }
  const levels = await packageCategoryService.repair().catch((err) => { console.error('[db] category / location levels not checked:', err.message); return 0; });
  if (levels) console.log(`[db] level and path corrected on ${levels} categories / locations`);
  return { plugins, sequelize };
}

export default boot;
