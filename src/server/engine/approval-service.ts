import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  Approval,
  ApproveRunRequest,
  ApproveRunResponse,
  AuditLog,
  EstateAuditResult,
  EstateSettlementEvidence,
  IdentityClusterResult,
  MoneyTrailGraph,
  PlaybookType,
  Run,
  StaffRole,
  Transaction3WayResult,
} from '@shared/types';
import { can, PERMISSION_MATRIX, type PermissionAction } from '@shared/permissions';
import { SCENARIO_DEFINITIONS, type ScenarioDefinition } from '@server/adapter/sandbox/scenarios';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import {
  findApprovalByDecision,
  getApprovalByIdempotencyKey,
  getHandoffByRun,
  getRun,
  insertApproval,
  listTasks,
  updateRunStatus,
  updateTicketStatusForRun,
} from '@server/db/repositories/workflow.repo';
import { deriveConsolidationPlan, type ConsolidationPlan } from './policy-engine';
import { evaluateRunPolicy, latestEvidenceTask, runOwnsTicket, type RunPolicyView } from './run-context';
import { publishAudit, publishRunUpdated } from './run-events';
import {
  buildSagaPlan,
  initializeSagaSteps,
  runEstatePhase1Hold,
  runEstatePhase2Settlement,
  runPlaybook1Phase1,
  runPlaybook2Reconcile,
  runPlaybook3EmergencyFreeze,
  type SagaPlanId,
} from './saga-orchestrator';
import { WorkflowError } from './workflow-error';

export interface StaffActor {
  sessionId: string;
  role: StaffRole;
  actorId: string;
}

type Decision = ApproveRunRequest['decision'];

export interface ApproveRunInput {
  decision: Decision;
  idempotencyKey: string;
  note?: string;
}

interface DecisionPlan {
  /** Permission the caller's role must hold (shared `permissions.ts`). */
  action: PermissionAction;
  /** Saga started once the decision is recorded; null records the decision only. */
  saga: SagaPlanId | null;
  /** APPROVED / SUBMIT must pass the server-side policy re-check; a human may always reject. */
  requiresPolicy: boolean;
}

type SagaInput =
  | { plan: 'PB1_CONSOLIDATION'; consolidation: ConsolidationPlan; simulateFaultAtStep?: number }
  | { plan: 'PB2_RETRY_OR_REFUND' | 'PB2_FAKE_BILL'; recon: Transaction3WayResult }
  | { plan: 'PB3_EMERGENCY_FREEZE'; graph: MoneyTrailGraph }
  | { plan: 'PB4_PHASE1_HOLD'; accountId: string; audit: EstateAuditResult; simulateFaultAtStep?: number }
  | { plan: 'PB4_PHASE2_SETTLE'; accountId: string; audit: EstateAuditResult; evidence: EstateSettlementEvidence };

type EstateAccountLookup = { ok: true; accountId: string } | { ok: false; reason: string } | null;

type Claim =
  | { kind: 'replay'; response: ApproveRunResponse }
  | { kind: 'claimed'; approvalId: string; saga: SagaInput | null; audit: AuditLog };

// -----------------------------------------------------------------------------
// Decision routing
// -----------------------------------------------------------------------------

function approveActionFor(playbook: PlaybookType, estatePhase2: boolean): PermissionAction {
  switch (playbook) {
    case 'PLAYBOOK_1_CONSOLIDATION':
      return 'APPROVE_PB1_PHASE1';
    case 'PLAYBOOK_2_RECONCILE':
      return 'APPROVE_PB2';
    case 'PLAYBOOK_3_SCAM_FREEZE':
      return 'APPROVE_PB3_EMERGENCY_FREEZE';
    case 'PLAYBOOK_4_ESTATE':
      return estatePhase2 ? 'SIGN_PB4_PHASE2_PAYOUT' : 'APPROVE_PB4_PHASE1';
  }
}

