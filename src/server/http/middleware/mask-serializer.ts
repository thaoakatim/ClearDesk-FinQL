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

interface UnmaskedViewTarget {
  sessionId: string;
  runId: string;
  /** Task reads are keyed by task; run-level reads (outbox, handoff) by `source`. */
  taskId: string | null;
  source: string | null;
  actorId: string;
  actorRole: ActorRole;
  detail: Record<string, unknown>;
}

function lastUnmaskedViewAt(db: Database.Database, t: UnmaskedViewTarget): string | undefined {
  // The audit log itself is the source of truth for the window, so a restart cannot double-log.
  const row = t.taskId
    ? db
        .prepare(
          `SELECT created_at FROM audit_logs
           WHERE session_id = ? AND task_id = ? AND action = 'PII_UNMASKED_VIEW' AND actor_id = ?
           ORDER BY rowid DESC LIMIT 1`,
        )
        .get(t.sessionId, t.taskId, t.actorId)
    : db
        .prepare(
          `SELECT created_at FROM audit_logs
           WHERE session_id = ? AND run_id = ? AND task_id IS NULL AND action = 'PII_UNMASKED_VIEW'
             AND actor_id = ? AND json_extract(detail_json, '$.source') = ?
           ORDER BY rowid DESC LIMIT 1`,
        )
        .get(t.sessionId, t.runId, t.actorId, t.source);
  return (row as { created_at: string } | undefined)?.created_at;
}

function recordUnmaskedView(db: Database.Database, t: UnmaskedViewTarget): void {
  const key = `${t.sessionId}|${t.taskId ?? `${t.runId}:${t.source}`}|${t.actorId}`;
  const last = lastUnmaskedViewAt(db, t);

  if (last && Date.now() - Date.parse(last) < UNMASKED_VIEW_WINDOW_MS) {
    if (suppressedViews.size >= MAX_TRACKED_VIEWERS && !suppressedViews.has(key)) suppressedViews.clear();
    suppressedViews.set(key, (suppressedViews.get(key) ?? 0) + 1);
    return;
  }

  const viewCount = 1 + (suppressedViews.get(key) ?? 0);
  suppressedViews.delete(key);
  appendAuditLog(db, {
    sessionId: t.sessionId,
    runId: t.runId,
    ...(t.taskId ? { taskId: t.taskId } : {}),
    actorType: 'SERIALIZER_RBAC',
    actorId: t.actorId,
    action: 'PII_UNMASKED_VIEW',
    detail: {
      ...(t.source ? { source: t.source } : {}),
      ...t.detail,
      viewed_by_role: t.actorRole,
      // This view plus the views skipped since the previous row for the same target and viewer.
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
    recordUnmaskedView(db, {
      sessionId: task.session_id,
      runId: task.run_id,
      taskId: task.task_id,
      source: null,
      actorId,
      actorRole,
      detail: { sensitivity_level: task.sensitivity_level },
    });
  }

  return {
    ...task,
    result_payload: task.result_payload
      ? applyRbacPiiMask(task.result_payload, actorRole)
      : null,
  };
}

/** Run-level data that is not a task row but can carry PII (Handoff phone, Outbox documents, SSE frames). */
export type RunViewSource = 'OUTBOX' | 'CUSTOMER_HANDOFF' | 'SSE';

/**
 * A Tier 2 SSE stream received a frame whose unmasked payload differs from Tier 1's view. Same
 * window and `view_count` rules, keyed by (run, viewer, source SSE). The audit row is not published
 * over SSE, so it can never trigger another audit.
 */
export function auditUnmaskedSseDelivery(
  db: Database.Database,
  d: { sessionId: string; runId: string; role: ActorRole; actorId: string; eventType: string },
): void {
  recordUnmaskedView(db, {
    sessionId: d.sessionId,
    runId: d.runId,
    taskId: null,
    source: 'SSE',
    actorId: d.actorId,
    actorRole: d.role,
    detail: { event_type: d.eventType },
  });
}

/**
 * Audits a Tier 2 read of run-level data (Mask-on-Read, Zero-Trust). A row is written only when the
 * unmasked data really differs from what Tier 1 would see, so reads without PII leave no trace.
 * Same window and `view_count` rules as task reads, keyed by (run, viewer, source).
 */
export function auditUnmaskedRunView(
  db: Database.Database,
  view: { sessionId: string; runId: string; actorRole: ActorRole; actorId: string; source: RunViewSource; raw: unknown },
): void {
  if (view.actorRole !== 'RISK_OPS_TIER2' || view.raw === null || view.raw === undefined) return;
  const unmasked = JSON.stringify(applyRbacPiiMask(view.raw, 'RISK_OPS_TIER2'));
  const asTier1 = JSON.stringify(applyRbacPiiMask(view.raw, 'CSKH_TIER1'));
  if (unmasked === asTier1) return;
  recordUnmaskedView(db, {
    sessionId: view.sessionId,
    runId: view.runId,
    taskId: null,
    source: view.source,
    actorId: view.actorId,
    actorRole: view.actorRole,
    detail: {},
  });
}

export function maskGenericPayload<T>(payload: T, actorRole: ActorRole): T {
  return applyRbacPiiMask(payload, actorRole);
}
