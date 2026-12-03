import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Inbox, Link2, RefreshCw, Route } from 'lucide-react';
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
import { TraceNarrative } from './TraceNarrative';
import { TraceNodeDetail } from './TraceNodeDetail';
import { TraceTaskList } from './TraceTaskList';
import { buildTraceModel, traceElapsedMs } from './trace-model';
import { countTrace, describeNodeTiming } from './trace-narrative';
import { formatClock, formatDuration } from './trace-time';
import { FINISHED_RUN_STATUSES, type TraceNode } from './trace-types';

type PanelTab = 'trace' | 'tasks' | 'audit';

export interface ProgressTracePanelProps {
  /** Called after "Mở bước liên quan" has moved the workflow, so a drawer can close itself. */
  onNavigate?: () => void;
  /**
   * The panel sits inside a pane that already has a row of tabs (the "Tasks & Audit log" tab of the assistant pane). Its
   * three tabs are then drawn as underlined sub-tabs, so they read as a second level and not as a second row of the same pills.
   */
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
 * "Tasks & Audit log" of the open ticket, with three tabs: "Sơ đồ truy vết" (the trace diagram with a description for
 * staff), "Tasks" (the jobs of the system in plain words) and "Audit log" (what happened, one sentence per row). It shows
 * an empty state when no ticket is open and a skeleton while the ticket loads. It only reads: nothing here writes.
 */
export function ProgressTracePanel({ onNavigate, nested = false, className }: ProgressTracePanelProps) {
  const { activeRunId, activeRunDetail, runError, refreshActiveRun, selectRun } = useWorkspace();
  const { openRun } = useNavigation();
  const [tab, setTab] = useState<PanelTab>('trace');
  const [picked, setPicked] = useState<{ runId: string; nodeId: string } | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const idBase = useId().replace(/:/g, '');

  const unfinished = activeRunDetail ? !FINISHED_RUN_STATUSES.has(activeRunDetail.run.status) : false;
  const now = useNow(unfinished);
  const model = useMemo(() => (activeRunDetail ? buildTraceModel(activeRunDetail, { now }) : null), [activeRunDetail, now]);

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
  const failedNode = model.nodes.find((n) => n.status === 'FAILED');
  const pickedId = picked && picked.runId === model.run.runId && model.nodes.some((n) => n.id === picked.nodeId) ? picked.nodeId : null;
  const selectedId = pickedId ?? failedNode?.id ?? model.currentNodeId;
  const selected: TraceNode | null = model.nodes.find((n) => n.id === selectedId) ?? null;
  const links = model.nodes.filter((n) => n.kind === 'PARENT_RUN' || n.kind === 'CHILD_RUN');
  const counts = countTrace(model);
  const elapsed = traceElapsedMs(model);
  const runInfo = runStatusInfo(model.run.status);
  const taskCount = model.nodes.filter((n) => n.kind === 'TASK').length;

  const select = (nodeId: string) => {
    setPicked({ runId: model.run.runId, nodeId });
    window.requestAnimationFrame(() => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      detailRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    });
  };
  const showInDiagram = (nodeId: string) => {
    setTab('trace');
    select(nodeId);
  };
  const openStep = (stepId: string) => {
    openRun(model.run.runId, stepId);
    onNavigate?.();
  };
  const openOtherTicket = (runId: string) => {
    setPicked(null);
    selectRun(runId);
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
    <div className={cx('space-y-3', className)}>
      <div role="tablist" aria-label="Tasks & Audit log" className={cx('flex flex-wrap', nested ? 'gap-5 border-b border-line' : 'gap-1.5')}>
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

      <div id={panelId} role="tabpanel" aria-labelledby={tabId(tab)} className="space-y-3">
        {tab === 'trace' && (
          <>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <Pill tone="brand">{PLAYBOOK_NAMES[model.run.playbook]}</Pill>
              <Pill tone={runInfo.tone} title={runInfo.explanation}>
                {runInfo.label}
              </Pill>
              <span className="type-caption text-ink-secondary">
                Bắt đầu lúc <span className="tabular-nums">{formatClock(model.startedAt)}</span>
                {elapsed !== null && (
                  <>
                    {' · '}
                    {model.finished ? 'Tổng thời gian' : 'Đã chạy'} <span className="tabular-nums">{formatDuration(elapsed)}</span>
                  </>
                )}
                {counts.total > 0 && counts.failed === 0 && (
                  <>
                    {' · '}
                    <span className="tabular-nums">{counts.done}</span>/<span className="tabular-nums">{counts.total}</span> việc đã xong
                  </>
                )}
              </span>
              {counts.failed > 0 && <Pill tone="danger">{counts.failed} việc gặp sự cố</Pill>}
              <Button variant="ghost" size="sm" className="ml-auto h-7 px-2 text-[12px]" leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />} onClick={() => void refreshActiveRun()}>
                Tải lại
              </Button>
            </div>

            {links.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="type-caption font-semibold text-ink-muted">Ticket liên quan</span>
                {links.map((link) => {
                  const timing = describeNodeTiming(link, model.now);
                  return (
                    <button
                      key={link.id}
                      type="button"
                      onClick={() => link.ref.runId && openOtherTicket(link.ref.runId)}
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
              <div className="flex items-center gap-2 rounded-card border border-dashed border-line-strong bg-subtle p-4 text-ink-secondary">
                <Route aria-hidden="true" className="size-5 shrink-0 text-ink-disabled" />
                <p className="type-body">Ticket này chưa có việc nào được ghi lại, nên chưa có sơ đồ.</p>
              </div>
            ) : (
              <>
                <TraceDiagram model={model} selectedId={selectedId} onSelect={select} />
                <TraceLegend model={model} />
                {selected && (
                  <div ref={detailRef} className="scroll-mt-2">
                    <TraceNodeDetail node={selected} model={model} detail={detail} onOpenStep={openStep} onOpenRun={openOtherTicket} />
                  </div>
                )}
              </>
            )}
            <TraceNarrative model={model} />
          </>
        )}

        {tab === 'tasks' && <TraceTaskList detail={detail} model={model} onShowInDiagram={showInDiagram} />}

        {tab === 'audit' && <ActivityLog logs={detail.auditLogs} />}
      </div>
    </div>
  );
}
