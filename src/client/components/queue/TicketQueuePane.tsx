import { useWorkspace } from '@client/context/workspace-context';
import { ScenarioSimulatorBar } from './ScenarioSimulatorBar';

export function TicketQueuePane() {
  const { tickets, activeRunDetail, selectRunById } = useWorkspace();

  return (
    <aside className="border-r border-slate-800 bg-slate-900/30 flex flex-col">
      <ScenarioSimulatorBar />
      <div className="p-3 flex-1 overflow-y-auto space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Hàng đợi Ticket ({tickets.length})
        </h2>
        {tickets.map((ticket) => {
          const isActive = activeRunDetail?.ticket.ticket_id === ticket.ticket_id;
          return (
            <button
              key={ticket.ticket_id}
              type="button"
              onClick={() => {
                if (activeRunDetail?.ticket.ticket_id === ticket.ticket_id) {
                  void selectRunById(activeRunDetail.run.run_id);
                }
              }}
              className={`w-full text-left p-2.5 rounded-lg border transition ${
                isActive
                  ? 'border-pink-500 bg-pink-950/20'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="font-mono text-pink-300">{ticket.severity}</span>
                <span className="text-slate-400">{ticket.status}</span>
              </div>
              <div className="text-xs font-medium text-slate-100 line-clamp-2">{ticket.title}</div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
