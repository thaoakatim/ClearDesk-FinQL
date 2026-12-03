import type {
  AuditLog,
  HandoffStatus,
  PolicyEvaluationResult,
  RunDetailResponse,
  RunStatus,
  SagaStep,
} from '@shared/types';
// Relative import on purpose: this module is pure and is also type-checked (and unit-tested) by the
// server/test project, whose path map has no `@client/*`.
import { isIdentityClusterPayload, latestFinqlPayload, RUN_STATUS_LABELS } from '../../../../lib/run-rules';

/**
 * Pure decisions behind the four Playbook 1 wizard steps (no React, no DOM; unit-tested in
 * `tests/client-pb1-steps.test.ts`). The step components only render what these functions return.
 */

// -----------------------------------------------------------------------------
// Step 1: case summary
// -----------------------------------------------------------------------------

/** Number of wallets in the latest FIND IDENTITY_CLUSTER result; null while the result is not there yet. */
export function clusterAccountCount(detail: RunDetailResponse): number | null {
  const payload = latestFinqlPayload(detail, isIdentityClusterPayload);
  return payload && Array.isArray(payload.accounts) ? payload.accounts.length : null;
}

// -----------------------------------------------------------------------------
// Step 2: policy and approval
// -----------------------------------------------------------------------------

/** Run states after which a decision was already taken and acted on (so step 2 only lets the user move on). */
const DECIDED_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>([
  'EXECUTING_SAGA',
  'WAITING_CUSTOMER',
  'COMPLETED',
  'ROLLED_BACK',
]);

export type ApprovalPrimaryKind = 'approve' | 'continue' | 'escalate' | 'open-child' | 'blocked';

export interface ApprovalPrimaryInput {
  runStatus: RunStatus;
  /** An `APPROVED` approval exists on the run. */
  approved: boolean;
  /** A `REJECTED` approval exists on the run. */
  rejected: boolean;
  /** Policy tier `AUTO_ESCALATE_ATO` (or the policy carries an escalation). */
  atoEscalation: boolean;
  /** Run id of the existing Playbook 3 child run, if any. */
  childRunId: string | null;
  /** `DecisionOption.lock` of the approve option: role first, then the Policy-as-Code lock. */
  approveLock: string | null;
  /** `permissionLock(role, 'ESCALATE_TO_PB3')`. */
  escalateLock: string | null;
}

export interface ApprovalPrimary {
  kind: ApprovalPrimaryKind;
  label: string;
  disabled: boolean;
  /** Vietnamese reason shown by the action bar when `disabled`. */
  disabledReason: string | undefined;
}

export const APPROVE_LABEL = 'Ký duyệt và thực hiện hợp nhất';
export const CONTINUE_LABEL = 'Tiếp tục';
export const ESCALATE_LABEL = 'Chuyển sang chặn lừa đảo';
export const OPEN_CHILD_LABEL = 'Mở ticket chặn lừa đảo';

/** Why a run cannot receive a decision in this status (null when it can: WAITING_HUMAN). */
export function notApprovableReason(status: RunStatus): string | null {
  switch (status) {
    case 'WAITING_HUMAN':
      return null;
    case 'INVESTIGATING':
      return 'Hệ thống đang kiểm tra thông tin. Vui lòng chờ kết quả trước khi ký duyệt.';
    case 'BLOCKED_POLICY':
      return 'Có điều kiện bắt buộc chưa đạt nên chưa thể ký duyệt hợp nhất.';
    default:
      return `Ticket đang ở trạng thái "${RUN_STATUS_LABELS[status]}" nên không nhận quyết định ký duyệt.`;
  }
}

/** The reason sent to the escalate route (same text as `EscalationCard`). */
export function escalationReason(policy: PolicyEvaluationResult): string {
  return (
    policy.escalation?.reason ??
    policy.blockers[0] ??
    `Điểm nguy cơ chiếm đoạt ${policy.atoRiskScore ?? ''}/100 vượt ngưỡng 80 — cần truy vết dòng tiền.`
  );
}

