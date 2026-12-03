import { useMemo } from 'react';
import { ExternalLink, Info, ListOrdered, TriangleAlert } from 'lucide-react';
import type { RunDetailResponse } from '@shared/types';
import { CopyButton } from '@client/components/common/CopyButton';
import { Button, Card, Pill, type PillTone } from '@client/components/ui';
import { auditActorName, describeAuditEntry } from '@client/lib/copy/audit-sentences';
import { explainErrorCode } from '@client/lib/copy/error-explainer';
import { cx } from '@client/lib/cx';
import { formatTime } from '@client/lib/format';
import { getStep, indexOfStep } from '@client/navigation/playbook-steps';
import { buildNodeFacts } from './trace-facts';
import { describeNodeMeaning } from './trace-narrative';
import { relatedAuditLogs } from './trace-related';
import { explainFailure, nodeToWizardStep } from './trace-remedy';
import { TRACE_LANE_LABELS, TRACE_STATUS_LABELS, type TraceModel, type TraceNode, type TraceStatus } from './trace-types';

const STATUS_TONE: Readonly<Record<TraceStatus, PillTone>> = {
  DONE: 'success',
  RUNNING: 'info',
  WAITING: 'warning',
  FAILED: 'danger',
  ROLLED_BACK: 'warning',
  SKIPPED: 'neutral',
  PENDING: 'neutral',
};

const AUDIT_ROW_CLASS: Readonly<Record<string, string>> = {
  danger: 'border-l-danger-solid',
  warning: 'border-l-warning-solid',
  success: 'border-l-success-solid',
  info: 'border-l-info-solid',
  brand: 'border-l-momo-pink-plus2',
  neutral: 'border-l-line-strong',
};

export interface TraceNodeDetailProps {
  node: TraceNode;
  model: TraceModel;
  detail: RunDetailResponse;
  /** Opens the workflow of this ticket on the screen that shows the card. */
  onOpenStep: (stepId: string) => void;
  /** Makes another ticket the open one (for a card that links to a ticket). */
  onOpenRun: (runId: string) => void;
}

/**
 * Everything the trace knows about one card: code, kind, who, when, how long, tries; for a card that went wrong the
 * cause, what the system did and what to do, with the code to report; the Audit log rows that belong to it; and a
 * button that opens the screen of the workflow that shows it. It only reads: nothing here writes anything.
 */
export function TraceNodeDetail({ node, model, detail, onOpenStep, onOpenRun }: TraceNodeDetailProps) {
  const facts = useMemo(() => buildNodeFacts(node, detail, model.now), [node, detail, model.now]);
  const failure = useMemo(() => explainFailure(node, model), [node, model]);
  const rows = useMemo(() => relatedAuditLogs(node, detail), [node, detail]);
  const stepId = nodeToWizardStep(model.run.playbook, node);
  const stepIndex = stepId ? indexOfStep(model.run.playbook, stepId) : -1;
  const stepTitle = stepIndex >= 0 ? getStep(model.run.playbook, stepIndex)?.title : undefined;
  const isLink = node.kind === 'PARENT_RUN' || node.kind === 'CHILD_RUN';
  const code = node.errorCode;
  const failed = node.status === 'FAILED';

  return (
    <Card as="section" aria-label={`Chi tiết: ${node.label}`} className="space-y-3 text-[13px]" padding="sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="type-card-label text-ink">{node.label}</h3>
          <p className="type-caption mt-0.5 text-ink-secondary">{describeNodeMeaning(node)}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Pill tone={STATUS_TONE[node.status]}>{TRACE_STATUS_LABELS[node.status]}</Pill>
          {!isLink && <Pill tone="neutral">{TRACE_LANE_LABELS[node.actor]}</Pill>}
          {node.isCurrent && <Pill tone="brand">{model.finished ? 'Dừng ở đây' : 'Đang ở đây'}</Pill>}
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {facts.map((fact) => (
          <div key={fact.label} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-baseline gap-2">
            <dt className="type-caption text-ink-muted">{fact.label}</dt>
            <dd className="min-w-0 text-ink">
              {fact.items ? (
                <ul className="space-y-0.5">
                  {fact.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : fact.mono ? (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <code className="break-all font-mono text-[12px] font-semibold">{fact.value}</code>
                </span>
              ) : (
                fact.value
              )}
            </dd>
          </div>
        ))}
      </dl>

      {failure && (
        <div
          role={failed ? 'alert' : 'note'}
          className={cx(
            'space-y-2 rounded-xl border px-3 py-2.5',
            failed ? 'border-danger-border bg-danger-bg' : 'border-warning-border bg-warning-bg',
          )}
        >
          <div className={cx('flex items-center gap-1.5 text-[13px] font-semibold', failed ? 'text-danger-text' : 'text-warning-text')}>
            {failed ? <TriangleAlert aria-hidden="true" className="size-4" /> : <Info aria-hidden="true" className="size-4" />}
            {failed ? 'Việc này gặp sự cố' : 'Vì sao việc này bị hoàn lại hoặc không chạy'}
          </div>
          <div className="space-y-1.5 text-ink-secondary">
            <p>
              <span className="font-semibold text-ink">Nguyên nhân: </span>
              {failure.cause}
            </p>
            <p>
              <span className="font-semibold text-ink">Hệ thống đã làm gì: </span>
              {failure.whatHappened}
            </p>
            <div>
              <p className="flex items-center gap-1.5 font-semibold text-ink">
                <ListOrdered aria-hidden="true" className="size-3.5" />
                Việc nên làm
              </p>
              <ol className="mt-0.5 list-decimal space-y-0.5 pl-5">
                {failure.nextSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            {code && (
              <p className="flex flex-wrap items-center gap-2 text-ink-muted">
                <span>Mã lỗi để báo kỹ thuật:</span>
                <code className="break-all font-mono text-[12px] font-semibold text-danger-text" title={explainErrorCode(code).cause}>
                  {code}
                </code>
                <CopyButton text={code} label="Sao chép mã lỗi" className="px-2 py-1" />
              </p>
            )}
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="space-y-1.5">
          <h4 className="type-caption font-semibold text-ink-muted">Audit log liên quan ({rows.length})</h4>
          <ol className="space-y-1">
            {rows.map((log) => {
              const sentence = describeAuditEntry(log);
              return (
                <li
                  key={log.audit_id}
                  className={cx('type-caption grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 rounded-lg border border-l-[3px] border-line bg-subtle px-2.5 py-1.5', AUDIT_ROW_CLASS[sentence.tone])}
                >
                  <time dateTime={log.created_at} className="tabular-nums text-ink-muted">
                    {formatTime(log.created_at)}
                  </time>
                  <div className="min-w-0">
                    <p className="text-ink">
                      <span className="font-semibold">{auditActorName(log)}</span> · {sentence.title}
                    </p>
                    <p className="break-words text-ink-secondary">{sentence.detail}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {isLink && node.ref.runId && (
          <Button variant="secondary-brand" size="sm" leftIcon={<ExternalLink aria-hidden="true" className="size-3.5" />} onClick={() => onOpenRun(node.ref.runId as string)}>
            Mở ticket này
          </Button>
        )}
        {!isLink && stepId && (
          <Button variant="secondary-brand" size="sm" leftIcon={<ExternalLink aria-hidden="true" className="size-3.5" />} onClick={() => onOpenStep(stepId)}>
            Mở bước liên quan{stepTitle ? `: ${stepTitle}` : ''}
          </Button>
        )}
      </div>
    </Card>
  );
}
