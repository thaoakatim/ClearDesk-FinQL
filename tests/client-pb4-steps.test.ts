import { describe, expect, it } from 'vitest';
import type {
  Approval,
  AuditLog,
  EstateOutboxEntry,
  PolicyEvaluationResult,
  Run,
  RunDetailResponse,
  RunStatus,
  SagaStep,
  SagaStepStatus,
  Ticket,
  VisionResult,
  VisionStatus,
  VisionTarget,
} from '../src/shared/types';
// Client unit tests (design.md: `tests/client-*.test.ts`) test pure client modules on purpose, so the
// server/test import restriction is lifted for this import. Relative path because the server/test
// tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  buildAuditTrace,
  deriveHoldAction,
  deriveIntakeState,
  deriveNotaryState,
  deriveSettleAction,
  isEstateSettled,
  isPhase1Done,
  pickSwitchPersonaId,
  type OptionLockInfo,
} from '../src/client/components/wizard/steps/pb4/pb4-step-state';
// eslint-disable-next-line no-restricted-imports
import { estatePhase2Child, isEstatePhase2 } from '../src/client/lib/run-rules';

interface DetailOptions {
  status?: RunStatus;
  approvals?: Approval[];
  sagaSteps?: SagaStep[];
  visionResults?: VisionResult[];
  outbox?: EstateOutboxEntry[];
  auditLogs?: AuditLog[];
  policy?: Partial<PolicyEvaluationResult> | null;
  withAudit?: boolean;
  triggerSource?: string;
  childRuns?: RunDetailResponse['childRuns'];
}

function makeDetail(opts: DetailOptions = {}): RunDetailResponse {
  const ticket: Ticket = {
    ticket_id: 'TCK-1',
    session_id: 'S1',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    playbook_type: 'PLAYBOOK_4_ESTATE',
    status: 'OPEN',
    subject_ref_id: 'CIF-1',
    title: 'Estate',
    description: 'Estate',
    decision_brief_json: null,
    created_at: '2026-11-20T00:00:00.000Z',
  };
  const run: Run = {
    run_id: 'RUN-1',
    session_id: 'S1',
    ticket_id: 'TCK-1',
    playbook_type: 'PLAYBOOK_4_ESTATE',
    trigger_source: opts.triggerSource ?? 'TEST',
    initiated_role: 'CSKH_TIER1',
    status: opts.status ?? 'WAITING_HUMAN',
    parent_run_id: null,
    retry_of_run_id: null,
    created_at: '2026-11-20T00:00:00.000Z',
    updated_at: '2026-11-20T00:00:00.000Z',
  };
  const policy: PolicyEvaluationResult | null =
    opts.policy === null || opts.policy === undefined
      ? null
      : {
          tier: 'HUMAN_APPROVAL_REQUIRED',
          allowedToExecute: true,
          blockers: [],
          deterministicRules: [],
          recommendedAction: 'ok',
          ...opts.policy,
        };
  return {
    ticket,
    run,
    tasks: opts.withAudit
      ? [
          {
            task_id: 'TSK-AUDIT',
            task_type: 'FINQL_QUERY',
            status: 'SUCCEEDED',
            result_payload: { obligations: [], postDateTransactions: [] },
          } as unknown as RunDetailResponse['tasks'][number],
        ]
      : [],
    sagaSteps: opts.sagaSteps ?? [],
    approvals: opts.approvals ?? [],
    customerHandoff: null,
    auditLogs: opts.auditLogs ?? [],
    policyEvaluation: policy,
    viewerRole: 'CSKH_TIER1',
    outbox: opts.outbox,
    visionResults: opts.visionResults,
    childRuns: opts.childRuns,
  };
}

function approval(decision: Approval['decision'], approverId: string, signedAt: string): Approval {
  return {
    approval_id: `APR-${decision}-${signedAt}`,
    session_id: 'S1',
    run_id: 'RUN-1',
    ticket_id: 'TCK-1',
    approver_id: approverId,
    approver_role: decision === 'APPROVED' ? 'RISK_OPS_TIER2' : 'CSKH_TIER1',
    decision,
    approved_plan_json: [],
    idempotency_key: `approve:RUN-1:${decision}`,
    note: null,
    signed_at: signedAt,
  };
}

function sagaStep(index: number, status: SagaStepStatus, actionName: string, result: Record<string, unknown> | null = null): SagaStep {
  return {
    step_id: `STP-${index}`,
    session_id: 'S1',
    run_id: 'RUN-1',
    step_index: index,
    action_name: actionName,
    compensate_action: null,
    status,
    task_id: null,
    idempotency_key: `saga:RUN-1:step:${index}`,
    result_json: result,
    error_code: null,
    started_at: null,
    completed_at: null,
  };
}

