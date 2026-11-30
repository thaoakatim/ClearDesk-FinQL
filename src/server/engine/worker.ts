import type Database from 'better-sqlite3';
import type { Task } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { purgeExpiredSessions } from '@server/db/repositories/session.repo';
import { FinQLError } from '@server/finql/lexer';
import { executeFinQL } from '@server/finql/executor';
import { maskFinqlLiterals } from '@server/finql/scope-guard';
import { compensateSagaFromStep } from './saga-orchestrator';
import { sseHub } from './sse-hub';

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

export async function processNextQueuedTask(db: Database.Database, workerId = 'worker-01'): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const leaseExpiresIso = new Date(Date.now() + 30_000).toISOString();

  // Reclaim expired zombie tasks first
  db.prepare(
    `UPDATE tasks
     SET status = CASE WHEN attempt_count < max_retries THEN 'QUEUED' ELSE 'DEAD_LETTERED' END,
         lease_owner = NULL,
         lease_expires_at = NULL
     WHERE status IN ('VALIDATING', 'RUNNING')
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at < ?`,
  ).run(nowIso);

  const candidate = db
    .prepare(
      `SELECT t.* FROM tasks t
       WHERE t.status = 'QUEUED'
         AND (
           t.depends_on_task_id IS NULL
           OR EXISTS (
             SELECT 1 FROM tasks dep
             WHERE dep.task_id = t.depends_on_task_id AND dep.status = 'SUCCEEDED'
           )
         )
       ORDER BY t.created_at ASC
       LIMIT 1`,
    )
    .get() as
    | (Omit<Task, 'ai_spec_json' | 'input_payload' | 'result_payload'> & {
        ai_spec_json: string | null;
        input_payload: string | null;
        result_payload: string | null;
      })
    | undefined;

  if (!candidate) {
    return false;
  }

  const claimed = db
    .prepare(
      `UPDATE tasks
       SET status = 'VALIDATING',
           lease_owner = ?,
           lease_expires_at = ?,
           attempt_count = attempt_count + 1,
           started_at = COALESCE(started_at, ?)
       WHERE task_id = ? AND status = 'QUEUED'`,
    )
    .run(workerId, leaseExpiresIso, nowIso, candidate.task_id);

  if (claimed.changes === 0) {
    return false;
  }

  const startMs = Date.now();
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
    return true;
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
    return true;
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
