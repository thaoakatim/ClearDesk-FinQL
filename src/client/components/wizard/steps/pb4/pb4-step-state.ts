import type { ActorRole, AuditLog, RunDetailResponse, StaffRole, VisionResult, VisionTarget } from '@shared/types';
import { ESTATE_PHASE2_TRIGGER } from '@shared/types';
// Relative imports on purpose: this module is pure and also type-checked by the server/test project,
// whose path map has no `@client/*` (same rule as navigation/derive-initial-step.ts).
import {
  estatePhase2Child,
  findApproval,
  isEstatePhase2,
  RUN_STATUS_LABELS,
  visionResultsFor,
  type ApprovalDecision,
} from '../../../../lib/run-rules';

/**
 * Pure state of the 4 PB4 wizard steps (docs/ui-design-system.md §4.3, requirement 4.4). The step
 * components only render what these functions decide, so the rules are unit-tested without a DOM.
 *
 * PB4 runs both legal phases on the SAME run. Phase 2 starts once a PB4_NOTARIZED result is CONFIRMED.
 */

/** The part of a `DecisionOption` (ApprovalBar `buildOptions`) these rules need. */
export interface OptionLockInfo {
  decision: ApprovalDecision;
  /** The viewer's role holds the permission of this decision (same `can()` as the server). */
  roleAllowed: boolean;
  /** Why the decision is disabled for the viewer (role first, then policy); null = enabled. */
  lock: string | null;
}

// -----------------------------------------------------------------------------
// Facts read from the run
// -----------------------------------------------------------------------------

/** Newest OCR result of `target` (by `createdAt`), or null. */
export function latestVision(detail: RunDetailResponse, target: VisionTarget): VisionResult | null {
  let latest: VisionResult | null = null;
  for (const result of visionResultsFor(detail, target)) {
    if (!latest || result.createdAt >= latest.createdAt) latest = result;
  }
  return latest;
}

/** The newest reading of `target` still waits for a staff confirmation (an older pending one is superseded). */
export function hasPendingVision(detail: RunDetailResponse, target: VisionTarget): boolean {
  return latestVision(detail, target)?.status === 'PENDING_CONFIRMATION';
}

export function hasConfirmedVision(detail: RunDetailResponse, target: VisionTarget): boolean {
  return visionResultsFor(detail, target).some((v) => v.status === 'CONFIRMED');
}

/** The AUDIT ESTATE_CLAIM result exists (same shape check as the server's `classifyFinqlResult`). */
export function hasEstateAuditEvidence(detail: RunDetailResponse): boolean {
  return detail.tasks.some(
    (t) =>
      t.task_type === 'FINQL_QUERY' &&
      t.status === 'SUCCEEDED' &&
      t.result_payload !== null &&
      Array.isArray(t.result_payload.obligations) &&
      Array.isArray(t.result_payload.postDateTransactions),
  );
}

/** Phase 1 finished: the hold Saga released the official documents (Saga Step 4). */
export function isPhase1Done(detail: RunDetailResponse): boolean {
  return (
    detail.auditLogs.some((a) => a.action === 'ESTATE_PHASE1_COMPLETED') ||
    detail.sagaSteps.some((s) => s.action_name === 'RELEASE_ESTATE_OUTBOX' && s.status === 'SUCCEEDED') ||
    (detail.outbox ?? []).some(
      (o) => o.status === 'RELEASED' && (o.kind === 'BALANCE_CONFIRMATION' || o.kind === 'FAMILY_NOTICE'),
    )
  );
}

/** Phase 2 settled: the account reached `CLOSED_ESTATE_SETTLED` or the settlement notice was released. */
export function isEstateSettled(detail: RunDetailResponse): boolean {
  return (
    detail.auditLogs.some((a) => a.action === 'ESTATE_SETTLED') ||
    (detail.outbox ?? []).some((o) => o.kind === 'SETTLEMENT_NOTICE' && o.status === 'RELEASED') ||
    detail.sagaSteps.some((s) => s.status === 'SUCCEEDED' && s.result_json?.accountStatus === 'CLOSED_ESTATE_SETTLED')
  );
}

