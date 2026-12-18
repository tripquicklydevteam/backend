/**
 * Which website pages visitors can open. Changed by the Super Admin only (admin: Dashboard and Website pages).
 *   website.enabled        false = the whole website is off (every page answers "not found", forms are closed)
 *   website.disabledPages  [{ id, slug }] single pages that are off. Found by id, so a new slug does not switch a page on.
 * The entries themselves, their status and the REST API are not changed.
 */
import registry from '../../models/registry.js';
import settingsService from '../../services/settingsService.js';

const KEYS = { site: 'website.enabled', pages: 'website.disabledPages' };
const PAGE = 'page';

export const siteOn = async () => (await settingsService.get(KEYS.site)) !== false;
export const setSite = (on) => settingsService.set(KEYS.site, Boolean(on));

const list = async () => (await settingsService.get(KEYS.pages)) || [];
export const pageOn = async (id) => !(await list()).some((p) => p.id === Number(id));

let queue = Promise.resolve();
const change = (fn) => { const run = queue.then(async () => settingsService.set(KEYS.pages, await fn(await list()))); queue = run.catch(() => {}); return run; };

export const setPage = (row, on) => change((off) => [...off.filter((p) => p.id !== row.id), ...(on ? [] : [{ id: row.id, slug: row.slug }])]);

const pagesNow = () => registry.getModel(PAGE)?.findAll({ attributes: ['id', 'slug', 'title', 'status'], order: [['id', 'ASC']] }) || [];

/** Current addresses of the pages that are off, e.g. Set { "/gallery" } — their menu links are left out. */
export async function disabledPaths() {
  const off = new Set((await list()).map((p) => p.id));
  if (!off.size) return new Set();
  return new Set((await pagesNow()).filter((r) => off.has(r.id)).map((r) => `/${r.slug}`));
}

/** After a demo import the pages have other ids: the same addresses stay off. */
export const remap = () => change(async (off) => {
  const slugs = new Set(off.map((p) => p.slug));
  return (await pagesNow()).filter((r) => slugs.has(r.slug)).map((r) => ({ id: r.id, slug: r.slug }));
});

/** Numbers for the dashboard: published pages, and how many of them are on. */
export async function summary() {
  const off = new Set((await list()).map((p) => p.id));
  const rows = (await pagesNow()).filter((r) => r.status === 'published');
  return { on: await siteOn(), total: rows.length, shown: rows.filter((r) => !off.has(r.id)).length };
}
