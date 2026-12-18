/**
 * Field type catalogue for the Content-Type Builder.
 * Single source of truth for: UI metadata, DB column mapping and value coercion.
 */
import { DataTypes } from 'sequelize';

export const RELATION_KINDS = ['oneToOne', 'manyToOne', 'oneToMany', 'manyToMany'];
/** Relations stored as a foreign-key column on the owning table. */
export const FK_RELATIONS = new Set(['oneToOne', 'manyToOne']);
/** Relations stored in a link (join) table. */
export const LINK_RELATIONS = new Set(['oneToMany', 'manyToMany']);

/** The admin user model can be a relation target (e.g. Blog.author). */
export const USER_TARGET = 'admin::user';

/** Column names managed by the system on every dynamic table. */
export const RESERVED_FIELD_NAMES = new Set([
  'id', 'created_at', 'updated_at', 'published_at', 'status', 'created_by_id', 'updated_by_id',
  'createdat', 'updatedat', 'publishedat', 'createdbyid', 'updatedbyid', 'locale', 'document_id',
  'is_featured', 'isfeatured', 'scheduled_at', 'deleted_at', 'deleted_by_id',
]);

export const FIELD_NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;

export const FIELD_TYPES = {
  string: { label: 'Short text', group: 'Text', icon: 'Aa', description: 'Titles, names, short labels' },
  text: { label: 'Long text', group: 'Text', icon: '¶', description: 'Descriptions, excerpts' },
  richtext: { label: 'Rich text', group: 'Text', icon: 'R', description: 'WYSIWYG HTML or Markdown' },
  email: { label: 'Email', group: 'Text', icon: '@', description: 'Validated email address' },
  uid: { label: 'UID', group: 'Text', icon: '#', description: 'Unique slug generated from a field' },
  integer: { label: 'Integer', group: 'Number', icon: '1', description: 'Whole number' },
  biginteger: { label: 'Big integer', group: 'Number', icon: '10⁹', description: 'Large whole number' },
  decimal: { label: 'Decimal', group: 'Number', icon: '1.0', description: 'Fixed precision (prices)' },
  float: { label: 'Float', group: 'Number', icon: '≈', description: 'Floating point number' },
  boolean: { label: 'Boolean', group: 'Logic', icon: '◐', description: 'Yes / no toggle' },
  enumeration: { label: 'Enumeration', group: 'Logic', icon: '☰', description: 'One value (dropdown) or many (checkboxes) from a list' },
  date: { label: 'Date', group: 'Date', icon: '📅', description: 'Calendar date' },
  datetime: { label: 'Date & time', group: 'Date', icon: '🕑', description: 'Timestamp' },
  time: { label: 'Time', group: 'Date', icon: '⏱', description: 'Time of day' },
  daterange: { label: 'Date range', group: 'Date', icon: '↔', description: 'Start & end date in one field (end ≥ start)' },
  media: { label: 'Media', group: 'Assets', icon: '🖼', description: 'Single or multiple files' },
  json: { label: 'JSON', group: 'Advanced', icon: '{}', description: 'Arbitrary JSON data' },
  relation: { label: 'Relation', group: 'Advanced', icon: '⇄', description: 'Link to another content type' },
  component: { label: 'Component', group: 'Advanced', icon: '▣', description: 'Reusable field group' },
  dynamiczone: { label: 'Dynamic zone', group: 'Blocks', icon: '◫', description: 'Page-builder area: editors mix, add & reorder components' },
};

/** Types that may not be used inside a component (same rules as Strapi). Nested components ARE allowed. */
export const COMPONENT_FORBIDDEN_TYPES = new Set(['relation', 'uid', 'dynamiczone']);

/** Maximum component nesting depth (component → component → …). */
export const MAX_COMPONENT_DEPTH = 5;

/** DB column name for a field (null when the field lives in a link table). */
export function columnName(name, attr) {
  if (attr.type === 'relation') return FK_RELATIONS.has(attr.relation) ? `${name}_id` : null;
  return name;
}

/**
 * Sequelize/QueryInterface column definition for an attribute.
 * All user columns are nullable at the DB level — "required" is enforced in the
 * application layer so that fields can be added to tables that already hold rows.
 */
export function columnDefinition(attr) {
  switch (attr.type) {
    case 'enumeration':
      // Multiple-select enumerations store an array of values.
      if (attr.multiple) return { type: DataTypes.JSON, allowNull: true };
      return { type: DataTypes.STRING(255), allowNull: true };
    case 'string':
    case 'email':
    case 'uid':
      return { type: DataTypes.STRING(attr.maxLength && attr.maxLength <= 1000 ? Math.max(attr.maxLength, 1) : 255), allowNull: true };
    case 'text':
      return { type: DataTypes.TEXT, allowNull: true };
    case 'richtext':
      return { type: DataTypes.TEXT('long'), allowNull: true };
    case 'integer':
      return { type: DataTypes.INTEGER, allowNull: true };
    case 'biginteger':
      return { type: DataTypes.BIGINT, allowNull: true };
    case 'decimal':
      return { type: DataTypes.DECIMAL(12, 2), allowNull: true };
    case 'float':
      return { type: DataTypes.FLOAT, allowNull: true };
    case 'boolean':
      return { type: DataTypes.BOOLEAN, allowNull: true };
    case 'date':
      return { type: DataTypes.DATEONLY, allowNull: true };
    case 'datetime':
      return { type: DataTypes.DATE, allowNull: true };
    case 'time':
      return { type: DataTypes.TIME, allowNull: true };
    case 'json':
    case 'daterange': // { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" }
    case 'component':
    case 'dynamiczone': // ordered array of { __component, ...fields }
      return { type: DataTypes.JSON, allowNull: true };
    case 'media':
      return attr.multiple ? { type: DataTypes.JSON, allowNull: true } : { type: DataTypes.INTEGER, allowNull: true };
    case 'relation':
      return FK_RELATIONS.has(attr.relation) ? { type: DataTypes.INTEGER, allowNull: true } : null;
    default:
      throw new Error(`Unknown field type "${attr.type}"`);
  }
}

/** Signature used to detect a column type change between two schema versions. */
export function columnSignature(attr) {
  const def = columnDefinition(attr);
  if (!def) return null;
  return `${attr.type}|${attr.type === 'media' ? Boolean(attr.multiple) : ''}|${def.type.key}|${def.type._length ?? ''}`;
}

/** Logical link-table name for a link relation. */
export function linkTableName(collectionName, field) {
  return `${collectionName}_${field}_lnk`;
}

/** Default value from the schema (used when a value is omitted on create). */
export function defaultValueFor(attr) {
  if (attr.default === undefined || attr.default === null || attr.default === '') return undefined;
  return attr.default;
}
