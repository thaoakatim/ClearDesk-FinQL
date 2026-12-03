import type { TaskStatus } from '@shared/types';
import { personaDisplayName } from '@shared/personas';
import { useWorkspace } from '@client/context/workspace-context';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { formatTime } from '@client/lib/format';
import { AuditChainBadge } from './AuditChainBadge';
import { auditActionLabel, auditDetailLine, auditTone, type AuditTone } from './audit-format';

const AUDIT_TONE_STYLES: Record<AuditTone, string> = {
  soc: 'border-rose-800/70 border-l-2 border-l-rose-500 bg-rose-950/50',
  pii: 'border-pink-800/70 border-l-2 border-l-pink-500 bg-pink-950/40',
  role: 'border-sky-800/60 border-l-2 border-l-sky-500 bg-sky-950/20',
  ocr: 'border-cyan-800/60 border-l-2 border-l-cyan-500 bg-cyan-950/20',
  human: 'border-emerald-800/60 border-l-2 border-l-emerald-500 bg-emerald-950/10',
  default: 'border-slate-800 bg-slate-950',
};

const ACTION_TONE_TEXT: Record<AuditTone, string> = {
  soc: 'text-rose-300',
  pii: 'text-pink-300',
  role: 'text-sky-300',
  ocr: 'text-cyan-300',
  human: 'text-emerald-300',
  default: 'text-amber-300',
};

function taskStatusClass(status: TaskStatus): string {
  if (status === 'SUCCEEDED') return 'text-emerald-300';
  if (status === 'FAILED_VALIDATION' || status === 'DEAD_LETTERED') return 'text-rose-300';
  if (status === 'WAITING_HUMAN' || status === 'WAITING_CUSTOMER' || status === 'RETRYING') return 'text-amber-300';
  return 'text-slate-300';
}

export function TasksAuditTab() {
  const { activeRunId, activeRunDetail, persona } = useWorkspace();
  if (!activeRunId) {
    return <div className="text-xs text-slate-400">Chọn một run để xem Tasks và Audit Hash-Chain.</div>;
  }
  if (!activeRunDetail) {
    return (
      <div aria-busy="true" className="space-y-3">
        <SkeletonCard lines={3} />
        <SkeletonCard lines={5} />
      </div>
    );
  }

  return (
    <div className="space-y-3 text-xs overflow-y-auto">
      <div>
        <div className="font-semibold text-slate-200 mb-1.5">Tasks ({activeRunDetail.tasks.length})</div>
        <div className="space-y-1.5">
          {activeRunDetail.tasks.map((task) => (
            <div key={task.task_id} className="rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-cyan-300">{task.task_id}</span>
                <span className={taskStatusClass(task.status)}>{task.status}</span>
              </div>
              <div className="text-slate-400">
                {task.task_type} · {task.latency_ms ?? 0}ms · {task.sensitivity_level}
              </div>
              {task.compiled_finql && <div className="truncate text-slate-500" title={task.compiled_finql}>{task.compiled_finql}</div>}
              {task.error_code && <div className="text-rose-400">{task.error_code}</div>}
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-200">Audit Hash-Chain ({activeRunDetail.auditLogs.length})</span>
          <AuditChainBadge personaId={persona.id} auditCount={activeRunDetail.auditLogs.length} />
        </div>
        <div className="space-y-1.5">
          {activeRunDetail.auditLogs.map((log) => {
            const tone = auditTone(log.action);
            const label = auditActionLabel(log.action);
            const line = auditDetailLine(log);
            return (
              <div key={log.audit_id} className={`rounded border p-2 text-[10px] space-y-0.5 ${AUDIT_TONE_STYLES[tone]}`}>
                <div className="flex justify-between gap-2 font-mono">
                  <span className={`font-semibold ${ACTION_TONE_TEXT[tone]}`}>{log.action}</span>
                  <span className="text-slate-500">{formatTime(log.created_at)}</span>
                </div>
                {label && <div className="text-[11px] text-slate-200">{label}</div>}
                <div className="text-slate-300">
                  <span className="font-medium">{personaDisplayName(log.actor_id)}</span>
                  <span className="font-mono text-slate-500"> · {log.actor_type}</span>
                </div>
                {line && <div className="text-slate-300">{line}</div>}
                <div className="font-mono text-slate-500 truncate">hash: {log.entry_hash.slice(0, 12)}…</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
