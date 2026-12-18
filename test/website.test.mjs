// Website pages: the block catalogue, the imported template content, the views and the forms fit together.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.argv.push('--env=development');
const { BLOCKS, PARTS, LAYOUT_TYPE, BLOCK_BY_UID, uidOf, pageAssets } = await import('../app/plugins/website/blocks.js');
const { toContact } = await import('../app/plugins/website/enquiry.js');

const ROOT = path.join(import.meta.dirname, '..');
const json = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'app/plugins/website/content', f), 'utf8'));
const defs = new Map([...PARTS, ...BLOCKS].map((c) => [uidOf(c.name), c]));
const pages = json('pages.json');

/** Every key of the content is a field of its component; required fields are filled. */
function check(attributes, data, where) {
  for (const key of Object.keys(data)) if (key !== '__component') assert.ok(attributes.some((a) => a.name === key), `${where}.${key} is not a field`);
  for (const a of attributes) {
    const v = data[a.name];
    if (a.required) assert.ok(v !== undefined && v !== null && v !== '', `${where}.${a.name} is required`);
    if (a.type === 'component' && v && defs.has(a.component)) (a.repeatable ? v : [v]).forEach((x, i) => check(defs.get(a.component).attributes, x, `${where}.${a.name}[${i}]`));
    if (a.type === 'media' && v) [].concat(v).forEach((x) => assert.ok(fs.existsSync(path.join(ROOT, 'public/site/images', x.replace(/^img:/, ''))), `${where}.${a.name}: picture ${x} is missing`));
  }
}

test('every block has a view, and its stylesheets and scripts exist', () => {
  for (const b of BLOCKS) {
    assert.ok(fs.existsSync(path.join(ROOT, 'app/views/website/blocks', `${b.name}.ejs`)), `${b.name}.ejs`);
    const a = pageAssets([{ __component: uidOf(b.name) }]);
    for (const [dir, files] of [['css', a.css], ['js', a.js]]) for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, 'public/site', dir, f.endsWith(`.${dir}`) ? f : (fs.existsSync(path.join(ROOT, 'public/site', dir, `${f}.min.${dir}`)) ? `${f}.min.${dir}` : `${f}.${dir}`))), `${b.name}: ${dir}/${f}`);
  }
});

test('a component is listed after the components it uses', () => {
  const seen = new Set();
  for (const c of [...PARTS, ...BLOCKS]) {
    for (const a of c.attributes) if (a.type === 'component' && a.component.startsWith('website.')) assert.ok(seen.has(a.component), `${c.name}.${a.name} uses ${a.component} before it is created`);
    seen.add(uidOf(c.name));
  }
});

test('the content of the 15 template pages and of Header & Footer fits the fields', () => {
  assert.equal(pages.length, 15);
  assert.equal(new Set(pages.map((p) => p.slug)).size, 15);
  for (const p of pages) {
    assert.match(p.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(p.sections.length, p.slug);
    for (const s of p.sections) { assert.ok(BLOCK_BY_UID.has(s.__component), s.__component); check(defs.get(s.__component).attributes, s, `${p.slug} ${s.__component}`); }
  }
  check(LAYOUT_TYPE.attributes, json('layout.json'), 'layout');
});

test('no address of the old HTML files is left', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'public/site/js'))) if (!f.includes('.min.')) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'public/site/js', f), 'utf8'), /['"(]\.?\/?[a-z-]+\.html/, f);
  assert.doesNotMatch(JSON.stringify(pages), /\.html/);
});

test('website forms become a contact message', () => {
  assert.deepEqual(toContact({ form: 'callback', mobile: '9876543210', about: 'Spiti Valley', page: '/tour-detail' }), { name: 'Call back request', phone_no: '9876543210', website: '', source: 'Website /tour-detail', message: 'Call back request about: Spiti Valley' });
  const m = toContact({ type: 'tour', name: 'Asha Rao', phone: '9876543210', from: 'Kolkata', to: 'Goa', start: '2027-01-10', end: '2027-02-31', adults: '1', children: '2' });
  assert.equal(m.message, 'Tour enquiry\nStarting city: Kolkata\nGoing to: Goa\nStart date: 10 Jan 2027\nGuests: 1 adult, 2 children');
  assert.equal(toContact({ type: 'general', query: ' ' }).message, '', 'an empty general enquiry is refused by the required message');
  assert.equal(toContact({ page: 'https://evil.example' }).source, 'Website /');
  assert.equal(typeof toContact({ name: { a: 1 }, phone: [] }).name, 'string');
});
