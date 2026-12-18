/**
 * Environment configuration and startup checks (app/config/env.js + app/config/index.js).
 * Every case starts a fresh Node process with ENV_FILES=none, so only the variables given here count —
 * never the .env files on this computer.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'a7f3c9e1b5d8f2a4c6e0b9d3f7a1c5e8b2d6f0a4c8e3b7d1';
const PROBE = `
  const m = await import('./app/config/index.js');
  const { problems, warnings } = m.checkConfig();
  const c = m.default;
  console.log('@@' + JSON.stringify({ problems, warnings, appEnv: c.appEnv, nodeEnv: process.env.NODE_ENV, files: c.envFiles,
    otp: { enabled: c.customer.otpEnabled, bypass: c.customer.otpBypass, provider: c.customer.otpProvider, required: c.customer.otpRequired, login: c.customer.loginOtpRequired },
    debug: c.debug, log: c.log, db: { host: c.db.host, name: c.db.name, user: c.db.user } }));`;

/** Run the config with exactly these variables. → { code, out, err, r } */
function run(vars, args = []) {
  const env = { ENV_FILES: 'none', LOG_FORMAT: 'pretty', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...vars };
  const p = spawnSync(process.execPath, ['--input-type=module', '-e', PROBE, '--', ...args], { cwd: ROOT, env, encoding: 'utf8', timeout: 30_000 });
  const line = (p.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  return { code: p.status, out: p.stdout, err: p.stderr, r: line ? JSON.parse(line.slice(2)) : null };
}

const server = (appEnv, over = {}) => ({
  APP_ENV: appEnv, NODE_ENV: 'production', APP_URL: 'https://cms.example.com',
  DATABASE_HOST: '127.0.0.1', DATABASE_NAME: appEnv === 'uat' ? 'trip_quickly_uat' : 'trip_quickly_live_db', DATABASE_USER: `tq_${appEnv}`, DATABASE_PASSWORD: 'p4ss-w0rd-long', DB_DIALECT: 'mysql',
  JWT_SECRET: SECRET, MFA_ENCRYPTION_KEY: SECRET, API_TOKEN_SALT: SECRET, API_SECRET: SECRET, CUSTOMER_OTP_SECRET: SECRET,
  OTP_ENABLED: 'true', OTP_BYPASS: 'false', DEBUG: 'false', LOG_LEVEL: 'info',
  ...over,
});
const dev = (over = {}) => ({ APP_ENV: 'development', NODE_ENV: 'development', DB_DIALECT: 'mysql', DATABASE_HOST: '127.0.0.1', DATABASE_NAME: 'trip_quickly', ...over });
const has = (r, re) => r.problems.some((p) => re.test(p));

describe('environment selection', () => {
  test('missing APP_ENV stops the start', () => {
    const { code, err } = run({ NODE_ENV: 'production' });
    assert.equal(code, 1);
    assert.match(err, /APP_ENV is not set/);
  });
  test('unknown APP_ENV stops the start', () => {
    const { code, err } = run({ APP_ENV: 'staging-2' });
    assert.equal(code, 1);
    assert.match(err, /Unknown environment/);
  });
  test('--env on the command line wins over APP_ENV', () => {
    const { r } = run(server('uat', { APP_ENV: 'production' }), ['--env=uat']);
    assert.equal(r.appEnv, 'uat');
  });
  test('NODE_ENV is set to development / production when empty', () => {
    assert.equal(run(dev({ NODE_ENV: '' })).r.nodeEnv, 'development');
    const s = server('uat'); delete s.NODE_ENV;
    assert.equal(run(s).r.nodeEnv, 'production');
  });
  test('UAT with NODE_ENV=development is refused', () => {
    assert.ok(has(run(server('uat', { NODE_ENV: 'development' })).r, /NODE_ENV must be "production"/));
  });
  test('Development with NODE_ENV=production is refused', () => {
    assert.ok(has(run(dev({ NODE_ENV: 'production' })).r, /NODE_ENV must be "development"/));
  });
  test('a valid UAT and a valid Production configuration pass', () => {
    assert.deepEqual(run(server('uat')).r.problems, []);
    assert.deepEqual(run(server('production')).r.problems, []);
  });
  test('UAT / Production missing secrets are refused', () => {
    const r = run(server('production', { JWT_SECRET: '', CUSTOMER_OTP_SECRET: '' })).r;
    assert.ok(has(r, /JWT_SECRET/));
    assert.ok(has(r, /CUSTOMER_OTP_SECRET/));
  });
});

describe('OTP per environment', () => {
  test('SMS code at sign-in: on in UAT and cannot be switched off; off by default elsewhere', () => {
    assert.equal(run(server('uat')).r.otp.login, true);
    assert.ok(has(run(server('uat', { CUSTOMER_LOGIN_OTP_REQUIRED: 'false' })).r, /CUSTOMER_LOGIN_OTP_REQUIRED must be true in UAT/));
    assert.equal(run(server('production')).r.otp.login, false);
    assert.equal(run(dev()).r.otp.login, false);
  });
  test('Development defaults: sending off, verification bypassed', () => {
    const { r } = run(dev());
    assert.deepEqual(r.problems, []);
    assert.equal(r.otp.enabled, false);
    assert.equal(r.otp.bypass, true);
    assert.equal(r.otp.provider, 'bypass');
  });
  test('Development can test real SMS (OTP_ENABLED=true, OTP_BYPASS=false)', () => {
    const { r } = run(dev({ OTP_ENABLED: 'true', OTP_BYPASS: 'false' }));
    assert.deepEqual(r.problems, []);
    assert.equal(r.otp.provider, 'msg91');
  });
  test('OTP_ENABLED=true together with OTP_BYPASS=true is refused', () => {
    assert.ok(has(run(dev({ OTP_ENABLED: 'true', OTP_BYPASS: 'true' })).r, /together/));
  });
  test('UAT defaults: OTP mandatory through MSG91', () => {
    const s = server('uat'); delete s.OTP_ENABLED; delete s.OTP_BYPASS;
    const { r } = run(s);
    assert.deepEqual(r.problems, []);
    assert.deepEqual([r.otp.enabled, r.otp.bypass, r.otp.provider, r.otp.required], [true, false, 'msg91', true]);
  });
  test('Production defaults: OTP mandatory through MSG91', () => {
    const s = server('production'); delete s.OTP_ENABLED; delete s.OTP_BYPASS;
    const { r } = run(s);
    assert.deepEqual([r.otp.enabled, r.otp.bypass, r.otp.provider, r.otp.required], [true, false, 'msg91', true]);
  });
  for (const e of ['uat', 'production']) {
    test(`${e}: OTP_BYPASS=true is refused`, () => assert.ok(has(run(server(e, { OTP_BYPASS: 'true' })).r, /OTP_BYPASS=true is only allowed in Development/)));
    test(`${e}: OTP_ENABLED=false is refused`, () => assert.ok(has(run(server(e, { OTP_ENABLED: 'false' })).r, /OTP_ENABLED must be true/)));
    test(`${e}: CUSTOMER_OTP_REQUIRED=false is refused`, () => assert.ok(has(run(server(e, { CUSTOMER_OTP_REQUIRED: 'false' })).r, /CUSTOMER_OTP_REQUIRED must be true/)));
    test(`${e}: the old "log" provider (printed codes) is refused`, () => assert.ok(has(run(server(e, { CUSTOMER_OTP_PROVIDER: 'log' })).r, /no longer used/)));
    test(`${e}: DEBUG=true and LOG_LEVEL=debug are refused`, () => {
      assert.ok(has(run(server(e, { DEBUG: 'true' })).r, /DEBUG=true is not allowed/));
      assert.ok(has(run(server(e, { LOG_LEVEL: 'debug' })).r, /LOG_LEVEL=debug is not allowed/));
    });
  }
  test('Development: the old CUSTOMER_OTP_PROVIDER=log becomes the bypass (no code printed)', () => {
    const { r } = run(dev({ CUSTOMER_OTP_PROVIDER: 'log' }));
    assert.deepEqual(r.problems, []);
    assert.equal(r.otp.provider, 'bypass');
  });
});

describe('http:// and https://', () => {
  test('UAT on http:// works: no secure cookie (a warning only)', () => {
    const { r } = run(server('uat', { APP_URL: 'http://dev.example.com' }));
    assert.deepEqual(r.problems, []);
    assert.ok(r.warnings.some((w) => /plain http/.test(w)));
  });
  test('UAT on http:// with COOKIE_SECURE=true is refused (sign-in would break)', () => {
    assert.ok(has(run(server('uat', { APP_URL: 'http://dev.example.com', COOKIE_SECURE: 'true' })).r, /COOKIE_SECURE=true but APP_URL is http/));
  });
  test('Production still needs https://', () => {
    assert.ok(has(run(server('production', { APP_URL: 'http://cms.example.com' })).r, /must start with https/));
  });
});

describe('database isolation', () => {
  test('DATABASE_* and DB_* names both work', () => {
    assert.equal(run(dev({ DATABASE_NAME: '', DB_NAME: 'tq_local' })).r.db.name, 'tq_local');
    assert.equal(run(dev({ DATABASE_NAME: 'tq_local2' })).r.db.name, 'tq_local2');
  });
  test('DATABASE_NAME and DB_NAME set to different values is refused', () => {
    assert.ok(has(run(dev({ DATABASE_NAME: 'a_db', DB_NAME: 'b_db' })).r, /both set and differ/));
  });
  test('Development refuses a remote database host', () => {
    assert.ok(has(run(dev({ DATABASE_HOST: 'db.prod.example.com' })).r, /Development must use a local database/));
    assert.deepEqual(run(dev({ DATABASE_HOST: 'db.dev.example.com', DEV_ALLOW_REMOTE_DATABASE: 'true' })).r.problems, []);
  });
  test('Development refuses a database named for UAT / Production', () => {
    assert.ok(has(run(dev({ DATABASE_NAME: 'trip_quickly_prod' })).r, /its name says UAT \/ Production/));
    assert.ok(has(run(dev({ DATABASE_NAME: 'trip_quickly_uat' })).r, /its name says UAT \/ Production/));
  });
  test('UAT refuses a Production-named database; Production refuses a UAT-named one', () => {
    assert.ok(has(run(server('uat', { DATABASE_NAME: 'trip_quickly_prod' })).r, /UAT must not use/));
    assert.ok(has(run(server('production', { DATABASE_NAME: 'trip_quickly_uat' })).r, /Production must not use/));
  });
  test('servers need their own database name, user and password, never root', () => {
    const r = run(server('production', { DATABASE_NAME: '', DATABASE_USER: 'root', DATABASE_PASSWORD: '' })).r;
    assert.ok(has(r, /DATABASE_NAME/));
    assert.ok(has(r, /DATABASE_PASSWORD/));
    assert.ok(has(r, /"root" user/));
  });
});

describe('settings files', () => {
  test('UAT and Production never read .env, .env.local or .env.development', () => {
    // Real files on this computer: only the environment's own file may be loaded.
    for (const e of ['uat', 'production']) {
      const p = spawnSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./app/config/env.js'); console.log('@@' + JSON.stringify(m.loadedFiles));", '--', `--env=${e}`],
        { cwd: ROOT, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, encoding: 'utf8' });
      const files = JSON.parse(p.stdout.split('\n').find((l) => l.startsWith('@@')).slice(2));
      for (const f of files) assert.ok(f === `.env.${e}` || f === `.env.${e}.local`, `${e} loaded ${f}`);
    }
  });
});
