import { describe, expect, it } from 'vitest';
import type { AuditLog, Run, RunDetailResponse, RunStatus, SagaStep, Task, TaskStatus } from '../src/shared/types';
// Client unit tests (design.md: `tests/client-*.test.ts`) test pure client modules on purpose, so the
// server/test import restriction is lifted for this import. Relative path because the server/test
// tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  buildDangerFlags,
  evaluateFreezeGate,
  FREEZE_LABEL,
  frozenAccountIds,
  incidentReportId,
  NO_TARGET_REASON,
  summarizeChain,
  traceState,
  triggerSourceLabel,
  type FreezeGateInput,
} from '../src/client/components/wizard/steps/pb3/pb3-logic';
// eslint-disable-next-line no-restricted-imports
import { composeScamIntake, createDefaultIntakeDraft, hasLongDigits, validateIntakeDraft } from '../src/client/components/wizard/steps/pb3/pb3-intake';
// eslint-disable-next-line no-restricted-imports
import { describeMoneyTrail } from '../src/client/components/wizard/steps/pb3/pb3-trail-text';
// eslint-disable-next-line no-restricted-imports
import { buildTrailModel } from '../src/client/components/case/playbooks/money-trail-model';

const NOW = '2026-01-01T00:00:00.000Z';

function makeRun(status: RunStatus): Run {
  return {
    run_id: 'RUN-PB3',
    session_id: 's',
    ticket_id: 'TCK-1',
    playbook_type: 'PLAYBOOK_3_SCAM_FREEZE',
    trigger_source: 'ESCALATED_FROM_ATO',
    initiated_role: 'CSKH_TIER1',
    status,
    parent_run_id: 'RUN-PB1',
    retry_of_run_id: null,
    created_at: NOW,
    updated_at: NOW,
  };
}

function finqlTask(status: TaskStatus, payload: Record<string, unknown> | null): Task {
  return {
    task_id: `T-${status}`,
    session_id: 's',
    run_id: 'RUN-PB3',
    ticket_id: 'TCK-1',
    task_type: 'FINQL_QUERY',
    step_order: null,
    depends_on_task_id: null,
    status,
    requested_by_role: 'CSKH_TIER1',
    sensitivity_level: 'PUBLIC_OPS',
    idempotency_key: `k-${status}`,
    ai_spec_json: null,
    compiled_finql: 'TRACE MONEY_TRAIL FROM ACC-1',
    input_payload: null,
    result_payload: payload,
    error_code: null,
    error_message: null,
    attempt_count: 0,
    max_retries: 3,
    lease_owner: null,
    lease_expires_at: null,
    latency_ms: null,
    created_at: NOW,
    started_at: null,
    completed_at: null,
  } as Task;
}

function sagaStep(index: number, result: Record<string, unknown> | null, status: SagaStep['status'] = 'SUCCEEDED'): SagaStep {
  return {
    step_id: `S-${index}`,
    session_id: 's',
    run_id: 'RUN-PB3',
    step_index: index,
    action_name: `STEP_${index}`,
    compensate_action: null,
    status,
    task_id: null,
    idempotency_key: `sk-${index}`,
    result_json: result,
    error_code: null,
    started_at: null,
    completed_at: null,
  };
}

function audit(id: string, prev: string, entry: string, action = 'FINQL_EXECUTED', detail: Record<string, unknown> = {}): AuditLog {
  return {
    audit_id: id,
    session_id: 's',
    run_id: 'RUN-PB3',
    task_id: null,
    actor_type: 'AGENT_2_SAGA',
    actor_id: 'agent',
    action,
    detail_json: detail,
    prev_hash: prev,
    entry_hash: entry,
    created_at: NOW,
  };
}

function makeDetail(overrides: {
  status?: RunStatus;
  tasks?: Task[];
  sagaSteps?: SagaStep[];
  auditLogs?: AuditLog[];
}): RunDetailResponse {
  return {
    run: makeRun(overrides.status ?? 'WAITING_HUMAN'),
    tasks: overrides.tasks ?? [],
    sagaSteps: overrides.sagaSteps ?? [],
    auditLogs: overrides.auditLogs ?? [],
    approvals: [],
  } as unknown as RunDetailResponse;
}

