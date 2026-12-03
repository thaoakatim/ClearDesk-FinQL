import { useState } from 'react';
import { Inbox, RefreshCw } from 'lucide-react';
import type { TicketListItem } from '@shared/types';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Button, Card } from '@client/components/ui';
import type { TicketsStatus } from '@client/context/workspace-context';
import type { ApiError } from '@client/lib/api-error';
import { TICKET_PREVIEW_LIMIT, countWaitingHuman, previewTickets } from './hub-logic';
import { TicketRow, TicketRowsSkeleton } from './TicketRow';

const TITLE_ID = 'recent-tickets-title';

export interface RecentTicketsPanelProps {
  /** Every ticket of the session (newest first is applied inside). */
  tickets: readonly TicketListItem[];
  draftRunIds?: ReadonlySet<string>;
  status: TicketsStatus;
  error: ApiError | null;
  onRetry: () => void;
  onOpenTicket: (ticketId: string) => void;
  onOpenScenarioPicker: () => void;
}

/**
 * Left 3-part panel of the Home hub: "Ticket gần đây" (replacing QuickActionsRail + bell popover).
 * Shows waiting count, manual refresh, loading/error/stale/empty states, a scrollable list of `TicketRow`s inside the
 * card from `desk:` (so the page stays un-scrolled), and an expand toggle when more than `TICKET_PREVIEW_LIMIT` exist.
 */
export function RecentTicketsPanel({
  tickets,
  draftRunIds,
  status,
  error,
  onRetry,
  onOpenTicket,
  onOpenScenarioPicker,
}: RecentTicketsPanelProps) {
  const [showAll, setShowAll] = useState(false);
  const waitingCount = status === 'loading' ? null : countWaitingHuman(tickets);
  const preview = previewTickets(tickets, showAll ? tickets.length : TICKET_PREVIEW_LIMIT);
  const canExpand = tickets.length > TICKET_PREVIEW_LIMIT;

  return (
    <Card
      as="section"
      padding="none"
      aria-labelledby={TITLE_ID}
      aria-busy={status === 'loading'}
      className="flex flex-col overflow-hidden desk:h-full desk:min-h-0"
    >
      <div className="flex shrink-0 items-start gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 id={TITLE_ID} className="type-h2 truncate text-ink">
            Ticket gần đây
          </h2>
          <p role="status" className="type-caption num-tabular mt-0.5 text-ink-muted">
            {waitingCount === null ? 'Đang tải danh sách…' : `${waitingCount} ticket chờ duyệt`}
          </p>
        </div>
        <button
          type="button"
          aria-label="Tải lại danh sách ticket"
          onClick={onRetry}
          className="transition-momo inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <RefreshCw size={16} aria-hidden="true" className={status === 'loading' ? 'animate-spin' : undefined} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
        {status === 'loading' ? <TicketRowsSkeleton /> : null}

        {status === 'error' && error ? <ErrorNotice error={error} onRetry={onRetry} /> : null}

        {status === 'ready' && error ? (
          <p
            role="status"
            className="type-caption mb-2 rounded-squircle border border-warning-border bg-warning-bg px-3 py-2 text-warning-text"
          >
            Chưa làm mới được danh sách, đang hiển thị bản gần nhất.
          </p>
        ) : null}

        {status === 'ready' && tickets.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-tile border border-dashed border-line-strong bg-subtle p-6 text-center">
            <Inbox size={28} aria-hidden="true" className="text-ink-disabled" />
            <p className="type-body text-ink-secondary">
              Phiên demo này chưa có ticket nào. Hãy nạp ticket mẫu để bắt đầu.
            </p>
            <Button variant="secondary-brand" onClick={onOpenScenarioPicker}>
              Nạp ticket mẫu
            </Button>
          </div>
        ) : null}

        {preview.items.length > 0 ? (
          <ul className="space-y-2">
            {preview.items.map((ticket) => (
              <li key={ticket.ticket_id}>
                <TicketRow
                  ticket={ticket}
                  isDraft={ticket.latest_run_id !== null && (draftRunIds?.has(ticket.latest_run_id) ?? false)}
                  onOpen={() => onOpenTicket(ticket.ticket_id)}
                />
              </li>
            ))}
          </ul>
        ) : null}

        {canExpand ? (
          <div className="mt-2.5 flex justify-center">
            <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Thu gọn danh sách' : `Xem tất cả ${tickets.length} ticket`}
            </Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
