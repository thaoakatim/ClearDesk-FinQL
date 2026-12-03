import type {
  HandoffStatus,
  HealthResponse,
  PlaybookType,
  StaffRole,
  TicketListItem,
  TicketSeverity,
  TicketStatus,
} from '@shared/types';
// Relative on purpose: tests/client-hub-search.test.ts compiles this file under tsconfig.server.json, which has no `@client/*` path.
import {
  AI_LABELS,
  FEATURE_TITLES,
  PLAYBOOK_NAMES,
  ROLE_NAMES,
  SEVERITY_LABELS,
  type FeatureTileKey,
  type SeverityLabel,
} from '../../lib/copy/terms';
import { ticketStatusInfo } from '../../lib/copy/status-labels';

export type { SeverityLabel } from '../../lib/copy/terms';

/**
 * Pure logic of the Home hub: search matching, feature tile data, ticket presentation, handoff token lookup.
 * No React, no DOM: unit-tested in tests/client-hub-search.test.ts. Display words come from lib/copy/terms.ts.
 */

export type HubTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/* ------------------------------------------------------------------ search */

/** Lowercase, strip Vietnamese diacritics (đ → d) and collapse whitespace, for accent-insensitive matching. */
export function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * True when the query looks like a raw CCCD or phone number (9 to 12 digits, optional separators).
 * Such a query must only be matched against ticket subject ids and never leave the input box.
 */
export function looksLikeSensitiveNumber(query: string): boolean {
  return /^\d{9,12}$/.test(query.replace(/[\s.\-+]/g, ''));
}

/** Every whitespace-separated token of the query must appear in the haystack (both folded). */
export function matchesQuery(haystack: readonly string[], query: string): boolean {
  const tokens = foldText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const folded = foldText(haystack.join(' '));
  return tokens.every((token) => folded.includes(token));
}

export type FeatureTileId = FeatureTileKey;

export type FeatureTileTint = 'brand' | 'info' | 'danger' | 'success' | 'warning';

export interface FeatureTileSpec {
  id: FeatureTileId;
  /** Name shown on the tile (the tile has no description line). */
  title: string;
  tint: FeatureTileTint;
  /** Shows the `MỚI` accent pill. */
  isNew?: boolean;
  /** Extra search words (folded at match time) that the visible title does not contain. Plain Vietnamese only. */
  keywords: string;
}

/** The 8 tiles of the Home grid, in grid order. The ids are stable; the titles live in lib/copy/terms.ts. */
export const FEATURE_TILES: readonly FeatureTileSpec[] = [
  {
    id: 'pb1',
    title: FEATURE_TITLES.pb1,
    tint: 'brand',
    keywords: 'gop vi hop nhat trung danh tinh doi so dien thoai sdt',
  },
  {
    id: 'pb2',
    title: FEATURE_TITLES.pb2,
    tint: 'info',
    keywords: 'tra soat doi chieu giao dich bill hoa don ngan hang napas ocr gia mao',
  },
  {
    id: 'pb3',
    title: FEATURE_TITLES.pb3,
    tint: 'danger',
    keywords: 'chan tien lua dao phong toa khoa vi truy vet dong tien chiem doat tai khoan',
  },
  {
    id: 'pb4',
    title: FEATURE_TITLES.pb4,
    tint: 'brand',
    isNew: true,
    keywords: 'thua ke vi di san chung tu cong chung tai san',
  },
  {
    id: 'handoff',
    title: FEATURE_TITLES.handoff,
    tint: 'success',
    keywords: 'khach xac thuc so dien thoai moi sdt otp ban giao khach hang',
  },
  {
    id: 'insider',
    title: FEATURE_TITLES.insider,
    tint: 'warning',
    keywords: 'bao ve du lieu khach nd 13 2023 noi gian pham vi ticket cccd che thong tin',
  },
  {
    id: 'scenarios',
    title: FEATURE_TITLES.scenarios,
    tint: 'brand',
    keywords: 'nap ticket mau kich ban tinh huong demo thu',
  },
  {
    id: 'audit',
    title: FEATURE_TITLES.audit,
    tint: 'info',
    keywords: 'tasks audit log nhat ky giam sat cong viec',
  },
];

/** Tiles matching the query. A raw CCCD/phone-like query matches no tile. */
export function filterFeatureTiles(tiles: readonly FeatureTileSpec[], query: string): FeatureTileSpec[] {
  if (foldText(query) === '') return [...tiles];
  if (looksLikeSensitiveNumber(query)) return [];
  return tiles.filter((tile) => matchesQuery([tile.title, tile.keywords], query));
}

/** Text the ticket search looks at: id, title, subject, the workflow name and the priority label. */
function ticketHaystack(ticket: TicketListItem): string[] {
  return [
    ticket.ticket_id,
    ticket.title,
    ticket.subject_ref_id,
    PLAYBOOK_NAMES[ticket.playbook_type],
    severityBadge(ticket.severity).label,
  ];
}

/**
 * Tickets matching the query. A raw CCCD/phone-like query only matches `subject_ref_id`
 * (digits compared without separators), so it is never searched in free text.
 */
