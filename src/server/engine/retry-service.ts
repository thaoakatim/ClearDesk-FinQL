import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { AuditLog, Run } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { cloneTaskToRun, findRetryRun, insertRun, insertTask, listTasks } from '@server/db/repositories/workflow.repo';
import { latestEvidenceTask } from './run-context';

export const RETRY_ACTOR_ID = 'agent-2-saga-retry';

export interface RetryRunResult {
  retryRunId: string;
  /** FINQL_QUERY that re-reads the evidence on the retry run; null when the retry already existed. */
  evidenceTaskId: string | null;
  created: boolean;
  /** Committed audit rows, to publish over SSE after the surrounding transaction. */
  audits: AuditLog[];
}

function newId(prefix: 'RUN' | 'TSK'): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

/**
 * Opens the next attempt of a ROLLED_BACK run. Must run inside the transaction that marks the run
 * ROLLED_BACK, so a rollback is never committed without its retry.
 *
 * The retry keeps the ticket, playbook, parent and trigger of the run it replaces (so ticket
 * ownership, the Phase 2 policy and the scope guard behave the same), and gets:
 * - a new FINQL_QUERY with the same spec as the old evidence, so the policy is re-evaluated on the
 *   restored sandbox state (never on the pre-rollback result);
 * - copies of the human-confirmed OCR tasks (VISION_FORENSICS SUCCEEDED), so staff do not confirm
 *   the same document twice.
 * Idempotent: one retry per rolled-back run (also enforced by idx_runs_retry_of).
 * Returns null when the run has no evidence to re-read (it could not have been approved).
 */
export function openRetryRunInTx(db: Database.Database, sessionId: string, rolledBack: Run): RetryRunResult | null {
  const existing = findRetryRun(db, sessionId, rolledBack.run_id);
  if (existing) return { retryRunId: existing.run_id, evidenceTaskId: null, created: false, audits: [] };

  const tasks = listTasks(db, sessionId, { runId: rolledBack.run_id });
  const evidence = latestEvidenceTask(tasks, rolledBack.playbook_type);
  if (!evidence?.compiled_finql) return null;

  const now = new Date().toISOString();
  const retryRunId = newId('RUN');
  const evidenceTaskId = newId('TSK');
  insertRun(db, {
    sessionId,
    runId: retryRunId,
    ticketId: rolledBack.ticket_id,
    playbookType: rolledBack.playbook_type,
    triggerSource: rolledBack.trigger_source,
    initiatedRole: rolledBack.initiated_role,
    // INVESTIGATING until the evidence query succeeds; onFinqlTaskSucceeded then moves it to WAITING_HUMAN.
    status: 'INVESTIGATING',
    parentRunId: rolledBack.parent_run_id,
    retryOfRunId: rolledBack.run_id,
    createdAt: now,
  });

  // Confirmed OCR first, so the new evidence query is the run's latest FinQL result.
  const carried = tasks.filter((t) => t.task_type === 'VISION_FORENSICS' && t.status === 'SUCCEEDED');
  for (const task of carried) {
    cloneTaskToRun(db, sessionId, task, {
      taskId: newId('TSK'),
      runId: retryRunId,
      idempotencyKey: `retry:${retryRunId}:carry:${task.task_id}`,
      createdAt: now,
    });
  }

  const actorId =
    typeof evidence.input_payload?.actorId === 'string' && evidence.input_payload.actorId !== ''
      ? evidence.input_payload.actorId
      : RETRY_ACTOR_ID;
  insertTask(db, {
    sessionId,
    taskId: evidenceTaskId,
    runId: retryRunId,
    ticketId: rolledBack.ticket_id,
    taskType: 'FINQL_QUERY',
    stepOrder: 1,
    status: 'QUEUED',
    requestedByRole: evidence.requested_by_role,
    idempotencyKey: `retry:${retryRunId}:evidence`,
    aiSpec: evidence.ai_spec_json,
    compiledFinql: evidence.compiled_finql,
    inputPayload: { actorId, source: 'RETRY_AFTER_ROLLBACK', retryOfRunId: rolledBack.run_id },
    createdAt: now,
  });

  const audits = [
    appendAuditLog(db, {
      sessionId,
      runId: rolledBack.run_id,
      actorType: 'AGENT_2_SAGA',
      actorId: RETRY_ACTOR_ID,
      action: 'RUN_RETRY_OPENED',
      detail: { retry_run_id: retryRunId },
    }),
    appendAuditLog(db, {
      sessionId,
      runId: retryRunId,
      taskId: evidenceTaskId,
      actorType: 'AGENT_2_SAGA',
      actorId: RETRY_ACTOR_ID,
      action: 'RETRY_RUN_OPENED',
      detail: { retry_of_run_id: rolledBack.run_id, evidence_task_id: evidence.task_id },
    }),
  ];
  if (carried.length > 0) {
    audits.push(
      appendAuditLog(db, {
        sessionId,
        runId: retryRunId,
        actorType: 'AGENT_2_SAGA',
        actorId: RETRY_ACTOR_ID,
        action: 'OCR_EVIDENCE_CARRIED_OVER',
        detail: { from_run_id: rolledBack.run_id, vision_task_ids: carried.map((t) => t.task_id) },
      }),
    );
  }
  return { retryRunId, evidenceTaskId, created: true, audits };
}
