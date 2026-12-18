/**
 * Claim a database for an environment (rewrite its environment stamp).
 * Use only when a database was copied on purpose, e.g. Production data restored into the UAT database:
 *   npm run db:claim -- --env=uat
 * Claiming a database for Production also needs --yes.
 */
import config from '../app/config/index.js';
import sequelize, { connectDatabase } from '../app/config/database.js';
import { readStamp, writeStamp } from '../app/services/dbEnvGuard.js';

const yes = process.argv.includes('--yes');
try {
  await connectDatabase();
  const before = await readStamp(sequelize, config.db.tablePrefix);
  console.log(`Database ${config.db.name || config.db.storage} @ ${config.db.host} — marked as: ${before || '(not marked yet)'}`);
  if (before === config.appEnv) {
    console.log(`Already the ${config.envInfo.label} database. Nothing to do.`);
  } else if (config.isProd && !yes) {
    console.error('Claiming a database for Production needs --yes (npm run db:claim -- --env=production --yes).');
    process.exitCode = 1;
  } else {
    await writeStamp(sequelize, config.db.tablePrefix, config.appEnv);
    console.log(`Marked as the ${config.envInfo.label} database. The app can start now.`);
  }
} catch (err) {
  console.error(`[db:claim] ${err.message}`);
  process.exitCode = 1;
} finally {
  await sequelize.close().catch(() => {});
}
