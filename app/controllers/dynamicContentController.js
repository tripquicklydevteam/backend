/** Content Manager: list / edit entries of any dynamic content type in the admin panel. */
import { Op } from 'sequelize';
import config from '../config/index.js';
import { likeOp } from '../config/database.js';
import registry from '../models/registry.js';
import { User } from '../models/index.js';
import entryService, { displayField } from '../services/entryService.js';
import permissionService from '../services/permissionService.js';
import hooks from '../services/hooks.js';
import { USER_TARGET } from '../services/fieldTypes.js';
import { newEntryDefaults } from '../services/authorFieldService.js';
import { ICONS, EMOJI } from '../services/iconSet.js';
import trashService from '../services/trashService.js';
import listFilterService from '../services/listFilterService.js';

export const PAGE_SIZES = [10, 20, 50, 100];

/** Query string with nested filter rows: { f: [{ field, op, value }] } → f[0][field]=… */
function toQueryString(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      v.forEach((row, i) => Object.entries(row).forEach(([rk, rv]) => { if (rv !== undefined && rv !== '') sp.append(`${k}[${i}][${rk}]`, String(rv)); }));
    } else sp.append(k, String(v));
  }
  return sp.toString();
}
import { forbidden, notFound, badRequest } from '../services/errors.js';
import contentTypeService from '../services/contentTypeService.js';

const wantsJson = (req) => req.get('x-requested-with') === 'fetch' || req.is('application/json');
const entryLabel = (schema, row) => {
  const f = displayField(schema);
  const v = f && (typeof row.get === 'function' ? row.get(f) : row[f]);
  return v ? `“${String(v).slice(0, 80)}”` : `${schema.displayName} #${row.id}`;
};

const LISTABLE = new Set(['string', 'uid', 'email', 'integer', 'biginteger', 'decimal', 'float', 'boolean', 'enumeration', 'date', 'datetime', 'daterange']);

const whenFmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: config.timezone });
function publishMessage(entry, publish, prefix) {
  if (!publish) return `${prefix}.`;
  if (entry?.status === 'scheduled') return `${prefix} and scheduled for ${whenFmt.format(new Date(entry.scheduledAt))}.`;
  return `${prefix} and published.`;
}

/** Return to the list the user came from (keeps filters / page), else the type's list. */
function backToList(req, uid) {
  const base = `/admin/content/${uid}`;
  try {
    const ref = new URL(req.get('referer') || '', 'http://x');
    if (ref.pathname === base) return `${base}${ref.search}`;
  } catch { /* ignore */ }
  return base;
}

async function assert(req, action, uid, row = null) {
  if (!(await permissionService.can(req.user, action, uid, row))) throw forbidden(`You cannot ${action} this ${uid}.`);
}

function listColumns(schema) {
  const main = displayField(schema);
  const cols = main ? [main] : [];
  for (const [name, attr] of Object.entries(schema.attributes)) {
    if (cols.length >= 4) break;
    if (name !== main && LISTABLE.has(attr.type)) cols.push(name);
  }
  return cols;
}

async function editorView(req, res, schema, entry) {
  const uid = schema.uid;
  const canUpdate = entry ? await permissionService.can(req.user, 'update', uid, entry) : await permissionService.can(req.user, 'create', uid);
  const panels = entry ? await hooks.collect('entry.editorPanels', { uid, id: entry.id, user: req.user }) : await hooks.collect('entry.newEditorPanels', { uid, user: req.user });
  // Plugins may hide fields for this user (e.g. prices) — they replace editorData.schema / .entry with copies.
  const editorData = {
    schema,
    entry,
    components: Object.fromEntries(registry.allComponents().map((c) => [c.uid, c])),
    icons: ICONS,
    emoji: EMOJI,
    defaults: entry ? null : newEntryDefaults(schema, req.user), // new entry: Author = the signed-in user
    endpoints: {
      save: schema.kind === 'singleType' ? `/admin/content/${uid}/single` : entry ? `/admin/content/${uid}/${entry.id}` : `/admin/content/${uid}`,
      publish: entry ? `/admin/content/${uid}/${entry.id}/publish` : null,
      unpublish: entry ? `/admin/content/${uid}/${entry.id}/unpublish` : null,
      relationOptions: `/admin/content/${uid}/relation-options`,
      enumValues: `/admin/content/${uid}/enum-values`,
      media: '/admin/media/api/list',
      upload: '/admin/media/upload',
    },
  };
  await hooks.run('entry.editorData', { uid, entry, user: req.user, editorData });
  res.render('content/edit', {
    title: entry ? `${schema.displayName} · ${entry[displayField(schema)] || `#${entry.id}`}` : `New ${schema.displayName}`,
    schema,
    entry,
    panels,
    perms: {
      update: canUpdate,
      publish: schema.draftAndPublish && (await permissionService.can(req.user, 'publish', uid, entry)),
      delete: entry ? await permissionService.can(req.user, 'delete', uid, entry) : false,
      duplicate: Boolean(entry) && schema.kind === 'collectionType' && (await permissionService.can(req.user, 'create', uid)),
    },
    editorData,
  });
}

