import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { VisionResult } from '@shared/types';
import { verifyAuditChain } from '@server/db/repositories/audit.repo';
import { listSagaSteps } from '@server/db/repositories/workflow.repo';
import { approve, closeHttp, db, inject, newSession, runDetail } from './helpers';
import {
  analyze,
  analyzeSample,
  auditDetails,
  confirm,
  confirmOk,
  countTasks,
  randomPngBase64,
  taskRow,
} from './vision-helpers';

afterAll(closeHttp);
afterEach(() => {
  vi.restoreAllMocks();
});

const RECONCILE_ACROSS = 'ACROSS (CORE_LEDGER, NAPAS_SWITCH, MERCHANT_ACK)';

function txnState(sessionId: string, txnId: string) {
  return db()
    .prepare('SELECT bank_switch_status, merchant_ack_status FROM transactions_3way WHERE session_id = ? AND txn_id = ?')
    .get(sessionId, txnId) as { bank_switch_status: string; merchant_ack_status: string };
}

describe('O3 — PB2: confirmed bill → RECONCILE TXN → ledger verdict', () => {
  it('fake-bill-edited: RECONCILE task → NOT_FOUND_IN_LEDGER (a 200 result) and the policy says Fake Bill', async () => {
    const sid = newSession('pb2-ocr-fake');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const read = await analyzeSample(sid, runId, 'fake-bill-edited');
    const finqlBefore = countTasks(sid, runId, 'FINQL_QUERY');

    const confirmed = await confirmOk(sid, runId, read.taskId, read.fields);
    expect(confirmed).toMatchObject({
      status: 'CONFIRMED',
      confirmedFields: { target: 'PB2_BILL', txnId: 'TXN-FAKE-999999', claimedAmountVnd: 500_000 },
      confirmedBy: 'staff-cskh_tier1',
      amountMismatch: null,
    });
    expect(confirmed.confirmedAt).toEqual(expect.any(String));
    expect(countTasks(sid, runId, 'FINQL_QUERY')).toBe(finqlBefore + 1);

    const followUp = taskRow(sid, confirmed.followUpTaskId!);
    expect(followUp).toMatchObject({
      task_type: 'FINQL_QUERY',
      status: 'SUCCEEDED',
      compiled_finql: `RECONCILE TXN "TXN-FAKE-999999" ${RECONCILE_ACROSS}`,
    });
    expect(JSON.parse(followUp.result_payload!)).toEqual({ reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: 'TXN-FAKE-999999' });
    expect(JSON.parse(followUp.input_payload!)).toEqual({ actorId: 'staff-cskh_tier1', source: 'OCR_CONFIRMED', visionTaskId: read.taskId });

    const detail = await runDetail(sid, runId);
    const rules = detail.policyEvaluation?.deterministicRules ?? [];
    expect(rules[0]).toContain('không có trong sổ cái');
    expect(rules[0]).toContain('bill giả mạo');
    // The canned 84/100 visual score is shown as a secondary hint only.
    expect(rules.some((r) => r.startsWith('Gợi ý phụ: ảnh bill có điểm bất thường 84/100 (ảnh mẫu)'))).toBe(true);
    expect(detail.policyEvaluation?.warnings).toBeUndefined();
    expect(detail.visionResults?.[0]).toMatchObject({ taskId: read.taskId, status: 'CONFIRMED', followUpTaskId: confirmed.followUpTaskId });
    expect(auditDetails(sid, 'OCR_CONFIRMED_BY_HUMAN')).toEqual([
      expect.objectContaining({ target: 'PB2_BILL', sample_id: 'fake-bill-edited', changed_fields: [], diff: [] }),
    ]);

    const approved = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(approved.status).toBe(200);
    expect(listSagaSteps(db(), sid, runId).map((s) => s.action_name)).toEqual(['CONFIRM_FAKE_BILL_NO_CORE_WRITE', 'AUDIT_AND_CLOSE_TICKET']);
  });

  it('napas-timeout-bill: FOUND + TIMEOUT_68 → policy RETRY_SETTLEMENT; approving settles the merchant', async () => {
    const sid = newSession('pb2-ocr-napas');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const read = await analyzeSample(sid, runId, 'napas-timeout-bill');
    const confirmed = await confirmOk(sid, runId, read.taskId, read.fields);
    expect(confirmed.amountMismatch).toBe(false);

    const followUp = JSON.parse(taskRow(sid, confirmed.followUpTaskId!).result_payload!) as {
      reconciliationStatus: string;
      record: { txn_id: string; bank_switch_status: string; amount_vnd: number };
    };
    expect(followUp.reconciliationStatus).toBe('FOUND');
    expect(followUp.record).toMatchObject({ txn_id: 'TXN-NAPAS-TIMEOUT-881', bank_switch_status: 'TIMEOUT_68', amount_vnd: 320_000 });

    const policy = (await runDetail(sid, runId)).policyEvaluation;
    expect(policy?.allowedToExecute).toBe(true);
    expect(policy?.deterministicRules.join(' ')).toContain('gạch nợ bù 320.000đ cho chủ quán');
    expect(policy?.deterministicRules).toContain('Số tiền trên ảnh bill đã xác nhận (320.000đ) khớp với sổ cái.');
    expect(policy?.warnings).toBeUndefined();

    const approved = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(approved.status).toBe(200);
    expect(txnState(sid, 'TXN-NAPAS-TIMEOUT-881')).toEqual({ bank_switch_status: 'SETTLED', merchant_ack_status: 'CONFIRMED' });
  });

  it('a claimed amount edited to 500.000đ on the NAPAS bill → AMOUNT_MISMATCH warning; the Saga uses the ledger amount', async () => {
    const sid = newSession('pb2-ocr-amount');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const read = await analyzeSample(sid, runId, 'napas-timeout-bill');
    const confirmed = await confirmOk(sid, runId, read.taskId, { ...read.fields, claimedAmountVnd: 500_000 });
    expect(confirmed.amountMismatch).toBe(true);

    expect(auditDetails(sid, 'AMOUNT_MISMATCH')).toEqual([
      {
        txn_id: 'TXN-NAPAS-TIMEOUT-881',
        claimed_amount_vnd: 500_000,
        ledger_amount_vnd: 320_000,
        reconcile_task_id: confirmed.followUpTaskId,
      },
    ]);
    expect(auditDetails(sid, 'OCR_CONFIRMED_BY_HUMAN')[0]).toMatchObject({
      changed_fields: ['claimedAmountVnd'],
      diff: [{ field: 'claimedAmountVnd', before: 320_000, after: 500_000 }],
    });

    const policy = (await runDetail(sid, runId)).policyEvaluation;
    expect(policy?.allowedToExecute).toBe(true); // non-blocking
    expect(policy?.warnings).toEqual([{ code: 'AMOUNT_MISMATCH', message: expect.stringContaining('320.000đ') }]);
    expect(policy?.deterministicRules.join(' ')).toContain('dùng số tiền trong sổ cái 320.000đ');

    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' })).status).toBe(200);
    expect(listSagaSteps(db(), sid, runId)[0].result_json).toMatchObject({ action: 'RETRY_SETTLEMENT', amountVnd: 320_000 });
    expect(verifyAuditChain(db(), sid).valid).toBe(true);
  });

  it('an uploaded bill typed by hand (manual entry) reconciles the typed txn id', async () => {
    const sid = newSession('pb2-ocr-manual');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const res = await analyze(sid, runId, { target: 'PB2_BILL', imageBase64: randomPngBase64(), mimeType: 'image/png' });
    const read = res.body as VisionResult;
    expect(read.ocrMode).toBe('MANUAL_ENTRY');

    const confirmed = await confirmOk(sid, runId, read.taskId, { target: 'PB2_BILL', txnId: 'txn-napas-timeout-881', claimedAmountVnd: null });
    expect(confirmed.confirmedFields).toEqual({ target: 'PB2_BILL', txnId: 'TXN-NAPAS-TIMEOUT-881', claimedAmountVnd: null });
    expect(confirmed.amountMismatch).toBeNull(); // no claimed amount to compare
    expect(auditDetails(sid, 'OCR_CONFIRMED_BY_HUMAN')[0]).toMatchObject({
      ocr_mode: 'MANUAL_ENTRY',
      diff: [{ field: 'txnId', before: '', after: 'TXN-NAPAS-TIMEOUT-881' }],
    });
    expect((await runDetail(sid, runId)).policyEvaluation?.recommendedAction).toContain('gạch nợ bù');
  });
});

