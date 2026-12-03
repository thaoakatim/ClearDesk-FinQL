import type { Task, VisionResult } from '@shared/types';
// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { HANDOFF_STEP_ACTION, nodeIdForOcrConfirm, nodeIdForTask } from './trace-nodes';
import { span, toMs } from './trace-time';
import { TRACE_LANE_ORDER, type TraceActor, type TraceEdge, type TraceEdgeKind, type TraceNode } from './trace-types';

/**
 * Which card leads to which. The data holds few explicit links: `depends_on_task_id` is set for the AI text only, the
 * steps of "Tiến độ thực hiện" follow each other by their number, a staff decision follows whatever finished before it,
 * and the rest is order in time. So the arrows are inferred, strongest evidence first:
 *   1. a column of the database that names the other job (`depends_on_task_id`), or the OCR confirmation that started a lookup;
 *   2. the number of the step (the wait for the customer sits between the step that hands over the link and the next step);
 *   3. the undo chain, from the step that stopped back to the first step;
 *   4. a ticket handed over to or from another ticket;
 *   5. a staff decision: after the last job that finished before it, and on to the first step that started after it;
 *   6. order in time: a card still without an arrow follows the last job that finished before it.
 * An arrow is never added when it would close a loop, so the result is always a graph that reads from left to right.
 */

export interface EdgeInputs {
  nodes: readonly TraceNode[];
  tasks: readonly Task[];
  visionResults: readonly VisionResult[];
}

/** Room between a decision and the first step it started: the step begins a few ms after the signature. */
const DECISION_TOLERANCE_MS = 1000;

class TraceGraph {
  readonly edges: TraceEdge[] = [];
  private readonly byId = new Map<string, TraceNode>();
  private readonly outgoing = new Map<string, string[]>();
  private readonly incoming = new Set<string>();
  private readonly keys = new Set<string>();

  constructor(nodes: readonly TraceNode[]) {
    for (const node of nodes) this.byId.set(node.id, node);
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  hasIncoming(id: string): boolean {
    return this.incoming.has(id);
  }

  private reaches(from: string, to: string): boolean {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) break;
      if (current === to) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of this.outgoing.get(current) ?? []) stack.push(next);
    }
    return false;
  }

  /** Adds `from → to`. Returns false (and adds nothing) for an unknown card, a repeat, or an arrow that would close a loop. */
  add(from: string, to: string, kind: TraceEdgeKind): boolean {
    const source = this.byId.get(from);
    const target = this.byId.get(to);
    if (!source || !target || from === to) return false;
    const key = `${from}>${to}`;
    if (this.keys.has(key) || this.reaches(to, from)) return false;
    this.keys.add(key);
    this.edges.push({ from, to, kind, waitMs: span(toMs(source.endedAt), toMs(target.startedAt)) ?? 0 });
    this.outgoing.set(from, [...(this.outgoing.get(from) ?? []), to]);
    this.incoming.add(to);
    return true;
  }
}

