import type Database from 'better-sqlite3';
import type { AuditLog, CustomerHandoff } from '@shared/types';
import { appendAuditLog, type AppendAuditInput } from '@server/db/repositories/audit.repo';
import { getRun } from '@server/db/repositories/workflow.repo';
import { publishAudit } from './run-events';
import { compensateSagaFromStep, completePlaybook1Phase2 } from './saga-orchestrator';

/** First PB1 step the customer completes; compensation undoes everything before it (Steps 1–4). */
const CUSTOMER_PHASE_STEP = 5;
const MAX_FAILED_ATTEMPTS = 3;
/** Demo OTP (README: OTP and Face/NFC are simulated in the sandbox). */
export const DEMO_OTP = '123456';

function auditAndPublish(db: Database.Database, input: AppendAuditInput): AuditLog {
  const audit = appendAuditLog(db, input);
  publishAudit(input.sessionId, input.runId, audit);
  return audit;
}

function getHandoff(db: Database.Database, handoffId: string): CustomerHandoff | null {
  return (db.prepare('SELECT * FROM customer_handoffs WHERE handoff_id = ?').get(handoffId) as CustomerHandoff | undefined) ?? null;
}

/**
 * Rolls PB1 back from Step 5 after the customer phase ended without a binding (expired, locked,
 * Phase 2 failure). The compensation opens the retry run. A compensation error is audited and left
 * for the startup recovery (the run stays WAITING_CUSTOMER behind an inactive handoff).
 */
async function rollBackCustomerPhase(db: Database.Database, handoff: CustomerHandoff, reason: string): Promise<boolean> {
  try {
    await compensateSagaFromStep(db, handoff.session_id, handoff.run_id, CUSTOMER_PHASE_STEP, reason);
    return true;
  } catch (err) {
    console.error(`[Handoff] Compensation failed for run ${handoff.run_id} (handoff ${handoff.handoff_id}):`, err);
    auditAndPublish(db, {
      sessionId: handoff.session_id,
      runId: handoff.run_id,
      actorType: 'AGENT_2_SAGA',
      actorId: 'saga-orchestrator',
      action: 'HANDOFF_COMPENSATION_FAILED',
      detail: { handoff_id: handoff.handoff_id, reason },
    });
    return false;
  }
}

// -----------------------------------------------------------------------------
// TTL reaper
// -----------------------------------------------------------------------------

let reaperChain: Promise<unknown> = Promise.resolve();

async function reapOnce(db: Database.Database): Promise<number> {
  const nowIso = new Date().toISOString();
  const due = db
    .prepare("SELECT handoff_id FROM customer_handoffs WHERE status = 'PENDING' AND expires_at <= ?")
    .all(nowIso) as Array<{ handoff_id: string }>;

  let reaped = 0;
  for (const { handoff_id: handoffId } of due) {
    // Conditional claim: a verify that committed in between wins, and a row is never expired twice.
    const claimed = db.transaction(() => {
      const changes = db
        .prepare(
          `UPDATE customer_handoffs SET status = 'EXPIRED', completed_at = ?
           WHERE handoff_id = ? AND status = 'PENDING' AND expires_at <= ?`,
        )
        .run(nowIso, handoffId, nowIso).changes;
      if (changes !== 1) return null;
      const row = getHandoff(db, handoffId);
      if (!row) return null;
      const audit = appendAuditLog(db, {
        sessionId: row.session_id,
        runId: row.run_id,
        actorType: 'TTL_REAPER',
        actorId: 'ttl-reaper',
        action: 'HANDOFF_TTL_EXPIRED',
        detail: { handoff_id: handoffId },
      });
      return { row, audit };
    })();
    if (!claimed) continue;
    publishAudit(claimed.row.session_id, claimed.row.run_id, claimed.audit);
    reaped += 1;
    // One failing compensation never stops the other rows.
    await rollBackCustomerPhase(db, claimed.row, 'Customer Handoff TTL expired');
  }
  return reaped;
}

/**
 * Expires every PENDING handoff past its TTL and rolls its Saga back. Calls are serialized (timer,
 * verify route, "Expire now" demo button), so two passes never compensate the same run.
 */
export function expireDueHandoffs(db: Database.Database): Promise<number> {
  const pass = reaperChain.then(() => reapOnce(db));
  reaperChain = pass.catch(() => undefined);
  return pass;
}

// -----------------------------------------------------------------------------
// Customer actions
// -----------------------------------------------------------------------------

export type HandoffVerifyOutcome =
  | { kind: 'VERIFIED'; runId: string }
  | { kind: 'INACTIVE'; status: string }
  | { kind: 'EXPIRED' }
  | { kind: 'FAILED_ATTEMPT'; attempts: number }
  | { kind: 'LOCKED'; rolledBack: boolean }
  | { kind: 'PHASE2_FAILED'; rolledBack: boolean };

