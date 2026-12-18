/**
 * Hotel categories & locations ⇄ Content-Type Builder
 * ───────────────────────────────────────────────────
 * Like Destination and Package Category, hotel categories and locations are collection types:
 *   Hotel Category (hotel-category) — Hotel class / Property type / Theme, nested with a parent if you like;
 *   Hotel Location (hotel-location) — Country › State › Region › City › Area, unlimited nesting.
 * They are edited in the Content Manager (with its permissions, drafts, Trash, import / export, API),
 * and fields can be added in the Content-Type Builder. A Hotel entry links them with the fields
 * "categories" (many) and "hotel_location" (one).
 *
 * Homestays & Villas have their own pair: "Homestays & Villas Category" (homestay-category) and "Homestays & Villas
 * Location" (homestay-location), copies of the hotel ones, linked from a Homestay & Villa entry by "categories" and
 * "homestay_location".
 *
 * The booking engine keeps a copy (tq_hotel_categories / tq_hotel_locations, column entry_uid says which type) for fast search & filters:
 * every save, publish, unpublish, trash and restore is mirrored; unpublished or trashed entries are hidden there.
 */
import { CATEGORY_KINDS, LOCATION_KINDS, PROPERTY_KINDS, HOMESTAY_UID } from './catalog.js';

export const CATEGORY_UID = 'hotel-category';
export const LOCATION_UID = 'hotel-location';
/** Homestays & Villas have their own copies of the two types. */
export const HS_CATEGORY_UID = PROPERTY_KINDS[HOMESTAY_UID].categoryUid; // homestay-category
export const HS_LOCATION_UID = PROPERTY_KINDS[HOMESTAY_UID].locationUid; // homestay-location
export const CATEGORY_UIDS = [CATEGORY_UID, HS_CATEGORY_UID];
export const LOCATION_UIDS = [LOCATION_UID, HS_LOCATION_UID];

const KIND_LABEL = CATEGORY_KINDS; // { class: 'Hotel class', type: 'Property type', theme: 'Theme' }
const LOC_LABEL = LOCATION_KINDS; // { country: 'Country', … area: 'Area / locality' }
const keyOf = (map, label, fallback) => Object.entries(map).find(([, l]) => l === label)?.[0] || (map[label] ? label : fallback);

export function categoryType() {
  return {
    kind: 'collectionType', displayName: 'Hotel Category', singularName: CATEGORY_UID, pluralName: 'hotel-categories', icon: 'i:tag', isSystem: true, draftAndPublish: true,
    description: 'Hotel classes (Budget, Deluxe, Luxury…), property types (Resort, Homestay…) and themes (Beach, Honeymoon…). Nest them with a parent if you like. Used by Hotel.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 80 },
      { name: 'slug', type: 'uid', targetField: 'name', required: true },
      { name: 'kind', type: 'enumeration', enum: Object.values(KIND_LABEL), default: KIND_LABEL.class, required: true, description: 'Hotel class, property type or theme.' },
      { name: 'parent', type: 'relation', relation: 'manyToOne', target: CATEGORY_UID, description: 'Optional: the category one level up.' },
      { name: 'level', type: 'integer', readOnly: true, description: 'Set automatically: 1 = top level.' },
      { name: 'full_path', type: 'string', maxLength: 1000, readOnly: true, description: 'Set automatically, e.g. Luxury › Palace Hotels.' },
      { name: 'sort_order', type: 'integer', default: 0, description: 'Lower numbers are shown first.' },
      { name: 'short_description', type: 'text', maxLength: 300 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'image', type: 'media', multiple: false, allowedTypes: ['images'] },
    ],
  };
}

