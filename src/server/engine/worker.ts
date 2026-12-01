import type Database from 'better-sqlite3';
import type { Task, TaskStatus } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { purgeExpiredSessions } from '@server/db/repositories/session.repo';
import { getTask } from '@server/db/repositories/workflow.repo';
import { FinQLError } from '@server/finql/lexer';
import { executeFinQL } from '@server/finql/executor';
import { maskFinqlLiterals } from '@server/finql/scope-guard';
import { onFinqlTaskSucceeded } from './run-lifecycle';
import { compensateSagaFromStep } from './saga-orchestrator';
import { sseHub } from './sse-hub';

type TaskRow = Omit<Task, 'ai_spec_json' | 'input_payload' | 'result_payload'> & {
  ai_spec_json: string | null;
  input_payload: string | null;
  result_payload: string | null;
};

const LEASE_MS = 30_000;
/** How long a route waits for its own task before answering with the current status (H6). */
export const ROUTE_TASK_WAIT_MS = 3_000;
const TERMINAL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set(['SUCCEEDED', 'FAILED_VALIDATION', 'DEAD_LETTERED']);

let lastWorkerHeartbeatAt = Date.now();
let pollTimer: NodeJS.Timeout | null = null;
let reaperTimer: NodeJS.Timeout | null = null;
let janitorTimer: NodeJS.Timeout | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

export function getWorkerHeartbeatStatus(): { running: boolean; workerHeartbeatAgeMs: number } {
  const ageMs = Date.now() - lastWorkerHeartbeatAt;
  return {
    running: ageMs < 5000,
    workerHeartbeatAgeMs: ageMs,
  };
}

/** Staff actor id recorded by the route in `tasks.input_payload`; `'system'` when absent. */
function readActorId(rawInputPayload: string | null, taskId: string): string {
  if (!rawInputPayload) return 'system';
  try {
    const parsed: unknown = JSON.parse(rawInputPayload);
    if (parsed && typeof parsed === 'object' && 'actorId' in parsed) {
      const actorId = (parsed as { actorId: unknown }).actorId;
      if (typeof actorId === 'string' && actorId.trim() !== '') return actorId;
    }
  } catch (err) {
    console.warn(`[Worker] Unreadable input_payload on task ${taskId}:`, err);
  }
  return 'system';
}

/**
 * Leases one QUEUED task whose dependency (if any) SUCCEEDED. Returns the claimed row, or null when
 * the task is not claimable (already leased by another worker, finished, waiting on a dependency).
 */
function claimTask(db: Database.Database, sessionId: string, taskId: string, workerId: string): TaskRow | null {
  const nowIso = new Date().toISOString();
  const claimed = db
    .prepare(
      `UPDATE tasks
       SET status = 'VALIDATING',
           lease_owner = ?,
           lease_expires_at = ?,
           attempt_count = attempt_count + 1,
           started_at = COALESCE(started_at, ?)
       WHERE session_id = ? AND task_id = ? AND status = 'QUEUED'
         AND (
           depends_on_task_id IS NULL
           OR EXISTS (
             SELECT 1 FROM tasks dep
             WHERE dep.task_id = tasks.depends_on_task_id AND dep.status = 'SUCCEEDED'
           )
         )`,
    )
    .run(workerId, new Date(Date.now() + LEASE_MS).toISOString(), nowIso, sessionId, taskId);
  if (claimed.changes === 0) return null;
  return db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId) as TaskRow;
}

/** Background poll: the oldest runnable task of ANY session. Routes must use processTaskById. */
export async function processNextQueuedTask(db: Database.Database, workerId = 'worker-01'): Promise<boolean> {
  // Reclaim expired zombie tasks first
  db.prepare(
    `UPDATE tasks
     SET status = CASE WHEN attempt_count < max_retries THEN 'QUEUED' ELSE 'DEAD_LETTERED' END,
         lease_owner = NULL,
         lease_expires_at = NULL
     WHERE status IN ('VALIDATING', 'RUNNING')
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at < ?`,
  ).run(new Date().toISOString());

  const candidate = db
    .prepare(
      `SELECT t.session_id, t.task_id FROM tasks t
       WHERE t.status = 'QUEUED'
         AND (
           t.depends_on_task_id IS NULL
           OR EXISTS (
             SELECT 1 FROM tasks dep
             WHERE dep.task_id = t.depends_on_task_id AND dep.status = 'SUCCEEDED'
           )
         )
       ORDER BY t.created_at ASC, t.rowid ASC
       LIMIT 1`,
    )
    .get() as { session_id: string; task_id: string } | undefined;

  if (!candidate) {
    return false;
  }

  const claimed = claimTask(db, candidate.session_id, candidate.task_id, workerId);
  if (!claimed) {
    return false;
  }
  await executeClaimedTask(db, claimed, workerId);
  return true;
}

