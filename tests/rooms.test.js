import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';
import { cleanName } from '../src/rooms.js';

const KEY = 'test-admin-key-1234567890',
  ORIGIN = 'https://localhost';
async function start(rooms = {}) {
  const db = createDatabase(':memory:'),
    server = createApp(db, { rateLimitMax: 1000, authRateLimitMax: 1000, adminKey: KEY, corsOrigins: [ORIGIN], rooms: { tick: 20, ...rooms } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = `127.0.0.1:${server.address().port}`,
    open = [];
  const join = (name, o = {}) =>
    new Promise((res, rej) => {
      const ws = new WebSocket(`ws://${at}/ws`, { origin: o.origin || ORIGIN }),
        got = [];
      open.push(ws);
      ws.got = got;
      ws.on('message', (d) => {
        const m = JSON.parse(d);
        got.push(m);
        if (m.t === 'in') ((ws.me = m), res(ws));
      });
      ws.on('open', () => ws.send(o.raw || JSON.stringify({ t: 'hi', name, car: 'taxi', ...o.hi })));
      ws.on('error', rej);
      ws.on('close', (c) => ((ws.code = c), rej(new Error('closed ' + c))));
    });
  return { at, server, join, close: () => new Promise((r) => { open.forEach((w) => w.terminate()); server.closeAllConnections(); server.close(() => { db.close(); r(); }); }) };
}
const until = async (f) => {
  for (let i = 0; i < 100; i++) {
    const v = f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('waited too long');
};

test('ten to a room, the eleventh starts the next, a free seat is filled again', async () => {
  const s = await start();
  try {
    const l = [];
    for (let i = 0; i < 11; i++) l.push(await s.join('Chalak ' + i));
    assert.equal(l[9].me.who.length, 9);
    assert.equal(l[10].me.who.length, 0);
    assert.deepEqual(s.server.rooms.stats(), { players: 11, rooms: 2, max: 10 });
    l[3].close();
    await until(() => l[0].got.find((m) => m.t === 'out' && m.id === l[3].me.id));
    assert.equal((await s.join('Naya')).me.who.length, 9);
  } finally {
    await s.close();
  }
});

test('names, cars and places reach the others; rubbish does not', async () => {
  const s = await start();
  try {
    const a = await s.join('Raju', { hi: { car: 'maruti', col: '#2b5d86' } }),
      b = await s.join('<b>Meena</b>', { hi: { car: 'maruti', col: 'url(x)' } });
    assert.deepEqual(b.me.who, [{ id: a.me.id, name: 'Raju', car: 'maruti', col: '#2b5d86' }]);
    const j = await until(() => a.got.find((m) => m.t === 'join'));
    assert.equal(j.p.name, 'bMeenab');
    assert.equal(j.p.col, null);
    a.send(JSON.stringify([1, 2, 'x', 0, 0, 0, 0, 0]));
    a.send(JSON.stringify([99999, 2, 0, 0, 0, 0, 0, 0]));
    a.send(JSON.stringify([-1500.123, 415, 7.6, 1, 0, 0, 12, 1]));
    const m = await until(() => b.got.find((q) => q.t === 's'));
    assert.deepEqual(m.p, [[a.me.id, -1500.12, 415, 7.6, 1, 0, 0, 12, 1]]);
    const get = (key) => fetch(`http://${s.at}/api/admin/rooms`, { headers: { 'X-Admin-Key': key } });
    assert.equal((await get('wrong')).status, 401);
    const l = await (await get(KEY)).json();
    assert.equal(l.rooms.length, 1);
    assert.deepEqual(l.rooms[0].players.map((p) => [p.name, p.car, p.city, p.kmh]), [['Raju', 'Chhoti', 'Balotra', 43], ['bMeenab', 'Chhoti', null, 0]]);
  } finally {
    await s.close();
  }
});

test('strangers, floods and bad greetings are turned away', async () => {
  const s = await start({ perIp: 3 });
  try {
    await assert.rejects(s.join('x', { origin: 'https://evil.example' }));
    await assert.rejects(s.join('x', { raw: 'not json' }), /1008/);
    await assert.rejects(s.join('x', { hi: { car: '__proto__' } }), /1008/);
    const a = await s.join('Tez');
    for (let i = 0; i < 60; i++) a.send('[0,0,0,0,0,0,0,0]');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(a.code, undefined); // a burst after a bad line is forgiven
    for (let i = 0; i < 300; i++) a.send('[0,0,0,0,0,0,0,0]');
    await until(() => a.code === 1008);
    await Promise.all([s.join('Ek'), s.join('Do'), s.join('Teen')]);
    await assert.rejects(s.join('Chaar'));
  } finally {
    await s.close();
  }
});

test('names are cleaned', () => {
  assert.equal(cleanName('  Piyush   Bhai '), 'Piyush Bhai');
  assert.equal(cleanName('पीयूष'), 'पीयूष');
  for (const n of ['Gandhi', 'Shital', 'Choti', 'Brandi']) assert.equal(cleanName(n), n);
  assert.equal(cleanName('a'), null);
  assert.equal(cleanName('f.u.c.k'), null);
  assert.equal([...cleanName('x'.repeat(50))].length, 14);
  assert.equal(cleanName('\u202Eabc'), 'abc');
});

test('banner: several at once, two kinds, remove one', async () => {
  const s = await start(),
    png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]),
    call = (method, path, body, key = KEY) => fetch(`http://${s.at}${path}`, { method, body, headers: { 'X-Admin-Key': key } });
  try {
    assert.deepEqual((await (await call('GET', '/api/status')).json()).banners, []);
    assert.equal((await call('POST', '/api/admin/banner', png, 'no')).status, 401);
    assert.equal((await call('POST', '/api/admin/banner', '<svg onload=alert(1)>aaaaaaaaaaaaaaaaaaaaaaaa')).status, 400);
    assert.equal((await call('POST', '/api/admin/banner?link=javascript:alert(1)', png)).status, 400);
    assert.equal((await call('POST', '/api/admin/banner', Buffer.concat([png, Buffer.alloc(1024 * 1024)]))).status, 413);
    assert.equal((await call('POST', '/api/admin/banner?mode=once&link=' + encodeURIComponent('https://example.com/a'), png)).status, 201);
    const b = (await (await call('GET', '/api/status')).json()).banners[0];
    assert.equal(b.mode, 'once');
    assert.equal(b.link, 'https://example.com/a');
    const r = await call('GET', '/api/banner/' + b.id);
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), png);
    assert.equal((await call('POST', '/api/admin/banner?mode=kabhi', png)).status, 400);
    await call('POST', '/api/admin/banner', png);
    const two = (await (await call('GET', '/api/status')).json()).banners;
    assert.deepEqual(two.map((q) => q.mode), ['once', 'always']);
    assert.equal((await call('DELETE', '/api/admin/banner/' + b.id, undefined, 'no')).status, 401);
    await call('DELETE', '/api/admin/banner/' + b.id);
    assert.equal((await call('GET', '/api/banner/' + b.id)).status, 404);
    assert.deepEqual((await (await call('GET', '/api/status')).json()).banners, [two[1]]);
    for (let i = 0; i < 9; i++) assert.equal((await call('POST', '/api/admin/banner', png)).status, 201);
    assert.equal((await call('POST', '/api/admin/banner', png)).status, 409);
  } finally {
    await s.close();
  }
});

