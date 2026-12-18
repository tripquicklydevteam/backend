/**
 * Dynamic Model Registry
 * ──────────────────────
 * Keeps one runtime Sequelize model per ContentType (plus one model per link
 * table) in memory. Models are (re)defined whenever a schema changes, so new
 * content types become queryable — and exposed on the REST API — instantly,
 * without restarting the server.
 *
 * Sequelize's Model.init() replaces an existing model with the same name in the
 * ModelManager, which makes redefinition safe.
 */
import { DataTypes } from 'sequelize';
import sequelize, { physicalTable } from '../config/database.js';
import { ContentType, Component } from './index.js';
import { columnDefinition, columnName, LINK_RELATIONS, linkTableName } from '../services/fieldTypes.js';

/** @type {Map<string, {schema: object, model: import('sequelize').ModelStatic<any>, links: Record<string, import('sequelize').ModelStatic<any>>}>} */
const entries = new Map();
/** @type {Map<string, object>} component uid → plain component schema */
const components = new Map();

const modelNameFor = (uid) => `ct_${uid.replace(/[^a-z0-9]/gi, '_')}`;

/** System columns shared by every dynamic table (QueryInterface format, physical names). */
export function systemColumns(schema) {
  const cols = {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    created_by_id: { type: DataTypes.INTEGER, allowNull: true },
    updated_by_id: { type: DataTypes.INTEGER, allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
    // Trash (soft delete): rows with deleted_at set are hidden everywhere except the Trash.
    deleted_at: { type: DataTypes.DATE, allowNull: true },
    deleted_by_id: { type: DataTypes.INTEGER, allowNull: true },
  };
  if (schema.draftAndPublish) {
    cols.status = { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' };
    cols.published_at = { type: DataTypes.DATE, allowNull: true };
    // Scheduled publishing (status "scheduled" until scheduled_at, then published automatically).
    cols.scheduled_at = { type: DataTypes.DATE, allowNull: true };
  }
  // "Featured post" flag for every collection type (toggled from the list table).
  if (schema.kind !== 'singleType') cols.is_featured = { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false };
  return cols;
}

/** Link table columns (QueryInterface format). */
export function linkColumns() {
  return {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    entity_id: { type: DataTypes.INTEGER, allowNull: false },
    target_id: { type: DataTypes.INTEGER, allowNull: false },
    position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  };
}

function buildModel(schema) {
  const attrs = {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by_id' },
    updatedById: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by_id' },
    deletedById: { type: DataTypes.INTEGER, allowNull: true, field: 'deleted_by_id' },
  };
  if (schema.draftAndPublish) {
    attrs.status = { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' };
    attrs.publishedAt = { type: DataTypes.DATE, allowNull: true, field: 'published_at' };
    attrs.scheduledAt = { type: DataTypes.DATE, allowNull: true, field: 'scheduled_at' };
  }
  if (schema.kind !== 'singleType') attrs.isFeatured = { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_featured' };
  for (const [name, attr] of Object.entries(schema.attributes || {})) {
    const col = columnName(name, attr);
    if (!col) continue;
    attrs[col] = { ...columnDefinition(attr), field: col };
  }

  const model = sequelize.define(modelNameFor(schema.uid), attrs, {
    tableName: physicalTable(schema.collectionName),
    timestamps: true,
    underscored: true,
    // Trash: destroy() only sets deleted_at; every query skips trashed rows
    // unless it passes { paranoid: false }. destroy({ force: true }) really deletes.
    paranoid: true,
    deletedAt: 'deletedAt',
  });
  // Tag the model so global hooks (audit log) can recognise dynamic content.
  model.contentTypeUid = schema.uid;

  const links = {};
  for (const [name, attr] of Object.entries(schema.attributes || {})) {
    if (attr.type === 'relation' && LINK_RELATIONS.has(attr.relation)) {
      const linkModel = sequelize.define(
        `${modelNameFor(schema.uid)}__${name}`,
        {
          id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
          entityId: { type: DataTypes.INTEGER, allowNull: false, field: 'entity_id' },
          targetId: { type: DataTypes.INTEGER, allowNull: false, field: 'target_id' },
          position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        { tableName: physicalTable(linkTableName(schema.collectionName, name)), timestamps: false },
      );
      linkModel.isLinkModel = true;
      links[name] = linkModel;
    }
  }
  return { model, links };
}

/** Plain-object schema from a ContentType instance. */
export function toSchema(ct) {
  const plain = typeof ct.get === 'function' ? ct.get({ plain: true }) : ct;
  return {
    id: plain.id,
    uid: plain.uid,
    kind: plain.kind,
    displayName: plain.displayName,
    singularName: plain.singularName,
    pluralName: plain.pluralName,
    collectionName: plain.collectionName,
    description: plain.description,
    icon: plain.icon,
    draftAndPublish: Boolean(plain.draftAndPublish),
    isSystem: Boolean(plain.isSystem),
    position: Number(plain.position) || 0,
    attributes: plain.attributes || {},
  };
}

export const registry = {
  /** (Re)register a content type in memory. */
  register(ct) {
    const schema = toSchema(ct);
    const existing = entries.get(schema.uid);
    if (existing) this.unregister(schema.uid);
    const { model, links } = buildModel(schema);
    entries.set(schema.uid, { schema, model, links });
    return entries.get(schema.uid);
  },

  unregister(uid) {
    const entry = entries.get(uid);
    if (!entry) return;
    for (const link of Object.values(entry.links)) {
      if (sequelize.isDefined(link.name)) sequelize.modelManager.removeModel(link);
    }
    if (sequelize.isDefined(entry.model.name)) sequelize.modelManager.removeModel(entry.model);
    entries.delete(uid);
  },

  get(uid) {
    return entries.get(uid) || null;
  },

  has(uid) {
    return entries.has(uid);
  },

  getModel(uid) {
    return entries.get(uid)?.model || null;
  },

  getSchema(uid) {
    return entries.get(uid)?.schema || null;
  },

  /** Find by plural (collection) or singular (single type) API name. */
  findByApiName(name) {
    for (const entry of entries.values()) {
      const s = entry.schema;
      if (s.kind === 'collectionType' && s.pluralName === name) return entry;
      if (s.kind === 'singleType' && s.singularName === name) return entry;
    }
    return null;
  },

  all() {
    return [...entries.values()]
      .map((e) => e.schema)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.displayName.localeCompare(b.displayName));
  },

  /** Update the in-memory display order without rebuilding models. */
  setPosition(uid, position) {
    const entry = entries.get(uid);
    if (entry) entry.schema.position = position;
  },

  // ── Components ─────────────────────────────────────────────────────────────
  setComponent(comp) {
    const plain = typeof comp.get === 'function' ? comp.get({ plain: true }) : comp;
    components.set(plain.uid, plain);
  },
  removeComponent(uid) {
    components.delete(uid);
  },
  getComponent(uid) {
    return components.get(uid) || null;
  },
  allComponents() {
    return [...components.values()].sort((a, b) => a.uid.localeCompare(b.uid));
  },

  /** Load every ContentType + Component from the DB at boot. */
  async loadAll() {
    for (const uid of [...entries.keys()]) this.unregister(uid);
    components.clear();
    const [types, comps] = await Promise.all([ContentType.findAll(), Component.findAll()]);
    comps.forEach((c) => this.setComponent(c));
    types.forEach((t) => this.register(t));
    return { types: types.length, components: comps.length };
  },
};

export default registry;
