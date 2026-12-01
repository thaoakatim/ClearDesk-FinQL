import { describe, expect, it } from 'vitest';
import type { EstateAuditResult } from '@shared/types';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { createTestDb } from '@server/db/client';
import { ensureSession } from '@server/db/repositories/session.repo';
import { insertOutboxDraft, listOutboxByRun } from '@server/db/repositories/outbox.repo';
import { getRun, listSagaSteps, updateSagaStep } from '@server/db/repositories/workflow.repo';
import { initializeSagaSteps, releaseEstateOutbox, runEstatePhase1Hold } from '@server/engine/saga-orchestrator';
import { executeFinQL } from '@server/finql/executor';
import { createScenarioTicketRun, finqlContext } from './helpers/finql-context';

const SID = 'sess-estate-outbox';

async function estateRun() {
  const db = createTestDb();
  ensureSession(db, SID, seedSandboxForSession);
  const tr = createScenarioTicketRun(db, SID, 'estate-phase1-postmortem-fraud');
  const { rawResult } = await executeFinQL(
    db,
    finqlContext(tr),
    'AUDIT ESTATE_CLAIM FOR "CIF-ESTATE-001" EFFECTIVE_DATE "2026-11-18"',
  );
  return { db, tr, audit: rawResult as unknown as EstateAuditResult };
}

function snapshot(db: ReturnType<typeof createTestDb>) {
  return {
    account: db.prepare("SELECT status FROM wallet_accounts WHERE session_id = ? AND account_id = 'ACC-ESTATE-001'").get(SID),
    obligations: db
      .prepare('SELECT obligation_id, status FROM estate_obligations WHERE session_id = ? ORDER BY obligation_id')
      .all(SID),
  };
}

describe('PB4 Phase 1 Saga with Transactional Outbox', () => {
  it('a fault at Step 3 restores the wallet and every obligation, and releases no document', async () => {
    const { db, tr, audit } = await estateRun();
    const before = snapshot(db);
    initializeSagaSteps(db, SID, tr.runId, 'PB4_PHASE1_HOLD');

    await runEstatePhase1Hold(db, SID, tr.runId, { accountId: 'ACC-ESTATE-001', audit, simulateFaultAtStep: 3 });

    expect(snapshot(db)).toEqual(before);
    expect(listOutboxByRun(db, SID, tr.runId)).toHaveLength(0); // drafts rolled back with Step 3
    expect(listSagaSteps(db, SID, tr.runId).map((s) => [s.step_index, s.status])).toEqual([
      [1, 'COMPENSATED'],
      [2, 'COMPENSATED'],
      [3, 'FAILED'],
      [4, 'PENDING'],
    ]);
    expect(getRun(db, SID, tr.runId)?.status).toBe('ROLLED_BACK');
    db.close();
  });

  it('a fault at Step 1 changes nothing and needs no compensation', async () => {
    const { db, tr, audit } = await estateRun();
    const before = snapshot(db);
    initializeSagaSteps(db, SID, tr.runId, 'PB4_PHASE1_HOLD');

    await runEstatePhase1Hold(db, SID, tr.runId, { accountId: 'ACC-ESTATE-001', audit, simulateFaultAtStep: 1 });

    expect(snapshot(db)).toEqual(before);
    expect(listSagaSteps(db, SID, tr.runId)[0].status).toBe('FAILED');
    expect(getRun(db, SID, tr.runId)?.status).toBe('ROLLED_BACK');
    db.close();
  });

  it('the happy path releases both documents after Step 3 and only then completes Step 4', async () => {
    const { db, tr, audit } = await estateRun();
    initializeSagaSteps(db, SID, tr.runId, 'PB4_PHASE1_HOLD');

    await runEstatePhase1Hold(db, SID, tr.runId, { accountId: 'ACC-ESTATE-001', audit });

    const steps = listSagaSteps(db, SID, tr.runId);
    const outbox = listOutboxByRun(db, SID, tr.runId);
    expect(outbox.map((o) => o.status)).toEqual(['RELEASED', 'RELEASED']);
    for (const doc of outbox) {
      expect(doc.released_at! >= steps[2].completed_at!).toBe(true);
      expect(doc.released_at! <= steps[3].completed_at!).toBe(true);
    }
    expect(getRun(db, SID, tr.runId)?.status).toBe('COMPLETED');
    db.close();
  });

  it('the Outbox guard refuses to release while Steps 1–3 are not all SUCCEEDED', async () => {
    const { db, tr } = await estateRun();
    initializeSagaSteps(db, SID, tr.runId, 'PB4_PHASE1_HOLD');
    insertOutboxDraft(db, {
      sessionId: SID,
      outboxId: 'OBX-GUARD-1',
      runId: tr.runId,
      kind: 'FAMILY_NOTICE',
      payload: { title: 'draft' },
      idempotencyKey: `outbox:${tr.runId}:FAMILY_NOTICE`,
      createdAt: new Date().toISOString(),
    });
    for (const stepIndex of [1, 2]) {
      updateSagaStep(db, SID, { runId: tr.runId, stepIndex }, { status: 'SUCCEEDED' });
    }

    expect(() => releaseEstateOutbox(db, SID, tr.runId)).toThrow(/ERR_OUTBOX_GUARD|steps 3 not SUCCEEDED/);
    expect(listOutboxByRun(db, SID, tr.runId).map((o) => o.status)).toEqual(['PENDING']);

    updateSagaStep(db, SID, { runId: tr.runId, stepIndex: 3 }, { status: 'SUCCEEDED' });
    expect(releaseEstateOutbox(db, SID, tr.runId).releasedCount).toBe(1);
    expect(listOutboxByRun(db, SID, tr.runId).map((o) => o.status)).toEqual(['RELEASED']);
    db.close();
  });

  it('initializeSagaSteps is idempotent: a second call keeps the existing plan', async () => {
    const { db, tr } = await estateRun();
    const first = initializeSagaSteps(db, SID, tr.runId, 'PB4_PHASE1_HOLD');
    const second = initializeSagaSteps(db, SID, tr.runId, 'PB4_PHASE2_SETTLE');
    expect(second.map((s) => s.step_id)).toEqual(first.map((s) => s.step_id));
    expect(second.map((s) => s.action_name)).toEqual(first.map((s) => s.action_name));
    db.close();
  });
});