function vision(target: VisionTarget, status: VisionStatus, createdAt = '2026-11-20T00:00:00.000Z'): VisionResult {
  return {
    runId: 'RUN-1',
    taskId: `TSK-${target}-${status}-${createdAt}`,
    target,
    sampleId: null,
    ocrMode: 'SAMPLE_CANNED',
    requiresManualEntry: false,
    status,
    aiMode: 'fallback',
    fields: { target: 'PB2_BILL', txnId: 'TXN-1', claimedAmountVnd: 1 },
    confirmedFields: null,
    visualAnomalyScore: null,
    notes: null,
    sampleCheck: null,
    followUpTaskId: null,
    amountMismatch: null,
    imageSha256: 'x',
    imageBytes: 1,
    createdAt,
    confirmedAt: status === 'CONFIRMED' ? createdAt : null,
    confirmedBy: status === 'CONFIRMED' ? 'staff-1' : null,
  };
}

function outboxRow(kind: EstateOutboxEntry['kind'], status: EstateOutboxEntry['status']): EstateOutboxEntry {
  return {
    outbox_id: `OBX-${kind}`,
    session_id: 'S1',
    run_id: 'RUN-1',
    kind,
    payload_json: {},
    status,
    idempotency_key: `obx:${kind}`,
    created_at: '2026-11-20T00:00:00.000Z',
    released_at: status === 'RELEASED' ? '2026-11-20T00:30:00.000Z' : null,
  };
}

function auditRow(id: string, prev: string, entry: string, action = 'HUMAN_APPROVED'): AuditLog {
  return {
    audit_id: id,
    session_id: 'S1',
    run_id: 'RUN-1',
    task_id: null,
    actor_type: 'HUMAN_STAFF',
    actor_id: 'staff-cskh_tier1',
    action,
    detail_json: {},
    prev_hash: prev,
    entry_hash: entry,
    created_at: '2026-11-20T00:20:00.000Z',
  };
}

const ENABLED: OptionLockInfo = { decision: 'APPROVED', roleAllowed: true, lock: null };
const phase2Vision = [vision('PB4_NOTARIZED', 'CONFIRMED')];

describe('PB4 step 1 (intake)', () => {
  it('needs the audit evidence to continue and reports confirmed state', () => {
    expect(deriveIntakeState(makeDetail()).disabledReason).toContain('kiểm kê tài sản');
    const ready = deriveIntakeState(makeDetail({ withAudit: true }));
    expect(ready.disabledReason).toBeNull();
    expect(ready.deathCertConfirmed).toBe(false);
  });

  it('flags only the newest death-certificate reading as pending', () => {
    const superseded = makeDetail({
      visionResults: [vision('PB4_DEATH_CERT', 'PENDING_CONFIRMATION', '2026-11-20T00:01:00.000Z'), vision('PB4_DEATH_CERT', 'CONFIRMED', '2026-11-20T00:02:00.000Z')],
    });
    expect(deriveIntakeState(superseded).pendingOcr).toBe(false);
    const pending = makeDetail({ visionResults: [vision('PB4_DEATH_CERT', 'PENDING_CONFIRMATION')] });
    expect(deriveIntakeState(pending).pendingOcr).toBe(true);
  });
});

