import type { KeyboardEvent } from 'react';
import { ListTree, Route, ScrollText, type LucideIcon } from 'lucide-react';
import { IconTile } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { useMediaQuery } from '@client/lib/use-media-query';
import {
  TRACE_SCREEN_TAB_ORDER,
  nextTraceScreenTab,
  traceScreenTabLabels,
  type TraceScreenTab,
} from './trace-screen-state';

const TAB_ICON: Readonly<Record<TraceScreenTab, LucideIcon>> = {
  trace: Route,
  tasks: ListTree,
  audit: ScrollText,
};

export interface TraceSideTabsProps {
  activeTab: TraceScreenTab;
  taskCount: number;
  auditCount: number;
  idBase: string;
  panelId: string;
  onSelect: (tab: TraceScreenTab) => void;
}

/**
 * Vertical tab rail for the Tasks & Audit log screen (240px column at `lg`, horizontal row below `lg`),
 * visually aligned with `QuickActionsRail`. Supports Up/Down arrows when vertical and Left/Right when horizontal.
 */
export function TraceSideTabs({
  activeTab,
  taskCount,
  auditCount,
  idBase,
  panelId,
  onSelect,
}: TraceSideTabsProps) {
  const isVertical = useMediaQuery('(min-width: 1024px)');
  const labels = traceScreenTabLabels(taskCount, auditCount);
  const tabId = (tab: TraceScreenTab) => `${idBase}-tab-${tab}`;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: TraceScreenTab) => {
    const prevKey = isVertical ? 'ArrowUp' : 'ArrowLeft';
    const nextKey = isVertical ? 'ArrowDown' : 'ArrowRight';
    let target: TraceScreenTab | null = null;
    if (event.key === nextKey) target = nextTraceScreenTab(current, 1);
    else if (event.key === prevKey) target = nextTraceScreenTab(current, -1);
    else if (event.key === 'Home') target = TRACE_SCREEN_TAB_ORDER[0];
    else if (event.key === 'End') target = TRACE_SCREEN_TAB_ORDER[TRACE_SCREEN_TAB_ORDER.length - 1];
    if (!target) return;

    event.preventDefault();
    onSelect(target);
    document.getElementById(tabId(target))?.focus();
  };

  return (
    <aside
      aria-label="Mục trong Tasks và Audit log"
      className="rounded-card border border-line bg-surface p-3 shadow-card lg:flex lg:min-h-0 lg:flex-col lg:p-4"
    >
      <p className="sr-only lg:not-sr-only lg:mb-3 lg:text-[13px] lg:font-semibold lg:text-ink-secondary">
        Chế độ xem
      </p>
      <div
        role="tablist"
        aria-label="Tasks & Audit log"
        aria-orientation={isVertical ? 'vertical' : 'horizontal'}
        className="grid grid-cols-3 gap-2 lg:flex lg:flex-col"
      >
        {TRACE_SCREEN_TAB_ORDER.map((tab) => {
          const active = activeTab === tab;
          const Icon = TAB_ICON[tab];
          return (
            <button
              key={tab}
              id={tabId(tab)}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={panelId}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(tab)}
              onKeyDown={(event) => onKeyDown(event, tab)}
              className={cx(
                'transition-momo flex min-h-[44px] flex-col items-center gap-1.5 rounded-squircle border px-2 py-2 text-center focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1 lg:min-h-[56px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-2 lg:text-left',
                active
                  ? 'border-momo-pink-minus1 bg-momo-pink-minus2 text-momo-pink-plus2'
                  : 'border-transparent bg-transparent text-ink hover:bg-momo-pink-minus2/60 lg:border-line lg:bg-subtle lg:hover:border-momo-pink-minus1',
              )}
            >
              <IconTile icon={Icon} size={44} tint={active ? 'brand' : 'neutral'} />
              <span className="text-xs font-semibold leading-[1.3] lg:text-[13px]">{labels[tab]}</span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
