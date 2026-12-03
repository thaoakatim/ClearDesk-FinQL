import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import type { TicketListItem } from '@shared/types';
import { Pill } from '@client/components/ui';

const TITLE_MAX = 38;

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export interface TicketScopeBarProps {
  tickets: readonly TicketListItem[];
  /** Ticket whose scope the active run is bound to; null when no run is open. */
  activeTicketId: string | null;
  /** Called with the run to open (the ticket's latest run). */
  onSelectRun: (runId: string) => void;
}

/**
 * One-row ticket picker above the assistant pane (docs/ui-design-system.md §5 Tab 2): 52px, white, 1px #EBECEF, radius 14.
 * The selected ticket is the scope every FinQL query and every answer of the assistant is bound to on the server
 * (NĐ 13/2023), so the bar says so in plain words. A ticket is listed by its code and title because it is the place to look one up.
 */
export function TicketScopeBar({ tickets, activeTicketId, onSelectRun }: TicketScopeBarProps) {
  const selectId = useId();

  return (
    <div className="flex h-[52px] shrink-0 items-center gap-3 rounded-tile border border-line bg-surface px-[14px] shadow-card">
      <div className="min-w-0 max-w-[640px] flex-1">
        <div className="relative h-9">
          {/* The label sits over the select's top padding; clicks fall through so the whole 36px block is the hit area. */}
          <label
            htmlFor={selectId}
            className="pointer-events-none absolute left-2 right-8 top-0.5 z-10 truncate text-[11px] font-semibold leading-tight text-ink-muted"
          >
            Ticket đang xem (chỉ tra cứu dữ liệu trong ticket này)
          </label>
          <select
            id={selectId}
            value={activeTicketId ?? ''}
            onChange={(event) => {
              const ticket = tickets.find((t) => t.ticket_id === event.target.value);
              if (ticket?.latest_run_id) onSelectRun(ticket.latest_run_id);
            }}
            className="h-9 w-full min-w-0 cursor-pointer appearance-none truncate rounded-[10px] bg-transparent pb-0 pl-2 pr-8 pt-[15px] text-[13px] font-semibold text-ink hover:bg-subtle focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
          >
            {activeTicketId === null && (
              <option value="" disabled>
                Chọn ticket để bắt đầu…
              </option>
            )}
            {tickets.map((ticket) => (
              <option key={ticket.ticket_id} value={ticket.ticket_id} disabled={ticket.latest_run_id === null}>
                {ticket.ticket_id} · {truncate(ticket.title, TITLE_MAX)}
                {ticket.latest_run_id === null ? ' (chưa có lượt xử lý để mở)' : ''}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
        </div>
      </div>
      {/* Hidden on a phone: the picker already shows the ticket and needs the width for its title. */}
      <div className="ml-auto hidden max-w-[45%] shrink-0 sm:block">
        <Pill
          tone="brand"
          size="md"
          className="max-w-full truncate font-mono"
          aria-label={`Phạm vi tra cứu: ${activeTicketId ?? 'chưa chọn ticket'}`}
        >
          Phạm vi: {activeTicketId ?? '—'}
        </Pill>
      </div>
    </div>
  );
}
