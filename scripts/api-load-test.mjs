#!/usr/bin/env node
/**
 * API load & duplicate-protection check (Phase 6). Run it against your LOCAL or UAT server — never Production.
 *
 *   npm run loadtest -- --secret <API_SECRET>                      read load only (packages, hotels, availability)
 *   npm run loadtest -- --secret <API_SECRET> --checkout \
 *        --package-type group-package --package <id or slug> --date 2027-01-10
 *                                                                 + checkout with one Idempotency-Key sent N times at once
 *
 * Options
 *   --base <url>          server (default http://localhost:1337)   --version <v>  API version (default v1)
 *   --requests <n>        requests per read scenario (default 200)  --concurrency <n> at the same time (default 20)
 *   --hotel <id|slug>     also test /hotels/{id}/availability (dates: --check-in / --check-out, default +30 / +32 days)
 *   --checkout            creates ONE real test order (pay at office) — cancel it afterwards in the admin
 *   --allow-remote        needed for any server that is not localhost / 127.0.0.1 (e.g. UAT)
 * The API secret is read from --secret or the API_SECRET environment variable and is never printed.
 */
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const opt = (name, def = null) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def; };
const flag = (name) => args.includes(`--${name}`);

const base = String(opt('base', 'http://localhost:1337')).replace(/\/$/, '');
const version = opt('version', 'v1');
const secret = opt('secret', process.env.API_SECRET || '');
const total = Math.max(1, Number(opt('requests', 200)));
const conc = Math.max(1, Math.min(200, Number(opt('concurrency', 20))));
const host = (() => { try { return new URL(base).hostname; } catch { return ''; } })();
if (!host) { console.error('--base must be a URL, e.g. http://localhost:1337'); process.exit(2); }
if (!['localhost', '127.0.0.1', '::1'].includes(host) && !flag('allow-remote')) {
  console.error(`Refusing to load-test ${host}: add --allow-remote for a UAT server. Never run this against Production.`);
  process.exit(2);
}
const api = `${base}/api/${version}`;
const headers = (extra = {}) => ({ Accept: 'application/json', ...(secret ? { 'x-api-secret': secret } : {}), ...extra });

const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))] : 0);
async function scenario(name, path) {
  const times = []; const codes = {};
  let next = 0;
  const worker = async () => {
    while (next < total) {
      next += 1;
      const t0 = performance.now();
      let code = 'network';
      try { const r = await fetch(`${api}${path}`, { headers: headers() }); code = r.status; await r.arrayBuffer(); } catch { /* counted as network */ }
      times.push(performance.now() - t0);
      codes[code] = (codes[code] || 0) + 1;
    }
  };
  const t0 = performance.now();
  await Promise.all(Array.from({ length: conc }, worker));
  const secs = (performance.now() - t0) / 1000;
  times.sort((a, b) => a - b);
  const ok2xx = Object.entries(codes).filter(([c]) => /^2/.test(c)).reduce((n, [, v]) => n + v, 0);
  console.log(`${name.padEnd(34)} ${String(total).padStart(5)} req  ${(total / secs).toFixed(1).padStart(7)} req/s  p50 ${pct(times, 50).toFixed(0).padStart(5)} ms  p95 ${pct(times, 95).toFixed(0).padStart(5)} ms  max ${Math.max(...times).toFixed(0).padStart(5)} ms  ${JSON.stringify(codes)}`);
  return { name, ok: ok2xx, total, codes, p95: pct(times, 95) };
}

const day = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const results = [];
console.log(`Load test → ${api}  (${total} requests per scenario, ${conc} at a time)\n`);
results.push(await scenario('GET /store/packages', '/store/packages'));
results.push(await scenario('GET /hotels (search)', `/hotels?checkIn=${day(30)}&checkOut=${day(32)}`));
const hotel = opt('hotel');
if (hotel) results.push(await scenario(`GET /hotels/${hotel}/availability`, `/hotels/${encodeURIComponent(hotel)}/availability?checkIn=${opt('check-in', day(30))}&checkOut=${opt('check-out', day(32))}`));
results.push(await scenario('GET /customer/auth/config', '/customer/auth/config'));

let failed = results.some((r) => r.ok < r.total && !r.codes[429]);
if (results.some((r) => r.codes[429])) console.log('\nNote: 429 = the rate limit (RATE_LIMIT_MAX per window per IP) worked; lower --requests or raise the limit for a pure speed test.');

if (flag('checkout')) {
  const type = opt('package-type', 'group-package'); const pkg = opt('package'); const date = opt('date');
  if (!pkg || !date) { console.error('\n--checkout needs --package <id or slug> and --date YYYY-MM-DD'); process.exit(2); }
  console.log('\nDuplicate protection: one cart, one Idempotency-Key, sent 8 times at once …');
  const cartRes = await fetch(`${api}/store/cart`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: '{}' });
  const cartToken = cartRes.headers.get('cart-token');
  const p = await (await fetch(`${api}/store/packages/${type}/${encodeURIComponent(pkg)}`, { headers: headers() })).json();
  const add = await fetch(`${api}/store/cart/items`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json', 'Cart-Token': cartToken }), body: JSON.stringify({ type, id: p.data?.id, quantity: 1, travelDate: date }) });
  if (!add.ok) { console.error(`Could not add the package to the cart (${add.status}): ${(await add.text()).slice(0, 300)}`); process.exit(1); }
  const key = randomUUID();
  const body = JSON.stringify({ billing: { firstName: 'Load', lastName: 'Test', phone: '+91 90000 00000', email: '' }, paymentMethod: 'pay_at_office', customerNote: 'API load test — please cancel', acceptTerms: true });
  const send = () => fetch(`${api}/store/checkout`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json', 'Cart-Token': cartToken, 'Idempotency-Key': key }), body })
    .then(async (r) => ({ status: r.status, replay: r.headers.get('idempotent-replayed'), number: (await r.json().catch(() => ({})))?.data?.order?.number || null }));
  const burst = await Promise.all(Array.from({ length: 8 }, send));
  await new Promise((r) => setTimeout(r, 500));
  const retry = await send();
  const numbers = new Set([...burst, retry].map((x) => x.number).filter(Boolean));
  console.log('  answers:', burst.map((x) => x.status).join(' '), '| retry:', retry.status, retry.replay ? '(replayed)' : '');
  const good = numbers.size === 1 && burst.filter((x) => x.status === 201).length === 1 && retry.number === [...numbers][0];
  console.log(good ? `  OK — one order (${[...numbers][0]}); the others got 409 and the retry got the same order back.` : `  PROBLEM — orders: ${[...numbers].join(', ') || 'none'}`);
  if (numbers.size) console.log(`  Cancel the test order ${[...numbers].join(', ')} in the admin (WooCommerce → Orders).`);
  if (!good) failed = true;
}
console.log(failed ? '\nResult: some requests failed — see the status codes above.' : '\nResult: OK');
process.exit(failed ? 1 : 0);
