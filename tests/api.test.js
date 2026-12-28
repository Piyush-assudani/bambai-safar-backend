import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';
import { computeRepairCost, computeSawaariFare } from '../src/gameData.js';

async function startTestServer(options = {}) {
  const db = createDatabase(':memory:');
  const server = createApp(db, { accounts: true, rateLimitMax: 1000, authRateLimitMax: 1000, ...options });

  /** Dispatches straight through the real HTTP request listener (works even when loopback ports are sandboxed). */
  async function request(method, path, { body, token, adminKey } = {}) {
    const raw = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const headers = { host: '127.0.0.1:4000' };
    if (raw) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(raw.length);
    }
    if (adminKey) headers['x-admin-key'] = adminKey;
    if (token) headers.authorization = `Bearer ${token}`;

    const req = Readable.from(raw ? [raw] : []);
    req.method = method;
    req.url = path;
    req.headers = headers;
    req.socket = { remoteAddress: '127.0.0.1' };

    return new Promise((resolve) => {
      const outHeaders = {};
      let status = 200;
      const chunks = [];
      const res = {
        setHeader(k, v) {
          outHeaders[k.toLowerCase()] = v;
        },
        writeHead(code, hdrs = {}) {
          status = code;
          for (const [k, v] of Object.entries(hdrs)) outHeaders[k.toLowerCase()] = v;
        },
        end(chunk) {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status,
            headers: outHeaders,
            json: text ? JSON.parse(text) : null,
          });
        },
      };
      server.emit('request', req, res);
    });
  }

  async function close() {
    db.close();
  }

  return { request, close };
}

test('health, config, quotes, and public catalogs work', async () => {
  const { request, close } = await startTestServer();
  try {
    const h = await request('GET', '/api/health');
    assert.equal(h.status, 200);
    assert.equal(h.json.status, 'ok');
    assert.equal(h.json.game, 'Bambai Safar');

    const cfg = await request('GET', '/api/config');
    assert.equal(cfg.status, 200);
    assert.equal(cfg.json.counts.cars, 8);
    assert.equal(cfg.json.counts.laws, 9);

    const q = await request('GET', '/api/quotes');
    assert.equal(q.status, 200);
    assert.equal(typeof q.json.quote, 'string');
    assert.ok(q.json.reminders.length >= 7);

    const cars = await request('GET', '/api/garage/cars');
    assert.equal(cars.json.cars.length, 8);

    const laws = await request('GET', '/api/challans/laws');
    assert.equal(laws.json.laws.length, 9);

    const places = await request('GET', '/api/places');
    assert.ok(places.json.places.length >= 25);
  } finally {
    await close();
  }
});

