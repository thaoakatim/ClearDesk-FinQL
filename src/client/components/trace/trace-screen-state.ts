import type { TicketListItem } from '@shared/types';
import { PLAYBOOK_NAMES } from '../../lib/copy/terms';
import type { TraceModel } from './trace-types';

export type TraceScreenTab = 'trace' | 'tasks' | 'audit';

export const TRACE_SCREEN_TAB_ORDER: readonly TraceScreenTab[] = ['trace', 'tasks', 'audit'];

/** Labels shown on the vertical side tabs of the Tasks & Audit log screen. */
export function traceScreenTabLabels(taskCount: number, auditCount: number): Readonly<Record<TraceScreenTab, string>> {
  return {
    trace: 'Sơ đồ truy vết',
    tasks: `Tasks (${taskCount})`,
    audit: `Audit log (${auditCount})`,
  };
}

/** Moves forward or backward through the 3 side tabs, wrapping around at both ends. */
export function nextTraceScreenTab(current: TraceScreenTab, step: 1 | -1): TraceScreenTab {
  const index = TRACE_SCREEN_TAB_ORDER.indexOf(current);
  const start = index === -1 ? 0 : index;
  return TRACE_SCREEN_TAB_ORDER[(start + step + TRACE_SCREEN_TAB_ORDER.length) % TRACE_SCREEN_TAB_ORDER.length];
}

/**
 * Picks which node detail starts open for a trace:
 * 1) the card the user already picked on the same run;
 * 2) otherwise the first card that failed (`FAILED`);
 * 3) otherwise the "Đang ở đây" card (`model.currentNodeId`).
 */
export function pickInitialTraceNodeId(
  model: TraceModel,
  picked: { runId: string; nodeId: string } | null,
): string | null {
  if (picked && picked.runId === model.run.runId && model.nodes.some((n) => n.id === picked.nodeId)) {
    return picked.nodeId;
  }
  const failed = model.nodes.find((n) => n.status === 'FAILED');
  if (failed) return failed.id;
  return model.currentNodeId;
}

/** Tickets that already have an execution run to inspect in Tasks & Audit log. */
export function selectableTraceTickets(tickets: readonly TicketListItem[]): TicketListItem[] {
  return tickets.filter((ticket) => ticket.latest_run_id !== null);
}

/** Concise plain-Vietnamese label for a ticket inside the screen's top ticket switcher. */
export function formatTraceTicketOption(ticket: TicketListItem): string {
  const playbook = PLAYBOOK_NAMES[ticket.playbook_type];
  return `${ticket.ticket_id} · ${playbook} — ${ticket.title}`;
}
