import { randomUUID } from 'node:crypto';
import { runTx } from '../db.js';
import { CARS, CARS_BY_ID, computeRepairCost } from '../gameData.js';
import { HttpError, isValidHexColor, requireFiniteNumber } from '../validate.js';

export function registerGarageRoutes(router) {
  // GET /api/garage/cars — full catalog of Bambai Safar vehicles
  router.get('/api/garage/cars', () => ({
    status: 200,
    data: { cars: CARS },
  }));

  // POST /api/garage/select — switch active car
  router.post(
    '/api/garage/select',
    ({ user, body, db }) => {
      const carId = body.carId;
      if (typeof carId !== 'string' || !CARS_BY_ID[carId]) {
        throw new HttpError(400, `Unknown carId. Allowed: ${CARS.map((c) => c.id).join(', ')}`);
      }
      db.prepare("UPDATE saves SET car = ?, updated_at = datetime('now') WHERE player_id = ?").run(
        carId,
        user.id,
      );
      return { status: 200, data: { car: CARS_BY_ID[carId] } };
    },
    { auth: true },
  );

  // POST /api/garage/paint — repaint a supported car
  router.post(
    '/api/garage/paint',
    ({ user, body, db }) => {
      const car = typeof body.carId === 'string' ? CARS_BY_ID[body.carId] : null;
      if (!car) throw new HttpError(400, 'Unknown carId');
      if (!car.colors) {
        throw new HttpError(400, `${car.name} ka rang change nahi hota`, 'NOT_REPAINTABLE');
      }
      const color = body.color;
      if (!isValidHexColor(color) || !car.colors.map((c) => c.toLowerCase()).includes(color.toLowerCase())) {
        throw new HttpError(400, `Invalid color. Allowed for ${car.name}: ${car.colors.join(', ')}`);
      }

      const row = db.prepare('SELECT colors_json FROM saves WHERE player_id = ?').get(user.id);
      const colors = JSON.parse(row?.colors_json || '{}');
      colors[car.id] = color.toLowerCase();

      db.prepare("UPDATE saves SET colors_json = ?, updated_at = datetime('now') WHERE player_id = ?").run(
        JSON.stringify(colors),
        user.id,
      );
      return { status: 200, data: { carId: car.id, color: colors[car.id], colors } };
    },
    { auth: true },
  );

  // POST /api/garage/repair — Chhotu Garage repair (exact formula from damage.js & partial-pay from errands.js)
  router.post(
    '/api/garage/repair',
    ({ user, body, db }) => {
      const damageLevel = requireFiniteNumber(body.damageLevel, 'damageLevel', { min: 0, max: 1 });

      const result = runTx(db, () => {
        const save = db.prepare('SELECT * FROM saves WHERE player_id = ?').get(user.id);
        const carId = typeof body.carId === 'string' && Object.hasOwn(CARS_BY_ID, body.carId) ? body.carId : save.car;
        const billedCost = computeRepairCost(carId, damageLevel);

        if (billedCost === 0) {
          return {
            repaired: false,
            note: 'Gaadi bilkul chaka-chak hai, koi kharcha nahi!',
            billedCost: 0,
            paidAmount: 0,
            wasShort: false,
            money: save.money,
          };
        }

        const paidAmount = Math.min(billedCost, save.money);
        const wasShort = paidAmount < billedCost;
        const nextMoney = save.money - paidAmount;
        const id = randomUUID();

        const tasks = JSON.parse(save.tasks_json || '{}');
        tasks.done = tasks.done || {};
        tasks.done.garage = (tasks.done.garage || 0) + 1;

        db.prepare(
          `INSERT INTO repairs (id, player_id, car_id, damage_level, billed_cost, paid_amount, was_short)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, user.id, carId, damageLevel, billedCost, paidAmount, wasShort ? 1 : 0);

        db.prepare(
          `UPDATE saves SET
            money = ?, total_repair_spent = total_repair_spent + ?,
            tasks_json = ?, updated_at = datetime('now')
           WHERE player_id = ?`,
        ).run(nextMoney, paidAmount, JSON.stringify(tasks), user.id);

        return {
          repaired: true,
          repairId: id,
          carId,
          billedCost,
          paidAmount,
          wasShort,
          note: wasShort ? 'Baad mein dekh lenge bhai, abhi gaadi le jao.' : 'Chhotu ne theek kar diya!',
          money: nextMoney,
          garageVisits: tasks.done.garage,
        };
      });

      return { status: 200, data: result };
    },
    { auth: true },
  );

  // GET /api/garage/repairs — Chhotu Garage history
  router.get(
    '/api/garage/repairs',
    ({ user, query, db }) => {
      const limit = Math.max(1, Math.min(50, Math.trunc(Number(query.get('limit'))) || 20));
      const repairs = db
        .prepare('SELECT * FROM repairs WHERE player_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(user.id, limit);
      return { status: 200, data: { repairs } };
    },
    { auth: true },
  );
}