test('a database with the older banner table is brought up to date', async () => {
  const { DatabaseSync } = await import('node:sqlite'),
    { mkdtempSync, rmSync } = await import('node:fs'),
    { tmpdir } = await import('node:os'),
    { join } = await import('node:path'),
    { createDatabase } = await import('../src/db.js'),
    dir = mkdtempSync(join(tmpdir(), 'banner-')),
    old = new DatabaseSync(join(dir, 'a.db'));
  old.exec("CREATE TABLE banner (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, data BLOB NOT NULL, link TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))); INSERT INTO banner (type, data) VALUES ('image/png', x'00')");
  old.close();
  const db = createDatabase(join(dir, 'a.db'));
  assert.equal(db.prepare('SELECT mode FROM banner').get().mode, 'always');
  db.close();
  rmSync(dir, { recursive: true });
});

test('friends meet by a code; a wrong code says so; strangers are not seated there', async () => {
  const s = await start();
  try {
    const a = await s.join('Asha', { hi: { room: 'new' } });
    assert.match(a.me.code, /^[A-Z]{4}$/);
    const stranger = await s.join('Koi');
    assert.equal(stranger.me.who.length, 0);
    const b = await s.join('Bittu', { hi: { room: a.me.code.toLowerCase() } });
    assert.deepEqual(b.me.who.map((q) => q.name), ['Asha']);
    await assert.rejects(s.join('Galat', { hi: { room: 'ZZZZ' } }), /1000/);
  } finally {
    await s.close();
  }
});

