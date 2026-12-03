import type Database from 'better-sqlite3';
import type { AuditLog } from '@shared/types';
import { getRun, getTask, listSagaSteps } from '@server/db/repositories/workflow.repo';
import { sseHub } from './sse-hub';

/** Pushes the current run row; the UI refreshes the run detail on `run.updated`. */
export function publishRunUpdated(db: Database.Database, sessionId: string, runId: string): void {
  const run = getRun(db, sessionId, runId);
  if (run) sseHub.publish(sessionId, runId, { type: 'run.updated', payload: run });
}

export function publishSagaStep(db: Database.Database, sessionId: string, runId: string, stepId: string): void {
  const step = listSagaSteps(db, sessionId, runId).find((s) => s.step_id === stepId);
  if (step) sseHub.publish(sessionId, runId, { type: 'saga.step', payload: step });
}

/** Pushes the stored task row (masked per subscriber role by the hub). */
export function publishTaskUpdated(db: Database.Database, sessionId: string, runId: string, taskId: string): void {
  const task = getTask(db, sessionId, taskId);
  if (task) sseHub.publish(sessionId, runId, { type: 'task.updated', payload: task });
}

export function publishAudit(sessionId: string, runId: string, audit: AuditLog): void {
  sseHub.publish(sessionId, runId, { type: 'audit.appended', payload: audit });
}
