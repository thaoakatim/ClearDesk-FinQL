import type Database from 'better-sqlite3';
import type { Task, TaskStatus } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { purgeExpiredSessions } from '@server/db/repositories/session.repo';
import { getRun, getTask, listTasks, updateTicketDecisionBrief } from '@server/db/repositories/workflow.repo';
import { FinQLError } from '@server/finql/lexer';
import { executeFinQL } from '@server/finql/executor';
import { maskFinqlLiterals } from '@server/finql/scope-guard';
import {
  isLatestEvidence,
  SYNTHESIS_ACTOR_ID,
  synthesisResultPayload,
  synthesizeRunDecision,
  type RunDecisionSynthesis,
} from './decision-brief';
import { latestEvidenceTask } from './run-context';
import { enqueueDecisionSynthesis, onFinqlTaskSucceeded, type FinqlLifecycleResult } from './run-lifecycle';
import { publishAudit, publishRunUpdated, publishTaskUpdated } from './run-events';
import { expireDueHandoffs } from './handoff-service';
import { sseHub } from './sse-hub';
import { registerTaskRunner } from './task-runner';

type TaskRow = Omit<Task, 'ai_spec_json' | 'input_payload' | 'result_payload'> & {
  ai_spec_json: string | null;
  input_payload: string | null;
  result_payload: string | null;
};

const LEASE_MS = 30_000;
/**
 * A synthesis makes up to 2 AI calls (brief + PB4 family draft), each walking the provider chain
 * sequentially (≤ 15s per provider), so it keeps a longer lease than a FinQL query.
 */
const SYNTHESIS_LEASE_MS = 120_000;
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

/** One string field of `tasks.input_payload`, or null when absent or blank. */
function readInputString(rawInputPayload: string | null, field: string, taskId: string): string | null {
  if (!rawInputPayload) return null;
  try {
    const parsed: unknown = JSON.parse(rawInputPayload);
    if (parsed && typeof parsed === 'object' && field in parsed) {
      const value = (parsed as Record<string, unknown>)[field];
      if (typeof value === 'string' && value.trim() !== '') return value;
    }
  } catch (err) {
    console.warn(`[Worker] Unreadable input_payload on task ${taskId}:`, err);
  }
  return null;
}

/** Staff actor id recorded by the route in `tasks.input_payload`; `'system'` when absent. */
function readActorId(rawInputPayload: string | null, taskId: string): string {
  return readInputString(rawInputPayload, 'actorId', taskId) ?? 'system';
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
           next_attempt_at = NULL,
           started_at = COALESCE(started_at, ?)
       WHERE session_id = ? AND task_id = ? AND status = 'QUEUED'
         AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
         AND (
           depends_on_task_id IS NULL
           OR EXISTS (
             SELECT 1 FROM tasks dep
             WHERE dep.task_id = tasks.depends_on_task_id AND dep.status = 'SUCCEEDED'
           )
         )`,
    )
    .run(workerId, new Date(Date.now() + LEASE_MS).toISOString(), nowIso, sessionId, taskId, nowIso);
  if (claimed.changes === 0) return null;
  return db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId) as TaskRow;
}

/** Background poll: the oldest runnable task of ANY session. Routes must use processTaskById. */
/**
 * Expired leases (the holder crashed or hung). A worker task is re-queued while it has attempts left,
 * then dead-lettered. An OCR task is never re-run (the image is not stored): it is dead-lettered with
 * ERR_VISION_INTERRUPTED and staff simply read the document again.
 */
export function reclaimExpiredLeases(db: Database.Database, now = new Date()): void {
  const nowIso = now.toISOString();
  db.prepare(
    `UPDATE tasks
     SET status = 'DEAD_LETTERED',
         error_code = 'ERR_VISION_INTERRUPTED',
         error_message = 'OCR request was interrupted before it finished; read the document again.',
         lease_owner = NULL,
         lease_expires_at = NULL,
         completed_at = ?
     WHERE task_type = 'VISION_FORENSICS'
       AND status = 'RUNNING'
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at < ?`,
  ).run(nowIso, nowIso);
  db.prepare(
    `UPDATE tasks
     SET status = CASE WHEN attempt_count < max_retries THEN 'QUEUED' ELSE 'DEAD_LETTERED' END,
         lease_owner = NULL,
         lease_expires_at = NULL
     WHERE task_type != 'VISION_FORENSICS'
       AND status IN ('VALIDATING', 'RUNNING')
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at < ?`,
  ).run(nowIso);
}

export async function processNextQueuedTask(db: Database.Database, workerId = 'worker-01'): Promise<boolean> {
  reclaimExpiredLeases(db);

  const candidate = db
    .prepare(
      `SELECT t.session_id, t.task_id FROM tasks t
       WHERE t.status = 'QUEUED'
         AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= ?)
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
    .get(new Date().toISOString()) as { session_id: string; task_id: string } | undefined;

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

