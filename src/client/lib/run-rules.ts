import type {
  ActorRole,
  Approval,
  ApproveRunRequest,
  ChildRunSummary,
  EstateObligationCategory,
  EstateOutboxKind,
  OcrMode,
  PlaybookType,
  RunDetailResponse,
  VisionResult,
  VisionTarget,
} from '@shared/types';
import { ESTATE_PHASE2_TRIGGER } from '@shared/types';
import { can, PERMISSION_MATRIX, type PermissionAction } from '@shared/permissions';
// Relative on purpose: this module is loaded by the unit tests (tsconfig.server.json has no `@client/*` path).
import { PLAYBOOK_NAMES } from './copy/terms';

// The words of a run status live with the other status labels (lib/copy/status-labels.ts).
export { RUN_STATUS_LABELS } from './copy/status-labels';

/**
 * Client mirror of the server decision routing (`approval-service.ts` approveActionFor / planDecision)
 * so every button is enabled with the same `can()` the server enforces. The server still re-checks.
 */

export type ApprovalDecision = ApproveRunRequest['decision'];

/** Fixed per run and decision (F5): a double-click or retry replays the first approval. */
export function approvalIdempotencyKey(runId: string, decision: ApprovalDecision): string {
  return `approve:${runId}:${decision}`;
}

/**
 * Same rule as the server: a PB4 run is on its second (payout) step when it is the run opened for that step
 * (`trigger_source = ESTATE_PHASE2`), or when it has a CONFIRMED notarized agreement (PB4_NOTARIZED).
 */
export function isEstatePhase2(detail: RunDetailResponse): boolean {
  if (detail.run.playbook_type !== 'PLAYBOOK_4_ESTATE') return false;
  return (
    detail.run.trigger_source === ESTATE_PHASE2_TRIGGER ||
    (detail.visionResults ?? []).some((v) => v.target === 'PB4_NOTARIZED' && v.status === 'CONFIRMED')
  );
}

/** The run opened for the payout step of this estate run (set on the run that finished the first step), or null. */
export function estatePhase2Child(detail: RunDetailResponse): ChildRunSummary | null {
  if (detail.run.playbook_type !== 'PLAYBOOK_4_ESTATE') return null;
  return (
    (detail.childRuns ?? []).find(
      (c) => c.playbook_type === 'PLAYBOOK_4_ESTATE' && c.trigger_source === ESTATE_PHASE2_TRIGGER,
    ) ?? null
  );
}

