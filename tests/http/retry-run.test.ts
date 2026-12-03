import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { SandboxFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { findRetryRun, getRun, getTicket } from '@server/db/repositories/workflow.repo';
import { openRetryRunInTx } from '@server/engine/retry-service';
import {
  approve,
  balance,
  closeHttp,
  confirmEstateEvidence,
  countRows,
  db,
  http,
  inject,
  newSession,
  NOTARIZED_SAMPLE,
  runDetail,
  staff,
} from './helpers';

afterAll(closeHttp);
afterEach(() => {
  vi.restoreAllMocks();
});

function retriesOf(sessionId: string, runId: string): number {
  return countRows('SELECT COUNT(*) AS n FROM runs WHERE session_id = ? AND retry_of_run_id = ?', sessionId, runId);
}

describe('A rolled-back run opens a retry run for its ticket (no dead end)', () => {
  it('saga-rollback-fault: ROLLED_BACK, one retry run waiting for a human, balances restored, then the retry succeeds', async () => {
    const sid = newSession('retry-pb1');
    const { runId, ticketId } = await inject(sid, 'saga-rollback-fault');

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(res.body.runStatus).toBe('ROLLED_BACK');
    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(2_450_000);
    expect(balance(sid, 'ACC-NEW-B').available_vnd).toBe(150_000);

    const old = await runDetail(sid, runId);
    expect(old.run.status).toBe('ROLLED_BACK');
    expect(old.retryRun).toMatchObject({ status: 'WAITING_HUMAN', playbook_type: 'PLAYBOOK_1_CONSOLIDATION' });
    expect(retriesOf(sid, runId)).toBe(1);
    expect(old.auditLogs.map((a) => a.action)).toEqual(expect.arrayContaining(['SAGA_ROLLED_BACK', 'RUN_RETRY_OPENED']));

    const retryId = old.retryRun!.run_id;
    const retry = await runDetail(sid, retryId);
    expect(retry.run).toMatchObject({ retry_of_run_id: runId, parent_run_id: null, trigger_source: old.run.trigger_source });
    expect(retry.policyEvaluation?.allowedToExecute).toBe(true);
    expect(getTicket(db(), sid, ticketId)?.status).toBe('WAITING_HUMAN');

    // The demo fault is shown once: the retry runs the whole Saga and waits for the customer.
    const again = await approve(sid, retryId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(again.status).toBe(200);
    expect(again.body.runStatus).toBe('WAITING_CUSTOMER');
    expect(again.body.demoHandoffToken).toEqual(expect.any(String));
  });

  it('the ticket list points at the retry (latest top-level run)', async () => {
    const sid = newSession('retry-list');
    const { runId, ticketId } = await inject(sid, 'saga-rollback-fault');
    await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    const retryId = findRetryRun(db(), sid, runId)!.run_id;

    const list = await http().get('/api/tickets').set(staff(sid));
    expect(list.body.tickets.find((t: { ticket_id: string }) => t.ticket_id === ticketId).latest_run_id).toBe(retryId);
  });

  it('is idempotent: one retry per rolled-back run', async () => {
    const sid = newSession('retry-once');
    const { runId } = await inject(sid, 'saga-rollback-fault');
    await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    const first = findRetryRun(db(), sid, runId)!.run_id;

    const second = db().transaction(() => openRetryRunInTx(db(), sid, getRun(db(), sid, runId)!))();
    expect(second).toMatchObject({ retryRunId: first, created: false, evidenceTaskId: null });
    expect(retriesOf(sid, runId)).toBe(1);
  });

  it('PB4 Phase 2 settlement failure: the retry carries the confirmed notarized agreement and still needs maker-checker', async () => {
    const sid = newSession('retry-pb4p2');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    const visionTaskId = confirmEstateEvidence(sid, runId, NOTARIZED_SAMPLE);
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' })).status).toBe(200);

    vi.spyOn(SandboxFintechAdapter.prototype, 'settleEstateAndSoftClose').mockRejectedValueOnce(new Error('ERR_CORE_TIMEOUT'));
    const signed = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(signed.body.runStatus).toBe('ROLLED_BACK');

    const retryId = findRetryRun(db(), sid, runId)!.run_id;
    const retry = await runDetail(sid, retryId);
    expect(retry.run.status).toBe('WAITING_HUMAN');
    // Phase 2 policy straight away: the agreement confirmed on the first attempt was carried over.
    expect(retry.policyEvaluation?.allowedToExecute).toBe(true);
    expect(retry.tasks.some((t) => t.task_type === 'VISION_FORENSICS' && t.status === 'SUCCEEDED')).toBe(true);
    expect(retry.auditLogs.find((a) => a.action === 'OCR_EVIDENCE_CARRIED_OVER')?.detail_json).toMatchObject({
      vision_task_ids: [visionTaskId],
    });
    // Approvals are per run: the retry needs its own Tier 1 submission before the Tier 2 signature.
    expect((await approve(sid, retryId, 'RISK_OPS_TIER2', { decision: 'APPROVED' })).body.error.code).toBe('ERR_MAKER_CHECKER');
    expect((await approve(sid, retryId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' })).status).toBe(200);
    const settled = await approve(sid, retryId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(settled.body.runStatus).toBe('COMPLETED');
  });
});
