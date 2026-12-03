import { useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { RunDetailResponse } from '@shared/types';
import { Button } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { notifyApiError, toApiError } from '@client/lib/api-error';
import { evidenceRerunNotice, rerunResultMessage, retryNotice } from '@client/lib/run-notices';
import { pushToast } from '@client/lib/toast-store';
import { useNavigation } from '@client/navigation/navigation-context';

/**
 * Two notices floating at the top right of the wizard, whatever step is open:
 * - the run rolled back: where the new attempt is ("Mở lần thử mới"), or on a new attempt, where the one before is
 *   ("Xem lần trước");
 * - the evidence query failed for good: "Chạy lại tra cứu".
 * The rules are in lib/run-notices.ts (unit-tested). Nothing is shown for a run that needs neither.
 */
export function RunNotices({ detail }: { detail: RunDetailResponse | null }) {
  if (!detail) return null;
  const retry = retryNotice(detail);
  const rerun = evidenceRerunNotice(detail);
  if (!retry && !rerun) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--wizard-top)_+_8px)] z-30 px-4 md:px-6">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col items-end gap-2">
        {retry && <RetryCard runId={detail.run.run_id} notice={retry} />}
        {rerun && <RerunCard runId={detail.run.run_id} notice={rerun} />}
      </div>
    </div>
  );
}

const CARD_CLASS =
  'pointer-events-auto w-full max-w-sm space-y-2 rounded-2xl border bg-surface p-3 shadow-nav type-caption text-ink-secondary';

function RetryCard({ runId, notice }: { runId: string; notice: NonNullable<ReturnType<typeof retryNotice>> }) {
  const { openRun } = useNavigation();
  return (
    <section role="status" aria-label={notice.title} className={`${CARD_CLASS} border-warning-border`}>
      <h2 className="type-card-label flex items-center gap-2 text-ink">
        <AlertTriangle className="size-4 text-warning-text" aria-hidden="true" />
        {notice.title}
      </h2>
      <p>{notice.body}</p>
      <div className="flex flex-wrap gap-2">
        {notice.open && (
          <Button size="sm" variant="primary" onClick={() => openRun(notice.open!.runId)}>
            {notice.open.label}
          </Button>
        )}
        {notice.previous && notice.previous.runId !== runId && (
          <Button size="sm" variant="secondary-brand" onClick={() => openRun(notice.previous!.runId)}>
            {notice.previous.label}
          </Button>
        )}
      </div>
    </section>
  );
}

function RerunCard({ runId, notice }: { runId: string; notice: NonNullable<ReturnType<typeof evidenceRerunNotice>> }) {
  const { rerunEvidence } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const rerun = async () => {
    setBusy(true);
    try {
      const response = await rerunEvidence(runId);
      const { title, message } = rerunResultMessage(response.taskStatus);
      pushToast({ tone: response.taskStatus === 'SUCCEEDED' ? 'success' : 'info', title, message });
    } catch (err) {
      notifyApiError(toApiError(err), 'Không chạy lại được tra cứu');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section role="alert" aria-label={notice.title} className={`${CARD_CLASS} border-danger-border`}>
      <h2 className="type-card-label flex items-center gap-2 text-ink">
        <RotateCcw className="size-4 text-danger-text" aria-hidden="true" />
        {notice.title}
      </h2>
      <p>{notice.body}</p>
      <Button size="sm" variant="primary" loading={busy} disabled={busy} onClick={() => void rerun()}>
        {notice.actionLabel}
      </Button>
    </section>
  );
}
