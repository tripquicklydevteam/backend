/** API documentation: every endpoint is in a group, has an example, and no secret or local address slips into the files. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENDPOINTS, POST_ALIASES } from '../app/plugins/api-endpoint-management/registry.js';
import { EXAMPLES } from '../app/plugins/api-endpoint-management/examples.js';
import * as docs from '../app/plugins/api-endpoint-management/docs.js';

const model = (audience) => docs.buildModel({ version: { id: 0, name: 'v1' }, switches: { stateFor: async () => new Map() }, baseUrl: 'https://cms.example.com', audience });
const requests = (items) => items.flatMap((x) => (x.item ? requests(x.item) : [x]));

test('endpoint ids are unique and every read has its POST address', () => {
  assert.equal(new Set(ENDPOINTS.map((e) => e.id)).size, ENDPOINTS.length);
  assert.deepEqual(ENDPOINTS.filter((e) => e.method === 'GET' && !POST_ALIASES[e.id]).map((e) => e.id), []);
});

test('every endpoint that answers JSON has an example; examples belong to real endpoints', () => {
  assert.deepEqual(ENDPOINTS.filter((e) => !e.response && e.produces !== 'application/pdf').map((e) => e.id), []);
  const ids = new Set(ENDPOINTS.map((e) => e.id));
  assert.deepEqual(Object.keys(EXAMPLES).filter((k) => !ids.has(k.split('#')[0])), []);
});

test('examples hold no secrets, local addresses or real email domains', () => {
  const s = JSON.stringify(EXAMPLES);
  assert.doesNotMatch(s, /localhost|127\.0\.0\.1|rzp_live_[A-Za-z0-9]{6}|"enc:|eyJ[\w-]{30,}/);
  for (const m of s.match(/[\w.+-]+@[\w.-]+\.\w+/g) || []) assert.match(m, /@example\.com$/, m);
});

for (const audience of ['full', 'frontend']) {
  test(`${audience} edition: nothing left out of the 12 groups; each group shows its own kind of example`, async () => {
    const m = await model(audience);
    assert.equal(m.groups.length, 12);
    const grouped = new Set(m.groups.flatMap((g) => g.endpoints.map((e) => e.id)));
    assert.equal(grouped.size, m.total);
    const entry = (key, plural) => m.groups.find((g) => g.key === key).endpoints.find((e) => e.id === 'content.find' && e.preset?.plural === plural).response.data[0];
    assert.equal(entry('group-package', 'group-packages').pricing.per, 'person');
    assert.equal(entry('homestay-villa', 'homestays-villas').pricing.per, 'night');
    const found = m.groups.find((g) => g.key === 'homestay-villa').endpoints.find((e) => e.id === 'hotels.search').response.data[0];
    assert.equal(found.propertyType, 'homestay-villa');
    const site = m.groups.find((g) => g.key === 'website').endpoints;
    assert.ok(site.find((e) => e.id === 'content.findOne').response.data.sections[0].__component.startsWith('website.'));
    assert.ok(site.find((e) => e.id === 'content.single').response.data.menu);
    // Postman: one request per group item, JSON bodies that parse
    const all = requests(docs.postmanCollection(m).item);
    assert.ok(all.length >= m.groups.reduce((n, g) => n + g.endpoints.length, 0));
    for (const r of all) if (r.request.body?.raw) assert.doesNotThrow(() => JSON.parse(r.request.body.raw), r.name);
  });
}

test('level filter: values, names and errors; destinations store names, the other trees numbers', async () => {
  const { taxonomyTree: T } = await import('../app/services/taxonomyTree.js');
  assert.equal(T.parseLevels(undefined), null);
  assert.equal(T.parseLevels(''), null);
  assert.deepEqual([...T.parseLevels(1)], [1]);
  assert.deepEqual([...T.parseLevels('1, 2')], [1, 2]);
  assert.deepEqual([...T.parseLevels(['2', 3])], [2, 3]);
  assert.deepEqual([...T.parseLevels('country')], [1]);
  for (const bad of ['0', '-1', '1.5', 'abc']) assert.throws(() => T.parseLevels(bad), { status: 400 });
  assert.deepEqual(['Country', 'Place', 2, '3'].map(T.levelOf), [1, 4, 2, 3]);
  const named = { attributes: { level: { type: 'enumeration' } } };
  assert.deepEqual(T.levelFilter(named, new Set([1, 3])), { level: { $in: ['Country', 'State'] } });
  assert.deepEqual(T.levelFilter(named, new Set([9])), { id: { $in: [0] } });
  assert.deepEqual(T.levelFilter({ attributes: { level: { type: 'integer' } } }, new Set([1])), { level: { $in: [1] } });
});

test('groups 1 – 4 have the level 1 requests, with examples of level 1 only', async () => {
  const m = await model('frontend');
  for (const key of ['group-package', 'personal-package', 'hotel', 'homestay-villa']) {
    const items = m.groups.find((g) => g.key === key).endpoints.filter((e) => e.preset?.level === 1);
    assert.equal(items.length, 3, key);
    for (const e of items) {
      const d = e.response.data;
      const rows = Array.isArray(d) ? d : [...d.categories, ...(d.destinations || d.locations)];
      assert.ok(rows.length && rows.every((r) => r.level === 1 || r.level === 'Country'), `${key}: ${e.title}`);
    }
  }
});

test('Postman: only the level 1 requests send a level; the normal filter lists stay complete', async () => {
  const all = requests(docs.postmanCollection(await model('frontend')).item).filter((r) => r.request.body?.raw);
  const withLevel = all.filter((r) => Object.hasOwn(JSON.parse(r.request.body.raw), 'level'));
  assert.equal(withLevel.length, 12);
  for (const r of withLevel) assert.match(r.name, /level 1/);
});