// The Saga compensation starts the retry run's evidence query through this hook (see task-runner.ts).
registerTaskRunner(runTaskNow);

/**
 * The worker executes FINQL_QUERY and COPILOT_SYNTHESIS only. Any other type that reaches QUEUED is
 * rejected (never marked SUCCEEDED without doing anything). VISION_FORENSICS rows are written by the
 * OCR route itself and are never QUEUED, so claimTask never hands them to this function.
 */
async function executeClaimedTask(db: Database.Database, candidate: TaskRow, workerId: string): Promise<void> {
  switch (candidate.task_type) {
    case 'FINQL_QUERY':
      return executeFinqlTask(db, candidate, workerId);
    case 'COPILOT_SYNTHESIS':
      return executeSynthesisTask(db, candidate, workerId);
    default:
      rejectTask(db, candidate, 'ERR_TASK_TYPE_UNSUPPORTED', `Task type ${candidate.task_type} is not executed by the worker.`);
  }
}

/** Terminal FAILED_VALIDATION: retrying cannot help. Also pushed to the UI as task.updated. */
function rejectTask(db: Database.Database, task: TaskRow, errorCode: string, errorMessage: string): void {
  console.warn(`[Worker] Task ${task.task_id} (${task.task_type}) rejected: ${errorCode}`);
  db.prepare(
    `UPDATE tasks
     SET status = 'FAILED_VALIDATION',
         error_code = ?,
         error_message = ?,
         lease_owner = NULL,
         lease_expires_at = NULL,
         completed_at = ?
     WHERE task_id = ?`,
  ).run(errorCode, errorMessage, new Date().toISOString(), task.task_id);
  publishTaskUpdated(db, task.session_id, task.run_id, task.task_id);
}

/** First retry waits 1s, then 2s, 4s… (+ up to 250ms jitter so a burst of failures spreads out). */
const RETRY_BASE_MS = 1_000;
const RETRY_JITTER_MS = 250;

export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
  return RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1) + Math.floor(random() * RETRY_JITTER_MS);
}

/**
 * FinQL validation errors are terminal; anything else is retried with exponential backoff, then
 * dead-lettered. Only the lease holder may write the outcome (a reclaimed lease drops it).
 */
function failTask(db: Database.Database, task: TaskRow, err: unknown, workerId: string): void {
  const isValidationError = err instanceof FinQLError;
  const errorCode = isValidationError ? err.code : 'ERR_WORKER_EXECUTION';
  const errorMessage = err instanceof Error ? err.message : 'Unknown worker error';
  // claimTask already counted this attempt, so max_retries = 3 means 3 attempts in total.
  const retry = !isValidationError && task.attempt_count < task.max_retries;
  const nextStatus = isValidationError ? 'FAILED_VALIDATION' : retry ? 'QUEUED' : 'DEAD_LETTERED';
  if (!isValidationError) {
    console.error(`[Worker] Task ${task.task_id} (${task.task_type}) failed, next status ${nextStatus}:`, err);
  }

  const now = Date.now();
  const changes = db
    .prepare(
      `UPDATE tasks
       SET status = ?,
           error_code = ?,
           error_message = ?,
           lease_owner = NULL,
           lease_expires_at = NULL,
           next_attempt_at = ?,
           completed_at = ?
       WHERE task_id = ? AND lease_owner = ? AND status IN ('VALIDATING', 'RUNNING')`,
    )
    .run(
      nextStatus,
      errorCode,
      errorMessage,
      retry ? new Date(now + retryDelayMs(task.attempt_count)).toISOString() : null,
      retry ? null : new Date(now).toISOString(),
      task.task_id,
      workerId,
    ).changes;
  if (changes === 0) {
    console.warn(`[Worker] Task ${task.task_id} is no longer leased by ${workerId}; failure not recorded.`);
    return;
  }
  publishTaskUpdated(db, task.session_id, task.run_id, task.task_id);
}

