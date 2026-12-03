import { Lock } from 'lucide-react';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { DECISION_LABELS } from '@client/lib/run-rules';
import type { DecisionController } from './use-decision';

/** Result or error of the last decision of a step, plus the reason the primary action is disabled. */
export function DecisionFeedback({
  controller,
  reason,
}: {
  controller: DecisionController;
  /** Reason the primary action is disabled; shown as a lock note when no decision feedback is on screen. */
  reason?: string | null;
}) {
  const { result, error } = controller;
  return (
    <div className="space-y-2.5">
      {reason && !error && (
        <div
          role="note"
          className="type-caption flex items-start gap-2 rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-warning-text"
        >
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{reason}</span>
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
    </div>
  );
}