function sagaPlanFor(playbook: PlaybookType, view: RunPolicyView): SagaPlanId {
  switch (playbook) {
    case 'PLAYBOOK_1_CONSOLIDATION':
      return 'PB1_CONSOLIDATION';
    case 'PLAYBOOK_2_RECONCILE':
      return view.evidenceTask?.result_payload?.reconciliationStatus === 'NOT_FOUND_IN_LEDGER'
        ? 'PB2_FAKE_BILL'
        : 'PB2_RETRY_OR_REFUND';
    case 'PLAYBOOK_3_SCAM_FREEZE':
      return 'PB3_EMERGENCY_FREEZE';
    case 'PLAYBOOK_4_ESTATE':
      return view.estatePhase === 'PHASE_2' ? 'PB4_PHASE2_SETTLE' : 'PB4_PHASE1_HOLD';
  }
}

function planDecision(run: Run, view: RunPolicyView, decision: Decision, submission: Approval | null): DecisionPlan {
  const estatePhase2 = view.estatePhase === 'PHASE_2';
  switch (decision) {
    case 'APPROVED':
      return {
        action: approveActionFor(run.playbook_type, estatePhase2),
        saga: sagaPlanFor(run.playbook_type, view),
        requiresPolicy: true,
      };
    case 'SUBMIT_TO_HQ_LEGAL':
      if (run.playbook_type !== 'PLAYBOOK_4_ESTATE') {
        throw new WorkflowError(
          409,
          'ERR_DECISION_NOT_APPLICABLE',
          'Bước trình hồ sơ lên Risk Ops Hội sở chỉ dùng cho ticket thừa kế ví, ở giai đoạn chi trả thừa kế.',
        );
      }
      if (!estatePhase2) {
        throw new WorkflowError(
          409,
          'ERR_OCR_NOT_CONFIRMED',
          'Chưa có văn bản công chứng nào được nhân viên xác nhận sau khi quét OCR, nên chưa thể trình hồ sơ lên Risk Ops Hội sở.',
        );
      }
      return { action: 'SUBMIT_TO_HQ_LEGAL', saga: null, requiresPolicy: true };
    case 'REJECTED':
      // Rejecting needs the permission of the decision being rejected.
      return {
        action:
          run.playbook_type === 'PLAYBOOK_4_ESTATE' && estatePhase2 && !submission
            ? 'SUBMIT_TO_HQ_LEGAL'
            : approveActionFor(run.playbook_type, estatePhase2),
        saga: null,
        requiresPolicy: false,
      };
    case 'ESCALATE_TO_RISK':
      return { action: 'ESCALATE_TO_RISK_REVIEW', saga: null, requiresPolicy: false };
  }
}

/** `simulateFaultAtStep` of the 1-click scenario that created the run (`trigger_source = SCENARIO:<id>`). */
function scenarioFaultStep(run: Run): number | undefined {
  // The demo fault shows the rollback once; the retry run after it must be able to succeed.
  if (run.retry_of_run_id !== null) return undefined;
  const match = /^SCENARIO:(.+)$/.exec(run.trigger_source);
  if (!match) return undefined;
  const scenarios: Record<string, ScenarioDefinition | undefined> = SCENARIO_DEFINITIONS;
  return scenarios[match[1]]?.simulateFaultAtStep;
}

function buildSagaInput(
  run: Run,
  view: RunPolicyView,
  plan: SagaPlanId,
  estateAccount: EstateAccountLookup,
): SagaInput {
  const raw = view.evidenceTask?.result_payload;
  if (!raw) throw new WorkflowError(409, 'ERR_POLICY_NOT_READY', 'Chưa có kết quả tra cứu dữ liệu để lập các bước thực hiện.');

  switch (plan) {
    case 'PB1_CONSOLIDATION': {
      const planned = deriveConsolidationPlan(raw as unknown as IdentityClusterResult);
      if (!planned.ok) throw new WorkflowError(409, planned.code, planned.reason);
      return { plan, consolidation: planned.plan, simulateFaultAtStep: scenarioFaultStep(run) };
    }
    case 'PB2_RETRY_OR_REFUND':
    case 'PB2_FAKE_BILL':
      return { plan, recon: raw as unknown as Transaction3WayResult };
    case 'PB3_EMERGENCY_FREEZE':
      return { plan, graph: raw as unknown as MoneyTrailGraph };
    case 'PB4_PHASE1_HOLD':
    case 'PB4_PHASE2_SETTLE': {
      if (!estateAccount) throw new WorkflowError(409, 'ERR_POLICY_NOT_READY', 'Chưa có kết quả kiểm kê di sản.');
      if (!estateAccount.ok) throw new WorkflowError(409, 'ERR_ESTATE_ACCOUNT_UNRESOLVED', estateAccount.reason);
      const audit = raw as unknown as EstateAuditResult;
      if (plan === 'PB4_PHASE1_HOLD') {
        return { plan, accountId: estateAccount.accountId, audit, simulateFaultAtStep: scenarioFaultStep(run) };
      }
      if (!view.estateEvidence) {
        throw new WorkflowError(409, 'ERR_OCR_NOT_CONFIRMED', 'Chưa có văn bản công chứng đã được xác nhận để chi trả thừa kế.');
      }
      return { plan, accountId: estateAccount.accountId, audit, evidence: view.estateEvidence.evidence };
    }
  }
}

