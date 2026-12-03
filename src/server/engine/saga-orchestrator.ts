import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  EstateAuditResult,
  EstateSettlementEvidence,
  MoneyTrailGraph,
  PlaybookType,
  RunStatus,
  SagaStep,
  TicketStatus,
  Transaction3WayResult,
} from '@shared/types';
import type { EstateSettlementOutcome } from '@server/adapter/interface';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { insertOutboxDraft, releaseOutboxForRun } from '@server/db/repositories/outbox.repo';
import {
  getRun,
  getTicket,
  insertCustomerHandoff,
  insertSagaStep,
  listSagaSteps,
  updateRunStatus,
  updateSagaStep,
  updateTicketStatusForRun,
} from '@server/db/repositories/workflow.repo';
import { buildBalanceConfirmation, buildFamilyNotice, buildSettlementNotice } from './estate-documents';
import { computeEstateSettlementPlan, decideReconcileAction, freezeCandidates } from './policy-engine';
import { openRetryRunInTx } from './retry-service';
import { runOwnsTicket } from './run-context';
import { publishAudit, publishRunUpdated, publishSagaStep } from './run-events';
import { runQueuedTask } from './task-runner';

const SAGA_ACTOR = 'saga-orchestrator';

// =============================================================================
// Plans
// =============================================================================

export interface SagaPlanStepDef {
  stepIndex: number;
  actionName: string;
  compensateAction: string | null;
}

export type SagaPlanId =
  | 'PB1_CONSOLIDATION'
  | 'PB2_RETRY_OR_REFUND'
  | 'PB2_FAKE_BILL'
  | 'PB3_EMERGENCY_FREEZE'
  | 'PB4_PHASE1_HOLD'
  | 'PB4_PHASE2_SETTLE';

const SAGA_PLANS: Readonly<Record<SagaPlanId, readonly SagaPlanStepDef[]>> = {
  PB1_CONSOLIDATION: [
    { stepIndex: 1, actionName: 'LOCK_ACCOUNT_A', compensateAction: 'UNLOCK_ACCOUNT_A' },
    { stepIndex: 2, actionName: 'INTERNAL_LEDGER_TRANSFER', compensateAction: 'REVERSE_INTERNAL_TRANSFER' },
    { stepIndex: 3, actionName: 'REVOKE_BANK_TOKENS', compensateAction: 'FLAG_RELINK_NOTICE' },
    { stepIndex: 4, actionName: 'STAGE_HANDOFF_PENDING_PHONE', compensateAction: 'REVERT_STAGE_AND_TOKEN' },
    { stepIndex: 5, actionName: 'BIND_NEW_PHONE_ACTIVE', compensateAction: null },
    { stepIndex: 6, actionName: 'SOFT_CLOSE_ACCOUNT_A', compensateAction: null },
    { stepIndex: 7, actionName: 'AUDIT_AND_CLOSE_TICKET', compensateAction: null },
  ],
  PB2_RETRY_OR_REFUND: [
    { stepIndex: 1, actionName: 'EXECUTE_RECONCILE_DECISION', compensateAction: null },
    { stepIndex: 2, actionName: 'AUDIT_AND_CLOSE_TICKET', compensateAction: null },
  ],
  PB2_FAKE_BILL: [
    { stepIndex: 1, actionName: 'CONFIRM_FAKE_BILL_NO_CORE_WRITE', compensateAction: null },
    { stepIndex: 2, actionName: 'AUDIT_AND_CLOSE_TICKET', compensateAction: null },
  ],
  // A freeze is never undone because a later report step failed: no compensation.
  PB3_EMERGENCY_FREEZE: [
    { stepIndex: 1, actionName: 'EMERGENCY_FREEZE_OUTBOUND', compensateAction: null },
    { stepIndex: 2, actionName: 'ISSUE_INCIDENT_REPORT', compensateAction: null },
  ],
  // Phase 1 (reversible). Steps 1–3 are recorded from one atomic adapter call; Step 4 is the Outbox release.
  PB4_PHASE1_HOLD: [
    { stepIndex: 1, actionName: 'FREEZE_ESTATE_HOLD', compensateAction: 'REVERT_ESTATE_HOLD' },
    { stepIndex: 2, actionName: 'SUSPEND_AUTO_DEBITS_GROUP_2_3', compensateAction: 'RESTORE_AUTO_DEBITS_GROUP_2_3' },
    { stepIndex: 3, actionName: 'HOLD_LOANS_AND_DISPUTES_GROUP_1_4', compensateAction: 'RELEASE_HOLD_GROUP_1_4' },
    { stepIndex: 4, actionName: 'RELEASE_ESTATE_OUTBOX', compensateAction: null },
  ],
  // Phase 2 (irreversible). One atomic settlement; the 4 steps are its visible parts, so no compensation.
  PB4_PHASE2_SETTLE: [
    { stepIndex: 1, actionName: 'LIQUIDATE_SAVINGS_TO_ESTATE', compensateAction: null },
    { stepIndex: 2, actionName: 'DEDUCT_PARTNER_LOANS_WITHIN_ESTATE', compensateAction: null },
    { stepIndex: 3, actionName: 'CANCEL_AUTO_DEBITS_AND_TOKENS', compensateAction: null },
    { stepIndex: 4, actionName: 'PAY_NET_ESTATE_AND_CLOSE', compensateAction: null },
  ],
};