test('register, login, guest, upgrade, and auth guards', async () => {
  const { request, close } = await startTestServer();
  try {
    // Unauthorized access blocked
    const unauth = await request('GET', '/api/save');
    assert.equal(unauth.status, 401);

    // Register
    const reg = await request('POST', '/api/auth/register', {
      body: { username: 'piyush', password: 'secret-password', displayName: 'Piyush' },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.json.token);
    assert.equal(reg.json.player.username, 'piyush');

    // Duplicate username rejected
    const dup = await request('POST', '/api/auth/register', {
      body: { username: 'piyush', password: 'another-password' },
    });
    assert.equal(dup.status, 409);

    // Bad login rejected
    const bad = await request('POST', '/api/auth/login', {
      body: { username: 'piyush', password: 'wrong' },
    });
    assert.equal(bad.status, 401);

    // Good login works
    const login = await request('POST', '/api/auth/login', {
      body: { username: 'piyush', password: 'secret-password' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.json.token);

    // Guest -> upgrade
    const guest = await request('POST', '/api/auth/guest', { body: { displayName: 'Guest Rider' } });
    assert.equal(guest.status, 201);
    assert.equal(guest.json.player.isGuest, true);

    const up = await request('POST', '/api/auth/upgrade', {
      token: guest.json.token,
      body: { username: 'mumbai_rider', password: 'strong-password' },
    });
    assert.equal(up.status, 200);
    assert.equal(up.json.player.isGuest, false);
    assert.equal(up.json.player.username, 'mumbai_rider');
  } finally {
    await close();
  }
});

test('save sync protects authoritative economy fields', async () => {
  const { request, close } = await startTestServer();
  try {
    const g = await request('POST', '/api/auth/guest');
    const token = g.json.token;

    const initial = await request('GET', '/api/save', { token });
    assert.equal(initial.status, 200);
    assert.equal(initial.json.save.money, 500);
    assert.equal(initial.json.save.car, 'taxi');

    // Attempt to cheat money while syncing legitimate settings
    const synced = await request('PATCH', '/api/save', {
      token,
      body: {
        money: 999999,
        due: 0,
        time: 'night',
        wx: 'baarish',
        car: 'maruti',
        colors: { maruti: '#2b5d86' },
        at: [100.5, 420.25, 1.57, 0],
        radio: false,
      },
    });
    assert.equal(synced.status, 200);
    assert.equal(synced.json.save.money, 500); // server-authoritative!
    assert.equal(synced.json.save.time, 'night');
    assert.equal(synced.json.save.wx, 'baarish');
    assert.equal(synced.json.save.car, 'maruti');
    assert.equal(synced.json.save.colors.maruti, '#2b5d86');
    assert.equal(synced.json.save.radio, false);
    assert.deepEqual(synced.json.save.at, [100.5, 420.25, 1.57, 0]);

    // Invalid enum rejected
    const invalid = await request('PATCH', '/api/save', { token, body: { wx: 'snow' } });
    assert.equal(invalid.status, 400);
  } finally {
    await close();
  }
});

test('sawaari, challan defer + auto-deduct, garage repair, places, and leaderboard', async () => {
  const { request, close } = await startTestServer();
  try {
    const reg = await request('POST', '/api/auth/register', {
      body: { username: 'cab_boss', password: 'password123', displayName: 'Cab Boss' },
    });
    const token = reg.json.token;

    // 1. Issue a speed challan (₹400) and defer it -> due = 400
    const ch = await request('POST', '/api/challans', {
      token,
      body: { offence: 'speed', x: 10, z: 500 },
    });
    assert.equal(ch.status, 201);
    assert.equal(ch.json.challan.final_fine, 400);

    const def = await request('POST', `/api/challans/${ch.json.challan.id}/defer`, { token });
    assert.equal(def.status, 200);
    assert.equal(def.json.due, 400);

    // 2. Start & complete a long sawaari trip (Marine Drive -> CSMT)
    const start = await request('POST', '/api/sawaari/start', {
      token,
      body: { startX: 0, startZ: 760, destination: 'CSMT', passengerId: 'raju' },
    });
    assert.equal(start.status, 201);
    const expectedFare = computeSawaariFare(0, 760, 810, 760);
    assert.equal(start.json.trip.fare, expectedFare);

    // Cannot start second active trip simultaneously
    const second = await request('POST', '/api/sawaari/start', {
      token,
      body: { startX: 0, startZ: 760 },
    });
    assert.equal(second.status, 409);

    const done = await request('POST', '/api/sawaari/complete', {
      token,
      body: { tripId: start.json.trip.id },
    });
    assert.equal(done.status, 200);
    assert.equal(done.json.fareEarned, expectedFare);
    // 500 + expectedFare >= 400 + 50, so deferred challan auto-deducts
    assert.equal(done.json.autoDeductedChallan, 400);
    assert.equal(done.json.due, 0);
    assert.equal(done.json.money, 500 + expectedFare - 400);

    // 3. Garage select, paint rejection for taxi, paint success for amby, and Chhotu repair
    const badPaint = await request('POST', '/api/garage/paint', {
      token,
      body: { carId: 'taxi', color: '#112233' },
    });
    assert.equal(badPaint.status, 400);

    const sel = await request('POST', '/api/garage/select', { token, body: { carId: 'amby' } });
    assert.equal(sel.status, 200);
    assert.equal(sel.json.car.id, 'amby');

    const paint = await request('POST', '/api/garage/paint', {
      token,
      body: { carId: 'amby', color: '#7d1f1a' },
    });
    assert.equal(paint.status, 200);

    const expectedRepair = computeRepairCost('amby', 0.5);
    const repair = await request('POST', '/api/garage/repair', {
      token,
      body: { damageLevel: 0.5 },
    });
    assert.equal(repair.status, 200);
    assert.equal(repair.json.billedCost, expectedRepair);
    // Player has ₹260 left (500 + 160 - 400), so Chhotu partial-pay accepts ₹260 cleanly
    assert.equal(repair.json.paidAmount, 260);
    assert.equal(repair.json.wasShort, true);
    assert.equal(repair.json.money, 0);
    assert.equal(repair.json.garageVisits, 1);

    // 4. Visit a Mumbai landmark
    const v1 = await request('POST', '/api/places/visit', {
      token,
      body: { placeName: 'Gateway of India' },
    });
    assert.equal(v1.status, 201);
    assert.equal(v1.json.discoveredNew, true);

    const v2 = await request('POST', '/api/places/visit', {
      token,
      body: { placeName: 'Gateway of India' },
    });
    assert.equal(v2.status, 200);
    assert.equal(v2.json.discoveredNew, false);

    // 5. Leaderboard reflects progress
    const lb = await request('GET', '/api/leaderboard?by=trips');
    assert.equal(lb.status, 200);
    assert.equal(lb.json.entries[0].username, 'cab_boss');
    assert.equal(lb.json.entries[0].tripsCompleted, 1);
    assert.equal(lb.json.entries[0].placesVisited, 1);

    // 6. Clean driving filter works
    const drive = await request('POST', '/api/save/drive', {
      token,
      body: { distanceM: 1200, playSeconds: 180, started: true, at: [0, 965, -1.57, 0] },
    });
    assert.equal(drive.status, 200);
    assert.ok(drive.json.save.stats.distanceM >= 1200);

    const cleanLb = await request('GET', '/api/leaderboard?by=clean_driving');
    assert.equal(cleanLb.status, 200);
    assert.equal(cleanLb.json.entries.length, 1);
  } finally {
    await close();
  }
});

test('severe challan pleading is honest and reset restores defaults', async () => {
  const { request, close } = await startTestServer();
  try {
    const g = await request('POST', '/api/auth/guest');
    const token = g.json.token;

    const copCh = await request('POST', '/api/challans', {
      token,
      body: { offence: 'cop' },
    });
    assert.equal(copCh.status, 201);
    assert.equal(copCh.json.challan.final_fine, 500);

    const plead = await request('POST', `/api/challans/${copCh.json.challan.id}/plead`, { token });
    assert.equal(plead.status, 200);
    assert.equal(plead.json.outcome, 'rejected');

    const pay = await request('POST', `/api/challans/${copCh.json.challan.id}/pay`, { token });
    assert.equal(pay.status, 200);
    assert.equal(pay.json.money, 0);

    const reset = await request('POST', '/api/save/reset', { token });
    assert.equal(reset.status, 200);
    assert.equal(reset.json.save.money, 500);
    assert.equal(reset.json.save.challan, 0);
  } finally {
    await close();
  }
});
