import { useWorkspace } from '@client/context/workspace-context';

export function TasksAuditTab() {
  const { activeRunDetail } = useWorkspace();
  if (!activeRunDetail) return null;

  return (
    <div className="space-y-3 text-xs overflow-y-auto">
      <div>
        <div className="font-semibold text-slate-200 mb-1.5">Tasks ({activeRunDetail.tasks.length})</div>
        <div className="space-y-1.5">
          {activeRunDetail.tasks.map((task) => (
            <div key={task.task_id} className="rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="text-cyan-300">{task.task_id}</span>
                <span className="text-emerald-300">{task.status}</span>
              </div>
              <div className="text-slate-400">
                {task.task_type} · {task.latency_ms ?? 0}ms · {task.sensitivity_level}
              </div>
              {task.error_code && <div className="text-rose-400">{task.error_code}</div>}
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="font-semibold text-slate-200 mb-1.5">Audit Hash-Chain ({activeRunDetail.auditLogs.length})</div>
        <div className="space-y-1.5">
          {activeRunDetail.auditLogs.map((log) => (
            <div key={log.audit_id} className="rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[10px]">
              <div className="flex justify-between text-amber-300">
                <span>{log.action}</span>
                <span>{log.actor_type}</span>
              </div>
              <div className="text-slate-500 truncate">hash: {log.entry_hash}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
