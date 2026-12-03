import type { RunDetailResponse } from '@shared/types';
import { CornerUpLeft, GitBranch, Radio } from 'lucide-react';
import { Card, Pill, type PillTone } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { formatDateTime } from '@client/lib/format';
import { PLAYBOOK_LABELS, RUN_STATUS_LABELS } from '@client/lib/run-rules';
import type { StreamStatus } from '@client/lib/use-run-stream';

const STREAM_CHIPS: Record<Exclude<StreamStatus, 'idle'>, { text: string; tone: PillTone }> = {
  open: { text: 'Realtime', tone: 'success' },
  connecting: { text: 'Đang kết nối realtime…', tone: 'neutral' },
  reconnecting: { text: 'Mất realtime · cập nhật mỗi 1,5 giây', tone: 'warning' },
};

function StreamChip({ status }: { status: StreamStatus }) {
  if (status === 'idle') return null;
  const chip = STREAM_CHIPS[status];
  return (
    <Pill tone={chip.tone} icon={<Radio className={`h-3 w-3 ${status === 'open' ? '' : 'animate-pulse'}`} />}>
      {chip.text}
    </Pill>
  );
}

/** Run identity, ticket text and parent ↔ child navigation (F6). */
export function RunHeaderCard({ detail }: { detail: RunDetailResponse }) {
  const { selectRun, streamStatus } = useWorkspace();
  const { ticket, run } = detail;
  const parentRunId = run.parent_run_id;
  const childRuns = detail.childRuns ?? [];

  return (
    <Card className="space-y-2">
      <div className="type-caption flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-semibold text-momo-pink-plus2">{run.run_id}</span>
          <span className="text-ink-secondary">{PLAYBOOK_LABELS[run.playbook_type]}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StreamChip status={streamStatus} />
          <Pill tone="brand" className="font-mono" title={RUN_STATUS_LABELS[run.status]}>
            {run.status}
          </Pill>
        </div>
      </div>
      <h2 className="type-h2 text-ink">{ticket.title}</h2>
      <p className="type-body text-ink-secondary">{ticket.description}</p>
      <div className="font-mono text-[11px] text-ink-muted">
        {ticket.ticket_id} · trigger {run.trigger_source} · {formatDateTime(run.created_at)}
      </div>

      {parentRunId && (
        <button
          type="button"
          onClick={() => selectRun(parentRunId)}
          className="type-caption flex w-full items-center gap-1.5 rounded-xl border border-line bg-subtle px-3 py-2 text-left text-ink transition-momo hover:border-momo-pink-minus1 hover:bg-momo-pink-minus2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <CornerUpLeft className="h-3.5 w-3.5 text-momo-pink-plus2" />
          Run cha: <span className="font-mono font-semibold text-momo-pink-plus2">{parentRunId}</span>
          <span className="text-ink-muted">— bấm để mở</span>
        </button>
      )}

      {childRuns.length > 0 && (
        <div className="space-y-1.5">
          <div className="type-caption flex items-center gap-1.5 font-semibold text-ink">
            <GitBranch className="h-3.5 w-3.5 text-danger-solid" />
            Run con ({childRuns.length})
          </div>
          {childRuns.map((child) => (
            <button
              key={child.run_id}
              type="button"
              onClick={() => selectRun(child.run_id)}
              className="type-caption flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-left transition-momo hover:border-danger-solid focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
            >
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono font-semibold text-danger-text">{child.run_id}</span>
                <span className="text-ink-secondary">{PLAYBOOK_LABELS[child.playbook_type]}</span>
              </span>
              <span className="font-mono text-[11px] text-ink-muted">
                {child.status} · {child.trigger_source} · {formatDateTime(child.created_at)}
              </span>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}
