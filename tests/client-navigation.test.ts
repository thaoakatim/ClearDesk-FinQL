import { describe, expect, it } from 'vitest';
import {
  ROLE_LABELS,
  type Approval,
  type AuditLog,
  type EstateOutboxEntry,
  type PlaybookType,
  type Run,
  type RunDetailResponse,
  type RunStatus,
  type SagaStep,
  type SagaStepStatus,
  type Ticket,
  type VisionResult,
  type VisionStatus,
  type VisionTarget,
} from '../src/shared/types';
// Client unit tests (design.md: `tests/client-*.test.ts`) test pure client modules on purpose, so the
// server/test import restriction is lifted for these two imports. Relative paths because the
// server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import { deriveInitialStep } from '../src/client/navigation/derive-initial-step';
// eslint-disable-next-line no-restricted-imports
import {
  PB1_STEP_IDS,
  PB2_STEP_IDS,
  PB3_STEP_IDS,
  PB4_STEP_IDS,
  PLAYBOOK_LABELS,
  PLAYBOOK_ORDER,
  clampStepIndex,
  getStep,
  getStepCount,
  getSteps,
  indexOfStep,
} from '../src/client/navigation/playbook-steps';
// eslint-disable-next-line no-restricted-imports
import { ESTATE_GROUP_LABELS, PLAYBOOK_NAMES, ROLE_HINTS, ROLE_NAMES } from '../src/client/lib/copy/terms';

const PB1: PlaybookType = 'PLAYBOOK_1_CONSOLIDATION';
const PB2: PlaybookType = 'PLAYBOOK_2_RECONCILE';
const PB3: PlaybookType = 'PLAYBOOK_3_SCAM_FREEZE';
const PB4: PlaybookType = 'PLAYBOOK_4_ESTATE';

interface DetailOptions {
  status?: RunStatus;
  approvals?: Approval[];
  sagaSteps?: SagaStep[];
  visionResults?: VisionResult[];
  outbox?: EstateOutboxEntry[];
  auditLogs?: AuditLog[];
  withHandoff?: boolean;
  triggerSource?: string;
}

function makeDetail(playbook: PlaybookType, opts: DetailOptions = {}): RunDetailResponse {
  const ticket: Ticket = {
    ticket_id: 'TCK-1',
    session_id: 'S1',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    playbook_type: playbook,
    status: 'OPEN',
    subject_ref_id: 'CIF-1',
    title: 'Test',
    description: 'Test',
    decision_brief_json: null,
    created_at: '2026-11-20T00:00:00.000Z',
  };
  const run: Run = {
    run_id: 'RUN-1',
    session_id: 'S1',
    ticket_id: 'TCK-1',
    playbook_type: playbook,
    trigger_source: opts.triggerSource ?? 'TEST',
    initiated_role: 'CSKH_TIER1',
    status: opts.status ?? 'WAITING_HUMAN',
    parent_run_id: null,
    retry_of_run_id: null,
    created_at: '2026-11-20T00:00:00.000Z',
    updated_at: '2026-11-20T00:00:00.000Z',
  };
  return {
    ticket,
    run,
    tasks: [],
    sagaSteps: opts.sagaSteps ?? [],
    approvals: opts.approvals ?? [],
    customerHandoff: opts.withHandoff
      ? {
          handoff_id: 'HO-1',
          session_id: 'S1',
          token_hash: 'hash',
          demo_handoff_token: 'tok',
          run_id: 'RUN-1',
          master_cif_id: 'CIF-1',
          target_account_id: 'ACC-B',
          source_account_id: 'ACC-A',
          status: 'PENDING',
          new_phone_input: null,
          otp_verified: false,
          biometric_verified: false,
          failed_attempts: 0,
          expires_at: '2026-11-20T01:00:00.000Z',
          completed_at: null,
        }
      : null,
    auditLogs: opts.auditLogs ?? [],
    policyEvaluation: null,
    viewerRole: 'CSKH_TIER1',
    outbox: opts.outbox,
    visionResults: opts.visionResults,
  };
}

function approval(decision: Approval['decision']): Approval {
  return {
    approval_id: `APR-${decision}`,
    session_id: 'S1',
    run_id: 'RUN-1',
    ticket_id: 'TCK-1',
    approver_id: 'staff-1',
    approver_role: 'CSKH_TIER1',
    decision,
    approved_plan_json: [],
    idempotency_key: `approve:RUN-1:${decision}`,
    note: null,
    signed_at: '2026-11-20T00:10:00.000Z',
  };
}

