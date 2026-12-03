import type { EstateOutboxEntry } from '@shared/types';
import { ClipboardCopy } from 'lucide-react';
import { CopyButton } from '@client/components/common/CopyButton';
import { Card, Pill } from '@client/components/ui';
import { formatVnd } from '@client/lib/format';
import { OUTBOX_KIND_LABELS } from '@client/lib/run-rules';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatValue(key: string, value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'có' : 'không';
  if (typeof value === 'number') return key.endsWith('Vnd') ? formatVnd(value) : String(value);
  return null;
}

function describeItem(item: unknown): string | null {
  if (!isRecord(item)) return null;
  const parts = Object.entries(item).flatMap(([k, v]) => {
    const text = formatValue(k, v);
    return text === null ? [] : [`${k}: ${text}`];
  });
  return parts.length > 0 ? parts.join(', ') : null;
}

/** Plain text of an Outbox document for the clipboard (no CCCD or phone: the payloads never carry them). */
export function outboxCopyText(entry: EstateOutboxEntry): string {
  const payload = entry.payload_json;
  const title = typeof payload.title === 'string' ? payload.title : OUTBOX_KIND_LABELS[entry.kind];
  const lines: string[] = [title];

  if (entry.kind === 'FAMILY_NOTICE') {
    if (typeof payload.greeting === 'string') lines.push('', payload.greeting);
    if (typeof payload.body === 'string') lines.push('', payload.body);
    if (Array.isArray(payload.nextSteps) && payload.nextSteps.length > 0) {
      lines.push('', 'Các bước tiếp theo:');
      payload.nextSteps.forEach((step, i) => lines.push(`${i + 1}. ${String(step)}`));
    }
    return lines.join('\n');
  }

  lines.push('');
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'title') continue;
    const text = formatValue(key, value);
    if (text !== null) {
      lines.push(`${key}: ${text}`);
    } else if (Array.isArray(value)) {
      const items = value.map((item) => describeItem(item) ?? formatValue(key, item)).filter((x): x is string => x !== null);
      if (items.length > 0) {
        lines.push(`${key}:`);
        items.forEach((item) => lines.push(`- ${item}`));
      }
    }
  }
  return lines.join('\n');
}

/**
 * One Copy button per Outbox document. The label reads "ĐÃ PHÁT HÀNH" only for a RELEASED row (Saga Step 4);
 * a PENDING row can only copy its draft. Static card, never lifts.
 */
export function OutboxCopyBar({ entries }: { entries: EstateOutboxEntry[] }) {
  if (entries.length === 0) return null;

  return (
    <Card className="space-y-2.5 text-sm">
      <div className="type-card-label flex items-center gap-2 text-ink">
        <ClipboardCopy className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
        Sao chép văn bản gửi khách hàng
      </div>
      <div className="space-y-2">
        {entries.map((entry) => {
          const released = entry.status === 'RELEASED';
          const label = OUTBOX_KIND_LABELS[entry.kind];
          return (
            <div
              key={entry.outbox_id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-subtle px-3 py-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-medium text-ink">{label}</div>
                <Pill tone={released ? 'success' : 'warning'}>{released ? 'ĐÃ PHÁT HÀNH' : 'BẢN NHÁP'}</Pill>
              </div>
              <CopyButton
                text={outboxCopyText(entry)}
                label={released ? 'ĐÃ PHÁT HÀNH · Sao chép' : 'Sao chép bản nháp'}
                className="h-10"
              />
            </div>
          );
        })}
      </div>
    </Card>
  );
}
