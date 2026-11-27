import { describe, expect, it } from 'vitest';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { createTestDb } from '@server/db/client';
import { appendAuditLog, verifyAuditChain } from '@server/db/repositories/audit.repo';
import { ensureSession, resetSession } from '@server/db/repositories/session.repo';
import { executeFinQL } from '@server/finql/executor';

describe('SQLite Composite FKs, Session Isolation & Audit Hash-Chain', () => {
  it('isolates sessions completely and enforces composite foreign keys', async () => {
    const db = createTestDb();
    ensureSession(db, 'judge-A', seedSandboxForSession);
    ensureSession(db, 'judge-B', seedSandboxForSession);

    // Mutate judge-A balance, reset judge-A, verify judge-B remains untouched
    db.prepare("UPDATE wallet_balances SET available_vnd = 999 WHERE session_id = 'judge-A' AND account_id = 'ACC-OLD-A'").run();
    resetSession(db, 'judge-A', seedSandboxForSession);

    const balA = db
      .prepare("SELECT available_vnd FROM wallet_balances WHERE session_id = 'judge-A' AND account_id = 'ACC-OLD-A'")
      .get() as { available_vnd: number };
    const balB = db
      .prepare("SELECT available_vnd FROM wallet_balances WHERE session_id = 'judge-B' AND account_id = 'ACC-OLD-A'")
      .get() as { available_vnd: number };

    expect(balA.available_vnd).toBe(2450000);
    expect(balB.available_vnd).toBe(2450000);

    // Missing TXN returns NOT_FOUND_IN_LEDGER cleanly
    const fakeResult = await executeFinQL(
      db,
      'judge-A',
      'RECONCILE TXN "TXN-FAKE-999999" ACROSS (CORE_LEDGER, NAPAS_SWITCH)',
    );
    expect(fakeResult.rawResult.reconciliationStatus).toBe('NOT_FOUND_IN_LEDGER');

    // Composite FK rejects orphan account insert
    expect(() =>
      db
        .prepare(
          "INSERT INTO wallet_balances (session_id, account_id, available_vnd, hold_vnd) VALUES ('judge-A', 'NON-EXISTENT', 100, 0)",
        )
        .run(),
    ).toThrow();

    db.close();
  });

  it('maintains valid sequential hash-chain under rapid audit writes', () => {
    const db = createTestDb();
    ensureSession(db, 'sess-audit', seedSandboxForSession);

    for (let i = 0; i < 10; i++) {
      appendAuditLog(db, {
        sessionId: 'sess-audit',
        runId: 'RUN-AUDIT-1',
        actorType: 'WORKER_FINQL',
        actorId: 'worker-01',
        action: `STEP_${i}`,
        detail: { idx: i },
      });
    }

    const verification = verifyAuditChain(db, 'sess-audit');
    expect(verification.valid).toBe(true);
    expect(verification.count).toBe(10);
    db.close();
  });
});
