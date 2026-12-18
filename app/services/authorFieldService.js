/**
 * Author field
 * ────────────
 * • Group Package, Personal Package and Hotel get an "Author" field (a relation to an admin user) once,
 *   if they do not have one yet. Existing entries get their creator as the author. An admin may remove
 *   or rename the field later in the Content-Type Builder — it is not added again.
 * • In the editor, a NEW entry starts with the signed-in user selected in every Author field (any content
 *   type: a single relation to admin users whose name contains "author"). It can still be changed.
 */
import registry from '../models/registry.js';
import hooks from './hooks.js';
import settingsService from './settingsService.js';
import { FK_RELATIONS, USER_TARGET, columnName } from './fieldTypes.js';

export const AUTHOR_FIELD = 'author';
export const AUTHOR_TYPES = ['group-package', 'personal-package', 'hotel-property', 'homestay-villa'];
const DONE_KEY = 'content.authorFieldAdded'; // uids handled once

/** Is this attribute an "Author" dropdown (one admin user)? */
export const isAuthorField = (name, attr) => Boolean(attr && attr.type === 'relation' && attr.target === USER_TARGET && FK_RELATIONS.has(attr.relation) && /author/i.test(name));

/** Values a new entry starts with: { author: { id, firstname, lastname, username, email } } for every Author field. */
export function newEntryDefaults(schema, user) {
  if (!user || !schema?.attributes) return {};
  const me = { id: user.id, firstname: user.firstname || null, lastname: user.lastname || null, username: user.username || null, email: user.email || null };
  return Object.fromEntries(Object.entries(schema.attributes).filter(([name, attr]) => isAuthorField(name, attr)).map(([name]) => [name, me]));
}

/** Add the Author field to the package and hotel types once (and fill it with each entry's creator). */
export async function ensureAuthorFields({ log = true } = {}) {
  const { default: contentTypeService } = await import('./contentTypeService.js');
  const done = new Set((await settingsService.get(DONE_KEY)) || []);
  const added = [];
  for (const uid of AUTHOR_TYPES) {
    if (done.has(uid) || !registry.has(uid)) continue;
    const schema = registry.getSchema(uid);
    if (!Object.entries(schema.attributes).some(([n, a]) => isAuthorField(n, a)) && !schema.attributes[AUTHOR_FIELD]) {
      const attr = { type: 'relation', relation: 'manyToOne', target: USER_TARGET, description: 'Who writes / manages this entry. New entries start with you; you can choose someone else.' };
      const attributes = [...Object.entries(schema.attributes).map(([name, a]) => ({ name, ...a })), { name: AUTHOR_FIELD, ...attr }];
      // Who created each entry (read before the type changes).
      let creators = [];
      try { creators = (await registry.getModel(uid).findAll({ attributes: ['id', 'createdById'], paranoid: false })).filter((r) => r.createdById).map((r) => [r.id, r.createdById]); } catch { creators = []; }
      await contentTypeService.update(uid, { displayName: schema.displayName, description: schema.description, icon: schema.icon, draftAndPublish: schema.draftAndPublish, attributes });
      // Existing entries: their creator becomes the author.
      try {
        const model = registry.getModel(uid);
        const col = columnName(AUTHOR_FIELD, attr);
        for (const [id, by] of creators) await model.update({ [col]: by }, { where: { id }, paranoid: false, hooks: false, silent: true });
      } catch (err) { console.error(`[author] could not fill authors of ${uid}:`, err.message); }
      added.push(uid);
    }
    done.add(uid);
  }
  await settingsService.set(DONE_KEY, [...done]);
  if (added.length && log) console.log(`[author] Author field added to ${added.join(', ')}`);
  return added;
}

/** Runs after the plugins' own system.ready work (the Hotel type is created there). */
export function registerAuthorField() {
  hooks.register('system.ready', async () => {
    try { await ensureAuthorFields(); } catch (err) { console.error('[author] setup failed:', err.details ? JSON.stringify(err.details) : err.message); }
  }, { priority: 50, plugin: 'core' });
}

export default { isAuthorField, newEntryDefaults, ensureAuthorFields, registerAuthorField };