async function executeFinqlTask(db: Database.Database, candidate: TaskRow, workerId: string): Promise<void> {
  const compiledFinql = candidate.compiled_finql;
  if (!compiledFinql || compiledFinql.trim() === '') {
    rejectTask(db, candidate, 'ERR_FINQL_EMPTY_QUERY', 'FINQL_QUERY task has no compiled FinQL to execute.');
    return;
  }

  const startMs = Date.now();
  let committed = false;
  try {
    const started = db
      .prepare("UPDATE tasks SET status = 'RUNNING' WHERE task_id = ? AND status = 'VALIDATING' AND lease_owner = ?")
      .run(candidate.task_id, workerId).changes;
    if (started !== 1) {
      console.warn(`[Worker] Task ${candidate.task_id} is no longer leased by ${workerId}; not executed.`);
      return;
    }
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
      compiledFinql,
    );
    const completedAt = new Date().toISOString();
    const latencyMs = Date.now() - startMs;

    // Only the lease holder commits: after a lease reclaim the same query may already have been
    // re-run elsewhere, and the result and FINQL_EXECUTED row must exist once.
    const audit = db.transaction(() => {
      const changes = db
        .prepare(
          `UPDATE tasks
           SET status = 'SUCCEEDED',
               sensitivity_level = ?,
               result_payload = ?,
               lease_owner = NULL,
               lease_expires_at = NULL,
               latency_ms = ?,
               completed_at = ?
           WHERE task_id = ? AND status = 'RUNNING' AND lease_owner = ?`,
        )
        .run(output.sensitivityLevel, JSON.stringify(output.rawResult), latencyMs, completedAt, candidate.task_id, workerId)
        .changes;
      if (changes !== 1) return null;
      return appendAuditLog(db, {
        sessionId: candidate.session_id,
        runId: candidate.run_id,
        taskId: candidate.task_id,
        actorType: 'WORKER_FINQL',
        actorId: workerId,
        action: 'FINQL_EXECUTED',
        // audit_logs is readable by CSKH_TIER1: raw phone/CCCD literals must never land here.
        detail: { compiled_finql: maskFinqlLiterals(compiledFinql), latency_ms: latencyMs },
      });
    })();
    if (!audit) {
      console.warn(`[Worker] Task ${candidate.task_id} lost its lease while running; result dropped.`);
      return;
    }
    committed = true;
    publishAudit(candidate.session_id, candidate.run_id, audit);
    publishTaskUpdated(db, candidate.session_id, candidate.run_id, candidate.task_id);
  } catch (err) {
    failTask(db, candidate, err, workerId);
    return;
  }
  if (!committed) return;

  // Kept outside the try above: a lifecycle error must never flip a SUCCEEDED task to RETRYING.
  let lifecycle: FinqlLifecycleResult = { followUpTaskIds: [], synthesisTaskId: null };
  try {
    lifecycle = onFinqlTaskSucceeded(db, candidate);
  } catch (err) {
    console.error(`[Worker] Post-FinQL lifecycle failed for task ${candidate.task_id}:`, err);
  }
  if (lifecycle.synthesisTaskId) {
    startSynthesisInBackground(db, candidate.session_id, lifecycle.synthesisTaskId, workerId);
  }
  for (const taskId of lifecycle.followUpTaskIds) {
    await processTaskById(db, candidate.session_id, taskId, workerId);
  }
}

/**
 * Re-writes the Decision Brief when a run's policy changed but its FinQL evidence did not (PB4 Phase 2
 * evidence confirmed after OCR). Queued once per `reason` and started in the background like the
 * first synthesis. Returns the synthesis task id, or null for a child run / a run without evidence.
 */
export function requestDecisionResynthesis(
  db: Database.Database,
  sessionId: string,
  runId: string,
  reason: string,
): string | null {
  const run = getRun(db, sessionId, runId);
  if (!run) return null;
  const tasks = listTasks(db, sessionId, { runId });
  const evidence = latestEvidenceTask(tasks, run.playbook_type);
  if (!evidence) return null;
  const taskId = enqueueDecisionSynthesis(db, run, tasks, evidence, reason);
  if (taskId) startSynthesisInBackground(db, sessionId, taskId, 'route-inline');
  return taskId;
}

/**
 * Starts a COPILOT_SYNTHESIS without making the caller wait for the model: routes answer within
 * ROUTE_TASK_WAIT_MS no matter how slow the provider chain is. claimTask is an atomic
 * `UPDATE ... WHERE status = 'QUEUED'`, so the 300ms poller can never run the same task twice.
 */
function startSynthesisInBackground(db: Database.Database, sessionId: string, taskId: string, workerId: string): void {
  setImmediate(() => {
    // Closed by a graceful shutdown (or a test) in the meantime: the task stays QUEUED for the poller.
    if (!db.open) return;
    processTaskById(db, sessionId, taskId, workerId).catch((err: unknown) => {
      console.error(`[Worker] Background synthesis failed for task ${taskId}:`, err);
    });
  });
}

