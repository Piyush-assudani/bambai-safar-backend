import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { extractBearer, verifyToken } from './auth.js';
import { HttpError, isPlainObject } from './validate.js';
import { registerMetaRoutes } from './routes/meta.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerSaveRoutes } from './routes/save.js';
import { registerSawaariRoutes } from './routes/sawaari.js';
import { registerChallanRoutes } from './routes/challan.js';
import { registerGarageRoutes } from './routes/garage.js';
import { registerPlacesRoutes } from './routes/places.js';
import { registerLeaderboardRoutes } from './routes/leaderboard.js';
import { registerLiveRoutes } from './routes/live.js';
import { attachRooms } from './rooms.js';
import { log } from './ops.js';

/** Lightweight pattern router supporting :param segments */
function createRouter() {
  const routes = [];

  function add(method, pattern, handler, options = {}) {
    const keys = [];
    const regexStr = pattern
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          keys.push(seg.slice(1));
          return '([^/]+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    routes.push({
      method,
      pattern,
      regex: new RegExp(`^${regexStr}$`),
      keys,
      handler,
      auth: Boolean(options.auth),
      admin: Boolean(options.admin),
      raw: options.raw || 0, // the body is a file of at most this many bytes
    });
  }

  return {
    get: (p, h, o) => add('GET', p, h, o),
    post: (p, h, o) => add('POST', p, h, o),
    put: (p, h, o) => add('PUT', p, h, o),
    patch: (p, h, o) => add('PATCH', p, h, o),
    delete: (p, h, o) => add('DELETE', p, h, o),
    match(method, pathname) {
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = r.regex.exec(pathname);
        if (!m) continue;
        const params = {};
        r.keys.forEach((k, i) => {
          try {
            params[k] = decodeURIComponent(m[i + 1]);
          } catch {
            throw new HttpError(400, 'Adhoora address', 'BAD_URL');
          }
        });
        return { route: r, params };
      }
      return null;
    },
  };
}