export function locationType(registry) {
  return {
    kind: 'collectionType', displayName: 'Hotel Location', singularName: LOCATION_UID, pluralName: 'hotel-locations', icon: 'i:map-pin', isSystem: true, draftAndPublish: true,
    description: 'Where hotels are: Country › State › Region › City › Area, unlimited nesting. Guests searching a place also find hotels in the places inside it.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 100 },
      { name: 'slug', type: 'uid', targetField: 'name', required: true },
      { name: 'kind', type: 'enumeration', enum: Object.values(LOC_LABEL), default: LOC_LABEL.city, required: true, description: 'Country, State, Region, City or Area / locality.' },
      { name: 'parent', type: 'relation', relation: 'manyToOne', target: LOCATION_UID, description: 'The location one level up (a City’s State…). Leave empty for a Country.' },
      { name: 'level', type: 'integer', readOnly: true, description: 'Set automatically: 1 = top level.' },
      { name: 'full_path', type: 'string', maxLength: 1000, readOnly: true, description: 'Set automatically, e.g. India › Himachal Pradesh › Manali.' },
      ...(registry.has('destination') ? [{ name: 'destination', type: 'relation', relation: 'manyToOne', target: 'destination', description: 'Optional: the matching Destination (for packages & hotels together).' }] : []),
      { name: 'sort_order', type: 'integer', default: 0 },
      { name: 'short_description', type: 'text', maxLength: 300 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'image', type: 'media', multiple: false, allowedTypes: ['images'] },
      ...(registry.getComponent('shared.seo') ? [{ name: 'seo', type: 'component', component: 'shared.seo', repeatable: false }] : []),
    ],
  };
}

/** The two fields a Hotel entry uses to link them. */
export const HOTEL_TAXONOMY_FIELDS = [
  { name: 'categories', type: 'relation', relation: 'manyToMany', target: CATEGORY_UID, description: 'Hotel class, property type and themes (Content Manager › Hotel Category).' },
  { name: 'hotel_location', type: 'relation', relation: 'manyToOne', target: LOCATION_UID, description: 'Where the hotel is (Content Manager › Hotel Location, any level).' },
];

