import type { AuditLog, PolicyEvaluationResult, RunDetailResponse, RunStatus, Transaction3WayResult } from '@shared/types';
// Relative import on purpose: this module is pure and is also loaded by `tests/client-pb2-steps.test.ts`
// (server/test tsconfig, which has no `@client/*` path).
import { findApproval, isReconcilePayload, latestFinqlPayload, visionResultsFor } from '../../../../lib/run-rules';

/**
 * Pure rules of the three PB2 wizard steps (no React, no DOM). The step components only render what
 * these functions decide, so every button state is unit-tested.
 */

// -----------------------------------------------------------------------------
// Step 1: bill OCR
// -----------------------------------------------------------------------------

export type BillOcrState = 'NONE' | 'PENDING' | 'CONFIRMED';

/** Reason shown on the disabled primary button of step 1. */
export const OCR_REQUIRED_REASON = 'Cần đọc ảnh bằng OCR và xác nhận kết quả trước';

/** Newest PB2_BILL result decides: a newer unconfirmed reading replaces an older confirmed one. */
export function billOcrState(detail: RunDetailResponse): BillOcrState {
  const results = visionResultsFor(detail, 'PB2_BILL');
  if (results.length === 0) return 'NONE';
  let newest = results[0];
  for (const result of results) {
    if (result.createdAt >= newest.createdAt) newest = result;
  }
  return newest.status === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING';
}

/** Any PB2_BILL result still waits for the staff confirmation (exit-guard flag). */
export function hasPendingBillOcr(detail: RunDetailResponse): boolean {
  return visionResultsFor(detail, 'PB2_BILL').some((r) => r.status === 'PENDING_CONFIRMATION');
}

/** The latest SUCCEEDED RECONCILE TXN result of the run, or null. */
export function latestReconcile(detail: RunDetailResponse): Transaction3WayResult | null {
  return latestFinqlPayload(detail, isReconcilePayload) as unknown as Transaction3WayResult | null;
}

/** A RECONCILE TXN evidence task already succeeded (e.g. the scenario injected the TXN): OCR may be skipped. */
export function hasReconcileEvidence(detail: RunDetailResponse): boolean {
  return latestReconcile(detail) !== null;
}

// -----------------------------------------------------------------------------
// Step 2: reconciliation case and approval action
// -----------------------------------------------------------------------------

export type ReconcileCase = 'FAKE_BILL' | 'RETRY_SETTLEMENT' | 'REFUND' | 'ALREADY_RECONCILED' | 'UNKNOWN';

/**
 * Same routing as the server's `decideReconcileAction`: not in the ledger = Fake Bill; debited and NAPAS
 * TIMEOUT_68 = retry settlement; debited and NAPAS FAILED = refund; anything else is already reconciled.
 * Without a ledger result the policy rule text is the fallback.
 */
export function reconcileCaseOf(recon: Transaction3WayResult | null, policy: PolicyEvaluationResult | null): ReconcileCase {
  if (recon) {
    if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') return 'FAKE_BILL';
    const { record } = recon;
    if (record.wallet_ledger_status !== 'DEBITED') return 'ALREADY_RECONCILED';
    if (record.bank_switch_status === 'TIMEOUT_68') return 'RETRY_SETTLEMENT';
    if (record.bank_switch_status === 'FAILED') return 'REFUND';
    return 'ALREADY_RECONCILED';
  }
  if (policy) {
    // The server writes these rules in plain Vietnamese (policy-engine.ts), so the cue is the wording of the action.
    const text = policy.deterministicRules.join(' ').toLowerCase();
    if (text.includes('không có trong sổ cái')) return 'FAKE_BILL';
    if (text.includes('gạch nợ bù')) return 'RETRY_SETTLEMENT';
    if (/hoàn [\d.]+đ về ví khách/.test(text)) return 'REFUND';
    if (policy.tier === 'HARD_BLOCKER') return 'ALREADY_RECONCILED';
  }
  return 'UNKNOWN';
}

export const APPROVE_LABELS: Readonly<Record<ReconcileCase, string>> = {
  FAKE_BILL: 'Gửi cảnh báo Fake Bill cho Chủ quán',
  RETRY_SETTLEMENT: 'Duyệt gạch nợ bù cho Chủ quán',
  REFUND: 'Duyệt hoàn tiền cho khách',
  ALREADY_RECONCILED: 'Ký duyệt đối soát',
  UNKNOWN: 'Ký duyệt đối soát',
};

