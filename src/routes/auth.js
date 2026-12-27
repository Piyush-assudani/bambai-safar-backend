import { randomUUID } from 'node:crypto';
import { hashPassword, signToken, verifyPassword } from '../auth.js';
import { initPlayerSave, runTx } from '../db.js';
import { HttpError, requireString, requireUsername } from '../validate.js';

function sanitizePlayer(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    isGuest: Boolean(row.is_guest),
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

export function registerAuthRoutes(router) {
  // POST /api/auth/register — create player account
  router.post('/api/auth/register', ({ body, db }) => {
    const username = requireUsername(body.username);
    const password = requireString(body.password, 'password', { min: 6, max: 128 });
    const displayName =
      body.displayName !== undefined
        ? requireString(body.displayName, 'displayName', { min: 2, max: 32 })
        : username;

    const existing = db.prepare('SELECT id FROM players WHERE username = ?').get(username);
    if (existing) throw new HttpError(409, 'Yeh username pehle se liya hua hai', 'USERNAME_TAKEN');

    const id = randomUUID();
    const passwordHash = hashPassword(password);

    runTx(db, () => {
      db.prepare(
        'INSERT INTO players (id, username, display_name, password_hash, is_guest) VALUES (?, ?, ?, ?, 0)',
      ).run(id, username, displayName, passwordHash);
      initPlayerSave(db, id);
    });

    const player = db.prepare('SELECT * FROM players WHERE id = ?').get(id);
    const token = signToken({ sub: id, username: player.username });
    return { status: 201, data: { token, player: sanitizePlayer(player) } };
  });

  // POST /api/auth/login — sign in
  router.post('/api/auth/login', ({ body, db }) => {
    const username = requireUsername(body.username);
    const password = requireString(body.password, 'password', { min: 1, max: 128 });

    const player = db.prepare('SELECT * FROM players WHERE username = ?').get(username);
    if (!player || player.is_guest || !verifyPassword(password, player.password_hash)) {
      throw new HttpError(401, 'Username ya password galat hai', 'INVALID_CREDENTIALS');
    }

    db.prepare("UPDATE players SET last_seen_at = datetime('now') WHERE id = ?").run(player.id);
    const token = signToken({ sub: player.id, username: player.username });
    return { status: 200, data: { token, player: sanitizePlayer(player) } };
  });

  // POST /api/auth/guest — instant play without signup (great for casual mobile players)
  router.post('/api/auth/guest', ({ body, db }) => {
    const id = randomUUID();
    const suffix = id.slice(0, 8);
    const username = `driver_${suffix}`;
    const displayName =
      body?.displayName && typeof body.displayName === 'string' && body.displayName.trim().length >= 2
        ? body.displayName.trim().slice(0, 32)
        : `Safar ${suffix.slice(0, 4).toUpperCase()}`;

    runTx(db, () => {
      db.prepare(
        'INSERT INTO players (id, username, display_name, password_hash, is_guest) VALUES (?, ?, ?, NULL, 1)',
      ).run(id, username, displayName);
      initPlayerSave(db, id);
    });

    const player = db.prepare('SELECT * FROM players WHERE id = ?').get(id);
    const token = signToken({ sub: id, username: player.username, guest: true });
    return { status: 201, data: { token, player: sanitizePlayer(player) } };
  });

  // GET /api/auth/me — current player profile
  router.get(
    '/api/auth/me',
    ({ user, db }) => {
      const player = db.prepare('SELECT * FROM players WHERE id = ?').get(user.id);
      if (!player) throw new HttpError(404, 'Player not found', 'NOT_FOUND');
      return { status: 200, data: { player: sanitizePlayer(player) } };
    },
    { auth: true },
  );

  // PATCH /api/auth/me — update display name
  router.patch(
    '/api/auth/me',
    ({ user, body, db }) => {
      const displayName = requireString(body.displayName, 'displayName', { min: 2, max: 32 });
      db.prepare("UPDATE players SET display_name = ?, last_seen_at = datetime('now') WHERE id = ?").run(
        displayName,
        user.id,
      );
      const player = db.prepare('SELECT * FROM players WHERE id = ?').get(user.id);
      return { status: 200, data: { player: sanitizePlayer(player) } };
    },
    { auth: true },
  );

  // POST /api/auth/upgrade — convert a guest account into a permanent registered account
  router.post(
    '/api/auth/upgrade',
    ({ user, body, db }) => {
      const current = db.prepare('SELECT * FROM players WHERE id = ?').get(user.id);
      if (!current) throw new HttpError(404, 'Player not found', 'NOT_FOUND');
      if (!current.is_guest) {
        throw new HttpError(409, 'Account already registered', 'ALREADY_REGISTERED');
      }

      const username = requireUsername(body.username);
      const password = requireString(body.password, 'password', { min: 6, max: 128 });
      const displayName =
        body.displayName !== undefined
          ? requireString(body.displayName, 'displayName', { min: 2, max: 32 })
          : current.display_name;

      const taken = db.prepare('SELECT id FROM players WHERE username = ? AND id != ?').get(username, user.id);
      if (taken) throw new HttpError(409, 'Yeh username pehle se liya hua hai', 'USERNAME_TAKEN');

      db.prepare(
        "UPDATE players SET username = ?, display_name = ?, password_hash = ?, is_guest = 0, last_seen_at = datetime('now') WHERE id = ?",
      ).run(username, displayName, hashPassword(password), user.id);

      const updated = db.prepare('SELECT * FROM players WHERE id = ?').get(user.id);
      const token = signToken({ sub: updated.id, username: updated.username });
      return { status: 200, data: { token, player: sanitizePlayer(updated) } };
    },
    { auth: true },
  );
}
