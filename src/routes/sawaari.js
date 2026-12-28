import { randomUUID } from 'node:crypto';
import { runTx } from '../db.js';
import {
  CARS_BY_ID,
  computeSawaariFare,
  DESTINATIONS,
  DESTINATIONS_BY_NAME,
  GAME_META,
  PASSENGERS,
} from '../gameData.js';
import { HttpError, requireFiniteNumber } from '../validate.js';

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export function registerSawaariRoutes(router) {
  // GET /api/sawaari/meta — passengers and destinations list
  router.get('/api/sawaari/meta', () => ({
    status: 200,
    data: { passengers: PASSENGERS, destinations: DESTINATIONS },
  }));

  // POST /api/sawaari/start — pick up a passenger & calculate exact server-authoritative fare
  router.post(
    '/api/sawaari/start',
    ({ user, body, db }) => {
      const startX = requireFiniteNumber(body.startX, 'startX', { min: -500, max: 1500 });
      const startZ = requireFiniteNumber(body.startZ, 'startZ', { min: -500, max: 2000 });

      const active = db
        .prepare("SELECT id FROM sawaari_trips WHERE player_id = ? AND status = 'active'")
        .get(user.id);
      if (active) {
        throw new HttpError(409, 'Ek sawaari pehle se gaadi mein hai. Pehle drop karo ya cancel karo.', 'ACTIVE_TRIP_EXISTS');
      }

      const dest =
        body.destination && typeof body.destination === 'string'
          ? Object.hasOwn(DESTINATIONS_BY_NAME, body.destination) && DESTINATIONS_BY_NAME[body.destination]
          : pickRandom(DESTINATIONS);
      if (!dest) {
        throw new HttpError(
          400,
          `Unknown destination. Allowed: ${DESTINATIONS.map((d) => d.name).join(', ')}`,
        );
      }

      const passenger =
        body.passengerId && typeof body.passengerId === 'string'
          ? PASSENGERS.find((p) => p.id === body.passengerId)
          : pickRandom(PASSENGERS);
      if (!passenger) {
        throw new HttpError(400, 'Unknown passengerId');
      }

      const save = db.prepare('SELECT car FROM saves WHERE player_id = ?').get(user.id);
      const carId = typeof body.carId === 'string' && Object.hasOwn(CARS_BY_ID, body.carId) ? body.carId : save?.car || 'taxi';

      const fare = computeSawaariFare(startX, startZ, dest.x, dest.z);
      const distanceM = Math.round(Math.hypot(dest.x - startX, dest.z - startZ) * 10) / 10;
      const id = randomUUID();

      db.prepare(
        `INSERT INTO sawaari_trips (
          id, player_id, passenger_id, passenger_name, destination,
          start_x, start_z, dest_x, dest_z, distance_m, fare, status, car_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      ).run(id, user.id, passenger.id, passenger.name, dest.name, startX, startZ, dest.x, dest.z, distanceM, fare, carId);

      const trip = db.prepare('SELECT * FROM sawaari_trips WHERE id = ?').get(id);
      return {
        status: 201,
        data: {
          trip,
          line: passenger.hello.replace('{p}', dest.name),
        },
      };
    },
    { auth: true },
  );

  // POST /api/sawaari/complete — drop passenger, award fare, auto-deduct pending challans if eligible
  router.post(
    '/api/sawaari/complete',
    ({ user, body, db }) => {
      const tripId = body.tripId;
      const result = runTx(db, () => {
        const trip = tripId
          ? db.prepare('SELECT * FROM sawaari_trips WHERE id = ? AND player_id = ?').get(tripId, user.id)
          : db
              .prepare("SELECT * FROM sawaari_trips WHERE player_id = ? AND status = 'active' ORDER BY started_at DESC LIMIT 1")
              .get(user.id);

        if (!trip) throw new HttpError(404, 'Active sawaari trip not found', 'NOT_FOUND');
        if (trip.status !== 'active') {
          throw new HttpError(409, `Trip already ${trip.status}`, 'TRIP_CLOSED');
        }

        const save = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
        let money = save.money + trip.fare;
        let due = save.due;
        let autoDeducted = 0;

        // Matches frontend/src/police.js:1164 auto-deduction rule
        if (due > 0 && money >= due + GAME_META.autoDeductBuffer) {
          autoDeducted = due;
          money -= due;
          due = 0;
          db.prepare(
            "UPDATE challans SET status = 'paid', resolved_at = datetime('now') WHERE player_id = ? AND status = 'deferred'",
          ).run(user.id);
        }

        db.prepare("UPDATE sawaari_trips SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(
          trip.id,
        );
        db.prepare(
          `UPDATE saves SET
            money = ?, due = ?, trips_completed = trips_completed + 1,
            total_earned = total_earned + ?,
            total_fines_paid = total_fines_paid + ?,
            distance_m = distance_m + ?,
            updated_at = datetime('now')
           WHERE player_id = ?`,
        ).run(money, due, trip.fare, autoDeducted, trip.distance_m, user.id);

        const passenger = PASSENGERS.find((p) => p.id === trip.passenger_id);
        const updatedTrip = db.prepare('SELECT * FROM sawaari_trips WHERE id = ?').get(trip.id);
        return {
          trip: updatedTrip,
          fareEarned: trip.fare,
          autoDeductedChallan: autoDeducted,
          money,
          due,
          line: passenger?.goodbye || 'Thank you boss!',
        };
      });

      return { status: 200, data: result };
    },
    { auth: true },
  );

  // POST /api/sawaari/cancel — passenger gets out early (no fare earned)
  router.post(
    '/api/sawaari/cancel',
    ({ user, body, db }) => {
      const trip = body.tripId
        ? db.prepare('SELECT * FROM sawaari_trips WHERE id = ? AND player_id = ?').get(body.tripId, user.id)
        : db
            .prepare("SELECT * FROM sawaari_trips WHERE player_id = ? AND status = 'active' ORDER BY started_at DESC LIMIT 1")
            .get(user.id);

      if (!trip) throw new HttpError(404, 'Active sawaari trip not found', 'NOT_FOUND');
      if (trip.status !== 'active') throw new HttpError(409, `Trip already ${trip.status}`, 'TRIP_CLOSED');

      db.prepare("UPDATE sawaari_trips SET status = 'cancelled', completed_at = datetime('now') WHERE id = ?").run(
        trip.id,
      );
      const updated = db.prepare('SELECT * FROM sawaari_trips WHERE id = ?').get(trip.id);
      return { status: 200, data: { trip: updated } };
    },
    { auth: true },
  );

  // GET /api/sawaari/history — past trips
  router.get(
    '/api/sawaari/history',
    ({ user, query, db }) => {
      const limit = Math.max(1, Math.min(50, Math.trunc(Number(query.get('limit'))) || 20));
      const rows = db
        .prepare('SELECT * FROM sawaari_trips WHERE player_id = ? ORDER BY started_at DESC LIMIT ?')
        .all(user.id, limit);
      return { status: 200, data: { trips: rows } };
    },
    { auth: true },
  );
}
