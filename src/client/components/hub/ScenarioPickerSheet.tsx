import { useState } from 'react';
import { FlaskConical, Loader2 } from 'lucide-react';
import type { ScenarioId } from '@shared/types';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { BottomSheet, IconTile, Pill } from '@client/components/ui';
import { notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { FEATURE_TITLES } from '@client/lib/copy/terms';
import { cx } from '@client/lib/cx';
import { useNavigation } from '@client/navigation/navigation-context';
import { SCENARIO_OPTIONS } from './scenario-catalog';
import { SheetHeader } from './SheetHeader';

const TITLE_ID = 'scenario-picker-title';

export interface ScenarioPickerSheetProps {
  open: boolean;
  onClose: () => void;
}

/**
 * All 8 sample tickets. Choosing one creates it through `startScenario`, which opens the workflow on the
 * new run once its detail has loaded. The sheet closes on success and shows the error inline on failure.
 */
export function ScenarioPickerSheet({ open, onClose }: ScenarioPickerSheetProps) {
  const { startScenario } = useNavigation();
  const [pendingId, setPendingId] = useState<ScenarioId | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const busy = pendingId !== null;

  const choose = async (id: ScenarioId) => {
    if (busy) return;
    setPendingId(id);
    setError(null);
    try {
      await startScenario(id);
      setPendingId(null);
      onClose();
    } catch (err) {
      const apiError = toApiError(err);
      setPendingId(null);
      setError(apiError);
      notifyApiError(apiError, 'Không nạp được ticket mẫu');
    }
  };

  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={close}
      labelledBy={TITLE_ID}
      centerOnDesktop
      desktopWidth={560}
      closeOnBackdropClick={!busy}
      closeOnEscape={!busy}
    >
      <SheetHeader
        titleId={TITLE_ID}
        title={FEATURE_TITLES.scenarios}
        subtitle="Chọn một tình huống mẫu. Hệ thống tạo ticket thử và mở quy trình xử lý từng bước."
        onClose={close}
        closeLabel="Đóng danh sách ticket mẫu"
        leading={<IconTile icon={FlaskConical} size={44} tint="brand" />}
      />
      {error ? (
        <div className="px-5 pb-2">
          <ErrorNotice error={error} />
        </div>
      ) : null}
      <ul aria-busy={busy} className="space-y-2 px-5 pb-5 pt-1">
        {SCENARIO_OPTIONS.map((scenario) => {
          const isPending = pendingId === scenario.id;
          return (
            <li key={scenario.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose(scenario.id)}
                aria-label={`${scenario.group}: ${scenario.label}. ${scenario.description}`}
                className={cx(
                  'transition-momo flex min-h-[60px] w-full items-center gap-3 rounded-tile border bg-surface px-3.5 py-3 text-left',
                  'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
                  isPending ? 'border-momo-pink-plus2 bg-momo-pink-minus2/60' : 'border-line',
                  busy && !isPending
                    ? 'cursor-not-allowed opacity-55'
                    : 'hover:border-momo-pink-minus1 hover:bg-subtle active:border-momo-pink-plus2 active:bg-momo-pink-minus2/60',
                )}
              >
                <Pill tone={scenario.groupTone} className="shrink-0 font-bold">
                  {scenario.group}
                </Pill>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold leading-[1.35] text-ink">{scenario.label}</span>
                  <span className="type-caption mt-0.5 block text-ink-muted">{scenario.description}</span>
                </span>
                {isPending ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-momo-pink-plus2" role="status">
                    <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                    Đang nạp…
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </BottomSheet>
  );
}