const DEFAULT_PLAN_BY_PLAYBOOK: Readonly<Record<PlaybookType, SagaPlanId>> = {
  PLAYBOOK_1_CONSOLIDATION: 'PB1_CONSOLIDATION',
  PLAYBOOK_2_RECONCILE: 'PB2_RETRY_OR_REFUND',
  PLAYBOOK_3_SCAM_FREEZE: 'PB3_EMERGENCY_FREEZE',
  PLAYBOOK_4_ESTATE: 'PB4_PHASE1_HOLD',
};

/** Estate-hold steps share one physical revert; compensating any of them restores all of Phase 1. */
const ESTATE_HOLD_ACTIONS = new Set(['FREEZE_ESTATE_HOLD', 'SUSPEND_AUTO_DEBITS_GROUP_2_3', 'HOLD_LOANS_AND_DISPUTES_GROUP_1_4']);

function isPlaybookType(value: SagaPlanId | PlaybookType): value is PlaybookType {
  return value in DEFAULT_PLAN_BY_PLAYBOOK;
}

/** A playbook name selects its default plan (PB4 → Phase 1). */
export function buildSagaPlan(planOrPlaybook: SagaPlanId | PlaybookType): SagaPlanStepDef[] {
  const planId = isPlaybookType(planOrPlaybook) ? DEFAULT_PLAN_BY_PLAYBOOK[planOrPlaybook] : planOrPlaybook;
  return SAGA_PLANS[planId].map((s) => ({ ...s }));
}

/** One Saga per run: if the run already has steps they are returned unchanged (approval replay). */
export function initializeSagaSteps(
  db: Database.Database,
  sessionId: string,
  runId: string,
  planOrPlaybook: SagaPlanId | PlaybookType,
): SagaStep[] {
  db.transaction(() => {
    if (listSagaSteps(db, sessionId, runId).length > 0) return;
    for (const def of buildSagaPlan(planOrPlaybook)) {
      insertSagaStep(db, {
        sessionId,
        stepId: `STP-${crypto.randomUUID().slice(0, 8)}`,
        runId,
        stepIndex: def.stepIndex,
        actionName: def.actionName,
        compensateAction: def.compensateAction,
        idempotencyKey: `saga:${runId}:step:${def.stepIndex}`,
      });
    }
  })();
  return listSagaSteps(db, sessionId, runId);
}

// =============================================================================
// Step recording & failure handling
// =============================================================================

/** A step failure with a stable error code (adapter errors already carry one as their message). */
export class SagaStepFault extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'SagaStepFault';
  }
}

function errorCodeOf(err: unknown): string {
  if (err instanceof SagaStepFault) return err.code;
  if (err instanceof Error && /^ERR_[A-Z0-9_]+$/.test(err.message)) return err.message;
  return 'ERR_SAGA_STEP_FAILED';
}

interface StepRecorder {
  /** DB write only; safe inside a transaction. */
  write(stepIndex: number, status: SagaStep['status'], opts?: { result?: Record<string, unknown>; errorCode?: string }): void;
  /** Publishes the stored step over SSE; call after the write committed. */
  publish(stepIndex: number): void;
  record(stepIndex: number, status: SagaStep['status'], opts?: { result?: Record<string, unknown>; errorCode?: string }): void;
}

