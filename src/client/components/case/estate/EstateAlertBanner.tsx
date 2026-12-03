import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { ArrowUpRight, Lock, Siren } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Button } from '@client/components/ui';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatVnd } from '@client/lib/format';
import { permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';

export function EstateAlertBanner({ detail, compact = false }: { detail: RunDetailResponse; compact?: boolean }) {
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
        title: response.deduplicated ? 'Đã mở hồ sơ chặn tiền lừa đảo' : 'Đã chuyển sang quy trình chặn tiền lừa đảo',
        message: 'Hệ thống đang truy vết dòng tiền liên quan.',
      });
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không chuyển cấp được');
    } finally {
      setPending(false);
    }
  };

  if (compact) {
    return (
      <div
        role="alert"
        className="type-caption flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-danger-text"
      >
        <span className="flex min-w-0 items-center gap-2 font-medium">
          <Siren className="h-4 w-4 shrink-0 text-danger-solid" aria-hidden="true" />
          <span>
            Phát hiện rút tiền sau ngày mất ({formatVnd(escalation.totalOutflowVnd)}, {escalation.suspiciousTxnIds.length}{' '}
            giao dịch)
          </span>
        </span>
        {childRun ? (
          <Button
            variant="outline"
            size="md"
            leftIcon={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => selectRun(childRun.run_id)}
          >
            Mở hồ sơ chặn tiền lừa đảo
          </Button>
        ) : (
          <Button
            variant="danger"
            size="md"
            disabled={lock !== null}
            loading={pending}
            title={lock ?? undefined}
            onClick={() => void handleEscalate()}
          >
            Chuyển sang chặn tiền lừa đảo
          </Button>
        )}
      </div>
    );
  }

  return (
    <div role="alert" className="type-caption space-y-3 rounded-card border border-danger-border bg-danger-bg p-4 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Siren className="h-4 w-4 shrink-0 text-danger-solid" aria-hidden="true" />
        <span className="type-card-label text-danger-text">Phát hiện rút tiền sau ngày mất</span>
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
            Mở hồ sơ chặn tiền lừa đảo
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
            {pending ? 'Đang chuyển cấp…' : 'Chuyển sang chặn tiền lừa đảo'}
          </Button>
        )}
        <span className="text-ink-muted">
          {childRun
            ? 'Bấm để mở hồ sơ chặn tiền lừa đảo liên kết với trường hợp này.'
            : 'Chưa có hồ sơ chặn tiền lừa đảo. Hệ thống sẽ tạo một hồ sơ liên kết duy nhất.'}
        </span>
      </div>
      {lock && !childRun && <div className="text-warning-text">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
    </div>
  );
}
