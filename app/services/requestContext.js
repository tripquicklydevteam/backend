/**
 * Per-request context (actor, IP, user-agent) via AsyncLocalStorage, so deep
 * layers such as Sequelize hooks can attribute changes without threading `req`.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

export const requestContext = {
  middleware() {
    return (req, res, next) => {
      const store = {
        ip: clientIp(req),
        userAgent: String(req.get('user-agent') || '').slice(0, 300),
        user: null,
        apiToken: null,
        source: req.originalUrl.startsWith('/api') ? 'api' : 'admin',
        request: requestInfo(req),
      };
      storage.run(store, () => next());
    };
  },
  get() {
    return storage.getStore() || null;
  },
  set(patch) {
    const store = storage.getStore();
    if (store) Object.assign(store, patch);
  },
  /** Run fn with an explicit context (seeders, background jobs). */
  run(ctx, fn) {
    return storage.run({ ip: null, userAgent: null, user: null, apiToken: null, source: 'system', ...ctx }, fn);
  },
};

const h = (req, name, max = 200) => {
  const v = req.get(name);
  return v ? String(v).slice(0, max) : null;
};

/** Extra request details for the audit log (no cookies, no auth headers). */
export function requestInfo(req) {
  return {
    method: req.method,
    path: String(req.originalUrl || req.url || '').split('?')[0].slice(0, 300),
    referer: h(req, 'referer', 500),
    origin: h(req, 'origin'),
    host: h(req, 'host'),
    protocol: req.protocol || null,
    language: h(req, 'accept-language', 100),
    // Browser Client Hints (sent by Chromium browsers when requested)
    hints: {
      platform: h(req, 'sec-ch-ua-platform', 40),
      platformVersion: h(req, 'sec-ch-ua-platform-version', 40),
      mobile: h(req, 'sec-ch-ua-mobile', 4),
      model: h(req, 'sec-ch-ua-model', 80),
      brands: h(req, 'sec-ch-ua', 300),
    },
    // Country from a CDN / proxy header, when one is in front of the app
    country: (h(req, 'cf-ipcountry', 4) || h(req, 'x-vercel-ip-country', 4) || h(req, 'cloudfront-viewer-country', 4) || h(req, 'x-country-code', 4) || '').toUpperCase() || null,
    timezone: h(req, 'x-timezone', 60), // apps may send their time zone
    appVersion: h(req, 'x-app-version', 40), // apps may send their version
    requestId: h(req, 'x-request-id', 80),
  };
}

export function clientIp(req) {
  const ip = req.ip || req.socket?.remoteAddress || '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

export default requestContext;
