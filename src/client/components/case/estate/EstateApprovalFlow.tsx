import { ROLE_LABELS, type ActorRole, type Approval, type RunDetailResponse } from '@shared/types';
import { can, PERMISSION_MATRIX, type PermissionAction } from '@shared/permissions';
import { personaDisplayName } from '@shared/personas';
import { CheckCircle2, CircleDot, Lock, ShieldCheck } from 'lucide-react';
import { RoleBadge } from '@client/components/common/RoleBadge';
import { Card, Pill, type PillTone } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { formatDateTime } from '@client/lib/format';
import { findApproval, isEstatePhase2 } from '@client/lib/run-rules';
import { buildOptions } from '@client/components/case/ApprovalBar';

export type ApprovalFlowState = 'locked' | 'active' | 'done';

export interface ApprovalFlowStep {
  id: 'SUBMIT' | 'SIGN' | 'SETTLE';
  title: string;
  /** Decision or account status shown in mono next to the title. */
  code: string;
  state: ApprovalFlowState;
  /** Approval that completed the step (null for the settle step and for steps not done yet). */
  approval: Approval | null;
  /** ISO time the step completed. */
  at: string | null;
  /** Roles allowed to act on this step; empty for the automatic settle step. */
  allowedRoles: readonly ActorRole[];
  /** Why the viewer cannot act now (locked order, role refusal, policy block); null when nothing blocks. */
  reason: string | null;
  /** True when `reason` is a role refusal (shown as a permission lock). */
  roleDenied: boolean;
  /** Static explanation of the step (maker-checker rule, who acts). */
  note: string | null;
}

const TITLES: Record<ApprovalFlowStep['id'], { title: string; code: string }> = {
  SUBMIT: { title: 'HTKH Tier 1 trình', code: 'SUBMIT_TO_HQ_LEGAL' },
  SIGN: { title: 'Hội sở Tier 2 ký duyệt', code: 'APPROVED' },
  SETTLE: { title: 'Tất toán', code: 'CLOSED_ESTATE_SETTLED' },
};

function roleTitle(role: ActorRole): string {
  return role === 'CUSTOMER_HANDOFF' ? 'Khách hàng' : ROLE_LABELS[role].title;
}

function isSettled(detail: RunDetailResponse): boolean {
  return (
    (detail.outbox ?? []).some((e) => e.kind === 'SETTLEMENT_NOTICE' && e.status === 'RELEASED') ||
    detail.sagaSteps.some((s) => s.status === 'SUCCEEDED' && s.result_json?.accountStatus === 'CLOSED_ESTATE_SETTLED')
  );
}

/** The Phase 2 signature: an APPROVED decision recorded after the Tier 1 submission (Phase 1 also has an APPROVED). */
function findSignature(detail: RunDetailResponse, submission: Approval | null): Approval | null {
  if (!submission) return null;
  for (let i = detail.approvals.length - 1; i >= 0; i--) {
    const approval = detail.approvals[i];
    if (approval.decision === 'APPROVED' && approval.signed_at >= submission.signed_at) return approval;
  }
  return null;
}

/** Why `role` cannot perform `action` (null when it can). */
function roleRefusal(role: ActorRole, action: PermissionAction): string | null {
  return can(role, action) ? null : `${PERMISSION_MATRIX[action].deniedReason} (Vai trò hiện tại: ${roleTitle(role)}.)`;
}

/**
 * Pure derivation of the Tier 1 submit, Tier 2 sign and settle steps from the run, for the viewer's role.
 * Reasons use `can()` + `PERMISSION_MATRIX` (same table as the server) and the policy lock of `buildOptions`.
 */