describe('PB4 step 2 (Phase 1 hold)', () => {
  it('offers the Phase 1 approval while the run waits for a human', () => {
    const action = deriveHoldAction(makeDetail(), ENABLED);
    expect(action).toMatchObject({ kind: 'APPROVE', label: 'Tạm khóa ví (có thể mở lại)', disabled: false });
  });

  it('disables the approval with the role or policy reason', () => {
    const locked = deriveHoldAction(makeDetail(), { ...ENABLED, lock: 'ERR_POLICY_BLOCKED: x' });
    expect(locked).toMatchObject({ kind: 'APPROVE', disabled: true, reason: 'ERR_POLICY_BLOCKED: x' });
  });

  it('blocks while the Saga runs and after a rollback', () => {
    expect(deriveHoldAction(makeDetail({ status: 'EXECUTING_SAGA' }), ENABLED).kind).toBe('SAGA_RUNNING');
    const rolled = deriveHoldAction(makeDetail({ status: 'ROLLED_BACK' }), ENABLED);
    expect(rolled).toMatchObject({ kind: 'ROLLED_BACK', disabled: true });
  });

  it('moves to Phase 2 locally once the Outbox step succeeded or a notarized agreement is confirmed', () => {
    const done = makeDetail({
      status: 'COMPLETED',
      sagaSteps: [sagaStep(4, 'SUCCEEDED', 'RELEASE_ESTATE_OUTBOX')],
    });
    expect(isPhase1Done(done)).toBe(true);
    expect(deriveHoldAction(done, ENABLED)).toMatchObject({ kind: 'OPEN_PHASE2', label: 'Mở bước chi trả thừa kế', disabled: false });
    expect(isPhase1Done(makeDetail({ outbox: [outboxRow('FAMILY_NOTICE', 'RELEASED')] }))).toBe(true);
    expect(isPhase1Done(makeDetail({ outbox: [outboxRow('FAMILY_NOTICE', 'PENDING')] }))).toBe(false);

    const open = deriveHoldAction(makeDetail({ visionResults: phase2Vision }), ENABLED);
    expect(open).toMatchObject({ kind: 'PHASE2_OPEN', disabled: false });
  });

  it('opens the payout run on the server once the hold finished, then goes to it', () => {
    const base = { status: 'COMPLETED' as const, sagaSteps: [sagaStep(4, 'SUCCEEDED', 'RELEASE_ESTATE_OUTBOX')] };
    expect(deriveHoldAction(makeDetail(base), ENABLED)).toMatchObject({ kind: 'OPEN_PHASE2', disabled: false, reason: null });
    // The role may not open it: the same refusal text as the server, the button stays on screen but disabled.
    expect(deriveHoldAction(makeDetail(base), ENABLED, 'Chỉ nhân viên mới mở được.')).toMatchObject({
      kind: 'PHASE1_DONE',
      disabled: true,
      reason: 'Chỉ nhân viên mới mở được.',
    });
    // The run is still closing: wait, do not call the server yet (it answers ERR_ESTATE_PHASE1_NOT_COMPLETED).
    const closing = makeDetail({ ...base, status: 'EXECUTING_SAGA' });
    expect(deriveHoldAction(closing, ENABLED)).toMatchObject({ kind: 'PHASE1_DONE', disabled: true });
    const outboxOnly = makeDetail({ status: 'WAITING_HUMAN', outbox: [outboxRow('FAMILY_NOTICE', 'RELEASED')] });
    expect(deriveHoldAction(outboxOnly, ENABLED)).toMatchObject({ kind: 'PHASE1_DONE', disabled: true });
    const child = { run_id: 'RUN-P2', playbook_type: 'PLAYBOOK_4_ESTATE', status: 'WAITING_HUMAN', trigger_source: 'ESTATE_PHASE2', created_at: 'x' } as const;
    expect(deriveHoldAction(makeDetail({ ...base, childRuns: [child] }), ENABLED)).toMatchObject({
      kind: 'GO_PHASE2_CHILD',
      label: 'Đi tới bước chi trả thừa kế',
      disabled: false,
    });
  });
  it('the run opened for the payout step is on the payout step from the start (scenario 8 keeps PHASE2_OPEN)', () => {
    const phase2Run = makeDetail({ triggerSource: 'ESTATE_PHASE2' });
    expect(isEstatePhase2(phase2Run)).toBe(true);
    expect(deriveHoldAction(phase2Run, ENABLED)).toMatchObject({ kind: 'PHASE2_OPEN', disabled: false });
    // A PB3 child of the estate run is not the payout run.
    const pb3Child = { run_id: 'RUN-P3', playbook_type: 'PLAYBOOK_3_SCAM_FREEZE', status: 'WAITING_HUMAN', trigger_source: 'ESCALATED_FROM_ATO', created_at: 'x' } as const;
    expect(estatePhase2Child(makeDetail({ childRuns: [pb3Child] }))).toBeNull();
  });
  it('after a rollback the reason points to the new attempt, not to a second approval', () => {
    const rolled = deriveHoldAction(makeDetail({ status: 'ROLLED_BACK' }), ENABLED);
    expect(rolled.reason).toContain('lần thử mới');
  });
  it('refuses a run that is not WAITING_HUMAN with plain status reason', () => {
    const action = deriveHoldAction(makeDetail({ status: 'BLOCKED_POLICY' }), ENABLED);
    expect(action.kind).toBe('NOT_APPROVABLE');
    expect(action.reason).toContain('chỉ hồ sơ chờ duyệt');
  });
});