export async function verifyHandoff(
  db: Database.Database,
  handoff: CustomerHandoff,
  input: { phone: string; otpCode: string; biometricMatch: boolean },
): Promise<HandoffVerifyOutcome> {
  if (handoff.status !== 'PENDING') return { kind: 'INACTIVE', status: handoff.status };
  if (new Date(handoff.expires_at).getTime() <= Date.now()) {
    await expireDueHandoffs(db);
    return { kind: 'EXPIRED' };
  }
  const run = getRun(db, handoff.session_id, handoff.run_id);
  if (!run || run.status !== 'WAITING_CUSTOMER') return { kind: 'INACTIVE', status: run?.status ?? 'RUN_NOT_FOUND' };

  const nowIso = new Date().toISOString();
  if (!input.biometricMatch || input.otpCode !== DEMO_OTP) {
    const attempt = db.transaction(() => {
      const changes = db
        .prepare(
          `UPDATE customer_handoffs
           SET failed_attempts = failed_attempts + 1,
               status = CASE WHEN failed_attempts + 1 >= ? THEN 'LOCKED_FRAUD' ELSE 'PENDING' END,
               completed_at = CASE WHEN failed_attempts + 1 >= ? THEN ? ELSE completed_at END
           WHERE handoff_id = ? AND status = 'PENDING'`,
        )
        .run(MAX_FAILED_ATTEMPTS, MAX_FAILED_ATTEMPTS, nowIso, handoff.handoff_id).changes;
      if (changes !== 1) return null;
      const row = getHandoff(db, handoff.handoff_id)!;
      const locked = row.status === 'LOCKED_FRAUD';
      const audit = appendAuditLog(db, {
        sessionId: row.session_id,
        runId: row.run_id,
        actorType: 'CUSTOMER_HANDOFF',
        actorId: 'customer-handoff',
        action: locked ? 'HANDOFF_LOCKED_FRAUD' : 'HANDOFF_VERIFICATION_FAILED',
        detail: { handoff_id: row.handoff_id, failed_attempts: row.failed_attempts },
      });
      return { row, locked, audit };
    })();
    if (!attempt) return { kind: 'INACTIVE', status: getHandoff(db, handoff.handoff_id)?.status ?? 'UNKNOWN' };
    publishAudit(attempt.row.session_id, attempt.row.run_id, attempt.audit);
    if (!attempt.locked) return { kind: 'FAILED_ATTEMPT', attempts: attempt.row.failed_attempts };
    // Possible account takeover: undo the consolidation now instead of holding the customer's money.
    const rolledBack = await rollBackCustomerPhase(db, attempt.row, 'Customer Handoff locked after 3 failed verifications');
    return { kind: 'LOCKED', rolledBack };
  }

  const verified = db
    .prepare(
      `UPDATE customer_handoffs
       SET status = 'VERIFIED', new_phone_input = ?, otp_verified = 1, biometric_verified = 1, completed_at = ?
       WHERE handoff_id = ? AND status = 'PENDING' AND expires_at > ?`,
    )
    .run(input.phone, nowIso, handoff.handoff_id, nowIso).changes;
  if (verified !== 1) {
    const current = getHandoff(db, handoff.handoff_id);
    if (current?.status === 'PENDING') {
      await expireDueHandoffs(db);
      return { kind: 'EXPIRED' };
    }
    return { kind: 'INACTIVE', status: current?.status ?? 'UNKNOWN' };
  }

  try {
    await completePlaybook1Phase2(db, handoff.session_id, handoff.run_id, {
      sourceAccountId: handoff.source_account_id,
      targetAccountId: handoff.target_account_id,
      newPhone: input.phone,
    });
    return { kind: 'VERIFIED', runId: handoff.run_id };
  } catch (err) {
    console.error(`[Handoff] Phase 2 failed on run ${handoff.run_id}:`, err);
    db.prepare("UPDATE customer_handoffs SET status = 'CANCELLED' WHERE handoff_id = ?").run(handoff.handoff_id);
    auditAndPublish(db, {
      sessionId: handoff.session_id,
      runId: handoff.run_id,
      actorType: 'AGENT_2_SAGA',
      actorId: 'saga-orchestrator',
      action: 'HANDOFF_PHASE2_FAILED',
      detail: { handoff_id: handoff.handoff_id, error_code: err instanceof Error && /^ERR_[A-Z0-9_]+$/.test(err.message) ? err.message : 'ERR_SAGA_STEP_FAILED' },
    });
    const rolledBack = await rollBackCustomerPhase(db, getHandoff(db, handoff.handoff_id)!, 'Customer Phase 2 failed after verification');
    return { kind: 'PHASE2_FAILED', rolledBack };
  }
}

/** Demo "Expire now": only a PENDING link can be expired; the reaper then rolls the Saga back. */
export async function expireHandoffNow(db: Database.Database, handoff: CustomerHandoff): Promise<boolean> {
  const pastIso = new Date(Date.now() - 1000).toISOString();
  const changed = db.transaction(() => {
    const changes = db
      .prepare("UPDATE customer_handoffs SET expires_at = ? WHERE handoff_id = ? AND status = 'PENDING'")
      .run(pastIso, handoff.handoff_id).changes;
    if (changes !== 1) return null;
    return appendAuditLog(db, {
      sessionId: handoff.session_id,
      runId: handoff.run_id,
      actorType: 'CUSTOMER_HANDOFF',
      actorId: 'judge-demo-trigger',
      action: 'SIMULATE_TTL_EXPIRY',
      detail: { handoff_id: handoff.handoff_id },
    });
  })();
  if (!changed) return false;
  publishAudit(handoff.session_id, handoff.run_id, changed);
  await expireDueHandoffs(db);
  return true;
}