/** Phase 1 root run already completed its hold Saga; payout must run on its Phase 2 child run. */
export function isCompletedPhase1Root(detail: RunDetailResponse): boolean {
  return (
    isPhase1Done(detail) &&
    detail.run.status === 'COMPLETED' &&
    detail.run.trigger_source !== ESTATE_PHASE2_TRIGGER &&
    !isEstateSettled(detail)
  );
}

/** A Saga of this run is executing or compensating right now. */
export function isSagaRunning(detail: RunDetailResponse): boolean {
  return (
    detail.run.status === 'EXECUTING_SAGA' ||
    detail.sagaSteps.some((s) => s.status === 'RUNNING' || s.status === 'COMPENSATING')
  );
}

const isRejected = (detail: RunDetailResponse): boolean => findApproval(detail, 'REJECTED') !== null;

/** First Phase 2 blocker, `ERR_LEGAL_*` code first, else its sentence. */
export interface PolicyBlocker {
  code: string | null;
  message: string;
}

/** Blockers of the policy with their machine codes (`errorCodes` has the same order as `blockers`). */
export function policyBlockers(detail: RunDetailResponse): PolicyBlocker[] {
  const policy = detail.policyEvaluation;
  if (!policy || policy.allowedToExecute) return [];
  const codes = policy.errorCodes ?? [];
  if (policy.blockers.length === 0) {
    return [{ code: codes[0] ?? null, message: policy.recommendedAction }];
  }
  return policy.blockers.map((message, index) => ({ code: codes[index] ?? null, message }));
}

// -----------------------------------------------------------------------------
// Step 1 · Intake
// -----------------------------------------------------------------------------

export interface IntakeState {
  /** Newest death-certificate OCR waits for confirmation. */
  pendingOcr: boolean;
  deathCertConfirmed: boolean;
  auditReady: boolean;
  /** Why `Tiếp tục` is disabled; null = enabled. */
  disabledReason: string | null;
}

export function deriveIntakeState(detail: RunDetailResponse): IntakeState {
  const auditReady = hasEstateAuditEvidence(detail);
  const deathCertConfirmed = hasConfirmedVision(detail, 'PB4_DEATH_CERT');
  let disabledReason: string | null = null;
  if (!deathCertConfirmed && !auditReady) {
    disabledReason = 'Cần xác nhận thông tin giấy chứng tử và đợi kết quả kiểm kê tài sản sẵn sàng.';
  } else if (!auditReady) {
    disabledReason = 'Chưa có kết quả kiểm kê tài sản. Đợi hệ thống kiểm tra xong hoặc đọc lại giấy chứng tử.';
  }
  return {
    pendingOcr: hasPendingVision(detail, 'PB4_DEATH_CERT'),
    deathCertConfirmed,
    auditReady,
    disabledReason,
  };
}

// -----------------------------------------------------------------------------
// Step 2 · Phase 1 hold
// -----------------------------------------------------------------------------

export type HoldKind =
  /** The hold finished but the payout step cannot be opened yet (the run is still closing, or the role may not open it). */
  | 'PHASE1_DONE'
  /** The hold finished and no payout run exists yet: `POST /runs/:id/estate-phase2` opens it. */
  | 'OPEN_PHASE2'
  /** The payout run already exists (`childRuns`): go to it. */
  | 'GO_PHASE2_CHILD'
  /** This run itself is on the payout step (the run opened for it, or a notarized agreement is confirmed): continue locally. */
  | 'PHASE2_OPEN'
  | 'REJECTED'
  | 'SAGA_RUNNING'
  | 'ROLLED_BACK'
  /** The run is not WAITING_HUMAN (policy block recorded, finished, escalated…). */
  | 'NOT_APPROVABLE'
  /** Waiting for the 1-click Phase 1 approval. */
  | 'APPROVE';

export interface HoldAction {
  kind: HoldKind;
  label: string;
  disabled: boolean;
  /** Why the primary action is disabled; null when enabled. */
  reason: string | null;
}

const PHASE1_APPROVE_LABEL = 'Tạm khóa ví (có thể mở lại)';
const GO_PHASE2_LABEL = 'Tiếp tục sang chi trả thừa kế';
export const OPEN_PHASE2_LABEL = 'Mở bước chi trả thừa kế';
export const GO_PHASE2_CHILD_LABEL = 'Đi tới bước chi trả thừa kế';
const FINISH_LABEL = 'Hoàn tất & Về Trang chủ';

