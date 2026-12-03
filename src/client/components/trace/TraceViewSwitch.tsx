import type { KeyboardEvent } from 'react';
import { cx } from '@client/lib/cx';
import { nextTraceViewMode, TRACE_VIEW_LABELS, TRACE_VIEW_ORDER, type TraceViewMode } from './trace-lookup';

export interface TraceViewSwitchProps {
  mode: TraceViewMode;
  idBase: string;
  panelId: string;
  onChange: (mode: TraceViewMode) => void;
}

export function traceViewTabId(idBase: string, mode: TraceViewMode): string {
  return `${idBase}-view-${mode}`;
}

/**
 * Centered 3-button segmented switch inside the "Sơ đồ truy vết" tab:
 * Sơ đồ | Tra cứu | Cách đọc và diễn biến.
 * Uses the §9.4 pill-switch styling and supports ArrowLeft/ArrowRight/Home/End keyboard navigation.
 */
export function TraceViewSwitch({ mode, idBase, panelId, onChange }: TraceViewSwitchProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: TraceViewMode) => {
    let next: TraceViewMode | null = null;
    if (event.key === 'ArrowRight') next = nextTraceViewMode(current, 1);
    else if (event.key === 'ArrowLeft') next = nextTraceViewMode(current, -1);
    else if (event.key === 'Home') next = TRACE_VIEW_ORDER[0];
    else if (event.key === 'End') next = TRACE_VIEW_ORDER[TRACE_VIEW_ORDER.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    document.getElementById(traceViewTabId(idBase, next))?.focus();
  };

  return (
    <div className="flex shrink-0 justify-center">
      <div
        role="tablist"
        aria-label="Chế độ xem sơ đồ truy vết"
        className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-line bg-surface p-1 shadow-card"
      >
        {TRACE_VIEW_ORDER.map((item) => {
          const active = mode === item;
          return (
            <button
              key={item}
              id={traceViewTabId(idBase, item)}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={panelId}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(item)}
              onKeyDown={(event) => onKeyDown(event, item)}
              className={cx(
                'h-9 whitespace-nowrap rounded-full px-3 text-[12.5px] transition-momo sm:px-4 sm:text-[13px]',
                'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
                active
                  ? 'bg-momo-pink-plus2 font-bold text-white shadow-cta'
                  : 'font-semibold text-ink-secondary hover:bg-momo-pink-minus2 hover:text-momo-pink-plus2',
              )}
            >
              {TRACE_VIEW_LABELS[item]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
