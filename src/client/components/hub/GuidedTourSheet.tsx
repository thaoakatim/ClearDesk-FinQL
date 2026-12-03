import { useState } from 'react';
import { Check, Compass } from 'lucide-react';
import { BottomSheet, Button, IconTile, Pill } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { SheetHeader } from './SheetHeader';
import { TOUR_STEPS, type TourAction } from './tour-steps';

export type { TourAction, TourStep } from './tour-steps';

const TITLE_ID = 'guided-tour-title';
const STORAGE_KEY = 'cleardesk_guided_tour_checked';

function readChecked(): ReadonlySet<string> {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const known = new Set(TOUR_STEPS.map((s) => s.id));
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && known.has(v)));
  } catch (err) {
    console.warn('[Tour] Không đọc được tiến độ hướng dẫn, bắt đầu lại:', err);
    return new Set();
  }
}

function writeChecked(checked: ReadonlySet<string>): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...checked]));
  } catch (err) {
    console.warn('[Tour] Không lưu được tiến độ hướng dẫn:', err);
  }
}

export interface GuidedTourSheetProps {
  open: boolean;
  onClose: () => void;
  onAction: (action: TourAction) => void;
}

/** "Hướng dẫn chấm thi 2 phút": the 5 steps of `tour-steps.ts` as a checklist. Checkbox state lives in sessionStorage. */
export function GuidedTourSheet({ open, onClose, onAction }: GuidedTourSheetProps) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(readChecked);

  const update = (next: ReadonlySet<string>) => {
    setChecked(next);
    writeChecked(next);
  };

  const toggle = (id: string) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };

  const doneCount = TOUR_STEPS.filter((s) => checked.has(s.id)).length;

  return (
    <BottomSheet open={open} onClose={onClose} labelledBy={TITLE_ID} centerOnDesktop desktopWidth={600}>
      <SheetHeader
        titleId={TITLE_ID}
        title="Hướng dẫn chấm thi 2 phút"
        subtitle="5 bước thử nhanh: bốn quy trình xử lý, việc bảo vệ dữ liệu khách và phân quyền theo vai trò."
        onClose={onClose}
        closeLabel="Đóng hướng dẫn chấm thi"
        leading={<IconTile icon={Compass} size={44} tint="brand" />}
      />
      <div className="flex items-center justify-between gap-2 px-5 pb-2">
        <Pill tone={doneCount === TOUR_STEPS.length ? 'success' : 'brand'} size="md" className="num-tabular" role="status">
          Đã xong {doneCount}/{TOUR_STEPS.length} bước
        </Pill>
        <Button variant="ghost" size="sm" disabled={doneCount === 0} onClick={() => update(new Set())}>
          Bỏ đánh dấu hết
        </Button>
      </div>
      <ol className="space-y-2.5 px-5 pb-5">
        {TOUR_STEPS.map((step, index) => {
          const done = checked.has(step.id);
          const checkboxId = `tour-step-${step.id}`;
          return (
            <li
              key={step.id}
              className={cx(
                'rounded-tile border p-3.5',
                done ? 'border-success-border bg-success-bg/50' : 'border-line bg-surface',
              )}
            >
              <div className="flex items-start gap-3">
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={done}
                  onChange={() => toggle(step.id)}
                  className="mt-0.5 size-5 shrink-0 cursor-pointer accent-momo-pink-plus2"
                />
                <div className="min-w-0 flex-1">
                  <label htmlFor={checkboxId} className="flex cursor-pointer items-start gap-2 text-sm font-semibold leading-[1.35] text-ink">
                    <span className="num-tabular text-momo-pink-plus2">{index + 1}.</span>
                    <span className={cx(done && 'text-ink-secondary line-through decoration-ink-disabled')}>{step.title}</span>
                    {done ? <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-success-text" /> : null}
                  </label>
                  <p className="type-body mt-1.5 text-ink-secondary">{step.instruction}</p>
                  <p className="type-caption mt-1.5 rounded-squircle bg-subtle px-2.5 py-2 text-ink-secondary">
                    <span className="font-semibold text-ink">Kết quả mong đợi: </span>
                    {step.expected}
                  </p>
                  <Button
                    variant="secondary-brand"
                    size="md"
                    className="mt-2.5"
                    onClick={() => onAction(step.action)}
                    aria-label={`Bước ${index + 1}: ${step.actionLabel}`}
                  >
                    {step.actionLabel}
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </BottomSheet>
  );
}