describe('PB4 step 3 (notarized agreement)', () => {
  it('stays disabled until a notarized reading is CONFIRMED', () => {
    expect(deriveNotaryState(makeDetail()).disabledReason).toContain('Cần xác nhận OCR');
    const pending = deriveNotaryState(makeDetail({ visionResults: [vision('PB4_NOTARIZED', 'PENDING_CONFIRMATION')] }));
    expect(pending.pendingOcr).toBe(true);
    expect(pending.disabledReason).toContain('chờ nhân viên xác nhận');
  });

  it('shows the first policy blocker code as the reason when the legal check fails', () => {
    const state = deriveNotaryState(
      makeDetail({
        visionResults: phase2Vision,
        policy: {
          tier: 'HARD_BLOCKER',
          allowedToExecute: false,
          blockers: ['Niêm yết 8 ngày < 15 ngày.', 'Tổng tỷ lệ 90% khác 100%.'],
          errorCodes: ['ERR_LEGAL_NOTICE_UNDER_15D', 'ERR_LEGAL_SHARE_MISMATCH'],
        },
      }),
    );
    expect(state.blocked).toBe(true);
    expect(state.blockers.map((b) => b.code)).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D', 'ERR_LEGAL_SHARE_MISMATCH']);
    expect(state.disabledReason).toBe('Niêm yết 8 ngày < 15 ngày.');
  });

  it('enables once confirmed and the policy allows execution', () => {
    const state = deriveNotaryState(makeDetail({ visionResults: phase2Vision, policy: {} }));
    expect(state).toMatchObject({ confirmed: true, blocked: false, disabledReason: null });
  });
});