function readString(payload: Record<string, unknown> | null, key: string): string | null {
  const value = payload?.[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

const startMs = (node: TraceNode): number | null => toMs(node.startedAt);
const endMs = (node: TraceNode): number | null => toMs(node.endedAt);

/** Earlier start first; a card with no start time (it has not started) goes last. Equal starts keep their order. */
function compareByStart(a: TraceNode, b: TraceNode): number {
  const x = startMs(a);
  const y = startMs(b);
  if (x === y) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return x - y;
}

/** A card that can be "the job before" another one: it really happened, belongs to this ticket's own flow and has ended. */
function isSpine(node: TraceNode): boolean {
  return (
    node.kind !== 'ROLLBACK' &&
    node.kind !== 'CHILD_RUN' &&
    node.kind !== 'PARENT_RUN' &&
    node.meta.side !== true &&
    node.status !== 'PENDING' &&
    node.status !== 'SKIPPED'
  );
}

function arrowKind(from: TraceNode, to: TraceNode): TraceEdgeKind {
  return from.kind === 'HUMAN_DECISION' || to.kind === 'HUMAN_DECISION' ? 'DECISION' : 'SEQUENCE';
}

function stepIndexOf(node: TraceNode): number {
  return node.meta.stepIndex ?? 0;
}

export function inferEdges(inputs: EdgeInputs): TraceEdge[] {
  const nodes = inputs.nodes;
  const graph = new TraceGraph(nodes);

  /**
   * The cards of the spine that ended before `limit` ms (at or before it, or strictly before it when `strict`), the one
   * that ended last first. Times have a resolution of 1 ms, and a fast run puts a decision and the steps it starts in the
   * same millisecond: a decision therefore asks for cards that ended strictly before it.
   */
  const endedBefore = (limit: number, excludeId: string, strict: boolean): TraceNode[] => {
    const found: Array<{ node: TraceNode; end: number; start: number }> = [];
    for (const node of nodes) {
      if (node.id === excludeId || !isSpine(node)) continue;
      const end = endMs(node);
      if (end === null || (strict ? end >= limit : end > limit)) continue;
      found.push({ node, end, start: startMs(node) ?? end });
    }
    return found.sort((a, b) => b.end - a.end || b.start - a.start).map((f) => f.node);
  };

  /** Draws an arrow into `target` from the card that ended last before `limit`; a card that would close a loop is skipped. */
  const linkFromLastBefore = (limit: number, target: TraceNode, kind: (from: TraceNode) => TraceEdgeKind, strict = false): TraceNode | null => {
    for (const from of endedBefore(limit, target.id, strict)) {
      if (graph.add(from.id, target.id, kind(from))) return from;
    }
    return null;
  };

  // 1. Explicit links.
  for (const task of inputs.tasks) {
    if (task.depends_on_task_id) graph.add(nodeIdForTask(task.depends_on_task_id), nodeIdForTask(task.task_id), 'DEPENDS');
  }

  const followUps = new Map<string, string>();
  for (const result of inputs.visionResults) if (result.followUpTaskId) followUps.set(result.followUpTaskId, result.taskId);
  for (const task of inputs.tasks) {
    const visionTaskId = readString(task.input_payload, 'visionTaskId');
    if (visionTaskId) followUps.set(task.task_id, visionTaskId);
  }
  for (const node of nodes) {
    if (node.meta.taskType !== 'VISION_FORENSICS' || !node.ref.taskId) continue;
    const confirmId = nodeIdForOcrConfirm(node.ref.taskId);
    if (graph.has(confirmId)) graph.add(node.id, confirmId, 'DECISION');
  }
  for (const [followUpId, visionTaskId] of followUps) {
    const confirmId = nodeIdForOcrConfirm(visionTaskId);
    if (graph.has(confirmId)) graph.add(confirmId, nodeIdForTask(followUpId), 'DECISION');
    else graph.add(nodeIdForTask(visionTaskId), nodeIdForTask(followUpId), 'DEPENDS');
  }

  // 2. The order of the steps, with the wait for the customer between the step that hands over the link and the next one.
  const stepCards = nodes.filter((n) => n.kind === 'SAGA_STEP').sort((a, b) => stepIndexOf(a) - stepIndexOf(b));
  const waitForCustomer = nodes.find((n) => n.kind === 'WAIT_CUSTOMER');
  const handoverStep = waitForCustomer
    ? stepCards.find((n) => n.meta.actionName === HANDOFF_STEP_ACTION && n.meta.stepIndexes === undefined)
    : undefined;
  stepCards.forEach((card, i) => {
    const next = stepCards[i + 1];
    if (waitForCustomer && handoverStep && card.id === handoverStep.id) {
      graph.add(card.id, waitForCustomer.id, 'SEQUENCE');
      if (next) graph.add(waitForCustomer.id, next.id, 'SEQUENCE');
    } else if (next) {
      graph.add(card.id, next.id, 'SEQUENCE');
    }
  });

  // 3. The undo chain: from the step that stopped (or the link that expired) back to the first step.
  const undoCards = nodes.filter((n) => n.kind === 'ROLLBACK').sort((a, b) => stepIndexOf(b) - stepIndexOf(a));
  if (undoCards.length > 0) {
    const stopped = stepCards.find((n) => n.status === 'FAILED');
    const expired = waitForCustomer?.status === 'FAILED' ? waitForCustomer : undefined;
    const lastUndone = [...stepCards].filter((n) => n.status === 'ROLLED_BACK').sort((a, b) => stepIndexOf(b) - stepIndexOf(a))[0];
    let previous: TraceNode | undefined = stopped ?? expired ?? lastUndone;
    for (const undo of undoCards) {
      if (previous) graph.add(previous.id, undo.id, 'COMPENSATE');
      previous = undo;
    }
  }

  // 4. Tickets handed over from or to this one.
  const parent = nodes.find((n) => n.kind === 'PARENT_RUN');
  if (parent) {
    const first = nodes.filter((n) => n.kind === 'TASK' && n.meta.side !== true && startMs(n) !== null).sort(compareByStart)[0];
    if (first) graph.add(parent.id, first.id, 'ESCALATION');
  }
  for (const child of nodes.filter((n) => n.kind === 'CHILD_RUN')) {
    linkFromLastBefore(startMs(child) ?? Number.POSITIVE_INFINITY, child, () => 'ESCALATION');
  }

  // 5. Staff decisions (not the OCR confirmation, which is linked to its OCR job above).
  const decisions = nodes.filter((n) => n.kind === 'HUMAN_DECISION' && n.meta.ocrConfirm !== true).sort(compareByStart);
  for (const decision of decisions) {
    const waited = decision.meta.pendingDecision === true;
    linkFromLastBefore(waited ? Number.POSITIVE_INFINITY : (startMs(decision) ?? Number.POSITIVE_INFINITY), decision, () => 'DECISION', !waited);
    if (decision.meta.decision !== 'APPROVED') continue;
    const signedAt = startMs(decision) ?? 0;
    const first = stepCards.find((card) => {
      if (graph.hasIncoming(card.id)) return false;
      const start = startMs(card);
      return start === null || start >= signedAt - DECISION_TOLERANCE_MS;
    });
    if (first) graph.add(decision.id, first.id, 'DECISION');
  }

  // 6. Order in time for every card that still has no arrow in.
  const byTime = [...nodes].sort(compareByStart);
  for (const node of byTime) {
    if (graph.hasIncoming(node.id) || node.kind === 'PARENT_RUN') continue;
    linkFromLastBefore(startMs(node) ?? Number.POSITIVE_INFINITY, node, (from) => arrowKind(from, node));
  }

  return graph.edges;
}

/* ------------------------------------------------------------------ columns, rows of who did it, places in a row */

export interface TraceGrid {
  columns: number;
  lanes: TraceActor[];
}

/**
 * Puts every card in a column (the longest chain of arrows that leads to it), in the row of who did it, and in a place
 * of that row when two cards share a column and a row. Mutates `column`, `lane` and `row` of the cards.
 */
export function placeNodes(nodes: TraceNode[], edges: readonly TraceEdge[]): TraceGrid {
  const incoming = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
  }

  const column = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const queue = nodes.filter((n) => incoming.get(n.id) === 0).map((n) => n.id);
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    for (const next of outgoing.get(current) ?? []) {
      column.set(next, Math.max(column.get(next) ?? 0, (column.get(current) ?? 0) + 1));
      const left = (incoming.get(next) ?? 1) - 1;
      incoming.set(next, left);
      if (left === 0) queue.push(next);
    }
  }

  const lanes = TRACE_LANE_ORDER.filter((actor) => nodes.some((n) => n.actor === actor));
  for (const node of nodes) {
    node.column = column.get(node.id) ?? 0;
    node.lane = lanes.indexOf(node.actor);
    node.row = 0;
  }

  const shared = new Map<string, TraceNode[]>();
  for (const node of nodes) {
    const key = `${node.lane}:${node.column}`;
    shared.set(key, [...(shared.get(key) ?? []), node]);
  }
  for (const group of shared.values()) {
    group.sort(compareByStart).forEach((node, row) => {
      node.row = row;
    });
  }

  return { columns: nodes.length === 0 ? 0 : Math.max(...nodes.map((n) => n.column)) + 1, lanes };
}