export const CASE_TITLES: Readonly<Record<ReconcileCase, string>> = {
  FAKE_BILL: 'Fake Bill · NOT_FOUND_IN_LEDGER',
  RETRY_SETTLEMENT: 'Kẹt NAPAS · TIMEOUT_68',
  REFUND: 'NAPAS từ chối · FAILED',
  ALREADY_RECONCILED: 'Đã đối soát xong',
  UNKNOWN: 'Chưa có kết quả đối soát',
};

export const CASE_EFFECTS: Readonly<Record<ReconcileCase, string>> = {
  FAKE_BILL:
    'Không ghi bút toán nào vào Core. Hệ thống chỉ lưu Audit FAKE_BILL_CONFIRMED và gửi cảnh báo kèm bằng chứng Sổ cái cho Chủ quán.',
  RETRY_SETTLEMENT:
    'Gạch nợ bù cho Chủ quán bằng bút toán RETRY_SETTLEMENT. Bút toán có Idempotency-Key nên không chi trả hai lần.',
  REFUND:
    'Hoàn tiền về ví khách hàng bằng bút toán REFUND. Bút toán có Idempotency-Key nên không hoàn tiền hai lần.',
  ALREADY_RECONCILED:
    'Giao dịch đã được đối soát xong, không còn hành động Core nào để duyệt. Bạn vẫn có thể từ chối để đóng hồ sơ.',
  UNKNOWN: 'Chưa có kết quả RECONCILE TXN để duyệt. Hãy xác nhận mã giao dịch ở bước trước.',
};

/** Structural subset of `DecisionOption` (ApprovalBar.tsx), so this module stays free of React imports. */
export interface ApprovalOptionLike {
  decision: string;
  lock: string | null;
  done: unknown | null;
}

export type ApprovalActionMode = 'APPROVE' | 'CONTINUE' | 'BLOCKED';

export interface ApprovalAction<T extends ApprovalOptionLike> {
  mode: ApprovalActionMode;
  label: string;
  disabled: boolean;
  disabledReason: string | undefined;
  /** The APPROVED option (mode APPROVE submits it). */
  option: T | null;
}

/** Statuses that mean a decision already moved the run on: the step only offers "Tiếp tục". */
const DECIDED_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>([
  'EXECUTING_SAGA',
  'WAITING_CUSTOMER',
  'COMPLETED',
  'ROLLED_BACK',
]);

/**
 * Primary action of step 2:
 * - decided (approved, rejected, Saga started or finished): `Tiếp tục`;
 * - not WAITING_HUMAN yet, role without permission, Hard Blocker: disabled with the reason;
 * - otherwise the case label, which submits the APPROVED decision.
 */
export function resolveApprovalAction<T extends ApprovalOptionLike>(
  detail: RunDetailResponse,
  options: readonly T[],
  caseKind: ReconcileCase,
): ApprovalAction<T> {
  const approve = options.find((o) => o.decision === 'APPROVED') ?? null;
  const label = APPROVE_LABELS[caseKind];
  const status = detail.run.status;

  if (approve?.done || findApproval(detail, 'REJECTED') !== null || DECIDED_STATUSES.has(status)) {
    return { mode: 'CONTINUE', label: 'Tiếp tục', disabled: false, disabledReason: undefined, option: approve };
  }
  if (status !== 'WAITING_HUMAN') {
    const reason =
      status === 'INVESTIGATING'
        ? 'Run đang điều tra: chờ kết quả đối soát FinQL và Policy-as-Code'
        : `Run đang ở trạng thái ${status}; chỉ run WAITING_HUMAN mới nhận quyết định`;
    return { mode: 'BLOCKED', label, disabled: true, disabledReason: reason, option: approve };
  }
  if (!approve) {
    return {
      mode: 'BLOCKED',
      label,
      disabled: true,
      disabledReason: 'Không có quyết định ký duyệt phù hợp cho hồ sơ này',
      option: null,
    };
  }
  if (approve.lock) {
    return { mode: 'BLOCKED', label, disabled: true, disabledReason: approve.lock, option: approve };
  }
  return { mode: 'APPROVE', label, disabled: false, disabledReason: undefined, option: approve };
}

// -----------------------------------------------------------------------------
// Step 3: outcome and audit summary
// -----------------------------------------------------------------------------

