import { HttpError } from '../validate.js';

const SORT_SQL = {
  trips: 's.trips_completed DESC, s.total_earned DESC',
  earnings: 's.total_earned DESC, s.trips_completed DESC',
  distance: 's.distance_m DESC, s.trips_completed DESC',
  places: 'places_visited DESC, s.distance_m DESC',
  clean_driving: 's.challan_count ASC, s.distance_m DESC',
};

export function registerLeaderboardRoutes(router) {
  // GET /api/leaderboard?by=trips|earnings|distance|places|clean_driving&limit=20
  router.get('/api/leaderboard', ({ query, db }) => {
    const by = query.get('by') || 'trips';
    if (!Object.hasOwn(SORT_SQL, by)) {
      throw new HttpError(400, `Invalid "by". Allowed: ${Object.keys(SORT_SQL).join(', ')}`);
    }
    const limit = Math.max(1, Math.min(50, Math.trunc(Number(query.get('limit'))) || 20));

    const where = by === 'clean_driving' ? 'WHERE s.distance_m >= 500' : '';
    const rows = db
      .prepare(
        `SELECT
          p.id AS playerId,
          p.display_name AS displayName,
          p.username,
          s.car,
          s.trips_completed AS tripsCompleted,
          s.total_earned AS totalEarned,
          s.challan_count AS challanCount,
          ROUND(s.distance_m, 1) AS distanceM,
          (SELECT COUNT(*) FROM visited_places vp WHERE vp.player_id = p.id) AS placesVisited
        FROM players p
        JOIN saves s ON s.player_id = p.id
        ${where}
        ORDER BY ${SORT_SQL[by]}
        LIMIT ?`,
      )
      .all(limit);

    const entries = rows.map((row, idx) => ({ rank: idx + 1, ...row }));
    return { status: 200, data: { by, entries } };
  });
}