/**
 * Primary action of step 2. `approve` is the `APPROVED` option of `buildOptions` (Phase 1 permission
 * APPROVE_PB4_PHASE1); it is ignored once Phase 1 is done or Phase 2 is open.
 */
export function deriveHoldAction(
  detail: RunDetailResponse,
  approve: OptionLockInfo | null,
  /** Why the viewer may not open the payout run (`permissionLock(role, 'OPEN_ESTATE_PHASE2')`); null = may. */
  openPhase2Lock: string | null = null,
): HoldAction {
  const status = detail.run.status;
  if (isPhase1Done(detail)) {
    const child = estatePhase2Child(detail);
    if (child) return { kind: 'GO_PHASE2_CHILD', label: GO_PHASE2_CHILD_LABEL, disabled: false, reason: null };
    if (status !== 'COMPLETED') {
      return {
        kind: 'PHASE1_DONE',
        label: OPEN_PHASE2_LABEL,
        disabled: true,
        reason: 'Việc tạm khóa ví đang được hoàn tất. Đợi vài giây rồi mở bước chi trả thừa kế.',
      };
    }
    if (openPhase2Lock !== null) {
      return { kind: 'PHASE1_DONE', label: OPEN_PHASE2_LABEL, disabled: true, reason: openPhase2Lock };
    }
    return { kind: 'OPEN_PHASE2', label: OPEN_PHASE2_LABEL, disabled: false, reason: null };
  }
  if (isEstatePhase2(detail)) return { kind: 'PHASE2_OPEN', label: GO_PHASE2_LABEL, disabled: false, reason: null };
  if (isRejected(detail)) return { kind: 'REJECTED', label: FINISH_LABEL, disabled: false, reason: null };
  if (isSagaRunning(detail)) {
    return {
      kind: 'SAGA_RUNNING',
      label: PHASE1_APPROVE_LABEL,
      disabled: true,
      reason: 'Hệ thống đang thực hiện tạm khóa ví và phát hành văn bản. Vui lòng đợi hoàn tất.',
    };
  }
  if (status === 'ROLLED_BACK') {
    return {
      kind: 'ROLLED_BACK',
      label: PHASE1_APPROVE_LABEL,
      disabled: true,
      reason:
        'Lần xử lý này đã dừng và các bước đã được hoàn lại: ví không còn bị tạm khóa và chưa văn bản nào được gửi. Nếu ticket có lần thử mới, hãy mở lần thử mới.',
    };
  }
  if (status !== 'WAITING_HUMAN') {
    return {
      kind: 'NOT_APPROVABLE',
      label: PHASE1_APPROVE_LABEL,
      disabled: true,
      reason: `Hồ sơ đang ở trạng thái "${RUN_STATUS_LABELS[status]}" — chỉ hồ sơ chờ duyệt mới nhận quyết định.`,
    };
  }
  const lock = approve === null ? 'Không có quyết định tạm khóa ví áp dụng cho hồ sơ này.' : approve.lock;
  return { kind: 'APPROVE', label: PHASE1_APPROVE_LABEL, disabled: lock !== null, reason: lock };
}

// -----------------------------------------------------------------------------
// Step 3 · Notarized agreement
// -----------------------------------------------------------------------------

export interface NotaryState {
  /** Newest notarized-agreement OCR waits for confirmation. */
  pendingOcr: boolean;
  confirmed: boolean;
  /** Confirmed, but the Phase 2 policy refuses (ERR_LEGAL_NOTICE_UNDER_15D, ERR_LEGAL_SHARE_MISMATCH…). */
  blocked: boolean;
  blockers: PolicyBlocker[];
  /** Why `Xác nhận OCR & Tiếp tục` is disabled; null = enabled. */
  disabledReason: string | null;
}