export function filterTickets<T extends TicketListItem>(tickets: readonly T[], query: string): T[] {
  if (foldText(query) === '') return [...tickets];
  if (looksLikeSensitiveNumber(query)) {
    const digits = query.replace(/[\s.\-+]/g, '');
    return tickets.filter((t) => t.subject_ref_id.replace(/[\s.\-+]/g, '').includes(digits));
  }
  return tickets.filter((t) => matchesQuery(ticketHaystack(t), query));
}

/* ------------------------------------------------------------------ tickets */

export function sortTicketsNewestFirst<T extends TicketListItem>(tickets: readonly T[]): T[] {
  return [...tickets].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}

/** Rows a ticket list shows before the user asks for all of them (the bell popover and the search matches). */
export const TICKET_PREVIEW_LIMIT = 6;

export interface TicketPreview<T extends TicketListItem> {
  /** The newest `limit` tickets. */
  items: T[];
  /** Tickets before the cut. */
  total: number;
  /** Tickets left out by the cut. */
  hidden: number;
}

/** The newest `limit` tickets plus how many were left out. */
export function previewTickets<T extends TicketListItem>(
  tickets: readonly T[],
  limit: number = TICKET_PREVIEW_LIMIT,
): TicketPreview<T> {
  const sorted = sortTicketsNewestFirst(tickets);
  const items = sorted.slice(0, Math.max(0, limit));
  return { items, total: sorted.length, hidden: sorted.length - items.length };
}

/** Tickets that are not resolved. */
export function countOpenTickets(tickets: readonly TicketListItem[]): number {
  return tickets.filter((t) => t.status !== 'RESOLVED').length;
}

/** Tickets waiting for a staff decision: the number on the bell and in the popover. */
export function countWaitingHuman(tickets: readonly TicketListItem[]): number {
  return tickets.filter((t) => t.status === 'WAITING_HUMAN').length;
}

export function severityBadge(severity: TicketSeverity): { label: SeverityLabel; tone: HubTone } {
  const label = SEVERITY_LABELS[severity];
  switch (severity) {
    case 'P0_SCAM_FREEZE':
      return { label, tone: 'danger' };
    case 'P1_CONSOLIDATION':
    case 'P1_MONEY_STUCK':
      return { label, tone: 'warning' };
    case 'P2_ESTATE_SETTLEMENT':
      return { label, tone: 'info' };
  }
}

/** Label and colour of a ticket status: the one table of lib/copy/status-labels.ts. */
export function ticketStatusMeta(status: TicketStatus): { label: string; tone: HubTone } {
  const { label, tone } = ticketStatusInfo(status);
  return { label, tone };
}

/* ------------------------------------------------------------------ persona and health */

/** Initials from the last two words of a Vietnamese name ("Nguyễn Thu Trang" → "TT"). */
export function personaInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const picked = words.length === 1 ? words : words.slice(-2);
  return picked.map((word) => Array.from(word)[0]?.toUpperCase() ?? '').join('');
}

export function roleLabel(role: StaffRole): string {
  return ROLE_NAMES[role];
}

export type AiPillState = 'loading' | 'online' | 'offline';

/** Label of the live AI pill: the provider that answered last, else the configured one. */
export function aiPillLabel(health: HealthResponse | null, state: AiPillState): string {
  if (state === 'offline') return AI_LABELS.offline;
  if (!health) return AI_LABELS.checking;
  const provider = health.checks.aiLastAnsweredBy ?? health.checks.aiProvider;
  switch (provider) {
    case 'bedrock':
      return AI_LABELS.bedrock;
    case 'gemini':
      return AI_LABELS.gemini;
    default:
      return AI_LABELS.fallback;
  }
}

/* ------------------------------------------------------------------ customer handoff */

/** The part of a run detail that decides whether a handoff can still be opened. */
export interface HandoffLookupRun {
  run: { run_id: string; playbook_type: PlaybookType };
  customerHandoff: { status: HandoffStatus; demo_handoff_token: string | null } | null;
}

/**
 * Demo token of the newest PB1 run whose Customer Handoff is still pending, or null.
 * Sources: the open run's handoff row, then the tokens the workspace remembered from approvals.
 * A run whose loaded handoff is no longer PENDING (verified, expired) is skipped.
 */
export function findPendingHandoffToken(
  tickets: readonly TicketListItem[],
  handoffTokenByRun: Readonly<Record<string, string>>,
  activeRun: HandoffLookupRun | null,
): string | null {
  const activeIsPb1 = activeRun?.run.playbook_type === 'PLAYBOOK_1_CONSOLIDATION';
  if (activeRun && activeIsPb1) {
    const handoff = activeRun.customerHandoff;
    if (handoff?.status === 'PENDING' && handoff.demo_handoff_token) return handoff.demo_handoff_token;
  }
  const pb1 = sortTicketsNewestFirst(tickets.filter((t) => t.playbook_type === 'PLAYBOOK_1_CONSOLIDATION'));
  for (const ticket of pb1) {
    const runId = ticket.latest_run_id;
    if (!runId) continue;
    if (activeRun && activeIsPb1 && activeRun.run.run_id === runId) {
      const handoff = activeRun.customerHandoff;
      if (handoff && handoff.status !== 'PENDING') continue;
    }
    const token = handoffTokenByRun[runId];
    if (token) return token;
  }
  return null;
}
