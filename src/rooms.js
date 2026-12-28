import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { CARS_BY_ID } from './gameData.js';

/**
 * Rooms of at most ten drivers who see each other on the road. Nothing is stored: a room lives in memory and is gone when the last one leaves.
 *
 * Phone -> server
 *   {t:'hi', name, car, col, room?, back?}   once. room: a friend's code, or 'new' for a room of one's own; back: the token of a line that broke
 *   [x, z, y, yaw, tilt, steer, speed, flags, clock]   about ten times a second. clock: the phone's own milliseconds, so that others can replay it evenly
 *   {t:'say', n}   one of the ready-made phrases     {t:'race', x, z}   who is there first?     {t:'report', id}
 * Server -> phone
 *   {t:'in', id, max, who, code, token}   {t:'join', p}   {t:'out', id}   {t:'s', p:[[id, ...state], ...]}   {t:'say', id, n}
 *   {t:'race', by, x, z, in}   {t:'place', id, n, ms}   {t:'raceend', top:[[id, ms], ...]}   {t:'no', why}
 */
export const ROOM_MAX = 10,
  PHRASES = 8;
const LIMITS = [5000, 5000, 500, 100, 3, 2, 70, 3], // largest value of each number in a state; 70 m/s = 250 km/h
  WAIT = 5000, // to say hello
  IDLE = 60_000, // without a word
  RATE = 25, // messages a second that are read; the rest is skipped, because a phone coming out of a tunnel sends a heap at once
  FLOOD = 200, // nobody honest sends this many
  LEAP = 60, // metres between two states that no driving explains: sent home, or a quick trip
  ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L, O: they are misread
// a first sieve for names, not a cure
const RUDE = /(chu+t+i?ya|madar ?ch|be?hen ?ch|bhosd|gaand|\blund\b|\blaude?\b|\brandi\b|\bharami\b|fu+ck|\bshit\b|bitch|cunt|nigg|porn|\bsex)/i;

