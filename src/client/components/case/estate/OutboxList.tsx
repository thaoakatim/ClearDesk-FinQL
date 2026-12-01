import type { EstateOutboxEntry } from '@shared/types';
import { Mail } from 'lucide-react';
import { formatDateTime } from '@client/lib/format';
import { OUTBOX_KIND_LABELS } from '@client/lib/run-rules';

/** PB4 Transactional Outbox (F7): "Đã phát hành" only for RELEASED rows (Saga Step 4). */
export function OutboxList({ entries }: { entries: EstateOutboxEntry[] }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-2">
      <div className="flex items-center gap-1.5 font-semibold text-slate-100">
        <Mail className="h-3.5 w-3.5 text-cyan-300" />
        Văn bản chính thức (Transactional Outbox)
      </div>
      {entries.length === 0 ? (
        <p className="text-slate-400">Chưa có văn bản nào. Bản nháp được tạo ở Saga Step 3 và chỉ phát hành ở Step 4.</p>
      ) : (
        <div className="space-y-1">
          {entries.map((entry) => {
            const title = typeof entry.payload_json.title === 'string' ? entry.payload_json.title : null;
            const released = entry.status === 'RELEASED';
            return (
              <div
                key={entry.outbox_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="text-slate-100">{title ?? OUTBOX_KIND_LABELS[entry.kind]}</div>
                  <div className="font-mono text-[10px] text-slate-500">
                    {entry.kind} · {entry.outbox_id}
                  </div>
                </div>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    released ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'
                  }`}
                >
                  {released ? `Đã phát hành · ${formatDateTime(entry.released_at)}` : 'Bản nháp · chờ Saga Step 4'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
