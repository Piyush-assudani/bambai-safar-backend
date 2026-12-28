import { formatSaveRow } from '../db.js';
import { CARS_BY_ID, DEFAULT_SAVE, GAME_META } from '../gameData.js';
import {
  HttpError,
  requireFiniteNumber,
  sanitizeColors,
  sanitizePosition,
  sanitizeSettings,
  sanitizeTasks,
} from '../validate.js';

export function registerSaveRoutes(router) {
  // GET /api/save — full Bambai Safar cloud save (mirrors localStorage['bambai-safar'])
  router.get(
    '/api/save',
    ({ user, db }) => {
      const row = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
      if (!row) throw new HttpError(404, 'Save not found', 'NOT_FOUND');
      return { status: 200, data: { save: formatSaveRow(row) } };
    },
    { auth: true },
  );

  // PUT & PATCH /api/save — sync settings, car, colors, position, tasks (money/due stay server-authoritative)
  const syncHandler = ({ user, body, db }) => {
    const row = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
    if (!row) throw new HttpError(404, 'Save not found', 'NOT_FOUND');

    const currentSettings = JSON.parse(row.settings_json || '{}');
    const currentColors = JSON.parse(row.colors_json || '{}');
    const currentTasks = JSON.parse(row.tasks_json || '{}');

    const nextSettings = sanitizeSettings(body, currentSettings);
    const nextColors = 'colors' in body ? sanitizeColors(body.colors, currentColors) : currentColors;
    const nextTasks = 'tasks' in body ? sanitizeTasks(body.tasks, currentTasks) : currentTasks;
    const nextAt =
      'at' in body ? sanitizePosition(body.at) : row.at_json ? JSON.parse(row.at_json) : null;

    let nextCar = row.car;
    if ('car' in body) {
      if (typeof body.car !== 'string' || !Object.hasOwn(CARS_BY_ID, body.car)) {
        throw new HttpError(400, `Unknown car id. Allowed: ${Object.keys(CARS_BY_ID).join(', ')}`);
      }
      nextCar = body.car;
    }

    let nextDrives = row.drives;
    if ('drives' in body) {
      const d = Math.floor(requireFiniteNumber(body.drives, 'drives', { min: 0, max: 1_000_000 }));
      nextDrives = Math.max(row.drives, d);
    }

    db.prepare(
      `UPDATE saves SET
        car = ?, colors_json = ?, at_json = ?, settings_json = ?, tasks_json = ?,
        drives = ?, updated_at = datetime('now')
       WHERE player_id = ?`,
    ).run(
      nextCar,
      JSON.stringify(nextColors),
      nextAt ? JSON.stringify(nextAt) : null,
      JSON.stringify(nextSettings),
      JSON.stringify(nextTasks),
      nextDrives,
      user.id,
    );

    const updated = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
    return { status: 200, data: { save: formatSaveRow(updated) } };
  };

  router.put('/api/save', syncHandler, { auth: true });
  router.patch('/api/save', syncHandler, { auth: true });

  // POST /api/save/drive — record a drive session (distance, duration, last position)
  router.post(
    '/api/save/drive',
    ({ user, body, db }) => {
      const row = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
      if (!row) throw new HttpError(404, 'Save not found', 'NOT_FOUND');

      const distanceM =
        body.distanceM !== undefined
          ? requireFiniteNumber(body.distanceM, 'distanceM', { min: 0, max: 50_000 })
          : 0;
      const playSeconds =
        body.playSeconds !== undefined
          ? Math.floor(requireFiniteNumber(body.playSeconds, 'playSeconds', { min: 0, max: 86_400 }))
          : 0;
      const countDrive = body.started ? 1 : 0;
      const nextAt =
        'at' in body ? sanitizePosition(body.at) : row.at_json ? JSON.parse(row.at_json) : null;

      db.prepare(
        `UPDATE saves SET
          distance_m = distance_m + ?,
          play_seconds = play_seconds + ?,
          drives = drives + ?,
          at_json = ?,
          updated_at = datetime('now')
         WHERE player_id = ?`,
      ).run(distanceM, playSeconds, countDrive, nextAt ? JSON.stringify(nextAt) : null, user.id);

      const updated = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
      return { status: 200, data: { save: formatSaveRow(updated) } };
    },
    { auth: true },
  );

  // POST /api/save/reset — reset progress & settings back to fresh Bambai Safar state
  router.post(
    '/api/save/reset',
    ({ user, db }) => {
      const { tasks, colors, at, car, drives, ...settings } = DEFAULT_SAVE;
      db.prepare('DELETE FROM sawaari_trips WHERE player_id = ?').run(user.id);
      db.prepare('DELETE FROM challans WHERE player_id = ?').run(user.id);
      db.prepare('DELETE FROM repairs WHERE player_id = ?').run(user.id);
      db.prepare('DELETE FROM visited_places WHERE player_id = ?').run(user.id);
      db.prepare(
        `UPDATE saves SET
          money = ?, due = 0, challan_count = 0, trips_completed = 0,
          total_earned = 0, total_fines_paid = 0, total_repair_spent = 0,
          distance_m = 0, play_seconds = 0, drives = ?,
          car = ?, colors_json = ?, at_json = ?, settings_json = ?, tasks_json = ?,
          updated_at = datetime('now')
         WHERE player_id = ?`,
      ).run(
        GAME_META.startingMoney,
        drives,
        car,
        JSON.stringify(colors),
        at ? JSON.stringify(at) : null,
        JSON.stringify(settings),
        JSON.stringify(tasks),
        user.id,
      );

      const updated = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
      return { status: 200, data: { save: formatSaveRow(updated) } };
    },
    { auth: true },
  );
}