export function cleanName(v) {
  const n = String(v ?? '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const s = [...n].slice(0, 14).join('').trim();
  // a telephone number is nobody's name
  return s.length < 2 || /\d{6,}/.test(s.replace(/[ ._-]/g, '')) || RUDE.test(s) || RUDE.test(s.replace(/[ ._-]/g, '')) ? null : s;
}
function cleanState(a) {
  if (!Array.isArray(a) || a.length < LIMITS.length || a.length > LIMITS.length + 1) return null;
  for (let i = 0; i < LIMITS.length; i++) if (typeof a[i] !== 'number' || !Number.isFinite(a[i]) || Math.abs(a[i]) > LIMITS[i]) return null;
  const s = a.slice(0, LIMITS.length).map((v) => Math.round(v * 100) / 100),
    clock = a[LIMITS.length];
  if (clock !== undefined) {
    if (!Number.isInteger(clock) || clock < 0 || clock > 4e9) return null;
    s.push(clock);
  }
  return s;
}

export function attachRooms(server, { origins = [], ipOf, maxPlayers = 500, perIp = 100, tick = 100, hold = 30_000, grid = 6000, onReport = () => {} } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false }),
    rooms = new Set(),
    held = new Map(), // token -> the seat of somebody whose line broke
    ips = new Map(),
    seen = { refused: 0, skipped: 0, kicked: {}, races: 0, peak: 0 };
  let count = 0,
    nextId = 1,
    nextRoom = 1;

  server.on('upgrade', (req, socket, head) => {
    const refuse = (code) => (seen.refused++, socket.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`));
    socket.on('error', () => {});
    if ((req.url || '').split('?')[0] !== '/ws') return refuse('404 Not Found');
    if (!origins.includes('*') && !origins.includes(req.headers.origin)) return refuse('403 Forbidden');
    const ip = ipOf(req);
    if (count >= maxPlayers || (ips.get(ip) || 0) >= perIp) return refuse('503 Service Unavailable');
    wss.handleUpgrade(req, socket, head, (ws) => welcome(ws, ip));
  });

  /** who comes, who goes, who speaks: always delivered */
  const send = (p, m) => p.ws.readyState === 1 && p.ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  /** pictures of the road: a phone on a bad line skips the old ones instead of queueing them */
  const show = (p, m) => (p.ws.bufferedAmount < 4096 ? send(p, m) : seen.skipped++);
  const all = (r, m, but) => {
    const s = JSON.stringify(m);
    for (const q of r) if (q !== but) send(q, s);
  };
  const kick = (p, why, code = 1008) => {
    seen.kicked[why] = (seen.kicked[why] || 0) + 1;
    p.ws.close(code, why);
  };
  const card = (p) => ({ id: p.id, name: p.name, car: p.car, col: p.col });
  const seats = (r) => r.size + [...held.values()].filter((h) => h.room === r).length;

  function welcome(ws, ip) {
    const now = Date.now(),
      p = { ws, id: 0, room: null, s: null, at: 0, leaps: 0, said: 0, seen: now, n: 0, since: now, alive: true };
    seen.peak = Math.max(seen.peak, ++count);
    ips.set(ip, (ips.get(ip) || 0) + 1);
    const late = setTimeout(() => p.room || kick(p, 'hello'), WAIT);
    ws.on('error', () => {});
    ws.on('pong', () => (p.alive = true));
    ws.on('close', (code) => {
      clearTimeout(late);
      count--;
      const left = ips.get(ip) - 1;
      left ? ips.set(ip, left) : ips.delete(ip);
      leave(p, code === 1006); // 1006: the line broke; anything else was meant
    });
    ws.on('message', (data, binary) => {
      const now = Date.now();
      p.seen = now;
      if (now - p.since > 1000) ((p.since = now), (p.n = 0));
      if (++p.n > FLOOD || binary) return kick(p, 'rate');
      if (p.n > RATE) return;
      let m;
      try {
        m = JSON.parse(data.toString());
      } catch {
        return kick(p, 'json');
      }
      if (!p.room) return hello(p, m);
      Array.isArray(m) ? moved(p, cleanState(m), now) : m && typeof m === 'object' && asked(p, m, now);
    });
  }
  function open(code = '') {
    const r = new Set();
    r.no = nextRoom++;
    r.code = code;
    r.race = null;
    rooms.add(r);
    return r;
  }
  function hello(p, m) {
    const car = m?.t === 'hi' && typeof m.car === 'string' && Object.hasOwn(CARS_BY_ID, m.car) ? CARS_BY_ID[m.car] : null;
    if (!car) return kick(p, 'hello');
    const seat = typeof m.back === 'string' && held.get(m.back);
    let room = null;
    if (seat && rooms.has(seat.room)) {
      held.delete(m.back);
      p.id = seat.id;
      room = seat.room;
    } else p.id = nextId++;
    p.name = cleanName(m.name) || `Driver ${p.id % 1000}`;
    p.car = car.id;
    p.col = typeof m.col === 'string' && car.colors?.includes(m.col) ? m.col : null;
    const want = typeof m.room === 'string' ? m.room.toUpperCase() : '';
    if (!room && want === 'NEW') {
      let code;
      do code = Array.from(randomBytes(4), (b) => ABC[b % ABC.length]).join('');
      while ([...rooms].some((r) => r.code === code));
      room = open(code);
    } else if (!room && want) {
      room = [...rooms].find((r) => r.code === want);
      if (!room || seats(room) >= ROOM_MAX) {
        send(p, { t: 'no', why: room ? 'full' : 'code' });
        return p.ws.close(1000, 'room');
      }
    }
    // the fullest open room that still has a seat, so that nobody drives alone while others do
    if (!room) for (const r of rooms) if (!r.code && seats(r) < ROOM_MAX && (!room || r.size > room.size)) room = r;
    enter(p, room || open());
    p.joined = Date.now();
  }
  function enter(p, room) {
    p.room = room;
    p.token = randomBytes(12).toString('base64url');
    all(room, { t: 'join', p: card(p) });
    send(p, { t: 'in', id: p.id, max: ROOM_MAX, who: [...room].map(card), code: room.code, token: p.token, race: room.race && { by: room.race.by, x: room.race.x, z: room.race.z, in: Math.max(0, room.race.at - Date.now()) } });
    room.add(p);
  }
  function leave(p, comesBack) {
    const r = p.room;
    if (!r) return;
    p.room = null;
    r.delete(p);
    if (comesBack && hold) held.set(p.token, { room: r, id: p.id, until: Date.now() + hold });
    all(r, { t: 'out', id: p.id });
    if (!r.size && !comesBack && seats(r) === 0) rooms.delete(r);
  }
  function moved(p, s, now) {
    if (!s) return;
    if (p.s && Math.hypot(s[0] - p.s[0], s[1] - p.s[1]) > LEAP + (now - p.at) * 0.07) {
      // one trip is fine, hopping about is not
      if (now - (p.leapt || 0) < 1500 && ++p.leaps > 6) return kick(p, 'leaps');
      if (now - (p.leapt || 0) > 10_000) p.leaps = 0;
      p.leapt = now;
      p.room.race?.out.add(p.id); // whoever is carried to the finish has not won
    }
    p.s = s;
    p.at = now;
    p.fresh = true;
    const c = p.room.race;
    if (c && now > c.at && !c.out.has(p.id) && !c.done.has(p.id) && Math.hypot(s[0] - c.x, s[1] - c.z) < 16) {
      c.done.set(p.id, now - c.at);
      all(p.room, { t: 'place', id: p.id, n: c.done.size, ms: now - c.at });
      finish(p.room);
    }
  }
  function finish(r, force) {
    const c = r.race;
    if (!c || (!force && c.done.size < 3 && [...r].some((q) => !c.done.has(q.id) && !c.out.has(q.id)))) return;
    r.race = null;
    all(r, { t: 'raceend', top: [...c.done] });
  }
  function asked(p, m, now) {
    const r = p.room;
    if (m.t === 'say') {
      if (!Number.isInteger(m.n) || m.n < 0 || m.n >= PHRASES || now - p.said < 1500) return;
      p.said = now;
      all(r, { t: 'say', id: p.id, n: m.n }, p);
    } else if (m.t === 'race') {
      const ok = [m.x, m.z].every((v) => Number.isFinite(v) && Math.abs(v) < 5000),
        far = ok && p.s ? Math.hypot(m.x - p.s[0], m.z - p.s[1]) : 0;
      if (r.race || r.size < 2 || far < 150 || far > 6000) return send(p, { t: 'no', why: r.race ? 'race' : r.size < 2 ? 'alone' : 'far' });
      r.race = { by: p.id, x: Math.round(m.x), z: Math.round(m.z), at: now + grid, done: new Map(), out: new Set() };
      seen.races++;
      all(r, { t: 'race', by: p.id, x: r.race.x, z: r.race.z, in: grid });
    } else if (m.t === 'report') {
      const q = [...r].find((e) => e.id === m.id && e !== p);
      if (!q || now - (p.told || 0) < 10_000) return;
      p.told = now;
      onReport({ name: q.name, by: p.name, room: r.no });
    }
  }
  const beat = setInterval(() => {
    for (const r of rooms) {
      const l = [];
      for (const p of r) if (p.s && p.fresh) (l.push([p.id, ...p.s]), (p.fresh = false));
      if (!l.length || r.size < 2) continue;
      const m = JSON.stringify({ t: 's', p: l });
      for (const p of r) show(p, m);
    }
  }, tick);
  const tidy = setInterval(() => {
    const now = Date.now();
    for (const [k, h] of held) if (now > h.until) held.delete(k);
    for (const r of rooms) {
      if (r.race && now > r.race.at + 8 * 60_000) finish(r, true);
      else if (r.race) finish(r);
      if (!seats(r)) rooms.delete(r);
    }
    // somebody left alone in an open room is seated with others
    for (const r of rooms) {
      if (r.code || r.size !== 1 || seats(r) > 1) continue;
      const to = [...rooms].filter((q) => q !== r && !q.code && q.size && seats(q) < ROOM_MAX).sort((a, b) => b.size - a.size)[0];
      if (!to) continue;
      const [p] = r;
      r.delete(p);
      rooms.delete(r);
      enter(p, to);
    }
  }, 2000);
  const care = setInterval(() => {
    const now = Date.now();
    for (const p of [...rooms].flatMap((r) => [...r])) {
      if (!p.alive || now - p.seen > IDLE) {
        p.ws.terminate();
        continue;
      }
      p.alive = false;
      p.ws.ping();
    }
  }, 10_000);
  for (const t of [beat, tidy, care]) t.unref();
  return {
    stats: () => ({ players: [...rooms].reduce((n, r) => n + r.size, 0), rooms: rooms.size, max: ROOM_MAX }),
    health: () => ({ ...seen, connections: count, held: held.size, maxPlayers }),
    /** for the owner's page: who is in which room, in which vehicle, in which city */
    list: () =>
      [...rooms].filter((r) => r.size).map((r) => ({
        no: r.no,
        friends: Boolean(r.code),
        racing: Boolean(r.race),
        players: [...r].map((p) => ({ id: p.id, name: p.name, car: CARS_BY_ID[p.car].name, city: !p.s ? null : p.s[0] < -186 ? 'Balotra' : 'Mumbai', kmh: p.s ? Math.round(Math.abs(p.s[6]) * 3.6) : 0, minutes: Math.floor((Date.now() - p.joined) / 60_000) })),
      })),
    /** 1012: the server starts again, please come back */
    close: () => {
      for (const t of [beat, tidy, care]) clearInterval(t);
      for (const c of wss.clients) c.close(1012, 'restart');
      setTimeout(() => wss.clients.forEach((c) => c.terminate()), 500).unref();
      wss.close();
    },
  };
}
