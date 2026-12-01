import { afterAll, describe, expect, it } from 'vitest';
import { listOutboxByRun } from '@server/db/repositories/outbox.repo';
import { listSagaSteps } from '@server/db/repositories/workflow.repo';
import {
  NOTARIZED_SAMPLE,
  accountStatus,
  approve,
  balance,
  closeHttp,
  confirmEstateEvidence,
  countRows,
  db,
  inject,
  newSession,
  runDetail,
} from './helpers';

afterAll(closeHttp);

function obligationStatuses(sessionId: string): Record<string, string> {
  const rows = db()
    .prepare('SELECT obligation_id, status FROM estate_obligations WHERE session_id = ? ORDER BY obligation_id')
    .all(sessionId) as Array<{ obligation_id: string; status: string }>;
  return Object.fromEntries(rows.map((r) => [r.obligation_id, r.status]));
}

describe('H4 — Playbook 4 Phase 1: reversible hold + Transactional Outbox', () => {
  it('Tier 1 approval holds the estate; the Outbox is RELEASED only after Steps 1–3 SUCCEEDED', async () => {
    const sid = newSession('pb4-p1');
    const { runId } = await inject(sid, 'estate-phase1-postmortem-fraud');
    expect(listOutboxByRun(db(), sid, runId)).toHaveLength(0); // nothing before a human approves

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(res.status).toBe(200);
    expect(res.body.runStatus).toBe('COMPLETED');

    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('FROZEN_ESTATE_HOLD');
    expect(obligationStatuses(sid)).toEqual({
      'OBL-EST-001': 'SUSPENDED_ESTATE', // Group 1 partner loan: collection held
      'OBL-EST-002': 'SUSPENDED_ESTATE', // Group 2 auto-debit
      'OBL-EST-003': 'SUSPENDED_ESTATE', // Group 3 subscription
      'OBL-EST-004': 'SUSPENDED_ESTATE',
      'OBL-EST-005': 'HELD_FOR_DISPUTE', // Group 4 dispute
    });

    const steps = listSagaSteps(db(), sid, runId);
    expect(steps.map((s) => [s.action_name, s.status])).toEqual([
      ['FREEZE_ESTATE_HOLD', 'SUCCEEDED'],
      ['SUSPEND_AUTO_DEBITS_GROUP_2_3', 'SUCCEEDED'],
      ['HOLD_LOANS_AND_DISPUTES_GROUP_1_4', 'SUCCEEDED'],
      ['RELEASE_ESTATE_OUTBOX', 'SUCCEEDED'],
    ]);
    const outbox = listOutboxByRun(db(), sid, runId);
    expect(outbox.map((o) => [o.kind, o.status])).toEqual([
      ['BALANCE_CONFIRMATION', 'RELEASED'],
      ['FAMILY_NOTICE', 'RELEASED'],
    ]);
    const step3DoneAt = steps[2].completed_at!;
    for (const doc of outbox) {
      expect(doc.created_at <= step3DoneAt).toBe(true); // drafted with Step 3
      expect(doc.released_at! >= step3DoneAt).toBe(true); // released after Step 3 SUCCEEDED
    }
    expect(outbox[0].payload_json).toMatchObject({ walletBalanceVnd: 18_500_000, savingsBalanceVnd: 30_000_000 });
    expect(outbox[1].payload_json.greeting).toBe('Kính gửi Quý gia đình,');

    const detail = await runDetail(sid, runId);
    expect(detail.outbox?.every((o) => o.status === 'RELEASED')).toBe(true);
    expect(detail.ticket.status).toBe('WAITING_CUSTOMER'); // the family brings the notarized agreement next
  });
});