function createStepRecorder(db: Database.Database, sessionId: string, runId: string): StepRecorder {
  const stepId = (stepIndex: number): string => {
    const step = listSagaSteps(db, sessionId, runId).find((s) => s.step_index === stepIndex);
    if (!step) throw new SagaStepFault('ERR_SAGA_STEP_MISSING', `Saga step ${stepIndex} missing on run ${runId}`);
    return step.step_id;
  };
  const write: StepRecorder['write'] = (stepIndex, status, opts) => {
    const now = new Date().toISOString();
    updateSagaStep(
      db,
      sessionId,
      { stepId: stepId(stepIndex) },
      {
        status,
        resultJson: opts?.result ?? null,
        errorCode: opts?.errorCode ?? null,
        startedAt: now,
        completedAt: status === 'SUCCEEDED' || status === 'FAILED' ? now : null,
      },
    );
  };
  const publish: StepRecorder['publish'] = (stepIndex) => publishSagaStep(db, sessionId, runId, stepId(stepIndex));
  return {
    write,
    publish,
    record(stepIndex, status, opts) {
      write(stepIndex, status, opts);
      publish(stepIndex);
    },
  };
}

/** Marks the failing step, then compensates every earlier SUCCEEDED step in reverse (k-1 → 1). */
async function failSaga(
  db: Database.Database,
  sessionId: string,
  runId: string,
  steps: StepRecorder,
  failedStepIndex: number,
  err: unknown,
): Promise<void> {
  const code = errorCodeOf(err);
  try {
    steps.record(failedStepIndex, 'FAILED', { errorCode: code });
  } catch (markErr) {
    console.error(`[Saga] Could not mark step ${failedStepIndex} of ${runId} as FAILED:`, markErr);
  }
  const reason = err instanceof SagaStepFault ? err.message : `${code} at step ${failedStepIndex}`;
  await compensateSagaFromStep(db, sessionId, runId, failedStepIndex, reason);
}

/**
 * Final run status; only a run that owns its ticket moves it (see `runOwnsTicket`: root runs and the
 * PB4 Phase 2 run). A completed PB3 child closes the ticket its PB1 parent handed over to it
 * (parent ESCALATED_SCAM, ticket ESCALATED): nothing else is left to decide on that ticket.
 */
function finishRun(
  db: Database.Database,
  sessionId: string,
  runId: string,
  runStatus: RunStatus,
  ticketStatus: TicketStatus,
): void {
  db.transaction(() => {
    updateRunStatus(db, sessionId, runId, runStatus, new Date().toISOString());
    const finishedRun = getRun(db, sessionId, runId);
    if (!finishedRun) return;
    if (runOwnsTicket(finishedRun)) {
      updateTicketStatusForRun(db, sessionId, runId, ticketStatus);
    } else if (
      finishedRun.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE' &&
      runStatus === 'COMPLETED' &&
      finishedRun.parent_run_id !== null &&
      getRun(db, sessionId, finishedRun.parent_run_id)?.status === 'ESCALATED_SCAM' &&
      getTicket(db, sessionId, finishedRun.ticket_id)?.status === 'ESCALATED'
    ) {
      updateTicketStatusForRun(db, sessionId, runId, 'RESOLVED');
    }
  })();
  publishRunUpdated(db, sessionId, runId);
}

// =============================================================================
// Startup recovery support (see saga-recovery.ts)
// =============================================================================

interface PlanOutcome {
  /** Last step the staff-approved part of the plan runs (PB1 stops at 4; the customer does 5–7). */
  lastStaffStep: number;
  runStatus: RunStatus;
  ticketStatus: TicketStatus;
  compensable: boolean;
}

const PLAN_OUTCOMES: Readonly<Record<SagaPlanId, PlanOutcome>> = {
  PB1_CONSOLIDATION: { lastStaffStep: 4, runStatus: 'WAITING_CUSTOMER', ticketStatus: 'WAITING_CUSTOMER', compensable: true },
  PB2_RETRY_OR_REFUND: { lastStaffStep: 2, runStatus: 'COMPLETED', ticketStatus: 'RESOLVED', compensable: false },
  PB2_FAKE_BILL: { lastStaffStep: 2, runStatus: 'COMPLETED', ticketStatus: 'RESOLVED', compensable: false },
  PB3_EMERGENCY_FREEZE: { lastStaffStep: 2, runStatus: 'COMPLETED', ticketStatus: 'RESOLVED', compensable: false },
  PB4_PHASE1_HOLD: { lastStaffStep: 4, runStatus: 'COMPLETED', ticketStatus: 'WAITING_CUSTOMER', compensable: true },
  PB4_PHASE2_SETTLE: { lastStaffStep: 4, runStatus: 'COMPLETED', ticketStatus: 'RESOLVED', compensable: false },
};

/** Plan a run's stored steps belong to (each plan has a distinct Step 1), or null without steps. */
export function sagaPlanOf(steps: readonly SagaStep[]): SagaPlanId | null {
  const first = steps.find((s) => s.step_index === 1)?.action_name;
  if (!first) return null;
  const match = (Object.keys(SAGA_PLANS) as SagaPlanId[]).find((id) => SAGA_PLANS[id][0].actionName === first);
  return match ?? null;
}

