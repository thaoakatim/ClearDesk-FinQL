import { ChevronRight } from 'lucide-react';
import type { TicketListItem } from '@shared/types';
import { SkeletonBlock } from '@client/components/common/Skeleton';
import { InteractiveCard, Pill } from '@client/components/ui';
import { PLAYBOOK_NAMES } from '@client/lib/copy/terms';
import { severityBadge, ticketStatusMeta } from './hub-logic';

export interface TicketRowProps {
  ticket: TicketListItem;
  onOpen: () => void;
}

/**
 * One ticket in a list (the bell popover and the search matches): priority, title, workflow name with the
 * ticket code, status. The code is shown here because staff look tickets up by it.
 */
export function TicketRow({ ticket, onOpen }: TicketRowProps) {
  const severity = severityBadge(ticket.severity);
  const status = ticketStatusMeta(ticket.status);
  return (
    <InteractiveCard
      padding="none"
      onClick={onOpen}
      aria-label={`Mở ticket ${ticket.ticket_id}: ${ticket.title}. Mức ${severity.label}, trạng thái ${status.label}`}
      className="flex! min-h-[52px] items-center gap-3 rounded-tile! px-3 py-2.5"
    >
      <Pill tone={severity.tone} className="shrink-0 font-bold" title={`Mức ưu tiên ${severity.label}`}>
        {severity.label}
      </Pill>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold leading-[1.35] text-ink">{ticket.title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-ink-muted">
          <span className="truncate">{PLAYBOOK_NAMES[ticket.playbook_type]}</span>
          <span className="shrink-0 font-mono text-[11px] text-ink-disabled">{ticket.ticket_id}</span>
        </span>
      </span>
      <Pill tone={status.tone} className="shrink-0">
        {status.label}
      </Pill>
      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-disabled" />
    </InteractiveCard>
  );
}

/** Three grey placeholder rows while the list loads. */
export function TicketRowsSkeleton() {
  return (
    <ul aria-hidden="true" className="space-y-2">
      {Array.from({ length: 3 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 rounded-tile border border-line bg-surface p-3">
          <SkeletonBlock className="h-6 w-14 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonBlock className="h-3.5 w-3/4" />
            <SkeletonBlock className="h-3 w-1/3" />
          </div>
          <SkeletonBlock className="h-5 w-16 rounded-full" />
        </li>
      ))}
    </ul>
  );
}
