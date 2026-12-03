import type Database from 'better-sqlite3';
import type { AuditLog, SensitivityLevel, StaffRole, VisionImageMimeType, VisionSampleId, VisionTarget } from '@shared/types';
import { appendAuditLog, type AppendAuditInput } from '@server/db/repositories/audit.repo';
import { insertTask } from '@server/db/repositories/workflow.repo';
import type { StoredVisionPayload } from './vision-payload';

/**
 * Task-row writes of the OCR routes. A VISION_FORENSICS task is processed inside the request: it is
 * inserted RUNNING (never QUEUED), so the background worker never claims it; its lease only lets the
 * worker dead-letter a row the request abandoned. Every status change is guarded by the expected
 * current status.
 */

export const VISION_LEASE_OWNER = 'route-vision';
/** Above the worst case of one image call down the provider chain (2 providers × 15s). */
export const VISION_LEASE_MS = 60_000;

export interface RunningVisionTaskInput {
  sessionId: string;
  taskId: string;
  runId: string;
  ticketId: string;
  role: StaffRole;
  actorId: string;
  target: VisionTarget;
  sampleId: VisionSampleId | null;
  image: { sha256: string; bytes: number; mimeType: VisionImageMimeType };
  sensitivity: SensitivityLevel;
  startedAt: string;
}

export function insertRunningVisionTask(db: Database.Database, input: RunningVisionTaskInput): void {
  db.transaction(() => {
    insertTask(db, {
      sessionId: input.sessionId,
      taskId: input.taskId,
      runId: input.runId,
      ticketId: input.ticketId,
      taskType: 'VISION_FORENSICS',
      status: 'RUNNING',
      requestedByRole: input.role,
      idempotencyKey: `vision:${input.taskId}`,
      inputPayload: {
        actorId: input.actorId,
        source: input.sampleId ? 'OCR_SAMPLE' : 'OCR_UPLOAD',
        target: input.target,
        sampleId: input.sampleId,
        imageSha256: input.image.sha256,
        imageBytes: input.image.bytes,
        mimeType: input.image.mimeType,
      },
      createdAt: input.startedAt,
    });
    // The lease only marks how long the request may hold the row: past it (process died mid model
    // call) the worker dead-letters the task with ERR_VISION_INTERRUPTED; it is never re-queued.
    db.prepare(
      `UPDATE tasks SET sensitivity_level = ?, started_at = ?, attempt_count = 1, lease_owner = ?, lease_expires_at = ?
       WHERE session_id = ? AND task_id = ?`,
    ).run(
      input.sensitivity,
      input.startedAt,
      VISION_LEASE_OWNER,
      new Date(Date.parse(input.startedAt) + VISION_LEASE_MS).toISOString(),
      input.sessionId,
      input.taskId,
    );
  }).immediate();
}

/** RUNNING → WAITING_HUMAN (pending confirmation) with the stored reading, plus its audit row, atomically. */
export function completeVisionAnalysis(
  db: Database.Database,
  sessionId: string,
  taskId: string,
  payload: StoredVisionPayload,
  latencyMs: number,
  audit: AppendAuditInput,
): AuditLog {
  return db
    .transaction(() => {
      const changed = db
        .prepare(
          `UPDATE tasks
           SET status = 'WAITING_HUMAN', result_payload = ?, latency_ms = ?, completed_at = ?,
               lease_owner = NULL, lease_expires_at = NULL
           WHERE session_id = ? AND task_id = ? AND status = 'RUNNING'`,
        )
        .run(JSON.stringify(payload), latencyMs, new Date().toISOString(), sessionId, taskId).changes;
      if (changed !== 1) throw new Error(`VISION_TASK_NOT_RUNNING: ${taskId}`);
      return appendAuditLog(db, audit);
    })
    .immediate();
}

/** RUNNING → DEAD_LETTERED. The message is a fixed code and the error class, never model output. */
export function deadLetterVisionTask(
  db: Database.Database,
  sessionId: string,
  taskId: string,
  err: unknown,
  latencyMs: number,
): void {
  const errorName = err instanceof Error ? err.name : 'UnknownError';
  db.prepare(
    `UPDATE tasks
     SET status = 'DEAD_LETTERED', error_code = 'ERR_VISION_FAILED', error_message = ?, latency_ms = ?, completed_at = ?,
         lease_owner = NULL, lease_expires_at = NULL
     WHERE session_id = ? AND task_id = ? AND status = 'RUNNING'`,
  ).run(`Vision analysis failed (${errorName})`, latencyMs, new Date().toISOString(), sessionId, taskId);
}

/** WAITING_HUMAN → SUCCEEDED with the confirmed payload. Returns false when another request confirmed first. */
export function markVisionTaskConfirmed(
  db: Database.Database,
  sessionId: string,
  taskId: string,
  payload: StoredVisionPayload,
): boolean {
  return (
    db
      .prepare(
        `UPDATE tasks SET status = 'SUCCEEDED', result_payload = ?
         WHERE session_id = ? AND task_id = ? AND status = 'WAITING_HUMAN'`,
      )
      .run(JSON.stringify(payload), sessionId, taskId).changes === 1
  );
}

/** Rewrites the stored payload of a confirmed task (follow-up results such as `amountMismatch`). */
export function updateVisionPayload(
  db: Database.Database,
  sessionId: string,
  taskId: string,
  payload: StoredVisionPayload,
): void {
  db.prepare(`UPDATE tasks SET result_payload = ? WHERE session_id = ? AND task_id = ? AND task_type = 'VISION_FORENSICS'`).run(
    JSON.stringify(payload),
    sessionId,
    taskId,
  );
}
