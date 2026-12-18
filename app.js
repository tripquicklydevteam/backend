/**
 * Trip Quickly CMS — entry point.
 * Boots the kernel (DB, plugins, dynamic models), auto-seeds an empty
 * database, then serves the admin dashboard (/admin) and the REST API (/api).
 */
import path from 'node:path';
import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { jsonAccessLog } from './app/services/logger.js';
import config from './app/config/index.js';
import sequelize from './app/config/database.js';
import { helmetMiddleware } from './app/config/security.js';
import { Role } from './app/models/index.js';
import requestContext from './app/services/requestContext.js';
import { boot } from './app/services/kernel.js';
import { runSeed, ensureSystemContent } from './app/seeders/index.js';
import { buildAdminRouter } from './app/routes/admin.js';
import { buildAccountRouter } from './app/routes/account.js';
import { buildApiRouter } from './app/routes/api.js';
import { uploadHeaders } from './app/middlewares/securityHeaders.js';
import { notFoundHandler, errorHandler } from './app/middlewares/errorHandler.js';
import { renderIcon, emojiSpan } from './app/services/iconSet.js';
import trashService from './app/services/trashService.js';
import schedulerService from './app/services/schedulerService.js';
import hooks from './app/services/hooks.js';
import { postAliases } from './app/plugins/api-endpoint-management/postAliases.js';
import { publicSwaggerRouter } from './app/plugins/api-endpoint-management/swagger.js';

export function createApp({ plugins }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 1 : false);
  app.set('query parser', 'extended'); // filters[title][$contains]=… on the API
  app.set('view engine', 'ejs');
  // Array form lets EJS resolve plugin partials (e.g. 'plugins/mfa/profile-section') from any template.
  app.set('views', [path.join(config.appDir, 'views')]);
  app.locals.plugins = plugins;
  app.locals.typeIcon = renderIcon; // <%- typeIcon(schema.icon, 'file') %> — admin-chosen content-type icons
  app.locals.emojiIcon = emojiSpan; // partials/icon.ejs — every admin icon is an emoji
  app.locals.brand = config.brand; // BRAND_* from .env — also available on error pages
  // Development / UAT / Production: banner in the admin, page-title prefix, response header.
  app.locals.appEnv = { ...config.envInfo, banner: config.envBanner, mail: config.isProd ? 'live' : config.mail.redirectTo ? `redirected to ${config.mail.redirectTo}` : config.mail.allowList.length ? 'only to the allow-list' : 'logged only' };

  app.use(helmetMiddleware());
  app.use(compression());
  app.use((req, res, next) => {
    res.set('X-App-Env', config.appEnv);
    if (config.noIndex) res.set('X-Robots-Tag', 'noindex, nofollow'); // keep Development / UAT out of search engines
    next();
  });
  app.get('/robots.txt', (req, res) => res.type('text/plain').send(config.noIndex ? 'User-agent: *\nDisallow: /\n' : 'User-agent: *\nDisallow: /admin\nDisallow: /api\n'));
  app.use(morgan(config.log.format === 'json' ? jsonAccessLog : config.hardened ? 'combined' : 'dev', { skip: (req) => req.path.startsWith('/css') || req.path.startsWith('/js') }));

  app.use(config.uploads.publicPath, express.static(config.uploads.dir, { index: false, dotfiles: 'deny', maxAge: '30d', setHeaders: uploadHeaders }));
  app.use(express.static(path.join(config.root, 'public'), { index: false, maxAge: config.hardened ? '7d' : 0 }));

  app.use(cookieParser());
  // Keep the raw body for payment webhooks (signature checks need the exact bytes).
  app.use(express.json({ limit: '5mb', verify: (req, res, buf) => { if (req.originalUrl.includes('/webhooks/')) req.rawBody = Buffer.from(buf); } }));
  app.use(express.urlencoded({ extended: true, limit: '5mb', parameterLimit: 5000 }));
  // After the body parsers: stream-based parsers can drop AsyncLocalStorage context.
  app.use(requestContext.middleware());
  // Ask Chromium browsers for the exact OS version & device model (used by the Audit Log).
  app.use((req, res, next) => { res.set('Accept-CH', 'Sec-CH-UA-Platform-Version, Sec-CH-UA-Model'); next(); });

  app.get('/health', async (req, res) => {
    try {
      await sequelize.authenticate();
      res.json({ status: 'ok', environment: config.appEnv, uptime: Math.round(process.uptime()), db: config.db.dialect });
    } catch {
      res.status(503).json({ status: 'degraded' });
    }
  });
  // The website's home page, or the admin (WEBSITE_AT_ROOT; off by default).
  app.get('/', (req, res, next) => (config.website.atRoot ? next() : res.redirect('/admin')));

  // Swagger UI of the frontend API (API_DOCS_PUBLIC; on in Development). Before the API routers: no API secret needed to read it.
  app.use('/api/docs', publicSwaggerRouter({ enabled: () => config.apiDocs.public, getCtx: () => plugins.get?.('api-endpoint-management')?.ctx || null }));
  // Read endpoints also as POST + JSON body (POST /api/v1/store/orders/get { key }) → the same GET handler.
  app.use('/api', postAliases());
  // Plugin public APIs (a plugin's apiRoutes, mounted at /api<apiMount>) before the versioned API.
  const pluginApi = express.Router();
  plugins.mountApi(pluginApi);
  app.use('/api', pluginApi);
  app.use('/api', buildApiRouter({ plugins }));
  app.use('/admin', buildAdminRouter({ plugins }));
  app.use('/account', buildAccountRouter({ plugins })); // customer pages (e.g. set-password link)

  plugins.mountSite(app); // website pages: /home, /about-us, /hotels …

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

async function start() {
  const { plugins } = await boot();
  if (config.autoSeed && !(await Role.count())) {
    console.log('[seed] empty database detected — seeding defaults…');
    await runSeed();
  } else {
    await ensureSystemContent(); // adds new built-ins (e.g. Site Settings) to existing installs
  }
  // Content types are loaded and seeded: plugins can now add their own (e.g. Hotel).
  await hooks.run('system.ready', { plugins }).catch((err) => console.error('[app] system.ready:', err.message));
  if (config.jobsEnabled) {
    trashService.startScheduler(); // auto-empty Trash (only when TRASH_AUTO_EMPTY_DAYS > 0)
    schedulerService.start(); // publish scheduled entries when their time comes
  } else console.log('[app] JOBS_ENABLED=false — background jobs run on another server.');
  const app = createApp({ plugins });
  const server = app.listen(config.port, () => {
    console.log(`\n  Trip Quickly CMS · ${config.envInfo.label} → ${config.appUrl}/admin   (API: ${config.appUrl}/api)\n  Settings: ${config.envFiles.join(', ') || 'environment variables only'} · database: ${config.db.dialect === 'sqlite' ? config.db.storage : `${config.db.dialect} ${config.db.name}@${config.db.host}`}\n`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n[app] Port ${config.port} is already in use by another program (e.g. a Strapi or other Node server).\n      Stop it, or set PORT and APP_URL in .env to a free port (e.g. PORT=1338).\n`);
    } else {
      console.error('[app] server error:', err);
    }
    process.exit(1);
  });

  const shutdown = (signal) => {
    console.log(`[app] ${signal} received, shutting down…`);
    server.close(async () => {
      await sequelize.close().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[app] failed to start:', err);
  process.exit(1);
});
