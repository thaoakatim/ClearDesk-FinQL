import type { EstateOutboxEntry } from '@shared/types';
import { Mail } from 'lucide-react';
import { Card, Pill } from '@client/components/ui';
import { formatDateTime } from '@client/lib/format';
import { OUTBOX_KIND_LABELS } from '@client/lib/run-rules';

/** PB4 Transactional Outbox (F7): "Đã phát hành" only for RELEASED rows (Saga Step 4). Static card, never lifts. */
export function OutboxList({ entries }: { entries: EstateOutboxEntry[] }) {
  return (
    <Card className="space-y-3 text-sm">
      <div className="type-card-label flex items-center gap-2 font-semibold text-ink">
        <Mail className="h-4 w-4 text-momo-pink-plus2" />
        Văn bản chính thức (Transactional Outbox)
      </div>
      {entries.length === 0 ? (
        <p className="type-caption text-ink-muted">
          Chưa có văn bản nào. Bản nháp được tạo ở Saga Step 3 và chỉ phát hành ở Step 4.
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map((entry) => {
            const title = typeof entry.payload_json.title === 'string' ? entry.payload_json.title : null;
            const released = entry.status === 'RELEASED';
            return (
              <div
                key={entry.outbox_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-subtle px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-ink">{title ?? OUTBOX_KIND_LABELS[entry.kind]}</div>
                  <div className="font-mono text-[11px] text-ink-muted">
                    {entry.kind} · {entry.outbox_id}
                  </div>
                </div>
                <Pill tone={released ? 'success' : 'warning'}>
                  {released ? `Đã phát hành · ${formatDateTime(entry.released_at)}` : 'Bản nháp · chờ Saga Step 4'}
                </Pill>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
