import type {
  Approval,
  AuditLog,
  ChildRunSummary,
  CustomerHandoff,
  PlaybookType,
  Run,
  RunDetailResponse,
  RunStatus,
  SagaStep,
  SagaStepStatus,
  Task,
  Ticket,
  VisionResult,
} from '@shared/types';

/**
 * Builders of run details for the trace tests (tests/client-trace-*.test.ts). Times are offsets in ms from T0 so a test
 * reads like a timeline: `at(197_000)` is 3 minutes 17 seconds after the ticket was opened.
 */

export const T0 = Date.parse('2026-11-20T03:00:00.000Z');

export const at = (offsetMs: number): string => new Date(T0 + offsetMs).toISOString();

export const RUN_ID = 'RUN-T1';

export function makeTask(over: Partial<Task> & Pick<Task, 'task_id'>): Task {
  return {
    session_id: 'S1',
    run_id: RUN_ID,
    ticket_id: 'TKT-T1',
    task_type: 'FINQL_QUERY',
    step_order: null,
    depends_on_task_id: null,
    status: 'SUCCEEDED',
    requested_by_role: 'CSKH_TIER1',
    sensitivity_level: 'PUBLIC_OPS',
    idempotency_key: `key:${over.task_id}`,
    ai_spec_json: null,
    compiled_finql: null,
    input_payload: null,
    result_payload: null,
    error_code: null,
    error_message: null,
    attempt_count: 1,
    max_retries: 3,
    lease_owner: null,
    lease_expires_at: null,
    latency_ms: null,
    created_at: at(0),
    started_at: null,
    completed_at: null,
    ...over,
  };
}

/** A lookup that ran from `start` to `end` (ms after T0). */
export function lookup(
  id: string,
  start: number,
  end: number,
  over: Partial<Task> = {},
  finql = 'FIND IDENTITY_CLUSTER WHERE phone = "0900000000" DEPTH 1',
): Task {
  return makeTask({
    task_id: id,
    task_type: 'FINQL_QUERY',
    compiled_finql: finql,
    input_payload: { actorId: 'staff-cskh_tier1', source: 'TICKET_CREATE' },
    created_at: at(start),
    started_at: at(start),
    completed_at: at(end),
    ...over,
  });
}

/** The AI text that follows a lookup. */
export function synthesis(id: string, evidenceId: string, start: number, end: number, over: Partial<Task> = {}): Task {
  return makeTask({
    task_id: id,
    task_type: 'COPILOT_SYNTHESIS',
    depends_on_task_id: evidenceId,
    created_at: at(start),
    started_at: at(start),
    completed_at: at(end),
    input_payload: { actorId: 'agent-copilot-synthesis', evidenceTaskId: evidenceId },
    ...over,
  });
}

export function makeStep(
  index: number,
  status: SagaStepStatus,
  actionName: string,
  over: Partial<SagaStep> = {},
): SagaStep {
  return {
    step_id: `STP-${String(index).padStart(2, '0')}${RUN_ID}`.slice(0, 12),
    session_id: 'S1',
    run_id: RUN_ID,
    step_index: index,
    action_name: actionName,
    compensate_action: null,
    status,
    task_id: null,
    idempotency_key: `saga:${RUN_ID}:step:${index}`,
    result_json: null,
    error_code: null,
    started_at: null,
    completed_at: null,
    ...over,
  };
}

export function makeApproval(
  id: string,
  decision: Approval['decision'],
  signedAt: number,
  over: Partial<Approval> = {},
): Approval {
  return {
    approval_id: id,
    session_id: 'S1',
    run_id: RUN_ID,
    ticket_id: 'TKT-T1',
    approver_id: 'staff-cskh_tier1',
    approver_role: 'CSKH_TIER1',
    decision,
    approved_plan_json: [],
    idempotency_key: `approve:${RUN_ID}:${decision}`,
    note: null,
    signed_at: at(signedAt),
    ...over,
  };
}

