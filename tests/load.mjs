// How much does the room server carry? node tests/load.mjs [players] [seconds]   starts its own server in a separate process
import { spawn, execSync } from 'node:child_process';
import WebSocket from 'ws';
const n = +(process.argv[2] || 500), secs = +(process.argv[3] || 12), port = 4600 + Math.floor(Math.random() * 300);
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], { env: { ...process.env, PORT: port, HOST: '127.0.0.1', DB_PATH: ':memory:', MAX_PLAYERS: n + 10, PER_IP: n + 10, CORS_ORIGINS: 'https://localhost', ADMIN_KEY: 'load-test-key-1234567890' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
let got = 0, bytes = 0, closed = 0; const gaps = [], cpu = () => { const [m, s] = execSync(`ps -o time= -p ${srv.pid}`).toString().trim().split(':'); return +m * 60 + +s; };
const all = await Promise.all(Array.from({ length: n }, (_, k) => new Promise((res) => setTimeout(() => { const w = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://localhost' }); let last = 0; w.on('open', () => { w.send(JSON.stringify({ t: 'hi', name: 'Chalak ' + k, car: 'taxi' })); res(w); }); w.on('error', () => res(null)); w.on('close', () => closed++); w.on('message', (d) => { got++; bytes += d.length; const t = performance.now(); if (last && k % 25 === 0) gaps.push(t - last); last = t; }); }, k * 2))));
const c0 = cpu(), g0 = got, b0 = bytes, t0 = performance.now(); gaps.length = 0;
const t = setInterval(() => { const now = Math.floor(performance.now()); all.forEach((w, k) => w?.readyState === 1 && w.send(JSON.stringify([-5, 700 + ((now / 100 + k) % 90), 0, 0, 0, 0, 8, 0, now]))); }, 100);
await new Promise((r) => setTimeout(r, secs * 1000)); clearInterval(t);
const s = (performance.now() - t0) / 1000; gaps.sort((a, b) => a - b);
const h = await (await fetch(`http://127.0.0.1:${port}/api/admin/haal`, { headers: { 'X-Admin-Key': 'load-test-key-1234567890' } })).json();
console.log(JSON.stringify({ players: n, closed, cpuPercentOfOneCore: Math.round(((cpu() - c0) / s) * 100), snapshotsPerSecond: Math.round((got - g0) / s), kBPerPlayerPerSecond: +((bytes - b0) / s / n / 1000).toFixed(1), gapMsMedian: Math.round(gaps[gaps.length >> 1]), gapMs99: Math.round(gaps[Math.floor(gaps.length * 0.99)]), serverDelayMs: h.delayMs, memoryMB: h.memoryMB, skipped: h.rooms.skipped }));
srv.kill(); process.exit(0);
