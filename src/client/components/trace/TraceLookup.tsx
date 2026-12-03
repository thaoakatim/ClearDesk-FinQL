import { useMemo, useRef, useState } from 'react';
import { Route, Search, X } from 'lucide-react';
import type { RunDetailResponse } from '@shared/types';
import { Button, Pill, type PillTone } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { TraceNodeDetail } from './TraceNodeDetail';
import { filterTraceNodes } from './trace-lookup';
import { currentBadgeLabel } from './trace-narrative';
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

export interface TraceLookupProps {
  model: TraceModel;
  detail: RunDetailResponse;
  selected: TraceNode | null;
  selectedId: string | null;
  onSelectNode: (nodeId: string) => void;
  onOpenStep: (stepId: string) => void;
  onOpenRun: (runId: string) => void;
  onShowOnDiagram: (nodeId: string) => void;
}

/**
 * Lookup mode of "Sơ đồ truy vết": left searchable list (failed cards prioritized first, accent-insensitive name/ID filter)
 * and right full `TraceNodeDetail` with quick jump back to the diagram card.
 */
export function TraceLookup({
  model,
  detail,
  selected,
  selectedId,
  onSelectNode,
  onOpenStep,
  onOpenRun,
  onShowOnDiagram,
}: TraceLookupProps) {
  const [query, setQuery] = useState('');
  const detailRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => filterTraceNodes(model.nodes, query), [model.nodes, query]);
  const failedCount = useMemo(() => model.nodes.filter((n) => n.status === 'FAILED').length, [model.nodes]);
  const badge = currentBadgeLabel(model);

  const pickNode = (nodeId: string) => {
    onSelectNode(nodeId);
    window.requestAnimationFrame(() => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      detailRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    });
  };

  if (model.nodes.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-card border border-dashed border-line-strong bg-subtle p-4 text-ink-secondary">
        <Route aria-hidden="true" className="size-5 shrink-0 text-ink-disabled" />
        <p className="type-body">Ticket này chưa có việc nào được ghi lại để tra cứu.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(250px,340px)_minmax(0,1fr)] lg:gap-4 desk:min-h-0 desk:flex-1 desk:grid-rows-[minmax(0,1fr)]">
      <div className="flex flex-col gap-2 rounded-card border border-line bg-subtle p-3 desk:min-h-0">
        <div role="search" className="relative shrink-0">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="text"
            role="searchbox"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Tìm theo tên việc hoặc mã..."
            aria-label="Tìm theo tên việc hoặc mã trong sơ đồ"
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full rounded-[10px] border border-line-strong bg-surface pl-9 pr-9 text-[13px] text-ink outline-none placeholder:text-ink-muted focus:border-momo-pink-plus2 focus:ring-3 focus:ring-momo-pink-minus2"
          />
          {query !== '' && (
            <button
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setQuery('')}
              className="transition-momo absolute right-1.5 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          )}
        </div>

        <p role="status" className="type-caption flex flex-wrap items-center justify-between gap-1 text-ink-muted">
          <span>
            <span className="num-tabular font-semibold text-ink">{filtered.length}</span>/{model.nodes.length} mục
          </span>
          {failedCount > 0 && <span className="font-semibold text-danger-text">{failedCount} sự cố xếp đầu</span>}
        </p>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface p-4 text-center">
            <p className="type-caption text-ink-secondary">Không tìm thấy mục nào khớp với từ khóa.</p>
            <Button variant="outline" size="sm" onClick={() => setQuery('')}>
              Xóa tìm kiếm
            </Button>
          </div>
        ) : (
          <ul aria-label="Danh sách mục tra cứu" className="space-y-1.5 desk:min-h-0 desk:flex-1 desk:overflow-y-auto desk:pr-0.5">
            {filtered.map((node) => {
              const isSelected = node.id === selectedId;
              const isFailed = node.status === 'FAILED';
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => pickNode(node.id)}
                    className={cx(
                      'transition-momo w-full rounded-xl border px-3 py-2 text-left',
                      'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
                      isSelected
                        ? 'border-momo-pink-plus2 bg-momo-pink-minus2'
                        : isFailed
                          ? 'border-danger-border bg-danger-bg hover:border-danger-solid'
                          : 'border-line bg-surface hover:border-momo-pink-minus1 hover:bg-canvas',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 min-w-0 text-[13px] font-semibold leading-[1.35] text-ink">{node.label}</span>
                      <Pill tone={STATUS_TONE[node.status]} className="shrink-0">
                        {TRACE_STATUS_LABELS[node.status]}
                      </Pill>
                    </div>
                    <div className="type-caption mt-1 flex flex-wrap items-center justify-between gap-1 text-ink-muted">
                      <code className="truncate font-mono text-[11px]">{node.displayId}</code>
                      <span className="shrink-0">
                        {TRACE_LANE_LABELS[node.actor]}
                        {node.isCurrent ? ` · ${badge}` : ''}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div ref={detailRef} className="space-y-2.5 desk:min-h-0 desk:overflow-y-auto desk:pr-0.5">
        {selected ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle px-3 py-2">
              <span className="type-caption min-w-0 truncate text-ink-secondary">
                Đang xem chi tiết <strong className="font-semibold text-ink">{selected.label}</strong>
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 shrink-0 px-2.5 text-[12px]"
                onClick={() => onShowOnDiagram(selected.id)}
              >
                Xem trên sơ đồ
              </Button>
            </div>
            <TraceNodeDetail
              node={selected}
              model={model}
              detail={detail}
              onOpenStep={onOpenStep}
              onOpenRun={onOpenRun}
            />
          </>
        ) : (
          <div className="flex items-center gap-2 rounded-card border border-dashed border-line-strong bg-subtle p-6 text-ink-secondary">
            <p className="type-body">Chọn một mục ở danh sách bên trái để xem chi tiết.</p>
          </div>
        )}
      </div>
    </div>
  );
}
