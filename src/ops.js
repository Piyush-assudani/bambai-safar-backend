import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { config } from './config.js';

/** Looking after the running service: daily copies of the database, the last errors, how busy the machine is. */
const KEEP = 7,
  DAY = 24 * 3600_000;
const errors = [],
  delay = monitorEventLoopDelay({ resolution: 20 });
delay.enable();
export function log(level, message, more = {}) {
  const line = { at: new Date().toISOString(), level, message, ...more };
  console[level === 'error' ? 'error' : 'log'](JSON.stringify(line));
  if (level === 'error' && errors.unshift({ at: line.at, message: String(message).slice(0, 200) }) > 20) errors.pop();
}
const folder = () => (config.dbPath === ':memory:' ? null : join(dirname(config.dbPath), 'backups'));
const copies = () => {
  const d = folder();
  return d && existsSync(d) ? readdirSync(d).filter((f) => /^bambai-[\dT-]+\.db$/.test(f)).sort() : [];
};
/** a complete copy of the database, made while the game goes on; returns its path */
export function backup(db, to = folder()) {
  if (!to) return null;
  mkdirSync(to, { recursive: true });
  const file = join(to, `bambai-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.db`);
  if (!existsSync(file)) db.prepare('VACUUM INTO ?').run(file);
  for (const old of copies().slice(0, -KEEP)) rmSync(join(to, old));
  return file;
}
/** once a day, and at start when the last copy is older than that */
export function keepBackups(db) {
  const go = () => {
    try {
      const last = copies().at(-1);
      if (last && Date.now() - statSync(join(folder(), last)).mtimeMs < DAY - 60_000) return;
      const f = backup(db);
      if (f) log('info', 'backup', { file: f });
      db.prepare("DELETE FROM push_tokens WHERE updated_at < datetime('now', '-60 days')").run(); // phones that no longer open the game
    } catch (e) {
      log('error', `Backup nahi hua: ${e.message}`);
    }
  };
  go();
  const t = setInterval(go, 3600_000);
  t.unref();
  return t;
}
export function haal(db, rooms) {
  const last = copies().at(-1);
  return {
    uptimeSeconds: Math.round(process.uptime()),
    node: process.version,
    memoryMB: Math.round(process.memoryUsage().rss / 1e6),
    delayMs: Math.round(delay.percentile(99) / 1e6), // how late the server answers in the worst moments
    dbKB: config.dbPath !== ':memory:' && existsSync(config.dbPath) ? Math.round(statSync(config.dbPath).size / 1024) : 0,
    backup: last ? statSync(join(folder(), last)).mtime.toISOString() : null,
    rooms: rooms.health(),
    reports: db.prepare('SELECT name, COUNT(*) AS n, MAX(at) AS at FROM reports GROUP BY name ORDER BY MAX(id) DESC LIMIT 20').all(),
    log: db.prepare('SELECT at, what FROM admin_log ORDER BY id DESC LIMIT 20').all(),
    errors,
  };
}
