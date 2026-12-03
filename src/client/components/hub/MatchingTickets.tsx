import type { TicketListItem } from '@shared/types';
import { TicketRow } from './TicketRow';

export interface MatchingTicketsProps {
  /** At most `TICKET_PREVIEW_LIMIT` tickets, newest first. */
  items: readonly TicketListItem[];
  /** Every ticket that matches, including the ones not listed. */
  total: number;
  onOpenTicket: (ticketId: string) => void;
}

/** "Ticket khớp": the tickets that match the search words, hanging right under the search box. */
export function MatchingTickets({ items, total, onOpenTicket }: MatchingTicketsProps) {
  const hidden = total - items.length;
  return (
    <section
      aria-label="Ticket khớp"
      className="absolute inset-x-0 top-full z-30 mt-2 max-h-[min(60dvh,420px)] overflow-y-auto rounded-card border border-line bg-surface p-2 shadow-modal"
    >
      <h2 className="type-caption px-2 pb-1.5 pt-1 font-semibold text-ink-secondary">
        Ticket khớp <span className="num-tabular text-ink-muted">({total})</span>
      </h2>
      <ul className="space-y-1.5">
        {items.map((ticket) => (
          <li key={ticket.ticket_id}>
            <TicketRow ticket={ticket} onOpen={() => onOpenTicket(ticket.ticket_id)} />
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <p className="type-caption px-2 pb-1 pt-2 text-ink-muted">Còn {hidden} ticket khác. Gõ thêm từ khóa để thu hẹp.</p>
      ) : null}
    </section>
  );
}
