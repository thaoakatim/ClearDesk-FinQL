import { afterAll, describe, expect, it } from 'vitest';
import { listSagaSteps } from '@server/db/repositories/workflow.repo';
import {
  accountStatus,
  approve,
  balance,
  closeHttp,
  countRows,
  db,
  http,
  inject,
  newSession,
  runDetail,
  staff,
} from './helpers';

afterAll(closeHttp);

describe('H1 — POST /api/runs/:runId/approve, Playbook 1 over HTTP', () => {
  it('double-click (two keys, concurrent) runs exactly one Saga; the second answer is deduplicated', async () => {
    const sid = newSession('pb1-double');
    const { runId } = await inject(sid, 'duplicate-clean');

    // The current UI sends a new Date.now() key per click; (run_id, decision) still dedupes.
    const [a, b] = await Promise.all([
      approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED', idempotencyKey: `approve:${runId}:1` }),
      approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED', idempotencyKey: `approve:${runId}:2` }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.body.deduplicated, b.body.deduplicated].filter(Boolean)).toHaveLength(1);
    expect(a.body.approvalId).toBe(b.body.approvalId);

    const replay = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED', idempotencyKey: `approve:${runId}:3` });
    expect(replay.status).toBe(200);
    expect(replay.body).toMatchObject({ deduplicated: true, approvalId: a.body.approvalId, runStatus: 'WAITING_CUSTOMER' });
    expect(replay.body.demoHandoffToken).toEqual(expect.any(String));

    expect(countRows('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND run_id = ?', sid, runId)).toBe(1);
    expect(listSagaSteps(db(), sid, runId)).toHaveLength(7);
    // One transfer = one DEBIT + one CREDIT ledger entry.
    expect(
      countRows(
        "SELECT COUNT(*) AS n FROM ledger_entries WHERE session_id = ? AND ref_idempotency_key LIKE ?",
        sid,
        `pb1:${runId}:step2:%`,
      ),
    ).toBe(2);
    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(0);
    expect(balance(sid, 'ACC-NEW-B').available_vnd).toBe(2_600_000);
    expect(accountStatus(sid, 'ACC-NEW-B')).toBe('PENDING_PHONE_BINDING');
  });

  it('duplicate-paylater-blocker → 409 ERR_POLICY_BLOCKED and nothing is executed', async () => {
    const sid = newSession('pb1-paylater');
    const { runId } = await inject(sid, 'duplicate-paylater-blocker');

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_POLICY_BLOCKED');
    expect(res.body.error.details.tier).toBe('HARD_BLOCKER');
    expect(res.body.error.details.blockers.join(' ')).toContain('Ví Trả Sau');

    expect(countRows('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ?', sid)).toBe(0);
    expect(listSagaSteps(db(), sid, runId)).toHaveLength(0);
    expect(balance(sid, 'ACC-PAYLATER-A').available_vnd).toBe(500_000);
  });

  it('saga-rollback-fault over HTTP → ROLLED_BACK, ACC-OLD-A back to 2.450.000đ, ACC-NEW-B back to 150.000đ', async () => {
    const sid = newSession('pb1-fault');
    const { runId } = await inject(sid, 'saga-rollback-fault');

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(res.status).toBe(200);
    expect(res.body.runStatus).toBe('ROLLED_BACK');
    expect(res.body.demoHandoffToken).toBeUndefined();

    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(2_450_000);
    expect(balance(sid, 'ACC-NEW-B').available_vnd).toBe(150_000);
    expect(accountStatus(sid, 'ACC-OLD-A')).toBe('ACTIVE');

    const steps = listSagaSteps(db(), sid, runId);
    expect(steps.map((s) => [s.step_index, s.status])).toEqual([
      [1, 'COMPENSATED'],
      [2, 'COMPENSATED'],
      [3, 'FAILED'],
      [4, 'PENDING'],
      [5, 'PENDING'],
      [6, 'PENDING'],
      [7, 'PENDING'],
    ]);
    expect(steps[2].error_code).toBe('ERR_BANK_TOKEN_REVOKE_TIMEOUT');
    const detail = await runDetail(sid, runId);
    expect(detail.auditLogs.some((a) => a.action === 'SAGA_ROLLED_BACK')).toBe(true);

    // A rolled-back run takes no further decisions.
    const after = await approve(sid, runId, 'CSKH_TIER1', { decision: 'REJECTED' });
    expect(after.status).toBe(409);
    expect(after.body.error.code).toBe('ERR_RUN_NOT_APPROVABLE');
  });

  it('consolidates a customer other than CIF-1001 using the wallets of its own identity cluster', async () => {
    const sid = newSession('pb1-other');
    const created = await http()
      .post('/api/tickets')
      .set(staff(sid))
      .send({
        playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
        channel: 'HOTLINE',
        severity: 'P1_CONSOLIDATION',
        subject_ref_id: 'CIF-3001',
        title: 'Gộp ví SIM thu hồi',
        description: 'Khách CIF-3001 yêu cầu gộp ví cũ dùng SIM đã thu hồi vào ví chính.',
      });
    expect(created.status).toBe(201);
    const runId = created.body.runId as string;

    // The FinQL result moves the ticket run from INVESTIGATING to WAITING_HUMAN.
    const before = await runDetail(sid, runId);
    expect(before.run.status).toBe('WAITING_HUMAN');
    // The policy names the two wallets of this customer's own cluster in the sentence that describes the transfer.
    const transferRule = before.policyEvaluation?.deterministicRules.find((rule) => rule.startsWith('Chuyển'));
    expect(transferRule).toContain('ACC-RECYCLED-3RD');
    expect(transferRule).toContain('ACC-VICTIM-301');

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(res.status).toBe(200);
    expect(res.body.runStatus).toBe('WAITING_CUSTOMER');

    expect(balance(sid, 'ACC-RECYCLED-3RD').available_vnd).toBe(0);
    expect(balance(sid, 'ACC-VICTIM-301').available_vnd).toBe(1_550_000);
    // CIF-1001 wallets are untouched.
    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(2_450_000);
    expect(balance(sid, 'ACC-NEW-B').available_vnd).toBe(150_000);

    const handoff = (await runDetail(sid, runId)).customerHandoff;
    expect(handoff).toMatchObject({
      master_cif_id: 'CIF-3001',
      source_account_id: 'ACC-RECYCLED-3RD',
      target_account_id: 'ACC-VICTIM-301',
    });
  });

  it('refuses an idempotency key reused for another decision, and runs of another session', async () => {
    const sid = newSession('pb1-keys');
    const { runId } = await inject(sid, 'duplicate-clean');
    const key = `approve:${runId}:shared`;
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED', idempotencyKey: key })).status).toBe(200);

    const reused = await approve(sid, runId, 'CSKH_TIER1', { decision: 'REJECTED', idempotencyKey: key });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('ERR_IDEMPOTENCY_KEY_REUSED');

    const other = newSession('pb1-intruder');
    const foreign = await approve(other, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('ERR_RUN_NOT_FOUND');
  });

  it('REJECTED records the decision, runs no Saga and closes the run', async () => {
    const sid = newSession('pb1-reject');
    const { runId } = await inject(sid, 'duplicate-clean');

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'REJECTED', note: 'Khách hủy yêu cầu' });
    expect(res.status).toBe(200);
    expect(res.body.runStatus).toBe('COMPLETED');
    expect(listSagaSteps(db(), sid, runId)).toHaveLength(0);
    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(2_450_000);

    const detail = await runDetail(sid, runId);
    expect(detail.approvals.map((a) => a.decision)).toEqual(['REJECTED']);
    expect(detail.ticket.status).toBe('RESOLVED');
    // The free-text note stays on the approval row, not in the Tier-1-readable audit feed.
    expect(JSON.stringify(detail.auditLogs)).not.toContain('Khách hủy yêu cầu');
  });
});
