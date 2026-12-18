/**
 * Publishing scheduler (WordPress-style "Schedule").
 * Every minute, entries with status "scheduled" whose scheduled_at has passed
 * are published. Runs once at start-up too, so schedules missed while the
 * server was down are published as soon as it is back.
 */
import entryService from './entryService.js';

const INTERVAL_MS = 60_000;
let timer = null;
let running = false;

export const schedulerService = {
  async tick() {
    if (running) return null; // never overlap
    running = true;
    try {
      const report = await entryService.publishDue(new Date());
      if (report.published.length) console.log(`[scheduler] published ${report.published.map((p) => `${p.uid}#${p.id}`).join(', ')}`);
      if (report.failed.length) console.warn(`[scheduler] missed schedule → back to draft: ${report.failed.map((f) => `${f.uid}#${f.id} (${f.reason})`).join(', ')}`);
      return report;
    } catch (err) {
      console.error('[scheduler] run failed:', err.message);
      return null;
    } finally {
      running = false;
    }
  },

  start() {
    if (timer) return;
    this.tick();
    // Align to the start of each minute so "10:30" publishes at ~10:30:00.
    const delay = INTERVAL_MS - (Date.now() % INTERVAL_MS) + 500;
    setTimeout(() => {
      this.tick();
      timer = setInterval(() => this.tick(), INTERVAL_MS);
      timer.unref();
    }, delay).unref();
  },
};

export default schedulerService;
