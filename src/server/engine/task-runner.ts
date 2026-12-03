import type Database from 'better-sqlite3';

/**
 * Lets engine code (the Saga compensation) start a task it just queued without importing the worker,
 * which imports the Saga orchestrator. worker.ts registers `runTaskNow` when it loads; without a
 * runner the task simply waits for the background poller.
 */
type TaskRunner = (db: Database.Database, sessionId: string, taskId: string) => Promise<unknown>;

let runner: TaskRunner | null = null;

export function registerTaskRunner(fn: TaskRunner): void {
  runner = fn;
}

/** Runs the task now (bounded by the runner, ≤ 3s for runTaskNow). Never throws. */
export async function runQueuedTask(db: Database.Database, sessionId: string, taskId: string): Promise<void> {
  if (!runner) return;
  try {
    await runner(db, sessionId, taskId);
  } catch (err) {
    console.error(`[Engine] Could not start task ${taskId}; the background worker will pick it up:`, err);
  }
}
