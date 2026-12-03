import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { ArrowUpRight, FileSignature, Loader2, Lock } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { canOpenEstatePhase2, estatePhase2Child, permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';

/**
 * PB4 after Phase 1: the ticket waits for the family's notarized agreement. "Mở Pha 2" opens the
 * linked Phase 2 run (POST /runs/:id/estate-phase2, idempotent) where the agreement is read, confirmed,
 * submitted by Tier 1 and signed by Tier 2.
 */
export function EstatePhase2Card({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, openEstatePhase2, selectRun } = useWorkspace();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  if (!canOpenEstatePhase2(detail)) return null;
  const child = estatePhase2Child(detail);
  const lock = permissionLock(actorRole, 'OPEN_ESTATE_PHASE2');

  const handleOpen = async () => {
    if (pending || lock) return;
    setPending(true);
    setError(null);
    try {
      const response = await openEstatePhase2(detail.run.run_id);
      pushToast({
        tone: 'success',
        title: response.deduplicated ? 'Đã mở lại Run Pha 2' : 'Đã mở Run Pha 2 — Tất toán di sản',
        message: `Run ${response.childRunId}: tải Văn bản công chứng, xác nhận OCR rồi trình Hội sở.`,
      });
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không mở được Pha 2');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="rounded-lg border border-cyan-700/60 bg-cyan-950/20 p-3 text-xs space-y-2">
      <div className="flex items-center gap-1.5 font-semibold text-cyan-100">
        <FileSignature className="h-4 w-4 text-cyan-300" />
        Pha 1 đã hoàn tất — bước tiếp theo: Pha 2 Tất toán di sản
      </div>
      <p className="text-slate-300">
        Khi gia đình mang Văn bản thỏa thuận phân chia di sản đã công chứng (niêm yết ≥ 15 ngày), mở Run Pha 2 để đọc
        văn bản, xác nhận dữ liệu, HTKH Tier 1 trình và Pháp chế Tier 2 ký duyệt giải ngân.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {child ? (
          <button
            type="button"
            onClick={() => selectRun(child.run_id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 font-semibold text-white hover:bg-cyan-600"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Mở Run Pha 2 {child.run_id} ({child.status})
          </button>
        ) : (
          <button
            type="button"
            disabled={pending || lock !== null}
            title={lock ?? undefined}
            onClick={() => void handleOpen()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 font-semibold text-white hover:bg-cyan-600 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : lock ? <Lock className="h-3.5 w-3.5" /> : <FileSignature className="h-3.5 w-3.5" />}
            {pending ? 'Đang mở Pha 2…' : 'Mở Pha 2 (Tất toán di sản)'}
          </button>
        )}
      </div>
      {lock && <div className="text-amber-200/90">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
    </div>
  );
}