function sagaStep(
  index: number,
  status: SagaStepStatus,
  actionName = `STEP_${index}`,
  result: Record<string, unknown> | null = null,
): SagaStep {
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

function vision(target: VisionTarget, status: VisionStatus): VisionResult {
  return {
    runId: 'RUN-1',
    taskId: `TSK-${target}-${status}`,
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
    createdAt: '2026-11-20T00:00:00.000Z',
    confirmedAt: status === 'CONFIRMED' ? '2026-11-20T00:05:00.000Z' : null,
    confirmedBy: status === 'CONFIRMED' ? 'staff-1' : null,
  };
}

function audit(action: string): AuditLog {
  return {
    audit_id: `AUD-${action}`,
    session_id: 'S1',
    run_id: 'RUN-1',
    task_id: null,
    actor_type: 'AGENT_2_SAGA',
    actor_id: 'saga',
    action,
    detail_json: {},
    prev_hash: 'a',
    entry_hash: 'b',
    created_at: '2026-11-20T00:20:00.000Z',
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

describe('playbook step lists', () => {
  it('has the exact step counts of requirement 4', () => {
    expect(getStepCount(PB1)).toBe(4);
    expect(getStepCount(PB2)).toBe(3);
    expect(getStepCount(PB3)).toBe(4);
    expect(getStepCount(PB4)).toBe(4);
  });

  it('lists the step ids in order', () => {
    expect(getSteps(PB1).map((s) => s.id)).toEqual([...PB1_STEP_IDS]);
    expect(getSteps(PB2).map((s) => s.id)).toEqual([...PB2_STEP_IDS]);
    expect(getSteps(PB3).map((s) => s.id)).toEqual([...PB3_STEP_IDS]);
    expect(getSteps(PB4).map((s) => s.id)).toEqual([...PB4_STEP_IDS]);
  });

  it('gives every step a unique id, a Vietnamese title and a subtitle', () => {
    for (const playbook of PLAYBOOK_ORDER) {
      const steps = getSteps(playbook);
      expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
      for (const step of steps) {
        expect(step.title.length).toBeGreaterThan(0);
        expect(step.subtitle.length).toBeGreaterThan(0);
      }
    }
  });

  it('labels every playbook with its plain name (no PB1 to PB4 tag) and looks steps up by index and id', () => {
    for (const playbook of PLAYBOOK_ORDER) {
      expect(PLAYBOOK_LABELS[playbook].name).toBe(PLAYBOOK_NAMES[playbook]);
      expect(PLAYBOOK_LABELS[playbook].shortName.length).toBeGreaterThan(0);
      expect(PLAYBOOK_LABELS[playbook]).not.toHaveProperty('tag');
    }
    expect(PLAYBOOK_ORDER.map((p) => PLAYBOOK_LABELS[p].name)).toEqual([
      'Hợp nhất ví',
      'Tra soát giao dịch',
      'Chặn tiền lừa đảo',
      'Thừa kế ví',
    ]);
    expect(getStep(PB4, 2)?.id).toBe('estate-notary');
    expect(getStep(PB2, 3)).toBeNull();
    expect(indexOfStep(PB4, 'estate-settle')).toBe(3);
    expect(indexOfStep(PB1, 'estate-settle')).toBe(-1);
  });

  it('clamps step indexes into range', () => {
    expect(clampStepIndex(PB2, -3)).toBe(0);
    expect(clampStepIndex(PB2, 9)).toBe(2);
    expect(clampStepIndex(PB4, 1.8)).toBe(1);
    expect(clampStepIndex(PB4, Number.NaN)).toBe(0);
  });

  it('names the screens in plain Vietnamese (plan 05, section 2)', () => {
    expect(getSteps(PB1).map((s) => s.title)).toEqual([
      'Thông tin ticket',
      'Xem xét và ký duyệt',
      'Thực hiện và khách xác thực',
      'Kết quả',
    ]);
    expect(getSteps(PB2).map((s) => s.title)).toEqual(['Quét ảnh bill (OCR)', 'Đối chiếu 3 bên và duyệt', 'Kết quả']);
    expect(getSteps(PB3).map((s) => s.title)).toEqual([
      'Tiếp nhận báo lừa đảo',
      'Truy vết dòng tiền',
      'Xác nhận phong tỏa',
      'Kết quả và Audit log',
    ]);
    expect(getSteps(PB4).map((s) => s.title)).toEqual([
      'Tiếp nhận và xác minh giấy chứng tử',
      'Tạm khóa ví và thông báo gia đình',
      'Thẩm định văn bản thừa kế',
      'Duyệt chi trả và đóng ví',
    ]);
  });

  it('groups the PB4 screens (hold on 1 and 2, payout on 3 and 4) and leaves the other workflows ungrouped', () => {
    expect(ESTATE_GROUP_LABELS).toEqual({ protect: 'Tạm khóa ví để bảo vệ di sản', payout: 'Chi trả thừa kế' });
    expect(getSteps(PB4).map((s) => s.group)).toEqual([
      ESTATE_GROUP_LABELS.protect,
      ESTATE_GROUP_LABELS.protect,
      ESTATE_GROUP_LABELS.payout,
      ESTATE_GROUP_LABELS.payout,
    ]);
    for (const playbook of [PB1, PB2, PB3]) {
      for (const step of getSteps(playbook)) expect(step.group).toBeUndefined();
    }
  });
});

describe('staff role labels', () => {
  it('show the plain names and hints of plan 05, section 2', () => {
    expect(ROLE_LABELS).toEqual({
      CSKH_TIER1: { title: 'HTKH tuyến dưới', badge: 'Xem thông tin đã che' },
      RISK_OPS_TIER2: { title: 'Risk Ops Hội sở', badge: 'Xem đầy đủ, có ghi Audit log' },
    });
  });

  it('stay equal to the role names kept in lib/copy/terms.ts', () => {
    for (const role of ['CSKH_TIER1', 'RISK_OPS_TIER2'] as const) {
      expect(ROLE_LABELS[role].title).toBe(ROLE_NAMES[role]);
      expect(ROLE_LABELS[role].badge).toBe(ROLE_HINTS[role]);
    }
  });
});

describe('deriveInitialStep', () => {
  it('returns step 0 while the detail is not loaded', () => {
    for (const playbook of PLAYBOOK_ORDER) expect(deriveInitialStep(playbook, null)).toBe(0);
  });

  it('always returns a valid index', () => {
    const everything = makeDetail(PB2, {
      status: 'COMPLETED',
      approvals: [approval('APPROVED')],
      sagaSteps: [sagaStep(1, 'SUCCEEDED')],
    });
    for (const playbook of PLAYBOOK_ORDER) {
      const step = deriveInitialStep(playbook, everything);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(getStepCount(playbook));
    }
  });

  describe('PB1', () => {
    it('fresh run waiting for a decision: case summary', () => {
      expect(deriveInitialStep(PB1, makeDetail(PB1))).toBe(0);
    });

    it('policy block or escalation: approval step', () => {
      expect(deriveInitialStep(PB1, makeDetail(PB1, { status: 'BLOCKED_POLICY' }))).toBe(1);
      expect(deriveInitialStep(PB1, makeDetail(PB1, { status: 'ESCALATED_SCAM' }))).toBe(1);
      expect(deriveInitialStep(PB1, makeDetail(PB1, { approvals: [approval('REJECTED')] }))).toBe(1);
    });

    it('approved, Saga running, rolled back or waiting for the customer: Saga and handoff step', () => {
      expect(deriveInitialStep(PB1, makeDetail(PB1, { approvals: [approval('APPROVED')] }))).toBe(2);
      expect(
        deriveInitialStep(
          PB1,
          makeDetail(PB1, { status: 'EXECUTING_SAGA', sagaSteps: [sagaStep(1, 'SUCCEEDED'), sagaStep(2, 'RUNNING')] }),
        ),
      ).toBe(2);
      expect(deriveInitialStep(PB1, makeDetail(PB1, { status: 'ROLLED_BACK', sagaSteps: [sagaStep(1, 'COMPENSATED')] }))).toBe(2);
      expect(deriveInitialStep(PB1, makeDetail(PB1, { status: 'WAITING_CUSTOMER', withHandoff: true }))).toBe(2);
    });

    it('completed: final result', () => {
      const done = makeDetail(PB1, {
        status: 'COMPLETED',
        approvals: [approval('APPROVED')],
        sagaSteps: [sagaStep(1, 'SUCCEEDED')],
      });
      expect(deriveInitialStep(PB1, done)).toBe(3);
    });
  });

  describe('PB2', () => {
    it('fresh run or unconfirmed OCR: bill step', () => {
      expect(deriveInitialStep(PB2, makeDetail(PB2))).toBe(0);
      expect(deriveInitialStep(PB2, makeDetail(PB2, { visionResults: [vision('PB2_BILL', 'PENDING_CONFIRMATION')] }))).toBe(0);
    });

    it('confirmed OCR: reconciliation and approval step', () => {
      expect(deriveInitialStep(PB2, makeDetail(PB2, { visionResults: [vision('PB2_BILL', 'CONFIRMED')] }))).toBe(1);
    });

    it('approved, Saga running or completed: Saga and audit step', () => {
      const confirmed = [vision('PB2_BILL', 'CONFIRMED')];
      expect(deriveInitialStep(PB2, makeDetail(PB2, { visionResults: confirmed, approvals: [approval('APPROVED')] }))).toBe(2);
      expect(
        deriveInitialStep(PB2, makeDetail(PB2, { visionResults: confirmed, status: 'EXECUTING_SAGA', sagaSteps: [sagaStep(1, 'RUNNING')] })),
      ).toBe(2);
      expect(deriveInitialStep(PB2, makeDetail(PB2, { visionResults: confirmed, status: 'COMPLETED' }))).toBe(2);
    });
  });

  describe('PB3', () => {
    it('fresh run: scam intake step; trace confirmed: money-trail graph', () => {
      expect(deriveInitialStep(PB3, makeDetail(PB3))).toBe(0);
      expect(deriveInitialStep(PB3, makeDetail(PB3, { auditLogs: [audit('TRACE_TARGET_CONFIRMED')] }))).toBe(1);
    });

    it('rejected or blocked: freeze scope step', () => {
      expect(deriveInitialStep(PB3, makeDetail(PB3, { approvals: [approval('REJECTED')] }))).toBe(2);
      expect(deriveInitialStep(PB3, makeDetail(PB3, { status: 'BLOCKED_POLICY' }))).toBe(2);
    });

    it('approved, Saga running or completed: Saga and incident step', () => {
      expect(deriveInitialStep(PB3, makeDetail(PB3, { approvals: [approval('APPROVED')] }))).toBe(3);
      expect(deriveInitialStep(PB3, makeDetail(PB3, { status: 'EXECUTING_SAGA', sagaSteps: [sagaStep(1, 'RUNNING')] }))).toBe(3);
      expect(deriveInitialStep(PB3, makeDetail(PB3, { status: 'COMPLETED' }))).toBe(3);
    });
  });

  describe('PB4', () => {
    const deathConfirmed = vision('PB4_DEATH_CERT', 'CONFIRMED');
    it('the run opened for the payout step starts at the notarized agreement, before any OCR', () => {
      expect(deriveInitialStep(PB4, makeDetail(PB4, { triggerSource: 'ESTATE_PHASE2' }))).toBe(2);
      const submitted = makeDetail(PB4, { triggerSource: 'ESTATE_PHASE2', approvals: [approval('SUBMIT_TO_HQ_LEGAL')] });
      expect(deriveInitialStep(PB4, submitted)).toBe(3);
    });
    const phase1Saga = [
      sagaStep(1, 'SUCCEEDED', 'FREEZE_ESTATE_HOLD'),
      sagaStep(2, 'SUCCEEDED', 'SUSPEND_AUTO_DEBITS_GROUP_2_3'),
      sagaStep(3, 'SUCCEEDED', 'HOLD_LOANS_AND_DISPUTES_GROUP_1_4'),
      sagaStep(4, 'SUCCEEDED', 'RELEASE_ESTATE_OUTBOX'),
    ];

    it('no confirmed death certificate: intake step', () => {
      expect(deriveInitialStep(PB4, makeDetail(PB4))).toBe(0);
      expect(deriveInitialStep(PB4, makeDetail(PB4, { visionResults: [vision('PB4_DEATH_CERT', 'PENDING_CONFIRMATION')] }))).toBe(0);
    });

    it('confirmed death certificate, Phase 1 not approved: Phase 1 hold step', () => {
      expect(deriveInitialStep(PB4, makeDetail(PB4, { visionResults: [deathConfirmed] }))).toBe(1);
    });

    it('Phase 1 approved and Saga running: stays on the Phase 1 hold step', () => {
      const running = makeDetail(PB4, {
        status: 'EXECUTING_SAGA',
        visionResults: [deathConfirmed],
        approvals: [approval('APPROVED')],
        sagaSteps: [sagaStep(1, 'SUCCEEDED', 'FREEZE_ESTATE_HOLD'), sagaStep(2, 'RUNNING', 'SUSPEND_AUTO_DEBITS_GROUP_2_3')],
      });
      expect(deriveInitialStep(PB4, running)).toBe(1);
    });

    it('Phase 1 Saga done (run COMPLETED, outbox released): notarized agreement step', () => {
      const phase1Done = makeDetail(PB4, {
        status: 'COMPLETED',
        visionResults: [deathConfirmed],
        approvals: [approval('APPROVED')],
        sagaSteps: phase1Saga,
        outbox: [outboxRow('BALANCE_CONFIRMATION', 'RELEASED'), outboxRow('FAMILY_NOTICE', 'RELEASED')],
        auditLogs: [audit('ESTATE_PHASE1_COMPLETED')],
      });
      expect(deriveInitialStep(PB4, phase1Done)).toBe(2);
    });

    it('Phase 1 done is also recognised from the released outbox alone', () => {
      const detail = makeDetail(PB4, {
        status: 'COMPLETED',
        visionResults: [deathConfirmed],
        outbox: [outboxRow('FAMILY_NOTICE', 'RELEASED')],
      });
      expect(deriveInitialStep(PB4, detail)).toBe(2);
    });

    it('a PENDING outbox row alone does not count as Phase 1 done', () => {
      const detail = makeDetail(PB4, {
        visionResults: [deathConfirmed],
        outbox: [outboxRow('BALANCE_CONFIRMATION', 'PENDING')],
      });
      expect(deriveInitialStep(PB4, detail)).toBe(1);
    });

    it('notarized result pending confirmation after Phase 1: notarized agreement step', () => {
      const detail = makeDetail(PB4, {
        status: 'COMPLETED',
        visionResults: [deathConfirmed, vision('PB4_NOTARIZED', 'PENDING_CONFIRMATION')],
        sagaSteps: phase1Saga,
      });
      expect(deriveInitialStep(PB4, detail)).toBe(2);
    });

    it('confirmed notarized result, Tier 1 not submitted: notarized step; submitted: settlement step', () => {
      const base = {
        status: 'WAITING_HUMAN' as const,
        visionResults: [deathConfirmed, vision('PB4_NOTARIZED', 'CONFIRMED')],
        sagaSteps: phase1Saga,
      };
      expect(deriveInitialStep(PB4, makeDetail(PB4, { ...base, approvals: [approval('APPROVED')] }))).toBe(2);
      expect(
        deriveInitialStep(PB4, makeDetail(PB4, { ...base, approvals: [approval('APPROVED'), approval('SUBMIT_TO_HQ_LEGAL')] })),
      ).toBe(3);
    });

    it('Phase 2 Saga executing: settlement step', () => {
      const detail = makeDetail(PB4, {
        status: 'EXECUTING_SAGA',
        visionResults: [deathConfirmed, vision('PB4_NOTARIZED', 'CONFIRMED')],
      });
      expect(deriveInitialStep(PB4, detail)).toBe(3);
    });

    it('settled estate (CLOSED_ESTATE_SETTLED): last step, from audit log or Saga result', () => {
      const confirmed = [deathConfirmed, vision('PB4_NOTARIZED', 'CONFIRMED')];
      expect(
        deriveInitialStep(PB4, makeDetail(PB4, { status: 'COMPLETED', visionResults: confirmed, auditLogs: [audit('ESTATE_SETTLED')] })),
      ).toBe(3);
      expect(
        deriveInitialStep(
          PB4,
          makeDetail(PB4, {
            status: 'COMPLETED',
            visionResults: confirmed,
            sagaSteps: [sagaStep(4, 'SUCCEEDED', 'PAY_NET_ESTATE_AND_CLOSE', { accountStatus: 'CLOSED_ESTATE_SETTLED' })],
          }),
        ),
      ).toBe(3);
    });
  });
});