export function deriveNotaryState(detail: RunDetailResponse): NotaryState {
  const pendingOcr = hasPendingVision(detail, 'PB4_NOTARIZED');
  const confirmed = hasConfirmedVision(detail, 'PB4_NOTARIZED');
  const blockers = confirmed ? policyBlockers(detail) : [];
  const blocked = blockers.length > 0;

  let disabledReason: string | null = null;
  if (pendingOcr) {
    disabledReason = 'Kết quả OCR văn bản công chứng đang chờ nhân viên xác nhận.';
  } else if (!confirmed) {
    disabledReason = 'Cần xác nhận OCR văn bản công chứng (đọc ảnh mẫu hoặc tải ảnh lên rồi bấm xác nhận).';
  } else if (blocked) {
    disabledReason = blockers[0].message;
  } else if (!detail.policyEvaluation) {
    disabledReason = 'Đang chờ hệ thống kiểm tra điều kiện pháp lý của văn bản công chứng.';
  }
  return { pendingOcr, confirmed, blocked, blockers, disabledReason };
}

// -----------------------------------------------------------------------------
// Step 4 · Vertical approval + settlement
// -----------------------------------------------------------------------------

export type SettleKind =
  | 'SETTLED'
  | 'REJECTED'
  /** Completed Phase 1 root run: must open or switch to the Phase 2 payout child run. */
  | 'OPEN_PHASE2'
  | 'GO_PHASE2_CHILD'
  /** No confirmed notarized agreement yet: Phase 2 is not open. */
  | 'NOT_PHASE2'
  | 'SAGA_RUNNING'
  | 'ROLLED_BACK'
  /** Tier 1 may submit now. */
  | 'SUBMIT'
  /** The viewer is not Tier 1 and nobody has submitted yet. */
  | 'NEED_TIER1'
  /** Tier 2 may sign now. */
  | 'SIGN'
  /** The viewer is not Tier 2 and the submission waits for a signature. */
  | 'AWAIT_TIER2'
  | 'NOT_APPROVABLE';

export interface SettleAction {
  kind: SettleKind;
  label: string;
  /** Decision sent by the primary action; null when it only closes the wizard or does nothing. */
  decision: 'SUBMIT_TO_HQ_LEGAL' | 'APPROVED' | null;
  disabled: boolean;
  reason: string | null;
  /** Role the viewer should switch to in order to continue the flow. */
  switchTo: StaffRole | null;
}

export const SUBMIT_LABEL = 'Xác nhận đủ chứng từ & Trình Hội sở';
export const SIGN_LABEL = 'Ký duyệt giải ngân';
export const AWAIT_TIER2_LABEL = 'Đã trình — chờ Hội sở ký duyệt';
export const NEED_TIER1_LABEL = 'Cần HTKH tuyến dưới trình trước';

/** The Phase 2 signature: an APPROVED decision recorded at or after the Tier 1 submission. */
export function hasPhase2Signature(detail: RunDetailResponse): boolean {
  const submission = findApproval(detail, 'SUBMIT_TO_HQ_LEGAL');
  if (!submission) return false;
  return detail.approvals.some((a) => a.decision === 'APPROVED' && a.signed_at >= submission.signed_at);
}

/**
 * Primary action of step 4 for the viewer. `submit` and `sign` are the `SUBMIT_TO_HQ_LEGAL` and `APPROVED`
 * options of `buildOptions` (Phase 2). `done` of those options is NOT used: the Phase 1 `APPROVED` would
 * make the Phase 2 signature look recorded.
 */
