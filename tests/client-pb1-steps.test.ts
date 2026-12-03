import { describe, expect, it } from 'vitest';
import type { AuditLog, IdentityClusterAccount, SagaStep, SagaStepStatus } from '../src/shared/types';
// Client unit tests (design.md: `tests/client-*.test.ts`) test pure client modules on purpose, so the
// server/test import restriction is lifted for this import. Relative path because the server/test
// tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  AUDIT_GENESIS_HASH,
  deriveConsolidationOutcome,
  resolveApprovalPrimary,
  resolveSagaGate,
  summarizeAuditChain,
  summarizeRollback,
  type ApprovalPrimaryInput,
} from '../src/client/components/wizard/steps/pb1/pb1-rules';
// eslint-disable-next-line no-restricted-imports
import { computeMatchScore } from '../src/client/components/case/playbooks/match-score';
// eslint-disable-next-line no-restricted-imports
import {
  bankTokenLabel,
  buildCheckItems,
  buildCustomerGuidance,
  buildMatchVerdict,
  describeDevice,
} from '../src/client/components/wizard/steps/pb1/pb1-summary';

function approvalInput(overrides: Partial<ApprovalPrimaryInput> = {}): ApprovalPrimaryInput {
  return {
    runStatus: 'WAITING_HUMAN',
    approved: false,
    rejected: false,
    atoEscalation: false,
    childRunId: null,
    approveLock: null,
    escalateLock: null,
    ...overrides,
  };
}

describe('resolveApprovalPrimary', () => {
  it('offers the approve action when the run waits for a human and nothing blocks it', () => {
    expect(resolveApprovalPrimary(approvalInput())).toMatchObject({
      kind: 'approve',
      label: 'Ký duyệt và thực hiện hợp nhất',
      disabled: false,
    });
  });

  it('blocks with the policy or role lock as the reason', () => {
    const lock = 'Ví Trả Sau còn dư nợ.';
    expect(resolveApprovalPrimary(approvalInput({ approveLock: lock }))).toMatchObject({
      kind: 'blocked',
      disabled: true,
      disabledReason: lock,
    });
  });

  it('switches to Tiếp tục once approved, rejected or executing', () => {
    expect(resolveApprovalPrimary(approvalInput({ approved: true, runStatus: 'EXECUTING_SAGA' }))).toMatchObject({
      kind: 'continue',
      label: 'Tiếp tục',
      disabled: false,
    });
    expect(resolveApprovalPrimary(approvalInput({ rejected: true, runStatus: 'COMPLETED' })).kind).toBe('continue');
    expect(resolveApprovalPrimary(approvalInput({ runStatus: 'ROLLED_BACK' })).kind).toBe('continue');
  });

  it('refuses a run that is not WAITING_HUMAN with a plain-Vietnamese reason', () => {
    const result = resolveApprovalPrimary(approvalInput({ runStatus: 'BLOCKED_POLICY' }));
    expect(result.disabled).toBe(true);
    expect(result.disabledReason).toContain('chưa đạt');
  });

  it('turns an ATO case into the escalate action, or opens the existing child run', () => {
    expect(resolveApprovalPrimary(approvalInput({ atoEscalation: true, approveLock: 'Nguy cơ chiếm đoạt' }))).toMatchObject({
      kind: 'escalate',
      label: 'Chuyển sang chặn lừa đảo',
      disabled: false,
    });
    expect(resolveApprovalPrimary(approvalInput({ atoEscalation: true, escalateLock: 'Cần Risk Ops' }))).toMatchObject({
      kind: 'escalate',
      disabled: true,
      disabledReason: 'Cần Risk Ops',
    });
    expect(resolveApprovalPrimary(approvalInput({ atoEscalation: true, childRunId: 'RUN-PB3' }))).toMatchObject({
      kind: 'open-child',
      label: 'Mở ticket chặn lừa đảo',
      disabled: false,
    });
  });
});