/**
 * The deceased's wallet, via the adapter (Zero-Invasion). Release 1.0 settles exactly one wallet:
 * the Điều 615 debt cap applies to the whole estate, so per-wallet settlement of several wallets
 * could deduct a different amount than the policy showed.
 */
async function resolveEstateAccount(db: Database.Database, sessionId: string, run: Run): Promise<EstateAccountLookup> {
  const evidence = latestEvidenceTask(listTasks(db, sessionId, { runId: run.run_id }), run.playbook_type);
  const audit = evidence?.result_payload as unknown as EstateAuditResult | undefined;
  if (!audit?.nationalIdOrCif) return null;
  const scope = await createFintechAdapter(db, sessionId).resolveSubjectScope(audit.nationalIdOrCif);
  if (scope.accountIds.length !== 1) {
    return {
      ok: false,
      reason: `Phiên bản hiện tại chỉ chi trả thừa kế được cho đúng một ví của người đã mất, nhưng khách này có ${scope.accountIds.length} ví.`,
    };
  }
  return { ok: true, accountId: scope.accountIds[0] };
}

/**
 * A repeated approve returns the first approval (and, for PB1, the plaintext Handoff token), so it is
 * a read of that decision: only the role that made it may replay it. Checked before anything is
 * returned, so a different role cannot use a replay to bypass `can()`.
 */
function assertReplayAllowed(db: Database.Database, actor: StaffActor, run: Run, prior: Approval): void {
  // The original role may always see its own decision again (even if the phase moved on since).
  if (actor.role === prior.approver_role) return;

  // Any other role must hold the permission the decision needed (e.g. Tier 2 may replay a Tier 1 PB2 approval).
  let action: PermissionAction | null = null;
  try {
    const view = evaluateRunPolicy(run, listTasks(db, actor.sessionId, { runId: run.run_id }));
    const submission = findApprovalByDecision(db, actor.sessionId, run.run_id, 'SUBMIT_TO_HQ_LEGAL');
    action = planDecision(run, view, prior.decision, submission).action;
  } catch {
    action = null; // the decision no longer maps to an action: fail closed
  }
  if (action !== null && can(actor.role, action)) return;

  throw new WorkflowError(
    403,
    'ERR_ROLE_FORBIDDEN',
    action ? PERMISSION_MATRIX[action].deniedReason : 'Quyết định này đã được ghi nhận bởi một vai trò khác.',
    { role: actor.role, decision: prior.decision, action, reason: 'REPLAY_ROLE_MISMATCH' },
  );
}

function replayResponse(db: Database.Database, sessionId: string, run: Run, prior: Approval): ApproveRunResponse {
  const handoff = run.playbook_type === 'PLAYBOOK_1_CONSOLIDATION' ? getHandoffByRun(db, sessionId, run.run_id) : null;
  return {
    approvalId: prior.approval_id,
    runStatus: run.status,
    deduplicated: true,
    ...(handoff?.status === 'PENDING' && handoff.demo_handoff_token
      ? { demoHandoffToken: handoff.demo_handoff_token }
      : {}),
  };
}

// -----------------------------------------------------------------------------
// Claim: every check and the decision record in one IMMEDIATE transaction
// -----------------------------------------------------------------------------

