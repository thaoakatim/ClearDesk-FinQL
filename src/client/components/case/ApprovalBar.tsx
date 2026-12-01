import { useRef, useState } from 'react';
import type { ActorRole, Approval, ApproveRunResponse, RunDetailResponse } from '@shared/types';
import { PERMISSION_MATRIX, type PermissionAction } from '@shared/permissions';
import { personaDisplayName } from '@shared/personas';
import { Check, CheckCircle2, Loader2, Lock, XCircle } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { RoleBadge } from '@client/components/common/RoleBadge';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatDateTime } from '@client/lib/format';
import {
  approvalIdempotencyKey,
  DECISION_LABELS,
  decisionPermission,
  findApproval,
  isEstatePhase2,
  permissionLock,
  type ApprovalDecision,
} from '@client/lib/run-rules';

interface DecisionOption {
  decision: ApprovalDecision;
  label: string;
  doneLabel: string;
  tone: 'primary' | 'danger';
  permission: PermissionAction;
  /** The current role holds `permission` (same `can()` as the server). */
  roleAllowed: boolean;
  /** Why the button is disabled (role first, then business preconditions); null = enabled. */
  lock: string | null;
  /** The same decision is already recorded on this run. */
  done: Approval | null;
}

interface DecisionResult {
  decision: ApprovalDecision;
  response: ApproveRunResponse;
}

const BUTTON_TONES: Record<DecisionOption['tone'], string> = {
  primary: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  danger: 'border border-rose-600/60 bg-rose-950/40 text-rose-200 hover:bg-rose-900/50',
};

function buildOptions(detail: RunDetailResponse, role: ActorRole): DecisionOption[] {
  const policy = detail.policyEvaluation;
  const policyLock = !policy
    ? 'ERR_POLICY_NOT_READY: chưa có kết quả FinQL để đánh giá Policy-as-Code.'
    : policy.allowedToExecute
      ? null
      : `ERR_POLICY_BLOCKED: ${policy.blockers.join(' ') || policy.recommendedAction}`;
  const submission = findApproval(detail, 'SUBMIT_TO_HQ_LEGAL');

  const option = (
    decision: ApprovalDecision,
    label: string,
    doneLabel: string,
    tone: DecisionOption['tone'],
    businessLock: string | null,
  ): DecisionOption | null => {
    const permission = decisionPermission(detail, decision);
    if (!permission) return null;
    const roleLock = permissionLock(role, permission);
    return {
      decision,
      label,
      doneLabel,
      tone,
      permission,
      roleAllowed: roleLock === null,
      // The role reason wins: Tier 1 must read "cần Tier 2", not a business precondition.
      lock: roleLock ?? businessLock,
      done: findApproval(detail, decision),
    };
  };

  const options = isEstatePhase2(detail)
    ? [
        option('SUBMIT_TO_HQ_LEGAL', 'Xác nhận đủ chứng từ & Trình Hội sở', 'Đã trình Hội sở', 'primary', policyLock),
        option(
          'APPROVED',
          'Ký duyệt giải ngân',
          'Đã ký duyệt giải ngân',
          'primary',
          submission ? policyLock : 'Cần HTKH Tier 1 trình trước ("Xác nhận đủ chứng từ & Trình Hội sở").',
        ),
        option('REJECTED', 'Từ chối', 'Đã từ chối', 'danger', null),
      ]
    : [
        option('APPROVED', 'Ký duyệt & Chạy Saga', 'Đã ký duyệt', 'primary', policyLock),
        option('REJECTED', 'Từ chối', 'Đã từ chối', 'danger', null),
      ];
  return options.filter((o): o is DecisionOption => o !== null);
}