export function approveActionFor(playbook: PlaybookType, estatePhase2: boolean): PermissionAction {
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

/** Latest approval with this decision on the run (the server keeps one per decision). */
export function findApproval(detail: RunDetailResponse, decision: ApprovalDecision): Approval | null {
  for (let i = detail.approvals.length - 1; i >= 0; i--) {
    if (detail.approvals[i].decision === decision) return detail.approvals[i];
  }
  return null;
}

/** Permission the decision needs, or null when the decision does not apply to this run. */
export function decisionPermission(detail: RunDetailResponse, decision: ApprovalDecision): PermissionAction | null {
  const playbook = detail.run.playbook_type;
  const phase2 = isEstatePhase2(detail);
  switch (decision) {
    case 'APPROVED':
      return approveActionFor(playbook, phase2);
    case 'SUBMIT_TO_HQ_LEGAL':
      return playbook === 'PLAYBOOK_4_ESTATE' && phase2 ? 'SUBMIT_TO_HQ_LEGAL' : null;
    case 'REJECTED':
      // Rejecting needs the permission of the decision being rejected.
      return playbook === 'PLAYBOOK_4_ESTATE' && phase2 && !findApproval(detail, 'SUBMIT_TO_HQ_LEGAL')
        ? 'SUBMIT_TO_HQ_LEGAL'
        : approveActionFor(playbook, phase2);
    case 'ESCALATE_TO_RISK':
      return 'ESCALATE_TO_RISK_REVIEW';
  }
}

/** null when the role may perform the action, else the shared Vietnamese refusal reason. */
export function permissionLock(role: ActorRole, action: PermissionAction): string | null {
  return can(role, action) ? null : PERMISSION_MATRIX[action].deniedReason;
}

// -----------------------------------------------------------------------------
// FinQL evidence helpers (same shape classification as the server's run-context)
// -----------------------------------------------------------------------------

/** Latest SUCCEEDED FinQL result whose payload passes `matches`, newest task first. */
export function latestFinqlPayload(
  detail: RunDetailResponse,
  matches: (payload: Record<string, unknown>) => boolean,
): Record<string, unknown> | null {
  for (let i = detail.tasks.length - 1; i >= 0; i--) {
    const task = detail.tasks[i];
    if (task.task_type === 'FINQL_QUERY' && task.status === 'SUCCEEDED' && task.result_payload && matches(task.result_payload)) {
      return task.result_payload;
    }
  }
  return null;
}

export const isIdentityClusterPayload = (p: Record<string, unknown>): boolean =>
  Array.isArray(p.accounts) && Array.isArray(p.matchedCifIds);
export const isReconcilePayload = (p: Record<string, unknown>): boolean =>
  p.reconciliationStatus === 'FOUND' || p.reconciliationStatus === 'NOT_FOUND_IN_LEDGER';
export const isMoneyTrailPayload = (p: Record<string, unknown>): boolean =>
  Array.isArray(p.edges) && Array.isArray(p.flaggedAccountIds);

export function visionResultsFor(detail: RunDetailResponse, target: VisionTarget): VisionResult[] {
  return (detail.visionResults ?? []).filter((v) => v.target === target);
}

// -----------------------------------------------------------------------------
// Vietnamese labels
// -----------------------------------------------------------------------------

/** What each workflow is called on screen: the same names as the Home tiles (lib/copy/terms.ts). */
export const PLAYBOOK_LABELS: Readonly<Record<PlaybookType, string>> = PLAYBOOK_NAMES;

export const DECISION_LABELS: Readonly<Record<ApprovalDecision, string>> = {
  APPROVED: 'Ký duyệt',
  REJECTED: 'Từ chối',
  ESCALATE_TO_RISK: 'Chuyển Risk Ops Hội sở',
  SUBMIT_TO_HQ_LEGAL: 'Trình Hội sở',
};

export const VISION_TARGET_LABELS: Readonly<Record<VisionTarget, string>> = {
  PB2_BILL: 'Ảnh bill chuyển khoản',
  PB4_DEATH_CERT: 'Giấy chứng tử',
  PB4_NOTARIZED: 'Văn bản công chứng phân chia di sản',
};

export const OCR_MODE_LABELS: Readonly<Record<OcrMode, string>> = {
  SAMPLE_CANNED: 'Ảnh mẫu, kết quả có sẵn',
  MODEL: 'AI đọc ảnh',
  MANUAL_ENTRY: 'Không đọc tự động được, nhập tay',
};

export const OBLIGATION_CATEGORY_LABELS: Readonly<Record<EstateObligationCategory, string>> = {
  PARTNER_LOAN: 'Khoản vay đối tác (Ví Trả Sau, Vay Nhanh, Trả góp)',
  AUTO_DEBIT_BANK: 'Trích nợ tự động thẻ ngân hàng',
  RECURRING_SUBSCRIPTION: 'Thu hộ định kỳ (điện, nước, iCloud…)',
  PENDING_DISPUTE_FEE: 'Giao dịch treo & phí tranh chấp',
};

/** The documents sent to the family of the person who passed away ("Văn bản gửi gia đình"). */
export const OUTBOX_KIND_LABELS: Readonly<Record<EstateOutboxKind, string>> = {
  BALANCE_CONFIRMATION: 'Giấy xác nhận số dư tài sản ví',
  FAMILY_NOTICE: 'Thông báo gia đình',
  SETTLEMENT_NOTICE: 'Thông báo chi trả thừa kế',
};