export function planOutcome(planId: SagaPlanId): PlanOutcome {
  return PLAN_OUTCOMES[planId];
}

/** Records the plan's final run/ticket status for a Saga whose staff steps all SUCCEEDED. */
export function finishRecoveredSaga(db: Database.Database, sessionId: string, runId: string, planId: SagaPlanId): void {
  const outcome = PLAN_OUTCOMES[planId];
  finishRun(db, sessionId, runId, outcome.runStatus, outcome.ticketStatus);
}

/** Marks a step SUCCEEDED (startup recovery: the effect committed but the step write did not). */
export function markStepSucceeded(db: Database.Database, sessionId: string, runId: string, stepIndex: number): void {
  updateSagaStep(db, sessionId, { runId, stepIndex }, { status: 'SUCCEEDED', completedAt: new Date().toISOString() });
}

function sagaAudit(
  db: Database.Database,
  sessionId: string,
  runId: string,
  action: string,
  detail: Record<string, unknown>,
): void {
  const audit = appendAuditLog(db, { sessionId, runId, actorType: 'AGENT_2_SAGA', actorId: SAGA_ACTOR, action, detail });
  publishAudit(sessionId, runId, audit);
}

/**
 * Work after the Saga's last effect committed (closing steps, audit, final status). It must never
 * trigger compensation: undoing a released document or a settled estate would be wrong. A failure
 * is audited and rethrown, leaving the run visibly in EXECUTING_SAGA for Ops.
 */
function finalizeSaga(db: Database.Database, sessionId: string, runId: string, fn: () => void): void {
  try {
    fn();
  } catch (err) {
    console.error(`[Saga] Finalization failed on run ${runId}:`, err);
    sagaAudit(db, sessionId, runId, 'SAGA_FINALIZATION_FAILED', { error_code: errorCodeOf(err) });
    throw err;
  }
}

export async function compensateSagaFromStep(
  db: Database.Database,
  sessionId: string,
  runId: string,
  failedStepIndex: number,
  reason: string,
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = listSagaSteps(db, sessionId, runId);
  const succeededBefore = steps
    .filter((s) => s.step_index < failedStepIndex && s.status === 'SUCCEEDED' && s.compensate_action)
    .sort((a, b) => b.step_index - a.step_index);

  for (const step of succeededBefore) {
    updateSagaStep(db, sessionId, { stepId: step.step_id }, { status: 'COMPENSATING' });

    if (step.action_name === 'INTERNAL_LEDGER_TRANSFER' && step.result_json?.ledgerEntryId) {
      await adapter.reverseInternalTransfer(
        String(step.result_json.ledgerEntryId),
        `comp:${runId}:step:${step.step_index}`,
      );
    } else if (step.action_name === 'LOCK_ACCOUNT_A' && step.result_json?.sourceAccountId) {
      await adapter.unlockAccount(
        String(step.result_json.sourceAccountId),
        `comp:${runId}:step:${step.step_index}`,
      );
    } else if (step.action_name === 'STAGE_HANDOFF_PENDING_PHONE' && step.result_json?.targetAccountId) {
      await adapter.unlockAccount(
        String(step.result_json.targetAccountId),
        `comp:${runId}:step:${step.step_index}`,
      );
    } else if (ESTATE_HOLD_ACTIONS.has(step.action_name) && step.result_json?.accountId) {
      // One shared key: the first estate step compensated performs the revert, the rest replay it.
      await adapter.revertEstateHoldAndRestoreAutoDebits(String(step.result_json.accountId), `comp:${runId}:estate-hold`);
    }

    updateSagaStep(db, sessionId, { stepId: step.step_id }, { status: 'COMPENSATED', completedAt: new Date().toISOString() });
    publishSagaStep(db, sessionId, runId, step.step_id);
  }

  // ROLLED_BACK, its audit row and the retry run commit together: a rolled-back run always has a way on.
  const { retry, audits } = db
    .transaction(() => {
      updateRunStatus(db, sessionId, runId, 'ROLLED_BACK', new Date().toISOString());
      const rolledBack = getRun(db, sessionId, runId);
      const rollbackAudit = appendAuditLog(db, {
        sessionId,
        runId,
        actorType: 'AGENT_2_SAGA',
        actorId: SAGA_ACTOR,
        action: 'SAGA_ROLLED_BACK',
        detail: { reason, failed_step: failedStepIndex, compensatedSteps: succeededBefore.map((s) => s.action_name) },
      });
      const opened = rolledBack ? openRetryRunInTx(db, sessionId, rolledBack) : null;
      // Everything is restored. The retry run re-reads the evidence (INVESTIGATING → WAITING_HUMAN);
      // without one, the ticket simply needs a staff decision again.
      if (rolledBack && runOwnsTicket(rolledBack)) {
        updateTicketStatusForRun(db, sessionId, runId, opened ? 'INVESTIGATING' : 'WAITING_HUMAN');
      }
      return { retry: opened, audits: [rollbackAudit, ...(opened?.audits ?? [])] };
    })
    .immediate();

  for (const audit of audits) publishAudit(sessionId, audit.run_id, audit);
  publishRunUpdated(db, sessionId, runId);
  if (retry?.created) {
    publishRunUpdated(db, sessionId, retry.retryRunId);
    if (retry.evidenceTaskId) await runQueuedTask(db, sessionId, retry.evidenceTaskId);
  }
}

