import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_SAVE, GAME_META } from './gameData.js';

export function createDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT,
      is_guest INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saves (
      player_id TEXT PRIMARY KEY,
      money INTEGER NOT NULL DEFAULT ${GAME_META.startingMoney},
      due INTEGER NOT NULL DEFAULT 0,
      challan_count INTEGER NOT NULL DEFAULT 0,
      trips_completed INTEGER NOT NULL DEFAULT 0,
      total_earned INTEGER NOT NULL DEFAULT 0,
      total_fines_paid INTEGER NOT NULL DEFAULT 0,
      total_repair_spent INTEGER NOT NULL DEFAULT 0,
      distance_m REAL NOT NULL DEFAULT 0,
      play_seconds INTEGER NOT NULL DEFAULT 0,
      drives INTEGER NOT NULL DEFAULT 0,
      car TEXT NOT NULL DEFAULT 'taxi',
      colors_json TEXT NOT NULL DEFAULT '{}',
      at_json TEXT,
      settings_json TEXT NOT NULL,
      tasks_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sawaari_trips (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      passenger_id TEXT NOT NULL,
      passenger_name TEXT NOT NULL,
      destination TEXT NOT NULL,
      start_x REAL NOT NULL,
      start_z REAL NOT NULL,
      dest_x REAL NOT NULL,
      dest_z REAL NOT NULL,
      distance_m REAL NOT NULL,
      fare INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'completed', 'cancelled')),
      car_id TEXT NOT NULL DEFAULT 'taxi',
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sawaari_player_status ON sawaari_trips(player_id, status);

    CREATE TABLE IF NOT EXISTS challans (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      offence_code TEXT NOT NULL,
      label TEXT NOT NULL,
      severity INTEGER NOT NULL,
      original_fine INTEGER NOT NULL,
      final_fine INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'deferred', 'waived')),
      pleaded INTEGER NOT NULL DEFAULT 0,
      havaldar_note TEXT,
      pos_x REAL,
      pos_z REAL,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_challans_player_status ON challans(player_id, status);

    CREATE TABLE IF NOT EXISTS repairs (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      car_id TEXT NOT NULL,
      damage_level REAL NOT NULL,
      billed_cost INTEGER NOT NULL,
      paid_amount INTEGER NOT NULL,
      was_short INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_repairs_player ON repairs(player_id);

    CREATE TABLE IF NOT EXISTS visited_places (
      player_id TEXT NOT NULL,
      place_name TEXT NOT NULL,
      visit_count INTEGER NOT NULL DEFAULT 1,
      first_visited_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_visited_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (player_id, place_name),
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS live_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);

    CREATE TABLE IF NOT EXISTS banner (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      data BLOB NOT NULL,
      link TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'always',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_tokens (
      token TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_log (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sending',
      sent INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      removed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    UPDATE push_log SET status = 'interrupted' WHERE status = 'sending';

    CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, name TEXT NOT NULL, by TEXT NOT NULL, room INTEGER NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY, what TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')));
  `);
  // databases made before there were two kinds of banner
  if (!db.prepare('PRAGMA table_info(banner)').all().some((c) => c.name === 'mode')) {
    db.exec("ALTER TABLE banner ADD COLUMN mode TEXT NOT NULL DEFAULT 'always'");
  }

  return db;
}

/** Creates default save row for a newly registered or guest player */
export function initPlayerSave(db, playerId) {
  const { tasks, colors, at, car, drives, ...settings } = DEFAULT_SAVE;
  db.prepare(
    `INSERT INTO saves (
      player_id, money, due, challan_count, trips_completed,
      car, colors_json, at_json, settings_json, tasks_json, drives
    ) VALUES (?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?)`,
  ).run(
    playerId,
    GAME_META.startingMoney,
    car,
    JSON.stringify(colors),
    at ? JSON.stringify(at) : null,
    JSON.stringify(settings),
    JSON.stringify(tasks),
    drives,
  );
}

/** Helper to run multiple statements atomically inside a SQLite transaction */
export function runTx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}

/** Formats a DB save row into the exact client-friendly Bambai Safar save object */
export function formatSaveRow(row) {
  const settings = safeParse(row.settings_json, {});
  const colors = safeParse(row.colors_json, {});
  const at = row.at_json ? safeParse(row.at_json, null) : null;
  const tasks = safeParse(row.tasks_json, { done: {}, act: null, trips: 0, tip: 0 });
  tasks.trips = row.trips_completed;

  return {
    ...DEFAULT_SAVE,
    ...settings,
    car: row.car,
    colors,
    at,
    drives: row.drives,
    money: row.money,
    due: row.due,
    challan: row.challan_count,
    tasks,
    stats: {
      tripsCompleted: row.trips_completed,
      totalEarned: row.total_earned,
      totalFinesPaid: row.total_fines_paid,
      totalRepairSpent: row.total_repair_spent,
      distanceM: Math.round(row.distance_m * 10) / 10,
      playSeconds: row.play_seconds,
    },
    updatedAt: row.updated_at,
  };
}

function safeParse(str, fallback) {
  try {
    const parsed = JSON.parse(str);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}