export function createTaxonomySync(ctx, models, svc, { hotelUid }) {
  const { registry, entryService, hooks } = ctx;
  const { HotelCategory, HotelLocation, Hotel } = models;
  let busy = false;

  async function contentTypeService() { return (await import('../../../services/contentTypeService.js')).default; }
  async function grant(uid) {
    try {
      const { grantDefaultContentPermissions } = await import('../../../seeders/permissions.js');
      await grantDefaultContentPermissions(registry.getSchema(uid), { includeAuthenticated: true });
    } catch (err) { console.error(`[hotel] content permissions for ${uid} failed:`, err.message); }
  }

  /** Create the Hotel Category & Hotel Location types once, and add the link fields to the Hotel type once. */
  async function ensureTypes() {
    const cts = await contentTypeService();
    let created = false;
    if (!registry.has(CATEGORY_UID)) { await cts.create(categoryType()); await grant(CATEGORY_UID); created = true; console.log('[hotel] content type “Hotel Category” created'); }
    if (!registry.has(LOCATION_UID)) { await cts.create(locationType(registry)); await grant(LOCATION_UID); created = true; console.log('[hotel] content type “Hotel Location” created'); }
    // Homestays & Villas Category / Location: copies of the hotel types as they are now (fields added in the builder included).
    const copies = [
      { from: CATEGORY_UID, uid: HS_CATEGORY_UID, displayName: 'Homestays & Villas Category', pluralName: 'homestay-categories',
        description: 'Classes, property types and themes of homestays & villas. Nest them with a parent if you like. Used by Homestays & Villas.' },
      { from: LOCATION_UID, uid: HS_LOCATION_UID, displayName: 'Homestays & Villas Location', pluralName: 'homestay-locations',
        description: 'Where homestays & villas are: Country › State › Region › City › Area, unlimited nesting. Guests searching a place also find the places inside it.' },
    ];
    for (const c of copies) {
      if (registry.has(c.uid) || !registry.has(c.from)) continue;
      const src = registry.getSchema(c.from);
      const attributes = Object.entries(src.attributes).map(([name, a]) => {
        const x = { name, ...a };
        if (x.type === 'relation' && x.target === c.from) x.target = c.uid; // parent → its own type
        if (x.description) x.description = x.description.replace(/\bhotels\b/g, 'homestays & villas').replace(/\bHotel\b/g, 'Homestay & Villa');
        return x;
      });
      await cts.create({ kind: 'collectionType', displayName: c.displayName, singularName: c.uid, pluralName: c.pluralName, icon: src.icon, isSystem: true, draftAndPublish: src.draftAndPublish, description: c.description, attributes });
      await grant(c.uid);
      // Roles that manage the hotel type get the same rights on the copy.
      const { Permission } = ctx.models || {};
      if (Permission) {
        for (const p of await Permission.findAll({ where: { subject: c.from } })) {
          if (!(await Permission.findOne({ where: { roleId: p.roleId, subject: c.uid, action: p.action } }))) await Permission.create({ roleId: p.roleId, subject: c.uid, action: p.action, conditions: p.conditions });
        }
        ctx.permissionService.invalidate?.();
      }
      created = true;
      console.log(`[hotel] content type “${c.displayName}” created`);
    }
    const h = registry.getSchema(hotelUid);
    if (h) {
      const list = Object.entries(h.attributes).map(([name, a]) => ({ name, ...a }));
      const missing = HOTEL_TAXONOMY_FIELDS.filter((f) => !h.attributes[f.name]);
      if (missing.length) {
        // Older hotels used three dropdowns; they stay (nothing is deleted) but are marked as replaced.
        for (const a of list) if (['hotel_class', 'property_type', 'themes'].includes(a.name) && a.type === 'enumeration' && !/replaced/i.test(a.description || '')) a.description = 'Old field — replaced by “categories” (Hotel Category). You can remove it in the Content-Type Builder.';
        const at = list.findIndex((a) => a.name === 'star_rating');
        list.splice(at >= 0 ? at + 1 : list.length, 0, ...missing);
        await cts.update(hotelUid, { displayName: h.displayName, description: h.description, icon: h.icon, draftAndPublish: h.draftAndPublish, attributes: list });
        console.log(`[hotel] Hotel content type: added ${missing.map((f) => f.name).join(', ')}`);
      }
    }
    return created;
  }

  // ── Entry → booking-engine copy ──
  async function rowOf(uid, id) {
    const model = registry.getModel(uid);
    const row = await model.findByPk(id, { paranoid: false });
    if (!row) return null;
    const raw = await entryService.rawFromRow(registry.getSchema(uid), row, registry.get(uid).links);
    return { row, data: raw.data || {} };
  }
  const isLive = (row, schema) => !row.deletedAt && (!schema.draftAndPublish || row.status === 'published');

  async function syncCategory(id, uid = CATEGORY_UID) {
    if (!CATEGORY_UIDS.includes(uid) || !registry.has(uid)) return null;
    const r = await rowOf(uid, id);
    let mirror = await HotelCategory.findOne({ where: { entryUid: uid, entryId: Number(id) } });
    if (!r) return mirror;
    const d = r.data;
    const slug = String(d.slug || d.name || `category-${id}`).slice(0, 90);
    const values = {
      name: String(d.name || `Category #${id}`).slice(0, 80), kind: keyOf(KIND_LABEL, d.kind, 'class'), description: d.short_description ? String(d.short_description).slice(0, 300) : null,
      sortOrder: Number.isInteger(Number(d.sort_order)) ? Number(d.sort_order) : 0, active: isLive(r.row, registry.getSchema(uid)), entryUid: uid, entryId: Number(id),
    };
    if (!mirror && uid === CATEGORY_UID) mirror = await HotelCategory.findOne({ where: { slug, entryId: null } }); // a row made before categories moved
    const clash = await HotelCategory.findOne({ where: { slug } });
    values.slug = clash && clash.id !== mirror?.id ? `${slug}-${id}`.slice(0, 90) : slug;
    return mirror ? mirror.update(values) : HotelCategory.create(values);
  }

  async function syncLocation(id, depth = 0, uid = LOCATION_UID) {
    if (!LOCATION_UIDS.includes(uid) || !registry.has(uid) || depth > 50) return null;
    const r = await rowOf(uid, id);
    let mirror = await HotelLocation.findOne({ where: { entryUid: uid, entryId: Number(id) } });
    if (!r) return mirror;
    const d = r.data;
    const parentEntry = d.parent && typeof d.parent === 'object' ? d.parent.id : d.parent;
    let parentId = null;
    if (parentEntry) {
      const p = (await HotelLocation.findOne({ where: { entryUid: uid, entryId: Number(parentEntry) } })) || (await syncLocation(parentEntry, depth + 1, uid));
      parentId = p?.id || null;
    }
    const slug = String(d.slug || d.name || `location-${id}`).slice(0, 120);
    const values = {
      name: String(d.name || `Location #${id}`).slice(0, 100), kind: keyOf(LOC_LABEL, d.kind, 'city'), parentId,
      level: Math.max(0, (Number(r.row.level) || 1) - 1), fullPath: r.row.full_path ? String(r.row.full_path).slice(0, 500) : String(d.name || '').slice(0, 500),
      sortOrder: Number.isInteger(Number(d.sort_order)) ? Number(d.sort_order) : 0, active: isLive(r.row, registry.getSchema(uid)), entryUid: uid, entryId: Number(id),
    };
    if (!mirror && uid === LOCATION_UID) mirror = await HotelLocation.findOne({ where: { slug, entryId: null } });
    const clash = await HotelLocation.findOne({ where: { slug } });
    values.slug = clash && clash.id !== mirror?.id ? `${slug}-${id}`.slice(0, 120) : slug;
    const saved = mirror ? await mirror.update(values) : await HotelLocation.create(values);
    // Children's paths follow a rename / move.
    if (mirror) for (const child of await HotelLocation.findAll({ where: { parentId: saved.id } })) if (child.entryId) await syncLocation(child.entryId, depth + 1, child.entryUid || uid);
    return saved;
  }

  /** Category entry ids → booking-engine category ids. */
  async function categoryIdsFor(entryIds, uid = CATEGORY_UID) {
    const ids = (entryIds || []).map((x) => Number(x && typeof x === 'object' ? x.id : x)).filter(Boolean);
    if (!ids.length) return [];
    const out = [];
    for (const id of ids) {
      const m = (await HotelCategory.findOne({ where: { entryUid: uid, entryId: id } })) || (await syncCategory(id, uid));
      if (m) out.push(m.id);
    }
    return out;
  }
  async function locationIdFor(entryId, uid = LOCATION_UID) {
    const id = Number(entryId && typeof entryId === 'object' ? entryId.id : entryId);
    if (!id) return null;
    const m = (await HotelLocation.findOne({ where: { entryUid: uid, entryId: id } })) || (await syncLocation(id, 0, uid));
    return m?.id || null;
  }

  /**
   * Once: categories & locations made in the old "Categories & locations" screen become entries (same names & slugs,
   * published), and each Hotel entry gets its "categories" and "hotel_location" filled from its hotel.
   */
  async function migrate() {
    if (!registry.has(CATEGORY_UID) || !registry.has(LOCATION_UID)) return { categories: 0, locations: 0, hotels: 0 };
    let categories = 0; let locations = 0; let hotels = 0;
    busy = true;
    try {
      for (const c of await HotelCategory.findAll({ where: { entryId: null }, order: [['kind', 'ASC'], ['sortOrder', 'ASC']] })) {
        try {
          const e = await entryService.create(CATEGORY_UID, { name: c.name, slug: c.slug, kind: KIND_LABEL[c.kind] || KIND_LABEL.class, sort_order: c.sortOrder || 0, short_description: c.description || null }, { publish: true, meta: { source: 'hotel-migration' } });
          await c.update({ entryId: e.id, active: true });
          categories += 1;
        } catch (err) { console.error(`[hotel] category “${c.name}” not moved:`, err.details ? JSON.stringify(err.details) : err.message); }
      }
      const locs = await HotelLocation.findAll({ where: { entryId: null } });
      const byId = new Map((await HotelLocation.findAll()).map((l) => [l.id, l]));
      const depth = (l) => { let n = 0; let p = l.parentId; while (p && n < 50) { n += 1; p = byId.get(p)?.parentId; } return n; };
      for (const l of locs.sort((a, b) => depth(a) - depth(b))) {
        try {
          const parent = l.parentId ? byId.get(l.parentId) : null;
          const e = await entryService.create(LOCATION_UID, { name: l.name, slug: l.slug, kind: LOC_LABEL[l.kind] || LOC_LABEL.city, sort_order: l.sortOrder || 0, ...(parent?.entryId ? { parent: parent.entryId } : {}) }, { publish: true, meta: { source: 'hotel-migration' } });
          await l.update({ entryId: e.id, active: true });
          byId.set(l.id, l);
          locations += 1;
        } catch (err) { console.error(`[hotel] location “${l.name}” not moved:`, err.details ? JSON.stringify(err.details) : err.message); }
      }
      if (registry.has(hotelUid)) {
        const cats = new Map((await HotelCategory.findAll()).map((c) => [c.id, c]));
        for (const h of await Hotel.findAll({ where: {}, paranoid: false })) {
          if (!h.entryId) continue;
          const catEntries = (h.categoryIds || []).map((id) => cats.get(id)?.entryId).filter(Boolean);
          const locEntry = h.locationId ? byId.get(h.locationId)?.entryId : null;
          if (!catEntries.length && !locEntry) continue;
          try {
            await entryService.update(hotelUid, h.entryId, { ...(catEntries.length ? { categories: catEntries } : {}), ...(locEntry ? { hotel_location: locEntry } : {}) }, { meta: { source: 'hotel-migration' } });
            hotels += 1;
          } catch (err) { console.error(`[hotel] hotel “${h.name}” links not set:`, err.details ? JSON.stringify(err.details) : err.message); }
        }
      }
    } finally { busy = false; }
    return { categories, locations, hotels };
  }

  /**
   * The booking engine's copy of the categories and locations used to share its tables with the Hotel Category /
   * Hotel Location content types (same table names). It now has its own tables; when they are empty this builds them
   * from the four content types, after removing the rows the engine had written into the content tables
   * (copied first to backups/hotel-taxonomy-cleanup-<time>.json). Returns null when there was nothing to do.
   */
  async function rebuildEngine() {
    if ((await HotelCategory.count({ paranoid: false })) || (await HotelLocation.count({ paranoid: false }))) return null;
    const uids = [...CATEGORY_UIDS, ...LOCATION_UIDS].filter((u) => registry.has(u));
    if (!uids.length) return null;
    const qi = ctx.sequelize.getQueryInterface();
    const removed = {};
    busy = true;
    try {
      // 1. Rows the engine wrote into a content table: they carry entry_id of another entry (a real entry has its own id or none).
      for (const uid of [CATEGORY_UID, LOCATION_UID].filter((u) => registry.has(u))) {
        const table = registry.getModel(uid).getTableName();
        const cols = await qi.describeTable(table).catch(() => ({}));
        if (!cols.entry_id) continue;
        const q = qi.quoteIdentifier(table);
        const [junk] = await ctx.sequelize.query(`SELECT * FROM ${q} WHERE entry_id IS NOT NULL AND entry_id <> id`);
        if (!junk.length) continue;
        removed[uid] = junk;
        const ids = junk.map((r) => r.id);
        for (const s of registry.all()) {
          for (const [field, a] of Object.entries(s.attributes || {})) {
            const link = registry.get(s.uid)?.links?.[field];
            if (a.type === 'relation' && a.target === uid && link) await link.destroy({ where: { targetId: ids } });
          }
        }
        await ctx.sequelize.query(`DELETE FROM ${q} WHERE id IN (:ids)`, { replacements: { ids } });
      }
      if (Object.keys(removed).length) {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const dir = path.join((await import('../../../config/index.js')).default.root, 'backups');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `hotel-taxonomy-cleanup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
        fs.writeFileSync(file, JSON.stringify(removed, null, 2));
        console.log(`[hotel] removed ${Object.values(removed).reduce((n, l) => n + l.length, 0)} stray row(s) from the category / location content tables (copy: ${path.relative(process.cwd(), file)})`);
      }
      // 2. Build the engine copy from every entry (trashed and draft ones too, as inactive rows, so old hotels keep their links).
      let categories = 0; let locations = 0;
      for (const uid of CATEGORY_UIDS.filter((u) => registry.has(u))) {
        for (const r of await registry.getModel(uid).findAll({ attributes: ['id'], paranoid: false, raw: true })) if (await syncCategory(r.id, uid)) categories += 1;
      }
      for (const uid of LOCATION_UIDS.filter((u) => registry.has(u))) {
        for (const r of await registry.getModel(uid).findAll({ attributes: ['id'], paranoid: false, raw: true })) {
          if (!(await HotelLocation.findOne({ where: { entryUid: uid, entryId: r.id } })) && (await syncLocation(r.id, 0, uid))) locations += 1;
        }
      }
      return { categories, locations, removed: Object.values(removed).reduce((n, l) => n + l.length, 0) };
    } finally { busy = false; }
  }

  /**
   * Category / location entries whose "kind" holds an engine code (class, city …) instead of the label of the field
   * (Hotel class, City …) — written while the engine shared these tables. Such an entry could not be saved, edited or
   * duplicated ("Must be one of …"). Turns every code back into its label; nothing to do afterwards.
   */
  async function normalizeKinds() {
    let fixed = 0;
    for (const [uids, labels] of [[CATEGORY_UIDS, KIND_LABEL], [LOCATION_UIDS, LOC_LABEL]]) {
      for (const uid of uids.filter((u) => registry.has(u))) {
        const model = registry.getModel(uid);
        if (!model.rawAttributes.kind) continue;
        for (const [code, label] of Object.entries(labels)) {
          const [n] = await model.update({ kind: label }, { where: { kind: code }, paranoid: false, hooks: false, silent: true });
          fixed += n;
        }
      }
    }
    if (fixed) console.log(`[hotel] ${fixed} category / location entr${fixed === 1 ? 'y' : 'ies'}: "kind" set back to its label (they can be edited again)`);
    return fixed;
  }

  function register() {
    const events = ['entry.afterCreate', 'entry.afterUpdate', 'entry.afterPublish', 'entry.afterUnpublish', 'entry.afterUnschedule', 'entry.afterRestore', 'entry.afterTrash'];
    for (const ev of events) {
      hooks.register(ev, async (p) => {
        if (!ctx.enabled() || busy || ![...CATEGORY_UIDS, ...LOCATION_UIDS].includes(p?.uid)) return;
        const m = CATEGORY_UIDS.includes(p.uid) ? await syncCategory(p.id, p.uid) : await syncLocation(p.id, 0, p.uid);
        if (m) await svc.audit({ action: `${CATEGORY_UIDS.includes(p.uid) ? 'category' : 'location'}.${ev.replace('entry.after', '').toLowerCase()}`, user: p.user, entityType: p.uid, entityId: m.id, entityLabel: m.name, meta: { entryId: p.id, active: m.active } });
      }, { plugin: 'hotel' });
    }
  }

  return { ensureTypes, syncCategory, syncLocation, categoryIdsFor, locationIdFor, migrate, rebuildEngine, normalizeKinds, register, isBusy: () => busy };
}
