/**
 * PM2 process file — one process per environment on a server.
 *   pm2 start ecosystem.config.cjs --only tq-uat
 *   pm2 start ecosystem.config.cjs --only tq-prod
 * Each reads its own .env.uat / .env.production (see docs/ENVIRONMENTS.md and docs/DEPLOY-UAT.md).
 * Logs: logs/pm2-<name>-out.log and -error.log (pm2 logs tq-uat). Updates: ./deploy/deploy-uat.sh
 */
const path = require('node:path');

const common = (name) => ({
  cwd: __dirname,
  script: 'app.js',
  exec_mode: 'fork', // one process per server: background jobs and the plugins' timers run once
  instances: 1,
  autorestart: true,
  kill_timeout: 15000, // the app closes the server and the database on SIGINT / SIGTERM
  restart_delay: 3000,
  max_restarts: 20,
  time: true,
  merge_logs: true,
  out_file: path.join(__dirname, 'logs', `pm2-${name}-out.log`),
  error_file: path.join(__dirname, 'logs', `pm2-${name}-error.log`),
});
module.exports = {
  apps: [
    {
      ...common('tq-uat'),
      name: 'tq-uat',
      args: '--env=uat',
      env: { APP_ENV: 'uat', NODE_ENV: 'production' },
      max_memory_restart: '512M',
    },
    {
      ...common('tq-prod'),
      name: 'tq-prod',
      args: '--env=production',
      env: { APP_ENV: 'production', NODE_ENV: 'production' },
      max_memory_restart: '1G',
    },
  ],
};
