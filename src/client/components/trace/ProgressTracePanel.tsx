import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { Inbox, Link2, RefreshCw, Route } from 'lucide-react';
import type { RunDetailResponse } from '@shared/types';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { Button, Pill } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { runStatusInfo } from '@client/lib/copy/status-labels';
import { PLAYBOOK_NAMES } from '@client/lib/copy/terms';
import { cx } from '@client/lib/cx';
import { useNow } from '@client/lib/use-now';
import { useNavigation } from '@client/navigation/navigation-context';
import { TraceDiagram, TraceLegend } from './TraceDiagram';
import { TraceLookup } from './TraceLookup';
import { TraceNarrative } from './TraceNarrative';
import { TraceTaskList } from './TraceTaskList';
import { TraceViewSwitch, traceViewTabId } from './TraceViewSwitch';
import type { TraceViewMode } from './trace-lookup';
import { buildTraceModel, traceElapsedMs } from './trace-model';
import { countTrace, describeNodeTiming } from './trace-narrative';
import { pickInitialTraceNodeId } from './trace-screen-state';
import { formatClock, formatDuration } from './trace-time';
import { FINISHED_RUN_STATUSES, type TraceModel, type TraceNode } from './trace-types';

type PanelTab = 'trace' | 'tasks' | 'audit';

export interface ProgressTracePanelProps {
  /** Called after "Mở bước liên quan" has moved the workflow, so a drawer can close itself. */
  onNavigate?: () => void;
  nested?: boolean;
  className?: string;
}

const TAB_ORDER: readonly PanelTab[] = ['trace', 'tasks', 'audit'];

function EmptyBox({ children }: { children: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-line-strong bg-subtle p-6 text-center">
      <Inbox aria-hidden="true" className="size-7 text-ink-disabled" />
      <p className="type-body text-ink-secondary">{children}</p>
    </div>
  );
}

/**
 * Shared read-only trace state hook used by both `TraceScreen` and `ProgressTracePanel`.
 * Keeps the selected node synchronized across the 3 modes ("Sơ đồ", "Tra cứu", "Cách đọc và diễn biến").
 */
export function useTracePanelData() {
  const { tickets, activeRunId, activeRunDetail, runError, refreshActiveRun, selectRun } = useWorkspace();
  const [picked, setPicked] = useState<{ runId: string; nodeId: string } | null>(null);

  const unfinished = activeRunDetail ? !FINISHED_RUN_STATUSES.has(activeRunDetail.run.status) : false;
  const now = useNow(unfinished);
  const model = useMemo(() => (activeRunDetail ? buildTraceModel(activeRunDetail, { now }) : null), [activeRunDetail, now]);

  const selectedId = model ? pickInitialTraceNodeId(model, picked) : null;
  const selected: TraceNode | null = model && selectedId ? model.nodes.find((n) => n.id === selectedId) ?? null : null;

  const selectNode = (nodeId: string) => {
    if (!model) return;
    setPicked({ runId: model.run.runId, nodeId });
  };

  const openOtherTicket = (runId: string) => {
    setPicked(null);
    selectRun(runId);
  };

  return {
    tickets,
    activeRunId,
    activeRunDetail,
    runError,
    refreshActiveRun,
    model,
    selectedId,
    selected,
    selectNode,
    openOtherTicket,
  };
}

export interface TraceDiagramStageProps {
  model: TraceModel;
  selected: TraceNode | null;
  selectedId: string | null;
  onSelectNode: (nodeId: string) => void;
  onOpenOtherTicket: (runId: string) => void;
  onInspectLookup: () => void;
  /** Optional extra trailing control rendered on the status line (used by embedded compact views). */
  statusTrailing?: React.ReactNode;
}