describe('resolveSagaGate', () => {
  const base = { approved: true, rejected: false, handoffStatus: null } as const;

  it('holds the exit guard and blocks Tiếp tục while steps run', () => {
    expect(resolveSagaGate({ ...base, runStatus: 'EXECUTING_SAGA' })).toEqual({
      kind: 'running',
      canContinue: false,
      running: true,
      reason: 'Hệ thống đang thực hiện các bước hợp nhất…',
    });
  });

  it('waits for the Saga to start right after the approval', () => {
    expect(resolveSagaGate({ ...base, runStatus: 'WAITING_HUMAN' })).toMatchObject({ kind: 'starting', canContinue: false, running: true });
    expect(resolveSagaGate({ ...base, approved: false, runStatus: 'WAITING_HUMAN' })).toMatchObject({
      kind: 'not-started',
      canContinue: false,
      running: false,
    });
  });

  it('lets the user continue at WAITING_CUSTOMER, COMPLETED and ROLLED_BACK', () => {
    expect(resolveSagaGate({ ...base, runStatus: 'WAITING_CUSTOMER', handoffStatus: 'PENDING' })).toMatchObject({
      kind: 'waiting-customer',
      canContinue: true,
    });
    expect(resolveSagaGate({ ...base, runStatus: 'COMPLETED', handoffStatus: 'VERIFIED' }).canContinue).toBe(true);
    expect(resolveSagaGate({ ...base, runStatus: 'ROLLED_BACK', handoffStatus: 'EXPIRED' })).toMatchObject({
      kind: 'rolled-back',
      canContinue: true,
    });
  });

  it('waits for the rollback after the handoff expired', () => {
    expect(resolveSagaGate({ ...base, runStatus: 'WAITING_CUSTOMER', handoffStatus: 'EXPIRED' })).toMatchObject({
      kind: 'expiring',
      canContinue: false,
      running: true,
    });
  });

  it('lets a rejected run read the outcome', () => {
    expect(resolveSagaGate({ runStatus: 'COMPLETED', approved: false, rejected: true, handoffStatus: null })).toMatchObject({
      kind: 'rejected',
      canContinue: true,
    });
  });
});

function sagaStep(index: number, actionName: string, status: SagaStepStatus, result: Record<string, unknown> | null = null, errorCode: string | null = null): SagaStep {
  return {
    step_id: `STEP-${index}`,
    session_id: 's',
    run_id: 'RUN-1',
    step_index: index,
    action_name: actionName,
    compensate_action: index <= 4 ? `UNDO_${actionName}` : null,
    status,
    task_id: null,
    idempotency_key: `k${index}`,
    result_json: result,
    error_code: errorCode,
    started_at: null,
    completed_at: null,
  };
}

describe('deriveConsolidationOutcome', () => {
  const handoff = { source_account_id: 'ACC-A', target_account_id: 'ACC-B' };

  it('reports Ví A CLOSED_CONSOLIDATED, Ví B ACTIVE and the moved balance after a completed Saga', () => {
    const outcome = deriveConsolidationOutcome({
      runStatus: 'COMPLETED',
      handoff,
      sagaSteps: [
        sagaStep(1, 'LOCK_ACCOUNT_A', 'SUCCEEDED', { sourceAccountId: 'ACC-A' }),
        sagaStep(2, 'INTERNAL_LEDGER_TRANSFER', 'SUCCEEDED', { ledgerEntryId: 'LED-1', amountVnd: 12_500_000 }),
        sagaStep(3, 'REVOKE_BANK_TOKENS', 'SUCCEEDED', { revokedCount: 2 }),
        sagaStep(4, 'STAGE_HANDOFF_PENDING_PHONE', 'SUCCEEDED', { targetAccountId: 'ACC-B' }),
        sagaStep(5, 'BIND_NEW_PHONE_ACTIVE', 'SUCCEEDED'),
        sagaStep(6, 'SOFT_CLOSE_ACCOUNT_A', 'SUCCEEDED'),
      ],
    });
    expect(outcome).toMatchObject({
      sourceAccountId: 'ACC-A',
      targetAccountId: 'ACC-B',
      sourceStatus: 'CLOSED_CONSOLIDATED',
      targetStatus: 'ACTIVE',
      movedVnd: 12_500_000,
      ledgerEntryId: 'LED-1',
      transferReversed: false,
      revokedTokenCount: 2,
    });
  });

  it('shows the pending state after Phase 1 and the restored state after a rollback', () => {
    const phase1 = deriveConsolidationOutcome({
      runStatus: 'WAITING_CUSTOMER',
      handoff,
      sagaSteps: [
        sagaStep(1, 'LOCK_ACCOUNT_A', 'SUCCEEDED', { sourceAccountId: 'ACC-A' }),
        sagaStep(4, 'STAGE_HANDOFF_PENDING_PHONE', 'SUCCEEDED', { targetAccountId: 'ACC-B' }),
      ],
    });
    expect(phase1).toMatchObject({ sourceStatus: 'LOCKED_FOR_MIGRATION', targetStatus: 'PENDING_PHONE_BINDING' });

    const rolledBack = deriveConsolidationOutcome({
      runStatus: 'ROLLED_BACK',
      handoff,
      sagaSteps: [
        sagaStep(1, 'LOCK_ACCOUNT_A', 'COMPENSATED', { sourceAccountId: 'ACC-A' }),
        sagaStep(2, 'INTERNAL_LEDGER_TRANSFER', 'COMPENSATED', { ledgerEntryId: 'LED-1', amountVnd: 5_000_000 }),
        sagaStep(3, 'REVOKE_BANK_TOKENS', 'FAILED', null, 'ERR_BANK_TOKEN_REVOKE_TIMEOUT'),
      ],
    });
    expect(rolledBack).toMatchObject({
      sourceStatus: 'ACTIVE',
      targetStatus: 'ACTIVE',
      movedVnd: 5_000_000,
      transferReversed: true,
      revokedTokenCount: null,
    });
  });

  it('leaves statuses unknown before any step ran', () => {
    expect(deriveConsolidationOutcome({ runStatus: 'WAITING_HUMAN', handoff: null, sagaSteps: [] })).toMatchObject({
      sourceAccountId: null,
      sourceStatus: null,
      targetStatus: null,
      movedVnd: null,
    });
  });
});