export const dynamicContentController = {
  /**
   * Add a new value to an Enumeration field while creating / editing an entry.
   * Body: { field, component? (component uid when the field is inside a component), value }
   * Needs create or update permission on the content type; the field must allow new values.
   */
  async addEnumValue(req, res) {
    const schema = req.contentType;
    if (!(await permissionService.can(req.user, 'create', schema.uid)) && !(await permissionService.can(req.user, 'update', schema.uid))) throw forbidden();
    const field = String(req.body?.field || '');
    const compUid = req.body?.component ? String(req.body.component) : null;
    const value = String(req.body?.value ?? '').replace(/\s+/g, ' ').trim();
    // The component must be used by this content type (directly or nested / in a dynamic zone).
    const usedComponents = new Set();
    const walk = (attrs, depth = 0) => {
      if (depth > 6) return;
      for (const a of Object.values(attrs || {})) {
        const list = a.type === 'component' ? [a.component] : a.type === 'dynamiczone' ? a.components || [] : [];
        for (const c of list) {
          if (usedComponents.has(c)) continue;
          usedComponents.add(c);
          walk(registry.getComponent(c)?.attributes, depth + 1);
        }
      }
    };
    walk(schema.attributes);
    if (compUid && !usedComponents.has(compUid)) throw badRequest('That component is not part of this content type.');
    const owner = compUid ? registry.getComponent(compUid) : registry.getSchema(schema.uid);
    const attr = owner?.attributes?.[field];
    if (!attr || attr.type !== 'enumeration') throw badRequest('That field is not an enumeration.');
    if (attr.allowNewValues === false) throw forbidden('New values cannot be added to this field here — ask an admin to add them in the Content-Type Builder.');
    if (!value) throw badRequest('Enter a value.');
    if (value.length > 100) throw badRequest('Values must be at most 100 characters.');
    const existing = (attr.enum || []).find((v) => v.toLowerCase() === value.toLowerCase());
    if (existing) return res.json({ data: { value: existing, enum: attr.enum, added: false } });
    const attributes = Object.entries(owner.attributes).map(([name, a]) => ({ name, ...a, ...(name === field ? { enum: [...(a.enum || []), value] } : {}) }));
    if (compUid) {
      await contentTypeService.updateComponent(compUid, { displayName: owner.displayName, description: owner.description, icon: owner.icon, attributes }, { user: req.user });
    } else {
      await contentTypeService.update(schema.uid, { displayName: owner.displayName, description: owner.description, icon: owner.icon, draftAndPublish: owner.draftAndPublish, attributes }, { user: req.user });
    }
    const fresh = (compUid ? registry.getComponent(compUid) : registry.getSchema(schema.uid)).attributes[field];
    res.json({ data: { value, enum: fresh.enum, added: true } });
  },

  async list(req, res) {
    const schema = req.contentType;
    if (req.query.view === 'trash') return dynamicContentController.trashList(req, res);
    if (schema.kind === 'singleType') return dynamicContentController.single(req, res);
    const canDelete = await permissionService.can(req.user, 'delete', schema.uid);
    const conditions = await permissionService.conditions(req.user, 'read', schema.uid);
    const defaultSort = req.query.status === 'scheduled' ? 'scheduledAt:asc' : 'updatedAt:desc';
    // Multiple filters (Filters panel) + page size.
    const filterFields = await listFilterService.fieldsFor(schema);
    const logic = req.query.logic === 'or' ? 'or' : 'and';
    const { rows: filterRows, filters, problems } = listFilterService.build(filterFields, req.query.f, logic);
    const pageSize = PAGE_SIZES.includes(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 20;
    const sort = req.query.sort || defaultSort;
    const listQuery = (page) => ({ q: req.query.q, status: req.query.status, sort: req.query.sort, pageSize: pageSize !== 20 ? pageSize : undefined, logic: logic === 'or' && filterRows.length > 1 ? 'or' : undefined, f: filterRows, page });
    let result;
    try {
      result = await entryService.findMany(
        schema.uid,
        { q: req.query.q, page: req.query.page, pageSize, sort, status: req.query.status, filters },
        { includePrivate: true, creatorId: conditions?.includes('isCreator') ? req.user.id : null },
      );
    } catch (err) {
      if (err.status !== 400) throw err;
      problems.push(err.message);
      result = await entryService.findMany(schema.uid, { q: req.query.q, page: 1, pageSize, sort: defaultSort, status: req.query.status }, { includePrivate: true, creatorId: conditions?.includes('isCreator') ? req.user.id : null });
    }
    // Past the last page (e.g. after deleting) → jump to the last page.
    const pg = result.meta.pagination;
    if (pg.pageCount && pg.page > pg.pageCount) return res.redirect(`/admin/content/${schema.uid}?${toQueryString(listQuery(pg.pageCount))}`);
    const creatorIds = [...new Set(result.data.map((e) => e.createdById).filter(Boolean))];
    // Packages, hotels and homestays: Regular price and Sale price columns (from their plugin). The list works without them.
    const [listPrices = null] = result.data.length ? await hooks.collect('entry.listPrices', { uid: schema.uid, ids: result.data.map((e) => e.id), user: req.user }).catch((err) => { console.error('[content] prices of the list failed:', err.message); return []; }) : [];
    const creators = new Map((await User.findAll({ where: { id: creatorIds } })).map((u) => [u.id, u.fullName]));
    res.render('content/list', {
      title: schema.displayName,
      schema,
      columns: listColumns(schema),
      entries: result.data,
      listPrices,
      pagination: result.meta.pagination,
      creators,
      q: req.query.q || '',
      status: req.query.status || '',
      sort,
      canCreate: await permissionService.can(req.user, 'create', schema.uid),
      view: 'all',
      filterFields,
      filterRows,
      filterLogic: logic,
      filterProblems: problems,
      filterChips: filterRows.map((row, i) => ({
        label: listFilterService.describe(filterFields, row),
        removeUrl: `?${toQueryString({ ...listQuery(undefined), f: filterRows.filter((_, j) => j !== i) })}`,
      })),
      pageSizes: PAGE_SIZES,
      pageSize,
      pageScripts: ['/js/list-filters.js'],
      listQueryString: toQueryString(listQuery(undefined)),
      clearFiltersUrl: `?${toQueryString({ ...listQuery(undefined), f: [], logic: undefined })}`,
      scheduledTotal: schema.draftAndPublish ? await entryService.count(schema.uid, { status: 'scheduled' }) : 0,
      featuredTotal: await entryService.featuredCount(schema.uid),
      featuredOnly: filterRows.some((r) => r.field === 'isFeatured' && r.op === '$eq' && r.value === 'true'),
      canFeature: await permissionService.can(req.user, 'update', schema.uid),
      trashTotal: canDelete ? await entryService.trashCount(schema.uid) : 0,
      canDelete,
    });
  },

  /** WordPress-style Trash view of one content type (?view=trash). */
  async trashList(req, res) {
    const schema = req.contentType;
    await assert(req, 'delete', schema.uid);
    const conditions = await permissionService.conditions(req.user, 'delete', schema.uid);
    const result = await entryService.findTrash(schema.uid, {
      q: req.query.q,
      page: req.query.page,
      pageSize: 20,
      creatorId: conditions?.includes('isCreator') ? req.user.id : null,
    });
    const userIds = [...new Set(result.data.flatMap((e) => [e.createdById, e.deletedById]).filter(Boolean))];
    const people = new Map((await User.findAll({ where: { id: userIds } })).map((u) => [u.id, u.fullName]));
    res.render('content/list', {
      title: `${schema.displayName} · Trash`,
      schema,
      columns: listColumns(schema),
      entries: result.data,
      pagination: result.meta.pagination,
      creators: people,
      q: req.query.q || '',
      status: '',
      sort: 'deletedAt:desc',
      canCreate: schema.kind === 'collectionType' && (await permissionService.can(req.user, 'create', schema.uid)),
      view: 'trash',
      trashTotal: result.meta.pagination.total,
      canDelete: true,
      canDeletePermanently: trashService.canDeletePermanently(req.user),
      autoEmptyDays: trashService.autoEmptyDays(),
    });
  },

  async single(req, res) {
    const schema = req.contentType;
    const entry = await entryService.getSingle(schema.uid, { populate: '*' }, { includePrivate: true });
    res.locals.trashTotal = (await permissionService.can(req.user, 'delete', schema.uid)) ? await entryService.trashCount(schema.uid) : 0;
    return editorView(req, res, schema, entry);
  },

  async newForm(req, res) {
    const schema = req.contentType;
    if (schema.kind === 'singleType') return res.redirect(`/admin/content/${schema.uid}`);
    await assert(req, 'create', schema.uid);
    return editorView(req, res, schema, null);
  },

  async editForm(req, res) {
    const schema = req.contentType;
    const entry = await entryService.findOne(schema.uid, req.params.id, { populate: '*' }, { includePrivate: true });
    if (!entry) {
      // Like WordPress: a trashed entry cannot be edited — send the user to the Trash.
      if (await entryService.findTrashedRow(schema.uid, req.params.id)) {
        req.flash('warning', 'This entry is in the Trash. Restore it to edit it.');
        return res.redirect(`/admin/content/${schema.uid}?view=trash`);
      }
      throw notFound('Entry');
    }
    await assert(req, 'read', schema.uid, entry);
    return editorView(req, res, schema, entry);
  },

  async create(req, res) {
    const schema = req.contentType;
    await assert(req, 'create', schema.uid);
    const publishAt = req.body.publishAt || null;
    const publish = Boolean(req.body.publish || publishAt);
    if (publish) await assert(req, 'publish', schema.uid);
    if (publishAt) entryService.parsePublishAt(publishAt); // validate before creating anything
    const entry = await entryService.create(schema.uid, req.body.data || {}, { user: req.user, publish, publishAt, meta: { source: 'admin' } });
    res.status(201).json({ data: entry, redirect: `/admin/content/${schema.uid}/${entry.id}`, message: publishMessage(entry, publish, 'Entry created') });
  },

  async update(req, res) {
    const schema = req.contentType;
    const row = await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound('Entry');
    await assert(req, 'update', schema.uid, row);
    const publishAt = req.body.publishAt || null;
    const publish = Boolean(req.body.publish || publishAt) && schema.draftAndPublish;
    if (publish) await assert(req, 'publish', schema.uid, row);
    if (publishAt) entryService.parsePublishAt(publishAt);
    let entry = await entryService.update(schema.uid, row.id, req.body.data || {}, { user: req.user, meta: { source: 'admin' } });
    if (publish) {
      entry = publishAt
        ? await entryService.schedule(schema.uid, row.id, publishAt, { user: req.user, meta: { source: 'admin' } })
        : await entryService.publish(schema.uid, row.id, { user: req.user, meta: { source: 'admin' } });
    }
    res.json({ data: entry, message: publishMessage(entry, publish, 'Saved') });
  },

  async saveSingle(req, res) {
    const schema = req.contentType;
    if (schema.kind !== 'singleType') throw badRequest('Not a single type.');
    const row = await entryService.singleRow(schema.uid);
    await assert(req, row ? 'update' : 'create', schema.uid, row);
    const publishAt = req.body.publishAt || null;
    const publish = Boolean(req.body.publish || publishAt) && schema.draftAndPublish;
    if (publish) await assert(req, 'publish', schema.uid, row);
    if (publishAt) entryService.parsePublishAt(publishAt);
    let entry = await entryService.upsertSingle(schema.uid, req.body.data || {}, { user: req.user, meta: { source: 'admin' } });
    if (publish) {
      entry = publishAt
        ? await entryService.schedule(schema.uid, entry.id, publishAt, { user: req.user, meta: { source: 'admin' } })
        : await entryService.publish(schema.uid, entry.id, { user: req.user, meta: { source: 'admin' } });
    }
    res.json({ data: entry, redirect: row ? null : `/admin/content/${schema.uid}`, message: publishMessage(entry, publish, 'Saved') });
  },

  /** Featured post on / off (list table switch, editor switch). */
  async featured(req, res) {
    const schema = req.contentType;
    const row = await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound('Entry');
    await assert(req, 'update', schema.uid, row);
    const value = req.body.featured === undefined ? !row.isFeatured : ['true', '1', 'on', true, 1].includes(req.body.featured);
    const result = await entryService.setFeatured(schema.uid, row.id, value, { user: req.user, meta: { source: 'admin' } });
    const message = `${entryLabel(schema, row)} ${result.isFeatured ? 'is now featured ★' : 'is no longer featured'}.`;
    if (wantsJson(req)) return res.json({ ok: true, isFeatured: result.isFeatured, message, featuredTotal: await entryService.featuredCount(schema.uid) });
    req.flash('success', message);
    res.redirect(req.body.back && String(req.body.back).startsWith('/admin/') ? String(req.body.back) : `/admin/content/${schema.uid}/${row.id}`);
  },

  /** Duplicate a whole entry (all fields) as a new draft and open it. */
  async duplicate(req, res) {
    const schema = req.contentType;
    const row = await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound('Entry');
    await assert(req, 'read', schema.uid, row);
    await assert(req, 'create', schema.uid);
    const copy = await entryService.duplicate(schema.uid, row.id, { user: req.user, meta: { source: 'admin' } });
    const message = `Duplicated ${entryLabel(schema, row)} — you are now editing the copy (draft).`;
    const redirect = `/admin/content/${schema.uid}/${copy.id}`;
    if (wantsJson(req)) return res.status(201).json({ data: copy, message, redirect });
    req.flash('success', message);
    res.redirect(redirect);
  },

  /** "Delete" → Move to Trash (nothing is lost; it can be restored). */
  async remove(req, res) {
    const schema = req.contentType;
    const row = await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound('Entry');
    await assert(req, 'delete', schema.uid, row);
    await entryService.trash(schema.uid, row.id, { user: req.user, meta: { source: 'admin' } });
    const message = `${entryLabel(schema, row)} moved to the Trash.`;
    const undo = `/admin/content/${schema.uid}/${row.id}/restore`;
    const back = schema.kind === 'singleType' ? `/admin/content/${schema.uid}` : backToList(req, schema.uid);
    if (wantsJson(req)) return res.json({ ok: true, message, undo, redirect: back });
    req.flash('success', message, { undo });
    res.redirect(back);
  },

  /** Bulk "Move to Trash" from the list (checkboxes). */
  async bulkTrash(req, res) {
    const schema = req.contentType;
    const ids = [].concat(req.body.ids || []).map(Number).filter(Number.isInteger).slice(0, 200);
    let moved = 0;
    for (const id of ids) {
      const row = await entryService.findRow(schema.uid, id);
      if (!row || !(await permissionService.can(req.user, 'delete', schema.uid, row))) continue;
      await entryService.trash(schema.uid, row.id, { user: req.user, meta: { source: 'admin', bulk: true } });
      moved += 1;
    }
    req.flash(moved ? 'success' : 'warning', moved ? `${moved} entr${moved === 1 ? 'y' : 'ies'} moved to the Trash.` : 'Nothing was moved to the Trash.');
    res.redirect(backToList(req, schema.uid));
  },

  async restore(req, res) {
    const schema = req.contentType;
    const row = await entryService.findTrashedRow(schema.uid, req.params.id);
    if (!row) throw notFound('Entry in Trash');
    await assert(req, 'delete', schema.uid, row);
    const { renamed, unscheduled } = await entryService.restore(schema.uid, row.id, { user: req.user, meta: { source: 'admin' } });
    const message = `${entryLabel(schema, row)} restored${renamed.length ? ` (new ${renamed.join(', ')} because the old value is in use)` : ''}${unscheduled ? ' as a draft — its scheduled time passed while it was in the Trash' : ''}.`;
    const target = schema.kind === 'singleType' ? `/admin/content/${schema.uid}` : `/admin/content/${schema.uid}/${row.id}`;
    if (wantsJson(req)) return res.json({ ok: true, message, redirect: req.body.stay ? null : target });
    req.flash('success', message);
    res.redirect(req.body.back && String(req.body.back).startsWith('/admin/') ? String(req.body.back) : target);
  },

  async destroyPermanently(req, res) {
    const schema = req.contentType;
    trashService.assertCanDeletePermanently(req.user);
    const row = await entryService.findTrashedRow(schema.uid, req.params.id);
    if (!row) throw notFound('Entry in Trash');
    await entryService.destroyPermanently(schema.uid, row.id, { user: req.user, meta: { source: 'admin' } });
    const message = `${entryLabel(schema, row)} permanently deleted.`;
    if (wantsJson(req)) return res.json({ ok: true, message });
    req.flash('success', message);
    res.redirect(req.body.back && String(req.body.back).startsWith('/admin/') ? String(req.body.back) : `/admin/content/${schema.uid}?view=trash`);
  },

  /** Bulk Restore / Delete permanently inside the Trash view. */
  async bulkTrashAction(req, res) {
    const schema = req.contentType;
    const ids = [].concat(req.body.ids || []).map(Number).filter(Number.isInteger).slice(0, 200);
    const action = req.body.action === 'delete' ? 'delete' : 'restore';
    if (action === 'delete') trashService.assertCanDeletePermanently(req.user);
    let done = 0;
    const problems = [];
    for (const id of ids) {
      const row = await entryService.findTrashedRow(schema.uid, id);
      if (!row || !(await permissionService.can(req.user, 'delete', schema.uid, row))) continue;
      try {
        if (action === 'delete') await entryService.destroyPermanently(schema.uid, id, { user: req.user, meta: { source: 'admin', bulk: true } });
        else await entryService.restore(schema.uid, id, { user: req.user, meta: { source: 'admin', bulk: true } });
        done += 1;
      } catch (err) {
        problems.push(`#${id}: ${err.message}`);
      }
    }
    const verb = action === 'delete' ? 'permanently deleted' : 'restored';
    if (done) req.flash('success', `${done} entr${done === 1 ? 'y' : 'ies'} ${verb}.`);
    if (problems.length) req.flash('error', problems.slice(0, 3).join(' '));
    if (!done && !problems.length) req.flash('warning', 'Select at least one entry.');
    res.redirect(`/admin/content/${schema.uid}?view=trash`);
  },

  async emptyTrash(req, res) {
    const schema = req.contentType;
    const removed = await trashService.empty(req.user, { type: schema.uid });
    req.flash('success', removed ? `Trash emptied — ${removed} entr${removed === 1 ? 'y' : 'ies'} permanently deleted.` : 'The Trash is already empty.');
    res.redirect(`/admin/content/${schema.uid}?view=trash`);
  },

  async setPublication(req, res) {
    const schema = req.contentType;
    const row = await entryService.findRow(schema.uid, req.params.id);
    if (!row) throw notFound('Entry');
    await assert(req, 'publish', schema.uid, row);
    const action = req.path.endsWith('/unpublish') ? 'unpublish' : 'publish';
    const wasScheduled = row.status === 'scheduled';
    const entry = await entryService[action](schema.uid, row.id, { user: req.user, meta: { source: 'admin' } });
    const message = action === 'publish' ? 'Published.' : wasScheduled ? 'Schedule cancelled — the entry is a draft again.' : 'Unpublished.';
    if (req.is('application/json')) return res.json({ data: entry, message });
    req.flash('success', action === 'publish' ? 'Entry published.' : wasScheduled ? 'Schedule cancelled.' : 'Entry moved back to draft.');
    res.redirect(`/admin/content/${schema.uid}/${row.id}`);
  },

  /** Typeahead options for relation pickers. */
  async relationOptions(req, res) {
    const schema = req.contentType;
    const attr = schema.attributes[req.query.field];
    if (!attr || attr.type !== 'relation') throw badRequest('Unknown relation field.');
    const q = String(req.query.q || '').trim();
    const L = likeOp();
    // Checkbox list (WordPress-style box) asks for more rows, A→Z; the old typeahead asks for 20 recent ones.
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
    const az = req.query.sort === 'label';
    if (attr.target === USER_TARGET) {
      const where = q ? { [Op.or]: [{ email: { [L]: `%${q}%` } }, { firstname: { [L]: `%${q}%` } }, { lastname: { [L]: `%${q}%` } }] } : {};
      const [users, total] = await Promise.all([User.findAll({ where, limit, order: [['firstname', 'ASC']] }), User.count({ where })]);
      return res.json({ data: users.map((u) => ({ id: u.id, label: u.fullName, sub: u.email })), meta: { total, limit } });
    }
    const target = registry.get(attr.target);
    if (!target) throw notFound('Relation target');
    await assert(req, 'read', attr.target);
    const field = displayField(target.schema);
    const where = q && field ? { [field]: { [L]: `%${q}%` } } : {};
    const order = az && field ? [[field, 'ASC'], ['id', 'ASC']] : [['updatedAt', 'DESC']];
    const [rows, total] = await Promise.all([target.model.findAll({ where, limit, order }), target.model.count({ where })]);
    res.json({ data: rows.map((r) => ({ id: r.id, label: (field && r[field]) || `#${r.id}`, sub: target.schema.draftAndPublish ? r.status : `#${r.id}` })), meta: { total, limit } });
  },
};

export default dynamicContentController;
