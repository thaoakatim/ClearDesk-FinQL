import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { AuditLog, Run, Task } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { getRun, insertTask, listTasks } from '@server/db/repositories/workflow.repo';
import { latestEvidenceTask } from './run-context';
import { publishAudit } from './run-events';
import { WorkflowError } from './workflow-error';

/**
 * The run's evidence query: the latest FINQL_QUERY at step 1 (scenario inject, ticket creation,
 * escalation, Phase 2 opening, retry run, and every rerun use step 1).
 */
export function evidenceQueryOf(tasks: readonly Task[]): Task | null {
  for (let i = tasks.length - 1; i >= 0; i--) {
    if (tasks[i].task_type === 'FINQL_QUERY' && tasks[i].step_order === 1) return tasks[i];
  }
  return null;
}

/** True when the UI should offer "Chạy lại truy vấn": no evidence and the evidence query dead-lettered. */
export function canRerunEvidence(run: Pick<Run, 'status' | 'playbook_type'>, tasks: readonly Task[]): boolean {
  return rerunBlocker(run, tasks) === null;
}

function rerunBlocker(run: Pick<Run, 'status' | 'playbook_type'>, tasks: readonly Task[]): string | null {
  if (run.status !== 'INVESTIGATING' && run.status !== 'WAITING_HUMAN') return 'ERR_RUN_NOT_RERUNNABLE';
  if (latestEvidenceTask(tasks, run.playbook_type)) return 'ERR_EVIDENCE_PRESENT';
  const query = evidenceQueryOf(tasks);
  if (!query) return 'ERR_EVIDENCE_QUERY_MISSING';
  // FAILED_VALIDATION is deterministic (invalid or out-of-scope query): the same query would fail again.
  if (query.status !== 'DEAD_LETTERED') return 'ERR_EVIDENCE_QUERY_NOT_FAILED';
  return null;
}

/**
 * Queues the run's dead-lettered evidence query again (same spec, same scope guard). Runs in one
 * IMMEDIATE transaction, so two clicks queue one task: the second sees the new QUEUED query.
 */
export function rerunEvidenceQuery(
  db: Database.Database,
  req: { sessionId: string; runId: string; actorId: string; role: Task['requested_by_role'] },
): { taskId: string } {
  const { taskId, audit } = db
    .transaction((): { taskId: string; audit: AuditLog } => {
      const run = getRun(db, req.sessionId, req.runId);
      if (!run) throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');
      const tasks = listTasks(db, req.sessionId, { runId: run.run_id });
      const blocker = rerunBlocker(run, tasks);
      if (blocker) {
        throw new WorkflowError(409, blocker, 'Chỉ chạy lại được truy vấn bằng chứng đã thất bại sau khi hết lượt thử.', {
          status: run.status,
        });
      }
      const failed = evidenceQueryOf(tasks)!;
      const attempt = tasks.filter((t) => t.task_type === 'FINQL_QUERY' && t.step_order === 1).length;
      const newTaskId = `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      insertTask(db, {
        sessionId: req.sessionId,
        taskId: newTaskId,
        runId: run.run_id,
        ticketId: run.ticket_id,
        taskType: 'FINQL_QUERY',
        stepOrder: 1,
        status: 'QUEUED',
        requestedByRole: req.role,
        idempotencyKey: `rerun:${run.run_id}:${attempt}`,
        aiSpec: failed.ai_spec_json,
        compiledFinql: failed.compiled_finql,
        inputPayload: { actorId: req.actorId, source: 'EVIDENCE_RERUN', rerunOfTaskId: failed.task_id },
        createdAt: new Date().toISOString(),
      });
      const row = appendAuditLog(db, {
        sessionId: req.sessionId,
        runId: run.run_id,
        taskId: newTaskId,
        actorType: 'HUMAN_STAFF',
        actorId: req.actorId,
        action: 'EVIDENCE_QUERY_RERUN',
        detail: { rerun_of_task_id: failed.task_id, failed_error_code: failed.error_code, role: req.role },
      });
      return { taskId: newTaskId, audit: row };
    })
    .immediate();
  publishAudit(req.sessionId, req.runId, audit);
  return { taskId };
}
