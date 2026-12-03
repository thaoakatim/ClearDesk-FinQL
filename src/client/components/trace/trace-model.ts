import type { RunDetailResponse, SagaStep, Task } from '@shared/types';
// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { ROLE_NAMES } from '../../lib/copy/terms';
import { isEstatePhase2 } from '../../lib/run-rules';
import { inferEdges, placeNodes } from './trace-edges';
import {
  buildApprovalNode,
  buildChildNode,
  buildHandoffNode,
  buildOcrConfirmNode,
  buildParentNode,
  buildPendingDecisionNode,
  buildRollbackNode,
  buildStepGroupNode,
  buildStepNode,
  buildTaskNode,
  HANDOFF_STEP_ACTION,
  isActiveTask,
  stepHasOwnCard,
} from './trace-nodes';
import { span, toMs } from './trace-time';
import { FINISHED_RUN_STATUSES, type TraceEdge, type TraceModel, type TraceNode } from './trace-types';

export * from './trace-types';
export { layoutTrace, type TraceLayout, type TraceLaneBand, type TraceEdgeShape, type TraceRect } from './trace-layout';

/**
 * Builds the trace of one ticket's run from `RunDetailResponse`: the cards (jobs, steps, staff decisions, the wait for
 * the customer, related tickets), the arrows between them, and where each card sits in the diagram.
 *
 * Pure: the same detail and the same `now` always give the same model. `now` only matters for what is still open (a job
 * that is running, a decision or the customer being waited for): it is the clock their waiting time is counted against.
 */

export interface BuildTraceOptions {
  /** The clock in ms. Defaults to `Date.now()`. */
  now?: number;
}

const byCreatedAt = (a: Task, b: Task): number => a.created_at.localeCompare(b.created_at);
const byStepIndex = (a: SagaStep, b: SagaStep): number => a.step_index - b.step_index;

