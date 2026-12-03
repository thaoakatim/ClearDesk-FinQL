import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Inbox, RefreshCw } from 'lucide-react';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { Button, Pill } from '@client/components/ui';
import { PLAYBOOK_NAMES } from '@client/lib/copy/terms';
import { cx } from '@client/lib/cx';
import { useNavigation } from '@client/navigation/navigation-context';
import { TraceOverviewTabs, useTracePanelData } from './ProgressTracePanel';
import { TraceSideTabs } from './TraceSideTabs';
import { TraceTaskList } from './TraceTaskList';
import type { TraceViewMode } from './trace-lookup';
import { formatTraceTicketOption, selectableTraceTickets, type TraceScreenTab } from './trace-screen-state';

/**
 * Full-screen "Tasks & Audit log" view (`fixed inset-0`) mounted above the Hub or active Wizard step.
 * Because the underlying screen stays mounted (marked `inert`), closing this view returns the staff member
 * to the exact screen, step and unsaved form fields they came from.
 */
export function TraceScreen() {
  const { traceScreenOpen, closeTraceScreen, openRun } = useNavigation();

  if (!traceScreenOpen) return null;

  return <TraceScreenContent onClose={closeTraceScreen} onOpenRun={openRun} />;
}

interface TraceScreenContentProps {
  onClose: () => void;
  onOpenRun: (runId: string, stepId?: string) => void;
}

function TraceScreenContent({ onClose, onOpenRun }: TraceScreenContentProps) {
  const { tickets, activeRunId, activeRunDetail, runError, refreshActiveRun, model, selectedId, selected, selectNode, openOtherTicket } =
    useTracePanelData();
  const [tab, setTab] = useState<TraceScreenTab>('trace');
  const [viewMode, setViewMode] = useState<TraceViewMode>('diagram');
  const backRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const idBase = useId().replace(/:/g, '');
  const titleId = `${idBase}-title`;
  const panelId = `${idBase}-panel`;

  // Capture the trigger control before mounting, focus "Quay lại", listen for Escape, and restore focus on exit.
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backRef.current?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Leave nested modals/drawers in charge of Escape while one is open above this screen.
      if (document.querySelector('[data-overlay-placement]')) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, []);

  const ticketChoices = useMemo(() => selectableTraceTickets(tickets), [tickets]);
  const selectedRunOption = activeRunId ?? '';

  const taskCount = model ? model.nodes.filter((n) => n.kind === 'TASK').length : 0;
  const auditCount = activeRunDetail ? activeRunDetail.auditLogs.length : 0;

  const showInDiagram = (nodeId: string) => {
    setTab('trace');
    setViewMode('diagram');
    selectNode(nodeId);
  };

  return (
    <div
      role="region"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-canvas desk:overflow-hidden"
    >
      <header className="shrink-0 border-b border-line bg-surface px-4 md:px-6">
        <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center justify-between gap-2 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              ref={backRef}
              variant="back"
              size="sm"
              leftIcon={<ArrowLeft aria-hidden="true" className="size-4" />}
              onClick={onClose}
            >
              Quay lại
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={titleId} className="type-h2 truncate text-ink-black">
                  Tasks &amp; Audit log
                </h2>
                {activeRunDetail && (
                  <Pill tone="brand" className="hidden sm:inline-flex">
                    {PLAYBOOK_NAMES[activeRunDetail.run.playbook_type]}
                  </Pill>
                )}
              </div>
              {activeRunDetail && (
                <p className="type-caption truncate text-ink-muted">
                  Ticket <code className="font-mono text-[11px]">{activeRunDetail.ticket.ticket_id}</code> · Lượt{' '}
                  <code className="font-mono text-[11px]">{activeRunDetail.run.run_id}</code>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${idBase}-ticket-select`} className="sr-only">
              Chọn ticket để xem
            </label>
            <select
              id={`${idBase}-ticket-select`}
              aria-label="Chọn ticket để xem"
              value={ticketChoices.some((t) => t.latest_run_id === selectedRunOption) ? selectedRunOption : ''}
              onChange={(event) => {
                const runId = event.target.value;
                if (runId) openOtherTicket(runId);
              }}
              disabled={ticketChoices.length === 0}
              className="h-9 max-w-[230px] truncate rounded-[10px] border border-line-strong bg-surface px-2.5 text-[13px] text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1 disabled:bg-disabled disabled:text-ink-disabled sm:max-w-[320px]"
            >
              <option value="">
                {ticketChoices.length === 0 ? 'Chưa có ticket nào' : 'Chọn ticket để xem…'}
              </option>
              {ticketChoices.map((ticket) => (
                <option key={ticket.ticket_id} value={ticket.latest_run_id as string}>
                  {formatTraceTicketOption(ticket)}
                </option>
              ))}
            </select>

            <Button
              variant="outline"
              size="sm"
              disabled={!activeRunId}
              leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
              onClick={() => void refreshActiveRun()}
            >
              Tải lại
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-3 px-4 py-3 lg:px-8 desk:min-h-0 desk:overflow-hidden">
        {!activeRunId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-card border border-dashed border-line-strong bg-surface p-8 text-center shadow-card">
            <Inbox aria-hidden="true" className="size-8 text-ink-disabled" />
            <p className="type-body max-w-md text-ink-secondary">
              {ticketChoices.length > 0
                ? 'Hãy chọn một ticket ở danh sách phía trên để xem sơ đồ truy vết, Tasks và Audit log.'
                : 'Chưa có ticket nào trong phiên này. Hãy quay lại Trang chủ để nạp một ticket mẫu hoặc mở quy trình mới.'}
            </p>
          </div>
        ) : !activeRunDetail || !model ? (
          <div className="rounded-card border border-line bg-surface p-4 shadow-card">
            {runError ? (
              <ErrorNotice error={runError} onRetry={() => void refreshActiveRun()} />
            ) : (
              <div aria-busy="true" className="space-y-3">
                <SkeletonCard lines={2} />
                <SkeletonCard lines={6} />
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-3 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-4 desk:min-h-0 desk:grid-rows-[minmax(0,1fr)]">
            <TraceSideTabs
              activeTab={tab}
              taskCount={taskCount}
              auditCount={auditCount}
              idBase={idBase}
              panelId={panelId}
              onSelect={setTab}
            />

            <section
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${idBase}-tab-${tab}`}
              className={cx(
                'flex flex-1 flex-col rounded-card border border-line bg-surface p-3 shadow-card md:p-4 desk:min-h-0',
                tab === 'trace' ? 'desk:overflow-hidden' : 'desk:overflow-y-auto',
              )}
            >
              <ErrorBoundary scope="pane" label="Tasks và Audit log">
                {tab === 'trace' && (
                  <TraceOverviewTabs
                    detail={activeRunDetail}
                    model={model}
                    selected={selected}
                    selectedId={selectedId}
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                    onSelectNode={selectNode}
                    onOpenOtherTicket={openOtherTicket}
                    onOpenStep={(stepId) => onOpenRun(model.run.runId, stepId)}
                  />
                )}
                {tab === 'tasks' && (
                  <TraceTaskList detail={activeRunDetail} model={model} onShowInDiagram={showInDiagram} />
                )}
                {tab === 'audit' && <ActivityLog logs={activeRunDetail.auditLogs} />}
              </ErrorBoundary>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
