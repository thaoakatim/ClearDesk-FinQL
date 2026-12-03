import type { PlaybookType, TicketListItem } from '@shared/types';

export interface PlaybookDraft {
  runId: string;
  stepIndex: number;
  savedAt: string;
}

export type PlaybookDraftMap = Partial<Record<PlaybookType, PlaybookDraft>>;

const STORAGE_PREFIX = 'cleardesk_playbook_drafts:';

function storageKey(sessionId: string): string {
  return `${STORAGE_PREFIX}${sessionId}`;
}

function readStorage(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.sessionStorage.setItem(key, value);
  } catch {
    // Storage may be disabled in private contexts.
  }
}

export function loadPlaybookDrafts(sessionId: string): PlaybookDraftMap {
  const raw = readStorage(storageKey(sessionId));
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed !== null && typeof parsed === 'object' ? (parsed as PlaybookDraftMap) : {};
  } catch {
    return {};
  }
}

/** Saves at most 1 draft per playbook (overwrites any previous draft for that playbook). */
export function savePlaybookDraft(sessionId: string, playbook: PlaybookType, draft: PlaybookDraft): PlaybookDraftMap {
  const next: PlaybookDraftMap = { ...loadPlaybookDrafts(sessionId), [playbook]: draft };
  writeStorage(storageKey(sessionId), JSON.stringify(next));
  return next;
}

export function removeDraftByRunId(sessionId: string, runId: string): PlaybookDraftMap {
  const current = loadPlaybookDrafts(sessionId);
  let changed = false;
  const next: PlaybookDraftMap = {};
  for (const [pb, entry] of Object.entries(current) as [PlaybookType, PlaybookDraft | undefined][]) {
    if (!entry) continue;
    if (entry.runId === runId) {
      changed = true;
      continue;
    }
    next[pb] = entry;
  }
  if (changed) writeStorage(storageKey(sessionId), JSON.stringify(next));
  return next;
}

export interface ResumableSession {
  runId: string;
  stepIndex?: number;
  ticket: TicketListItem | null;
  isExplicitDraft: boolean;
}

/**
 * Finds the single resumable old session for a playbook (max 1):
 * prefers the saved draft if its ticket is still open, otherwise falls back to the newest non-closed ticket.
 */
export function findResumableSession(
  playbook: PlaybookType,
  drafts: PlaybookDraftMap,
  tickets: readonly TicketListItem[],
): ResumableSession | null {
  const saved = drafts[playbook];
  if (saved) {
    const ticket = tickets.find((t) => t.latest_run_id === saved.runId) ?? null;
    if (!ticket || ticket.status !== 'RESOLVED') {
      return { runId: saved.runId, stepIndex: saved.stepIndex, ticket, isExplicitDraft: true };
    }
  }
  let latestOpen: TicketListItem | null = null;
  for (const t of tickets) {
    if (t.playbook_type !== playbook || !t.latest_run_id || t.status === 'RESOLVED') continue;
    if (!latestOpen || t.created_at > latestOpen.created_at) latestOpen = t;
  }
  if (!latestOpen || !latestOpen.latest_run_id) return null;
  return { runId: latestOpen.latest_run_id, ticket: latestOpen, isExplicitDraft: false };
}
