import { describe, expect, it } from 'vitest';
import type {
  Approval,
  AuditLog,
  PolicyEvaluationResult,
  Run,
  RunDetailResponse,
  RunStatus,
  SagaStep,
  Task,
  Transaction3WayRecord,
  Transaction3WayResult,
  VisionResult,
  VisionStatus,
} from '../src/shared/types';
import { evaluatePolicy } from '@server/engine/policy-engine';
// Client unit tests (design.md: `tests/client-*.test.ts`) test pure client modules on purpose, so the
// server/test import restriction is lifted. Relative path because the server/test tsconfig has no `@client/*`.
// eslint-disable-next-line no-restricted-imports
import {
  billOcrState,
  chainLinkage,
  hasPendingBillOcr,
  hasReconcileEvidence,
  lastAuditRows,
  reconcileCaseOf,
  resolveApprovalAction,
  resolveOutcome,
  type ApprovalOptionLike,
} from '../src/client/components/wizard/steps/pb2/pb2-logic';

function run(status: RunStatus): Run {
  return {
    run_id: 'RUN-1',
    session_id: 's',
    ticket_id: 'T-1',
    playbook_type: 'PLAYBOOK_2_RECONCILE',
    trigger_source: 'TEST',
    initiated_role: 'CSKH_TIER1',
    status,
    parent_run_id: null,
    retry_of_run_id: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function vision(taskId: string, status: VisionStatus, createdAt: string): VisionResult {
  return { runId: 'RUN-1', taskId, target: 'PB2_BILL', status, createdAt } as VisionResult;
}

function reconcileTask(payload: Transaction3WayResult): Task {
  return {
    task_id: 'TASK-1',
    run_id: 'RUN-1',
    task_type: 'FINQL_QUERY',
    status: 'SUCCEEDED',
    result_payload: payload as unknown as Record<string, unknown>,
  } as Task;
}

function record(over: Partial<Transaction3WayRecord>): Transaction3WayResult {
  return {
    reconciliationStatus: 'FOUND',
    record: {
      txn_id: 'TXN-1',
      amount_vnd: 250000,
      wallet_ledger_status: 'DEBITED',
      bank_switch_status: 'TIMEOUT_68',
      merchant_ack_status: 'UNNOTIFIED',
      ...over,
    } as Transaction3WayRecord,
  };
}

function detail(over: Partial<RunDetailResponse> & { status?: RunStatus } = {}): RunDetailResponse {
  const { status = 'WAITING_HUMAN', ...rest } = over;
  return {
    run: run(status),
    tasks: [],
    sagaSteps: [],
    approvals: [],
    auditLogs: [],
    visionResults: [],
    policyEvaluation: null,
    ...rest,
  } as unknown as RunDetailResponse;
}

function approval(decision: Approval['decision']): Approval {
  return { approval_id: 'APR-1', decision } as Approval;
}

function step(over: Partial<SagaStep>): SagaStep {
  return { step_id: 'ST-1', step_index: 1, status: 'SUCCEEDED', result_json: null, error_code: null, idempotency_key: 'pb2:RUN-1:step1', ...over } as SagaStep;
}

function audit(id: string, action: string, prev: string, hash: string, at: string, detailJson: Record<string, unknown> = {}): AuditLog {
  return { audit_id: id, action, prev_hash: prev, entry_hash: hash, created_at: at, detail_json: detailJson, actor_id: 'x' } as AuditLog;
}

const approveOption = (over: Partial<ApprovalOptionLike> = {}): ApprovalOptionLike => ({ decision: 'APPROVED', lock: null, done: null, ...over });

describe('PB2 step 1: bill OCR state', () => {
  it('has no state without results, and follows the newest result', () => {
    expect(billOcrState(detail())).toBe('NONE');
    expect(billOcrState(detail({ visionResults: [vision('a', 'CONFIRMED', '2026-01-01T00:00:01Z')] }))).toBe('CONFIRMED');
    expect(
      billOcrState(detail({ visionResults: [vision('a', 'CONFIRMED', '2026-01-01T00:00:01Z'), vision('b', 'PENDING_CONFIRMATION', '2026-01-01T00:00:02Z')] })),
    ).toBe('PENDING');
    expect(
      billOcrState(detail({ visionResults: [vision('a', 'PENDING_CONFIRMATION', '2026-01-01T00:00:01Z'), vision('b', 'CONFIRMED', '2026-01-01T00:00:02Z')] })),
    ).toBe('CONFIRMED');
  });

  it('flags any pending result for the exit guard', () => {
    expect(hasPendingBillOcr(detail())).toBe(false);
    expect(hasPendingBillOcr(detail({ visionResults: [vision('a', 'PENDING_CONFIRMATION', '2026-01-01T00:00:01Z')] }))).toBe(true);
  });

  it('allows skipping OCR only when a RECONCILE TXN result exists', () => {
    expect(hasReconcileEvidence(detail())).toBe(false);
    expect(hasReconcileEvidence(detail({ tasks: [reconcileTask({ reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: 'TXN-X' })] }))).toBe(true);
  });
});

describe('PB2 step 2: case and approval action', () => {
  it('derives the case from the ledger result', () => {
    expect(reconcileCaseOf({ reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: 'TXN-X' }, null)).toBe('FAKE_BILL');
    expect(reconcileCaseOf(record({}), null)).toBe('RETRY_SETTLEMENT');
    expect(reconcileCaseOf(record({ bank_switch_status: 'FAILED' }), null)).toBe('REFUND');
    expect(reconcileCaseOf(record({ wallet_ledger_status: 'REFUNDED', bank_switch_status: 'FAILED' }), null)).toBe('ALREADY_RECONCILED');
    expect(reconcileCaseOf(record({ bank_switch_status: 'SETTLED' }), null)).toBe('ALREADY_RECONCILED');
    expect(reconcileCaseOf(null, null)).toBe('UNKNOWN');
  });

  it('falls back to the policy rules without a ledger result', () => {
    const policy = (rule: string): PolicyEvaluationResult =>
      ({ tier: 'HUMAN_APPROVAL_REQUIRED', allowedToExecute: true, blockers: [], deterministicRules: [rule], recommendedAction: '' });
    // The wording of the server's rules (policy-engine.ts), which is all the case is read from without a ledger result.
    expect(reconcileCaseOf(null, policy('Mã giao dịch TXN-X không có trong sổ cái nên chắc chắn đây là bill giả mạo.'))).toBe('FAKE_BILL');
    expect(
      reconcileCaseOf(null, policy('Việc sẽ làm khi ký duyệt: gạch nợ bù 320.000đ cho chủ quán, vì ngân hàng chưa phản hồi.')),
    ).toBe('RETRY_SETTLEMENT');
    expect(
      reconcileCaseOf(null, policy('Việc sẽ làm khi ký duyệt: hoàn 320.000đ về ví khách, vì ngân hàng (NAPAS) báo giao dịch không thành công.')),
    ).toBe('REFUND');
    // A transaction that is already settled mentions the refund too, but not as an action with an amount.
    expect(
      reconcileCaseOf(
        null,
        { ...policy('Giao dịch TXN-X: tiền đã được hoàn về ví khách, ngân hàng (NAPAS) báo giao dịch không thành công.'), tier: 'HARD_BLOCKER', allowedToExecute: false },
      ),
    ).toBe('ALREADY_RECONCILED');
  });

  it('reads the case of every real PB2 policy result from its wording alone (no ledger result)', () => {
    const ledgerRecord = {
      session_id: 'sess',
      txn_id: 'TXN-NAPAS-TIMEOUT-881',
      partner_ref_id: 'PARTNER-881',
      account_id: 'ACC-VICTIM-301',
      merchant_id: 'MRC-PHO-24',
      amount_vnd: 320000,
      wallet_ledger_status: 'DEBITED',
      bank_switch_status: 'TIMEOUT_68',
      merchant_ack_status: 'UNNOTIFIED',
      error_code: null,
      created_at: '2026-12-01T00:00:00.000Z',
    };
    const policyOf = (raw: Record<string, unknown>): PolicyEvaluationResult => evaluatePolicy('PLAYBOOK_2_RECONCILE', raw);
    const found = (over: Record<string, unknown>) => ({ reconciliationStatus: 'FOUND', record: { ...ledgerRecord, ...over } });

    expect(reconcileCaseOf(null, policyOf({ reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: 'TXN-FAKE-999999' }))).toBe('FAKE_BILL');
    expect(reconcileCaseOf(null, policyOf(found({})))).toBe('RETRY_SETTLEMENT');
    expect(reconcileCaseOf(null, policyOf(found({ bank_switch_status: 'FAILED' })))).toBe('REFUND');
    expect(reconcileCaseOf(null, policyOf(found({ wallet_ledger_status: 'REFUNDED', bank_switch_status: 'FAILED' })))).toBe('ALREADY_RECONCILED');
    expect(reconcileCaseOf(null, policyOf(found({ wallet_ledger_status: 'DEBITED', bank_switch_status: 'SETTLED', merchant_ack_status: 'CONFIRMED' })))).toBe(
      'ALREADY_RECONCILED',
    );
  });

  it('labels the primary action per case and submits only when everything allows it', () => {
    const ok = resolveApprovalAction(detail(), [approveOption()], 'FAKE_BILL');
    expect(ok).toMatchObject({ mode: 'APPROVE', label: 'Gửi cảnh báo Fake Bill cho Chủ quán', disabled: false });
    expect(resolveApprovalAction(detail(), [approveOption()], 'RETRY_SETTLEMENT').label).toBe('Duyệt gạch nợ bù cho Chủ quán');
    expect(resolveApprovalAction(detail(), [approveOption()], 'REFUND').label).toBe('Duyệt hoàn tiền cho khách');
  });

  it('disables with the reason for a lock (Hard Blocker or role) and for a run that is not WAITING_HUMAN', () => {
    const locked = resolveApprovalAction(detail(), [approveOption({ lock: 'ERR_POLICY_BLOCKED: đã đối soát' })], 'ALREADY_RECONCILED');
    expect(locked).toMatchObject({ mode: 'BLOCKED', disabled: true, disabledReason: 'ERR_POLICY_BLOCKED: đã đối soát' });
    const investigating = resolveApprovalAction(detail({ status: 'INVESTIGATING' }), [approveOption()], 'UNKNOWN');
    expect(investigating.mode).toBe('BLOCKED');
    expect(investigating.disabledReason).toContain('chờ kết quả');
    expect(resolveApprovalAction(detail({ status: 'BLOCKED_POLICY' }), [approveOption()], 'UNKNOWN').disabled).toBe(true);
    expect(resolveApprovalAction(detail(), [], 'UNKNOWN').disabled).toBe(true);
  });

  it('offers Tiếp tục once a decision was taken or the Saga started', () => {
    for (const status of ['EXECUTING_SAGA', 'COMPLETED', 'ROLLED_BACK'] as const) {
      expect(resolveApprovalAction(detail({ status }), [approveOption()], 'FAKE_BILL')).toMatchObject({ mode: 'CONTINUE', label: 'Tiếp tục', disabled: false });
    }
    expect(resolveApprovalAction(detail(), [approveOption({ done: {} })], 'FAKE_BILL').mode).toBe('CONTINUE');
    expect(resolveApprovalAction(detail({ approvals: [approval('REJECTED')] }), [approveOption()], 'FAKE_BILL').mode).toBe('CONTINUE');
  });
});

describe('PB2 step 3: outcome and audit summary', () => {
  it('reports a Fake Bill with zero Core writes from the FAKE_BILL_CONFIRMED audit', () => {
    const outcome = resolveOutcome(
      detail({
        status: 'COMPLETED',
        auditLogs: [audit('A1', 'FAKE_BILL_CONFIRMED', 'p', 'h', '2026-01-01T00:00:01Z', { txn_id: 'TXN-X', core_writes: 0, merchant_warning_draft: 'Cảnh báo' })],
        sagaSteps: [step({ result_json: { txnId: 'TXN-X', coreWrites: 0 } })],
      }),
    );
    expect(outcome).toEqual({ kind: 'FAKE_BILL', txnId: 'TXN-X', coreWrites: 0, warningDraft: 'Cảnh báo' });
  });

  it('reports the idempotent retry or refund entry', () => {
    const outcome = resolveOutcome(
      detail({
        status: 'COMPLETED',
        sagaSteps: [step({ result_json: { txnId: 'TXN-1', action: 'REFUND', amountVnd: 250000, receiptId: 'RCP-1' } })],
      }),
    );
    expect(outcome).toEqual({ kind: 'REFUND', txnId: 'TXN-1', amountVnd: 250000, receiptId: 'RCP-1', idempotencyKey: 'pb2:RUN-1:step1' });
  });

  it('distinguishes not decided, running, rejected and failed', () => {
    expect(resolveOutcome(detail()).kind).toBe('NOT_DECIDED');
    expect(resolveOutcome(detail({ status: 'EXECUTING_SAGA' })).kind).toBe('RUNNING');
    expect(resolveOutcome(detail({ status: 'COMPLETED', approvals: [approval('REJECTED')] })).kind).toBe('REJECTED');
    expect(resolveOutcome(detail({ status: 'ROLLED_BACK', sagaSteps: [step({ status: 'FAILED', error_code: 'ERR_X' })] }))).toEqual({
      kind: 'FAILED',
      errorCode: 'ERR_X',
    });
  });

  it('keeps the newest audit rows in time order and measures the hash linkage', () => {
    const logs = [
      audit('A3', 'C', 'h2', 'h3', '2026-01-01T00:00:03Z'),
      audit('A1', 'A', 'h0', 'h1', '2026-01-01T00:00:01Z'),
      audit('A2', 'B', 'h1', 'h2', '2026-01-01T00:00:02Z'),
    ];
    expect(lastAuditRows(logs, 2).map((l) => l.audit_id)).toEqual(['A2', 'A3']);
    expect(chainLinkage(logs)).toEqual({ total: 3, linked: 2, continuous: true });
    expect(chainLinkage([logs[1], audit('A9', 'Z', 'other', 'h9', '2026-01-01T00:00:05Z')])).toEqual({ total: 2, linked: 0, continuous: false });
    expect(chainLinkage([])).toEqual({ total: 0, linked: 0, continuous: false });
  });
});
