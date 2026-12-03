import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Loader2, Lock, RefreshCw, TriangleAlert } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';

/**
 * The run's evidence query failed after every retry, so there is no policy to decide on. "Chạy lại
 * truy vấn" queues the same query again (POST /runs/:id/rerun-evidence) instead of a Sandbox reset.
 */
export function EvidenceRerunCard({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, rerunEvidence } = useWorkspace();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  if (!detail.evidenceRerunAvailable) return null;

  const lock = permissionLock(actorRole, 'RERUN_EVIDENCE_QUERY');
  const failed = [...detail.tasks].reverse().find((t) => t.task_type === 'FINQL_QUERY' && t.step_order === 1);

  const handleRerun = async () => {
    if (pending || lock) return;
    setPending(true);
    setError(null);
    try {
      const response = await rerunEvidence(detail.run.run_id);
      pushToast({
        tone: response.taskStatus === 'SUCCEEDED' ? 'success' : 'info',
        title: response.taskStatus === 'SUCCEEDED' ? 'Đã có kết quả truy vấn bằng chứng' : 'Đã xếp hàng chạy lại truy vấn',
        message: `Task ${response.taskId}: ${response.taskStatus}`,
      });
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không chạy lại được truy vấn');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="rounded-lg border border-amber-700/60 bg-amber-950/20 p-3 text-xs space-y-2">
      <div className="flex items-center gap-1.5 font-semibold text-amber-100">
        <TriangleAlert className="h-4 w-4 text-amber-300" />
        Truy vấn bằng chứng thất bại sau khi đã thử lại — chưa có Policy để quyết định
      </div>
      {failed?.error_code && <div className="font-mono text-[11px] text-rose-300">{failed.error_code}</div>}
      <button
        type="button"
        disabled={pending || lock !== null}
        title={lock ?? undefined}
        onClick={() => void handleRerun()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 font-semibold text-white hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : lock ? <Lock className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}
        {pending ? 'Đang chạy lại…' : 'Chạy lại truy vấn'}
      </button>
      {lock && <div className="text-amber-200/90">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
    </div>
  );
}