export function deriveApprovalFlow(detail: RunDetailResponse, role: ActorRole): ApprovalFlowStep[] {
  const phase2 = isEstatePhase2(detail);
  const submission = findApproval(detail, 'SUBMIT_TO_HQ_LEGAL');
  const signature = findSignature(detail, submission);
  const settled = isSettled(detail);
  const options = buildOptions(detail, role);
  const policyLockOf = (decision: 'SUBMIT_TO_HQ_LEGAL' | 'APPROVED'): string | null => {
    const option = options.find((o) => o.decision === decision);
    return option && option.roleAllowed ? option.lock : null;
  };

  const submitState: ApprovalFlowState = submission ? 'done' : phase2 ? 'active' : 'locked';
  const signState: ApprovalFlowState = signature ? 'done' : submission ? 'active' : 'locked';
  const settleState: ApprovalFlowState = settled ? 'done' : signature ? 'active' : 'locked';

  const submitDenied = submitState === 'active' ? roleRefusal(role, 'SUBMIT_TO_HQ_LEGAL') : null;
  const signDenied = signState === 'active' ? roleRefusal(role, 'SIGN_PB4_PHASE2_PAYOUT') : null;

  const settledNotice = (detail.outbox ?? []).find((e) => e.kind === 'SETTLEMENT_NOTICE' && e.status === 'RELEASED');
  const settledStep = detail.sagaSteps.find((s) => s.status === 'SUCCEEDED' && s.result_json?.accountStatus === 'CLOSED_ESTATE_SETTLED');

  return [
    {
      id: 'SUBMIT',
      ...TITLES.SUBMIT,
      state: submitState,
      approval: submission,
      at: submission?.signed_at ?? null,
      allowedRoles: PERMISSION_MATRIX.SUBMIT_TO_HQ_LEGAL.roles,
      reason:
        submitState === 'locked'
          ? 'Cần xác nhận Văn bản công chứng (Pha 2) trước khi HTKH Tier 1 trình Hội sở.'
          : submitState === 'active'
            ? (submitDenied ?? policyLockOf('SUBMIT_TO_HQ_LEGAL'))
            : null,
      roleDenied: submitDenied !== null,
      note: 'Maker: HTKH Tier 1 xác nhận đủ chứng từ rồi trình Hội sở. Hội sở không tự trình hồ sơ cho chính mình ký.',
    },
    {
      id: 'SIGN',
      ...TITLES.SIGN,
      state: signState,
      approval: signature,
      at: signature?.signed_at ?? null,
      allowedRoles: PERMISSION_MATRIX.SIGN_PB4_PHASE2_PAYOUT.roles,
      reason:
        signState === 'locked'
          ? 'Cần HTKH Tier 1 trình trước (ERR_MAKER_CHECKER).'
          : signState === 'active'
            ? (signDenied ?? policyLockOf('APPROVED'))
            : null,
      roleDenied: signDenied !== null,
      note: 'Checker: người ký duyệt phải khác người trình hồ sơ (maker-checker). Ký duyệt kích hoạt Saga giải ngân, không thể hoàn tác.',
    },
    {
      id: 'SETTLE',
      ...TITLES.SETTLE,
      state: settleState,
      approval: null,
      at: settledNotice?.released_at ?? settledStep?.completed_at ?? null,
      allowedRoles: [],
      reason:
        settleState === 'locked'
          ? 'Cần Hội sở Tier 2 ký duyệt giải ngân trước.'
          : settleState === 'active'
            ? 'Saga đang tất toán: khấu trừ nợ trong phạm vi di sản, chi trả người thừa kế, đóng ví.'
            : null,
      roleDenied: false,
      note: 'Tự động sau khi ký duyệt: ví chuyển CLOSED_ESTATE_SETTLED và thông báo tất toán được phát hành ở Saga Step 4.',
    },
  ];
}

const STATE_PILL: Record<ApprovalFlowState, { label: string; tone: PillTone }> = {
  done: { label: 'Đã hoàn tất', tone: 'success' },
  active: { label: 'Đang chờ', tone: 'brand' },
  locked: { label: 'Chưa mở khóa', tone: 'neutral' },
};

