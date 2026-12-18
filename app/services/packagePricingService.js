/**
 * Package pricing — one logic for both package types.
 *
 *   Group Package    → component travel.dynamic-pricing
 *   Personal Package → component travel.dynamic-pricing-pp
 *
 * dynamic-pricing-pp always mirrors the fields and rules of dynamic-pricing
 * (package booking date, booking window start/end with "before booking date"
 * and "after the previous row" rules). Extra fields added to
 * dynamic-pricing-pp in the builder are kept.
 */
import registry from '../models/registry.js';
import hooks from './hooks.js';
import contentTypeService from './contentTypeService.js';

export const PRICING_COMPONENTS = {
  'group-package': 'travel.dynamic-pricing',
  'personal-package': 'travel.dynamic-pricing-pp',
};
const MASTER = 'travel.dynamic-pricing';
/** Fields that used to be in both components; never kept as dynamic-pricing-pp "extras". */
const RETIRED = ['price', 'old_price'];
const MIRROR = 'travel.dynamic-pricing-pp';

const log = (...a) => console.log('[pricing]', ...a);
const toList = (attrs) => Object.entries(attrs || {}).map(([name, a]) => ({ name, ...a }));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

let syncing = false;

const packagePricingService = {
  PRICING_COMPONENTS,

  /** Make dynamic-pricing-pp match dynamic-pricing. Returns true when it changed. */
  async mirrorComponent() {
    const master = registry.getComponent(MASTER);
    const mirror = registry.getComponent(MIRROR);
    if (!master || !mirror) return false;
    const m = master.attributes || {};
    const p = mirror.attributes || {};
    const changed = Object.keys(m).some((k) => !same(m[k], p[k])) || RETIRED.some((k) => p[k] && !m[k]);
    if (!changed) return false;
    const extras = Object.keys(p).filter((k) => !m[k] && !RETIRED.includes(k));
    const attributes = [...toList(m), ...extras.map((name) => ({ name, ...p[name] }))];
    await contentTypeService.updateComponent(MIRROR, { displayName: mirror.displayName, description: mirror.description, icon: mirror.icon, attributes });
    log('dynamic-pricing-pp now has the same fields and rules as dynamic-pricing');
    return true;
  },

  /**
   * Each package type uses its own pricing component: if a type points at the
   * other one (e.g. Personal Package using dynamic-pricing), repoint it.
   * Safe: component values are stored as JSON with the same field names.
   */
  async fixTypeComponents() {
    for (const [uid, want] of Object.entries(PRICING_COMPONENTS)) {
      const schema = registry.getSchema(uid);
      if (!schema || !registry.getComponent(want)) continue;
      const wrong = Object.values(PRICING_COMPONENTS).filter((c) => c !== want);
      const list = toList(schema.attributes);
      let changed = false;
      for (const a of list) {
        if (a.type === 'component' && wrong.includes(a.component)) {
          a.component = want;
          a.repeatable = true;
          changed = true;
        }
      }
      if (!changed) continue;
      await contentTypeService.update(uid, { displayName: schema.displayName, description: schema.description, icon: schema.icon, draftAndPublish: schema.draftAndPublish, attributes: list });
      log(`${schema.displayName} now uses ${want}`);
    }
  },

  async sync() {
    if (syncing) return;
    syncing = true;
    try {
      await this.mirrorComponent();
      await this.fixTypeComponents();
    } finally {
      syncing = false;
    }
  },

  /** Editing dynamic-pricing in the builder updates dynamic-pricing-pp right away. */
  registerHooks() {
    hooks.register('schema.changed', async ({ kind, uid }) => {
      if (kind !== 'component' || (uid !== MASTER && uid !== MIRROR)) return;
      await packagePricingService.sync();
    }, { plugin: 'core', priority: 60 });
  },
};

export default packagePricingService;
