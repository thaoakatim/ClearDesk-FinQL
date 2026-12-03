import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { ArrowUpRight, Lock, Siren } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Button } from '@client/components/ui';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { runStatusInfo } from '@client/lib/copy/status-labels';
import { formatVnd } from '@client/lib/format';
import { permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';

/** The button that sends the ticket on to "Chặn tiền lừa đảo". */
export const ESCALATE_BUTTON_LABEL = 'Chuyển sang chặn tiền lừa đảo';

/**
 * Appears when the checks say the ticket should be traced for scam money: an account at high risk of being taken
 * over (hợp nhất ví), or money withdrawn after the owner died (thừa kế ví). The system opens the follow-up ticket
 * by itself and freezes nothing; a Risk Ops Hội sở sign-off is still needed before any wallet is locked. Pressing
 * the button again returns the same follow-up ticket.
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
    `Điểm nguy cơ chiếm đoạt tài khoản ${policy.atoRiskScore ?? ''}/100 vượt mức cho phép, cần truy vết dòng tiền.`;

  const handleEscalate = async () => {
    if (pending || lock) return;
    setPending(true);
    setError(null);
    try {
      const response = await escalateToPb3(runId, reason);
      pushToast({
        tone: 'success',
        title: response.deduplicated ? 'Ticket chuyển cấp đã có sẵn, đã mở ticket đó' : 'Đã chuyển sang chặn tiền lừa đảo',
        message: 'Hệ thống đang truy vết dòng tiền cho ticket chuyển cấp. Chưa ví nào bị khóa.',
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
    <div className="type-caption space-y-2.5 rounded-card border border-danger-border bg-danger-bg p-4 shadow-card">
      <div className="type-card-label flex items-center gap-1.5 text-danger-text">
        <Siren className="h-4 w-4 text-danger-solid" aria-hidden="true" />
        {escalation
          ? 'Có tiền bị rút sau khi chủ ví đã mất: nên truy vết dòng tiền'
          : 'Nghi ngờ tài khoản bị chiếm đoạt: nên chuyển sang chặn tiền lừa đảo'}
      </div>
      <p className="text-ink">{reason}</p>

      {escalation && (
        <div className="grid gap-1 rounded-xl border border-danger-border bg-surface p-3 text-ink-secondary">
          <div>
            Tổng tiền rút ra: <span className="num-tabular font-semibold text-danger-text">{formatVnd(escalation.totalOutflowVnd)}</span>
          </div>
          {escalation.suspiciousTxnIds.length > 0 && (
            <div>
              Số giao dịch đáng ngờ: <span className="font-semibold text-ink">{escalation.suspiciousTxnIds.length}</span>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="danger"
          size="md"
          disabled={lock !== null}
          loading={pending}
          title={lock ?? undefined}
          leftIcon={lock ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <Siren className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => void handleEscalate()}
        >
          {pending ? 'Đang chuyển cấp…' : ESCALATE_BUTTON_LABEL}
        </Button>
        {existingChild && (
          <Button
            variant="outline"
            size="md"
            leftIcon={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => selectRun(existingChild.run_id)}
          >
            Mở ticket chuyển cấp ({runStatusInfo(existingChild.status).label})
          </Button>
        )}
      </div>
      {lock && <div className="text-warning-text">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
    </div>
  );
}
