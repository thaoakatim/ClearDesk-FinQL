import type { ApproveRunResponse, RunDetailResponse } from '@shared/types';
import { PERMISSION_MATRIX } from '@shared/permissions';
import { personaDisplayName } from '@shared/personas';
import { Lock, XCircle } from 'lucide-react';
import type { DecisionOption } from '@client/components/case/ApprovalBar';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { RoleBadge } from '@client/components/common/RoleBadge';
import { Button, Card, Pill } from '@client/components/ui';
import type { ApiError } from '@client/lib/api-error';
import { formatDateTime } from '@client/lib/format';
import { approvalIdempotencyKey, DECISION_LABELS, type ApprovalDecision } from '@client/lib/run-rules';
import { CASE_EFFECTS, CASE_TITLES, type ReconcileCase } from './pb2-logic';

export interface DecisionResult {
  decision: ApprovalDecision;
  response: ApproveRunResponse;
}

export interface ApprovalPanelProps {
  detail: RunDetailResponse;
  caseKind: ReconcileCase;
  options: DecisionOption[];
  /** The decision this role is expected to take (permission and Idempotency-Key line). */
  primary: DecisionOption | undefined;
  sending: ApprovalDecision | null;
  result: DecisionResult | null;
  error: ApiError | null;
  onReject: () => void;
}

/**
 * Body of the PB2 approval step. The approve button lives in the wizard action bar; this card explains
 * what approving does, why a decision is locked, the outcome of the last submit, and offers `Từ chối`.
 */
export function ApprovalPanel({ detail, caseKind, options, primary, sending, result, error, onReject }: ApprovalPanelProps) {
  const waitingHuman = detail.run.status === 'WAITING_HUMAN';
  const reject = options.find((o) => o.decision === 'REJECTED') ?? null;
  const rejectDisabled = !waitingHuman || sending !== null || reject === null || reject.lock !== null || reject.done !== null;
  const rejectTitle = reject?.lock ?? (reject?.done ? `Đã ghi nhận lúc ${formatDateTime(reject.done.signed_at)}` : undefined);
  const lockedOptions = waitingHuman ? options.filter((o) => o.lock && !o.done) : [];
  const policy = detail.policyEvaluation;

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label text-ink">Phê duyệt đối soát (Human-in-the-Loop)</div>
        <Pill tone={caseKind === 'FAKE_BILL' ? 'danger' : caseKind === 'RETRY_SETTLEMENT' ? 'warning' : 'neutral'} className="font-mono">
          {CASE_TITLES[caseKind]}
        </Pill>
      </div>

      <p className="type-body text-ink-secondary">{CASE_EFFECTS[caseKind]}</p>

      {primary && waitingHuman && (
        <p className="type-caption text-ink-muted">
          Quyền cần có: {PERMISSION_MATRIX[primary.permission].label} · Idempotency-Key{' '}
          <code className="break-all font-mono">{approvalIdempotencyKey(detail.run.run_id, primary.decision)}</code>
        </p>
      )}

      {!waitingHuman && (
        <p role="status" className="type-caption rounded-xl border border-line bg-subtle px-3 py-2 text-ink-secondary">
          Run đang ở trạng thái <span className="font-mono font-semibold text-ink">{detail.run.status}</span>. Chỉ run
          WAITING_HUMAN mới nhận quyết định.
        </p>
      )}

      {lockedOptions.length > 0 && (
        <ul className="type-caption space-y-0.5 rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-warning-text">
          {lockedOptions.map((o) => (
            <li key={o.decision} className="flex items-start gap-1.5">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <span className="font-semibold">{o.label}:</span> {o.lock}
              </span>
            </li>
          ))}
        </ul>
      )}

      {waitingHuman && policy && !policy.allowedToExecute && (policy.errorCodes?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <code className="rounded border border-danger-border bg-danger-bg px-1.5 py-0.5 font-mono text-[11px] font-semibold text-danger-text">
            ERR_POLICY_BLOCKED
          </code>
          {policy.errorCodes?.map((code) => (
            <code key={code} className="rounded border border-danger-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-danger-text">
              {code}
            </code>
          ))}
        </div>
      )}

      {result && (
        <div role="status" className="type-caption rounded-xl border border-success-border bg-success-bg px-3 py-2 text-success-text">
          Đã ghi nhận: <span className="font-semibold">{DECISION_LABELS[result.decision]}</span> ·{' '}
          <span className="break-all font-mono">{result.response.approvalId}</span> · run →{' '}
          <span className="font-mono">{result.response.runStatus}</span>
          {result.response.deduplicated && ' (quyết định này đã được ghi trước đó, không chạy Saga lần 2)'}
        </div>
      )}
      {error && <ErrorNotice error={error} />}

      {reject && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="type-caption min-w-0 flex-1 text-ink-muted">
            Không đồng ý với kết quả đối soát? Từ chối sẽ đóng hồ sơ và không chạy Saga.
          </p>
          <Button
            variant="outline"
            size="md"
            disabled={rejectDisabled}
            title={rejectTitle}
            leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
            onClick={onReject}
          >
            {reject.done ? reject.doneLabel : 'Từ chối'}
          </Button>
        </div>
      )}

      {detail.approvals.length > 0 && (
        <div className="type-caption space-y-1.5 border-t border-line pt-3">
          <div className="font-semibold text-ink">Lịch sử quyết định</div>
          {detail.approvals.map((approval) => (
            <div key={approval.approval_id} className="flex flex-wrap items-center gap-1.5 text-ink-secondary">
              <span className="font-semibold text-ink">{DECISION_LABELS[approval.decision]}</span>
              <span>bởi {personaDisplayName(approval.approver_id)}</span>
              <RoleBadge role={approval.approver_role} />
              <span className="text-ink-muted">{formatDateTime(approval.signed_at)}</span>
              <code className="break-all font-mono text-[11px] text-ink-muted">{approval.approval_id}</code>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
