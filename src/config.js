import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = resolve(__dirname, '..');

/** Minimal .env loader (no external dependency needed) */
function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile(resolve(ROOT_DIR, '.env'));

const nodeEnv = process.env.NODE_ENV || 'development';
const envSecret = process.env.JWT_SECRET;
const jwtSecret =
  envSecret && envSecret !== 'change-me-to-a-long-random-secret'
    ? envSecret
    : nodeEnv === 'test'
      ? 'test-only-bambai-safar-secret-key-2026'
      : randomBytes(32).toString('hex');

export const usingEphemeralSecret =
  nodeEnv !== 'test' && (!envSecret || envSecret === 'change-me-to-a-long-random-secret');

export const config = {
  env: nodeEnv,
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '127.0.0.1',
  dbPath:
    process.env.DB_PATH === ':memory:'
      ? ':memory:'
      : resolve(ROOT_DIR, process.env.DB_PATH || './data/bambai-safar.db'),
  jwtSecret,
  jwtTtlSeconds: Math.max(300, Number(process.env.JWT_TTL_SECONDS || 60 * 60 * 24 * 30)),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5199,http://127.0.0.1:5199,http://localhost:5198,https://localhost,capacitor://localhost')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  rateLimitWindowMs: Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000)),
  rateLimitMax: Math.max(10, Number(process.env.RATE_LIMIT_MAX || 120)),
  authRateLimitMax: Math.max(5, Number(process.env.AUTH_RATE_LIMIT_MAX || 25)),
  maxBodyBytes: 64 * 1024,
  /** Admin page password. Unset = admin is closed */
  adminKey: process.env.ADMIN_KEY || '',
  /** The older account, save and leaderboard addresses. The game does not use them; closed unless asked for */
  accounts: process.env.ENABLE_ACCOUNTS === '1',
  /** Players behind one address: a mobile network puts thousands behind one */
  perIp: Math.max(5, Number(process.env.PER_IP || 100)),
  /** Everybody online at once, over all rooms */
  maxPlayers: Math.max(10, Number(process.env.MAX_PLAYERS || 500)),
  /** Set to 1 only behind a proxy (Render, Railway, nginx...), so that each player is rate limited alone */
  trustProxy: process.env.TRUST_PROXY === '1',
  firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT
    ? resolve(ROOT_DIR, process.env.FIREBASE_SERVICE_ACCOUNT)
    : '',
};
