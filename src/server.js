import { config, usingEphemeralSecret } from './config.js';
import { createDatabase } from './db.js';
import { createApp } from './app.js';
import { createFcm } from './push.js';

if (usingEphemeralSecret) {
  console.warn(
    '[bambai-safar-backend] Warning: JWT_SECRET not set. Using ephemeral secret (tokens reset on restart). Set JWT_SECRET in backend/.env for persistent sessions.',
  );
}

const db = createDatabase(config.dbPath);
const server = createApp(db, { fcm: createFcm() });

server.listen(config.port, config.host, () => {
  console.log(`Bambai Safar backend listening on http://${config.host}:${config.port}`);
  console.log(`SQLite DB: ${config.dbPath}`);
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down...`);
  server.rooms.close(); // open sockets would keep the server alive
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