describe('PB4 step 4 (vertical approval)', () => {
  const submit: OptionLockInfo = { decision: 'SUBMIT_TO_HQ_LEGAL', roleAllowed: true, lock: null };
  const tier1Sign: OptionLockInfo = { decision: 'APPROVED', roleAllowed: false, lock: 'Chỉ Tier 2 được ký.' };
  const tier2Sign: OptionLockInfo = { decision: 'APPROVED', roleAllowed: true, lock: null };
  const tier2Submit: OptionLockInfo = { decision: 'SUBMIT_TO_HQ_LEGAL', roleAllowed: false, lock: 'Chỉ Tier 1 được trình.' };
  const submission = approval('SUBMIT_TO_HQ_LEGAL', 'staff-cskh_tier1', '2026-11-20T01:00:00.000Z');

  it('Tier 1 submits before the submission exists', () => {
    const detail = makeDetail({ visionResults: phase2Vision, policy: {} });
    expect(deriveSettleAction(detail, submit, tier1Sign)).toMatchObject({
      kind: 'SUBMIT',
      label: 'Xác nhận đủ chứng từ & Trình Hội sở',
      decision: 'SUBMIT_TO_HQ_LEGAL',
      disabled: false,
    });
  });

  it('Tier 2 must wait for Tier 1 and is offered a switch to Tier 1', () => {
    const detail = makeDetail({ visionResults: phase2Vision, policy: {} });
    expect(deriveSettleAction(detail, tier2Submit, tier2Sign)).toMatchObject({
      kind: 'NEED_TIER1',
      label: 'Cần HTKH tuyến dưới trình trước',
      disabled: true,
      decision: null,
      switchTo: 'CSKH_TIER1',
    });
  });

  it('after the submission Tier 1 waits and Tier 2 signs', () => {
    const detail = makeDetail({ visionResults: phase2Vision, policy: {}, approvals: [submission] });
    expect(deriveSettleAction(detail, submit, tier1Sign)).toMatchObject({
      kind: 'AWAIT_TIER2',
      label: 'Đã trình — chờ Hội sở ký duyệt',
      disabled: true,
      switchTo: 'RISK_OPS_TIER2',
    });
    expect(deriveSettleAction(detail, tier2Submit, tier2Sign)).toMatchObject({
      kind: 'SIGN',
      label: 'Ký duyệt giải ngân',
      decision: 'APPROVED',
      disabled: false,
    });
  });

  it('a Phase 1 APPROVED does not count as the Phase 2 signature', () => {
    const phase1Approved = approval('APPROVED', 'staff-cskh_tier1', '2026-11-20T00:10:00.000Z');
    const detail = makeDetail({ visionResults: phase2Vision, policy: {}, approvals: [phase1Approved, submission] });
    expect(deriveSettleAction(detail, tier2Submit, tier2Sign).kind).toBe('SIGN');
  });

  it('keeps the signing action disabled with the policy lock', () => {
    const detail = makeDetail({ visionResults: phase2Vision, policy: {}, approvals: [submission] });
    const action = deriveSettleAction(detail, tier2Submit, { ...tier2Sign, lock: 'ERR_POLICY_BLOCKED: x' });
    expect(action).toMatchObject({ kind: 'SIGN', disabled: true, reason: 'ERR_POLICY_BLOCKED: x' });
  });

  it('a run that is no longer WAITING_HUMAN cannot be decided', () => {
    const detail = makeDetail({ status: 'COMPLETED', visionResults: phase2Vision, policy: {} });
    const action = deriveSettleAction(detail, submit, tier1Sign);
    expect(action).toMatchObject({ kind: 'NOT_APPROVABLE', disabled: true });
    expect(action.reason).toContain('chỉ hồ sơ chờ duyệt');
  });

  it('a completed Phase 1 root run (even with confirmed notarized OCR) redirects to open or go to the Phase 2 child run', () => {
    const completedRoot = makeDetail({
      status: 'COMPLETED',
      visionResults: phase2Vision,
      sagaSteps: [sagaStep(4, 'SUCCEEDED', 'RELEASE_ESTATE_OUTBOX')],
    });
    expect(deriveSettleAction(completedRoot, submit, tier1Sign)).toMatchObject({
      kind: 'OPEN_PHASE2',
      disabled: false,
    });
  });

  it('needs a confirmed notarized agreement before anything else', () => {
    expect(deriveSettleAction(makeDetail(), submit, tier1Sign).kind).toBe('NOT_PHASE2');
  });

  it('shows the Saga as running, then finishes the wizard once the estate is settled', () => {
    const running = makeDetail({ status: 'EXECUTING_SAGA', visionResults: phase2Vision, approvals: [submission] });
    expect(deriveSettleAction(running, tier2Submit, tier2Sign)).toMatchObject({ kind: 'SAGA_RUNNING', disabled: true });

    const settled = makeDetail({
      status: 'COMPLETED',
      visionResults: phase2Vision,
      approvals: [submission],
      sagaSteps: [sagaStep(4, 'SUCCEEDED', 'RELEASE_ESTATE_OUTBOX', { accountStatus: 'CLOSED_ESTATE_SETTLED' })],
    });
    expect(isEstateSettled(settled)).toBe(true);
    expect(deriveSettleAction(settled, tier2Submit, tier2Sign)).toMatchObject({
      kind: 'SETTLED',
      label: 'Hoàn tất & Về Trang chủ',
      disabled: false,
    });
  });

  it('a rejected run ends the wizard', () => {
    const rejected = makeDetail({
      status: 'COMPLETED',
      visionResults: phase2Vision,
      approvals: [approval('REJECTED', 'staff-cskh_tier1', '2026-11-20T01:00:00.000Z')],
    });
    expect(deriveSettleAction(rejected, submit, tier1Sign)).toMatchObject({ kind: 'REJECTED', disabled: false });
  });
});

describe('PB4 audit trace and persona switch', () => {
  it('keeps the newest rows and marks rows chained to the one above', () => {
    const logs = [auditRow('A1', '0', 'h1'), auditRow('A2', 'h1', 'h2'), auditRow('A3', 'zz', 'h3')];
    const rows = buildAuditTrace(logs, 2);
    expect(rows.map((r) => r.auditId)).toEqual(['A2', 'A3']);
    expect(rows.map((r) => r.linkedToPrevious)).toEqual([false, false]);
    expect(buildAuditTrace(logs, 3).map((r) => r.linkedToPrevious)).toEqual([false, true, false]);
    expect(buildAuditTrace([auditRow('A1', 'abcdef0123456789', 'fedcba9876543210')])[0]).toMatchObject({
      entryHash: 'fedcba98',
      prevHash: 'abcdef01',
    });
  });

  it('offers another persona of the wanted role, never the active one', () => {
    const personas = [
      { id: 'p1', role: 'CSKH_TIER1' as const },
      { id: 'p2', role: 'CSKH_TIER1' as const },
      { id: 'p3', role: 'RISK_OPS_TIER2' as const },
    ];
    expect(pickSwitchPersonaId('RISK_OPS_TIER2', 'p1', personas)).toBe('p3');
    expect(pickSwitchPersonaId('CSKH_TIER1', 'p1', personas)).toBe('p2');
    expect(pickSwitchPersonaId('RISK_OPS_TIER2', 'p3', personas)).toBeNull();
  });
});