/** What the primary button of step 2 is, in priority order. */
export function resolveApprovalPrimary(input: ApprovalPrimaryInput): ApprovalPrimary {
  const { runStatus, approved, rejected, atoEscalation, childRunId, approveLock, escalateLock } = input;
  const enabled = (kind: ApprovalPrimaryKind, label: string): ApprovalPrimary => ({
    kind,
    label,
    disabled: false,
    disabledReason: undefined,
  });
  const blocked = (kind: ApprovalPrimaryKind, label: string, reason: string): ApprovalPrimary => ({
    kind,
    label,
    disabled: true,
    disabledReason: reason,
  });

  // Already decided: nothing to sign any more, the user only moves on to read the outcome.
  if (approved || rejected || DECIDED_STATUSES.has(runStatus)) return enabled('continue', CONTINUE_LABEL);

  if (runStatus === 'ESCALATED_SCAM') {
    return childRunId
      ? enabled('open-child', OPEN_CHILD_LABEL)
      : blocked('blocked', APPROVE_LABEL, 'Ticket đã chuyển sang quy trình chặn tiền lừa đảo nên không còn ký duyệt hợp nhất.');
  }

  if (atoEscalation) {
    if (childRunId) return enabled('open-child', OPEN_CHILD_LABEL);
    const reason = escalateLock ?? notApprovableReason(runStatus);
    return reason ? blocked('escalate', ESCALATE_LABEL, reason) : enabled('escalate', ESCALATE_LABEL);
  }

  const statusReason = notApprovableReason(runStatus);
  if (statusReason) return blocked('blocked', APPROVE_LABEL, statusReason);
  if (approveLock) return blocked('blocked', APPROVE_LABEL, approveLock);
  return enabled('approve', APPROVE_LABEL);
}

// -----------------------------------------------------------------------------
// Step 3: execution progress and customer verification
// -----------------------------------------------------------------------------

export type SagaGateKind =
  | 'not-started'
  | 'starting'
  | 'running'
  | 'waiting-customer'
  | 'expiring'
  | 'completed'
  | 'rolled-back'
  | 'rejected'
  | 'other';

export interface SagaGateInput {
  runStatus: RunStatus;
  approved: boolean;
  rejected: boolean;
  handoffStatus: HandoffStatus | null;
}

export interface SagaGate {
  kind: SagaGateKind;
  /** The primary button `Tiếp tục` is enabled. */
  canContinue: boolean;
  /** Work is running or reversing: the step holds the exit guard. */
  running: boolean;
  /** Plain-Vietnamese reason for the disabled button. */
  reason: string | undefined;
}

export const SAGA_RUNNING_REASON = 'Hệ thống đang thực hiện các bước hợp nhất…';

/** When the user may leave step 3. */
export function resolveSagaGate({ runStatus, approved, rejected, handoffStatus }: SagaGateInput): SagaGate {
  const open = (kind: SagaGateKind): SagaGate => ({ kind, canContinue: true, running: false, reason: undefined });
  const wait = (kind: SagaGateKind, reason: string, running: boolean): SagaGate => ({
    kind,
    canContinue: false,
    running,
    reason,
  });

  if (rejected && !approved) return open('rejected');

  switch (runStatus) {
    case 'ROLLED_BACK':
      return open('rolled-back');
    case 'COMPLETED':
      return open('completed');
    case 'WAITING_CUSTOMER':
      // The customer verification link expired and the system is reversing: wait for ROLLED_BACK.
      return handoffStatus === 'EXPIRED'
        ? wait('expiring', 'Liên kết xác thực của khách đã hết hạn, hệ thống đang hoàn lại các bước trước…', true)
        : open('waiting-customer');
    case 'EXECUTING_SAGA':
      return wait('running', SAGA_RUNNING_REASON, true);
    case 'WAITING_HUMAN':
      return approved
        ? wait('starting', 'Hệ thống đang bắt đầu thực hiện…', true)
        : wait('not-started', 'Chưa ký duyệt nên hệ thống chưa thực hiện. Quay lại bước 2 để ký duyệt.', false);
    default:
      return wait('other', `Ticket đang ở trạng thái "${RUN_STATUS_LABELS[runStatus]}" nên chưa thực hiện.`, false);
  }
}

