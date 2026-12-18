/**
 * Admin-driven order of items in a dynamic zone or a repeatable component.
 *
 * Content-Type Builder setting on the field:  sortBy: { field, dir }   (absent = manual order)
 *  - manual: the order editors set (drag & drop, ↑ ↓ or a position number) is kept as saved.
 *  - automatic: items are sorted by `field` ('asc' | 'desc') when an entry is saved and when the API reads it.
 *    In a dynamic zone, field '__component' sorts by component type, following the admin's component list order.
 * Empty values always go last. The sort is stable: equal values keep the editor's order.
 * The same rules run in the browser (public/js/editor.js) so editors see the final order while typing.
 */

/** Field types that an automatic order can use. */
export const SORTABLE_TYPES = new Set(['string', 'text', 'email', 'uid', 'integer', 'biginteger', 'decimal', 'float', 'date', 'datetime', 'time', 'boolean', 'enumeration']);
const NUMERIC = new Set(['integer', 'biginteger', 'decimal', 'float']);

export const isSortableAttr = (a) => Boolean(a) && SORTABLE_TYPES.has(a.type) && !(a.type === 'enumeration' && a.multiple);

/** Is this field set up for an automatic order? */
export const hasAutoOrder = (attr) => Boolean(attr?.sortBy?.field) && (attr.type === 'dynamiczone' || (attr.type === 'component' && attr.repeatable));

const empty = (v) => v === null || v === undefined || v === '';

function keyOf(item, attr, getComponent) {
  const field = attr.sortBy.field;
  if (field === '__component') {
    const i = (attr.components || []).indexOf(item?.__component);
    return { kind: 'num', v: i === -1 ? null : i };
  }
  const compUid = attr.type === 'dynamiczone' ? item?.__component : attr.component;
  const fa = getComponent(compUid)?.attributes?.[field];
  if (!isSortableAttr(fa)) return { kind: 'num', v: null }; // field not in this component → last
  const v = item?.[field];
  if (empty(v)) return { kind: 'num', v: null };
  if (NUMERIC.has(fa.type)) { const n = Number(v); return { kind: 'num', v: Number.isFinite(n) ? n : null }; }
  if (fa.type === 'boolean') return { kind: 'num', v: v === true || v === 'true' || v === 1 ? 1 : 0 };
  if (fa.type === 'enumeration') { const i = (fa.enum || []).indexOf(v); return i === -1 ? { kind: 'str', v: String(v) } : { kind: 'num', v: i }; }
  return { kind: 'str', v: String(v) }; // text, dates (ISO strings sort correctly), times
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * Return the items in the admin-defined order (new array; items are not changed).
 * @param {Array} items
 * @param {object} attr          the dynamic zone / repeatable component attribute
 * @param {(uid:string)=>object} getComponent   component schema lookup
 */
export function sortItems(items, attr, getComponent) {
  if (!Array.isArray(items) || !hasAutoOrder(attr)) return items;
  const desc = attr.sortBy.dir === 'desc';
  return items
    .map((item, i) => ({ item, i, k: keyOf(item, attr, getComponent) }))
    .sort((a, b) => {
      const ae = a.k.v === null; const be = b.k.v === null;
      if (ae || be) return ae === be ? a.i - b.i : ae ? 1 : -1; // empty last, whatever the direction
      let c;
      if (a.k.kind === 'num' && b.k.kind === 'num') c = a.k.v - b.k.v;
      else c = collator.compare(String(a.k.v), String(b.k.v));
      if (desc) c = -c;
      return c || a.i - b.i;
    })
    .map((x) => x.item);
}

/** Validate a sortBy setting for the builder. Returns an error message or null; writes attr.sortBy when valid. */
export function normalizeSortBy(raw, attr, getComponent) {
  delete attr.sortBy;
  if (!raw || typeof raw !== 'object' || !raw.field) return null;
  const field = String(raw.field);
  const dir = raw.dir === 'desc' ? 'desc' : 'asc';
  if (attr.type === 'component') {
    if (!attr.repeatable) return null; // a single component has nothing to order
    if (!isSortableAttr(getComponent(attr.component)?.attributes?.[field])) return `"${field}" cannot be used to sort: pick a text, number, date, time, yes/no or single-choice field of the component.`;
  } else if (attr.type === 'dynamiczone') {
    if (field !== '__component' && !(attr.components || []).some((u) => isSortableAttr(getComponent(u)?.attributes?.[field]))) {
      return `"${field}" cannot be used to sort: none of the chosen components has it as a text, number, date, time, yes/no or single-choice field.`;
    }
  } else return null;
  attr.sortBy = { field, dir };
  return null;
}

export default { SORTABLE_TYPES, isSortableAttr, hasAutoOrder, sortItems, normalizeSortBy };
