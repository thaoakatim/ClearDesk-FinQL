import { ChevronRight } from 'lucide-react';
import type { TicketListItem } from '@shared/types';
import { SkeletonBlock } from '@client/components/common/Skeleton';
import { InteractiveCard, Pill } from '@client/components/ui';
import { PLAYBOOK_NAMES } from '@client/lib/copy/terms';
import { severityBadge, ticketStatusMeta } from './hub-logic';

export interface TicketRowProps {
  ticket: TicketListItem;
  isDraft?: boolean;
  onOpen: () => void;
}

/**
 * One ticket in a list (RecentTicketsPanel and matching search results): title on top across the full row width so
 * narrow 3:7 columns on 1024px stay readable, with severity, status, workflow name and ticket code underneath.
 */
export function TicketRow({ ticket, isDraft = false, onOpen }: TicketRowProps) {
  const severity = severityBadge(ticket.severity);
  const status = ticketStatusMeta(ticket.status);
  return (
    <InteractiveCard
      padding="none"
      onClick={onOpen}
      aria-label={`Mở ticket ${ticket.ticket_id}: ${ticket.title}. Mức ${severity.label}, trạng thái ${status.label}`}
      className="flex! flex-col gap-1.5 rounded-tile! px-3 py-2.5 text-left"
    >
      <div className="flex w-full items-start justify-between gap-2">
        <span className="line-clamp-2 min-w-0 flex-1 text-[13px] font-semibold leading-[1.35] text-ink">
          {ticket.title}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-disabled" />
      </div>
      <div className="flex w-full flex-wrap items-center gap-1.5">
        <Pill tone={severity.tone} className="shrink-0 font-bold" title={`Mức ưu tiên ${severity.label}`}>
          {severity.label}
        </Pill>
        <Pill tone={status.tone} className="shrink-0">
          {status.label}
        </Pill>
        {isDraft && ticket.status !== 'RESOLVED' && (
          <Pill tone="brand" className="shrink-0">
            Bản nháp
          </Pill>
        )}
        <span className="min-w-0 truncate text-xs text-ink-muted">{PLAYBOOK_NAMES[ticket.playbook_type]}</span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-ink-disabled">{ticket.ticket_id}</span>
      </div>
    </InteractiveCard>
  );
}

/** Three grey placeholder rows while the list loads. */
export function TicketRowsSkeleton() {
  return (
    <ul aria-hidden="true" className="space-y-2">
      {Array.from({ length: 3 }, (_, i) => (
        <li key={i} className="space-y-2 rounded-tile border border-line bg-surface p-3">
          <SkeletonBlock className="h-3.5 w-4/5" />
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-5 w-14 rounded-full" />
            <SkeletonBlock className="h-5 w-16 rounded-full" />
            <SkeletonBlock className="ml-auto h-3 w-16" />
          </div>
        </li>
      ))}
    </ul>
  );
}
