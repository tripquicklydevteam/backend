/**
 * Creates what the website needs and is missing — never changes what exists:
 *   components  website.* (blocks.js)
 *   Page        field "Sections" (page builder with those blocks)
 *   Header & Footer  single type + its entry (content/layout.json)
 *   pages       one Page per HTML template (content/pages.json), pictures in the Media Library folder "Website"
 *
 * Runs on every start, after a demo import, and with `npm run website:install`. Every page is filled in once only:
 * what an editor changes, empties or deletes later stays that way (the admin screen can bring a page back).
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import config from '../../config/index.js';
import registry from '../../models/registry.js';
import contentTypeService from '../../services/contentTypeService.js';
import entryService from '../../services/entryService.js';
import mediaService from '../../services/mediaService.js';
import settingsService from '../../services/settingsService.js';
import requestContext from '../../services/requestContext.js';
import { Media, MediaFolder } from '../../models/index.js';
import { pageOn } from './visibility.js';
import { BLOCKS, PARTS, LAYOUT_TYPE, uidOf } from './blocks.js';
import { LAYOUT_UID, PAGE_UID } from './site.js';

const CONTENT = path.join(import.meta.dirname, 'content');
const IMAGES = path.join(config.root, 'public', 'site', 'images');
const FOLDER = 'Website';
const KEYS = { zone: 'website.sectionsField', pages: 'website.pagesInstalled', images: 'website.images' };
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const META = { source: 'website-install' };

const read = (file) => JSON.parse(fs.readFileSync(path.join(CONTENT, file), 'utf8'));
export const templatePages = () => read('pages.json');

const isEmpty = (sections) => !Array.isArray(sections) || !sections.length;
const listOf = (attributes) => Object.entries(attributes).map(([name, a]) => ({ name, ...a }));

/** Pictures of the templates → Media Library (each file once; reused as long as it is in the library). */
function imageImporter() {
  let known = null;
  let folderId = null;
  let changed = false;

  async function folder() {
    if (!folderId) folderId = ((await MediaFolder.findOne({ where: { name: FOLDER, parentId: null } })) || (await mediaService.createFolder({ name: FOLDER }))).id;
    return folderId;
  }
  async function idOf(file) {
    known ||= { ...((await settingsService.get(KEYS.images)) || {}) };
    if (known[file] && (await Media.count({ where: { id: known[file], name: path.basename(file) } }))) return known[file];
    const from = path.join(IMAGES, file);
    const ext = path.extname(file).toLowerCase();
    const now = new Date();
    const dir = path.join(config.uploads.dir, String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'));
    fs.mkdirSync(dir, { recursive: true });
    // always a new name: an existing file may belong to another library entry or be open in another program
    const filename = `website-${file.slice(0, -ext.length).replace(/[\\/]/g, '-').replace(/[^a-z0-9-]/gi, '')}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    const to = path.join(dir, filename);
    fs.copyFileSync(from, to);
    const media = await mediaService.processUpload({ originalname: path.basename(file), filename, path: to, mimetype: MIME[ext], size: fs.statSync(to).size }, { folderId: await folder() });
    known[file] = media.id;
    changed = true;
    return media.id;
  }
  /** Copy of the content with every "img:<file>" replaced by its media id. */
  async function resolve(value) {
    if (typeof value === 'string') return value.startsWith('img:') ? idOf(value.slice(4)) : value;
    if (Array.isArray(value)) { const out = []; for (const v of value) out.push(await resolve(v)); return out; }
    if (value && typeof value === 'object') { const out = {}; for (const [k, v] of Object.entries(value)) out[k] = await resolve(v); return out; }
    return value;
  }
  return { resolve, save: async () => { if (changed) await settingsService.set(KEYS.images, known); } };
}

async function installSchema(log) {
  for (const c of [...PARTS, ...BLOCKS]) {
    if (registry.getComponent(uidOf(c.name))) continue;
    const { site, ...def } = c;
    await contentTypeService.createComponent(def);
    log(`component ${uidOf(c.name)}`);
  }

  // Page → Sections. New blocks of a later version are added to the field once; unticking one afterwards is respected.
  const page = registry.getSchema(PAGE_UID);
  if (page) {
    const all = BLOCKS.map((b) => uidOf(b.name)).filter((uid) => registry.getComponent(uid));
    const offered = (await settingsService.get(KEYS.zone)) || [];
    const attributes = listOf(page.attributes);
    const zone = attributes.find((a) => a.name === 'sections');
    const add = all.filter((uid) => !offered.includes(uid) && !zone?.components?.includes(uid));
    if (!zone) {
      if (!offered.length) {
        const field = { name: 'sections', type: 'dynamiczone', components: all, description: 'Blocks of the website page, from top to bottom. Without blocks the page shows its title and content.' };
        const at = attributes.findIndex((a) => a.name === 'content');
        attributes.splice(at < 0 ? attributes.length : at + 1, 0, field);
        await contentTypeService.update(PAGE_UID, { ...page, attributes });
        log('Page: field "sections"');
      }
    } else if (zone.type === 'dynamiczone' && add.length) {
      zone.components = [...zone.components, ...add];
      await contentTypeService.update(PAGE_UID, { ...page, attributes });
      log(`Page: ${add.length} new block(s)`);
    }
    if (all.some((uid) => !offered.includes(uid))) await settingsService.set(KEYS.zone, [...new Set([...offered, ...all])]);
  }

  if (!registry.has(LAYOUT_UID)) {
    const schema = await contentTypeService.create(LAYOUT_TYPE);
    const { grantDefaultContentPermissions } = await import('../../seeders/permissions.js');
    await grantDefaultContentPermissions(registry.getSchema(schema.uid), { includeAuthenticated: true });
    log(`single type ${LAYOUT_TYPE.displayName}`);
  }
}

async function installLayout(images, log) {
  if (!registry.has(LAYOUT_UID) || (await entryService.singleRow(LAYOUT_UID))) return;
  await entryService.create(LAYOUT_UID, await images.resolve(read('layout.json')), { meta: META });
  log(LAYOUT_TYPE.displayName);
}

/** @param {string[]|null} again slugs to fill in again although that was done before (null = only new ones) */
async function installPages(images, log, again) {
  if (registry.getSchema(PAGE_UID)?.attributes.sections?.type !== 'dynamiczone') return;
  const done = new Set((await settingsService.get(KEYS.pages)) || []);
  const Page = registry.getModel(PAGE_UID);
  for (const tpl of templatePages()) {
    if (done.has(tpl.slug) && !again?.includes(tpl.slug)) continue;
    const row = await Page.findOne({ where: { slug: tpl.slug }, paranoid: false });
    if (row?.deletedAt) { if (again) log(`page /${tpl.slug} is in the Trash — restore it there`); continue; }
    if (row && !isEmpty(row.sections)) { done.add(tpl.slug); continue; }
    const sections = await images.resolve(tpl.sections);
    if (row) await entryService.update(PAGE_UID, row.id, { sections, ...(row.seo ? {} : { seo: tpl.seo }) }, { meta: META });
    else await entryService.create(PAGE_UID, { title: tpl.title, slug: tpl.slug, seo: tpl.seo, sections }, { publish: true, meta: META });
    done.add(tpl.slug);
    await settingsService.set(KEYS.pages, [...done]);
    log(`page /${tpl.slug}${row ? ' (blocks added to the existing page)' : ''}`);
  }
  await settingsService.set(KEYS.pages, [...done]);
}

let running = null;
/**
 * @param {{ again?: string[]|null, log?: (line: string) => void }} o
 * @returns {Promise<string[]>} what was created
 */
export function installWebsite({ again = null, log = (l) => console.log(`[website] created ${l}`) } = {}) {
  const run = () => requestContext.run({ source: 'seed' }, async () => {
    const made = [];
    const note = (l) => { made.push(l); log(l); };
    const images = imageImporter();
    try {
      await installSchema(note);
      await installLayout(images, note);
      await installPages(images, note, again);
    } finally { await images.save(); }
    return made;
  });
  running = (running || Promise.resolve()).catch(() => {}).then(run); // one at a time
  return running;
}

/** Every page with its state, for the admin screen: the pages of the templates, then the other ones. */
export async function pageStates() {
  const Page = registry.getModel(PAGE_UID);
  const rows = Page ? await Page.findAll({ paranoid: false }) : [];
  const templates = templatePages();
  const others = rows.filter((r) => !r.deletedAt && !templates.some((t) => t.slug === r.slug)).map((r) => ({ slug: r.slug, title: r.title, other: true }));
  return Promise.all([...templates, ...others].map(async (tpl) => {
    const row = rows.find((r) => r.slug === tpl.slug);
    const state = !row ? 'missing' : row.deletedAt ? 'trash' : row.status !== 'published' ? 'draft' : isEmpty(row.sections) && !tpl.other ? 'empty' : 'live';
    return { slug: tpl.slug, title: row?.title || tpl.title, id: row && !row.deletedAt ? row.id : null, state, on: row ? await pageOn(row.id) : true, blocks: (row?.sections || []).length };
  }));
}
