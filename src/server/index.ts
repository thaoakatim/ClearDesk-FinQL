import { aiRouter } from './ai/provider';
import { createApp } from './app';
import { aiConfigWarnings, loadEnv } from './config/env';
import { closeDb, initDb } from './db/client';
import { recoverInterruptedSagas } from './engine/saga-recovery';
import { startBackgroundWorker, stopBackgroundWorker } from './engine/worker';
import { createGracefulShutdown } from './shutdown';

const env = loadEnv();
for (const warning of aiConfigWarnings(env)) {
  console.warn(`[Config] ${warning}`);
}
console.log(
  `[AI] provider=${aiRouter.activeProviderName} configured=${aiRouter.isConfigured} chain=${aiRouter.providerChain.join('>')}`,
);

const db = initDb(env.SQLITE_DB_PATH);
// Before the worker and the HTTP server: interrupted Sagas get a final, valid state first.
await recoverInterruptedSagas(db);
startBackgroundWorker(db, env.SESSION_TTL_HOURS);

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`[ClearDesk FinQL] Listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

const shutdown = createGracefulShutdown({
  server,
  stopWorker: stopBackgroundWorker,
  closeDb,
  exit: (code) => process.exit(code),
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
