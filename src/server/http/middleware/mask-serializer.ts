import type Database from 'better-sqlite3';
import type { ActorRole, Task } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { applyRbacPiiMask } from '@server/finql/pii-masker';

/** One PII_UNMASKED_VIEW row per (task, viewer) per window; the UI re-reads a run after every SSE event. */
export const UNMASKED_VIEW_WINDOW_MS = 5 * 60 * 1000;
const MAX_TRACKED_VIEWERS = 10_000;

/** Views skipped inside the current window, carried into the next row as `view_count`. Best effort. */
const suppressedViews = new Map<string, number>();

function hasPayload(payload: Record<string, unknown> | null): payload is Record<string, unknown> {
  return payload !== null && Object.keys(payload).length > 0;
}

function recordUnmaskedView(db: Database.Database, task: Task, actorRole: ActorRole, actorId: string): void {
  const key = `${task.session_id}|${task.task_id}|${actorId}`;
  // The audit log itself is the source of truth for the window, so a restart cannot double-log.
  const last = db
    .prepare(
      `SELECT created_at FROM audit_logs
       WHERE session_id = ? AND task_id = ? AND action = 'PII_UNMASKED_VIEW' AND actor_id = ?
       ORDER BY rowid DESC LIMIT 1`,
    )
    .get(task.session_id, task.task_id, actorId) as { created_at: string } | undefined;

  if (last && Date.now() - Date.parse(last.created_at) < UNMASKED_VIEW_WINDOW_MS) {
    if (suppressedViews.size >= MAX_TRACKED_VIEWERS && !suppressedViews.has(key)) suppressedViews.clear();
    suppressedViews.set(key, (suppressedViews.get(key) ?? 0) + 1);
    return;
  }

  const viewCount = 1 + (suppressedViews.get(key) ?? 0);
  suppressedViews.delete(key);
  appendAuditLog(db, {
    sessionId: task.session_id,
    runId: task.run_id,
    taskId: task.task_id,
    actorType: 'SERIALIZER_RBAC',
    actorId,
    action: 'PII_UNMASKED_VIEW',
    detail: {
      sensitivity_level: task.sensitivity_level,
      viewed_by_role: actorRole,
      // This view plus the views skipped since the previous row for the same task and viewer.
      view_count: viewCount,
      window_minutes: UNMASKED_VIEW_WINDOW_MS / 60_000,
    },
  });
}

export function serializeTaskForActor(
  db: Database.Database,
  task: Task,
  actorRole: ActorRole,
  actorId: string,
): Task {
  if (
    actorRole === 'RISK_OPS_TIER2' &&
    hasPayload(task.result_payload) &&
    (task.sensitivity_level === 'PII_SENSITIVE' || task.sensitivity_level === 'HIGH_RISK_ATO')
  ) {
    recordUnmaskedView(db, task, actorRole, actorId);
  }

  return {
    ...task,
    result_payload: task.result_payload
      ? applyRbacPiiMask(task.result_payload, actorRole)
      : null,
  };
}

export function maskGenericPayload<T>(payload: T, actorRole: ActorRole): T {
  return applyRbacPiiMask(payload, actorRole);
}
