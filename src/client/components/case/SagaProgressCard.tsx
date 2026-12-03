import { Circle, CircleCheck, CircleMinus, CircleX, ListChecks, LoaderCircle, Undo2, type LucideIcon } from 'lucide-react';
import type { SagaStep, SagaStepStatus } from '@shared/types';
import { Card, Pill } from '@client/components/ui';
import { explainErrorCode } from '@client/lib/copy/error-explainer';
import { compensationLabel, sagaStepLabel } from '@client/lib/copy/saga-labels';
import { sagaStepStatusInfo, walletStatusInfo } from '@client/lib/copy/status-labels';
import { cx } from '@client/lib/cx';
import { displayedStepStatus, orderedSteps, progressChip, summarizeSagaProgress, walletStatusOf } from './saga-progress';

const CARD_LABEL = 'Tiến độ thực hiện';

interface StepIconStyle {
  Icon: LucideIcon;
  className: string;
  spin?: boolean;
}

/** One icon per status, so a step reads at a glance even before the chip is read. */
const STEP_ICON: Readonly<Record<SagaStepStatus, StepIconStyle>> = {
  PENDING: { Icon: Circle, className: 'text-ink-disabled' },
  RUNNING: { Icon: LoaderCircle, className: 'text-info-solid', spin: true },
  SUCCEEDED: { Icon: CircleCheck, className: 'text-success-solid' },
  FAILED: { Icon: CircleX, className: 'text-danger-solid' },
  COMPENSATING: { Icon: Undo2, className: 'text-warning-solid' },
  COMPENSATED: { Icon: Undo2, className: 'text-warning-solid' },
  SKIPPED: { Icon: CircleMinus, className: 'text-ink-disabled' },
};

const ROW_CLASS: Readonly<Partial<Record<SagaStepStatus, string>>> = {
  FAILED: 'border-danger-border bg-danger-bg',
  COMPENSATING: 'border-warning-border bg-warning-bg',
  COMPENSATED: 'border-warning-border bg-warning-bg',
};

function StepIcon({ status }: { status: SagaStepStatus }) {
  const { Icon, className, spin } = STEP_ICON[status];
  return <Icon aria-hidden="true" className={cx('mt-px size-4 shrink-0', className, spin && 'motion-safe:animate-spin')} />;
}

/** Why a step failed and what to do, in words, with the code kept small so a person can quote it to the technical team. */
function FailureNote({ errorCode }: { errorCode: string | null }) {
  const explanation = explainErrorCode(errorCode);
  return (
    <div className="ml-6 space-y-0.5 rounded-lg border border-danger-border bg-surface px-2.5 py-1.5 text-ink-secondary">
      <p>
        <span className="font-semibold text-danger-text">Nguyên nhân:</span> {explanation.cause}
      </p>
      <p>
        <span className="font-semibold text-ink">Nên làm:</span> {explanation.nextStep}
      </p>
      {errorCode && (
        <p className="text-ink-muted">
          Mã lỗi để báo kỹ thuật: <code className="break-all font-mono text-[11px] font-semibold text-danger-text">{errorCode}</code>
        </p>
      )}
    </div>
  );
}

/**
 * "Tiến độ thực hiện": the steps of a run in order, each as "Bước N: what it does" with a chip for where it stands.
 * A step that left a wallet in a new state says so in words; a failed step says why and what to do; a step that was
 * undone reads "Đã hoàn lại" and names the undo. No status or step code is ever shown as text.
 */
export function SagaProgressCard({ steps }: { steps: SagaStep[] }) {
  if (steps.length === 0) {
    return null;
  }

  const progress = summarizeSagaProgress(steps);
  const chip = progressChip(progress);

  return (
    <Card as="section" aria-label={CARD_LABEL} className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-card-label flex items-center gap-1.5 text-ink">
          <ListChecks aria-hidden="true" className="size-4 text-momo-pink-plus2" />
          {CARD_LABEL}
        </h3>
        <Pill tone={chip.tone} className="tabular-nums">
          {chip.label}
        </Pill>
      </div>

      <ol className="space-y-1.5">
        {orderedSteps(steps).map((step) => {
          const status = displayedStepStatus(step, progress.halted);
          const info = sagaStepStatusInfo(status);
          const walletStatus = walletStatusOf(step);
          const wallet = walletStatus ? walletStatusInfo(walletStatus) : null;
          const neverRan = status === 'SKIPPED' && step.status === 'PENDING';
          return (
            <li key={step.step_id} className={cx('type-caption space-y-1 rounded-xl border px-3 py-2', ROW_CLASS[status] ?? 'border-line bg-subtle')}>
              <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                <span className="flex min-w-0 items-start gap-2 text-ink">
                  <StepIcon status={status} />
                  <span className="min-w-0">
                    <span className="font-semibold">Bước {step.step_index}:</span> {sagaStepLabel(step.action_name)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {wallet && (
                    <Pill tone={wallet.tone} title={wallet.explanation}>
                      {wallet.label}
                    </Pill>
                  )}
                  <Pill tone={info.tone} title={info.explanation}>
                    {info.label}
                  </Pill>
                </span>
              </div>
              {wallet && <div className="pl-6 text-ink-muted">{wallet.explanation}</div>}
              {status === 'COMPENSATED' && step.compensate_action && (
                <div className="pl-6 text-ink-muted">Việc đã làm để hoàn lại: {compensationLabel(step.compensate_action)}.</div>
              )}
              {neverRan && <div className="pl-6 text-ink-muted">Không chạy vì các bước trước đã dừng.</div>}
              {status === 'FAILED' && <FailureNote errorCode={step.error_code} />}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