export interface RollbackSummary {
  /** The Saga step that failed (first FAILED by index), if the server recorded one. */
  failedStep: { stepIndex: number; actionName: string; errorCode: string | null } | null;
  /** Compensated steps in the order they were undone (highest index first). */
  compensated: { stepIndex: number; actionName: string; compensateAction: string | null }[];
  /** `reason` of the `SAGA_ROLLED_BACK` audit row. */
  reason: string | null;
  /** The rollback came from the handoff TTL (`Expire Now` or the reaper), not from a step fault. */
  viaExpiry: boolean;
}

export function summarizeRollback(
  steps: readonly SagaStep[],
  auditLogs: readonly AuditLog[],
  handoffStatus: HandoffStatus | null,
): RollbackSummary {
  const failed = [...steps].filter((s) => s.status === 'FAILED').sort((a, b) => a.step_index - b.step_index)[0];
  const compensated = steps
    .filter((s) => s.status === 'COMPENSATED')
    .sort((a, b) => b.step_index - a.step_index)
    .map((s) => ({ stepIndex: s.step_index, actionName: s.action_name, compensateAction: s.compensate_action }));
  const rollbackRow = [...auditLogs].reverse().find((a) => a.action === 'SAGA_ROLLED_BACK');
  const reason = rollbackRow && typeof rollbackRow.detail_json.reason === 'string' ? rollbackRow.detail_json.reason : null;
  const viaExpiry =
    handoffStatus === 'EXPIRED' || auditLogs.some((a) => a.action === 'HANDOFF_TTL_EXPIRED' || a.action === 'SIMULATE_TTL_EXPIRY');
  return {
    failedStep: failed ? { stepIndex: failed.step_index, actionName: failed.action_name, errorCode: failed.error_code } : null,
    compensated,
    reason,
    viaExpiry,
  };
}

// -----------------------------------------------------------------------------
// Step 4: final result
// -----------------------------------------------------------------------------

export type ConsolidationAccountStatus = 'ACTIVE' | 'CLOSED_CONSOLIDATED' | 'LOCKED_FOR_MIGRATION' | 'PENDING_PHONE_BINDING';

export interface ConsolidationOutcome {
  sourceAccountId: string | null;
  targetAccountId: string | null;
  /** Status the Saga left the source wallet (Ví A) in; null while unknown. */
  sourceStatus: ConsolidationAccountStatus | null;
  /** Status the Saga left the target wallet (Ví B) in; null while unknown. */
  targetStatus: ConsolidationAccountStatus | null;
  /** Amount of the internal ledger transfer (Step 2), when the step result carries it. */
  movedVnd: number | null;
  ledgerEntryId: string | null;
  /** The transfer was compensated (rollback), so the money is back on the source wallet. */
  transferReversed: boolean;
  revokedTokenCount: number | null;
}

export interface ConsolidationOutcomeInput {
  sagaSteps: readonly SagaStep[];
  handoff: { source_account_id: string; target_account_id: string } | null;
  runStatus: RunStatus;
}

function stepNamed(steps: readonly SagaStep[], actionName: string): SagaStep | undefined {
  return steps.find((s) => s.action_name === actionName);
}

