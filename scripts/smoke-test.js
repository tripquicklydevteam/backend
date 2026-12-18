/**
 * End-to-end smoke test against a running server.
 *   npm run smoke                       (uses APP_URL / API_SECRET from .env)
 *   API_TOKEN=tq_xxx npm run smoke      (also tests a scoped API token)
 */
import '../app/config/env.js'; // Development / UAT / Production (--env=uat)

const BASE = (process.env.APP_URL || 'http://localhost:1337').replace(/\/$/, '');
const SECRET = process.env.API_SECRET || '';
const TOKEN = process.env.API_TOKEN || '';
let failures = 0;

async function call(path, { headers = {}, method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json, headers: res.headers };
}

function check(name, cond, extra = '') {
  console.log(`${cond ? '  ✔' : '  ✖'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures += 1;
}

const auth = SECRET ? { 'x-api-secret': SECRET } : {};

console.log(`\nTrip Quickly CMS smoke test → ${BASE}\n`);

const health = await call('/health');
check('GET /health', health.status === 200, health.json?.status);

const versions = await call('/api');
check('GET /api lists versions', versions.status === 200 && Array.isArray(versions.json?.data), (versions.json?.data || []).map((v) => v.name).join(', '));

if (SECRET) {
  const denied = await call('/api/v1/pages');
  check('Anonymous request is rejected when API_SECRET is set', denied.status === 401);
}

const info = await call('/api/v1', { headers: auth });
check('GET /api/v1 version info', info.status === 200, `${info.json?.data?.contentTypes?.length ?? 0} content types exposed`);

const pages = await call('/api/v1/pages?sort=title:asc&pagination[pageSize]=5', { headers: auth });
check('GET /api/v1/pages', pages.status === 200 && Array.isArray(pages.json?.data), `${pages.json?.meta?.pagination?.total ?? 0} published`);

const home = await call('/api/v1/pages/home', { headers: auth });
check('GET /api/v1/pages/home (lookup by slug)', home.status === 200 || home.status === 404, home.json?.data?.title || 'not found');

const filtered = await call('/api/v1/blogs?filters[title][$contains]=Monsoon&populate=*', { headers: auth });
check('GET /api/v1/blogs with filters + populate', filtered.status === 200, `${filtered.json?.data?.length ?? 0} match(es)`);

const latest = await call('/api/latest/blogs', { headers: auth });
check('GET /api/latest alias', latest.status === 200, latest.headers.get('x-api-version') || '');

const badVersion = await call('/api/v99/pages', { headers: auth });
check('Unknown version → 404', badVersion.status === 404);

const badFilter = await call('/api/v1/pages?filters[nope][$eq]=1', { headers: auth });
check('Unknown filter field → 400', badFilter.status === 400);

const write = await call('/api/v1/pages', { method: 'POST', headers: auth, body: { data: { title: 'Should fail' } } });
check('Write with read-only credentials → 403', write.status === 403);

if (TOKEN) {
  const t = await call('/api/v1/pages?status=all', { headers: { Authorization: `Bearer ${TOKEN}` } });
  check('API token request', [200, 403].includes(t.status), `status ${t.status}`);
}

console.log(failures ? `\n${failures} check(s) failed.\n` : '\nAll checks passed.\n');
process.exit(failures ? 1 : 0);
