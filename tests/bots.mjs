// Test drivers for trying the rooms by hand: node tests/bots.mjs ws://127.0.0.1:4000/ws [how many] [x] [z] (they go up and down along z)
import WebSocket from 'ws';
const [url = 'ws://127.0.0.1:4000/ws', n = 3, X = -5, Z = 720] = process.argv.slice(2),
  cars = ['auto', 'maruti', 'amby', 'bus', 'taxi', 'van', 'jeep', 'truck'],
  cols = { maruti: '#2b5d86', amby: '#7d1f1a' },
  names = ['Raju', 'Meena', 'Kaka', 'Sudha', 'पप्पू', 'Joshi ji', 'Bansi', 'Chhotu', 'Guddu'];
for (let k = 0; k < n; k++) {
  const ws = new WebSocket(url, { origin: 'http://localhost:5197' }),
    car = cars[k % 8],
    t0 = Date.now();
  ws.on('open', () => {
    ws.send(JSON.stringify({ t: 'hi', name: names[k % 9], car, col: cols[car] || null }));
    setInterval(() => {
      const t = (Date.now() - t0) / 1000,
        s = ((t * 8 + k * 14) % 160) - 80; // up and down a straight piece
      if (ws.readyState === 1) ws.send(JSON.stringify([+X + (k % 2 ? 2 : -2), +Z + s, 0, 0, 0, 0, 8, k === 0 && t % 6 < 0.3 ? 2 : 0]));
    }, 100);
  });
  ws.on('close', (c) => console.log(names[k], 'closed', c));
  ws.on('error', (e) => console.log(e.message));
}