function stringField(step: SagaStep | undefined, key: string): string | null {
  const value = step?.result_json?.[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

function numberField(step: SagaStep | undefined, key: string): number | null {
  const value = step?.result_json?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Reads the final wallet states and the money moved from the Saga step results (PB1_CONSOLIDATION plan). */
export function deriveConsolidationOutcome({ sagaSteps, handoff, runStatus }: ConsolidationOutcomeInput): ConsolidationOutcome {
  const lock = stepNamed(sagaSteps, 'LOCK_ACCOUNT_A');
  const transfer = stepNamed(sagaSteps, 'INTERNAL_LEDGER_TRANSFER');
  const revoke = stepNamed(sagaSteps, 'REVOKE_BANK_TOKENS');
  const stage = stepNamed(sagaSteps, 'STAGE_HANDOFF_PENDING_PHONE');
  const bind = stepNamed(sagaSteps, 'BIND_NEW_PHONE_ACTIVE');
  const softClose = stepNamed(sagaSteps, 'SOFT_CLOSE_ACCOUNT_A');
  const rolledBack = runStatus === 'ROLLED_BACK';

  let sourceStatus: ConsolidationAccountStatus | null = null;
  if (softClose?.status === 'SUCCEEDED') sourceStatus = 'CLOSED_CONSOLIDATED';
  else if (lock?.status === 'SUCCEEDED') sourceStatus = 'LOCKED_FOR_MIGRATION';
  else if (lock?.status === 'COMPENSATED' || rolledBack) sourceStatus = 'ACTIVE';

  let targetStatus: ConsolidationAccountStatus | null = null;
  if (bind?.status === 'SUCCEEDED') targetStatus = 'ACTIVE';
  else if (stage?.status === 'SUCCEEDED') targetStatus = 'PENDING_PHONE_BINDING';
  else if (stage?.status === 'COMPENSATED' || rolledBack) targetStatus = 'ACTIVE';

  const transferDone = transfer?.status === 'SUCCEEDED' || transfer?.status === 'COMPENSATED';
  return {
    sourceAccountId: stringField(lock, 'sourceAccountId') ?? handoff?.source_account_id ?? null,
    targetAccountId: stringField(stage, 'targetAccountId') ?? handoff?.target_account_id ?? null,
    sourceStatus,
    targetStatus,
    movedVnd: transferDone ? numberField(transfer, 'amountVnd') : null,
    ledgerEntryId: transferDone ? stringField(transfer, 'ledgerEntryId') : null,
    transferReversed: transfer?.status === 'COMPENSATED',
    revokedTokenCount: revoke?.status === 'SUCCEEDED' ? numberField(revoke, 'revokedCount') : null,
  };
}

/** `prev_hash` of the first audit row of a session. */
export const AUDIT_GENESIS_HASH = '0'.repeat(64);

/**
 * `LINKED`: `prev_hash` equals the `entry_hash` of the row before it in the list.
 * `GENESIS`: first row of the session chain. `GAP`: the previous row is not in this list (the audit chain
 * is per session, so rows of another run can sit between two rows of this run).
 */
export type ChainLink = 'LINKED' | 'GENESIS' | 'GAP';

export interface AuditChainRow {
  log: AuditLog;
  link: ChainLink;
}

export interface AuditChainSummary {
  total: number;
  /** The last `limit` rows in chronological order (oldest of them first). */
  rows: AuditChainRow[];
  linkedCount: number;
  gapCount: number;
  /** Every row of the run links to the row before it (or starts the chain). */
  continuous: boolean;
}

export const AUDIT_ROWS_SHOWN = 5;

export function chainLinkOf(log: AuditLog, previous: AuditLog | undefined): ChainLink {
  if (previous) return log.prev_hash === previous.entry_hash ? 'LINKED' : 'GAP';
  return log.prev_hash === AUDIT_GENESIS_HASH ? 'GENESIS' : 'GAP';
}

/** `auditLogs` arrive oldest first (`ORDER BY rowid ASC`); the list order is the displayed order. */
export function summarizeAuditChain(auditLogs: readonly AuditLog[], limit: number = AUDIT_ROWS_SHOWN): AuditChainSummary {
  const links = auditLogs.map((log, i) => chainLinkOf(log, auditLogs[i - 1]));
  const linkedCount = links.filter((l) => l === 'LINKED').length;
  const gapCount = links.filter((l) => l === 'GAP').length;
  const start = Math.max(0, auditLogs.length - limit);
  return {
    total: auditLogs.length,
    rows: auditLogs.slice(start).map((log, i) => ({ log, link: links[start + i] })),
    linkedCount,
    gapCount,
    continuous: gapCount === 0,
  };
}

/** `a1b2c3d4e5…` for display next to a full-hash tooltip. */
export function shortHash(hash: string, length: number = 10): string {
  return hash.length > length ? `${hash.slice(0, length)}…` : hash;
}