export function deriveSettleAction(
  detail: RunDetailResponse,
  submit: OptionLockInfo | null,
  sign: OptionLockInfo | null,
): SettleAction {
  const status = detail.run.status;
  const action = (
    kind: SettleKind,
    label: string,
    decision: SettleAction['decision'],
    reason: string | null,
    extra: { enabled?: boolean; switchTo?: StaffRole } = {},
  ): SettleAction => ({
    kind,
    label,
    decision,
    disabled: extra.enabled !== true,
    reason,
    switchTo: extra.switchTo ?? null,
  });

  if (isEstateSettled(detail)) return action('SETTLED', FINISH_LABEL, null, null, { enabled: true });
  if (isRejected(detail)) return action('REJECTED', FINISH_LABEL, null, null, { enabled: true });
  if (isCompletedPhase1Root(detail)) {
    const child = estatePhase2Child(detail);
    if (child) return action('GO_PHASE2_CHILD', GO_PHASE2_CHILD_LABEL, null, null, { enabled: true });
    return action('OPEN_PHASE2', OPEN_PHASE2_LABEL, null, null, { enabled: true });
  }

  if (!isEstatePhase2(detail)) {
    return action(
      'NOT_PHASE2',
      SUBMIT_LABEL,
      null,
      'Chưa có Văn bản công chứng đã xác nhận. Quay lại bước trước để đọc và xác nhận OCR.',
    );
  }
  if (isSagaRunning(detail)) {
    return action('SAGA_RUNNING', 'Đang tất toán di sản…', null, 'Hệ thống đang tất toán di sản. Vui lòng đợi hoàn tất.');
  }
  if (status === 'ROLLED_BACK') {
    return action(
      'ROLLED_BACK',
      SIGN_LABEL,
      null,
      'Quá trình tất toán đã hoàn lại: không có số dư nào bị thay đổi. Xem Audit log để biết chi tiết.',
    );
  }

  const notApprovable =
    status !== 'WAITING_HUMAN'
      ? `Hồ sơ đang ở trạng thái "${RUN_STATUS_LABELS[status]}" — chỉ hồ sơ chờ duyệt mới nhận quyết định chi trả.`
      : null;

  const submission = findApproval(detail, 'SUBMIT_TO_HQ_LEGAL');
  if (!submission) {
    if (submit?.roleAllowed) {
      const reason = notApprovable ?? submit.lock;
      return action(notApprovable ? 'NOT_APPROVABLE' : 'SUBMIT', SUBMIT_LABEL, 'SUBMIT_TO_HQ_LEGAL', reason, {
        enabled: reason === null,
      });
    }
    return action('NEED_TIER1', NEED_TIER1_LABEL, null, 'Hồ sơ chưa được HTKH tuyến dưới trình lên Hội sở.', {
      switchTo: 'CSKH_TIER1',
    });
  }

  if (hasPhase2Signature(detail)) {
    return action('NOT_APPROVABLE', SIGN_LABEL, null, 'Đã ký duyệt chi trả, đang đợi hệ thống hoàn tất.');
  }
  if (sign?.roleAllowed) {
    const reason = notApprovable ?? sign.lock;
    return action(notApprovable ? 'NOT_APPROVABLE' : 'SIGN', SIGN_LABEL, 'APPROVED', reason, { enabled: reason === null });
  }
  return action(
    'AWAIT_TIER2',
    AWAIT_TIER2_LABEL,
    null,
    'Người trình hồ sơ không được tự ký duyệt giải ngân. Cần nhân sự Risk Ops Hội sở ký duyệt.',
    { switchTo: 'RISK_OPS_TIER2' },
  );
}

// -----------------------------------------------------------------------------
// Final audit trace
// -----------------------------------------------------------------------------

export interface AuditTraceRow {
  auditId: string;
  action: string;
  actorId: string;
  createdAt: string;
  /** First 8 hex chars of `entry_hash`. */
  entryHash: string;
  /** First 8 hex chars of `prev_hash`. */
  prevHash: string;
  /** `prev_hash` equals the `entry_hash` of the row shown just above it. */
  linkedToPrevious: boolean;
}

const shortHash = (hash: string): string => hash.slice(0, 8);

/**
 * Last `limit` audit rows of the run, oldest first. The hash chain runs over the whole session, so rows
 * of another run can sit between two rows of this run: `linkedToPrevious` is then false.
 */
export function buildAuditTrace(logs: readonly AuditLog[], limit = 12): AuditTraceRow[] {
  const tail = logs.slice(-limit);
  return tail.map((log, index) => ({
    auditId: log.audit_id,
    action: log.action,
    actorId: log.actor_id,
    createdAt: log.created_at,
    entryHash: shortHash(log.entry_hash),
    prevHash: shortHash(log.prev_hash),
    linkedToPrevious: index > 0 && log.prev_hash === tail[index - 1].entry_hash,
  }));
}

// -----------------------------------------------------------------------------
// Persona switch
// -----------------------------------------------------------------------------

/** Which persona to offer when the flow needs `target`; never the persona already active. */
export function pickSwitchPersonaId(
  target: StaffRole,
  currentPersonaId: string,
  personas: readonly { id: string; role: ActorRole }[],
): string | null {
  return personas.find((p) => p.role === target && p.id !== currentPersonaId)?.id ?? null;
}
