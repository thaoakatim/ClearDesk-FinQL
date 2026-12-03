import { ArrowUpRight, CheckCircle2, RefreshCw, ShieldAlert, TriangleAlert } from 'lucide-react';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { SkeletonBlock } from '@client/components/common/Skeleton';
import { Button, Pill } from '@client/components/ui';
import { CONSOLE_COPY } from '@client/lib/copy/finql-console';
import type { ConsolePanelView, ConsoleResultView } from './console-result';

export interface ConsoleExplanationProps {
  view: ConsolePanelView;
  onRetryExplain: () => void;
  onOpenTrace: () => void;
}

/** First line of the card: the command ran, or why it was refused. A refusal is explained with its code in small type. */
function StatusLine({ view }: { view: ConsoleResultView }) {
  const success = view.tone === 'success';
  return (
    <div
      role={success ? 'status' : 'alert'}
      className={
        success
          ? 'flex items-start gap-2 rounded-xl border border-success-border bg-success-bg px-3 py-2 text-success-text'
          : 'flex items-start gap-2 rounded-xl border border-danger-border bg-danger-bg p-3 text-danger-text'
      }
    >
      {success ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      ) : (
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      )}
      {success ? (
        // A command that ran is one line, so the explanation under it gets the room. The sentence about Tasks & Audit
        // log is the title of the button below.
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs leading-relaxed">
          <span className="text-[13px] font-semibold">{view.title}</span>
          {view.reference && <code className="break-all font-mono text-[11px] opacity-80">{view.reference}</code>}
        </div>
      ) : (
        <div className="min-w-0 space-y-1 text-xs leading-relaxed">
          <div className="text-[13px] font-semibold">{view.title}</div>
          {view.detail && <div className="break-words">{view.detail}</div>}
          {view.nextStep && <div className="break-words">{view.nextStep}</div>}
          {view.reference && <code className="block break-all font-mono text-[11px] opacity-80">{view.reference}</code>}
        </div>
      )}
    </div>
  );
}

/**
 * The result area of the FinQL Console, under the editor. It shows the status of the command, then the explanation Nova
 * Lite wrote from the result (or the fixed sentence when no AI answered), then the way to the full record in Tasks &
 * Audit log. Everything it draws comes from `describeConsolePanel`; this file only lays it out.
 */
export function ConsoleExplanation({ view, onRetryExplain, onOpenTrace }: ConsoleExplanationProps) {
  if (view.stage === 'running') {
    return (
      <div role="status" className="space-y-2 rounded-xl border border-line bg-subtle p-3 text-xs text-ink-secondary">
        <div>{CONSOLE_COPY.running}</div>
        <SkeletonBlock className="h-3 w-2/3" />
      </div>
    );
  }
  if (view.stage === 'idle' || view.status === null) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong bg-subtle p-3 text-xs text-ink-muted">
        {CONSOLE_COPY.idleHint}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <StatusLine view={view.status} />

      {view.stage === 'explaining' && (
        <div role="status" aria-live="polite" className="space-y-2 rounded-xl border border-line bg-surface p-3">
          <div className="text-xs text-ink-secondary">{CONSOLE_COPY.explaining}</div>
          <SkeletonBlock className="h-3 w-full" />
          <SkeletonBlock className="h-3 w-11/12" />
          <SkeletonBlock className="h-3 w-3/4" />
        </div>
      )}

      {view.explanation && (
        <section aria-live="polite" aria-label={CONSOLE_COPY.explanationHeading} className="space-y-2 rounded-xl border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="type-micro text-ink-muted">{CONSOLE_COPY.explanationHeading}</h4>
            {view.explanation.aiMode === 'fallback' ? (
              <Pill tone="neutral">{CONSOLE_COPY.fixedNote}</Pill>
            ) : (
              <AiModeBadge mode={view.explanation.aiMode} />
            )}
          </div>
          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">{view.explanation.answer}</p>
        </section>
      )}

      {view.problem && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-warning-border bg-warning-bg p-3 text-warning-text">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-1 text-xs leading-relaxed">
            <div className="text-[13px] font-semibold">{CONSOLE_COPY.explainFailedTitle}</div>
            <div className="break-words">{view.problem.title}</div>
            {view.problem.nextStep && <div className="break-words">{view.problem.nextStep}</div>}
            {view.problem.reference && <code className="block break-all font-mono text-[11px] opacity-80">{view.problem.reference}</code>}
          </div>
        </div>
      )}

      {(view.canRetryExplain || view.canOpenTrace) && (
        <div className="flex flex-wrap items-center gap-2">
          {view.canRetryExplain && (
            <Button variant="outline" size="sm" leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />} onClick={onRetryExplain}>
              {CONSOLE_COPY.retryExplain}
            </Button>
          )}
          {view.canOpenTrace && (
            <Button
              variant="secondary-brand"
              size="sm"
              title={view.status.detail || undefined}
              rightIcon={<ArrowUpRight aria-hidden="true" className="size-3.5" />}
              onClick={onOpenTrace}
            >
              {CONSOLE_COPY.openTrace}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
