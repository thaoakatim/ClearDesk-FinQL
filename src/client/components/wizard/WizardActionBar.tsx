import { useId } from 'react';
import { ArrowLeft, Info, ShieldAlert } from 'lucide-react';
import { Button } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import type { ActionBarModel } from './action-bar-state';

export interface WizardActionBarProps {
  model: ActionBarModel;
  onBack: () => void;
  onPrimary: () => void;
}

/**
 * Fixed bottom action bar (docs/ui-design-system.md §4.4 and §7): an exact 2:8 grid, gray Back on the
 * left (20%) and the primary action on the right (80%), inside the same 1440px frame as the wizard body.
 * From `desk` the bar is exactly `--wizard-bottom` (76px) high. A blocked primary action explains itself in a 12px
 * label that floats above the bar (it never makes the bar taller) and is tied to the button through `aria-describedby`.
 * The label keeps clear of the "Tóm tắt ticket" card that folds into the bottom right corner.
 */
export function WizardActionBar({ model, onBack, onPrimary }: WizardActionBarProps) {
  const reasonId = useId();
  const showReason = model.disabled && model.reason !== undefined;
  const backLabel = model.backLabel ?? 'Quay lại';

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface px-4 pt-3 pb-action-bar shadow-nav md:px-6 desk:flex desk:h-(--wizard-bottom) desk:items-center desk:py-0">
      {showReason && (
        <div className="pointer-events-none absolute inset-x-0 bottom-full px-4 pb-2 md:px-6">
          <div className="mx-auto max-w-[1440px]">
            <p
              id={reasonId}
              role="status"
              aria-live="polite"
              className={cx(
                'type-caption pointer-events-auto flex w-fit max-w-[calc(100%_-_3.5rem)] items-start gap-1.5 rounded-xl border px-3 py-1.5 shadow-card sm:max-w-[min(640px,calc(100%_-_12rem))]',
                model.reasonIsBlocker
                  ? 'border-danger-border bg-danger-bg text-danger-text'
                  : 'border-line bg-surface text-ink-secondary',
              )}
            >
              {model.reasonIsBlocker ? (
                <ShieldAlert aria-hidden="true" className="mt-px size-3.5 shrink-0 text-danger-solid" />
              ) : (
                <Info aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              )}
              <span className="min-w-0 break-words">{model.reason}</span>
            </p>
          </div>
        </div>
      )}

      <div className="mx-auto w-full max-w-[1440px]">
        <div className="grid grid-cols-10 gap-[10px]">
          <Button
            variant="back"
            size="xl"
            onClick={onBack}
            disabled={model.backDisabled}
            aria-label={backLabel}
            title={backLabel}
            leftIcon={<ArrowLeft aria-hidden="true" className="size-[18px] shrink-0" />}
            className="col-span-2 min-w-0 gap-1.5 px-2! text-sm!"
          >
            <span className="hidden truncate sm:inline">{backLabel}</span>
          </Button>

          <Button
            variant={model.tone === 'danger' ? 'danger' : 'primary'}
            size="xl"
            onClick={onPrimary}
            disabled={model.disabled}
            loading={model.loading}
            aria-describedby={showReason ? reasonId : undefined}
            title={showReason ? model.reason : model.label}
            className="col-span-8 min-w-0 px-3!"
          >
            <span className="truncate">{model.label}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