function claimDecision(
  db: Database.Database,
  actor: StaffActor,
  runId: string,
  input: ApproveRunInput,
  estateAccount: EstateAccountLookup,
): Claim {
  const sessionId = actor.sessionId;
  const run = getRun(db, sessionId, runId);
  if (!run) throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');

  // (a) Idempotency: the same key, or the same decision already recorded on this run (double-click).
  const byKey = getApprovalByIdempotencyKey(db, sessionId, input.idempotencyKey);
  if (byKey) {
    if (byKey.run_id !== run.run_id || byKey.decision !== input.decision) {
      throw new WorkflowError(
        409,
        'ERR_IDEMPOTENCY_KEY_REUSED',
        'Yêu cầu này trùng mã với một quyết định khác đã được ghi nhận.',
        { runId: byKey.run_id, decision: byKey.decision },
      );
    }
    assertReplayAllowed(db, actor, run, byKey);
    return { kind: 'replay', response: replayResponse(db, sessionId, run, byKey) };
  }
  const prior = findApprovalByDecision(db, sessionId, run.run_id, input.decision);
  if (prior) {
    assertReplayAllowed(db, actor, run, prior);
    return { kind: 'replay', response: replayResponse(db, sessionId, run, prior) };
  }

  const view = evaluateRunPolicy(run, listTasks(db, sessionId, { runId }));
  const submission = findApprovalByDecision(db, sessionId, runId, 'SUBMIT_TO_HQ_LEGAL');
  const plan = planDecision(run, view, input.decision, submission);

  // (c) RBAC from the shared matrix.
  if (!can(actor.role, plan.action)) {
    throw new WorkflowError(403, 'ERR_ROLE_FORBIDDEN', PERMISSION_MATRIX[plan.action].deniedReason, {
      action: plan.action,
      role: actor.role,
    });
  }

  // (b) Only a run waiting for a human can be decided.
  if (run.status !== 'WAITING_HUMAN') {
    throw new WorkflowError(
      409,
      'ERR_RUN_NOT_APPROVABLE',
      'Ticket này hiện không chờ quyết định ký duyệt nên không nhận thêm quyết định.',
      { status: run.status },
    );
  }

  // (b) The server re-runs the policy the approver saw; it never trusts the client's view.
  if (plan.requiresPolicy) {
    if (!view.policy) {
      throw new WorkflowError(409, 'ERR_POLICY_NOT_READY', 'Chưa có kết quả tra cứu dữ liệu để kiểm tra điều kiện.');
    }
    if (!view.policy.allowedToExecute) {
      throw new WorkflowError(409, 'ERR_POLICY_BLOCKED', view.policy.blockers.join(' ') || view.policy.recommendedAction, {
        tier: view.policy.tier,
        blockers: view.policy.blockers,
        errorCodes: view.policy.errorCodes ?? [],
      });
    }
  }

  // (d) Maker-checker: the Phase 2 payout needs a Tier 1 submission by somebody else.
  if (input.decision === 'APPROVED' && plan.action === 'SIGN_PB4_PHASE2_PAYOUT') {
    if (!submission) {
      throw new WorkflowError(
        409,
        'ERR_MAKER_CHECKER',
        'HTKH tuyến dưới cần xác nhận đủ chứng từ và trình hồ sơ lên Risk Ops Hội sở trước khi Hội sở ký duyệt chi trả.',
      );
    }
    if (submission.approver_id === actor.actorId) {
      throw new WorkflowError(409, 'ERR_MAKER_CHECKER', 'Người ký duyệt phải khác người đã trình hồ sơ.');
    }
  }

  const sagaInput = plan.saga ? buildSagaInput(run, view, plan.saga, estateAccount) : null;
  const approvedPlan = plan.saga
    ? initializeSagaSteps(db, sessionId, runId, plan.saga).map((s) => s.action_name)
    : input.decision === 'SUBMIT_TO_HQ_LEGAL'
      ? buildSagaPlan('PB4_PHASE2_SETTLE').map((s) => s.actionName)
      : [];

  const now = new Date().toISOString();
  const approvalId = `APR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  insertApproval(db, {
    sessionId,
    approvalId,
    runId,
    ticketId: run.ticket_id,
    approverId: actor.actorId,
    approverRole: actor.role,
    decision: input.decision,
    approvedPlan,
    idempotencyKey: input.idempotencyKey,
    note: input.note ?? null,
    signedAt: now,
  });
  // The free-text note stays on the approval row only: audit_logs is readable by Tier 1.
  const audit = appendAuditLog(db, {
    sessionId,
    runId,
    actorType: 'HUMAN_STAFF',
    actorId: actor.actorId,
    action: `HUMAN_${input.decision}`,
    detail: {
      approvalId,
      role: actor.role,
      permission: plan.action,
      approved_plan: approvedPlan,
      ...(view.estateEvidence ? { evidence_task_id: view.estateEvidence.taskId } : {}),
    },
  });

  if (plan.saga) {
    updateRunStatus(db, sessionId, runId, 'EXECUTING_SAGA', now);
  } else if (input.decision === 'REJECTED') {
    updateRunStatus(db, sessionId, runId, 'COMPLETED', now);
    if (runOwnsTicket(run)) updateTicketStatusForRun(db, sessionId, runId, 'RESOLVED');
  } else if (input.decision === 'ESCALATE_TO_RISK' && runOwnsTicket(run)) {
    updateTicketStatusForRun(db, sessionId, runId, 'ESCALATED');
  }

  return { kind: 'claimed', approvalId, saga: sagaInput, audit };
}

async function executeSaga(
  db: Database.Database,
  sessionId: string,
  runId: string,
  input: SagaInput,
): Promise<{ demoHandoffToken?: string }> {
  switch (input.plan) {
    case 'PB1_CONSOLIDATION':
      return runPlaybook1Phase1(db, sessionId, runId, { ...input.consolidation, simulateFaultAtStep: input.simulateFaultAtStep });
    case 'PB2_RETRY_OR_REFUND':
    case 'PB2_FAKE_BILL':
      await runPlaybook2Reconcile(db, sessionId, runId, input.recon);
      return {};
    case 'PB3_EMERGENCY_FREEZE':
      await runPlaybook3EmergencyFreeze(db, sessionId, runId, input.graph);
      return {};
    case 'PB4_PHASE1_HOLD':
      await runEstatePhase1Hold(db, sessionId, runId, {
        accountId: input.accountId,
        audit: input.audit,
        simulateFaultAtStep: input.simulateFaultAtStep,
      });
      return {};
    case 'PB4_PHASE2_SETTLE':
      await runEstatePhase2Settlement(db, sessionId, runId, {
        accountId: input.accountId,
        audit: input.audit,
        evidence: input.evidence,
      });
      return {};
  }
}

/**
 * Startup recovery: re-runs the approved Saga of an interrupted run from its stored evidence. Every
 * adapter write is idempotent by a run-scoped key, so effects that already committed are replayed
 * from `executed_idempotency_keys`, never applied twice.
 */
export async function resumeApprovedSaga(
  db: Database.Database,
  sessionId: string,
  run: Run,
  planId: SagaPlanId,
): Promise<void> {
  const view = evaluateRunPolicy(run, listTasks(db, sessionId, { runId: run.run_id }));
  const estateAccount = run.playbook_type === 'PLAYBOOK_4_ESTATE' ? await resolveEstateAccount(db, sessionId, run) : null;
  await executeSaga(db, sessionId, run.run_id, buildSagaInput(run, view, planId, estateAccount));
}

/**
 * POST /api/runs/:runId/approve. Replays (same key, or same decision on the run) return the first
 * approval with `deduplicated: true` and never start a second Saga.
 */
export async function approveRun(
  db: Database.Database,
  actor: StaffActor,
  runId: string,
  input: ApproveRunInput,
): Promise<ApproveRunResponse> {
  const run = getRun(db, actor.sessionId, runId);
  if (!run) throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');

  // Adapter reads are async, so they run before the synchronous claim (which re-checks everything).
  const estateAccount =
    run.playbook_type === 'PLAYBOOK_4_ESTATE' && input.decision === 'APPROVED'
      ? await resolveEstateAccount(db, actor.sessionId, run)
      : null;

  const claim = db.transaction(() => claimDecision(db, actor, runId, input, estateAccount)).immediate();
  if (claim.kind === 'replay') return claim.response;

  publishAudit(actor.sessionId, runId, claim.audit);
  publishRunUpdated(db, actor.sessionId, runId);

  const outcome = claim.saga ? await executeSaga(db, actor.sessionId, runId, claim.saga) : {};
  const finalStatus = getRun(db, actor.sessionId, runId)?.status ?? run.status;
  return {
    approvalId: claim.approvalId,
    runStatus: finalStatus,
    ...(outcome.demoHandoffToken ? { demoHandoffToken: outcome.demoHandoffToken } : {}),
  };
}
