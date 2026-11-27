import { describe, expect, it } from 'vitest';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { createTestDb } from '@server/db/client';
import { ensureSession } from '@server/db/repositories/session.repo';
import { getRun, listSagaSteps } from '@server/db/repositories/workflow.repo';
import { initializeSagaSteps, runPlaybook1Phase1 } from '@server/engine/saga-orchestrator';
import { runTtlReaperOnce } from '@server/engine/worker';

describe('Sequential Saga Chaining, Fault Rollback & TTL Reaper', () => {
  it('rolls back Step 1 & Step 2 automatically when Step 3 faults', async () => {
    const db = createTestDb();
    ensureSession(db, 'sess-saga', seedSandboxForSession);

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO tickets (ticket_id, session_id, channel, severity, playbook_type, status, subject_ref_id, title, description, created_at)
       VALUES ('TKT-S1', 'sess-saga', 'SYSTEM_EVENT', 'P1_CONSOLIDATION', 'PLAYBOOK_1_CONSOLIDATION', 'EXECUTING', 'CIF-1001', 'Fault test', 'Fault test', ?)`,
    ).run(now);
    db.prepare(
      `INSERT INTO runs (run_id, session_id, ticket_id, playbook_type, trigger_source, initiated_role, status, created_at, updated_at)
       VALUES ('RUN-FAULT', 'sess-saga', 'TKT-S1', 'PLAYBOOK_1_CONSOLIDATION', 'SCENARIO', 'CSKH_TIER1', 'EXECUTING_SAGA', ?, ?)`,
    ).run(now, now);

    initializeSagaSteps(db, 'sess-saga', 'RUN-FAULT', 'PLAYBOOK_1_CONSOLIDATION');
    await runPlaybook1Phase1(db, 'sess-saga', 'RUN-FAULT', {
      masterCifId: 'CIF-1001',
      sourceAccountId: 'ACC-OLD-A',
      targetAccountId: 'ACC-NEW-B',
      amountVnd: 2450000,
      simulateFaultAtStep: 3,
    });

    const run = getRun(db, 'sess-saga', 'RUN-FAULT');
    expect(run?.status).toBe('ROLLED_BACK');

    const balA = db
      .prepare("SELECT available_vnd FROM wallet_balances WHERE session_id = 'sess-saga' AND account_id = 'ACC-OLD-A'")
      .get() as { available_vnd: number };
    const balB = db
      .prepare("SELECT available_vnd FROM wallet_balances WHERE session_id = 'sess-saga' AND account_id = 'ACC-NEW-B'")
      .get() as { available_vnd: number };
    expect(balA.available_vnd).toBe(2450000);
    expect(balB.available_vnd).toBe(150000);

    const steps = listSagaSteps(db, 'sess-saga', 'RUN-FAULT');
    expect(steps.find((s) => s.step_index === 1)?.status).toBe('COMPENSATED');
    expect(steps.find((s) => s.step_index === 2)?.status).toBe('COMPENSATED');
    expect(steps.find((s) => s.step_index === 3)?.status).toBe('FAILED');
    db.close();
  });

  it('expires pending handoffs and rolls back via TTL Reaper', async () => {
    const db = createTestDb();
    ensureSession(db, 'sess-ttl', seedSandboxForSession);

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO tickets (ticket_id, session_id, channel, severity, playbook_type, status, subject_ref_id, title, description, created_at)
       VALUES ('TKT-TTL', 'sess-ttl', 'SYSTEM_EVENT', 'P1_CONSOLIDATION', 'PLAYBOOK_1_CONSOLIDATION', 'WAITING_CUSTOMER', 'CIF-1001', 'TTL test', 'TTL test', ?)`,
    ).run(now);
    db.prepare(
      `INSERT INTO runs (run_id, session_id, ticket_id, playbook_type, trigger_source, initiated_role, status, created_at, updated_at)
       VALUES ('RUN-TTL', 'sess-ttl', 'TKT-TTL', 'PLAYBOOK_1_CONSOLIDATION', 'SCENARIO', 'CSKH_TIER1', 'EXECUTING_SAGA', ?, ?)`,
    ).run(now, now);

    initializeSagaSteps(db, 'sess-ttl', 'RUN-TTL', 'PLAYBOOK_1_CONSOLIDATION');
    const phase1 = await runPlaybook1Phase1(db, 'sess-ttl', 'RUN-TTL', {
      masterCifId: 'CIF-1001',
      sourceAccountId: 'ACC-OLD-A',
      targetAccountId: 'ACC-NEW-B',
      amountVnd: 2450000,
    });
    expect(phase1.demoHandoffToken).toBeTruthy();

    db.prepare("UPDATE customer_handoffs SET expires_at = ? WHERE run_id = 'RUN-TTL'").run(
      new Date(Date.now() - 1000).toISOString(),
    );

    const reaped = await runTtlReaperOnce(db);
    expect(reaped).toBe(1);
    expect(getRun(db, 'sess-ttl', 'RUN-TTL')?.status).toBe('ROLLED_BACK');
    db.close();
  });
});