async function executeSynthesisTask(db: Database.Database, candidate: TaskRow, workerId: string): Promise<void> {
  const evidenceTaskId =
    readInputString(candidate.input_payload, 'evidenceTaskId', candidate.task_id) ?? candidate.depends_on_task_id;
  if (!evidenceTaskId) {
    rejectTask(db, candidate, 'ERR_SYNTHESIS_EVIDENCE_MISSING', 'COPILOT_SYNTHESIS task names no evidence task.');
    return;
  }

  const startMs = Date.now();
  let synthesis: RunDecisionSynthesis;
  let committed: { briefWritten: boolean } | null;
  try {
    db.prepare("UPDATE tasks SET status = 'RUNNING', lease_expires_at = ? WHERE task_id = ?").run(
      new Date(Date.now() + SYNTHESIS_LEASE_MS).toISOString(),
      candidate.task_id,
    );
    synthesis = await synthesizeRunDecision(db, {
      sessionId: candidate.session_id,
      runId: candidate.run_id,
      evidenceTaskId,
    });

    committed = db.transaction((): { briefWritten: boolean } | null => {
      // Checked again after the model answered: a newer FinQL result may have replaced the evidence.
      const current =
        synthesis.decisionBrief !== null &&
        isLatestEvidence(db, candidate.session_id, candidate.run_id, evidenceTaskId);
      const changes = db
        .prepare(
          `UPDATE tasks
           SET status = 'SUCCEEDED',
               result_payload = ?,
               lease_owner = NULL,
               lease_expires_at = NULL,
               latency_ms = ?,
               completed_at = ?
           WHERE session_id = ? AND task_id = ? AND status = 'RUNNING' AND lease_owner = ?`,
        )
        .run(
          JSON.stringify(synthesisResultPayload(synthesis, current)),
          Date.now() - startMs,
          new Date().toISOString(),
          candidate.session_id,
          candidate.task_id,
          workerId,
        ).changes;
      if (changes === 0) return null;
      if (current && synthesis.decisionBrief) {
        updateTicketDecisionBrief(db, candidate.session_id, candidate.ticket_id, synthesis.decisionBrief);
      }
      return { briefWritten: current };
    })();
  } catch (err) {
    failTask(db, candidate, err, workerId);
    return;
  }

  if (!committed) {
    console.warn(
      `[Worker] Synthesis task ${candidate.task_id} is no longer RUNNING under ${workerId} (lease reclaimed or session reset); result dropped.`,
    );
    return;
  }

  // After the commit: an audit/SSE error must never flip a SUCCEEDED task back to RETRYING.
  try {
    if (committed.briefWritten && synthesis.decisionBrief) {
      const audit = appendAuditLog(db, {
        sessionId: candidate.session_id,
        runId: candidate.run_id,
        taskId: candidate.task_id,
        actorType: 'AGENT_1',
        actorId: SYNTHESIS_ACTOR_ID,
        action: 'DECISION_BRIEF_READY',
        // Metadata only: the brief text lives on the ticket, never in the audit chain.
        detail: { ai_mode: synthesis.decisionBrief.aiMode, evidence_task_id: evidenceTaskId },
      });
      publishAudit(candidate.session_id, candidate.run_id, audit);
    }
    publishRunUpdated(db, candidate.session_id, candidate.run_id);
  } catch (err) {
    console.error(`[Worker] Post-synthesis audit/SSE failed for task ${candidate.task_id}:`, err);
  }
}

/** Expires due Customer Handoffs and rolls their Saga back (serialized, see handoff-service.ts). */
export function runTtlReaperOnce(db: Database.Database): Promise<number> {
  return expireDueHandoffs(db);
}

/**
 * Session Janitor tick: drops sessions idle past the TTL (their Sandbox cascades), then checkpoints
 * the WAL into the main file and truncates it, so `-wal` does not keep growing between restarts.
 */
export function runJanitorOnce(db: Database.Database, sessionTtlHours = 24): { purged: number; walBusy: boolean } {
  const purged = purgeExpiredSessions(db, sessionTtlHours);
  const [checkpoint] = db.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number; log: number; checkpointed: number }>;
  const walBusy = (checkpoint?.busy ?? 0) !== 0;
  if (purged > 0 || walBusy) {
    console.info(`[Session Janitor] purged=${purged} wal_checkpoint=${walBusy ? 'busy (retried next tick)' : 'truncated'}`);
  }
  return { purged, walBusy };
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
      runJanitorOnce(db, sessionTtlHours);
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
