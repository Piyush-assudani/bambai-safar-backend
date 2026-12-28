import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { config } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging',
  PARALLEL = 50;

/** Sends through Firebase Cloud Messaging (HTTP v1). Returns null when no service account is set up. */
export function createFcm({ file = config.firebaseServiceAccount, fetchFn = fetch } = {}) {
  if (!file) return null;
  const sa = JSON.parse(readFileSync(file, 'utf8'));
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT file is not a Firebase service account key');
  }
  let access = null;

  async function accessToken() {
    const now = Math.floor(Date.now() / 1000);
    if (access && access.until > now + 60) return access.token;
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
      iss: sa.client_email,
      scope: SCOPE,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
    const r = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`Google sign-in failed (${r.status})`);
    const j = await r.json();
    access = { token: j.access_token, until: now + j.expires_in };
    return access.token;
  }

  /** 'sent', 'gone' (the app was removed or the token is dead) or 'failed' */
  async function sendOne(token, title, body) {
    const r = await fetchFn(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken()}` },
      body: JSON.stringify({
        message: { token, notification: { title, body }, android: { notification: { channel_id: 'khabar' } } },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (r.ok) return 'sent';
    const text = await r.text();
    if (r.status === 404 && text.includes('UNREGISTERED')) return 'gone';
    if (r.status === 400 && /INVALID_ARGUMENT/.test(text) && /token/i.test(text)) return 'gone'; // never was a real phone
    console.error(`[push] FCM ${r.status}: ${text.slice(0, 200)}`);
    return 'failed';
  }

  return { accessToken, sendOne };
}

/** Sends one message to every saved phone and keeps the count in push_log */
export async function broadcast(db, fcm, logId, title, body) {
  const tokens = db.prepare('SELECT token FROM push_tokens').all().map((r) => r.token),
    count = { sent: 0, gone: 0, failed: 0 };
  let status = 'done';
  try {
    await fcm.accessToken(); // a bad key fails once here, not once per phone
    let i = 0;
    const worker = async () => {
      while (i < tokens.length) {
        const token = tokens[i++];
        let how = await fcm.sendOne(token, title, body).catch(() => 'failed');
        if (how === 'failed') how = await fcm.sendOne(token, title, body).catch(() => 'failed'); // once more: most failures are a hiccup
        count[how]++;
        if (how === 'gone') db.prepare('DELETE FROM push_tokens WHERE token = ?').run(token);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  } catch (e) {
    console.error('[push]', e.message);
    status = 'error';
  }
  db.prepare('UPDATE push_log SET status = ?, sent = ?, failed = ?, removed = ? WHERE id = ?').run(
    status,
    count.sent,
    count.failed,
    count.gone,
    logId,
  );
}