const TRAIL = { rootAccountId: 'ACC-V', edges: [], flaggedAccountIds: [] };

describe('traceState', () => {
  it('is READY once a money-trail result exists, RUNNING while FinQL tasks are active', () => {
    expect(traceState(makeDetail({ tasks: [finqlTask('SUCCEEDED', TRAIL)] }))).toBe('READY');
    expect(traceState(makeDetail({ tasks: [finqlTask('RUNNING', null)] }))).toBe('RUNNING');
    expect(traceState(makeDetail({ tasks: [finqlTask('QUEUED', null)] }))).toBe('RUNNING');
  });

  it('is FAILED when every FinQL task was rejected, MISSING when nothing ran', () => {
    expect(traceState(makeDetail({ tasks: [finqlTask('FAILED_VALIDATION', null)] }))).toBe('FAILED');
    expect(traceState(makeDetail({ status: 'WAITING_HUMAN' }))).toBe('MISSING');
    expect(traceState(makeDetail({ status: 'INVESTIGATING' }))).toBe('RUNNING');
  });
});

describe('triggerSourceLabel', () => {
  it('names the two PB3 origins and keeps unknown values as they are', () => {
    expect(triggerSourceLabel('ESCALATED_FROM_ATO')).toContain('chiếm đoạt tài khoản');
    expect(triggerSourceLabel('POST_MORTEM_DRAINING_ALERT')).toContain('tử vong');
    expect(triggerSourceLabel('SOMETHING_ELSE')).toBe('SOMETHING_ELSE');
  });
});

describe('evaluateFreezeGate', () => {
  const base: FreezeGateInput = {
    runStatus: 'WAITING_HUMAN',
    roleAllowed: true,
    approveLock: null,
    approvedAlready: false,
    traceRunning: false,
    targetCount: 2,
    sending: false,
  };

  it('enables the danger-toned freeze action for Tier 2 with eligible targets', () => {
    const gate = evaluateFreezeGate(base);
    expect(gate).toMatchObject({ mode: 'APPROVE', label: FREEZE_LABEL, tone: 'danger', disabled: false, loading: false });
  });

  it('disables it for Tier 1 with the permission reason, before any policy reason', () => {
    const reason = 'Cần Risk Ops Hội sở ký duyệt việc khóa chiều tiền ra.';
    const gate = evaluateFreezeGate({ ...base, roleAllowed: false, approveLock: reason });
    expect(gate.disabled).toBe(true);
    expect(gate.disabledReason).toBe(reason);
    expect(gate.tone).toBe('danger');
  });

  it('disables it on a policy block and on an empty scope', () => {
    expect(evaluateFreezeGate({ ...base, approveLock: 'ERR_POLICY_BLOCKED: x' }).disabledReason).toBe('ERR_POLICY_BLOCKED: x');
    expect(evaluateFreezeGate({ ...base, targetCount: 0 }).disabledReason).toBe(NO_TARGET_REASON);
  });

  it('shows loading while the decision is in flight', () => {
    expect(evaluateFreezeGate({ ...base, sending: true })).toMatchObject({ loading: true, disabled: false, tone: 'danger' });
  });

  it('falls back to a primary Tiếp tục once the run left WAITING_HUMAN or was approved', () => {
    for (const runStatus of ['EXECUTING_SAGA', 'COMPLETED', 'ROLLED_BACK'] as const) {
      expect(evaluateFreezeGate({ ...base, runStatus })).toMatchObject({ mode: 'ADVANCE', label: 'Tiếp tục', tone: 'primary', disabled: false });
    }
    expect(evaluateFreezeGate({ ...base, approvedAlready: true }).mode).toBe('ADVANCE');
    expect(evaluateFreezeGate({ ...base, runStatus: 'INVESTIGATING' })).toMatchObject({ mode: 'WAIT', disabled: true });
  });
});

