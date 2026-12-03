import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { ArrowUpRight, Lock, Siren } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Button } from '@client/components/ui';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatVnd } from '@client/lib/format';
import { permissionLock, RUN_STATUS_LABELS } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';

/**
 * PB4 `POST_MORTEM_DRAINING_ALERT` danger banner, shown only when the policy carries an `escalation`.
 * Lists the reason, the suspicious transactions and the total outflow, and opens the PB3 child run through the
 * workspace `selectRun` (the wizard follows the run change). Without a child run it offers the idempotent escalation.
 */
export function EstateAlertBanner({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, escalateToPb3, selectRun } = useWorkspace();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const escalation = detail.policyEvaluation?.escalation;
  if (!escalation) return null;

  const childRun = (detail.childRuns ?? []).find((c) => c.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE') ?? null;
  const lock = permissionLock(actorRole, 'ESCALATE_TO_PB3');

  const handleEscalate = async () => {
    if (pending || lock) return;
    setPending(true);
    setError(null);
    try {
      const response = await escalateToPb3(detail.run.run_id, escalation.reason);
      pushToast({
        tone: 'success',
        title: response.deduplicated ? 'Run con Playbook 3 đã tồn tại, đã mở run con' : 'Đã chuyển cấp sang Playbook 3',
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
    <div role="alert" className="type-caption space-y-3 rounded-card border border-danger-border bg-danger-bg p-4 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Siren className="h-4 w-4 shrink-0 text-danger-solid" aria-hidden="true" />
        <span className="type-card-label text-danger-text">Phát hiện rút tiền sau ngày mất</span>
        <code className="rounded border border-danger-border bg-surface px-1.5 py-0.5 font-mono text-[11px] font-semibold text-danger-text">
          POST_MORTEM_DRAINING_ALERT
        </code>
      </div>

      <p className="text-ink">{escalation.reason}</p>

      <div className="grid gap-2 rounded-xl border border-danger-border bg-surface p-3 sm:grid-cols-[auto_1fr] sm:gap-x-6">
        <div>
          <div className="text-ink-muted">Tổng tiền ra</div>
          <div className="text-base font-bold tabular-nums text-danger-text">{formatVnd(escalation.totalOutflowVnd)}</div>
        </div>
        <div className="min-w-0">
          <div className="text-ink-muted">
            Giao dịch nghi vấn (<span className="tabular-nums">{escalation.suspiciousTxnIds.length}</span>)
          </div>
          {escalation.suspiciousTxnIds.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {escalation.suspiciousTxnIds.map((id) => (
                <code key={id} className="rounded border border-danger-border bg-danger-bg px-1.5 py-0.5 font-mono text-[11px] text-danger-text">
                  {id}
                </code>
              ))}
            </div>
          ) : (
            <div className="text-ink-secondary">Không có mã giao dịch cụ thể.</div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {childRun ? (
          <Button
            variant="outline"
            size="md"
            leftIcon={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => selectRun(childRun.run_id)}
          >
            Mở Run con Playbook 3 <span className="font-mono">{childRun.run_id}</span> ({RUN_STATUS_LABELS[childRun.status]})
          </Button>
        ) : (
          <Button
            variant="danger"
            size="md"
            disabled={lock !== null}
            loading={pending}
            title={lock ?? undefined}
            leftIcon={lock ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <Siren className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void handleEscalate()}
          >
            {pending ? 'Đang chuyển cấp…' : 'Chuyển cấp Playbook 3 (truy vết dòng tiền)'}
          </Button>
        )}
        <span className="text-ink-muted">
          {childRun
            ? 'Mở run con sẽ chuyển sang quy trình Playbook 3 của hồ sơ này.'
            : 'Chưa có run con. Chuyển cấp là idempotent: mỗi hồ sơ chỉ có một run con Playbook 3.'}
        </span>
      </div>
      {lock && !childRun && <div className="text-warning-text">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
    </div>
  );
}