describe('H4 — Playbook 4 Phase 2: HTKH Tier 1 trình → Hội sở Tier 2 ký duyệt', () => {
  it('enforces role gates and maker-checker, then settles within the estate (Điều 615) exactly once', async () => {
    const sid = newSession('pb4-p2');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');

    // Without human-confirmed OCR evidence the run is still a Phase 1 case.
    const early = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('ERR_OCR_NOT_CONFIRMED');

    confirmEstateEvidence(sid, runId, NOTARIZED_SAMPLE);
    const policy = (await runDetail(sid, runId)).policyEvaluation;
    expect(policy?.allowedToExecute).toBe(true);
    expect(policy?.deterministicRules.join(' ')).toContain('niêm yết 18 ngày');

    const signFirst = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(signFirst.status).toBe(409);
    expect(signFirst.body.error.code).toBe('ERR_MAKER_CHECKER');

    const tier1Signs = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(tier1Signs.status).toBe(403);
    expect(tier1Signs.body.error.details.action).toBe('SIGN_PB4_PHASE2_PAYOUT');

    const tier2Submits = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(tier2Submits.status).toBe(403);
    expect(tier2Submits.body.error.details.action).toBe('SUBMIT_TO_HQ_LEGAL');

    const submitted = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(submitted.status).toBe(200);
    expect(submitted.body.runStatus).toBe('WAITING_HUMAN');
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('ACTIVE'); // submitting moves no money

    const signed = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(signed.status).toBe(200);
    expect(signed.body.runStatus).toBe('COMPLETED');

    // 48.500.000đ estate − 12.000.000đ authorized loan − 250.000đ dispute hold = 36.250.000đ net.
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('CLOSED_ESTATE_SETTLED');
    expect(balance(sid, 'ACC-ESTATE-001')).toEqual({ available_vnd: 0, hold_vnd: 250_000 });
    expect(obligationStatuses(sid)).toEqual({
      'OBL-EST-001': 'DEDUCTED',
      'OBL-EST-002': 'CANCELLED',
      'OBL-EST-003': 'CANCELLED',
      'OBL-EST-004': 'CANCELLED',
      'OBL-EST-005': 'HELD_FOR_DISPUTE',
    });
    expect(
      countRows("SELECT COUNT(*) AS n FROM bank_tokens WHERE session_id = ? AND token_id = 'BTK-ESTATE-1' AND status = 'REVOKED'", sid),
    ).toBe(1);

    const steps = listSagaSteps(db(), sid, runId);
    expect(steps.map((s) => s.status)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
    expect(steps[3].result_json).toMatchObject({ netPayoutVnd: 36_250_000, holdVnd: 250_000 });

    const [notice] = listOutboxByRun(db(), sid, runId);
    expect(notice).toMatchObject({ kind: 'SETTLEMENT_NOTICE', status: 'RELEASED' });
    expect(notice.payload_json).toMatchObject({ deductedDebtVnd: 12_000_000, holdVnd: 250_000, netPayoutVnd: 36_250_000 });
    expect(notice.payload_json.heirs).toEqual([
      { fullName: 'Võ Thị Lan', sharePercent: 60, payoutVnd: 21_750_000 },
      { fullName: 'Võ Minh Khôi', sharePercent: 40, payoutVnd: 14_500_000 },
    ]);
    expect(JSON.stringify(notice.payload_json)).not.toContain('079165001201'); // no heir CCCD in the notice

    const approvals = (await runDetail(sid, runId)).approvals;
    expect(approvals.map((a) => [a.decision, a.approver_role])).toEqual([
      ['SUBMIT_TO_HQ_LEGAL', 'CSKH_TIER1'],
      ['APPROVED', 'RISK_OPS_TIER2'],
    ]);
    expect(approvals[0].approver_id).not.toBe(approvals[1].approver_id);

    // Running it again changes no balance.
    const ledgerAfter = countRows('SELECT COUNT(*) AS n FROM ledger_entries WHERE session_id = ?', sid);
    const replay = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(replay.body.deduplicated).toBe(true);
    expect(balance(sid, 'ACC-ESTATE-001')).toEqual({ available_vnd: 0, hold_vnd: 250_000 });
    expect(countRows('SELECT COUNT(*) AS n FROM ledger_entries WHERE session_id = ?', sid)).toBe(ledgerAfter);
  });

  it('blocks ERR_LEGAL_NOTICE_UNDER_15D when the agreement is notarized < 15 days after the notice', async () => {
    const sid = newSession('pb4-short');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    confirmEstateEvidence(sid, runId, { ...NOTARIZED_SAMPLE, notarizedDate: '2026-11-27' }); // 8 days

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_POLICY_BLOCKED');
    expect(res.body.error.details.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D']);
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('ACTIVE');
    expect(countRows('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ?', sid)).toBe(0);
  });

  it('SUBMIT_TO_HQ_LEGAL does not apply outside Playbook 4', async () => {
    const sid = newSession('pb4-na');
    const { runId } = await inject(sid, 'duplicate-clean');
    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_DECISION_NOT_APPLICABLE');
  });
});