/** Mode 1 ("Sơ đồ"): status summary, linked tickets, full-height horizontally scrollable diagram, legend, and lookup link strip. */
export function TraceDiagramStage({
  model,
  selected,
  selectedId,
  onSelectNode,
  onOpenOtherTicket,
  onInspectLookup,
  statusTrailing,
}: TraceDiagramStageProps) {
  const links = model.nodes.filter((n) => n.kind === 'PARENT_RUN' || n.kind === 'CHILD_RUN');
  const counts = countTrace(model);
  const elapsed = traceElapsedMs(model);
  const runInfo = runStatusInfo(model.run.status);

  return (
    <div className="flex flex-1 flex-col gap-2.5 desk:min-h-0">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <Pill tone={runInfo.tone} title={runInfo.explanation}>
          {runInfo.label}
        </Pill>
        <span className="type-caption text-ink-secondary">
          Bắt đầu lúc <span className="num-tabular">{formatClock(model.startedAt)}</span>
          {elapsed !== null && (
            <>
              {' · '}
              {model.finished ? 'Tổng thời gian' : 'Đã chạy'}{' '}
              <span className="num-tabular">{formatDuration(elapsed)}</span>
            </>
          )}
          {counts.total > 0 && counts.failed === 0 && (
            <>
              {' · '}
              <span className="num-tabular">{counts.done}</span>/<span className="num-tabular">{counts.total}</span> việc đã xong
            </>
          )}
        </span>
        {counts.failed > 0 && <Pill tone="danger">{counts.failed} việc gặp sự cố</Pill>}
        {statusTrailing}
      </div>

      {links.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="type-caption font-semibold text-ink-muted">Ticket liên quan</span>
          {links.map((link) => {
            const timing = describeNodeTiming(link, model.now);
            return (
              <button
                key={link.id}
                type="button"
                onClick={() => link.ref.runId && onOpenOtherTicket(link.ref.runId)}
                className="transition-momo flex items-center gap-2 rounded-xl border border-momo-pink-minus1 bg-momo-pink-minus2 px-2.5 py-1.5 text-left hover:border-momo-pink-plus1 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
              >
                <Link2 aria-hidden="true" className="size-4 shrink-0 text-momo-pink-plus2" />
                <span className="min-w-0">
                  <span className="block text-[12px] font-semibold text-ink">{link.label}</span>
                  <span className="type-caption block text-ink-secondary">
                    <code className="font-mono text-[11px]">{link.displayId}</code> · {timing.span} · lúc {timing.clock}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {model.nodes.length === 0 ? (
        <div className="flex flex-1 items-center justify-center gap-2 rounded-card border border-dashed border-line-strong bg-subtle p-4 text-ink-secondary">
          <Route aria-hidden="true" className="size-5 shrink-0 text-ink-disabled" />
          <p className="type-body">Ticket này chưa có việc nào được ghi lại, nên chưa có sơ đồ.</p>
        </div>
      ) : (
        <>
          <div className="flex flex-col desk:min-h-0 desk:flex-1 desk:overflow-y-auto desk:pr-0.5">
            <TraceDiagram model={model} selectedId={selectedId} onSelect={onSelectNode} className="my-auto w-full" />
          </div>
          <div className="shrink-0">
            <TraceLegend model={model} />
          </div>
          {selected && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle px-3 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="type-caption text-ink-muted">Đang chọn:</span>
                <span
                  className={cx(
                    'truncate text-[13px] font-semibold',
                    selected.status === 'FAILED' ? 'text-danger-text' : 'text-ink',
                  )}
                >
                  {selected.label}
                </span>
                <code className="font-mono text-[11px] text-ink-muted">{selected.displayId}</code>
              </div>
              <Button variant="secondary-brand" size="sm" onClick={onInspectLookup}>
                Xem chi tiết ở Tra cứu
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export interface TraceOverviewTabsProps {
  detail: RunDetailResponse;
  model: TraceModel;
  selected: TraceNode | null;
  selectedId: string | null;
  viewMode: TraceViewMode;
  onViewModeChange: (mode: TraceViewMode) => void;
  onSelectNode: (nodeId: string) => void;
  onOpenOtherTicket: (runId: string) => void;
  onOpenStep: (stepId: string) => void;
  statusTrailing?: React.ReactNode;
}

/**
 * The 3-mode trace overview inside the "Sơ đồ truy vết" tab:
 * centered switch ("Sơ đồ" | "Tra cứu" | "Cách đọc và diễn biến") sharing the active selected card across modes.
 */
export function TraceOverviewTabs({
  detail,
  model,
  selected,
  selectedId,
  viewMode,
  onViewModeChange,
  onSelectNode,
  onOpenOtherTicket,
  onOpenStep,
  statusTrailing,
}: TraceOverviewTabsProps) {
  const idBase = useId().replace(/:/g, '');
  const panelId = `${idBase}-view-panel`;

  return (
    <div className="flex flex-1 flex-col gap-3 desk:min-h-0">
      <TraceViewSwitch mode={viewMode} idBase={idBase} panelId={panelId} onChange={onViewModeChange} />

      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={traceViewTabId(idBase, viewMode)}
        className="flex flex-1 flex-col desk:min-h-0"
      >
        {viewMode === 'diagram' && (
          <TraceDiagramStage
            model={model}
            selected={selected}
            selectedId={selectedId}
            onSelectNode={onSelectNode}
            onOpenOtherTicket={onOpenOtherTicket}
            onInspectLookup={() => onViewModeChange('lookup')}
            statusTrailing={statusTrailing}
          />
        )}
        {viewMode === 'lookup' && (
          <TraceLookup
            model={model}
            detail={detail}
            selected={selected}
            selectedId={selectedId}
            onSelectNode={onSelectNode}
            onOpenStep={onOpenStep}
            onOpenRun={onOpenOtherTicket}
            onShowOnDiagram={(nodeId) => {
              onSelectNode(nodeId);
              onViewModeChange('diagram');
            }}
          />
        )}
        {viewMode === 'narrative' && <TraceNarrative model={model} />}
      </div>
    </div>
  );
}

/**
 * Embeddable "Tasks & Audit log" panel reusing `useTracePanelData` and the 3-mode `TraceOverviewTabs`.
 */
export function ProgressTracePanel({ onNavigate, nested = false, className }: ProgressTracePanelProps) {
  const { activeRunId, activeRunDetail, runError, refreshActiveRun, model, selectedId, selected, selectNode, openOtherTicket } =
    useTracePanelData();
  const { openRun } = useNavigation();
  const [tab, setTab] = useState<PanelTab>('trace');
  const [viewMode, setViewMode] = useState<TraceViewMode>('diagram');
  const idBase = useId().replace(/:/g, '');

  if (!activeRunId) {
    return <EmptyBox>Chọn một ticket để xem Tasks & Audit log của ticket đó.</EmptyBox>;
  }
  if (!activeRunDetail || !model) {
    if (runError) return <ErrorNotice error={runError} onRetry={() => void refreshActiveRun()} />;
    return (
      <div aria-busy="true" className="space-y-3">
        <SkeletonCard lines={2} />
        <SkeletonCard lines={5} />
      </div>
    );
  }

  const detail = activeRunDetail;
  const taskCount = model.nodes.filter((n) => n.kind === 'TASK').length;

  const showInDiagram = (nodeId: string) => {
    setTab('trace');
    setViewMode('diagram');
    selectNode(nodeId);
  };
  const openStep = (stepId: string) => {
    openRun(model.run.runId, stepId);
    onNavigate?.();
  };

  const tabLabel: Readonly<Record<PanelTab, string>> = {
    trace: 'Sơ đồ truy vết',
    tasks: `Tasks (${taskCount})`,
    audit: `Audit log (${detail.auditLogs.length})`,
  };
  const tabId = (t: PanelTab) => `${idBase}-tab-${t}`;
  const panelId = `${idBase}-panel`;
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, current: PanelTab) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = TAB_ORDER[(TAB_ORDER.indexOf(current) + step + TAB_ORDER.length) % TAB_ORDER.length];
    setTab(next);
    document.getElementById(tabId(next))?.focus();
  };

  return (
    <div className={cx('flex flex-1 flex-col space-y-3 desk:min-h-0', className)}>
      <div role="tablist" aria-label="Tasks & Audit log" className={cx('flex shrink-0 flex-wrap', nested ? 'gap-5 border-b border-line' : 'gap-1.5')}>
        {TAB_ORDER.map((t) => {
          const active = tab === t;
          return (
            <button
              key={t}
              id={tabId(t)}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={panelId}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(t)}
              onKeyDown={(event) => onTabKey(event, t)}
              className={cx(
                'text-[13px] transition-momo focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
                nested
                  ? cx(
                      '-mb-px h-9 border-b-2 px-0.5',
                      active ? 'border-momo-pink-plus2 font-semibold text-momo-pink-plus2' : 'border-transparent font-medium text-ink-muted hover:text-ink',
                    )
                  : cx(
                      'h-8 rounded-full px-3.5',
                      active ? 'bg-momo-pink-minus2 font-semibold text-momo-pink-plus2' : 'font-medium text-ink-muted hover:bg-subtle hover:text-ink',
                    ),
              )}
            >
              {tabLabel[t]}
            </button>
          );
        })}
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={tabId(tab)} className="flex flex-1 flex-col desk:min-h-0">
        {tab === 'trace' && (
          <TraceOverviewTabs
            detail={detail}
            model={model}
            selected={selected}
            selectedId={selectedId}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onSelectNode={selectNode}
            onOpenOtherTicket={openOtherTicket}
            onOpenStep={openStep}
            statusTrailing={
              <>
                <Pill tone="brand">{PLAYBOOK_NAMES[model.run.playbook]}</Pill>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-7 px-2 text-[12px]"
                  leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
                  onClick={() => void refreshActiveRun()}
                >
                  Tải lại
                </Button>
              </>
            }
          />
        )}

        {tab === 'tasks' && <TraceTaskList detail={detail} model={model} onShowInDiagram={showInDiagram} />}

        {tab === 'audit' && <ActivityLog logs={detail.auditLogs} />}
      </div>
    </div>
  );
}
