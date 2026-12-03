import { afterAll, describe, expect, it } from 'vitest';
import { listSagaSteps } from '@server/db/repositories/workflow.repo';
import { accountStatus, approve, closeHttp, countRows, db, http, inject, newSession, runDetail, staff } from './helpers';

afterAll(closeHttp);

function txn(sessionId: string, txnId: string) {
  return db()
    .prepare(
      `SELECT wallet_ledger_status, bank_switch_status, merchant_ack_status
       FROM transactions_3way WHERE session_id = ? AND txn_id = ?`,
    )
    .get(sessionId, txnId) as { wallet_ledger_status: string; bank_switch_status: string; merchant_ack_status: string };
}

const ledgerCount = (sid: string) => countRows('SELECT COUNT(*) AS n FROM ledger_entries WHERE session_id = ?', sid);

describe('H2 — Playbook 2 Saga over HTTP', () => {
  it('Fake Bill (NOT_FOUND_IN_LEDGER): approval writes no ledger entry and logs FAKE_BILL_CONFIRMED', async () => {
    const sid = newSession('pb2-fake');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const ledgerBefore = ledgerCount(sid);

    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(res.status).toBe(200);
    expect(res.body.runStatus).toBe('COMPLETED');

    expect(ledgerCount(sid)).toBe(ledgerBefore);
    expect(countRows('SELECT COUNT(*) AS n FROM executed_idempotency_keys WHERE session_id = ?', sid)).toBe(0);
    const steps = listSagaSteps(db(), sid, runId);
    expect(steps.map((s) => [s.action_name, s.status])).toEqual([
      ['CONFIRM_FAKE_BILL_NO_CORE_WRITE', 'SUCCEEDED'],
      ['AUDIT_AND_CLOSE_TICKET', 'SUCCEEDED'],
    ]);

    const detail = await runDetail(sid, runId);
    const confirmed = detail.auditLogs.find((a) => a.action === 'FAKE_BILL_CONFIRMED');
    expect(confirmed?.detail_json).toMatchObject({ txn_id: 'TXN-FAKE-999999', core_writes: 0 });
    // The warning goes to a shop owner: plain words, no status code.
    expect(String(confirmed?.detail_json.merchant_warning_draft)).toContain('không có trong sổ cái');
    expect(String(confirmed?.detail_json.merchant_warning_draft)).not.toContain('NOT_FOUND_IN_LEDGER');
    expect(detail.ticket.status).toBe('RESOLVED');
  });

  it('NAPAS TIMEOUT_68: retries the settlement once; approving again changes nothing', async () => {
    const sid = newSession('pb2-napas');
    const created = await http()
      .post('/api/tickets')
      .set(staff(sid))
      .send({
        playbook_type: 'PLAYBOOK_2_RECONCILE',
        channel: 'MERCHANT_PORTAL',
        severity: 'P1_MONEY_STUCK',
        subject_ref_id: 'TXN-NAPAS-TIMEOUT-881',
        title: 'Kẹt tiền NAPAS 68',
        description: 'Chủ quán chưa nhận 320.000đ, khách đã bị trừ tiền.',
      });
    expect(created.status).toBe(201);
    const runId = created.body.runId as string;
    expect(txn(sid, 'TXN-NAPAS-TIMEOUT-881')).toEqual({
      wallet_ledger_status: 'DEBITED',
      bank_switch_status: 'TIMEOUT_68',
      merchant_ack_status: 'UNNOTIFIED',
    });
    expect((await runDetail(sid, runId)).policyEvaluation?.recommendedAction).toContain('gạch nợ bù');

    const first = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(first.status).toBe(200);
    expect(first.body.runStatus).toBe('COMPLETED');
    const settled = { wallet_ledger_status: 'DEBITED', bank_switch_status: 'SETTLED', merchant_ack_status: 'CONFIRMED' };
    expect(txn(sid, 'TXN-NAPAS-TIMEOUT-881')).toEqual(settled);
    expect(listSagaSteps(db(), sid, runId)[0].result_json).toMatchObject({ action: 'RETRY_SETTLEMENT', amountVnd: 320_000 });

    const again = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(again.status).toBe(200);
    expect(again.body.deduplicated).toBe(true);
    expect(txn(sid, 'TXN-NAPAS-TIMEOUT-881')).toEqual(settled);
    expect(
      countRows(
        "SELECT COUNT(*) AS n FROM executed_idempotency_keys WHERE session_id = ? AND operation LIKE 'RECONCILE_%'",
        sid,
      ),
    ).toBe(1);
  });
});

describe('H2 — Playbook 3 EMERGENCY_FREEZE over HTTP', () => {
  it('CSKH_TIER1 gets 403; RISK_OPS_TIER2 freezes the flagged mules, never the victim or the VIP', async () => {
    const sid = newSession('pb3-freeze');
    const { runId } = await inject(sid, 'scam-3hop');

    const tier1 = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(tier1.status).toBe(403);
    expect(tier1.body.error).toMatchObject({
      code: 'ERR_ROLE_FORBIDDEN',
      details: { action: 'APPROVE_PB3_EMERGENCY_FREEZE', role: 'CSKH_TIER1' },
    });
    expect(accountStatus(sid, 'ACC-MULE-F1')).toBe('ACTIVE');

    const tier2 = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(tier2.status).toBe(200);
    expect(tier2.body.runStatus).toBe('COMPLETED');
    for (const mule of ['ACC-MULE-F1', 'ACC-MULE-F2A', 'ACC-MULE-F2B']) {
      expect(accountStatus(sid, mule)).toBe('FROZEN_OUTBOUND');
    }
    expect(accountStatus(sid, 'ACC-VICTIM-301')).toBe('ACTIVE');
    expect(accountStatus(sid, 'ACC-VIP-999')).toBe('ACTIVE');

    const steps = listSagaSteps(db(), sid, runId);
    expect(steps.map((s) => [s.action_name, s.status])).toEqual([
      ['EMERGENCY_FREEZE_OUTBOUND', 'SUCCEEDED'],
      ['ISSUE_INCIDENT_REPORT', 'SUCCEEDED'],
    ]);

    const replay = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(replay.body.deduplicated).toBe(true);
    expect(countRows("SELECT COUNT(*) AS n FROM executed_idempotency_keys WHERE session_id = ? AND operation = 'EMERGENCY_FREEZE'", sid)).toBe(1);
  });

  it('a replay is not an RBAC bypass: Tier 1 cannot replay (or read) a Tier 2 freeze, by decision or by key', async () => {
    const sid = newSession('pb3-replay-rbac');
    const { runId } = await inject(sid, 'scam-3hop');
    const key = `approve:${runId}:APPROVED`;
    const first = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED', idempotencyKey: key });
    expect(first.status).toBe(200);

    for (const idempotencyKey of [key, `approve:${runId}:other`]) {
      const replay = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED', idempotencyKey });
      expect(replay.status).toBe(403);
      expect(replay.body.error).toMatchObject({
        code: 'ERR_ROLE_FORBIDDEN',
        details: { action: 'APPROVE_PB3_EMERGENCY_FREEZE', role: 'CSKH_TIER1', reason: 'REPLAY_ROLE_MISMATCH' },
      });
    }
    expect(countRows('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND run_id = ?', sid, runId)).toBe(1);
  });
});
