import { cx } from '@client/lib/cx';

export interface WizardProgressBarProps {
  stepCount: number;
  /** 0-based index of the active step. */
  stepIndex: number;
  /** Title of the active step, read by screen readers only (the bar shows no numbers or labels). */
  stepTitle: string;
}

/**
 * Flush top-edge segmented progress bar (docs/ui-design-system.md §4.1): fixed at the exact top edge,
 * 5px high, 3px gaps, 1px radius. Completed segments are solid #A50064, the active one carries the MoMo
 * gradient, upcoming ones are #E4E7EC. Colors change over 250ms (the CSS reduced-motion rule shortens it).
 */
export function WizardProgressBar({ stepCount, stepIndex, stepTitle }: WizardProgressBarProps) {
  const current = Math.min(Math.max(stepIndex, 0), Math.max(stepCount - 1, 0));
  return (
    <div
      role="progressbar"
      aria-label="Tiến độ quy trình"
      aria-valuemin={1}
      aria-valuemax={stepCount}
      aria-valuenow={current + 1}
      aria-valuetext={`Bước ${current + 1} trên ${stepCount}: ${stepTitle}`}
      className="fixed inset-x-0 top-0 z-50 m-0 flex h-[5px] gap-[3px] bg-surface p-0"
    >
      {Array.from({ length: stepCount }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          data-state={index < current ? 'done' : index === current ? 'active' : 'todo'}
          className={cx(
            'h-full flex-1 rounded-[1px] [transition:background-color_250ms_ease]',
            index < current && 'bg-momo-pink-plus2',
            index === current && 'bg-momo-pink-plus2 bg-momo-progress-active',
            index > current && 'bg-[#E4E7EC]',
          )}
        />
      ))}
    </div>
  );
}
