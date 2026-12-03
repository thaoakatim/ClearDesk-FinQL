import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { AuditLog } from '@shared/types';

export interface AppendAuditInput {
  sessionId: string;
  runId: string;
  taskId?: string | null;
  actorType: AuditLog['actor_type'];
  actorId: string;
  action: string;
  detail: Record<string, unknown>;
}

/** `prev_hash` of the first audit row in every session (64 zeros). */
export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

interface HashedAuditFields {
  prevHash: string;
  auditId: string;
  sessionId: string;
  runId: string;
  taskId: string | null;
  actorType: string;
  actorId: string;
  action: string;
  detailJson: string;
  createdAt: string;
}

/**
 * Every column that says who did what, where and when is hashed, so changing the actor or moving a
 * row to another task breaks `verifyAuditChain`. JSON-encoded as an array: no separator ambiguity.
 */
function computeEntryHash(f: HashedAuditFields): string {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        f.prevHash,
        f.auditId,
        f.sessionId,
        f.runId,
        f.taskId ?? '',
        f.actorType,
        f.actorId,
        f.action,
        f.detailJson,
        f.createdAt,
      ]),
    )
    .digest('hex');
}

/**
 * Wraps read-latest-hash + insert in a serialized SQLite immediate transaction
 * so parallel tasks (e.g. Vision + FinQL in Playbook 2) cannot fork the hash chain.
 */
export function appendAuditLog(db: Database.Database, input: AppendAuditInput): AuditLog {
  const tx = db.transaction((payload: AppendAuditInput): AuditLog => {
    const latest = db
      .prepare(
        `SELECT entry_hash FROM audit_logs
         WHERE session_id = ?
         ORDER BY rowid DESC
         LIMIT 1`,
      )
      .get(payload.sessionId) as { entry_hash: string } | undefined;

    const prevHash = latest?.entry_hash ?? GENESIS_HASH;
    const createdAt = new Date().toISOString();
    const auditId = `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const detailJson = JSON.stringify(payload.detail);
    const entryHash = computeEntryHash({
      prevHash,
      auditId,
      sessionId: payload.sessionId,
      runId: payload.runId,
      taskId: payload.taskId ?? null,
      actorType: payload.actorType,
      actorId: payload.actorId,
      action: payload.action,
      detailJson,
      createdAt,
    });

    db.prepare(
      `INSERT INTO audit_logs (
         audit_id, session_id, run_id, task_id, actor_type, actor_id,
         action, detail_json, prev_hash, entry_hash, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      auditId,
      payload.sessionId,
      payload.runId,
      payload.taskId ?? null,
      payload.actorType,
      payload.actorId,
      payload.action,
      detailJson,
      prevHash,
      entryHash,
      createdAt,
    );

    return {
      audit_id: auditId,
      session_id: payload.sessionId,
      run_id: payload.runId,
      task_id: payload.taskId ?? null,
      actor_type: payload.actorType,
      actor_id: payload.actorId,
      action: payload.action,
      detail_json: payload.detail,
      prev_hash: prevHash,
      entry_hash: entryHash,
      created_at: createdAt,
    };
  });

  return tx.immediate(input);
}

/** True if `action` was already logged for this task in this session. */
export function hasAuditActionForTask(
  db: Database.Database,
  sessionId: string,
  taskId: string,
  action: string,
): boolean {
  const row = db
    .prepare('SELECT 1 AS hit FROM audit_logs WHERE session_id = ? AND task_id = ? AND action = ? LIMIT 1')
    .get(sessionId, taskId, action);
  return row !== undefined;
}

export function listAuditLogsByRun(
  db: Database.Database,
  sessionId: string,
  runId: string,
): AuditLog[] {
  const rows = db
    .prepare(
      `SELECT audit_id, session_id, run_id, task_id, actor_type, actor_id,
              action, detail_json, prev_hash, entry_hash, created_at
       FROM audit_logs
       WHERE session_id = ? AND run_id = ?
       ORDER BY rowid ASC`,
    )
    .all(sessionId, runId) as Array<Omit<AuditLog, 'detail_json'> & { detail_json: string }>;

  return rows.map((row) => ({
    ...row,
    detail_json: JSON.parse(row.detail_json) as Record<string, unknown>,
  }));
}

export function verifyAuditChain(db: Database.Database, sessionId: string): { valid: boolean; count: number } {
  const rows = db
    .prepare(
      `SELECT audit_id, session_id, run_id, task_id, actor_type, actor_id, action, detail_json,
              prev_hash, entry_hash, created_at
       FROM audit_logs
       WHERE session_id = ?
       ORDER BY rowid ASC`,
    )
    .all(sessionId) as Array<{
    audit_id: string;
    session_id: string;
    run_id: string;
    task_id: string | null;
    actor_type: string;
    actor_id: string;
    action: string;
    detail_json: string;
    prev_hash: string;
    entry_hash: string;
    created_at: string;
  }>;

  let expectedPrev = GENESIS_HASH;
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return { valid: false, count: rows.length };
    }
    const recomputed = computeEntryHash({
      prevHash: row.prev_hash,
      auditId: row.audit_id,
      sessionId: row.session_id,
      runId: row.run_id,
      taskId: row.task_id,
      actorType: row.actor_type,
      actorId: row.actor_id,
      action: row.action,
      detailJson: row.detail_json,
      createdAt: row.created_at,
    });
    if (recomputed !== row.entry_hash) {
      return { valid: false, count: rows.length };
    }
    expectedPrev = row.entry_hash;
  }
  return { valid: true, count: rows.length };
}

export function hasAuditActionForRun(
  db: Database.Database,
  sessionId: string,
  runId: string,
  action: string,
): boolean {
  const row = db
    .prepare('SELECT 1 FROM audit_logs WHERE session_id = ? AND run_id = ? AND action = ? LIMIT 1')
    .get(sessionId, runId, action);
  return row !== undefined;
}
