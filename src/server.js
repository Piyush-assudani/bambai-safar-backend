import { config, usingEphemeralSecret } from './config.js';
import { createDatabase } from './db.js';
import { createApp } from './app.js';
import { createFcm } from './push.js';
import { keepBackups, log } from './ops.js';

if (config.accounts && usingEphemeralSecret) {
  console.warn(
    '[bambai-safar-backend] Warning: JWT_SECRET not set. Using ephemeral secret (tokens reset on restart). Set JWT_SECRET in backend/.env for persistent sessions.',
  );
}

if (config.accounts && config.env === 'production' && (usingEphemeralSecret || config.jwtSecret.length < 32)) {
  console.error('ENABLE_ACCOUNTS=1 ke saath JWT_SECRET kam se kam 32 akshar ka chahiye');
  process.exit(1);
}
const db = createDatabase(config.dbPath);
let fcm = null;
try {
  fcm = createFcm();
} catch (e) {
  log('error', `Notification band: Firebase key padhi nahi gayi (${e.message})`); // the game does not need it
}
const server = createApp(db, { fcm });
keepBackups(db);
process.on('unhandledRejection', (e) => log('error', `Bhooli hui galti: ${e?.message || e}`));

server.listen(config.port, config.host, () => {
  console.log(`Bambai Safar backend listening on http://${config.host}:${config.port}`);
  console.log(`SQLite DB: ${config.dbPath}`);
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down...`);
  setTimeout(() => process.exit(0), 10_000).unref(); // never hang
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
