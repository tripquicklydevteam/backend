/** npm run website:install — creates the website blocks, pages and Header & Footer that are missing (changes nothing that exists). */
import { boot } from '../app/services/kernel.js';
import hooks from '../app/services/hooks.js';
import sequelize from '../app/config/database.js';
import { runSeed } from '../app/seeders/index.js';
import { installWebsite, pageStates } from '../app/plugins/website/install.js';

try {
  const { plugins } = await boot({ quiet: true });
  await runSeed(); // built-in types (Page)
  await hooks.run('system.ready', { plugins }); // includes this install when the plugin is on
  await installWebsite();
  console.table((await pageStates()).map(({ slug, title, state, blocks }) => ({ address: `/${slug}`, title, state, blocks })));
  await sequelize.close();
  process.exit(0);
} catch (err) {
  console.error('[website]', err);
  process.exit(1);
}