// =============================================================================
// Playbook 1 — Soft-Consolidation (Phase 1 by staff, Phase 2 by the customer)
// =============================================================================

export async function runPlaybook1Phase1(
  db: Database.Database,
  sessionId: string,
  runId: string,
  params: {
    masterCifId: string;
    sourceAccountId: string;
    targetAccountId: string;
    amountVnd: number;
    simulateFaultAtStep?: number;
  },
): Promise<{ demoHandoffToken?: string }> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = createStepRecorder(db, sessionId, runId);
  let current = 1;
  let plainToken = '';

  try {
    // Sequential Step-Chaining: Step 1 -> Step 2 -> Step 3 -> Step 4
    steps.record(1, 'RUNNING');
    await adapter.lockAccountForMigration(params.sourceAccountId, `pb1:${runId}:step1`);
    steps.record(1, 'SUCCEEDED', { result: { sourceAccountId: params.sourceAccountId } });

    current = 2;
    steps.record(2, 'RUNNING');
    const transfer = await adapter.executeInternalTransfer(
      params.sourceAccountId,
      params.targetAccountId,
      params.amountVnd,
      `pb1:${runId}:step2`,
    );
    steps.record(2, 'SUCCEEDED', { result: { ledgerEntryId: transfer.ledgerEntryId, amountVnd: params.amountVnd } });

    current = 3;
    steps.record(3, 'RUNNING');
    if (params.simulateFaultAtStep === 3) {
      throw new SagaStepFault('ERR_BANK_TOKEN_REVOKE_TIMEOUT', 'Simulated fault at Step 3');
    }
    const revoked = await adapter.revokeBankTokens(params.sourceAccountId, `pb1:${runId}:step3`);
    steps.record(3, 'SUCCEEDED', { result: { revokedCount: revoked.revokedCount } });

    current = 4;
    steps.record(4, 'RUNNING');
    await adapter.stageAccountPendingPhone(params.targetAccountId, `pb1:${runId}:step4`);
    plainToken = crypto.randomBytes(16).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    insertCustomerHandoff(db, {
      sessionId,
      handoffId: `HND-${crypto.randomUUID().slice(0, 8)}`,
      tokenHash,
      demoHandoffToken: plainToken,
      runId,
      masterCifId: params.masterCifId,
      targetAccountId: params.targetAccountId,
      sourceAccountId: params.sourceAccountId,
      expiresAt,
    });

    steps.record(4, 'SUCCEEDED', {
      result: { targetAccountId: params.targetAccountId, demo_handoff_token: plainToken },
    });
  } catch (err) {
    await failSaga(db, sessionId, runId, steps, current, err);
    return {};
  }

  // Phase 1 done: the customer completes Steps 5–7 through the Handoff link (TTL 30 minutes).
  finalizeSaga(db, sessionId, runId, () => finishRun(db, sessionId, runId, 'WAITING_CUSTOMER', 'WAITING_CUSTOMER'));
  return { demoHandoffToken: plainToken };
}

export async function completePlaybook1Phase2(
  db: Database.Database,
  sessionId: string,
  runId: string,
  params: { sourceAccountId: string; targetAccountId: string; newPhone: string },
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = createStepRecorder(db, sessionId, runId);

  await adapter.bindNewPhoneAndActivate(params.targetAccountId, params.newPhone, `pb1:${runId}:step5`);
  steps.record(5, 'SUCCEEDED');

  await adapter.softCloseConsolidatedAccount(
    params.sourceAccountId,
    params.targetAccountId,
    `pb1:${runId}:step6`,
  );
  steps.record(6, 'SUCCEEDED');

  sagaAudit(db, sessionId, runId, 'CONSOLIDATION_COMPLETED', {
    sourceAccountId: params.sourceAccountId,
    targetAccountId: params.targetAccountId,
  });

  steps.record(7, 'SUCCEEDED');
  finishRun(db, sessionId, runId, 'COMPLETED', 'RESOLVED');
}

