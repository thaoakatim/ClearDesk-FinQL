import type { AuditLog, RunDetailResponse } from '@shared/types';
// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { toMs } from './trace-time';
import type { TraceNode } from './trace-types';

/**
 * The rows of the Audit log that belong to one card of the trace diagram, oldest first. A row belongs to a card when:
 * - it names the card's job (`task_id`);
 * - it names the card's signed decision (`approvalId` in the detail of the row) or its customer link (`handoff_id`);
 * - it was written by the steps while the card's step ran (a step has no row id of its own in the log);
 * - the card is part of a run that stopped (a failed step, an undone step, the undo, the link that ran out) and the row
 *   says the run was rolled back or the link expired.
 */

const STOP_ACTIONS: ReadonlySet<string> = new Set(['SAGA_ROLLED_BACK', 'HANDOFF_TTL_EXPIRED', 'SIMULATE_TTL_EXPIRY']);

function detailOf(log: AuditLog, key: string): unknown {
  return log.detail_json?.[key];
}

/** True when `iso` falls between the start and the end of a step (a step that has not ended yet is open-ended). */
function duringStep(iso: string, node: TraceNode): boolean {
  const at = toMs(iso);
  const start = toMs(node.startedAt);
  if (at === null || start === null) return false;
  const end = toMs(node.endedAt);
  return end === null ? at >= start : at >= start && at <= end;
}

export function relatedAuditLogs(node: TraceNode, detail: RunDetailResponse): AuditLog[] {
  const rows = detail.auditLogs;
  const picked = new Set<string>();
  const add = (log: AuditLog) => picked.add(log.audit_id);

  for (const log of rows) {
    if (node.ref.taskId && log.task_id === node.ref.taskId) add(log);
    if (node.ref.approvalId && detailOf(log, 'approvalId') === node.ref.approvalId) add(log);
    if (node.ref.handoffId && detailOf(log, 'handoff_id') === node.ref.handoffId) add(log);

    const stopped =
      node.kind === 'ROLLBACK' ||
      (node.kind === 'SAGA_STEP' && (node.status === 'FAILED' || node.status === 'ROLLED_BACK' || node.status === 'SKIPPED')) ||
      (node.kind === 'WAIT_CUSTOMER' && node.status === 'FAILED');
    if (stopped && STOP_ACTIONS.has(log.action)) add(log);

    if (node.kind === 'SAGA_STEP' && node.status === 'DONE' && log.actor_type === 'AGENT_2_SAGA' && log.task_id === null && duringStep(log.created_at, node)) {
      add(log);
    }
  }

  return rows.filter((log) => picked.has(log.audit_id)).sort((a, b) => a.created_at.localeCompare(b.created_at));
}
