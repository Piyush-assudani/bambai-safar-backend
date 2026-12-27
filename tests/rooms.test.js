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

test('banner: upload, show, replace, remove', async () => {
  const s = await start(),
    png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]),
    call = (method, path, body, key = KEY) => fetch(`http://${s.at}${path}`, { method, body, headers: { 'X-Admin-Key': key } });
  try {
    assert.equal((await (await call('GET', '/api/status')).json()).banner, null);
    assert.equal((await call('POST', '/api/admin/banner', png, 'no')).status, 401);
    assert.equal((await call('POST', '/api/admin/banner', '<svg onload=alert(1)>aaaaaaaaaaaaaaaaaaaaaaaa')).status, 400);
    assert.equal((await call('POST', '/api/admin/banner?link=javascript:alert(1)', png)).status, 400);
    assert.equal((await call('POST', '/api/admin/banner', Buffer.concat([png, Buffer.alloc(1024 * 1024)]))).status, 413);
    assert.equal((await call('POST', '/api/admin/banner?link=' + encodeURIComponent('https://example.com/a'), png)).status, 201);
    const b = (await (await call('GET', '/api/status')).json()).banner;
    assert.equal(b.link, 'https://example.com/a');
    const r = await call('GET', '/api/banner/' + b.id);
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), png);
    await call('POST', '/api/admin/banner', png);
    assert.equal((await call('GET', '/api/banner/' + b.id)).status, 404);
    await call('DELETE', '/api/admin/banner');
    assert.equal((await (await call('GET', '/api/status')).json()).banner, null);
  } finally {
    await s.close();
  }
});
