import { PLACE_NAMES, PLACES, QUICK_TRIPS } from '../gameData.js';
import { HttpError } from '../validate.js';

export function registerPlacesRoutes(router) {
  // GET /api/places — Mumbai areas & landmarks
  router.get('/api/places', () => ({
    status: 200,
    data: { places: PLACES },
  }));

  // GET /api/places/trips — quick trip spawn spots
  router.get('/api/places/trips', () => ({
    status: 200,
    data: { trips: QUICK_TRIPS },
  }));

  // POST /api/places/visit — mark a landmark/area as visited
  router.post(
    '/api/places/visit',
    ({ user, body, db }) => {
      const name = body.placeName;
      if (typeof name !== 'string' || !PLACE_NAMES.has(name)) {
        throw new HttpError(400, 'Unknown placeName');
      }

      const existing = db
        .prepare('SELECT * FROM visited_places WHERE player_id = ? AND place_name = ?')
        .get(user.id, name);
      const isNew = !existing;

      if (isNew) {
        db.prepare('INSERT INTO visited_places (player_id, place_name, visit_count) VALUES (?, ?, 1)').run(
          user.id,
          name,
        );
      } else {
        db.prepare(
          "UPDATE visited_places SET visit_count = visit_count + 1, last_visited_at = datetime('now') WHERE player_id = ? AND place_name = ?",
        ).run(user.id, name);
      }

      const totalVisited = db
        .prepare('SELECT COUNT(*) AS cnt FROM visited_places WHERE player_id = ?')
        .get(user.id).cnt;

      return {
        status: isNew ? 201 : 200,
        data: {
          placeName: name,
          discoveredNew: isNew,
          totalVisited,
          totalPlaces: PLACES.length,
        },
      };
    },
    { auth: true },
  );

  // GET /api/places/visited — player's discovery progress
  router.get(
    '/api/places/visited',
    ({ user, db }) => {
      const visited = db
        .prepare('SELECT place_name AS placeName, visit_count AS visitCount, first_visited_at AS firstVisitedAt, last_visited_at AS lastVisitedAt FROM visited_places WHERE player_id = ? ORDER BY first_visited_at DESC')
        .all(user.id);
      return {
        status: 200,
        data: {
          visited,
          totalVisited: visited.length,
          totalPlaces: PLACES.length,
        },
      };
    },
    { auth: true },
  );
}
