import { createApp } from './app';
import { loadEnv } from './config/env';
import { closeDb, initDb } from './db/client';
import { startBackgroundWorker, stopBackgroundWorker } from './engine/worker';

const env = loadEnv();
const db = initDb(env.SQLITE_DB_PATH);
startBackgroundWorker(db, env.SESSION_TTL_HOURS);

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`[ClearDesk FinQL] Listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

const shutdown = (signal: string) => {
  console.log(`[Server] Received ${signal}. Stopping worker & checkpointing SQLite WAL...`);
  stopBackgroundWorker();
  server.close(() => {
    try {
      closeDb();
      console.log('[Server] SQLite WAL closed cleanly.');
    } catch (err) {
      console.error('[Server] Error closing SQLite:', err);
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