export function makeHandoff(status: CustomerHandoff['status'], expiresAt: number, over: Partial<CustomerHandoff> = {}): CustomerHandoff {
  return {
    handoff_id: 'HND-T1',
    session_id: 'S1',
    token_hash: 'hash',
    demo_handoff_token: 'tok',
    run_id: RUN_ID,
    master_cif_id: 'CIF-1',
    target_account_id: 'ACC-B',
    source_account_id: 'ACC-A',
    status,
    new_phone_input: null,
    otp_verified: false,
    biometric_verified: false,
    failed_attempts: 0,
    expires_at: at(expiresAt),
    completed_at: null,
    ...over,
  };
}

export function makeAudit(action: string, offsetMs: number, over: Partial<AuditLog> = {}): AuditLog {
  return {
    audit_id: `AUD-${action}-${offsetMs}`,
    session_id: 'S1',
    run_id: RUN_ID,
    task_id: null,
    actor_type: 'AGENT_2_SAGA',
    actor_id: 'saga-orchestrator',
    action,
    detail_json: {},
    prev_hash: 'a'.repeat(64),
    entry_hash: 'b'.repeat(64),
    created_at: at(offsetMs),
    ...over,
  };
}

export interface DetailInput {
  playbook?: PlaybookType;
  status?: RunStatus;
  parentRunId?: string | null;
  runId?: string;
  tasks?: Task[];
  sagaSteps?: SagaStep[];
  approvals?: Approval[];
  handoff?: CustomerHandoff | null;
  auditLogs?: AuditLog[];
  visionResults?: VisionResult[];
  childRuns?: ChildRunSummary[];
  createdAt?: number;
}

export function makeDetail(input: DetailInput = {}): RunDetailResponse {
  const playbook = input.playbook ?? 'PLAYBOOK_1_CONSOLIDATION';
  const runId = input.runId ?? RUN_ID;
  const ticket: Ticket = {
    ticket_id: 'TKT-T1',
    session_id: 'S1',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    playbook_type: playbook,
    status: 'WAITING_HUMAN',
    subject_ref_id: 'CIF-1',
    title: 'Ticket thử',
    description: 'Mô tả thử',
    decision_brief_json: null,
    created_at: at(input.createdAt ?? 0),
  };
  const run: Run = {
    run_id: runId,
    session_id: 'S1',
    ticket_id: 'TKT-T1',
    playbook_type: playbook,
    trigger_source: 'SCENARIO:test',
    initiated_role: 'CSKH_TIER1',
    status: input.status ?? 'WAITING_HUMAN',
    parent_run_id: input.parentRunId ?? null,
    retry_of_run_id: null,
    created_at: at(input.createdAt ?? 0),
    updated_at: at(input.createdAt ?? 0),
  };
  return {
    ticket,
    run,
    tasks: input.tasks ?? [],
    sagaSteps: input.sagaSteps ?? [],
    approvals: input.approvals ?? [],
    customerHandoff: input.handoff ?? null,
    auditLogs: input.auditLogs ?? [],
    policyEvaluation: null,
    viewerRole: 'CSKH_TIER1',
    childRuns: input.childRuns,
    visionResults: input.visionResults,
  };
}

/* ------------------------------------------------------------------ whole runs */

const PB1_ACTIONS: ReadonlyArray<readonly [string, string | null]> = [
  ['LOCK_ACCOUNT_A', 'UNLOCK_ACCOUNT_A'],
  ['INTERNAL_LEDGER_TRANSFER', 'REVERSE_INTERNAL_TRANSFER'],
  ['REVOKE_BANK_TOKENS', 'FLAG_RELINK_NOTICE'],
  ['STAGE_HANDOFF_PENDING_PHONE', 'REVERT_STAGE_AND_TOKEN'],
  ['BIND_NEW_PHONE_ACTIVE', null],
  ['SOFT_CLOSE_ACCOUNT_A', null],
  ['AUDIT_AND_CLOSE_TICKET', null],
];

/** The 7 steps of the consolidation plan, each with its own status and times (ms after T0). */
export function pb1Steps(
  plan: ReadonlyArray<{ status: SagaStepStatus; start?: number; end?: number; error?: string }>,
): SagaStep[] {
  return PB1_ACTIONS.map(([action, undo], i) => {
    const p = plan[i] ?? { status: 'PENDING' as SagaStepStatus };
    return makeStep(i + 1, p.status, action, {
      compensate_action: undo,
      started_at: p.start === undefined ? null : at(p.start),
      completed_at: p.end === undefined ? null : at(p.end),
      error_code: p.error ?? null,
    });
  });
}

