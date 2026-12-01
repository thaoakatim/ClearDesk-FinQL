import { useState } from 'react';
import { Inbox, RefreshCw } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { SkeletonBlock } from '@client/components/common/Skeleton';
import { formatTime } from '@client/lib/format';
import { PLAYBOOK_LABELS } from '@client/lib/run-rules';
import { ScenarioSimulatorBar } from './ScenarioSimulatorBar';

export function TicketQueuePane() {
  const { tickets, ticketsStatus, ticketsError, reloadTickets, activeRunId, activeRunDetail, selectRun } = useWorkspace();
  const [refreshing, setRefreshing] = useState(false);
  const activeTicketId = activeRunDetail?.ticket.ticket_id ?? null;

  // reloadTickets never rejects: failures land in ticketsError (+ toast).
  const handleReload = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await reloadTickets();
    setRefreshing(false);
  };

  return (
    <aside className="border-r border-slate-800 bg-slate-900/30 flex flex-col">
      <ScenarioSimulatorBar />
      <div className="p-3 flex-1 overflow-y-auto space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Hàng đợi Ticket ({tickets.length})
          </h2>
          <button
            type="button"
            aria-label="Tải lại danh sách ticket"
            disabled={refreshing}
            onClick={() => void handleReload()}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${ticketsStatus === 'loading' || refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {ticketsStatus === 'loading' &&
          Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-2">
              <SkeletonBlock className="h-2.5 w-1/2" />
              <SkeletonBlock className="h-3 w-full" />
            </div>
          ))}

        {ticketsStatus === 'error' && ticketsError && (
          <ErrorNotice error={ticketsError} onRetry={() => void handleReload()} />
        )}
        {ticketsStatus === 'ready' && ticketsError && (
          <div className="text-[10px] text-amber-300">
            Không làm mới được danh sách ({ticketsError.code}) — đang hiển thị bản gần nhất.
          </div>
        )}

        {ticketsStatus === 'ready' && tickets.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-700 p-3 text-xs text-slate-400 space-y-1">
            <div className="flex items-center gap-1.5 font-medium text-slate-300">
              <Inbox className="h-3.5 w-3.5" />
              Chưa có ticket nào trong phiên demo này
            </div>
            <p>Bấm một kịch bản ở 1-Click Scenario Simulator phía trên để bơm hồ sơ vào hàng đợi.</p>
          </div>
        )}

        {tickets.map((ticket) => {
          const runId = ticket.latest_run_id;
          const isActive = activeTicketId === ticket.ticket_id || (runId !== null && runId === activeRunId);
          return (
            <button
              key={ticket.ticket_id}
              type="button"
              disabled={!runId}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => {
                if (runId) selectRun(runId);
              }}
              className={`w-full text-left p-2.5 rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-60 ${
                isActive ? 'border-pink-500 bg-pink-950/20' : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="font-mono text-pink-300">{ticket.severity}</span>
                <span className="text-slate-400">{ticket.status}</span>
              </div>
              <div className="text-xs font-medium text-slate-100 line-clamp-2">{ticket.title}</div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span className="truncate">{PLAYBOOK_LABELS[ticket.playbook_type]}</span>
                <span className="shrink-0 font-mono">{runId ?? 'Chưa có run'} · {formatTime(ticket.created_at)}</span>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
