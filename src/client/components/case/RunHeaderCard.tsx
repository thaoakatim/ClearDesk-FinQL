import type { RunDetailResponse } from '@shared/types';
import { ArrowUpRight, CornerUpLeft, GitBranch, History, Radio, RotateCcw } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { formatDateTime } from '@client/lib/format';
import { PLAYBOOK_LABELS, RUN_STATUS_LABELS } from '@client/lib/run-rules';
import type { StreamStatus } from '@client/lib/use-run-stream';

const STREAM_CHIPS: Record<Exclude<StreamStatus, 'idle'>, { text: string; className: string }> = {
  open: { text: 'Realtime', className: 'border-emerald-700/50 bg-emerald-950/40 text-emerald-300' },
  connecting: { text: 'Đang kết nối realtime…', className: 'border-slate-700 bg-slate-800 text-slate-300' },
  reconnecting: {
    text: 'Mất realtime · cập nhật mỗi 1,5 giây',
    className: 'border-amber-700/60 bg-amber-950/40 text-amber-300',
  },
};

function StreamChip({ status }: { status: StreamStatus }) {
  if (status === 'idle') return null;
  const chip = STREAM_CHIPS[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${chip.className}`}>
      <Radio className={`h-3 w-3 ${status === 'open' ? '' : 'animate-pulse'}`} />
      {chip.text}
    </span>
  );
}

/** Run identity, ticket text and parent ↔ child navigation (F6). */
export function RunHeaderCard({ detail }: { detail: RunDetailResponse }) {
  const { selectRun, streamStatus } = useWorkspace();
  const { ticket, run } = detail;
  const parentRunId = run.parent_run_id;
  const childRuns = detail.childRuns ?? [];

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-pink-300">{run.run_id}</span>
          <span className="text-slate-400">{PLAYBOOK_LABELS[run.playbook_type]}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StreamChip status={streamStatus} />
          <span className="px-2 py-0.5 rounded bg-slate-800 font-mono text-cyan-300" title={RUN_STATUS_LABELS[run.status]}>
            {run.status}
          </span>
        </div>
      </div>
      <h2 className="text-sm font-semibold text-white">{ticket.title}</h2>
      <p className="text-xs text-slate-300">{ticket.description}</p>
      <div className="font-mono text-[10px] text-slate-500">
        {ticket.ticket_id} · trigger {run.trigger_source} · {formatDateTime(run.created_at)}
      </div>

      {run.status === 'ROLLED_BACK' && (
        <div className="rounded border border-amber-700/60 bg-amber-950/30 px-2.5 py-2 text-xs text-amber-100 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold">
            <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
            Saga đã hoàn nguyên — mọi thay đổi trên ví đã được trả về như cũ.
          </div>
          {detail.retryRun ? (
            <button
              type="button"
              onClick={() => selectRun(detail.retryRun!.run_id)}
              className="flex w-full items-center gap-1.5 rounded border border-amber-600/60 bg-slate-950/60 px-2.5 py-1.5 text-left hover:border-amber-400"
            >
              <ArrowUpRight className="h-3.5 w-3.5 text-amber-300" />
              Lượt chạy lại: <span className="font-mono text-amber-200">{detail.retryRun.run_id}</span>
              <span className="text-slate-400">({detail.retryRun.status}) — bấm để mở và duyệt lại</span>
            </button>
          ) : (
            <div className="text-amber-200/80">Đang mở lượt chạy lại cho ticket…</div>
          )}
        </div>
      )}

      {run.retry_of_run_id && (
        <button
          type="button"
          onClick={() => selectRun(run.retry_of_run_id!)}
          className="flex w-full items-center gap-1.5 rounded border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-left text-xs text-slate-200 hover:border-amber-500"
        >
          <History className="h-3.5 w-3.5 text-amber-300" />
          Lượt trước (đã hoàn nguyên): <span className="font-mono text-amber-200">{run.retry_of_run_id}</span>
        </button>
      )}

      {parentRunId && (
        <button
          type="button"
          onClick={() => selectRun(parentRunId)}
          className="flex w-full items-center gap-1.5 rounded border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-left text-xs text-slate-200 hover:border-pink-500"
        >
          <CornerUpLeft className="h-3.5 w-3.5 text-pink-300" />
          Run cha: <span className="font-mono text-pink-300">{parentRunId}</span>
          <span className="text-slate-500">— bấm để mở</span>
        </button>
      )}

      {childRuns.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
            <GitBranch className="h-3.5 w-3.5 text-rose-300" />
            Run con ({childRuns.length})
          </div>
          {childRuns.map((child) => (
            <button
              key={child.run_id}
              type="button"
              onClick={() => selectRun(child.run_id)}
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded border border-rose-800/50 bg-rose-950/20 px-2.5 py-1.5 text-left text-xs hover:border-rose-500"
            >
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-rose-200">{child.run_id}</span>
                <span className="text-slate-300">{PLAYBOOK_LABELS[child.playbook_type]}</span>
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {child.status} · {child.trigger_source} · {formatDateTime(child.created_at)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
