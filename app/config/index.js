/**
 * Central application configuration.
 * Reads environment variables once, normalises types and validates
 * production-critical secrets so the app fails fast when misconfigured.
 */
import { appEnv, envInfo, loadedFiles, ENVIRONMENTS } from './env.js'; // picks Development / UAT / Production and loads its .env files
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installLogger } from '../services/logger.js';

// Project root (this file lives in app/config/). APP_DIR holds the MVC code.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP_DIR = path.join(ROOT, 'app');

const str = (v, d = '') => (v === undefined || v === null || v === '' ? d : String(v));
const bool = (v, d = false) =>
  v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
const int = (v, d) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};
const list = (v) =>
  str(v)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const env = str(process.env.NODE_ENV, 'development');

/** DATABASE_HOST … (new names) and DB_HOST … (original names) both work; when both are set they must agree. */
const aliasConflicts = [];
const pick = (newName, oldName) => {
  const a = process.env[newName];
  const b = process.env[oldName];
  if (a !== undefined && a !== '' && b !== undefined && b !== '' && a !== b) aliasConflicts.push(`${newName} and ${oldName} are both set and differ — keep one`);
  return a !== undefined && a !== '' ? a : b;
};
const LOG_LEVELS = ['error', 'warn', 'info', 'debug'];

// Application time zone (IANA name). Dates are STORED in UTC; this zone is used to
// show and enter dates in the admin, for the scheduler's logs and for server-side
// formatting. Setting TZ makes Node itself (new Date(), logs) use the same zone.
function resolveTimezone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    console.warn(`[config] Unknown APP_TIMEZONE "${value}" — falling back to Asia/Kolkata.`);
    return 'Asia/Kolkata';
  }
}
const TIMEZONE = resolveTimezone(str(process.env.APP_TIMEZONE, 'Asia/Kolkata'));
process.env.TZ = TIMEZONE;
// isProd = the live system. hardened = UAT and Production (secure cookies, HSTS, no error details, required secrets).
const isProd = appEnv === 'production';
const hardened = appEnv !== 'development';
const byEnv = (dev, uat, prod) => (appEnv === 'production' ? prod : appEnv === 'uat' ? uat : dev);
const isDevEnv = appEnv === 'development';

/*
 * Customer SMS codes (OTP) — one switch per behaviour:
 *   OTP_ENABLED  real SMS through MSG91 + the code must be right. Always true in UAT and Production.
 *   OTP_BYPASS   Development only: no SMS is sent and any code of the right length is accepted, so register,
 *                sign-in by code, forgot password and phone change all work without an SMS provider.
 * Defaults: Development → OTP_ENABLED=false, OTP_BYPASS=true · UAT / Production → OTP_ENABLED=true, OTP_BYPASS=false.
 * The older CUSTOMER_OTP_PROVIDER still works: msg91 = enabled, none = off, log (Development only) = bypass.
 */
const legacyProvider = str(process.env.CUSTOMER_OTP_PROVIDER, '').toLowerCase();
const otpEnabled = bool(process.env.OTP_ENABLED, isDevEnv ? legacyProvider === 'msg91' : true);
const otpBypass = bool(process.env.OTP_BYPASS, isDevEnv && !otpEnabled && legacyProvider !== 'none');
const otpProvider = otpBypass ? 'bypass' : otpEnabled ? (legacyProvider && legacyProvider !== 'none' ? legacyProvider : 'msg91') : 'none';
const logLevel = str(process.env.LOG_LEVEL, isDevEnv ? 'debug' : 'info').toLowerCase();
// Served over HTTPS? (from APP_URL). HTTPS-only protections — secure cookies, HSTS, upgrade-insecure-requests —
// are switched on only then, so a UAT server on plain http:// still works. Production always needs https://.
const appUrlValue = str(process.env.APP_URL, `http://localhost:${int(process.env.PORT, 1337)}`).replace(/\/$/, '');
const httpsUrl = /^https:\/\//i.test(appUrlValue);