export type Pb2Outcome =
  | { kind: 'NOT_DECIDED' }
  | { kind: 'RUNNING' }
  | { kind: 'FAKE_BILL'; txnId: string | null; coreWrites: number; warningDraft: string | null }
  | {
      kind: 'RETRY_SETTLEMENT' | 'REFUND';
      txnId: string | null;
      amountVnd: number | null;
      receiptId: string | null;
      idempotencyKey: string | null;
    }
  | { kind: 'REJECTED' }
  | { kind: 'FAILED'; errorCode: string | null };

function readString(source: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = source?.[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

function readNumber(source: Record<string, unknown> | null | undefined, key: string): number | null {
  const value = source?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** What the run did, read from the Saga step 1 result and the audit trail (never from the UI state). */
export function resolveOutcome(detail: RunDetailResponse): Pb2Outcome {
  const { run, sagaSteps, auditLogs } = detail;
  const failedStep = sagaSteps.find((s) => s.status === 'FAILED' || s.status === 'COMPENSATED');
  if (run.status === 'ROLLED_BACK' || failedStep) {
    return { kind: 'FAILED', errorCode: failedStep?.error_code ?? sagaSteps.find((s) => s.error_code)?.error_code ?? null };
  }

  const step1 = sagaSteps.find((s) => s.step_index === 1 && s.status === 'SUCCEEDED') ?? null;
  const stepResult = step1?.result_json ?? null;

  const fakeBillAudit = auditLogs.find((a) => a.action === 'FAKE_BILL_CONFIRMED') ?? null;
  if (fakeBillAudit || (stepResult && readNumber(stepResult, 'coreWrites') === 0 && !readString(stepResult, 'action'))) {
    const audit = fakeBillAudit?.detail_json ?? null;
    return {
      kind: 'FAKE_BILL',
      txnId: readString(audit, 'txn_id') ?? readString(stepResult, 'txnId'),
      coreWrites: readNumber(audit, 'core_writes') ?? readNumber(stepResult, 'coreWrites') ?? 0,
      warningDraft: readString(audit, 'merchant_warning_draft') ?? readString(stepResult, 'merchantWarningDraft'),
    };
  }

  const action = readString(stepResult, 'action');
  if (step1 && (action === 'RETRY_SETTLEMENT' || action === 'REFUND')) {
    return {
      kind: action,
      txnId: readString(stepResult, 'txnId'),
      amountVnd: readNumber(stepResult, 'amountVnd'),
      receiptId: readString(stepResult, 'receiptId'),
      idempotencyKey: step1.idempotency_key || null,
    };
  }

  if (findApproval(detail, 'REJECTED') !== null) return { kind: 'REJECTED' };
  if (run.status === 'EXECUTING_SAGA' || sagaSteps.length > 0) return { kind: 'RUNNING' };
  return { kind: 'NOT_DECIDED' };
}

/** Audit rows oldest first (stable for equal timestamps). */
export function sortedAuditLogs(logs: readonly AuditLog[]): AuditLog[] {
  return logs
    .map((log, index) => ({ log, index }))
    .sort((a, b) => a.log.created_at.localeCompare(b.log.created_at) || a.index - b.index)
    .map(({ log }) => log);
}

/** The newest `count` audit rows, oldest first. */
export function lastAuditRows(logs: readonly AuditLog[], count = 6): AuditLog[] {
  const sorted = sortedAuditLogs(logs);
  return sorted.slice(Math.max(0, sorted.length - count));
}

export function shortHash(hash: string, length = 10): string {
  return hash.length > length ? `${hash.slice(0, length)}…` : hash;
}

export interface ChainLinkage {
  total: number;
  /** Rows whose `prev_hash` equals the `entry_hash` of the row right before them in this run. */
  linked: number;
  /** Every row after the first links to its predecessor, so no other run wrote inside this stretch. */
  continuous: boolean;
}

/**
 * The hash chain is kept per session, so rows of other runs may sit between two rows of this run.
 * `continuous` is therefore a positive signal only; `linked` of `total - 1` is still a valid chain.
 */
export function chainLinkage(logs: readonly AuditLog[]): ChainLinkage {
  const sorted = sortedAuditLogs(logs);
  let linked = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].prev_hash !== '' && sorted[i].prev_hash === sorted[i - 1].entry_hash) linked += 1;
  }
  return { total: sorted.length, linked, continuous: sorted.length > 0 && linked === sorted.length - 1 };
}