function StepMarker({ state }: { state: ApprovalFlowState }) {
  const base = 'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 bg-surface';
  if (state === 'done') {
    return (
      <span className={cx(base, 'border-success-solid text-success-text')}>
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (state === 'active') {
    return (
      <span className={cx(base, 'border-momo-pink-plus2 bg-momo-pink-minus2 text-momo-pink-plus2')}>
        <CircleDot className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className={cx(base, 'border-line-strong text-ink-disabled')}>
      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );
}

/**
 * PB4 Phase 2 vertical approval timeline: Tier 1 submit, Tier 2 sign, settle. Each step is locked, active or done,
 * shows who and when from `detail.approvals`, and why the viewer's role cannot act. Static card, never lifts.
 */
export function EstateApprovalFlow({ detail, role }: { detail: RunDetailResponse; role: ActorRole }) {
  const steps = deriveApprovalFlow(detail, role);

  return (
    <Card className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-2 text-ink">
          <ShieldCheck className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Duyệt dọc Pha 2: Tier 1 trình → Tier 2 ký → Tất toán
        </div>
        <RoleBadge role={role} />
      </div>

      <ol aria-label="Quy trình duyệt Pha 2 Thừa kế Tài sản Ví" className="space-y-0">
        {steps.map((step, index) => {
          const last = index === steps.length - 1;
          const pill = STATE_PILL[step.state];
          return (
            <li
              key={step.id}
              aria-current={step.state === 'active' ? 'step' : undefined}
              className="relative flex gap-3 pb-5 last:pb-0"
            >
              {!last && (
                <span
                  aria-hidden="true"
                  className={cx(
                    'absolute left-4 top-8 bottom-0 w-0.5 -translate-x-1/2',
                    step.state === 'done' ? 'bg-success-solid' : 'bg-line',
                  )}
                />
              )}
              <StepMarker state={step.state} />
              <div
                className={cx(
                  'min-w-0 flex-1 space-y-1.5 rounded-xl border px-3 py-2.5',
                  step.state === 'active' ? 'border-momo-pink-minus1 bg-momo-pink-minus2/60' : 'border-line bg-subtle',
                  step.state === 'locked' && 'opacity-80',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-ink">
                    {step.title} <span className="font-mono text-[11px] font-medium text-ink-muted">({step.code})</span>
                  </div>
                  <Pill tone={pill.tone}>{pill.label}</Pill>
                </div>

                {step.state === 'done' && step.approval && (
                  <div className="type-caption flex flex-wrap items-center gap-1.5 text-ink-secondary">
                    <span>
                      bởi <span className="font-semibold text-ink">{personaDisplayName(step.approval.approver_id)}</span>
                    </span>
                    <RoleBadge role={step.approval.approver_role} />
                    <span className="tabular-nums text-ink-muted">{formatDateTime(step.at)}</span>
                    <code className="break-all font-mono text-[11px] text-ink-muted">{step.approval.approval_id}</code>
                  </div>
                )}
                {step.state === 'done' && !step.approval && (
                  <div className="type-caption text-ink-secondary">
                    Hệ thống (Agent 2 Saga) · <span className="tabular-nums text-ink-muted">{formatDateTime(step.at)}</span>
                  </div>
                )}

                {step.allowedRoles.length > 0 && step.state !== 'done' && (
                  <div className="type-caption text-ink-muted">
                    Người được thao tác: {step.allowedRoles.map((r) => roleTitle(r)).join(', ')}
                  </div>
                )}

                {step.reason && (
                  <div
                    className={cx(
                      'type-caption rounded-[10px] border px-2.5 py-1.5',
                      step.roleDenied || step.state === 'active'
                        ? 'border-warning-border bg-warning-bg text-warning-text'
                        : 'border-line bg-surface text-ink-secondary',
                    )}
                  >
                    {step.roleDenied || step.state === 'locked' ? '🔒 ' : ''}
                    {step.reason}
                  </div>
                )}

                {step.state !== 'done' && step.note && <p className="type-caption text-ink-muted">{step.note}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