test('phrases are relayed, a race is won by whoever drives there, not by whoever hops', async () => {
  const s = await start({ grid: 30 });
  try {
    const [a, b, c] = await Promise.all([s.join('Ek'), s.join('Do'), s.join('Teen')]),
      put = (w, x) => w.send(JSON.stringify([x, 0, 0, 0, 0, 0, 10, 0, Math.floor(performance.now())]));
    a.send(JSON.stringify({ t: 'say', n: 3 }));
    assert.equal((await until(() => b.got.find((m) => m.t === 'say'))).n, 3);
    for (const w of [a, b, c]) put(w, 0);
    await new Promise((r) => setTimeout(r, 60));
    a.send(JSON.stringify({ t: 'race', x: 20, z: 0 }));
    assert.equal((await until(() => a.got.find((m) => m.t === 'no'))).why, 'far');
    a.send(JSON.stringify({ t: 'race', x: 300, z: 0 }));
    assert.equal((await until(() => c.got.find((m) => m.t === 'race'))).x, 300);
    const [room] = s.server.rooms.list();
    assert.equal(room.racing, true);
    await new Promise((r) => setTimeout(r, 40));
    put(c, 300); // carried there: does not count
    for (let x = 50; x <= 300; x += 50) {
      put(a, x);
      if (x < 300) put(b, x);
      await new Promise((r) => setTimeout(r, 8));
    }
    put(b, 295);
    assert.deepEqual((await until(() => b.got.find((m) => m.t === 'raceend'))).top.map((q) => q[0]), [a.me.id, b.me.id]);
  } finally {
    await s.close();
  }
});

test('a broken line gets its seat back; whoever hops about all the time is sent away', async () => {
  const s = await start();
  try {
    const a = await s.join('Ek'),
      b = await s.join('Do');
    b.terminate();
    await until(() => a.got.find((m) => m.t === 'out'));
    const again = await s.join('Do', { hi: { back: b.me.token } });
    assert.equal(again.me.id, b.me.id);
    for (let i = 0; i < 20; i++) again.send(JSON.stringify([i % 2 ? 900 : -900, 0, 0, 0, 0, 0, 0, 0]));
    await until(() => again.code === 1008);
  } finally {
    await s.close();
  }
});

test('a player can be reported; the owner sees it, how the server is, and can take a copy home', async () => {
  const s = await start(),
    get = (path, key = KEY) => fetch(`http://${s.at}${path}`, { headers: { 'X-Admin-Key': key } });
  try {
    const a = await s.join('Ek'),
      b = await s.join('Bura');
    a.send(JSON.stringify({ t: 'report', id: b.me.id }));
    await new Promise((r) => setTimeout(r, 60));
    const h = await (await get('/api/admin/haal')).json();
    assert.equal(h.reports[0].name, 'Bura');
    assert.equal(h.rooms.connections, 2);
    const copy = Buffer.from(await (await get('/api/admin/backup')).arrayBuffer());
    assert.equal(copy.toString('latin1', 0, 15), 'SQLite format 3');
    assert.equal((await get('/api/admin/backup', 'galat')).status, 401);
    // addresses the game does not use are closed, and broken ones do not hurt
    assert.equal((await fetch(`http://${s.at}/api/auth/guest`, { method: 'POST' })).status, 404);
    assert.equal((await get('/api/banner/%')).status, 400);
    assert.match((await get('/admin')).headers.get('content-security-policy'), /script-src 'nonce-/);
  } finally {
    await s.close();
  }
});
