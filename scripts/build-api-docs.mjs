/**
 * Writes the API documentation files into docs/ from the live endpoint registry (the same generator as
 * API Endpoint Management → Documentation & Postman), every endpoint switched on, no response-field limits:
 *   docs/API.md, docs/API.docx, docs/openapi.json,
 *   docs/TripQuickly-API.postman_collection.json, docs/TripQuickly.postman_environment.json
 * and the frontend edition (only what the website / app calls): docs/API-Frontend.md / .docx, docs/openapi-frontend.json,
 *   docs/TripQuickly-Frontend-API.postman_collection.json, docs/TripQuickly-Frontend.postman_environment.json
 * Both are organised in the 12 groups of groups.js (Group Package … Others).
 *
 *   npm run docs:api                                   (version v1, base http://localhost:1337)
 *   npm run docs:api -- --version=v1 --url=https://cms.tripquickly.com
 *
 * Needs no database. The downloads in the admin follow that server's switches and response fields — use those for
 * a specific version; these files are the full reference kept with the code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const D = await import('../app/plugins/api-endpoint-management/docs.js');

const version = { id: 0, name: arg('version') || 'v1' };
const baseUrl = (arg('url') || process.env.API_DOCS_URL || 'http://localhost:1337').replace(/\/$/, '');
const out = path.join(root, 'docs');
fs.mkdirSync(out, { recursive: true });
const write = (name, data) => { fs.writeFileSync(path.join(out, name), data); console.log(`  docs/${name}`); };
// Two editions, both organised in the 12 groups (groups.js): every API, and only what the website / app calls.
for (const [audience, files] of [
  ['full', { md: 'API.md', docx: 'API.docx', openapi: 'openapi.json', pm: 'TripQuickly-API.postman_collection.json', env: 'TripQuickly.postman_environment.json' }],
  ['frontend', { md: 'API-Frontend.md', docx: 'API-Frontend.docx', openapi: 'openapi-frontend.json', pm: 'TripQuickly-Frontend-API.postman_collection.json', env: 'TripQuickly-Frontend.postman_environment.json' }],
]) {
  const m = await D.buildModel({ version, switches: { stateFor: async () => new Map() }, baseUrl, audience });
  console.log(`[docs] ${audience === 'full' ? 'All APIs' : 'Frontend edition'} ${m.version} — ${m.total} endpoints in ${m.groups.length} groups, base ${baseUrl}/api/${m.version}`);
  write(files.md, D.markdown(m));
  write(files.docx, D.docx(m));
  write(files.openapi, `${JSON.stringify(D.openApi(m), null, 2)}\n`);
  write(files.pm, `${JSON.stringify(D.postmanCollection(m), null, 2)}\n`);
  write(files.env, `${JSON.stringify(D.postmanEnvironment(m), null, 2)}\n`);
}
process.exit(0);