// =============================================================================
// Playbook 2 — 3-Way Reconcile: idempotent retry/refund, or Fake Bill with no Core write
// =============================================================================

function buildFakeBillMerchantWarning(txnId: string): string {
  return (
    `Kính gửi Quý Chủ quán, mã giao dịch ${txnId} trên ảnh chuyển khoản không tồn tại trong Sổ cái MoMo ` +
    '(NOT_FOUND_IN_LEDGER). Quý Chủ quán vui lòng không giao hàng hoặc xác nhận thanh toán dựa trên ảnh chụp màn hình; ' +
    'chỉ xác nhận khi nhận được thông báo biến động số dư chính thức trên ứng dụng MoMo.'
  );
}

export async function runPlaybook2Reconcile(
  db: Database.Database,
  sessionId: string,
  runId: string,
  recon: Transaction3WayResult,
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = createStepRecorder(db, sessionId, runId);
  let closingDetail: Record<string, unknown>;

  try {
    steps.record(1, 'RUNNING');
    if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
      // Ledger evidence is the verdict; nothing is written to the Fintech Core.
      const merchantWarningDraft = buildFakeBillMerchantWarning(recon.txn_id);
      sagaAudit(db, sessionId, runId, 'FAKE_BILL_CONFIRMED', {
        txn_id: recon.txn_id,
        ledger_evidence: 'NOT_FOUND_IN_LEDGER',
        core_writes: 0,
        merchant_warning_draft: merchantWarningDraft,
      });
      steps.record(1, 'SUCCEEDED', { result: { txnId: recon.txn_id, coreWrites: 0, merchantWarningDraft } });
      closingDetail = { txn_id: recon.txn_id, outcome: 'FAKE_BILL_WARNING_ISSUED' };
    } else {
      const { record } = recon;
      const action = decideReconcileAction(record);
      if (!action) {
        throw new SagaStepFault('ERR_RECONCILE_NOTHING_TO_EXECUTE', `Transaction ${record.txn_id} is already reconciled`);
      }
      const receipt = await adapter.executeRefundOrSettlementRetry(record.txn_id, action, `pb2:${runId}:step1`);
      steps.record(1, 'SUCCEEDED', {
        result: { txnId: record.txn_id, action, amountVnd: record.amount_vnd, receiptId: receipt.receiptId },
      });
      closingDetail = { txn_id: record.txn_id, outcome: action, receipt_id: receipt.receiptId };
    }
  } catch (err) {
    await failSaga(db, sessionId, runId, steps, 1, err);
    return;
  }

  finalizeSaga(db, sessionId, runId, () => {
    steps.record(2, 'RUNNING');
    sagaAudit(db, sessionId, runId, 'RECONCILE_CASE_CLOSED', closingDetail);
    steps.record(2, 'SUCCEEDED', { result: closingDetail });
    finishRun(db, sessionId, runId, 'COMPLETED', 'RESOLVED');
  });
}

// =============================================================================
// Playbook 3 — EMERGENCY_FREEZE of the flagged money-trail accounts
// =============================================================================

