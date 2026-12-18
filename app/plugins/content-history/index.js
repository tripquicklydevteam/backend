/**
 * Content History plugin — automatic revision snapshots whenever an entry of
 * any content type is created, saved, published, unpublished or restored.
 * Provides a side-by-side comparison view and one-click restore.
 */
import { DataTypes, Model } from 'sequelize';
import { forbidden, notFound } from '../../services/errors.js';

let ContentRevision;

function defineModel(sequelize) {
  class ContentRevisionModel extends Model {}
  ContentRevisionModel.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      contentTypeUid: { type: DataTypes.STRING(120), allowNull: false },
      entryId: { type: DataTypes.INTEGER, allowNull: false },
      version: { type: DataTypes.INTEGER, allowNull: false },
      action: { type: DataTypes.STRING(20), allowNull: false },
      status: { type: DataTypes.STRING(20), allowNull: true },
      data: { type: DataTypes.JSON, allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: true },
      userName: { type: DataTypes.STRING(250), allowNull: true },
      note: { type: DataTypes.STRING(300), allowNull: true },
    },
    {
      sequelize,
      modelName: 'ContentRevision',
      tableName: 'content_revisions',
      updatedAt: false,
      indexes: [{ fields: ['content_type_uid', 'entry_id', 'version'] }],
    },
  );
  return ContentRevisionModel;
}

/** Field-by-field comparison rows for the compare view. */
function compareRows(schema, left, right) {
  return Object.entries(schema.attributes).map(([name, attr]) => {
    const a = left?.[name] ?? null;
    const b = right?.[name] ?? null;
    return { name, type: attr.type, left: a, right: b, changed: JSON.stringify(a) !== JSON.stringify(b) };
  });
}