/** Who the open decision waits for: Hội sở when the ticket was passed up, or when only Hội sở may sign this kind. */
function waitingForSigner(detail: RunDetailResponse): string {
  if (detail.run.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE') return ROLE_NAMES.RISK_OPS_TIER2;
  const last = [...detail.approvals].sort((a, b) => a.signed_at.localeCompare(b.signed_at)).pop();
  return last && (last.decision === 'ESCALATE_TO_RISK' || last.decision === 'SUBMIT_TO_HQ_LEGAL')
    ? ROLE_NAMES.RISK_OPS_TIER2
    : 'nhân viên';
}

/** The latest end among the cards that belong to the ticket's own flow: when the case was ready for a decision. */
function lastFlowEnd(nodes: readonly TraceNode[]): string | null {
  let best: { ms: number; iso: string } | null = null;
  for (const node of nodes) {
    if (node.kind === 'ROLLBACK' || node.kind === 'CHILD_RUN' || node.kind === 'PARENT_RUN' || node.meta.side === true) continue;
    const ms = toMs(node.endedAt);
    if (ms !== null && node.endedAt && (best === null || ms > best.ms)) best = { ms, iso: node.endedAt };
  }
  return best?.iso ?? null;
}

/**
 * "Đang ở đây": what the run waits for, else what it is doing, else the last job that ended. A ticket linked to another
 * one never counts. Runs after the columns are known, to break a tie in favour of the card further to the right.
 */
function pickCurrent(nodes: readonly TraceNode[]): string | null {
  const own = nodes.filter((n) => n.kind !== 'CHILD_RUN' && n.kind !== 'PARENT_RUN');
  const latestStart = (list: readonly TraceNode[]): TraceNode | null =>
    [...list].sort((a, b) => (toMs(b.startedAt) ?? -1) - (toMs(a.startedAt) ?? -1) || b.column - a.column)[0] ?? null;

  const waiting = latestStart(own.filter((n) => n.status === 'WAITING'));
  if (waiting) return waiting.id;

  const queued = (n: TraceNode): boolean => n.status === 'PENDING' && n.kind === 'TASK';
  const running = latestStart(own.filter((n) => n.status === 'RUNNING' || queued(n)));
  if (running) return running.id;

  // Steps that were undone are replaced by their undo card; steps that never ran are not "where we are".
  const processed = own.filter((n) => n.status === 'DONE' || n.status === 'FAILED');
  const lastDone = [...processed].sort(
    (a, b) =>
      (toMs(b.endedAt) ?? toMs(b.startedAt) ?? -1) - (toMs(a.endedAt) ?? toMs(a.startedAt) ?? -1) || b.column - a.column,
  )[0];
  return lastDone?.id ?? null;
}

export function buildTraceModel(detail: RunDetailResponse, options: BuildTraceOptions = {}): TraceModel {
  const now = options.now ?? Date.now();
  const { run, ticket } = detail;

  const tasks = [...detail.tasks].sort(byCreatedAt);
  const steps = [...detail.sagaSteps].sort(byStepIndex);
  const visionResults = detail.visionResults ?? [];
  const visionByTask = new Map(visionResults.map((v) => [v.taskId, v]));
  const taskById = new Map(tasks.map((t) => [t.task_id, t]));
  // A step that names its own job row (`saga_steps.task_id`) is drawn once, as the step.
  const taskIdsOfSteps = new Set(steps.flatMap((s) => (s.task_id ? [s.task_id] : [])));

  const nodes: TraceNode[] = [];

  for (const task of tasks) {
    if (taskIdsOfSteps.has(task.task_id)) continue;
    nodes.push(buildTaskNode(task, { now, visionByTask }));
    if (task.task_type === 'VISION_FORENSICS') {
      const confirm = buildOcrConfirmNode(task, visionByTask.get(task.task_id), now);
      if (confirm) nodes.push(confirm);
    }
  }

  const halted = steps.some((s) => s.status === 'FAILED' || s.status === 'COMPENSATING' || s.status === 'COMPENSATED');
  for (const step of steps.filter(stepHasOwnCard)) {
    nodes.push(buildStepNode(step, step.task_id ? taskById.get(step.task_id) : undefined));
  }
  const notStarted = steps.filter((s) => !stepHasOwnCard(s));
  if (notStarted.length > 0) nodes.push(buildStepGroupNode(notStarted, halted));

  const handoff = detail.customerHandoff;
  const handoffNode = handoff ? buildHandoffNode(handoff, steps.find((s) => s.action_name === HANDOFF_STEP_ACTION), now) : null;
  if (handoffNode) nodes.push(handoffNode);

  // The undo cards, from the last step that was undone back to the first: the order the system undid them in.
  const stopped = steps.find((s) => s.status === 'FAILED');
  let undoStart: string | null = stopped?.completed_at ?? (handoffNode?.status === 'FAILED' ? handoffNode.endedAt : null);
  const undone = steps.filter((s) => s.status === 'COMPENSATING' || s.status === 'COMPENSATED').sort((a, b) => byStepIndex(b, a));
  for (const step of undone) {
    const undo = buildRollbackNode(step, undoStart);
    nodes.push(undo);
    undoStart = undo.endedAt ?? undoStart;
  }

  for (const approval of [...detail.approvals].sort((a, b) => a.signed_at.localeCompare(b.signed_at))) {
    nodes.push(buildApprovalNode(approval));
  }

  const parent = buildParentNode(run);
  if (parent) nodes.push(parent);
  for (const child of detail.childRuns ?? []) nodes.push(buildChildNode(child));

  // A decision nobody has signed yet is a card too: the ticket is waiting on it.
  const lookupRunning = tasks.some((t) => (t.task_type === 'FINQL_QUERY' || t.task_type === 'VISION_FORENSICS') && isActiveTask(t));
  const waitingOnOcr = nodes.some((n) => n.meta.ocrConfirm === true && n.meta.pendingDecision === true);
  if (run.status === 'WAITING_HUMAN' && !lookupRunning && !waitingOnOcr && nodes.some((n) => n.kind === 'TASK')) {
    const pending = buildPendingDecisionNode({ readyAt: lastFlowEnd(nodes) ?? run.created_at, now, waitingFor: waitingForSigner(detail) });
    if (isEstatePhase2(detail)) pending.meta.payout = true;
    nodes.push(pending);
  }

  const edges: TraceEdge[] = inferEdges({ nodes, tasks, visionResults });

  // How long a decision waited for a person: the gap on the arrow that leads into it.
  for (const node of nodes) {
    if (node.kind !== 'HUMAN_DECISION' || node.status !== 'DONE') continue;
    const waits = edges.filter((e) => e.to === node.id).map((e) => e.waitMs);
    node.waitedMs = waits.length > 0 ? Math.min(...waits) : null;
  }

  const grid = placeNodes(nodes, edges);
  const currentNodeId = pickCurrent(nodes);
  for (const node of nodes) node.isCurrent = node.id === currentNodeId;

  nodes.sort((a, b) => a.column - b.column || a.lane - b.lane || a.row - b.row || a.id.localeCompare(b.id));

  let lastActivityMs: number | null = null;
  for (const node of nodes) {
    const ms = toMs(node.endedAt) ?? toMs(node.startedAt);
    if (ms !== null && (lastActivityMs === null || ms > lastActivityMs)) lastActivityMs = ms;
  }

  return {
    nodes,
    edges,
    columns: grid.columns,
    lanes: grid.lanes,
    currentNodeId,
    run: {
      runId: run.run_id,
      ticketId: run.ticket_id,
      playbook: run.playbook_type,
      status: run.status,
      parentRunId: run.parent_run_id,
      createdAt: run.created_at,
      ticketCreatedAt: ticket.created_at,
    },
    startedAt: run.created_at,
    lastActivityAt: lastActivityMs === null ? null : new Date(lastActivityMs).toISOString(),
    finished: FINISHED_RUN_STATUSES.has(run.status),
    now,
  };
}

/** Time from the start of the trace to its last activity (finished run) or to `now` (a run that goes on). Null when unknown. */
export function traceElapsedMs(model: TraceModel): number | null {
  const start = toMs(model.startedAt);
  const end = model.finished ? toMs(model.lastActivityAt) : model.now;
  return span(start, end);
}
