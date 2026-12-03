import { useEffect, useRef, useState, type RefObject } from 'react';
import { Bell, Search, X } from 'lucide-react';
import type { StaffPersona } from '@shared/personas';
import type { TicketListItem } from '@shared/types';
import { Pill } from '@client/components/ui';
import { ROLE_HINTS } from '@client/lib/copy/terms';
import { cx } from '@client/lib/cx';
import { aiPillLabel, personaInitials, roleLabel, type AiPillState } from './hub-logic';
import { MatchingTickets } from './MatchingTickets';
import type { HealthResponse } from './use-health';

function AiStatusPill({ health, state }: { health: HealthResponse | null; state: AiPillState }) {
  const label = aiPillLabel(health, state);
  const offline = state === 'offline';
  const loading = state === 'loading';
  return (
    <span
      role="status"
      aria-label={offline ? 'Không kết nối được máy chủ' : `Trợ lý AI đang dùng: ${label}`}
      className={cx(
        'type-micro inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-full border bg-surface px-3',
        offline ? 'border-line text-ink-muted' : 'border-momo-pink-minus1 text-momo-pink-plus2',
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          'size-2 shrink-0 rounded-full',
          offline ? 'bg-ink-disabled' : 'bg-momo-pink-plus1',
          !offline && !loading && 'animate-pulse',
        )}
      />
      {label}
    </span>
  );
}

interface BellButtonProps {
  /** Tickets waiting for a decision; null while the list is loading. */
  count: number | null;
  expanded: boolean;
  onClick: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}

function BellButton({ count, expanded, onClick, buttonRef }: BellButtonProps) {
  const waiting = count ?? 0;
  const label =
    count === null
      ? 'Ticket gần đây. Bấm để xem danh sách'
      : waiting > 0
        ? `Có ${waiting} ticket chờ duyệt. Bấm để xem ticket gần đây`
        : 'Không có ticket chờ duyệt. Bấm để xem ticket gần đây';
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={onClick}
      className={cx(
        'transition-momo relative inline-flex size-10 items-center justify-center rounded-squircle border bg-surface text-ink',
        'hover:border-momo-pink-minus1 hover:bg-momo-pink-minus2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
        expanded ? 'border-momo-pink-plus2 bg-momo-pink-minus2' : 'border-line',
      )}
    >
      <Bell size={18} aria-hidden="true" />
      {waiting > 0 ? (
        <span
          aria-hidden="true"
          className="num-tabular absolute -right-1.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-surface bg-danger-solid px-1 text-[10px] font-bold leading-none text-white"
        >
          {waiting > 99 ? '99+' : waiting}
        </span>
      ) : null}
    </button>
  );
}

export interface HubSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  /** Tickets that match the words (newest first, already cut to the preview size) and how many matched in all. */
  matches: { items: readonly TicketListItem[]; total: number };
  onOpenTicket: (ticketId: string) => void;
}

/**
 * Pill search: 44px, radius 999, left icon, focus border #A50064 with a 3px #FFEFF4 ring. While there are words
 * and something matches, the "Ticket khớp" list hangs under the box; a press outside hides it until the words
 * change or the box gets focus again.
 */
export function HubSearchBar({ value, onChange, matches, onOpenTicket }: HubSearchBarProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const listVisible = value.trim() !== '' && matches.items.length > 0 && dismissedFor !== value;

  useEffect(() => {
    if (!listVisible) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && wrapperRef.current?.contains(event.target)) return;
      setDismissedFor(value);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [listVisible, value]);

  return (
    <div ref={wrapperRef} role="search" className="relative">
      <Search
        size={18}
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted"
      />
      <input
        type="text"
        role="searchbox"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setDismissedFor(null)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value !== '') {
            event.preventDefault();
            onChange('');
          }
        }}
        placeholder="Tìm chức năng, mã ticket, CCCD, mã giao dịch..."
        aria-label="Tìm chức năng, mã ticket, CCCD hoặc mã giao dịch"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        className="transition-momo h-[46px] w-full rounded-full border border-line bg-surface pl-11 pr-11 text-sm text-ink shadow-search outline-none placeholder:text-ink-muted focus:border-momo-pink-plus2 focus:ring-3 focus:ring-momo-pink-minus2 lg:h-11"
      />
      {value !== '' ? (
        <button
          type="button"
          aria-label="Xóa nội dung tìm kiếm"
          onClick={() => onChange('')}
          className="transition-momo absolute right-2 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}
      {listVisible ? <MatchingTickets items={matches.items} total={matches.total} onOpenTicket={onOpenTicket} /> : null}
    </div>
  );
}

export interface HubHeaderProps {
  persona: StaffPersona;
  /** Tickets waiting for a decision (bell badge); null while tickets load. */
  waitingCount: number | null;
  health: HealthResponse | null;
  healthState: AiPillState;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  matchingTickets: { items: readonly TicketListItem[]; total: number };
  onOpenTicket: (ticketId: string) => void;
  bellRef: RefObject<HTMLButtonElement | null>;
  bellExpanded: boolean;
  onBellClick: () => void;
}

/**
 * Top band of the Home hub. Below `lg` it stacks (greeting and status, then the search box); from `lg` it is one
 * row: avatar, name and role | search box | AI status | bell. The band is `z-20` so the search matches float
 * above the grid underneath, and it does not clip them.
 */
export function HubHeader({
  persona,
  waitingCount,
  health,
  healthState,
  searchQuery,
  onSearchChange,
  matchingTickets,
  onOpenTicket,
  bellRef,
  bellExpanded,
  onBellClick,
}: HubHeaderProps) {
  return (
    <header className="relative z-20 -mx-4 px-4 pb-4 pt-5 lg:mx-0 lg:rounded-card lg:px-4 lg:py-3">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-momo-hero-band lg:rounded-card lg:border lg:border-momo-pink-minus1/60 lg:bg-none lg:bg-momo-pink-minus2/70"
      >
        <div className="bg-guilloche-momo absolute inset-0" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3 lg:flex-nowrap lg:gap-4">
        <div className="order-1 flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-squircle bg-momo-pink-plus2 text-[15px] font-bold text-white"
          >
            {personaInitials(persona.displayName)}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium leading-[1.3] text-ink-secondary">Xin chào,</p>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="type-h1 break-words text-ink-black lg:text-lg">{persona.displayName}</h1>
              <Pill tone="brand" title={ROLE_HINTS[persona.role]} className="max-w-full whitespace-normal! bg-surface!">
                {roleLabel(persona.role)}
              </Pill>
            </div>
          </div>
        </div>

        <div className="order-2 flex shrink-0 items-center gap-2 lg:order-3">
          <AiStatusPill health={health} state={healthState} />
          <BellButton count={waitingCount} expanded={bellExpanded} onClick={onBellClick} buttonRef={bellRef} />
        </div>

        <div className="order-3 w-full lg:order-2 lg:mx-auto lg:min-w-0 lg:max-w-[640px] lg:flex-1">
          <HubSearchBar
            value={searchQuery}
            onChange={onSearchChange}
            matches={matchingTickets}
            onOpenTicket={onOpenTicket}
          />
        </div>
      </div>
    </header>
  );
}
