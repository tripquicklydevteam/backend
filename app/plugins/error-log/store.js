/**
 * Error Log file store.
 *
 * One file per day: <dir>/error-YYYY-MM-DD.log (the day in the app's time zone).
 * Each line is one JSON entry, so the file stays readable as text and easy to parse.
 * Files older than the retention period are deleted by cleanup().
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const FILE_RE = /^error-(\d{4}-\d{2}-\d{2})\.log$/;
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function createStore({ dir, timezone, maxFileBytes = () => 50 * 1024 * 1024 }) {
  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayOf = (d = new Date()) => dayFmt.format(d);
  const fileFor = (day) => {
    if (!DAY_RE.test(String(day))) throw new Error('Invalid day');
    return path.join(dir, `error-${day}.log`);
  };
  const newId = () => crypto.randomBytes(4).toString('hex');

  let queue = Promise.resolve();
  let dirReady = false;
  const full = new Set(); // days that reached the size cap (one notice line each)
  const cache = new Map(); // day → { key, entries }

  const ensureDir = async () => {
    if (dirReady) return;
    await fsp.mkdir(dir, { recursive: true });
    dirReady = true;
  };

  /** Append an entry (never throws). Returns the entry with its id and time. */
  function write(entry) {
    const e = { id: entry.id || newId(), time: new Date().toISOString(), ...entry };
    const day = dayOf(new Date(e.time));
    queue = queue.then(async () => {
      await ensureDir();
      const file = fileFor(day);
      const size = await fsp.stat(file).then((s) => s.size).catch(() => 0);
      if (size >= maxFileBytes()) {
        if (full.has(day)) return;
        full.add(day);
        const note = { id: newId(), time: new Date().toISOString(), level: 'warning', kind: 'system', message: `Error log for ${day} reached its size limit — later errors of this day are not written.` };
        await fsp.appendFile(file, `${JSON.stringify(note)}\n`, 'utf8');
        return;
      }
      await fsp.appendFile(file, `${JSON.stringify(e)}\n`, 'utf8');
    }).catch(() => {}); // the log must never break the app
    return e;
  }

  /** Synchronous append — for the last words of a crashing process. */
  function writeSync(entry) {
    try {
      const e = { id: newId(), time: new Date().toISOString(), ...entry };
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(fileFor(dayOf(new Date(e.time))), `${JSON.stringify(e)}\n`, 'utf8');
      return e;
    } catch {
      return null;
    }
  }

  /** Every day file, newest first: [{ day, file, name, size, mtime }]. */
  async function files() {
    const names = await fsp.readdir(dir).catch(() => []);
    const out = [];
    for (const name of names) {
      const m = FILE_RE.exec(name);
      if (!m) continue;
      const st = await fsp.stat(path.join(dir, name)).catch(() => null);
      if (st) out.push({ day: m[1], name, file: path.join(dir, name), size: st.size, mtime: st.mtime });
    }
    return out.sort((a, b) => b.day.localeCompare(a.day));
  }

  /** Entries of one day, in file order, each with its line number. Cached until the file changes. */
  async function read(day) {
    const file = fileFor(day);
    const st = await fsp.stat(file).catch(() => null);
    if (!st) return [];
    const key = `${st.size}:${st.mtimeMs}`;
    const hit = cache.get(day);
    if (hit && hit.key === key) return hit.entries;
    const text = await fsp.readFile(file, 'utf8');
    const entries = [];
    text.split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      try {
        const e = JSON.parse(line);
        entries.push({ ...e, day, line: i + 1 });
      } catch {
        entries.push({ day, line: i + 1, level: 'error', kind: 'raw', message: line.slice(0, 2000), time: null });
      }
    });
    if (cache.size > 40) cache.clear();
    cache.set(day, { key, entries });
    return entries;
  }

  async function remove(day) {
    cache.delete(day);
    full.delete(day);
    await fsp.unlink(fileFor(day)).catch((err) => { if (err.code !== 'ENOENT') throw err; });
  }

  /** Delete day files older than `days` days. Returns the days deleted. */
  async function cleanup(days) {
    const keep = Math.max(1, Number(days) || 180);
    const cutoff = dayOf(new Date(Date.now() - keep * 86_400_000));
    const removed = [];
    for (const f of await files()) {
      if (f.day < cutoff) {
        await remove(f.day).then(() => removed.push(f.day)).catch(() => {});
      }
    }
    return removed;
  }

  return { dir, dayOf, fileFor, newId, write, writeSync, files, read, remove, cleanup };
}
