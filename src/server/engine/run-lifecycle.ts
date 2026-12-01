import type Database from 'better-sqlite3';
import type { Task } from '@shared/types';
import {
  getRun,
  listTasks,
  updateRunStatus,
  updateTicketStatusForRun,
} from '@server/db/repositories/workflow.repo';
import { ensureScamEscalation } from './escalation-service';
import { evaluateRunPolicy } from './run-context';
import { publishRunUpdated } from './run-events';

const AUTO_ESCALATION_ACTOR = 'agent-1-auto-escalation';

/**
 * Runs after a FinQL task SUCCEEDED. Returns follow-up task ids the caller should process now.
 * 1. An INVESTIGATING run has its evidence and now waits for a human decision.
 * 2. PB1 ATO > 80 (AUTO_ESCALATE_ATO) or PB4 POST_MORTEM_DRAINING_ALERT opens the PB3 child run
 *    (B6.1.6). Opening it freezes nothing; the freeze still needs a Tier 2 approval.
 */
export function onFinqlTaskSucceeded(
  db: Database.Database,
  task: Pick<Task, 'session_id' | 'run_id' | 'requested_by_role'>,
): string[] {
  const sessionId = task.session_id;
  const run = getRun(db, sessionId, task.run_id);
  if (!run) return [];

  if (run.status === 'INVESTIGATING') {
    updateRunStatus(db, sessionId, run.run_id, 'WAITING_HUMAN', new Date().toISOString());
    if (run.parent_run_id === null) updateTicketStatusForRun(db, sessionId, run.run_id, 'WAITING_HUMAN');
    publishRunUpdated(db, sessionId, run.run_id);
  }

  if (run.playbook_type !== 'PLAYBOOK_1_CONSOLIDATION' && run.playbook_type !== 'PLAYBOOK_4_ESTATE') return [];
  const { policy } = evaluateRunPolicy(run, listTasks(db, sessionId, { runId: run.run_id }));
  if (!policy || (policy.tier !== 'AUTO_ESCALATE_ATO' && !policy.escalation)) return [];

  const escalation = ensureScamEscalation(db, {
    sessionId,
    parentRunId: run.run_id,
    initiatedRole: task.requested_by_role,
    actorId: AUTO_ESCALATION_ACTOR,
    auto: true,
  });
  return escalation.created && escalation.traceTaskId ? [escalation.traceTaskId] : [];
}