describe('O5 — confirm contract (PB2)', () => {
  it('identical fields again → 200 replay without a new audit row or FinQL task; different fields → 409', async () => {
    const sid = newSession('pb2-ocr-replay');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const read = await analyzeSample(sid, runId, 'fake-bill-edited');
    const first = await confirmOk(sid, runId, read.taskId, read.fields);
    const finqlAfterFirst = countTasks(sid, runId, 'FINQL_QUERY');

    const replay = await confirmOk(sid, runId, read.taskId, { ...read.fields, txnId: 'txn-fake-999999' });
    expect(replay).toEqual(first);
    expect(auditDetails(sid, 'OCR_CONFIRMED_BY_HUMAN')).toHaveLength(1);
    expect(countTasks(sid, runId, 'FINQL_QUERY')).toBe(finqlAfterFirst);

    const changed = await confirm(sid, runId, read.taskId, { ...read.fields, claimedAmountVnd: 1 });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('ERR_VISION_ALREADY_CONFIRMED');
  });

  it('wrong target → 400 ERR_VISION_TARGET_MISMATCH; invalid fields → 400 ERR_OCR_INVALID_FIELDS with details', async () => {
    const sid = newSession('pb2-ocr-invalid');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const read = await analyzeSample(sid, runId, 'fake-bill-edited');

    const wrongTarget = await confirm(sid, runId, read.taskId, { target: 'PB4_DEATH_CERT', subjectRef: 'TXN-FAKE-999999', deathDate: '2026-11-18' });
    expect(wrongTarget.status).toBe(400);
    expect(wrongTarget.body.error).toMatchObject({ code: 'ERR_VISION_TARGET_MISMATCH', details: { expected: 'PB2_BILL' } });

    for (const fields of [
      { target: 'PB2_BILL', txnId: 'FAKE-999999', claimedAmountVnd: 500_000 },
      { target: 'PB2_BILL', txnId: 'TXN-FAKE-999999', claimedAmountVnd: -5 },
      { target: 'PB2_BILL', txnId: 'TXN-FAKE-999999', claimedAmountVnd: 500_000, sql: 'DROP TABLE tasks' },
      { target: 'PB2_BILL', txnId: 'TXN-FAKE-999999' },
    ]) {
      const res = await confirm(sid, runId, read.taskId, fields);
      expect(res.status, JSON.stringify(fields)).toBe(400);
      expect(res.body.error.code).toBe('ERR_OCR_INVALID_FIELDS');
      expect(res.body.error.details.issues.length).toBeGreaterThan(0);
    }
    expect((await confirm(sid, runId, read.taskId, undefined)).body.error.code).toBe('ERR_OCR_INVALID_FIELDS');
    // Same flatten() shape as ERR_VALIDATION (the UI reads details.fieldErrors), plus full paths.
    const details = (await confirm(sid, runId, read.taskId, { target: 'PB2_BILL', txnId: 'bad', claimedAmountVnd: 1 })).body.error.details;
    expect(details.fieldErrors.txnId).toEqual([expect.stringContaining('TXN-')]);
    expect(details.issues).toEqual([{ path: 'txnId', message: expect.any(String) }]);
    expect(taskRow(sid, read.taskId).status).toBe('WAITING_HUMAN');
  });

  it('only a VISION_FORENSICS task of this run can be confirmed (404 ERR_VISION_TASK_NOT_FOUND)', async () => {
    const sid = newSession('pb2-ocr-404');
    const a = await inject(sid, 'fake-bill-napas-timeout');
    const b = await inject(sid, 'fake-bill-napas-timeout');
    const readA = await analyzeSample(sid, a.runId, 'fake-bill-edited');

    for (const [runId, taskId] of [
      [a.runId, 'TSK-DOES-NOT-EXIST'],
      [a.runId, a.taskId], // the run's FinQL task
      [b.runId, readA.taskId], // a vision task of another run
    ]) {
      const res = await confirm(sid, runId, taskId, readA.fields);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('ERR_VISION_TASK_NOT_FOUND');
    }
  });

  it('a run executing its Saga cannot take a confirmation (409 ERR_RUN_BUSY)', async () => {
    const sid = newSession('pb2-ocr-busy');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const read = await analyzeSample(sid, runId, 'fake-bill-edited');
    db().prepare("UPDATE runs SET status = 'EXECUTING_SAGA' WHERE session_id = ? AND run_id = ?").run(sid, runId);
    const res = await confirm(sid, runId, read.taskId, read.fields);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_RUN_BUSY');
  });
});