export default {
  name: 'content-history',
  displayName: 'Content History',
  description: 'Automatic revision snapshots for every entry, side-by-side comparison and one-click restore.',
  version: '1.0.0',
  icon: '🕘',
  settingsUrl: '/admin/plugins/content-history/settings',
  defaultConfig: { maxRevisionsPerEntry: 50, excludedTypes: [] },

  register(ctx) {
    ContentRevision = defineModel(ctx.sequelize);
    ctx.models.ContentRevision = ContentRevision;
  },

  async bootstrap(ctx) {
    const { hooks } = ctx;

    const snapshot = (action) => async ({ uid, id, after, user, meta }) => {
      if (!ctx.enabled() || !after) return;
      if ((ctx.config().excludedTypes || []).includes(uid)) return;
      try {
        const last = await ContentRevision.findOne({ where: { contentTypeUid: uid, entryId: id }, order: [['version', 'DESC']] });
        const effective = meta?.restoredFrom ? 'restore' : action;
        await ContentRevision.create({
          contentTypeUid: uid,
          entryId: id,
          version: (last?.version || 0) + 1,
          action: effective,
          status: after.status || null,
          data: after.data,
          userId: user?.id ?? null,
          userName: user ? [user.firstname, user.lastname].filter(Boolean).join(' ') || user.email : meta?.source === 'api' ? 'API' : 'System',
          note: meta?.restoredFrom ? `Restored from version ${meta.restoredFrom}` : null,
        });
        const max = Number(ctx.config().maxRevisionsPerEntry) || 50;
        const total = await ContentRevision.count({ where: { contentTypeUid: uid, entryId: id } });
        if (total > max) {
          const old = await ContentRevision.findAll({ where: { contentTypeUid: uid, entryId: id }, order: [['version', 'ASC']], limit: total - max, attributes: ['id'] });
          await ContentRevision.destroy({ where: { id: old.map((r) => r.id) } });
        }
      } catch (err) {
        console.error('[content-history] snapshot failed:', err.message);
      }
    };

    hooks.register('entry.afterCreate', snapshot('create'), { plugin: 'content-history' });
    hooks.register('entry.afterUpdate', snapshot('update'), { plugin: 'content-history' });
    hooks.register('entry.afterPublish', snapshot('publish'), { plugin: 'content-history' });
    hooks.register('entry.afterUnpublish', snapshot('unpublish'), { plugin: 'content-history' });
    hooks.register('entry.afterSchedule', snapshot('schedule'), { plugin: 'content-history' });
    hooks.register('entry.afterUnschedule', snapshot('unschedule'), { plugin: 'content-history' });

    // History drawer in the entry editor.
    hooks.register('entry.editorPanels', async ({ uid, id }) => {
      if (!ctx.enabled()) return null;
      const revisions = await ContentRevision.findAll({
        where: { contentTypeUid: uid, entryId: id },
        order: [['version', 'DESC']],
        limit: 50,
        attributes: ['id', 'version', 'action', 'status', 'userName', 'note', 'createdAt'],
      });
      return { id: 'history', title: 'History', partial: 'plugins/content-history/drawer', data: { uid, id, revisions } };
    }, { plugin: 'content-history' });
  },

  routes(router, ctx) {
    const { permissionService, entryService, registry } = ctx;

    async function load(req, action) {
      const schema = registry.getSchema(req.params.uid);
      if (!schema) throw notFound('Content type');
      const row = await entryService.findRow(req.params.uid, req.params.entryId);
      if (!row) throw notFound('Entry');
      if (!(await permissionService.can(req.user, action, schema.uid, row))) throw forbidden();
      return { schema, row };
    }

    router.get('/settings', async (req, res) => {
      if (!(await permissionService.can(req.user, 'manage', 'plugins'))) throw forbidden();
      const total = await ContentRevision.count();
      res.render(ctx.view('settings'), { title: 'Content History settings', cfg: ctx.config(), enabled: ctx.enabled(), types: registry.all(), total });
    });

    router.post('/settings', async (req, res) => {
      if (!(await permissionService.can(req.user, 'manage', 'plugins'))) throw forbidden();
      await ctx.setConfig({
        maxRevisionsPerEntry: Math.max(1, Math.min(1000, Number(req.body.maxRevisionsPerEntry) || 50)),
        excludedTypes: [].concat(req.body.excludedTypes || []).filter((uid) => registry.has(uid)),
      });
      req.flash('success', 'Content history settings saved.');
      res.redirect('/admin/plugins/content-history/settings');
    });

    /** Side-by-side compare: ?a=<revisionId>&b=<revisionId|current> */
    router.get('/:uid/:entryId/compare', async (req, res) => {
      const { schema, row } = await load(req, 'read');
      const revisions = await ContentRevision.findAll({ where: { contentTypeUid: schema.uid, entryId: row.id }, order: [['version', 'DESC']] });
      if (!revisions.length) throw notFound('Revisions');
      const current = await entryService.getRaw(schema.uid, row.id);
      const left = revisions.find((r) => String(r.id) === String(req.query.a)) || revisions[1] || revisions[0];
      const rightRev = req.query.b && req.query.b !== 'current' ? revisions.find((r) => String(r.id) === String(req.query.b)) : null;
      const right = rightRev ? { label: `Version ${rightRev.version}`, data: rightRev.data, rev: rightRev } : { label: 'Current', data: current.data, rev: null };
      res.render(ctx.view('compare'), {
        title: `Compare · ${schema.displayName} #${row.id}`,
        schema,
        entryId: row.id,
        revisions,
        left: { label: `Version ${left.version}`, data: left.data, rev: left },
        right,
        rows: compareRows(schema, left.data, right.data),
        canRestore: await permissionService.can(req.user, 'update', schema.uid, row),
      });
    });

    router.get('/:uid/:entryId/revisions/:revisionId', async (req, res) => {
      const { schema, row } = await load(req, 'read');
      const rev = await ContentRevision.findOne({ where: { id: req.params.revisionId, contentTypeUid: schema.uid, entryId: row.id } });
      if (!rev) throw notFound('Revision');
      res.json({ data: rev });
    });

    router.post('/:uid/:entryId/restore/:revisionId', async (req, res) => {
      const { schema, row } = await load(req, 'update');
      const rev = await ContentRevision.findOne({ where: { id: req.params.revisionId, contentTypeUid: schema.uid, entryId: row.id } });
      if (!rev) throw notFound('Revision');
      await entryService.update(schema.uid, row.id, rev.data, { user: req.user, meta: { source: 'admin', restoredFrom: rev.version } });
      req.flash('success', `Version ${rev.version} restored (saved as draft changes).`);
      res.redirect(`/admin/content/${schema.uid}${schema.kind === 'singleType' ? '' : `/${row.id}`}`);
    });
  },
};