/** Simple in-memory fixed-window rate limiter */
function createRateLimiter({ windowMs, max }) {
  const buckets = new Map();
  let lastPrune = Date.now();

  return (key) => {
    const now = Date.now();
    if (now - lastPrune > windowMs) {
      for (const [k, b] of buckets) {
        if (now > b.resetAt) buckets.delete(k);
      }
      lastPrune = now;
    }

    let bucket = buckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    return {
      allowed: bucket.count <= max,
      remaining: Math.max(0, max - bucket.count),
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  };
}

function setSecurityAndCorsHeaders(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (config.env === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000');

  const origin = req.headers.origin;
  if (config.corsOrigins.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  } else if (origin && config.corsOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

/** The address of the player: behind a trusted proxy it is the entry that proxy added last */
function clientIp(req, trustProxy) {
  const via = trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  const ip = via || req.socket.remoteAddress || 'unknown';
  // one home or phone owns a whole /64 of IPv6 addresses: counted as one
  return ip.includes(':') && !ip.startsWith('::ffff:') ? ip.split(':').slice(0, 4).join(':') + '::' : ip;
}

const sha = (s) => createHash('sha256').update(s).digest();
const isAdmin = (req, adminKey) => adminKey.length >= 16 && timingSafeEqual(sha(String(req.headers['x-admin-key'] || '')), sha(adminKey));
function requireAdmin(req, adminKey) {
  if (adminKey.length < 16) throw new HttpError(503, 'ADMIN_KEY server par set nahi hai (kam se kam 16 akshar)', 'ADMIN_OFF');
  if (!isAdmin(req, adminKey)) {
    throw new HttpError(401, 'Admin key galat hai', 'UNAUTHORIZED');
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readRawBody(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new HttpError(413, `File bahut badi hai (max ${Math.round(maxBytes / 1024)} KB)`, 'PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req, maxBytes) {
  const method = req.method || 'GET';
  if (method === 'GET' || method === 'HEAD' || method === 'DELETE') return {};

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new HttpError(413, 'Request body too large', 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  if (total === 0) return {};

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON body', 'INVALID_JSON');
  }
  if (!isPlainObject(parsed)) {
    throw new HttpError(400, 'JSON body must be an object', 'INVALID_JSON');
  }
  return parsed;
}

export function createApp(db, options = {}) {
  const router = createRouter();
  registerMetaRoutes(router);
  if (options.accounts ?? config.accounts) {
    registerAuthRoutes(router);
    registerSaveRoutes(router);
    registerSawaariRoutes(router);
    registerChallanRoutes(router);
    registerGarageRoutes(router);
    registerPlacesRoutes(router);
    registerLeaderboardRoutes(router);
  }
  registerLiveRoutes(router);
  const adminKey = options.adminKey ?? config.adminKey,
    trustProxy = options.trustProxy ?? config.trustProxy,
    fcm = options.fcm ?? null;

  const generalLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? config.rateLimitWindowMs,
    max: options.rateLimitMax ?? config.rateLimitMax,
  });
  const authLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? config.rateLimitWindowMs,
    max: options.authRateLimitMax ?? config.authRateLimitMax,
  });

  // what every phone asks at start must get through even when thousands share one address of a mobile network
  const openLimiter = createRateLimiter({ windowMs: options.rateLimitWindowMs ?? config.rateLimitWindowMs, max: 20 * (options.rateLimitMax ?? config.rateLimitMax) }),
    pushLimiter = createRateLimiter({ windowMs: options.rateLimitWindowMs ?? config.rateLimitWindowMs, max: Math.ceil((options.rateLimitMax ?? config.rateLimitMax) / 4) });
  let rooms = null,
    warned = false;
  const server = http.createServer(async (req, res) => {
    setSecurityAndCorsHeaders(req, res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (!URL.canParse(req.url || '/', 'http://localhost')) throw new HttpError(400, 'Adhoora address', 'BAD_URL');
      const url = new URL(req.url || '/', 'http://localhost');
      if (!trustProxy && !warned && req.headers['x-forwarded-for']) {
        warned = true;
        log('error', 'Server ek proxy ke peeche hai par TRUST_PROXY=1 nahi hai: sab players ek hi address se gine ja rahe hain');
      }
      const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

      const ip = clientIp(req, trustProxy);
      const isAuthPath = pathname.startsWith('/api/auth/') || pathname.startsWith('/api/admin/');
      // a wrong key is counted hard; the open page may ask often
      const limit = isAuthPath && !(pathname.startsWith('/api/admin/') && isAdmin(req, adminKey)) ? authLimiter(`auth:${ip}`) : /^\/api\/(status|banner|health)/.test(pathname) ? openLimiter(`open:${ip}`) : pathname.startsWith('/api/push/') ? pushLimiter(`push:${ip}`) : generalLimiter(`api:${ip}`);
      res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        throw new HttpError(429, 'Thoda ruk jao, bahut requests aa rahi hain!', 'RATE_LIMITED');
      }

      const matched = router.match(req.method || 'GET', pathname);
      if (!matched) {
        throw new HttpError(404, `Route not found: ${req.method} ${pathname}`, 'NOT_FOUND');
      }

      if (matched.route.admin) requireAdmin(req, adminKey);

      let user = null;
      if (matched.route.auth) {
        const token = extractBearer(req);
        const payload = verifyToken(token);
        if (!payload) {
          throw new HttpError(401, 'Valid Bearer token required', 'UNAUTHORIZED');
        }
        const exists = db.prepare('SELECT id, username, is_guest FROM players WHERE id = ?').get(payload.sub);
        if (!exists) {
          throw new HttpError(401, 'Player account not found', 'UNAUTHORIZED');
        }
        user = { id: exists.id, username: exists.username, isGuest: Boolean(exists.is_guest) };
      }

      const body = matched.route.raw ? await readRawBody(req, matched.route.raw) : await readJsonBody(req, config.maxBodyBytes);
      const result = await matched.route.handler({
        req,
        res,
        db,
        user,
        fcm,
        rooms,
        body,
        params: matched.params,
        query: url.searchParams,
      });

      if (result.file) {
        res.writeHead(200, { 'Content-Type': result.type, 'Content-Length': result.file.length, 'Cache-Control': result.download ? 'no-store' : 'public, max-age=31536000, immutable', ...(result.download && { 'Content-Disposition': `attachment; filename="${result.download}"` }) });
        res.end(result.file);
        return;
      }
      if (result.html) {
        // only the page's own script may run, and it may talk to nobody else
        const nonce = randomBytes(12).toString('base64');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': `default-src 'none'; img-src 'self' blob:; connect-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'` });
        res.end(result.html.replace('<style>', `<style nonce="${nonce}">`).replace('<script>', `<script nonce="${nonce}">`));
        return;
      }
      sendJson(res, result.status || 200, { ok: true, ...result.data });
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, {
          ok: false,
          error: { code: err.code, message: err.message },
        });
        return;
      }
      log('error', `${req.method} ${req.url?.split('?')[0]}: ${err.message}`, { stack: err.stack });
      sendJson(res, 500, {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Kuch gadbad ho gayi server par' },
      });
    }
  });

  rooms = attachRooms(server, {
    origins: options.corsOrigins ?? config.corsOrigins,
    ipOf: (req) => clientIp(req, trustProxy),
    maxPlayers: config.maxPlayers,
    perIp: config.perIp,
    onReport: (r) => db.prepare('INSERT INTO reports (name, by, room) VALUES (?, ?, ?)').run(r.name, r.by, r.room),
    ...options.rooms,
  });
  server.on('close', rooms.close);
  server.rooms = rooms;
  return server;
}
