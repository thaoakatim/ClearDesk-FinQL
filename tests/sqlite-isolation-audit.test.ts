import type Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { createTestDb } from '@server/db/client';
import { appendAuditLog, verifyAuditChain } from '@server/db/repositories/audit.repo';
import { ensureSession, resetSession } from '@server/db/repositories/session.repo';
import { executeFinQL } from '@server/finql/executor';
import { createScenarioTicketRun, finqlContext } from './helpers/finql-context';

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

    // Missing TXN returns NOT_FOUND_IN_LEDGER cleanly (inside a PB2 fake-bill ticket scope)
    const fakeBillTicket = createScenarioTicketRun(db, 'judge-A', 'fake-bill-napas-timeout');
    const fakeResult = await executeFinQL(
      db,
      finqlContext(fakeBillTicket),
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

  it.each([
    ['actor_id', "'someone-else'"],
    ['actor_type', "'HUMAN_STAFF'"],
    ['task_id', "'TSK-MOVED'"],
    ['audit_id', "'AUD-FORGED'"],
    ['action', "'STEP_X'"],
    ['detail_json', `'{"idx":99}'`],
  ])('editing %s of one row breaks verifyAuditChain', (column, value) => {
    const db = createTestDb();
    ensureSession(db, 'sess-tamper', seedSandboxForSession);
    for (let i = 0; i < 3; i++) {
      appendAuditLog(db, {
        sessionId: 'sess-tamper',
        runId: 'RUN-T',
        taskId: 'TSK-T',
        actorType: 'WORKER_FINQL',
        actorId: 'worker-01',
        action: `STEP_${i}`,
        detail: { idx: i },
      });
    }
    expect(verifyAuditChain(db, 'sess-tamper').valid).toBe(true);

    db.prepare(
      `UPDATE audit_logs SET ${column} = ${value}
       WHERE rowid = (SELECT rowid FROM audit_logs WHERE session_id = 'sess-tamper' ORDER BY rowid LIMIT 1 OFFSET 1)`,
    ).run();
    expect(verifyAuditChain(db, 'sess-tamper')).toEqual({ valid: false, count: 3 });
    db.close();
  });
});

// Inline minimal seed (independent of seed-data.ts): 1 CIF, 1 wallet account, 1 merchant.
function seedMinimalV13(database: Database.Database, sid: string): void {
  database
    .prepare(
      `INSERT INTO master_cifs (session_id, cif_id, full_name, national_id_12, legacy_cmnd_9, biometric_template_hash, kyc_tier)
       VALUES (?, 'CIF-ESTATE-001', 'Synthetic Holder', '000000000001', NULL, 'bio-hash-test', 'TIER_2')`,
    )
    .run(sid);
  database
    .prepare(
      `INSERT INTO wallet_accounts (session_id, account_id, cif_id, merged_into_account_id, phone, status, device_fingerprint)
       VALUES (?, 'ACC-ESTATE-001', 'CIF-ESTATE-001', NULL, '0900000001', 'ACTIVE', 'dev-fp-test')`,
    )
    .run(sid);
  database
    .prepare('INSERT INTO merchants (session_id, merchant_id, business_name) VALUES (?, ?, ?)')
    .run(sid, 'MRC-PHO-24', 'Quán Phở 24');
}

describe('SQLite v1.3 schema: merchants, estate_obligations, sensitive flags', () => {
  it('creates merchants and estate_obligations tables and no merchants_kyb table', () => {
    const db = createTestDb();
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
    ).map((r) => r.name);

    expect(tables).toContain('merchants');
    expect(tables).toContain('estate_obligations');
    expect(tables).not.toContain('merchants_kyb');
    db.close();
  });

  it('defaults wallet_accounts.is_sensitive_flagged to 0 and sensitive_flag_reason to NULL', () => {
    const db = createTestDb();
    ensureSession(db, 'sess-v13', seedMinimalV13);

    const row = db
      .prepare(
        "SELECT is_sensitive_flagged, sensitive_flag_reason FROM wallet_accounts WHERE session_id = 'sess-v13' AND account_id = 'ACC-ESTATE-001'",
      )
      .get() as { is_sensitive_flagged: number; sensitive_flag_reason: string | null };

    expect(row.is_sensitive_flagged).toBe(0);
    expect(row.sensitive_flag_reason).toBeNull();
    db.close();
  });

  it('accepts estate_obligations for an existing account and rejects orphan (session_id, account_id)', () => {
    const db = createTestDb();
    ensureSession(db, 'sess-v13', seedMinimalV13);
    ensureSession(db, 'sess-other', seedMinimalV13);

    const insert = db.prepare(
      `INSERT INTO estate_obligations (session_id, obligation_id, account_id, category, provider_name, amount_vnd, has_debit_authorization, status, note)
       VALUES (?, ?, ?, 'PARTNER_LOAN', 'Partner Finance', 5000000, 1, 'ACTIVE', NULL)`,
    );

    expect(() => insert.run('sess-v13', 'OBL-OK-1', 'ACC-ESTATE-001')).not.toThrow();

    // Non-existent account in the same session
    expect(() => insert.run('sess-v13', 'OBL-ORPHAN-1', 'ACC-DOES-NOT-EXIST')).toThrow(
      /FOREIGN KEY constraint failed/,
    );
    // Account exists only under another session_id: composite FK must still reject
    expect(() => insert.run('sess-ghost', 'OBL-ORPHAN-2', 'ACC-ESTATE-001')).toThrow(
      /FOREIGN KEY constraint failed/,
    );
    db.close();
  });
});
