/**
 * Show which environment the CMS would start in and whether its settings are ready.
 * Never prints secrets — only whether they are set.
 *   npm run env:check            (environment from APP_ENV / .env)
 *   npm run env:check:uat        (node scripts/env-check.js --env=uat)
 *   npm run env:check:prod
 * Exits with code 1 when the server would refuse to start.
 */
import config, { checkConfig } from '../app/config/index.js';

const e = config.envInfo;
const set = (v) => (v ? 'set' : 'NOT SET');
const db = config.db.dialect === 'sqlite' ? `sqlite ${config.db.storage}` : `${config.db.dialect} ${config.db.name} @ ${config.db.host}${config.db.port ? `:${config.db.port}` : ''}`;
const mail = !config.mail.host
  ? 'SMTP not configured — mails are printed in the console'
  : config.isProd
    ? `SMTP ${config.mail.host} — sent to real recipients`
    : `SMTP ${config.mail.host} — allow-list: ${config.mail.allowList.join(', ') || 'none'}; others → ${config.mail.redirectTo || 'logged only'}`;

const rows = [
  ['Environment', `${e.label} (${config.appEnv})  NODE_ENV=${process.env.NODE_ENV}`],
  ['Settings files', config.envFiles.join(', ') || 'none — environment variables only'],
  ['App URL', `${config.appUrl}  (port ${config.port})`],
  ['Database', db],
  ['Hardened', config.hardened ? (config.https ? 'yes — secure cookies, HSTS, no stack traces' : `yes — no stack traces; plain http:// so no secure cookies / HSTS (secure cookie: ${config.auth.cookieSecure ? 'on' : 'off'})`) : 'no (Development)'],
  ['Mail', `${mail}${config.mail.subjectPrefix ? `  subject prefix "${config.mail.subjectPrefix.trim()}"` : ''}`],
  ['Payments', config.payments.allowLiveKeys ? 'live Razorpay keys allowed' : 'test Razorpay keys only (live keys refused)'],
  ['Background jobs', config.jobsEnabled ? 'on' : 'off (JOBS_ENABLED=false)'],
  ['Search engines', config.noIndex ? 'blocked (noindex + robots.txt)' : 'allowed'],
  ['Secrets', `JWT ${set(process.env.JWT_SECRET)} · MFA key ${set(process.env.MFA_ENCRYPTION_KEY)} · API token salt ${set(process.env.API_TOKEN_SALT)} · API secret ${set(config.security.apiSecret)}`],
];
const w = Math.max(...rows.map(([k]) => k.length));
console.log(`\n  Trip Quickly CMS — environment check\n`);
for (const [k, v] of rows) console.log(`  ${k.padEnd(w)}  ${v}`);

const { problems, warnings } = checkConfig();
if (warnings.length) {
  console.log('\n  Warnings:');
  for (const x of warnings) console.log(`   ! ${x}`);
}
if (problems.length) {
  console.log(`\n  ${e.label} will NOT start until these are fixed:`);
  for (const x of problems) console.log(`   ✗ ${x}`);
  console.log('');
  process.exit(1);
}
console.log(`\n  ✓ ${e.label} settings are OK.\n`);