/** Opening of every PB1 trace: lookup 0 → 0,8 s, AI text 0,81 → 2,91 s (2,1 s). */
export function pb1Opening(): Task[] {
  return [
    lookup('TSK-A0000001', 0, 800),
    synthesis('TSK-A0000002', 'TSK-A0000001', 810, 2910),
  ];
}

/** Signed 3 min 12 s after the AI text ended; the steps follow within 1.4 s. */
export const PB1_SIGNED = 194_910;
export const PB1_STEP4_END = 196_300;

/** PB1 after the staff signed: steps 1 to 4 done, the customer link waits (steps 5 to 7 not started). */
export function pb1WaitingForCustomer(): RunDetailResponse {
  return makeDetail({
    status: 'WAITING_CUSTOMER',
    tasks: pb1Opening(),
    approvals: [makeApproval('APR-T0000001', 'APPROVED', PB1_SIGNED, { approved_plan_json: PB1_ACTIONS.map(([a]) => a) })],
    sagaSteps: pb1Steps([
      { status: 'SUCCEEDED', start: 195_000, end: 195_300 },
      { status: 'SUCCEEDED', start: 195_300, end: 195_500 },
      { status: 'SUCCEEDED', start: 195_500, end: 195_900 },
      { status: 'SUCCEEDED', start: 195_900, end: PB1_STEP4_END },
    ]),
    handoff: makeHandoff('PENDING', PB1_STEP4_END + 30 * 60 * 1000),
  });
}

/** PB1 finished: the customer verified 3 minutes after the link was made, steps 5 to 7 ran at once. */
export function pb1Completed(): RunDetailResponse {
  const verifiedAt = PB1_STEP4_END + 180_000;
  return makeDetail({
    status: 'COMPLETED',
    tasks: pb1Opening(),
    approvals: [makeApproval('APR-T0000001', 'APPROVED', PB1_SIGNED)],
    sagaSteps: pb1Steps([
      { status: 'SUCCEEDED', start: 195_000, end: 195_300 },
      { status: 'SUCCEEDED', start: 195_300, end: 195_500 },
      { status: 'SUCCEEDED', start: 195_500, end: 195_900 },
      { status: 'SUCCEEDED', start: 195_900, end: PB1_STEP4_END },
      { status: 'SUCCEEDED', start: verifiedAt + 50, end: verifiedAt + 50 },
      { status: 'SUCCEEDED', start: verifiedAt + 90, end: verifiedAt + 90 },
      { status: 'SUCCEEDED', start: verifiedAt + 120, end: verifiedAt + 120 },
    ]),
    handoff: makeHandoff('VERIFIED', PB1_STEP4_END + 30 * 60 * 1000, { completed_at: at(verifiedAt) }),
  });
}

/** PB1 with a fault at step 3: steps 1 and 2 were undone (2 first), step 3 failed, steps 4 to 7 never ran. */
export function pb1Rollback(): RunDetailResponse {
  return makeDetail({
    status: 'ROLLED_BACK',
    tasks: pb1Opening(),
    approvals: [makeApproval('APR-T0000001', 'APPROVED', PB1_SIGNED)],
    sagaSteps: pb1Steps([
      { status: 'COMPENSATED', start: 195_000, end: 195_700 },
      { status: 'COMPENSATED', start: 195_300, end: 195_650 },
      { status: 'FAILED', start: 195_500, end: 195_600, error: 'ERR_BANK_TOKEN_REVOKE_TIMEOUT' },
    ]),
    auditLogs: [
      makeAudit('SAGA_ROLLED_BACK', 195_700, {
        detail_json: {
          reason: 'Simulated fault at Step 3',
          failed_step: 3,
          compensatedSteps: ['INTERNAL_LEDGER_TRANSFER', 'LOCK_ACCOUNT_A'],
        },
      }),
    ],
  });
}