describe('incident evidence', () => {
  it('reads frozen ids and the incident id from the Saga steps, else from the audit row', () => {
    const steps = [sagaStep(1, { frozenIds: ['ACC-1', 'ACC-2', 'ACC-1'] }), sagaStep(2, { incidentReportId: 'INC-AB12CD34' })];
    const detail = makeDetail({ sagaSteps: steps });
    expect(frozenAccountIds(detail)).toEqual(['ACC-1', 'ACC-2']);
    expect(incidentReportId(detail)).toBe('INC-AB12CD34');

    const fromAudit = makeDetail({
      auditLogs: [audit('A1', 'h0', 'h1', 'EMERGENCY_FREEZE_EXECUTED', { frozen_ids: ['ACC-9'], incident_report_id: 'INC-ZZ' })],
    });
    expect(frozenAccountIds(fromAudit)).toEqual(['ACC-9']);
    expect(incidentReportId(fromAudit)).toBe('INC-ZZ');
    expect(frozenAccountIds(makeDetail({}))).toEqual([]);
    expect(incidentReportId(makeDetail({}))).toBeNull();
  });
});

describe('summarizeChain', () => {
  it('marks rows that chain to the previous row and counts links to other runs', () => {
    const logs = [audit('A1', 'g', 'h1'), audit('A2', 'h1', 'h2'), audit('A3', 'other', 'h3')];
    const chain = summarizeChain(logs);
    expect(chain.linkedToPrevious).toEqual([false, true, false]);
    expect(chain.crossRunLinks).toBe(1);
    expect(chain.complete).toBe(true);
    expect(summarizeChain([audit('A4', '', 'h')]).complete).toBe(false);
    expect(summarizeChain([])).toEqual({ linkedToPrevious: [], crossRunLinks: 0, complete: true });
  });
});

describe('PB3 intake & narrative helpers', () => {
  it('validates and composes scam intake cleanly and flags long digit runs', () => {
    const draft = createDefaultIntakeDraft();
    expect(validateIntakeDraft(draft).accountId).toBeDefined();
    expect(validateIntakeDraft(draft).description).toBeDefined();

    const valid = {
      ...draft,
      accountId: 'ACC-VICTIM-301',
      amountVndText: '15000000',
      occurredAt: '14:20',
      description: 'Khách báo bị giả danh công an gọi điện lừa chuyển tiền',
    };
    expect(validateIntakeDraft(valid)).toEqual({});
    const composed = composeScamIntake(valid);
    expect(composed.title).toContain('15.000.000đ');
    expect(composed.description).toContain('Tổng đài hotline');

    expect(hasLongDigits('Khách đọc số 0901234567')).toBe(true);
    expect(hasLongDigits('Số tiền 500000đ')).toBe(false);
  });

  it('builds plain-Vietnamese money trail narrative and danger flags', () => {
    const model = buildTrailModel({
      rootAccountId: 'ACC-VICTIM-301',
      flaggedAccountIds: ['ACC-MULE-F1'],
      edges: [
        {
          edge_id: 'E1',
          session_id: 's',
          from_account_id: 'ACC-VICTIM-301',
          to_account_id: 'ACC-MULE-F1',
          amount_vnd: 15_000_000,
          timestamp: NOW,
          device_shared: true,
          target_risk_score: 92,
        },
        {
          edge_id: 'E2',
          session_id: 's',
          from_account_id: 'ACC-MULE-F1',
          to_account_id: 'ACC-MULE-F2',
          amount_vnd: 10_000_000,
          timestamp: NOW,
          device_shared: false,
          target_risk_score: 60,
        },
      ],
      wallets: [
        { account_id: 'ACC-VICTIM-301', holder_name: 'Nguyễn V** A**', phone: '090****301' },
        { account_id: 'ACC-MULE-F1', holder_name: 'Trần T** B**', phone: '091****111' },
      ],
    });
    const narrative = describeMoneyTrail(model);
    expect(narrative.headline).toContain('1 ví nhận có dấu hiệu nguy cơ cao');
    expect(narrative.paragraphs[0]).toContain('Nguyễn V** A**');
    expect(narrative.riskReasons.length).toBeGreaterThanOrEqual(2);

    const f1 = model.nodes.find((n) => n.id === 'ACC-MULE-F1')!;
    expect(buildDangerFlags(f1)).toEqual([
      'Điểm rủi ro cao (92/100)',
      'Dùng chung thiết bị với ví khác',
      'Nhận rồi chuyển tiếp (1 giao dịch ra)',
    ]);
  });
});
