import { readFileSync } from 'node:fs';
import { readLive, statusFor, writeLive } from '../live.js';
import { broadcast } from '../push.js';
import { HttpError, requireString } from '../validate.js';
import { backup, haal } from '../ops.js';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const PHONES = 200_000; // more than this are not phones

const PAGE = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');

const BANNER_MAX = 1024 * 1024,
  BANNERS = 10;
/** what the bytes really are, whatever the browser called them */
function imageType(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length > 24 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 24 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
/** mode 'once': every phone sees it a single time; 'always': at every start of the game */
const banners = (db) => db.prepare('SELECT id, link, mode FROM banner ORDER BY id').all();

const wrote = (db, what) => db.prepare('INSERT INTO admin_log (what) VALUES (?)').run(what.slice(0, 300));
function pushToken(body) {
  const token = requireString(body.token, 'token', { min: 20, max: 4096 });
  if (!/^[\w:.-]+$/.test(token)) throw new HttpError(400, 'Invalid push token');
  return token;
}

export function registerLiveRoutes(router) {
  // GET /api/status?platform=android&build=12 — asked by the game at start
  router.get('/api/status', ({ db, query }) => ({
    status: 200,
    data: { ...statusFor(readLive(db), query.get('platform'), Number(query.get('build'))), banners: banners(db) },
  }));

  // GET /api/banner/7 — the picture itself; a new upload gets a new number, so phones may keep it
  router.get('/api/banner/:id', ({ db, params }) => {
    const b = db.prepare('SELECT type, data FROM banner WHERE id = ?').get(Number(params.id) || 0);
    if (!b) throw new HttpError(404, 'Banner nahi mila', 'NOT_FOUND');
    return { file: Buffer.from(b.data), type: b.type };
  });

  // POST /api/push/register — only phones whose player said yes
  router.post('/api/push/register', ({ db, body }) => {
    if (db.prepare('SELECT COUNT(*) AS n FROM push_tokens').get().n >= PHONES) throw new HttpError(503, 'List bhari hui hai');
    db.prepare(
      `INSERT INTO push_tokens (token) VALUES (?)
       ON CONFLICT(token) DO UPDATE SET updated_at = datetime('now')`,
    ).run(pushToken(body));
    return { status: 200, data: {} };
  });

  router.post('/api/push/unregister', ({ db, body }) => {
    db.prepare('DELETE FROM push_tokens WHERE token = ?').run(pushToken(body));
    return { status: 200, data: {} };
  });

  // The admin page holds no secret: every action below needs ADMIN_KEY
  router.get('/admin', () => ({ html: PAGE }));

  const overview = (db, fcm, rooms) => ({
    live: readLive(db),
    banners: banners(db),
    online: rooms.stats(),
    push: {
      ready: Boolean(fcm),
      phones: db.prepare('SELECT COUNT(*) AS n FROM push_tokens').get().n,
      log: db.prepare('SELECT * FROM push_log ORDER BY id DESC LIMIT 10').all(),
    },
  });
  router.get('/api/admin/live', ({ db, fcm, rooms }) => ({ status: 200, data: overview(db, fcm, rooms) }), { admin: true });
  // GET /api/admin/rooms — the page asks every few seconds
  router.get('/api/admin/rooms', ({ rooms }) => ({ status: 200, data: { online: rooms.stats(), rooms: rooms.list() } }), { admin: true });
  router.put(
    '/api/admin/live',
    ({ db, fcm, rooms, body }) => {
      const was = readLive(db),
        now = writeLive(db, body);
      for (const k in now) if (now[k] !== was[k]) wrote(db, `${k}: ${was[k]} -> ${now[k]}`);
      return { status: 200, data: overview(db, fcm, rooms) };
    },
    { admin: true },
  );

  // POST /api/admin/banner?mode=once|always&link=https://... with the picture as the body
  router.post(
    '/api/admin/banner',
    ({ db, fcm, rooms, body, query }) => {
      const type = imageType(body),
        link = query.get('link') || '',
        mode = query.get('mode') || 'always';
      if (!type) throw new HttpError(400, 'Sirf PNG, JPG ya WebP photo chalegi');
      if (link && !(/^https:\/\/\S{4,300}$/.test(link) && URL.canParse(link))) throw new HttpError(400, 'Link https:// se shuru hona chahiye');
      if (mode !== 'once' && mode !== 'always') throw new HttpError(400, 'Banner kab dikhana hai, yeh chuno');
      if (banners(db).length >= BANNERS) throw new HttpError(409, `${BANNERS} banner lage hain. Pehle ek hatao`, 'BANNER_FULL');
      db.prepare('INSERT INTO banner (type, data, link, mode) VALUES (?, ?, ?, ?)').run(type, body, link, mode);
      wrote(db, `banner lagaya (${mode})`);
      return { status: 201, data: overview(db, fcm, rooms) };
    },
    { admin: true, raw: BANNER_MAX },
  );
  router.delete(
    '/api/admin/banner/:id',
    ({ db, fcm, rooms, params }) => {
      db.prepare('DELETE FROM banner WHERE id = ?').run(Number(params.id) || 0);
      wrote(db, `banner ${Number(params.id) || 0} hataya`);
      return { status: 200, data: overview(db, fcm, rooms) };
    },
    { admin: true },
  );

  // GET /api/admin/haal — is everything well?
  router.get('/api/admin/haal', ({ db, rooms }) => ({ status: 200, data: haal(db, rooms) }), { admin: true });
  // GET /api/admin/backup — a fresh copy of everything the server knows
  router.get(
    '/api/admin/backup',
    ({ db }) => {
      const file = backup(db, tmpdir()),
        data = readFileSync(file);
      rmSync(file);
      wrote(db, 'backup download kiya');
      return { file: data, type: 'application/vnd.sqlite3', download: `bambai-${new Date().toISOString().slice(0, 10)}.db` };
    },
    { admin: true },
  );

  // POST /api/admin/push — answers at once; the page reads the count from push_log
  router.post(
    '/api/admin/push',
    ({ db, fcm, body }) => {
      const title = requireString(body.title, 'title', { min: 2, max: 60 }),
        text = requireString(body.body, 'body', { min: 2, max: 200 });
      if (!fcm) throw new HttpError(503, 'Firebase abhi set nahi hai (FIREBASE_SERVICE_ACCOUNT)', 'PUSH_NOT_READY');
      if (db.prepare("SELECT 1 FROM push_log WHERE status = 'sending'").get()) {
        throw new HttpError(409, 'Pichla message abhi ja raha hai', 'PUSH_BUSY');
      }
      const { lastInsertRowid } = db.prepare('INSERT INTO push_log (title, body) VALUES (?, ?)').run(title, text);
      wrote(db, `notification: ${title}`);
      broadcast(db, fcm, lastInsertRowid, title, text).catch((e) => console.error('[push]', e));
      return { status: 202, data: { id: Number(lastInsertRowid) } };
    },
    { admin: true },
  );
}
