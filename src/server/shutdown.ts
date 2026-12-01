import type { Server } from 'node:http';
import { flushPendingActorSwitches } from '@server/engine/actor-switch';
import { sseHub } from '@server/engine/sse-hub';

/** Longest wait for the HTTP server to close; SQLite is closed and the process exits either way. */
export const SHUTDOWN_TIMEOUT_MS = 8_000;

export interface GracefulShutdownOptions {
  server: Server;
  stopWorker: () => void;
  /** Must checkpoint the WAL (`wal_checkpoint(TRUNCATE)`) and close the database. */
  closeDb: () => void;
  /** `process.exit` in production; injected so tests never exit the test runner. */
  exit: (code: number) => void;
  log?: (line: string) => void;
  logError?: (line: string, err: unknown) => void;
  timeoutMs?: number;
}

/** Runs the shutdown once; later calls (SIGTERM then SIGINT) return the same promise. Resolves with the exit code. */
export type GracefulShutdown = (signal: string) => Promise<number>;

/**
 * H7: stop the worker → send `server.shutdown` to every SSE stream and end it → write pending
 * persona-switch audit rows → close the HTTP server and every connection → ALWAYS close SQLite
 * (also when the HTTP close timed out) → exit 0 only when the WAL checkpoint and close succeeded.
 * Open SSE streams used to keep `server.close()` waiting until a forced exit(1) without closeDb().
 */
export function createGracefulShutdown(options: GracefulShutdownOptions): GracefulShutdown {
  const log = options.log ?? ((line: string) => console.log(line));
  const logError = options.logError ?? ((line: string, err: unknown) => console.error(line, err));
  const timeoutMs = options.timeoutMs ?? SHUTDOWN_TIMEOUT_MS;
  let inFlight: Promise<number> | null = null;

  async function step(label: string, run: () => void | Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      logError(`[Server] Shutdown step "${label}" failed:`, err);
    }
  }

  function closeHttpServer(): Promise<boolean> {
    return new Promise((resolve) => {
      // Kept referenced on purpose: it holds the process open until SQLite is closed and exit() runs.
      const timer = setTimeout(() => resolve(false), timeoutMs);
      options.server.close((err) => {
        clearTimeout(timer);
        // ERR_SERVER_NOT_RUNNING: it was already closed, which is what we want.
        if (err) log(`[Server] HTTP server close reported: ${err.message}`);
        resolve(true);
      });
      // SSE streams are already ended; this also drops keep-alive sockets and unfinished requests.
      options.server.closeAllConnections();
    });
  }

  async function run(signal: string): Promise<number> {
    log(`[Server] Received ${signal}. Stopping worker, closing SSE streams & checkpointing SQLite WAL...`);
    await step('stop worker', options.stopWorker);
    await step('close SSE streams', async () => {
      const closed = await sseHub.closeAll(signal);
      log(`[Server] Sent server.shutdown to ${closed} SSE stream(s).`);
    });
    await step('flush persona switches', () => {
      flushPendingActorSwitches();
    });
    await step('close HTTP server', async () => {
      if (!(await closeHttpServer())) {
        log(`[Server] HTTP server did not close within ${timeoutMs}ms; closing SQLite anyway.`);
      }
    });

    let code = 0;
    try {
      options.closeDb();
      log('[Server] SQLite WAL closed cleanly.');
    } catch (err) {
      code = 1;
      logError('[Server] Error closing SQLite:', err);
    }
    options.exit(code);
    return code;
  }

  return (signal: string) => {
    if (inFlight) {
      log(`[Server] Received ${signal} while shutting down; ignored.`);
      return inFlight;
    }
    inFlight = run(signal);
    return inFlight;
  };
}