/** Human-in-the-Loop gate (F5): decisions by role/phase, server errors with codes, no double submit. */
export function ApprovalBar({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, submitDecision } = useWorkspace();
  const [sending, setSending] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<DecisionResult | null>(null);
  const inFlightRef = useRef(false);

  const { run, policyEvaluation: policy } = detail;
  const waitingHuman = run.status === 'WAITING_HUMAN';
  const options = buildOptions(detail, actorRole);
  // The decision this role is expected to take (Tier 1: Trình Hội sở, Tier 2: Ký duyệt giải ngân).
  const primary = options.find((o) => o.tone === 'primary' && o.roleAllowed) ?? options[0];

  const handleDecision = async (option: DecisionOption) => {
    if (inFlightRef.current || option.lock || option.done || !waitingHuman) return;
    if (option.decision === 'REJECTED' && !window.confirm('Từ chối hồ sơ này? Run sẽ kết thúc và không chạy Saga.')) return;
    inFlightRef.current = true;
    setSending(option.decision);
    setError(null);
    setResult(null);
    try {
      const response = await submitDecision(run.run_id, option.decision);
      setResult({ decision: option.decision, response });
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, `Không gửi được quyết định "${option.label}"`);
    } finally {
      inFlightRef.current = false;
      setSending(null);
    }
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="font-semibold text-slate-100">Human-in-the-Loop Approval Gate</div>
          <div className="text-slate-400">
            {!waitingHuman
              ? `Run đang ở trạng thái ${run.status} — chỉ run WAITING_HUMAN mới nhận quyết định (ERR_RUN_NOT_APPROVABLE).`
              : policy && !policy.allowedToExecute
                ? 'Bị khóa bởi Policy-as-Code (Hard Blocker / ATO) — vẫn có thể Từ chối.'
                : (policy?.recommendedAction ?? 'Ký duyệt để Agent 2 chạy Saga với Idempotency-Key.')}
          </div>
          {primary && (
            <div className="text-[10px] text-slate-500">
              Quyền cần có: {PERMISSION_MATRIX[primary.permission].label} · Idempotency-Key{' '}
              <code className="font-mono">{approvalIdempotencyKey(run.run_id, primary.decision)}</code>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {options.map((option) => {
            const isSending = sending === option.decision;
            const disabled = !waitingHuman || sending !== null || option.lock !== null || option.done !== null;
            return (
              <button
                key={option.decision}
                type="button"
                disabled={disabled}
                title={option.lock ?? (option.done ? `Đã ghi nhận lúc ${formatDateTime(option.done.signed_at)}` : undefined)}
                onClick={() => void handleDecision(option)}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold transition disabled:cursor-not-allowed ${
                  disabled && !isSending ? 'bg-slate-800 text-slate-500' : BUTTON_TONES[option.tone]
                }`}
              >
                {isSending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : option.done ? (
                  <Check className="h-3.5 w-3.5" />
                ) : option.lock ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : option.tone === 'danger' ? (
                  <XCircle className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {isSending ? 'Đang gửi…' : option.done ? option.doneLabel : option.label}
              </button>
            );
          })}
        </div>
      </div>

      {waitingHuman && options.some((o) => o.lock && !o.done) && (
        <ul className="space-y-0.5 text-amber-200/90">
          {options
            .filter((o) => o.lock && !o.done)
            .map((o) => (
              <li key={o.decision}>
                🔒 <span className="font-medium">{o.label}:</span> {o.lock}
              </li>
            ))}
        </ul>
      )}

      {waitingHuman && policy && !policy.allowedToExecute && (policy.errorCodes?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <code className="rounded bg-rose-950 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">ERR_POLICY_BLOCKED</code>
          {policy.errorCodes?.map((code) => (
            <code key={code} className="rounded border border-rose-700/50 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
              {code}
            </code>
          ))}
        </div>
      )}

      {result && (
        <div role="status" className="rounded border border-emerald-700/50 bg-emerald-950/30 px-2.5 py-1.5 text-emerald-200">
          Đã ghi nhận: <span className="font-semibold">{DECISION_LABELS[result.decision]}</span> ·{' '}
          <span className="font-mono">{result.response.approvalId}</span> · run → {result.response.runStatus}
          {result.response.deduplicated && ' (quyết định này đã được ghi trước đó — không chạy Saga lần 2)'}
        </div>
      )}
      {error && <ErrorNotice error={error} />}

      {detail.approvals.length > 0 && (
        <div className="border-t border-slate-800 pt-2 space-y-1">
          <div className="font-semibold text-slate-300">Lịch sử quyết định</div>
          {detail.approvals.map((approval) => (
            <div key={approval.approval_id} className="flex flex-wrap items-center gap-1.5 text-slate-300">
              <span className="font-medium text-white">{DECISION_LABELS[approval.decision]}</span>
              <span>bởi {personaDisplayName(approval.approver_id)}</span>
              <RoleBadge role={approval.approver_role} />
              <span className="text-slate-500">{formatDateTime(approval.signed_at)}</span>
              <code className="font-mono text-[10px] text-slate-500">{approval.approval_id}</code>
              {approval.note && <span className="text-slate-400">· {approval.note}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