export const config = {
  root: ROOT,
  appDir: APP_DIR,
  env, // NODE_ENV
  appEnv, // development | uat | production
  envInfo, // { key, label, short, color, description }
  environments: ENVIRONMENTS,
  envFiles: loadedFiles,
  isDev: appEnv === 'development',
  isUat: appEnv === 'uat',
  isProd,
  hardened,
  port: int(process.env.PORT, 1337),
  appUrl: appUrlValue,
  https: httpsUrl, // APP_URL starts with https://
  appName: str(process.env.APP_NAME, 'Trip Quickly CMS'),
  timezone: TIMEZONE,
  brand: {
    mark: str(process.env.BRAND_MARK, 'TQ').slice(0, 3),
    name: str(process.env.BRAND_NAME, 'Trip Quickly'),
    tagline: str(process.env.BRAND_TAGLINE, 'Just Go..'),
  },
  trustProxy: bool(process.env.TRUST_PROXY, false),
  // DEBUG: detailed errors (stack traces on error pages). Development only — refused in UAT / Production.
  debug: bool(process.env.DEBUG, isDevEnv),
  // LOG_LEVEL: error | warn | info | debug. LOG_FORMAT: pretty (Development) | json (UAT / Production: one JSON object per line).
  log: {
    level: logLevel,
    // Default: readable text in Development and in a terminal (npm run env:check …); JSON when a process manager runs the server.
    format: str(process.env.LOG_FORMAT, isDevEnv || process.stdout.isTTY ? 'pretty' : 'json').toLowerCase(),
  },
  // Raw values kept for checkConfig.
  _raw: { nodeEnv: process.env.NODE_ENV, aliasConflicts, legacyProvider, otpEnabledSet: process.env.OTP_ENABLED !== undefined && process.env.OTP_ENABLED !== '' },
  autoSeed: bool(process.env.AUTO_SEED, true),
  // Background jobs (payment reminders, wallet expiry, scheduled publishing…). Turn off on a second server.
  jobsEnabled: bool(process.env.JOBS_ENABLED, true),
  // Ask search engines not to index Development / UAT (robots.txt + X-Robots-Tag).
  noIndex: bool(process.env.NO_INDEX, !isProd),
  envBanner: str(process.env.ENV_BANNER, ''), // extra text in the admin banner (e.g. "Data refreshed 1 Nov")

  // Trash (WordPress-style soft delete). 0 = never empty automatically — data
  // is only removed when a Super Admin clicks "Delete permanently" / "Empty Trash".
  trash: {
    autoEmptyDays: Math.max(0, int(process.env.TRASH_AUTO_EMPTY_DAYS, 0)),
  },

  db: {
    dialect: str(process.env.DB_DIALECT, 'sqlite'),
    storage: path.resolve(ROOT, str(process.env.DB_STORAGE, byEnv('./data/trip-quickly.sqlite', './data/trip-quickly-uat.sqlite', './data/trip-quickly.sqlite'))), // Production keeps the original file so existing installs see their data
    host: str(pick('DATABASE_HOST', 'DB_HOST'), '127.0.0.1'),
    port: int(pick('DATABASE_PORT', 'DB_PORT'), undefined),
    name: str(pick('DATABASE_NAME', 'DB_NAME'), byEnv('trip_quickly', 'trip_quickly_uat', '')), // UAT / Production must name their database
    user: str(pick('DATABASE_USER', 'DB_USER'), byEnv('root', '', '')),
    password: str(pick('DATABASE_PASSWORD', 'DB_PASSWORD'), ''),
    allowRemoteInDev: bool(process.env.DEV_ALLOW_REMOTE_DATABASE, false), // Development: a database on another machine
    allowNameMismatch: bool(process.env.DB_ALLOW_NAME_MISMATCH, false), // skip the "name says prod / uat" check
    ssl: bool(process.env.DB_SSL, false),
    logging: bool(process.env.DB_LOGGING, false),
    tablePrefix: str(process.env.DB_TABLE_PREFIX, 'tq_'),
  },

  auth: {
    jwtSecret: str(process.env.JWT_SECRET, 'dev-only-insecure-jwt-secret-change-me-please!!'),
    jwtExpiresIn: str(process.env.JWT_EXPIRES_IN, '8h'),
    apiJwtExpiresIn: str(process.env.API_JWT_EXPIRES_IN, '7d'),
    cookieName: 'tq_session',
    pendingCookieName: 'tq_pending',
    csrfCookieName: 'tq_csrf',
    cookieSecure: bool(process.env.COOKIE_SECURE, hardened && httpsUrl),
    bcryptRounds: int(process.env.BCRYPT_ROUNDS, 12),
  },

  security: {
    apiSecret: str(process.env.API_SECRET, ''),
    apiTokenSalt: str(process.env.API_TOKEN_SALT, 'dev-only-api-token-salt'),
    corsOrigins: list(process.env.CORS_ORIGINS),
    rateLimitWindowMs: int(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitMax: int(process.env.RATE_LIMIT_MAX, 300),
    authRateLimitMax: int(process.env.AUTH_RATE_LIMIT_MAX, 20),
  },

  // API Endpoint Management → Response fields: how many relations deep a response may include related entries (1–5).
  // Swagger UI at /api/docs (frontend edition). Admin Swagger (Super Admin) is always available.
  apiDocs: {
    public: bool(process.env.API_DOCS_PUBLIC, appEnv === 'development'),
  },
  // Website pages (Content → Page) open at /<slug>. atRoot = the domain itself (/) shows the page "home" instead of the admin sign-in.
  website: {
    atRoot: bool(process.env.WEBSITE_AT_ROOT, false),
  },
  apiFields: {
    maxRelationDepth: Math.min(5, Math.max(1, int(process.env.API_FIELDS_MAX_DEPTH, 3))),
  },

  // Customer sign-in for the website / app — phone + password, or phone + SMS code (OTP). API Endpoint Management → Customer.
  // otpRequired = new accounts verify their number with a code. Production must have it on with MSG91 (checkConfig refuses to start otherwise).
  customer: {
    otpEnabled, // real SMS + real verification
    otpBypass, // Development only: no SMS, any well-formed code accepted
    otpProvider, // msg91 | bypass | none  (derived from OTP_ENABLED / OTP_BYPASS)
    otpRequired: bool(process.env.CUSTOMER_OTP_REQUIRED, otpEnabled || otpBypass), // new accounts verify their number with a code
    // Every sign-in ends with an SMS code: phone + password answers a code request instead of tokens. UAT: always on.
    loginOtpRequired: bool(process.env.CUSTOMER_LOGIN_OTP_REQUIRED, appEnv === 'uat'),
    otpLength: Math.min(8, Math.max(4, int(process.env.CUSTOMER_OTP_LENGTH, 6))),
    otpTtlSeconds: Math.min(1800, Math.max(60, int(process.env.CUSTOMER_OTP_TTL_SECONDS, 300))),
    otpResendSeconds: Math.min(600, Math.max(15, int(process.env.CUSTOMER_OTP_RESEND_SECONDS, 60))),
    otpMaxAttempts: Math.min(10, Math.max(1, int(process.env.CUSTOMER_OTP_MAX_ATTEMPTS, 5))),
    otpMaxPerHour: Math.min(20, Math.max(1, int(process.env.CUSTOMER_OTP_MAX_PER_HOUR, 5))),
    otpSecret: str(process.env.CUSTOMER_OTP_SECRET, ''), // HMAC key for stored OTP codes (32+ chars in UAT / Production)
    // MSG91 Flow template (DLT): "Hi ##var1## , ##var2## is the OTP for Login. OTP valid for ##var3## Minutes. Please do not share with anyone. - ETIPRIYA TOURISM PRIVATE LIMITED"
    msg91TemplateId: str(process.env.CUSTOMER_OTP_MSG91_TEMPLATE_ID, '66156552d6fc054e8c17da22'),
    msg91NameVar: str(process.env.CUSTOMER_OTP_MSG91_NAME_VAR, 'var1'), // customer's first name ("Customer" when unknown)
    msg91OtpVar: str(process.env.CUSTOMER_OTP_MSG91_VAR, 'var2'), // the code
    msg91MinutesVar: str(process.env.CUSTOMER_OTP_MSG91_MINUTES_VAR, 'var3'), // minutes the code is valid (CUSTOMER_OTP_TTL_SECONDS ÷ 60)
    accessTokenMinutes: Math.min(120, Math.max(5, int(process.env.CUSTOMER_ACCESS_TOKEN_MINUTES, 15))),
    refreshTokenDays: Math.min(180, Math.max(1, int(process.env.CUSTOMER_REFRESH_TOKEN_DAYS, 30))),
    maxLoginAttempts: Math.min(20, Math.max(3, int(process.env.CUSTOMER_MAX_LOGIN_ATTEMPTS, 5))),
    lockMinutes: Math.min(1440, Math.max(1, int(process.env.CUSTOMER_LOCK_MINUTES, 15))),
    // Reset / set-password links that staff share with a customer (one-time, stored only as a hash).
    // Default page: <APP_URL>/account/password?token=… ; set to your website page to host the form there
    // (it then calls GET / POST /api/v1/customer/password/link).
    passwordLinkUrl: str(process.env.CUSTOMER_PASSWORD_LINK_URL, ''),
    resetLinkHours: Math.min(168, Math.max(1, int(process.env.CUSTOMER_RESET_LINK_HOURS, 24))),
    setLinkHours: Math.min(720, Math.max(1, int(process.env.CUSTOMER_SET_LINK_HOURS, 72))),
  },

  mfa: {
    encryptionKey: str(process.env.MFA_ENCRYPTION_KEY, 'dev-only-mfa-encryption-key-change-me!!'),
    issuer: str(process.env.MFA_ISSUER, 'Trip Quickly'),
  },

  uploads: {
    dir: path.resolve(ROOT, str(process.env.UPLOAD_DIR, './public/uploads')),
    publicPath: '/uploads',
    maxBytes: int(process.env.UPLOAD_MAX_MB, 50) * 1024 * 1024,
    allowedMimes: [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml',
      'image/x-icon', 'image/vnd.microsoft.icon', // favicons
      'application/pdf',
      'video/mp4', 'video/webm', 'video/quicktime',
    ],
  },

  mail: {
    host: str(process.env.SMTP_HOST, ''),
    port: int(process.env.SMTP_PORT, 587),
    secure: bool(process.env.SMTP_SECURE, false),
    user: str(process.env.SMTP_USER, ''),
    password: str(process.env.SMTP_PASSWORD, ''),
    from: str(process.env.MAIL_FROM, 'Trip Quickly CMS <no-reply@tripquickly.com>'),
    // Development / UAT never email real customers: only addresses / @domains on MAIL_ALLOWLIST are sent to;
    // everything else goes to MAIL_REDIRECT_TO (subject shows the real recipient) or is only logged.
    allowList: list(process.env.MAIL_ALLOWLIST).map((s) => s.toLowerCase()),
    redirectTo: str(process.env.MAIL_REDIRECT_TO, ''),
    subjectPrefix: str(process.env.MAIL_SUBJECT_PREFIX, byEnv('[DEV] ', '[UAT] ', '')),
  },

  payments: {
    // Razorpay: Development / UAT only accept test keys (rzp_test_…), Production expects live keys.
    allowLiveKeys: bool(process.env.PAYMENTS_ALLOW_LIVE_KEYS, isProd),
  },

  seed: {
    adminEmail: str(process.env.SEED_ADMIN_EMAIL, 'admin@tripquickly.com').toLowerCase(),
    adminPassword: str(process.env.SEED_ADMIN_PASSWORD, 'ChangeMe!2026'),
    adminFirstname: str(process.env.SEED_ADMIN_FIRSTNAME, 'Super'),
    adminLastname: str(process.env.SEED_ADMIN_LASTNAME, 'Admin'),
  },
};

/**
 * Check the settings of the environment. UAT and Production refuse to start with development secrets;
 * Production also needs HTTPS, secure cookies and no test-only settings. → { problems, warnings }
 */
export function checkConfig() {
  const problems = [];
  const warnings = [];
  const c = config.customer;
  const label = config.envInfo.label;
  const raw = config._raw;

  // ── Environment ──
  const wantNode = config.isDev ? 'development' : 'production';
  if (String(raw.nodeEnv || '').toLowerCase() !== wantNode) problems.push(`NODE_ENV must be "${wantNode}" when APP_ENV=${config.appEnv} (is "${raw.nodeEnv}")`);
  problems.push(...raw.aliasConflicts);

  // ── Customer SMS codes (OTP) ──
  if (c.otpBypass && !config.isDev) problems.push(`OTP_BYPASS=true is only allowed in Development — never in ${label}`);
  if (c.otpBypass && c.otpEnabled && raw.otpEnabledSet) problems.push('OTP_ENABLED=true and OTP_BYPASS=true together — choose one (Development: OTP_ENABLED=false, OTP_BYPASS=true)');
  if (!['none', 'msg91', 'bypass', 'log'].includes(c.otpProvider)) problems.push(`CUSTOMER_OTP_PROVIDER must be msg91 or none (is "${c.otpProvider}")`);
  if (c.otpProvider === 'log') problems.push('CUSTOMER_OTP_PROVIDER=log is no longer used (it printed the code): use OTP_BYPASS=true in Development');
  if (c.otpProvider === 'msg91' && !c.msg91TemplateId) problems.push('CUSTOMER_OTP_MSG91_TEMPLATE_ID must be set when OTP_ENABLED=true');
  if (c.loginOtpRequired && c.otpProvider === 'none') problems.push('CUSTOMER_LOGIN_OTP_REQUIRED=true needs OTP_ENABLED=true (or OTP_BYPASS=true in Development)');
  if (config.isUat && !c.loginOtpRequired) problems.push('CUSTOMER_LOGIN_OTP_REQUIRED must be true in UAT (or leave it out)');
  if (c.otpRequired && c.otpProvider === 'none') problems.push('CUSTOMER_OTP_REQUIRED=true needs OTP_ENABLED=true (or OTP_BYPASS=true in Development)');
  if (config.hardened) {
    // UAT and Production: real SMS, the code is always checked.
    if (!c.otpEnabled) problems.push(`OTP_ENABLED must be true in ${label}`);
    if (c.otpProvider !== 'msg91') problems.push(`OTP codes must be sent through MSG91 in ${label} (OTP_ENABLED=true, CUSTOMER_OTP_PROVIDER=msg91 or empty)`);
    if (!c.otpRequired) problems.push(`CUSTOMER_OTP_REQUIRED must be true in ${label}`);
    if (c.otpSecret.length < 32) problems.push('CUSTOMER_OTP_SECRET must be set (32+ chars)');
  }

  // ── Debug and logs ──
  if (!LOG_LEVELS.includes(config.log.level)) problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')} (is "${config.log.level}")`);
  if (!['pretty', 'json'].includes(config.log.format)) problems.push(`LOG_FORMAT must be pretty or json (is "${config.log.format}")`);
  if (config.hardened && config.debug) problems.push(`DEBUG=true is not allowed in ${label} (it shows internal details)`);
  if (config.hardened && config.log.level === 'debug') problems.push(`LOG_LEVEL=debug is not allowed in ${label} — use info`);

  // ── HTTP / HTTPS ──
  if (config.auth.cookieSecure && !config.https && !config.isProd) problems.push(`COOKIE_SECURE=true but APP_URL is http:// (${config.appUrl}) — browsers would drop the sign-in cookie. Set COOKIE_SECURE=false (or leave it empty), or use https://`);
  if (config.isUat && !config.https) warnings.push(`UAT runs on plain http:// (${config.appUrl}) — passwords and tokens travel unencrypted. Use https:// when the certificate is ready.`);

  // ── Database: each environment its own ──
  problems.push(...databaseProblems());

  if (!config.hardened) {
    if (config.payments.allowLiveKeys) warnings.push('PAYMENTS_ALLOW_LIVE_KEYS=true in Development — real money can be charged.');
    return { problems, warnings };
  }
  if (!process.env.JWT_SECRET || config.auth.jwtSecret.length < 32) problems.push('JWT_SECRET must be set (32+ chars)');
  if (!process.env.MFA_ENCRYPTION_KEY || config.mfa.encryptionKey.length < 32) problems.push('MFA_ENCRYPTION_KEY must be set (32+ chars)');
  if (!process.env.API_TOKEN_SALT) problems.push('API_TOKEN_SALT must be set');
  if (!config.security.apiSecret) problems.push('API_SECRET must be set to protect the public API');
  if (/change-me/i.test(`${process.env.JWT_SECRET} ${process.env.MFA_ENCRYPTION_KEY} ${process.env.API_TOKEN_SALT}`)) problems.push('Replace the "change-me" example secrets with your own random values');
  if (config.isProd) {
    if (!/^https:\/\//.test(config.appUrl)) problems.push('APP_URL must start with https:// in Production');
    if (!config.auth.cookieSecure) problems.push('COOKIE_SECURE must be true in Production');
    if (config.db.dialect === 'sqlite') warnings.push('Production uses SQLite — MySQL or PostgreSQL is recommended');
    if (config.security.corsOrigins.some((o) => /localhost|127\.0\.0\.1/.test(o))) warnings.push('CORS_ORIGINS still allows localhost');
    if (config.mail.redirectTo || config.mail.allowList.length) warnings.push('MAIL_REDIRECT_TO / MAIL_ALLOWLIST are ignored in Production (all emails are sent)');
    if (!config.mail.host) warnings.push('SMTP_HOST is empty — no emails will be sent');
    if (config.seed.adminPassword === 'ChangeMe!2026') warnings.push('SEED_ADMIN_PASSWORD is the example password (used only when the database is empty)');
  } else {
    if (config.payments.allowLiveKeys) warnings.push('PAYMENTS_ALLOW_LIVE_KEYS=true in UAT — real money can be charged.');
    if (!config.mail.redirectTo && !config.mail.allowList.length && config.mail.host) warnings.push('UAT: no MAIL_REDIRECT_TO / MAIL_ALLOWLIST — customer emails are only logged, not sent');
    if (config.db.name === 'trip_quickly' && config.db.dialect !== 'sqlite') warnings.push('UAT uses the database name "trip_quickly" — make sure it is not the Production database');
  }
  return { problems, warnings };
}

/** Each environment uses its own database: Development only a local one; names that say another environment are refused. */
export function databaseProblems(db = config.db, appEnv = config.appEnv) {
  const out = [];
  if (db.dialect === 'sqlite') return out;
  const name = String(db.name || '').toLowerCase();
  const tags = name.split(/[^a-z0-9]+/).filter(Boolean);
  const has = (...words) => words.some((w) => tags.includes(w));
  const local = /^(localhost|127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0|host\.docker\.internal)$/i.test(String(db.host || '')) || String(db.host || '').startsWith('/');
  if (appEnv === 'development') {
    if (!local && !db.allowRemoteInDev) out.push(`Development must use a local database (DATABASE_HOST is "${db.host}"). Set DEV_ALLOW_REMOTE_DATABASE=true only for a shared development database.`);
    if (!db.allowNameMismatch && has('prod', 'production', 'live', 'uat', 'staging')) out.push(`Development must not use the database "${db.name}" — its name says UAT / Production`);
  } else {
    if (!db.name) out.push('DATABASE_NAME (or DB_NAME) must be set');
    if (!db.user) out.push('DATABASE_USER (or DB_USER) must be set');
    if (!db.password) out.push('DATABASE_PASSWORD (or DB_PASSWORD) must be set');
    if (String(db.user).toLowerCase() === 'root') out.push('Do not use the MySQL "root" user on a server — create a user for this database only');
    if (!db.allowNameMismatch && appEnv === 'uat' && has('prod', 'production', 'live')) out.push(`UAT must not use the database "${db.name}" — its name says Production`);
    if (!db.allowNameMismatch && appEnv === 'production' && has('uat', 'staging', 'dev', 'development', 'test', 'demo')) out.push(`Production must not use the database "${db.name}" — its name says UAT / Development`);
  }
  return out;
}

/** Refuse to boot UAT / Production with development secrets. */
export function assertProductionConfig() {
  const { problems, warnings } = checkConfig();
  for (const w of warnings) console.warn(`[config] ${config.envInfo.label}: ${w}`);
  if (problems.length) throw new Error(`Invalid ${config.envInfo.label} configuration (${config.envFiles.join(', ') || 'no .env file'}):\n - ${problems.join('\n - ')}`);
}
// Logs follow LOG_LEVEL / LOG_FORMAT from here on (before the app writes anything else).
installLogger({ level: config.log.level, format: config.log.format, env: config.appEnv });

export default config;
