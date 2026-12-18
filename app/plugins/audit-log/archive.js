/**
 * Audit Log archive
 * ─────────────────
 * The live table (audit_logs) keeps the last 180 days. Entries older than that are MOVED (never deleted)
 * into archive tables — one table per 180-day period, created automatically when the first entry of that
 * period is archived:
 *
 *   audit_logs_archive_20260108   entries of 8 Jan 2026 – 6 Jul 2026
 *   audit_logs_archive_20260707   entries of 7 Jul 2026 – 2 Jan 2027   … and so on, every 180 days.
 *
 * Periods are fixed 180-day blocks counted from 1 Jan 1970 (UTC), so the same entry always lands in the same
 * table, whenever the job runs. The registry table (audit_log_archives) lists every archive table with its
 * period and number of entries; the Audit Log page can browse and export each one (read-only).
 */
import { DataTypes, Model, Op } from 'sequelize';

export const LIVE_DAYS = 180;
export const PERIOD_DAYS = 180;
const DAY = 86_400_000;
const BATCH = 1000;

const ymd = (d) => d.toISOString().slice(0, 10);
/** The 180-day period an instant belongs to → { stamp: 'YYYYMMDD', start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }. */
export function periodOf(when) {
  const t = new Date(when).getTime();
  const index = Math.floor(t / DAY / PERIOD_DAYS);
  const start = new Date(index * PERIOD_DAYS * DAY);
  const end = new Date((index + 1) * PERIOD_DAYS * DAY - DAY);
  return { stamp: ymd(start).replace(/-/g, ''), start: ymd(start), end: ymd(end) };
}

export function defineRegistry(sequelize) {
  class AuditLogArchive extends Model {}
  AuditLogArchive.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    stamp: { type: DataTypes.STRING(8), allowNull: false, unique: true },
    archiveTable: { type: DataTypes.STRING(120), allowNull: false },
    periodStart: { type: DataTypes.DATEONLY, allowNull: false },
    periodEnd: { type: DataTypes.DATEONLY, allowNull: false },
    rowCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lastMovedAt: { type: DataTypes.DATE, allowNull: true },
  }, { sequelize, modelName: 'AuditLogArchive', tableName: 'audit_log_archives' });
  return AuditLogArchive;
}

export function createArchiver({ sequelize, AuditLog, Registry, attributes, indexes, log = console }) {
  const models = new Map();

  /** Model of one archive table (defined once, table created if missing). */
  async function modelFor(stamp, { create = false } = {}) {
    if (!/^\d{8}$/.test(String(stamp))) return null;
    if (models.has(stamp)) return models.get(stamp);
    if (!create && !(await Registry.findOne({ where: { stamp } }))) return null;
    class ArchiveModel extends Model {}
    ArchiveModel.init(attributes(), {
      sequelize, modelName: `AuditLogArchive${stamp}`, tableName: `audit_logs_archive_${stamp}`, updatedAt: false,
      indexes: indexes.map((ix) => ({ ...ix, name: `audit_arch_${stamp}_${ix.fields.join('_')}` })),
    });
    ArchiveModel.isArchive = true; // not touched by the additive column migration
    await ArchiveModel.sync();
    models.set(stamp, ArchiveModel);
    return ArchiveModel;
  }

  async function ensure(period) {
    const M = await modelFor(period.stamp, { create: true });
    const [row] = await Registry.findOrCreate({
      where: { stamp: period.stamp },
      defaults: { stamp: period.stamp, archiveTable: M.getTableName(), periodStart: period.start, periodEnd: period.end, rowCount: 0 },
    });
    return { M, row };
  }

  /**
   * Move every entry older than LIVE_DAYS into its period's archive table, in batches.
   * Each batch is copied and removed from the live table in one transaction (nothing is lost if it fails).
   */
  let running = false;
  async function run({ now = new Date(), maxBatches = 200 } = {}) {
    if (running) return { moved: 0, skipped: true };
    running = true;
    let moved = 0;
    const tables = new Set();
    try {
      const cutoff = new Date(now.getTime() - LIVE_DAYS * DAY);
      for (let i = 0; i < maxBatches; i += 1) {
        const rows = await AuditLog.findAll({ where: { createdAt: { [Op.lt]: cutoff } }, order: [['id', 'ASC']], limit: BATCH });
        if (!rows.length) break;
        const groups = new Map();
        for (const r of rows) {
          const p = periodOf(r.createdAt);
          if (!groups.has(p.stamp)) groups.set(p.stamp, { period: p, rows: [] });
          groups.get(p.stamp).rows.push(r.get({ plain: true }));
        }
        for (const { period, rows: list } of groups.values()) {
          const { M, row } = await ensure(period);
          await sequelize.transaction(async (transaction) => {
            // Same id and time as in the live table; an entry already copied by an interrupted run is not copied twice.
            const have = new Set((await M.findAll({ where: { id: list.map((x) => x.id) }, attributes: ['id'], transaction })).map((x) => x.id));
            const fresh = list.filter((x) => !have.has(x.id));
            if (fresh.length) await M.bulkCreate(fresh, { transaction, hooks: false, silent: true });
            await AuditLog.destroy({ where: { id: list.map((x) => x.id) }, transaction, hooks: false });
            await row.update({ rowCount: (row.rowCount || 0) + fresh.length, lastMovedAt: new Date() }, { transaction });
          });
          moved += list.length;
          tables.add(M.getTableName());
        }
        if (rows.length < BATCH) break;
      }
      if (moved) log.log?.(`[audit-log] moved ${moved} entr${moved === 1 ? 'y' : 'ies'} older than ${LIVE_DAYS} days to ${[...tables].join(', ')}`);
      return { moved, tables: [...tables] };
    } finally {
      running = false;
    }
  }

  const list = () => Registry.findAll({ order: [['periodStart', 'DESC']] });

  return { run, list, modelFor, periodOf };
}
