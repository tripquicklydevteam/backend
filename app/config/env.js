/**
 * Environments: Development · UAT · Production
 * ────────────────────────────────────────────
 * Which one runs (first match wins):
 *   1. the command line:  node app.js --env=uat        (npm run start:uat)
 *   2. APP_ENV=uat        (environment variable, e.g. set by PM2 / Docker / the host, or a line in .env)
 *   3. APP_ENV written in .env.local / .env (your own computer)
 * There is no guess from NODE_ENV: without one of these the app refuses to start (it could pick the wrong database).
 * Aliases: dev, local → development · uat, staging, test, qa → uat · prod, live → production.
 *
 * Settings files, read in this order (a value already set is never overwritten, so the
 * real environment and the more specific file win):
 *   Development:        .env.development.local → .env.development → .env.local → .env
 *   UAT / Production:   .env.<env>.local → .env.<env>          (never .env / .env.local / .env.development,
 *                       so values from a developer's computer can never reach a server)
 * ENV_FILES=none reads no file at all (settings come only from the process environment: PM2, aaPanel, tests).
 * NODE_ENV must be "development" for Development and "production" for UAT and Production; it is set to that
 * when empty, and a different value stops the start (see checkConfig).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const ENVIRONMENTS = {
  development: { key: 'development', label: 'Development', short: 'DEV', color: '#2563eb', description: 'Your computer — sample data, emails printed to the console, test payments.' },
  uat: { key: 'uat', label: 'UAT', short: 'UAT', color: '#d97706', description: 'User acceptance testing — runs like Production with test payments and safe emails.' },
  production: { key: 'production', label: 'Production', short: 'PROD', color: '#16a34a', description: 'The live system for customers.' },
};
const ALIASES = { dev: 'development', develop: 'development', local: 'development', development: 'development', uat: 'uat', staging: 'uat', stage: 'uat', test: 'uat', qa: 'uat', prod: 'production', live: 'production', production: 'production' };

/** Normalise a name (dev / staging / prod…) → development | uat | production, or null. */
export const normaliseEnv = (v) => ALIASES[String(v || '').trim().toLowerCase()] || null;

function fromArgv(argv = process.argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--env=')) return a.slice(6);
    if ((a === '--env' || a === '-e') && argv[i + 1]) return argv[i + 1];
  }
  return null;
}

/** APP_ENV written in .env / .env.local (when nothing else chose the environment). */
function fromBaseFiles() {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) continue;
    const v = dotenv.parse(fs.readFileSync(file)).APP_ENV;
    if (v) return v;
  }
  return null;
}

const filesOff = String(process.env.ENV_FILES || '').toLowerCase() === 'none';
const asked = fromArgv() || process.env.APP_ENV || (filesOff ? null : fromBaseFiles()) || null;
const appEnv = normaliseEnv(asked);
if (!appEnv) {
  console.error(asked
    ? `[env] Unknown environment "${asked}". Use development, uat or production.`
    : '[env] APP_ENV is not set. Start with npm run dev / npm run start:uat / npm run start:prod, or set APP_ENV=development|uat|production.');
  process.exit(1);
}

export const loadedFiles = [];
const FILES = appEnv === 'development'
  ? ['.env.development.local', '.env.development', '.env.local', '.env']
  : [`.env.${appEnv}.local`, `.env.${appEnv}`]; // servers: only their own file
for (const name of filesOff ? [] : FILES) {
  const file = path.join(ROOT, name);
  if (!fs.existsSync(file)) continue;
  dotenv.config({ path: file, override: false, quiet: true });
  loadedFiles.push(name);
}
process.env.APP_ENV = appEnv; // the chosen environment wins over an APP_ENV line inside a file
if (!process.env.NODE_ENV) process.env.NODE_ENV = appEnv === 'development' ? 'development' : 'production';

export { appEnv };
export const envInfo = ENVIRONMENTS[appEnv];
export default { appEnv, envInfo, loadedFiles, ENVIRONMENTS, normaliseEnv };
