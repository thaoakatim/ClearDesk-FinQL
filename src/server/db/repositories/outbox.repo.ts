import type Database from 'better-sqlite3';
import type { EstateOutboxEntry, EstateOutboxKind } from '@shared/types';
import { assertRunInSession } from './workflow.repo';

export interface InsertOutboxDraftInput {
  sessionId: string;
  outboxId: string;
  runId: string;
  kind: EstateOutboxKind;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  createdAt: string;
}

/** Writes a PENDING draft. A replayed idempotency key is a no-op (returns false). */
export function insertOutboxDraft(db: Database.Database, input: InsertOutboxDraftInput): boolean {
  assertRunInSession(db, input.sessionId, input.runId);
  const info = db
    .prepare(
      `INSERT INTO estate_outbox (
         outbox_id, session_id, run_id, kind, payload_json, status, idempotency_key, created_at
       ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?)
       ON CONFLICT (session_id, idempotency_key) DO NOTHING`,
    )
    .run(
      input.outboxId,
      input.sessionId,
      input.runId,
      input.kind,
      JSON.stringify(input.payload),
      input.idempotencyKey,
      input.createdAt,
    );
  return info.changes > 0;
}

/** PENDING → RELEASED for every draft of the run. Returns rows released. */
export function releaseOutboxForRun(
  db: Database.Database,
  sessionId: string,
  runId: string,
  releasedAt: string,
): number {
  return db
    .prepare(
      `UPDATE estate_outbox SET status = 'RELEASED', released_at = ?
       WHERE session_id = ? AND run_id = ? AND status = 'PENDING'`,
    )
    .run(releasedAt, sessionId, runId).changes;
}

export function listOutboxByRun(db: Database.Database, sessionId: string, runId: string): EstateOutboxEntry[] {
  const rows = db
    .prepare(
      `SELECT outbox_id, session_id, run_id, kind, payload_json, status, idempotency_key, created_at, released_at
       FROM estate_outbox
       WHERE session_id = ? AND run_id = ?
       ORDER BY rowid ASC`,
    )
    .all(sessionId, runId) as Array<Omit<EstateOutboxEntry, 'payload_json'> & { payload_json: string }>;
  return rows.map((r) => ({ ...r, payload_json: JSON.parse(r.payload_json) as Record<string, unknown> }));
}
