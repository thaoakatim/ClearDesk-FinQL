import type { RunDetailResponse } from '@shared/types';
import { CheckCircle2, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Button, Card, Pill } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import type { ApiError } from '@client/lib/api-error';
import { CASE_EFFECTS, CASE_TITLES, latestReconcile, reconcileCaseOf, resolveApprovalAction } from './pb2-logic';

interface ApprovalPanelProps {
  detail: RunDetailResponse;
  busy: 'approve' | 'reject' | null;
  error: ApiError | null;
  onApprove: () => void;
  onOpenReject: () => void;
}

/** PB2 step 2 decision block: plain Vietnamese case verdict + approve / reject buttons. */
export function ApprovalPanel({ detail, busy, error, onApprove, onOpenReject }: ApprovalPanelProps) {
  const { actorRole } = useWorkspace();
  const options = buildOptions(detail, actorRole);
  const kase = reconcileCaseOf(latestReconcile(detail), detail.policyEvaluation);
  const action = resolveApprovalAction(detail, options, kase);
  const reject = options.find((o) => o.decision === 'REJECTED');
  const locked = action.mode === 'BLOCKED' && action.option?.lock;

  return (
    <Card className="space-y-3 text-sm" aria-label="Ký duyệt đối soát">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <ShieldCheck className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Xử lý &amp; Ký duyệt
        </div>
        {kase === 'FAKE_BILL' && <Pill tone="danger">Không ghi bút toán</Pill>}
        {(kase === 'RETRY_SETTLEMENT' || kase === 'REFUND') && <Pill tone="warning">Cần 1 chạm duyệt</Pill>}
      </div>

      <div className="space-y-1 rounded-xl border border-line bg-subtle p-3">
        <div className="text-[13px] font-semibold text-ink">{CASE_TITLES[kase]}</div>
        <p className="type-caption text-ink-secondary">{CASE_EFFECTS[kase]}</p>
      </div>

      {locked && (
        <div role="status" className="type-caption flex items-start gap-2 rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-warning-text">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{locked}</span>
        </div>
      )}

      {action.mode === 'BLOCKED' && !locked && action.disabledReason && (
        <div role="status" className="type-caption rounded-xl border border-line bg-subtle px-3 py-2 text-ink-secondary">
          {action.disabledReason}
        </div>
      )}

      {action.mode === 'CONTINUE' && (
        <div className="type-caption flex items-center gap-1.5 font-medium text-success-text">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          Quyết định đã được ghi nhận — bấm Tiếp tục để xem kết quả thực thi.
        </div>
      )}

      {error && <ErrorNotice error={error} />}

      {action.mode !== 'CONTINUE' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            variant="primary"
            disabled={action.disabled || busy !== null}
            loading={busy === 'approve'}
            title={action.disabledReason}
            onClick={onApprove}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
          >
            {action.label}
          </Button>
          {reject && (
            <Button
              variant="outline"
              disabled={reject.lock !== null || busy !== null}
              loading={busy === 'reject'}
              title={reject.lock ?? undefined}
              onClick={onOpenReject}
              leftIcon={<XCircle className="h-4 w-4 text-danger-text" />}
            >
              Từ chối &amp; đóng hồ sơ
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