describe('summarizeRollback', () => {
  it('names the failed step, the reverse compensation order and the expiry cause', () => {
    const steps = [
      sagaStep(1, 'LOCK_ACCOUNT_A', 'COMPENSATED'),
      sagaStep(2, 'INTERNAL_LEDGER_TRANSFER', 'COMPENSATED'),
      sagaStep(3, 'REVOKE_BANK_TOKENS', 'FAILED', null, 'ERR_BANK_TOKEN_REVOKE_TIMEOUT'),
    ];
    const summary = summarizeRollback(steps, [], null);
    expect(summary.failedStep).toEqual({ stepIndex: 3, actionName: 'REVOKE_BANK_TOKENS', errorCode: 'ERR_BANK_TOKEN_REVOKE_TIMEOUT' });
    expect(summary.compensated.map((s) => s.stepIndex)).toEqual([2, 1]);
    expect(summary.viaExpiry).toBe(false);
    expect(summarizeRollback(steps, [], 'EXPIRED').viaExpiry).toBe(true);
  });
});

function auditRow(n: number, prevHash: string): AuditLog {
  return {
    audit_id: `AUD-${n}`,
    session_id: 's',
    run_id: 'RUN-1',
    task_id: null,
    actor_type: 'HUMAN_STAFF',
    actor_id: 'persona-1',
    action: `ACTION_${n}`,
    detail_json: {},
    prev_hash: prevHash,
    entry_hash: `hash-${n}`,
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

describe('summarizeAuditChain', () => {
  it('shows the last 5 rows in order and marks every row linked to the one before it', () => {
    const logs = [auditRow(1, AUDIT_GENESIS_HASH)];
    for (let n = 2; n <= 8; n++) logs.push(auditRow(n, `hash-${n - 1}`));
    const summary = summarizeAuditChain(logs);
    expect(summary.total).toBe(8);
    expect(summary.rows.map((r) => r.log.audit_id)).toEqual(['AUD-4', 'AUD-5', 'AUD-6', 'AUD-7', 'AUD-8']);
    expect(summary.rows.every((r) => r.link === 'LINKED')).toBe(true);
    expect(summary).toMatchObject({ linkedCount: 7, gapCount: 0, continuous: true });
  });

  it('flags the genesis row and a gap left by a row of another run', () => {
    const logs = [auditRow(1, AUDIT_GENESIS_HASH), auditRow(2, 'hash-1'), auditRow(3, 'hash-from-another-run')];
    const summary = summarizeAuditChain(logs);
    expect(summary.rows.map((r) => r.link)).toEqual(['GENESIS', 'LINKED', 'GAP']);
    expect(summary).toMatchObject({ gapCount: 1, continuous: false });
  });

  it('handles an empty trail', () => {
    expect(summarizeAuditChain([])).toMatchObject({ total: 0, rows: [], continuous: true });
  });
});

function sampleAccount(over: Partial<IdentityClusterAccount> = {}): IdentityClusterAccount {
  return {
    account_id: 'ACC-A',
    cif_id: 'CIF-1001',
    full_name: 'Nguyễn Văn An',
    national_id: '079******001',
    legacy_cmnd_9: null,
    phone: '090****123',
    status: 'ACTIVE',
    available_vnd: 1_500_000,
    paylater_active_debt_vnd: 0,
    savings_pending_withdrawal_vnd: 0,
    pending_txn_count: 0,
    bank_tokens: [{ token_id: 'TOK-1', bank_code: 'VCB', bank_account_no: '9704****1234', status: 'ACTIVE' }],
    device_fingerprint: 'NEW_DEVICE: false',
    is_recycled_sim: false,
    ato_risk_score: 12,
    ...over,
  };
}

describe('pb1-summary helpers', () => {
  it('builds plain-Vietnamese match verdicts and signal labels', () => {
    const a = sampleAccount();
    const b = sampleAccount({ account_id: 'ACC-B' });
    const highMatch = computeMatchScore([a, b]);
    expect(highMatch.signals.find((s) => s.id === 'CIF')?.label).toBe('Cùng mã khách');
    expect(buildMatchVerdict(highMatch)).toMatchObject({ conclusion: 'Rất có thể cùng một người', tone: 'success' });

    const lowMatch = computeMatchScore([a, sampleAccount({ account_id: 'ACC-C', cif_id: 'CIF-9', national_id: '011******999', full_name: 'Lê Khác' })]);
    expect(buildMatchVerdict(lowMatch)).toMatchObject({ conclusion: 'Chưa đủ chắc chắn', tone: 'warning' });
    expect(buildMatchVerdict(computeMatchScore([a])).tone).toBe('neutral');
  });

  it('formats bank tokens and device risk cleanly', () => {
    expect(bankTokenLabel({ token_id: 'T1', bank_code: 'VCB', bank_account_no: '9704****1234', status: 'ACTIVE' })).toBe('VCB ****1234 (đang dùng)');
    expect(bankTokenLabel({ token_id: 'T2', bank_code: 'TCB', bank_account_no: '1903****5678', status: 'REVOKED' })).toBe('TCB ****5678 (đã hủy)');
    expect(describeDevice('NEW_DEVICE: false')).toEqual({ label: 'Bình thường', suspicious: false });
    expect(describeDevice('NEW_DEVICE: true (ANOMALY)')).toEqual({ label: 'Thiết bị lạ', suspicious: true });
    expect(describeDevice('dev-rogue-x1')).toEqual({ label: 'Thiết bị lạ', suspicious: true });
  });

  it('derives check items from wallet blockers, warnings and base identity checks', () => {
    const items = buildCheckItems(
      [
        sampleAccount({ account_id: 'ACC-A', is_recycled_sim: true, device_fingerprint: 'NEW_DEVICE: true (ANOMALY)' }),
        sampleAccount({ account_id: 'ACC-B', paylater_active_debt_vnd: 450_000, savings_pending_withdrawal_vnd: 100_000, pending_txn_count: 1 }),
      ],
      null,
    );
    expect(items.some((i) => i.level === 'normal' && i.text.includes('4 số cuối CCCD'))).toBe(true);
    expect(items.some((i) => i.level === 'attention' && i.text.includes('SIM của Ví A đã bị thu hồi'))).toBe(true);
    expect(items.some((i) => i.level === 'blocker' && i.text.includes('Ví B có dư nợ Ví Trả Sau'))).toBe(true);
    expect(items.some((i) => i.level === 'blocker' && i.text.includes('Túi Thần Tài'))).toBe(true);
  });

  it('builds 5-step customer handoff guidance mentioning 30-minute limit and OTP safety', () => {
    const g = buildCustomerGuidance({ ttlMinutes: 30 });
    expect(g.steps).toHaveLength(5);
    expect(g.fullText).toContain('30 phút');
    expect(g.fullText).toContain('OTP');
  });
});