/**
 * Processes exactly one task of the caller's session (H6). A route never runs another judge's task.
 * Returns false when the task is not claimable right now (the background worker owns it).
 */
export async function processTaskById(
  db: Database.Database,
  sessionId: string,
  taskId: string,
  workerId = 'route-inline',
): Promise<boolean> {
  const claimed = claimTask(db, sessionId, taskId, workerId);
  if (!claimed) return false;
  await executeClaimedTask(db, claimed, workerId);
  return true;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | 'TIMEOUT'> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<'TIMEOUT'>((resolve) => {
    timer = setTimeout(() => resolve('TIMEOUT'), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Route helper: runs the caller's task now and waits up to `maxWaitMs`, then returns its current row.
 * Work still in flight keeps running in the background; the task stays leased so nobody runs it twice.
 */
export async function runTaskNow(
  db: Database.Database,
  sessionId: string,
  taskId: string,
  maxWaitMs = ROUTE_TASK_WAIT_MS,
): Promise<Task | null> {
  const deadline = Date.now() + maxWaitMs;
  const work = processTaskById(db, sessionId, taskId).catch((err: unknown) => {
    console.error(`[Worker] Inline processing failed for task ${taskId}:`, err);
    return false;
  });
  const claimed = await withTimeout(work, maxWaitMs);
  if (claimed === false) {
    // Leased elsewhere or waiting on a dependency: wait for it within the same budget.
    while (Date.now() < deadline) {
      const current = getTask(db, sessionId, taskId);
      if (!current || TERMINAL_TASK_STATUSES.has(current.status)) break;
      await delay(50);
    }
  }
  return getTask(db, sessionId, taskId);
}

async function executeClaimedTask(db: Database.Database, candidate: TaskRow, workerId: string): Promise<void> {
  const startMs = Date.now();
  let succeededFinql = false;
  try {
    if (candidate.task_type === 'FINQL_QUERY' && candidate.compiled_finql) {
      db.prepare("UPDATE tasks SET status = 'RUNNING' WHERE task_id = ?").run(candidate.task_id);
      const output = await executeFinQL(
        db,
        {
          sessionId: candidate.session_id,
          ticketId: candidate.ticket_id,
          runId: candidate.run_id,
          taskId: candidate.task_id,
          actorRole: candidate.requested_by_role,
          actorId: readActorId(candidate.input_payload, candidate.task_id),
        },
        candidate.compiled_finql,
      );
      const completedAt = new Date().toISOString();
      const latencyMs = Date.now() - startMs;

      db.prepare(
        `UPDATE tasks
         SET status = 'SUCCEEDED',
             sensitivity_level = ?,
             result_payload = ?,
             lease_owner = NULL,
             lease_expires_at = NULL,
             latency_ms = ?,
             completed_at = ?
         WHERE task_id = ?`,
      ).run(
        output.sensitivityLevel,
        JSON.stringify(output.rawResult),
        latencyMs,
        completedAt,
        candidate.task_id,
      );

      appendAuditLog(db, {
        sessionId: candidate.session_id,
        runId: candidate.run_id,
        taskId: candidate.task_id,
        actorType: 'WORKER_FINQL',
        actorId: workerId,
        action: 'FINQL_EXECUTED',
        // audit_logs is readable by CSKH_TIER1: raw phone/CCCD literals must never land here.
        detail: { compiled_finql: maskFinqlLiterals(candidate.compiled_finql), latency_ms: latencyMs },
      });
      succeededFinql = true;
    } else {
      db.prepare(
        `UPDATE tasks
         SET status = 'SUCCEEDED',
             lease_owner = NULL,
             lease_expires_at = NULL,
             completed_at = ?
         WHERE task_id = ?`,
      ).run(new Date().toISOString(), candidate.task_id);
    }
  } catch (err) {
    const isValidationError = err instanceof FinQLError;
    const errorCode = isValidationError ? err.code : 'ERR_WORKER_EXECUTION';
    const errorMessage = err instanceof Error ? err.message : 'Unknown worker error';
    const nextStatus = isValidationError
      ? 'FAILED_VALIDATION'
      : candidate.attempt_count + 1 < candidate.max_retries
        ? 'RETRYING'
        : 'DEAD_LETTERED';

    db.prepare(
      `UPDATE tasks
       SET status = ?,
           error_code = ?,
           error_message = ?,
           lease_owner = NULL,
           lease_expires_at = NULL,
           completed_at = ?
       WHERE task_id = ?`,
    ).run(nextStatus, errorCode, errorMessage, new Date().toISOString(), candidate.task_id);

    if (nextStatus === 'RETRYING') {
      db.prepare("UPDATE tasks SET status = 'QUEUED' WHERE task_id = ?").run(candidate.task_id);
    }
    return;
  }

  if (!succeededFinql) return;
  // Kept outside the try above: a lifecycle error must never flip a SUCCEEDED task to RETRYING.
  let followUps: string[] = [];
  try {
    followUps = onFinqlTaskSucceeded(db, candidate);
  } catch (err) {
    console.error(`[Worker] Post-FinQL lifecycle failed for task ${candidate.task_id}:`, err);
  }
  for (const taskId of followUps) {
    await processTaskById(db, candidate.session_id, taskId, workerId);
  }
}

export async function runTtlReaperOnce(db: Database.Database): Promise<number> {
  const nowIso = new Date().toISOString();
  const expired = db
    .prepare(
      `SELECT handoff_id, session_id, run_id
       FROM customer_handoffs
       WHERE status = 'PENDING' AND expires_at <= ?`,
    )
    .all(nowIso) as Array<{ handoff_id: string; session_id: string; run_id: string }>;

  for (const item of expired) {
    db.prepare("UPDATE customer_handoffs SET status = 'EXPIRED', completed_at = ? WHERE handoff_id = ?").run(
      nowIso,
      item.handoff_id,
    );

    appendAuditLog(db, {
      sessionId: item.session_id,
      runId: item.run_id,
      actorType: 'TTL_REAPER',
      actorId: 'ttl-reaper',
      action: 'HANDOFF_TTL_EXPIRED',
      detail: { handoff_id: item.handoff_id },
    });

    await compensateSagaFromStep(db, item.session_id, item.run_id, 5, 'Customer Handoff TTL expired');
  }

  return expired.length;
}

export function startBackgroundWorker(db: Database.Database, sessionTtlHours = 24): void {
  lastWorkerHeartbeatAt = Date.now();
  let polling = false;
  let reaping = false;

  pollTimer = setInterval(() => {
    lastWorkerHeartbeatAt = Date.now();
    if (polling) return;
    polling = true;
    void processNextQueuedTask(db)
      .catch((err) => console.error('[Worker] Poll error:', err))
      .finally(() => {
        polling = false;
        lastWorkerHeartbeatAt = Date.now();
      });
  }, 300);

  reaperTimer = setInterval(() => {
    if (reaping) return;
    reaping = true;
    void runTtlReaperOnce(db)
      .catch((err) => console.error('[TTL Reaper] Error:', err))
      .finally(() => {
        reaping = false;
      });
  }, 5000);

  janitorTimer = setInterval(() => {
    try {
      purgeExpiredSessions(db, sessionTtlHours);
    } catch (err) {
      console.error('[Session Janitor] Error:', err);
    }
  }, 5 * 60 * 1000);

  heartbeatTimer = setInterval(() => {
    try {
      sseHub.heartbeat();
    } catch (err) {
      console.error('[SSE Heartbeat] Error:', err);
    }
  }, 20_000);
}

export function stopBackgroundWorker(): void {
  if (pollTimer) clearInterval(pollTimer);
  if (reaperTimer) clearInterval(reaperTimer);
  if (janitorTimer) clearInterval(janitorTimer);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  pollTimer = null;
  reaperTimer = null;
  janitorTimer = null;
  heartbeatTimer = null;
}
