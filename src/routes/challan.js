import { randomUUID } from 'node:crypto';
import { runTx } from '../db.js';
import { LAW, POLICE_LECTURES } from '../gameData.js';
import { HttpError, requireFiniteNumber } from '../validate.js';

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function registerChallanRoutes(router) {
  // GET /api/challans/laws — exact traffic offence table from frontend/src/police.js
  router.get('/api/challans/laws', () => ({
    status: 200,
    data: { laws: Object.values(LAW) },
  }));

  // GET /api/challans — player's challan history (filterable by status)
  router.get(
    '/api/challans',
    ({ user, query, db }) => {
      const status = query.get('status');
      const limit = Math.max(1, Math.min(100, Math.trunc(Number(query.get('limit'))) || 30));
      const allowed = ['pending', 'paid', 'deferred', 'waived'];
      if (status && !allowed.includes(status)) {
        throw new HttpError(400, `status must be one of: ${allowed.join(', ')}`);
      }
      const rows = status
        ? db
            .prepare('SELECT * FROM challans WHERE player_id = ? AND status = ? ORDER BY issued_at DESC LIMIT ?')
            .all(user.id, status, limit)
        : db
            .prepare('SELECT * FROM challans WHERE player_id = ? ORDER BY issued_at DESC LIMIT ?')
            .all(user.id, limit);

      const save = db.prepare('SELECT due, challan_count, money FROM saves WHERE player_id = ?').get(user.id);
      return { status: 200, data: { challans: rows, summary: save } };
    },
    { auth: true },
  );

  // POST /api/challans — issue a new E-Challan for an offence
  router.post(
    '/api/challans',
    ({ user, body, db }) => {
      const code = body.offence;
      const law = typeof code === 'string' ? LAW[code] : null;
      if (!law) {
        throw new HttpError(400, `Unknown offence. Allowed: ${Object.keys(LAW).join(', ')}`);
      }

      const posX =
        body.x !== undefined ? requireFiniteNumber(body.x, 'x', { min: -500, max: 1500 }) : null;
      const posZ =
        body.z !== undefined ? requireFiniteNumber(body.z, 'z', { min: -500, max: 2000 }) : null;
      const id = randomUUID();
      const note = pick(law.lines);

      runTx(db, () => {
        db.prepare(
          `INSERT INTO challans (
            id, player_id, offence_code, label, severity, original_fine, final_fine,
            status, havaldar_note, pos_x, pos_z
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
        ).run(id, user.id, law.code, law.label, law.severity, law.fine, law.fine, note, posX, posZ);
        db.prepare(
          "UPDATE saves SET challan_count = challan_count + 1, updated_at = datetime('now') WHERE player_id = ?",
        ).run(user.id);
      });

      const challan = db.prepare('SELECT * FROM challans WHERE id = ?').get(id);
      return { status: 201, data: { challan } };
    },
    { auth: true },
  );

  // POST /api/challans/:id/pay — pay a pending or deferred challan
  router.post(
    '/api/challans/:id/pay',
    ({ user, params, db }) => {
      const result = runTx(db, () => {
        const challan = db
          .prepare('SELECT * FROM challans WHERE id = ? AND player_id = ?')
          .get(params.id, user.id);
        if (!challan) throw new HttpError(404, 'Challan not found', 'NOT_FOUND');
        if (challan.status === 'paid' || challan.status === 'waived') {
          throw new HttpError(409, `Challan already ${challan.status}`, 'ALREADY_RESOLVED');
        }

        const save = db.prepare('SELECT money, due FROM saves WHERE player_id = ?').get(user.id);
        if (save.money < challan.final_fine) {
          throw new HttpError(
            402,
            `Paise kam hain (₹${save.money} hain, ₹${challan.final_fine} chahiye). "defer" try karo.`,
            'INSUFFICIENT_FUNDS',
          );
        }

        const nextMoney = save.money - challan.final_fine;
        const nextDue = challan.status === 'deferred' ? Math.max(0, save.due - challan.final_fine) : save.due;

        db.prepare("UPDATE challans SET status = 'paid', resolved_at = datetime('now') WHERE id = ?").run(
          challan.id,
        );
        db.prepare(
          `UPDATE saves SET
            money = ?, due = ?, total_fines_paid = total_fines_paid + ?,
            updated_at = datetime('now')
           WHERE player_id = ?`,
        ).run(nextMoney, nextDue, challan.final_fine, user.id);

        return {
          challan: db.prepare('SELECT * FROM challans WHERE id = ?').get(challan.id),
          money: nextMoney,
          due: nextDue,
        };
      });

      return { status: 200, data: result };
    },
    { auth: true },
  );

  // POST /api/challans/:id/plead — honest pleading (matches police.js: minor offence can get 50% off or lecture)
  router.post(
    '/api/challans/:id/plead',
    ({ user, params, db }) => {
      const challan = db
        .prepare('SELECT * FROM challans WHERE id = ? AND player_id = ?')
        .get(params.id, user.id);
      if (!challan) throw new HttpError(404, 'Challan not found', 'NOT_FOUND');
      if (challan.status !== 'pending') {
        throw new HttpError(409, 'Sirf pending challan par guzarish kar sakte ho', 'INVALID_STATE');
      }
      if (challan.pleaded) {
        throw new HttpError(409, 'Ek baar guzarish ho chuki hai', 'ALREADY_PLEADED');
      }

      // Honest outcomes only: no bribes! Severity 2 (cop/flee) never gets a discount.
      if (challan.severity === 2) {
        db.prepare('UPDATE challans SET pleaded = 1, havaldar_note = ? WHERE id = ?').run(
          'Bhaagna aur police ki jeep thokna maaf nahi hota.',
          challan.id,
        );
        return {
          status: 200,
          data: {
            outcome: 'rejected',
            note: 'Bhaagna aur police ki jeep thokna maaf nahi hota.',
            challan: db.prepare('SELECT * FROM challans WHERE id = ?').get(challan.id),
          },
        };
      }

      const roll = Math.random();
      if (roll < 0.45) {
        const reduced = Math.max(50, Math.round((challan.original_fine * 0.5) / 10) * 10);
        const note = 'Chalo, aadha bhar do. Agli baar dhyaan rakhna!';
        db.prepare('UPDATE challans SET pleaded = 1, final_fine = ?, havaldar_note = ? WHERE id = ?').run(
          reduced,
          note,
          challan.id,
        );
        return {
          status: 200,
          data: {
            outcome: 'reduced',
            note,
            challan: db.prepare('SELECT * FROM challans WHERE id = ?').get(challan.id),
          },
        };
      }

      const note = pick(POLICE_LECTURES);
      db.prepare('UPDATE challans SET pleaded = 1, havaldar_note = ? WHERE id = ?').run(note, challan.id);
      return {
        status: 200,
        data: {
          outcome: 'lecture',
          note,
          challan: db.prepare('SELECT * FROM challans WHERE id = ?').get(challan.id),
        },
      };
    },
    { auth: true },
  );

  // POST /api/challans/:id/defer — "Baad mein bharunga" (adds to due)
  router.post(
    '/api/challans/:id/defer',
    ({ user, params, db }) => {
      const result = runTx(db, () => {
        const challan = db
          .prepare('SELECT * FROM challans WHERE id = ? AND player_id = ?')
          .get(params.id, user.id);
        if (!challan) throw new HttpError(404, 'Challan not found', 'NOT_FOUND');
        if (challan.status !== 'pending') {
          throw new HttpError(409, `Challan already ${challan.status}`, 'INVALID_STATE');
        }

        const save = db.prepare('SELECT money, due FROM saves WHERE player_id = ?').get(user.id);
        const nextDue = save.due + challan.final_fine;
        db.prepare("UPDATE challans SET status = 'deferred' WHERE id = ?").run(challan.id);
        db.prepare("UPDATE saves SET due = ?, updated_at = datetime('now') WHERE player_id = ?").run(
          nextDue,
          user.id,
        );

        return {
          challan: db.prepare('SELECT * FROM challans WHERE id = ?').get(challan.id),
          money: save.money,
          due: nextDue,
        };
      });

      return { status: 200, data: result };
    },
    { auth: true },
  );
}