export async function runPlaybook3EmergencyFreeze(
  db: Database.Database,
  sessionId: string,
  runId: string,
  graph: MoneyTrailGraph,
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = createStepRecorder(db, sessionId, runId);
  let frozenIds: string[];

  try {
    steps.record(1, 'RUNNING');
    // Defense in depth: the scope guard already keeps sensitive accounts out of PB3 traces.
    const sensitive = new Set((await adapter.listSensitiveIdentifiers()).accountIds.map((id) => id.toUpperCase()));
    const candidates = freezeCandidates(graph);
    const targets = candidates.filter((id) => !sensitive.has(id.toUpperCase()));
    ({ frozenIds } = await adapter.freezeAccountsEmergency(targets, 'PB3_EMERGENCY_FREEZE', `pb3:${runId}:step1`));
    steps.record(1, 'SUCCEEDED', {
      result: { frozenIds, excludedSensitiveCount: candidates.length - targets.length },
    });
  } catch (err) {
    await failSaga(db, sessionId, runId, steps, 1, err);
    return;
  }

  finalizeSaga(db, sessionId, runId, () => {
    steps.record(2, 'RUNNING');
    const incidentReportId = `INC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    sagaAudit(db, sessionId, runId, 'EMERGENCY_FREEZE_EXECUTED', {
      incident_report_id: incidentReportId,
      root_account_id: graph.rootAccountId,
      edge_count: graph.edges.length,
      frozen_ids: frozenIds,
    });
    steps.record(2, 'SUCCEEDED', { result: { incidentReportId, frozenCount: frozenIds.length } });
    finishRun(db, sessionId, runId, 'COMPLETED', 'RESOLVED');
  });
}

// =============================================================================
// Playbook 4 — Digital Estate: Phase 1 hold + Transactional Outbox, Phase 2 settlement
// =============================================================================

/**
 * Transactional Outbox release for PB4 Phase 1 Step 4: PENDING → RELEASED only when Steps 1–3 of the
 * run are SUCCEEDED. Call it inside the transaction that records Step 4.
 */
export function releaseEstateOutbox(
  db: Database.Database,
  sessionId: string,
  runId: string,
): { releasedCount: number; releasedAt: string } {
  const statusByIndex = new Map(listSagaSteps(db, sessionId, runId).map((s) => [s.step_index, s.status]));
  const notReady = [1, 2, 3].filter((i) => statusByIndex.get(i) !== 'SUCCEEDED');
  if (notReady.length > 0) {
    throw new SagaStepFault('ERR_OUTBOX_GUARD', `Outbox release blocked: steps ${notReady.join(', ')} not SUCCEEDED`);
  }
  const releasedAt = new Date().toISOString();
  return { releasedCount: releaseOutboxForRun(db, sessionId, runId, releasedAt), releasedAt };
}

/**
 * Phase 1 (reversible, after 1-click Tier 1 approval). One atomic adapter call puts the wallet on
 * FROZEN_ESTATE_HOLD and suspends/holds every obligation; Steps 1–3 are recorded from its result.
 * The official documents are drafted PENDING in the same transaction as Step 3 and released only by
 * Step 4, after re-checking that Steps 1–3 SUCCEEDED. A failure reverts the hold and releases nothing.
 */
export async function runEstatePhase1Hold(
  db: Database.Database,
  sessionId: string,
  runId: string,
  params: { accountId: string; audit: EstateAuditResult; simulateFaultAtStep?: number },
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = createStepRecorder(db, sessionId, runId);
  const fault = (stepIndex: number) => {
    if (params.simulateFaultAtStep === stepIndex) {
      throw new SagaStepFault('ERR_ESTATE_HOLD_TIMEOUT', `Simulated fault at Step ${stepIndex}`);
    }
  };
  const { accountId, audit } = params;
  let current = 1;
  let holdCounts: { suspendedCount: number; heldObligationsCount: number };

  try {
    steps.record(1, 'RUNNING');
    fault(1);
    const hold = await adapter.freezeEstateHoldAndSuspendAutoDebits(accountId, `pb4p1:${runId}:hold`);
    steps.record(1, 'SUCCEEDED', { result: { accountId, accountStatus: 'FROZEN_ESTATE_HOLD' } });

    current = 2;
    steps.record(2, 'RUNNING');
    fault(2);
    steps.record(2, 'SUCCEEDED', {
      result: {
        accountId,
        suspendedCount: hold.suspendedCount,
        categories: ['AUTO_DEBIT_BANK', 'RECURRING_SUBSCRIPTION'],
        obligationStatus: 'SUSPENDED_ESTATE',
      },
    });

    current = 3;
    steps.record(3, 'RUNNING');
    const draftedAt = new Date().toISOString();
    db.transaction(() => {
      insertOutboxDraft(db, {
        sessionId,
        outboxId: `OBX-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        runId,
        kind: 'BALANCE_CONFIRMATION',
        payload: buildBalanceConfirmation(audit, accountId, draftedAt),
        idempotencyKey: `outbox:${runId}:BALANCE_CONFIRMATION`,
        createdAt: draftedAt,
      });
      insertOutboxDraft(db, {
        sessionId,
        outboxId: `OBX-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        runId,
        kind: 'FAMILY_NOTICE',
        payload: buildFamilyNotice(audit, draftedAt),
        idempotencyKey: `outbox:${runId}:FAMILY_NOTICE`,
        createdAt: draftedAt,
      });
      fault(3); // throwing here rolls the drafts back together with Step 3
      steps.write(3, 'SUCCEEDED', {
        result: {
          accountId,
          heldObligationsCount: hold.heldObligationsCount,
          categories: ['PARTNER_LOAN', 'PENDING_DISPUTE_FEE'],
          outboxDrafts: ['BALANCE_CONFIRMATION', 'FAMILY_NOTICE'],
        },
      });
    }).immediate();
    steps.publish(3);

    current = 4;
    steps.record(4, 'RUNNING');
    db.transaction(() => {
      const released = releaseEstateOutbox(db, sessionId, runId);
      steps.write(4, 'SUCCEEDED', { result: released });
    }).immediate();
    holdCounts = hold;
  } catch (err) {
    await failSaga(db, sessionId, runId, steps, current, err);
    return;
  }

  // Documents are released: from here on nothing may revert the hold.
  finalizeSaga(db, sessionId, runId, () => {
    steps.publish(4);
    sagaAudit(db, sessionId, runId, 'ESTATE_PHASE1_COMPLETED', {
      account_id: accountId,
      suspended_count: holdCounts.suspendedCount,
      held_obligations_count: holdCounts.heldObligationsCount,
      outbox_released: ['BALANCE_CONFIRMATION', 'FAMILY_NOTICE'],
    });
    // The family now gathers the notarized agreement (≥ 15 days of notice) for Phase 2.
    finishRun(db, sessionId, runId, 'COMPLETED', 'WAITING_CUSTOMER');
  });
}

/**
 * Phase 2 (irreversible, after Tier 1 submission and a different Tier 2 signer). The settlement is one
 * atomic adapter transaction, so a failure leaves nothing to compensate. The settlement notice goes
 * through the Outbox: drafted with Steps 1–3, released with Step 4.
 */
export async function runEstatePhase2Settlement(
  db: Database.Database,
  sessionId: string,
  runId: string,
  params: { accountId: string; audit: EstateAuditResult; evidence: EstateSettlementEvidence },
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = createStepRecorder(db, sessionId, runId);
  const { accountId, evidence } = params;
  const plan = computeEstateSettlementPlan(params.audit);
  let outcome: EstateSettlementOutcome;

  try {
    steps.record(1, 'RUNNING');
    outcome = await adapter.settleEstateAndSoftClose(
      {
        accountId,
        heirs: evidence.heirs,
        noticeStartDate: evidence.noticeStartDate,
        notarizedDate: evidence.notarizedDate,
      },
      `pb4p2:${runId}:settle`,
    );
  } catch (err) {
    // The atomic settlement wrote nothing; the run ends ROLLED_BACK with nothing to compensate.
    await failSaga(db, sessionId, runId, steps, 1, err);
    return;
  }

  // The estate is settled (irreversible): record the visible steps and release the notice.
  finalizeSaga(db, sessionId, runId, () => {
    const draftedAt = new Date().toISOString();
    db.transaction(() => {
      steps.write(1, 'SUCCEEDED', { result: { accountId, totalEstateAssetsVnd: outcome.totalEstateAssetsVnd } });
      steps.write(2, 'SUCCEEDED', { result: { deductedDebtVnd: outcome.deductedDebtVnd, capApplied: plan.capApplied } });
      steps.write(3, 'SUCCEEDED', { result: { cancelledLinksCount: outcome.cancelledLinksCount } });
      insertOutboxDraft(db, {
        sessionId,
        outboxId: `OBX-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        runId,
        kind: 'SETTLEMENT_NOTICE',
        payload: buildSettlementNotice({ accountId, evidence, outcome, capApplied: plan.capApplied, issuedAt: draftedAt }),
        idempotencyKey: `outbox:${runId}:SETTLEMENT_NOTICE`,
        createdAt: draftedAt,
      });
    }).immediate();
    for (const i of [1, 2, 3]) steps.publish(i);

    db.transaction(() => {
      const released = releaseEstateOutbox(db, sessionId, runId);
      steps.write(4, 'SUCCEEDED', {
        result: {
          netPayoutVnd: outcome.netPayoutVnd,
          holdVnd: outcome.holdVnd,
          accountStatus: 'CLOSED_ESTATE_SETTLED',
          ...released,
        },
      });
    }).immediate();
    steps.publish(4);

    sagaAudit(db, sessionId, runId, 'ESTATE_SETTLED', {
      account_id: accountId,
      total_estate_assets_vnd: outcome.totalEstateAssetsVnd,
      deducted_debt_vnd: outcome.deductedDebtVnd,
      hold_vnd: outcome.holdVnd,
      net_payout_vnd: outcome.netPayoutVnd,
      heir_count: evidence.heirs.length,
    });
    finishRun(db, sessionId, runId, 'COMPLETED', 'RESOLVED');
  });
}
