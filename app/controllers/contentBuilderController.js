/** Content-Type Builder (Strapi 5-style): UI page + JSON endpoints used by builder.js. */
import contentTypeService from '../services/contentTypeService.js';
import { FIELD_TYPES, RELATION_KINDS, USER_TARGET } from '../services/fieldTypes.js';
import { ICON_GROUPS, EMOJI } from '../services/iconSet.js';

export const contentBuilderController = {
  page(req, res) {
    const types = contentTypeService.list();
    const components = contentTypeService.listComponents();
    let selected = null;
    if (req.query.type) selected = { kind: 'contentType', uid: req.query.type };
    else if (req.query.component) selected = { kind: 'component', uid: req.query.component };
    else if (req.query.new) selected = { kind: 'new', as: req.query.new };
    else if (types[0]) selected = { kind: 'contentType', uid: types[0].uid };

    res.render('builder/index', {
      title: 'Content-Type Builder',
      types,
      components,
      selected,
      builderData: {
        types,
        components,
        selected,
        fieldTypes: FIELD_TYPES,
        iconGroups: ICON_GROUPS,
        emoji: EMOJI,
        relationKinds: RELATION_KINDS,
        relationTargets: [{ uid: USER_TARGET, displayName: 'User (admin::user)' }, ...types.filter((t) => t.kind === 'collectionType').map((t) => ({ uid: t.uid, displayName: t.displayName }))],
      },
    });
  },

  async createType(req, res) {
    // `isSystem` (undeletable) is reserved for seeded types.
    const { isSystem, ...input } = req.body || {};
    void isSystem;
    const schema = await contentTypeService.create(input, { user: req.user });
    res.status(201).json({ data: schema, redirect: `/admin/builder?type=${schema.uid}` });
  },

  async updateType(req, res) {
    const { schema, report } = await contentTypeService.update(req.params.uid, req.body, { user: req.user });
    res.json({ data: schema, report, redirect: `/admin/builder?type=${schema.uid}` });
  },

  /** PUT /admin/builder/order  { order: ["page", "blog", …] } */
  async reorderTypes(req, res) {
    const order = await contentTypeService.reorder(req.body?.order, { user: req.user });
    res.json({ data: order, message: 'Display order saved.' });
  },

  async deleteType(req, res) {
    await contentTypeService.remove(req.params.uid, { user: req.user });
    res.json({ ok: true, redirect: '/admin/builder' });
  },

  async createComponent(req, res) {
    const comp = await contentTypeService.createComponent(req.body, { user: req.user });
    res.status(201).json({ data: comp, redirect: `/admin/builder?component=${encodeURIComponent(comp.uid)}` });
  },

  async updateComponent(req, res) {
    const comp = await contentTypeService.updateComponent(req.params.uid, req.body, { user: req.user });
    res.json({ data: comp, redirect: `/admin/builder?component=${encodeURIComponent(comp.uid)}` });
  },

  async deleteComponent(req, res) {
    await contentTypeService.removeComponent(req.params.uid, { user: req.user });
    res.json({ ok: true, redirect: '/admin/builder' });
  },
};

export default contentBuilderController;
