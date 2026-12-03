import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { SandboxFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { listOutboxByRun } from '@server/db/repositories/outbox.repo';
import { findRetryRun, getHandoffByRun, getRun, getTask, insertTask, listTasks } from '@server/db/repositories/workflow.repo';
import { recoverInterruptedSagas } from '@server/engine/saga-recovery';
import { insertRunningVisionTask } from '@server/engine/vision-store';
import { processTaskById, reclaimExpiredLeases } from '@server/engine/worker';
import { accountStatus, approve, balance, closeHttp, countRows, db, inject, newSession } from './helpers';

afterAll(closeHttp);
afterEach(() => {
  vi.restoreAllMocks();
});

function setRunStatus(sid: string, runId: string, status: string): void {
  db().prepare('UPDATE runs SET status = ? WHERE session_id = ? AND run_id = ?').run(status, sid, runId);
}

function setStep(sid: string, runId: string, stepIndex: number, status: string): void {
  db().prepare('UPDATE saga_steps SET status = ? WHERE session_id = ? AND run_id = ? AND step_index = ?').run(status, sid, runId, stepIndex);
}

function recoveredStrategy(sid: string, runId: string): unknown {
  const row = db()
    .prepare("SELECT detail_json FROM audit_logs WHERE session_id = ? AND run_id = ? AND action = 'SAGA_RECOVERED' ORDER BY rowid DESC LIMIT 1")
    .get(sid, runId) as { detail_json: string } | undefined;
  return row ? (JSON.parse(row.detail_json) as { strategy: string }).strategy : null;
}

describe('Startup recovery of interrupted Sagas (no run is left in EXECUTING_SAGA)', () => {
  it('FINISH: every step SUCCEEDED but the final status was never written (PB2 Fake Bill)', async () => {
    const sid = newSession('recover-finish');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' })).body.runStatus).toBe('COMPLETED');
    setRunStatus(sid, runId, 'EXECUTING_SAGA');

    await recoverInterruptedSagas(db());

    expect(getRun(db(), sid, runId)?.status).toBe('COMPLETED');
    expect(recoveredStrategy(sid, runId)).toBe('FINISH');
  });

  it('RESUME: PB4 Phase 1 stopped after the atomic hold; the replayed hold is not applied twice and the Outbox is released', async () => {
    const sid = newSession('recover-resume');
    const { runId } = await inject(sid, 'estate-phase1-postmortem-fraud');
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' })).body.runStatus).toBe('COMPLETED');
    // Crash right after the adapter committed the hold: Steps 2–4 not recorded, documents not released.
    setRunStatus(sid, runId, 'EXECUTING_SAGA');
    for (const i of [2, 3, 4]) setStep(sid, runId, i, i === 2 ? 'RUNNING' : 'PENDING');
    db().prepare("UPDATE estate_outbox SET status = 'PENDING', released_at = NULL WHERE session_id = ? AND run_id = ?").run(sid, runId);
    const hold = vi.spyOn(SandboxFintechAdapter.prototype, 'freezeEstateHoldAndSuspendAutoDebits');

    await recoverInterruptedSagas(db());

    expect(recoveredStrategy(sid, runId)).toBe('RESUME');
    expect(getRun(db(), sid, runId)?.status).toBe('COMPLETED');
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('FROZEN_ESTATE_HOLD');
    expect(hold).toHaveBeenCalledTimes(1); // same idempotency key: replayed from executed_idempotency_keys
    const outbox = listOutboxByRun(db(), sid, runId);
    expect(outbox).toHaveLength(2);
    expect(outbox.every((o) => o.status === 'RELEASED')).toBe(true);
  });

  it('COMPENSATE: PB1 stopped after a failed step; Steps 1–2 are undone and a retry run is opened', async () => {
    const sid = newSession('recover-compensate');
    const { runId } = await inject(sid, 'duplicate-clean');
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' })).body.runStatus).toBe('WAITING_CUSTOMER');
    // Crash while Step 3 was failing: no Handoff yet.
    db().prepare('DELETE FROM customer_handoffs WHERE session_id = ? AND run_id = ?').run(sid, runId);
    setRunStatus(sid, runId, 'EXECUTING_SAGA');
    setStep(sid, runId, 3, 'FAILED');
    setStep(sid, runId, 4, 'PENDING');

    await recoverInterruptedSagas(db());

    expect(recoveredStrategy(sid, runId)).toBe('COMPENSATE');
    expect(getRun(db(), sid, runId)?.status).toBe('ROLLED_BACK');
    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(2_450_000);
    expect(accountStatus(sid, 'ACC-OLD-A')).toBe('ACTIVE');
    expect(findRetryRun(db(), sid, runId)?.status).toBe('WAITING_HUMAN');
  });

  it('WAITING_CUSTOMER behind a locked Handoff (compensation interrupted) is rolled back', async () => {
    const sid = newSession('recover-locked');
    const { runId } = await inject(sid, 'duplicate-clean');
    await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    db().prepare("UPDATE customer_handoffs SET status = 'LOCKED_FRAUD' WHERE session_id = ? AND run_id = ?").run(sid, runId);

    await recoverInterruptedSagas(db());

    expect(getRun(db(), sid, runId)?.status).toBe('ROLLED_BACK');
    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(2_450_000);
  });

  it('WAITING_CUSTOMER with a VERIFIED Handoff (crash during Steps 5–7) finishes the customer phase', async () => {
    const sid = newSession('recover-verified');
    const { runId } = await inject(sid, 'duplicate-clean');
    await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    db()
      .prepare("UPDATE customer_handoffs SET status = 'VERIFIED', new_phone_input = '0977000555' WHERE session_id = ? AND run_id = ?")
      .run(sid, runId);

    await recoverInterruptedSagas(db());

    expect(getRun(db(), sid, runId)?.status).toBe('COMPLETED');
    expect(accountStatus(sid, 'ACC-OLD-A')).toBe('CLOSED_CONSOLIDATED');
    expect(getHandoffByRun(db(), sid, runId)?.status).toBe('VERIFIED');
  });
});

describe('Leases: interrupted OCR and a reclaimed FinQL task', () => {
  it('an OCR task whose request died is dead-lettered with ERR_VISION_INTERRUPTED, never re-queued', async () => {
    const sid = newSession('lease-vision');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const run = getRun(db(), sid, runId)!;
    insertRunningVisionTask(db(), {
      sessionId: sid,
      taskId: 'TSK-VIS-ZOMBIE',
      runId,
      ticketId: run.ticket_id,
      role: 'CSKH_TIER1',
      actorId: 'staff-cskh_tier1',
      target: 'PB2_BILL',
      sampleId: 'fake-bill-edited',
      image: { sha256: 'x', bytes: 1, mimeType: 'image/png' },
      sensitivity: 'PUBLIC_OPS',
      startedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    });

    reclaimExpiredLeases(db());

    expect(getTask(db(), sid, 'TSK-VIS-ZOMBIE')).toMatchObject({ status: 'DEAD_LETTERED', error_code: 'ERR_VISION_INTERRUPTED', lease_owner: null });
  });

  it('a FinQL task whose lease was taken over mid-run does not commit its result or audit row twice', async () => {
    const sid = newSession('lease-finql');
    const { runId } = await inject(sid, 'duplicate-clean');
    const run = getRun(db(), sid, runId)!;
    insertTask(db(), {
      sessionId: sid,
      taskId: 'TSK-LEASE-1',
      runId,
      ticketId: run.ticket_id,
      taskType: 'FINQL_QUERY',
      status: 'QUEUED',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: 'test:lease-1',
      compiledFinql: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001")',
      createdAt: new Date().toISOString(),
    });
    const original = SandboxFintechAdapter.prototype.findIdentityCluster;
    vi.spyOn(SandboxFintechAdapter.prototype, 'findIdentityCluster').mockImplementation(async function (this: SandboxFintechAdapter, query) {
      // Another worker reclaimed the expired lease while this one was still reading.
      db().prepare("UPDATE tasks SET lease_owner = 'worker-02' WHERE task_id = 'TSK-LEASE-1'").run();
      return original.call(this, query);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await processTaskById(db(), sid, 'TSK-LEASE-1', 'worker-01');

    expect(getTask(db(), sid, 'TSK-LEASE-1')).toMatchObject({ status: 'RUNNING', lease_owner: 'worker-02', result_payload: null });
    expect(countRows("SELECT COUNT(*) AS n FROM audit_logs WHERE task_id = 'TSK-LEASE-1' AND action = 'FINQL_EXECUTED'")).toBe(0);
    expect(listTasks(db(), sid, { runId }).filter((t) => t.task_id === 'TSK-LEASE-1')).toHaveLength(1);
  });
});
