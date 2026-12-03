import { useState, type RefObject } from 'react';
import { Inbox, RefreshCw, X } from 'lucide-react';
import type { TicketListItem } from '@shared/types';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { BottomSheet, Button, Popover } from '@client/components/ui';
import type { TicketsStatus } from '@client/context/workspace-context';
import type { ApiError } from '@client/lib/api-error';
import { useMediaQuery } from '@client/lib/use-media-query';
import { TICKET_PREVIEW_LIMIT, countWaitingHuman, previewTickets } from './hub-logic';
import { TicketRow, TicketRowsSkeleton } from './TicketRow';

const TITLE_ID = 'notification-title';
/** Same value as Tailwind's `lg`: from here the list hangs under the bell, below it opens as a bottom sheet. */
const DESKTOP_QUERY = '(min-width: 1024px)';

export interface NotificationPopoverProps {
  open: boolean;
  onClose: () => void;
  /** The bell button the popover hangs from. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Every ticket of the session (newest first is applied here). */
  tickets: readonly TicketListItem[];
  status: TicketsStatus;
  error: ApiError | null;
  onRetry: () => void;
  onOpenTicket: (ticketId: string) => void;
  onOpenScenarioPicker: () => void;
}

type NotificationContentProps = Omit<NotificationPopoverProps, 'open' | 'anchorRef'> & {
  /** Set when the content sits in a bottom sheet, which needs its own close button. */
  showClose: boolean;
};

function NotificationContent({
  onClose,
  tickets,
  status,
  error,
  onRetry,
  onOpenTicket,
  onOpenScenarioPicker,
  showClose,
}: NotificationContentProps) {
  const [showAll, setShowAll] = useState(false);
  const waitingCount = status === 'loading' ? null : countWaitingHuman(tickets);
  const preview = previewTickets(tickets, showAll ? tickets.length : TICKET_PREVIEW_LIMIT);
  const canExpand = tickets.length > TICKET_PREVIEW_LIMIT;

  return (
    <div aria-busy={status === 'loading'}>
      <div className="flex items-start gap-2 px-4 pb-2 pt-3.5">
        <div className="min-w-0 flex-1">
          <h2 id={TITLE_ID} className="type-h2 text-ink">
            Ticket gần đây
          </h2>
          <p role="status" className="type-caption mt-0.5 text-ink-muted">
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
        {showClose ? (
          <button
            type="button"
            aria-label="Đóng danh sách ticket"
            onClick={onClose}
            className="transition-momo -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
          >
            <X size={18} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="px-4 pb-4">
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
            <p className="type-body text-ink-secondary">Phiên demo này chưa có ticket nào. Hãy nạp ticket mẫu để bắt đầu.</p>
            <Button variant="secondary-brand" onClick={onOpenScenarioPicker}>
              Nạp ticket mẫu
            </Button>
          </div>
        ) : null}

        {preview.items.length > 0 ? (
          <ul className="space-y-2">
            {preview.items.map((ticket) => (
              <li key={ticket.ticket_id}>
                <TicketRow ticket={ticket} onOpen={() => onOpenTicket(ticket.ticket_id)} />
              </li>
            ))}
          </ul>
        ) : null}

        {canExpand ? (
          <div className="mt-2 flex justify-center">
            <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Thu gọn danh sách' : `Xem tất cả ${tickets.length} ticket`}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Recent tickets, opened from the bell. From `lg` up it is a non-modal popover under the bell; below `lg` it is a
 * bottom sheet. The content (loading, error, empty and list states, "Xem tất cả" when more than 6) is the same.
 */
export function NotificationPopover({ open, anchorRef, onClose, ...content }: NotificationPopoverProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);

  if (isDesktop) {
    return (
      <Popover open={open} onClose={onClose} anchorRef={anchorRef} labelledBy={TITLE_ID} width={420}>
        <NotificationContent onClose={onClose} showClose={false} {...content} />
      </Popover>
    );
  }
  return (
    <BottomSheet open={open} onClose={onClose} labelledBy={TITLE_ID} centerOnDesktop desktopWidth={480}>
      <NotificationContent onClose={onClose} showClose {...content} />
    </BottomSheet>
  );
}
