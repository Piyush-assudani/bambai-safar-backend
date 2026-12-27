import { WebSocketServer } from 'ws';
import { CARS_BY_ID } from './gameData.js';

/**
 * Rooms of at most ten drivers who see each other on the road. Nothing is stored: a room lives in memory and is gone when the last one leaves.
 * Phone -> server: {t:'hi', name, car, col} once, then [x, z, y, yaw, tilt, steer, speed, flags] about ten times a second.
 * Server -> phone: {t:'in', id, max, who}, {t:'join', p}, {t:'out', id}, and {t:'s', p:[[id, ...state], ...]} ten times a second.
 */
export const ROOM_MAX = 10;
const LIMITS = [5000, 5000, 500, 100, 3, 2, 120, 3], // largest value of each number in a state
  WAIT = 5000, // to say hello
  IDLE = 60_000, // without a word
  RATE = 25, // messages a second that are read; the rest is skipped, because a phone coming out of a tunnel sends a heap at once
  FLOOD = 200; // nobody honest sends this many
// a first sieve for names, not a cure
const RUDE = /(chu+t+i?ya|madar ?ch|be?hen ?ch|bhosd|gaand|\blund\b|\blaude?\b|\brandi\b|\bharami\b|fu+ck|\bshit\b|bitch|cunt|nigg|porn|\bsex)/i;

export function cleanName(v) {
  const n = String(v ?? '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const s = [...n].slice(0, 14).join('').trim();
  return s.length < 2 || RUDE.test(s) || RUDE.test(s.replace(/[ ._-]/g, '')) ? null : s;
}
function cleanState(a) {
  if (!Array.isArray(a) || a.length !== LIMITS.length) return null;
  for (let i = 0; i < a.length; i++) if (typeof a[i] !== 'number' || !Number.isFinite(a[i]) || Math.abs(a[i]) > LIMITS[i]) return null;
  return a.map((v) => Math.round(v * 100) / 100);
}

export function attachRooms(server, { origins = [], ipOf, maxPlayers = 500, perIp = 40, tick = 100 } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false }),
    rooms = new Set(),
    ips = new Map();
  let count = 0,
    nextId = 1,
    nextRoom = 1;

  server.on('upgrade', (req, socket, head) => {
    const refuse = (code) => socket.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
    socket.on('error', () => {});
    if ((req.url || '').split('?')[0] !== '/ws') return refuse('404 Not Found');
    if (!origins.includes('*') && !origins.includes(req.headers.origin)) return refuse('403 Forbidden');
    const ip = ipOf(req);
    if (count >= maxPlayers || (ips.get(ip) || 0) >= perIp) return refuse('503 Service Unavailable');
    wss.handleUpgrade(req, socket, head, (ws) => welcome(ws, ip));
  });

  const send = (p, m) => {
    // a phone on a bad line skips pictures of the past instead of queueing them
    if (p.ws.readyState === 1 && p.ws.bufferedAmount < 32_768) p.ws.send(m);
  };
  const card = (p) => ({ id: p.id, name: p.name, car: p.car, col: p.col });

  function welcome(ws, ip) {
    const p = { ws, id: 0, room: null, s: null, seen: Date.now(), n: 0, since: Date.now(), alive: true };
    count++;
    ips.set(ip, (ips.get(ip) || 0) + 1);
    const late = setTimeout(() => p.room || ws.close(1008, 'hello'), WAIT);
    ws.on('error', () => {});
    ws.on('pong', () => (p.alive = true));
    ws.on('close', () => {
      clearTimeout(late);
      count--;
      const left = ips.get(ip) - 1;
      left ? ips.set(ip, left) : ips.delete(ip);
      leave(p);
    });
    ws.on('message', (data, binary) => {
      const now = Date.now();
      p.seen = now;
      if (now - p.since > 1000) ((p.since = now), (p.n = 0));
      if (++p.n > FLOOD || binary) return ws.close(1008, 'rate');
      if (p.n > RATE) return;
      let m;
      try {
        m = JSON.parse(data.toString());
      } catch {
        return ws.close(1008, 'json');
      }
      if (!p.room) return hello(p, m);
      const s = cleanState(m);
      if (s) ((p.s = s), (p.fresh = true));
    });
  }
  function hello(p, m) {
    const car = m?.t === 'hi' && typeof m.car === 'string' && Object.hasOwn(CARS_BY_ID, m.car) ? CARS_BY_ID[m.car] : null;
    if (!car) return p.ws.close(1008, 'hello');
    p.id = nextId++;
    p.name = cleanName(m.name) || `Driver ${p.id % 1000}`;
    p.car = car.id;
    p.col = typeof m.col === 'string' && car.colors?.includes(m.col) ? m.col : null;
    // the fullest room that still has a seat, so that nobody drives alone while others do
    let room = null;
    for (const r of rooms) if (r.size < ROOM_MAX && (!room || r.size > room.size)) room = r;
    if (!room) {
      room = new Set();
      room.no = nextRoom++;
      rooms.add(room);
    }
    p.joined = Date.now();
    p.room = room;
    for (const q of room) send(q, JSON.stringify({ t: 'join', p: card(p) }));
    send(p, JSON.stringify({ t: 'in', id: p.id, max: ROOM_MAX, who: [...room].map(card) }));
    room.add(p);
  }
  function leave(p) {
    const r = p.room;
    if (!r) return;
    p.room = null;
    r.delete(p);
    if (!r.size) return void rooms.delete(r);
    for (const q of r) send(q, JSON.stringify({ t: 'out', id: p.id }));
  }
  const beat = setInterval(() => {
    for (const r of rooms) {
      const l = [];
      for (const p of r) if (p.s && p.fresh) (l.push([p.id, ...p.s]), (p.fresh = false));
      if (!l.length || r.size < 2) continue;
      const m = JSON.stringify({ t: 's', p: l });
      for (const p of r) send(p, m);
    }
  }, tick);
  const care = setInterval(() => {
    const now = Date.now();
    for (const r of rooms)
      for (const p of r) {
        if (!p.alive || now - p.seen > IDLE) {
          p.ws.terminate();
          continue;
        }
        p.alive = false;
        p.ws.ping();
      }
  }, 20_000);
  beat.unref();
  care.unref();
  return {
    stats: () => ({ players: [...rooms].reduce((n, r) => n + r.size, 0), rooms: rooms.size, max: ROOM_MAX }),
    /** for the owner's page: who is in which room, in which vehicle, in which city */
    list: () =>
      [...rooms].map((r) => ({
        no: r.no,
        players: [...r].map((p) => ({ id: p.id, name: p.name, car: CARS_BY_ID[p.car].name, city: !p.s ? null : p.s[0] < -186 ? 'Balotra' : 'Mumbai', kmh: p.s ? Math.round(Math.abs(p.s[6]) * 3.6) : 0, minutes: Math.floor((Date.now() - p.joined) / 60_000) })),
      })),
    close: () => {
      clearInterval(beat);
      clearInterval(care);
      for (const c of wss.clients) c.terminate();
      wss.close();
    },
  };
}
