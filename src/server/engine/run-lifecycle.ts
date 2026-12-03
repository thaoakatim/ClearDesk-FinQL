import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { ESTATE_PHASE2_TRIGGER } from '@shared/types';
import type { Run, Task } from '@shared/types';
import {
  getRun,
  insertDependentTaskOnce,
  listTasks,
  updateRunStatus,
  updateTicketStatusForRun,
} from '@server/db/repositories/workflow.repo';
import { SYNTHESIS_ACTOR_ID, synthesisIdempotencyKey } from './decision-brief';
import { ensureScamEscalation } from './escalation-service';
import { evaluateRunPolicy, latestEvidenceTask, runOwnsTicket } from './run-context';
import { publishRunUpdated } from './run-events';

const AUTO_ESCALATION_ACTOR = 'agent-1-auto-escalation';

type SucceededFinqlTask = Pick<Task, 'session_id' | 'run_id' | 'task_id' | 'requested_by_role'>;

export interface FinqlLifecycleResult {
  /** Tasks the caller processes now and waits for (the PB3 TRACE of an auto-escalation). */
  followUpTaskIds: string[];
  /** COPILOT_SYNTHESIS queued for this evidence. The caller starts it without waiting (model latency). */
  synthesisTaskId: string | null;
}

/**
 * Runs after a FinQL task SUCCEEDED.
 * 1. An INVESTIGATING run has its evidence and now waits for a human decision.
 * 2. When the task is the playbook evidence of a top-level run, one COPILOT_SYNTHESIS is queued to
 *    write the ticket's Decision Brief (H5).
 * 3. PB1 ATO > 80 (AUTO_ESCALATE_ATO) or PB4 POST_MORTEM_DRAINING_ALERT opens the PB3 child run
 *    (B6.1.6). Opening it freezes nothing; the freeze still needs a Tier 2 approval.
 */
export function onFinqlTaskSucceeded(db: Database.Database, task: SucceededFinqlTask): FinqlLifecycleResult {
  const sessionId = task.session_id;
  const run = getRun(db, sessionId, task.run_id);
  if (!run) return { followUpTaskIds: [], synthesisTaskId: null };

  if (run.status === 'INVESTIGATING') {
    updateRunStatus(db, sessionId, run.run_id, 'WAITING_HUMAN', new Date().toISOString());
    if (runOwnsTicket(run)) updateTicketStatusForRun(db, sessionId, run.run_id, 'WAITING_HUMAN');
    publishRunUpdated(db, sessionId, run.run_id);
  }

  const tasks = listTasks(db, sessionId, { runId: run.run_id });
  // Each step is guarded on its own: a failed escalation must not drop the brief, and vice versa.
  let synthesisTaskId: string | null = null;
  try {
    synthesisTaskId = enqueueDecisionSynthesis(db, run, tasks, task);
  } catch (err) {
    console.error(`[Lifecycle] Could not queue COPILOT_SYNTHESIS for task ${task.task_id}:`, err);
  }
  let followUpTaskIds: string[] = [];
  try {
    followUpTaskIds = openAutoEscalation(db, run, tasks, task);
  } catch (err) {
    console.error(`[Lifecycle] Auto-escalation failed for run ${run.run_id}:`, err);
  }
  return { followUpTaskIds, synthesisTaskId };
}

/**
 * Queues the Decision Brief synthesis of a top-level run whose playbook evidence is `finqlTask`.
 * A second call for the same evidence (lease recovery re-ran the query) hits the idempotency key
 * and returns the existing task id; processTaskById only claims it while it is still QUEUED.
 * `reason` re-synthesizes the same evidence once per reason, when the policy changed without a new
 * FinQL result (PB4 Phase 2 evidence confirmed after OCR).
 */
export function enqueueDecisionSynthesis(
  db: Database.Database,
  run: Run,
  tasks: readonly Task[],
  finqlTask: SucceededFinqlTask,
  reason?: string,
): string | null {
  // PB3 child runs feed the parent's ticket, not a brief of their own. The PB4 Phase 2 run owns the
  // ticket's next stage, so its brief replaces the Phase 1 text.
  if (!runOwnsTicket(run)) return null;
  if (latestEvidenceTask(tasks, run.playbook_type)?.task_id !== finqlTask.task_id) return null;

  const baseKey = synthesisIdempotencyKey(finqlTask.task_id);
  const { taskId } = insertDependentTaskOnce(db, {
    sessionId: run.session_id,
    taskId: `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    runId: run.run_id,
    ticketId: run.ticket_id,
    taskType: 'COPILOT_SYNTHESIS',
    status: 'QUEUED',
    requestedByRole: finqlTask.requested_by_role,
    idempotencyKey: reason ? `${baseKey}:${reason}` : baseKey,
    dependsOnTaskId: finqlTask.task_id,
    sensitivityLevel: 'PUBLIC_OPS',
    inputPayload: { actorId: SYNTHESIS_ACTOR_ID, evidenceTaskId: finqlTask.task_id },
    createdAt: new Date().toISOString(),
  });
  return taskId;
}

function openAutoEscalation(
  db: Database.Database,
  run: Run,
  tasks: readonly Task[],
  finqlTask: SucceededFinqlTask,
): string[] {
  if (run.playbook_type !== 'PLAYBOOK_1_CONSOLIDATION' && run.playbook_type !== 'PLAYBOOK_4_ESTATE') return [];
  // The Phase 2 run repeats the Phase 1 audit, which still reports the draining alert; its PB3 child
  // already exists on the Phase 1 run, so opening another would duplicate the investigation.
  if (run.trigger_source === ESTATE_PHASE2_TRIGGER) return [];
  // A retry after a rollback re-reads the same evidence; the PB3 child (if any) hangs off the first attempt.
  if (run.retry_of_run_id !== null) return [];
  const { policy } = evaluateRunPolicy(run, tasks);
  if (!policy || (policy.tier !== 'AUTO_ESCALATE_ATO' && !policy.escalation)) return [];

  const escalation = ensureScamEscalation(db, {
    sessionId: run.session_id,
    parentRunId: run.run_id,
    initiatedRole: finqlTask.requested_by_role,
    actorId: AUTO_ESCALATION_ACTOR,
    auto: true,
  });
  return escalation.created && escalation.traceTaskId ? [escalation.traceTaskId] : [];
}
