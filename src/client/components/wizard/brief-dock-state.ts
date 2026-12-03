import type { AiMode, PlaybookType, Ticket } from '@shared/types';
// Relative on purpose: tests/client-brief-dock.test.ts compiles this file under tsconfig.server.json, which has no
// `@client/*` path. Both imports are pure modules.
import { PLAYBOOK_NAMES, PLAYBOOK_ROLE_LINE } from '../../lib/copy/terms';
import { ticketStatusMeta, type HubTone } from '../hub/hub-logic';

/**
 * Pure logic of the "Tóm tắt ticket" box that opens with a workflow (no React, unit-tested in
 * tests/client-brief-dock.test.ts).
 *
 * The box is keyed by the run the wizard works on. A run the box has not seen opens it; the user can fold it into a
 * small corner card and open it again. While the wizard has no run, nothing is shown.
 */

export interface BriefDockState {
  /** Run the box was last synced to; null while the wizard has no run. */
  runId: string | null;
  /** Open (a dialog) or folded into the corner card. Meaningless while `runId` is null. */
  open: boolean;
}

export type BriefDockEvent =
  /** The wizard now works on `runId` (null: no run). A run other than the last one opens the box. */
  | { type: 'RUN_CHANGED'; runId: string | null }
  /** "Thu nhỏ", Escape or a click outside the box. */
  | { type: 'MINIMIZE' }
  /** A click on the corner card. */
  | { type: 'EXPAND' };

export type BriefDockMode = 'hidden' | 'open' | 'minimized';

export function initialBriefDock(): BriefDockState {
  return { runId: null, open: false };
}

/** Returns the same object when nothing changes, so a React reducer bails out of re-rendering. */
export function briefDockReducer(state: BriefDockState, event: BriefDockEvent): BriefDockState {
  switch (event.type) {
    case 'RUN_CHANGED':
      if (event.runId === state.runId) return state;
      return { runId: event.runId, open: event.runId !== null };
    case 'MINIMIZE':
      return state.runId === null || !state.open ? state : { ...state, open: false };
    case 'EXPAND':
      return state.runId === null || state.open ? state : { ...state, open: true };
  }
}

export function briefDockMode(state: BriefDockState): BriefDockMode {
  if (state.runId === null) return 'hidden';
  return state.open ? 'open' : 'minimized';
}

/* ------------------------------------------------------------------ what the box shows */

export interface BriefContent {
  /** Plain name of the workflow, e.g. `Hợp nhất ví`. */
  playbookName: string;
  /** One sentence on what the workflow does. */
  roleLine: string;
  /** Where the ticket stands, in plain words. */
  statusLabel: string;
  statusTone: HubTone;
  /** Ticket title; empty when the ticket has none. */
  title: string;
  /** Ticket description, whole and trimmed; empty when the ticket has none. The box scrolls when it is long. */
  description: string;
  /** The AI's one-paragraph summary of the ticket, when the decision brief exists and has one. */
  aiSummary: { text: string; aiMode: AiMode } | null;
}

/** Trimmed text of a field that an older or partial ticket row may lack. */
function trimmed(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** What the box shows for `ticket` inside the workflow `playbook` (the wizard's workflow, not the ticket's own). */
export function buildBriefContent(ticket: Ticket, playbook: PlaybookType): BriefContent {
  const status = ticketStatusMeta(ticket.status);
  const brief = ticket.decision_brief_json;
  const summary = trimmed(brief?.summary);
  return {
    playbookName: PLAYBOOK_NAMES[playbook],
    roleLine: PLAYBOOK_ROLE_LINE[playbook],
    statusLabel: status.label,
    statusTone: status.tone,
    title: trimmed(ticket.title),
    description: trimmed(ticket.description),
    aiSummary: brief && summary !== '' ? { text: summary, aiMode: brief.aiMode } : null,
  };
}
