import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';
import { createFcm } from '../src/push.js';

const KEY = 'test-admin-key-1234567890';

/** A real server on a free port */
async function start(options = {}) {
  const db = createDatabase(':memory:'),
    server = createApp(db, { rateLimitMax: 1000, authRateLimitMax: 1000, adminKey: KEY, ...options });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = { 'X-Admin-Key': KEY }) => {
    const r = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  return { db, base, call, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => { db.close(); r(); }); }) };
}

test('admin needs the key, and stays closed without one', async () => {
  const s = await start(), off = await start({ adminKey: '' });
  try {
    assert.equal((await s.call('GET', '/api/admin/live', null, {})).status, 401);
    assert.equal((await s.call('PUT', '/api/admin/live', { maintenance: true }, { 'X-Admin-Key': 'wrong' })).status, 401);
    assert.equal((await s.call('GET', '/api/admin/live')).status, 200);
    assert.equal((await off.call('GET', '/api/admin/live', null, {})).status, 503);
    assert.match(await (await fetch(s.base + '/admin')).text(), /Bambai Safar admin/);
  } finally {
    await s.close();
    await off.close();
  }
});

test('maintenance and force update reach only the right phones', async () => {
  const s = await start();
  const ask = async (q) => (await s.call('GET', `/api/status?${q}`, null, {})).json;
  try {
    let r = await ask('platform=android&build=12');
    assert.equal(r.maintenance, null);
    assert.equal(r.update, null);
    await s.call('PUT', '/api/admin/live', { maintenance: true, maintenanceMessage: 'Kaam chal raha hai', minAndroidBuild: 13, latestAndroidBuild: 13 });
    r = await ask('platform=android&build=12');
    assert.equal(r.maintenance.message, 'Kaam chal raha hai');
    assert.ok(r.update);
    assert.equal((await ask('platform=android&build=13')).update, null);
    assert.equal((await ask('platform=ios&build=12')).update, null);
    assert.equal((await ask('platform=web')).update, null);
    assert.equal((await s.call('PUT', '/api/admin/live', { minIosBuild: 13 })).status, 400);
    assert.equal((await s.call('PUT', '/api/admin/live', { maintenance: 'false' })).status, 400);
    assert.equal((await s.call('PUT', '/api/admin/live', { iosUrl: 'https://evil.example/' })).status, 400);
  } finally {
    await s.close();
  }
});

test('push goes to every saved phone, drops dead tokens and counts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bambai-')),
    file = join(dir, 'sa.json'),
    { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }),
    seen = [];
  writeFileSync(file, JSON.stringify({ project_id: 'p', client_email: 'a@p', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
  let logins = 0;
  const fetchFn = async (url, o) => {
    if (url.includes('oauth2')) {
      logins++;
      return Response.json({ access_token: 'x', expires_in: 3600 });
    }
    const { message } = JSON.parse(o.body);
    seen.push(message);
    if (message.token.startsWith('dead')) return new Response('{"errorCode":"UNREGISTERED"}', { status: 404 });
    if (message.token.startsWith('fail')) return new Response('oops', { status: 500 });
    return Response.json({});
  };
  const s = await start({ fcm: createFcm({ file, fetchFn }) }), none = await start();
  try {
    for (const t of ['good', 'dead', 'fail', 'good'])
      assert.equal((await s.call('POST', '/api/push/register', { token: t + '-token-abcdefghijkl' }, {})).status, 200);
    assert.equal((await s.call('POST', '/api/push/register', { token: 'x' }, {})).status, 400);
    assert.equal((await s.call('POST', '/api/admin/push', { title: 'Namaste', body: 'Naya map' })).status, 202);
    let push;
    for (let i = 0; i < 50; i++) {
      push = (await s.call('GET', '/api/admin/live')).json.push;
      if (push.log[0].status !== 'sending') break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const { status, sent, failed, removed } = push.log[0];
    assert.deepEqual({ status, sent, failed, removed }, { status: 'done', sent: 1, failed: 1, removed: 1 });
    assert.equal(push.phones, 2);
    assert.equal(logins, 1);
    assert.equal(seen[0].android.notification.channel_id, 'khabar');
    assert.equal((await none.call('POST', '/api/admin/push', { title: 'Namaste', body: 'Hello' })).status, 503);
  } finally {
    await s.close();
    await none.close();
    rmSync(dir, { recursive: true });
  }
});

test('behind a proxy each player has their own limit, and a forged header does not help', async () => {
  const s = await start({ trustProxy: true, rateLimitMax: 2 });
  const from = async (xff) => (await s.call('GET', '/api/config', null, { 'X-Forwarded-For': xff })).status;
  try {
    assert.equal(await from('1.1.1.1'), 200);
    assert.equal(await from('9.9.9.9, 1.1.1.1'), 200);
    assert.equal(await from('8.8.8.8, 1.1.1.1'), 429);
    assert.equal(await from('2.2.2.2'), 200);
  } finally {
    await s.close();
  }
});
