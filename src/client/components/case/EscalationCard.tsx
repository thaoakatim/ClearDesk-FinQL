import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { ArrowUpRight, Loader2, Lock, Siren } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatVnd } from '@client/lib/format';
import { permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';

/**
 * F6: "Chuyển cấp Playbook 3" when the policy says AUTO_ESCALATE_ATO (PB1 ATO > 80) or carries an
 * `escalation` (PB4 POST_MORTEM_DRAINING_ALERT). The route is idempotent (one PB3 child per parent).
 */
export function EscalationCard({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, escalateToPb3, selectRun } = useWorkspace();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const policy = detail.policyEvaluation;
  const escalation = policy?.escalation;
  if (!policy || (policy.tier !== 'AUTO_ESCALATE_ATO' && !escalation)) return null;

  const runId = detail.run.run_id;
  const existingChild = (detail.childRuns ?? []).find((c) => c.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE') ?? null;
  const lock = permissionLock(actorRole, 'ESCALATE_TO_PB3');
  const reason =
    escalation?.reason ??
    policy.blockers[0] ??
    `Điểm rủi ro ATO ${policy.atoRiskScore ?? ''}/100 vượt ngưỡng 80 — cần truy vết dòng tiền.`;

  const handleEscalate = async () => {
    if (pending || lock) return;
    setPending(true);
    setError(null);
    try {
      const response = await escalateToPb3(runId, reason);
      pushToast({
        tone: 'success',
        title: response.deduplicated ? 'Run con Playbook 3 đã tồn tại — đã mở run con' : 'Đã chuyển cấp sang Playbook 3',
        message: `Run con ${response.escalatedRunId} đang truy vết dòng tiền (TRACE MONEY_TRAIL).`,
      });
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không chuyển cấp được');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="rounded-lg border border-rose-800/60 bg-rose-950/20 p-3 text-xs space-y-2">
      <div className="flex items-center gap-1.5 font-semibold text-rose-200">
        <Siren className="h-4 w-4 text-rose-400" />
        {escalation ? 'Phát hiện rút tiền sau ngày mất — đề xuất truy vết (Playbook 3)' : 'Nghi vấn chiếm đoạt tài khoản (ATO) — đề xuất chuyển cấp'}
      </div>
      <p className="text-rose-100/90">{reason}</p>

      {escalation && (
        <div className="grid gap-1 rounded border border-rose-900/60 bg-slate-950/60 p-2 font-mono text-[11px] text-slate-300">
          <div>
            Trigger: <span className="text-rose-300">{escalation.trigger}</span> → {escalation.targetPlaybook}
          </div>
          <div>
            Tổng tiền ra: <span className="text-amber-300">{formatVnd(escalation.totalOutflowVnd)}</span>
          </div>
          {escalation.suspiciousTxnIds.length > 0 && <div>Giao dịch nghi vấn: {escalation.suspiciousTxnIds.join(', ')}</div>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending || lock !== null}
          title={lock ?? undefined}
          onClick={() => void handleEscalate()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 font-semibold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : lock ? <Lock className="h-3.5 w-3.5" /> : <Siren className="h-3.5 w-3.5" />}
          {pending ? 'Đang chuyển cấp…' : 'Chuyển cấp Playbook 3'}
        </button>
        {existingChild && (
          <button
            type="button"
            onClick={() => selectRun(existingChild.run_id)}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-700/60 px-2.5 py-1.5 text-rose-200 hover:bg-rose-950/50"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Mở Run con {existingChild.run_id} ({existingChild.status})
          </button>
        )}
      </div>
      {lock && <div className="text-amber-200/90">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
    </div>
  );
}
