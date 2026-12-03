import { formatDuration } from './trace-time';
import {
  TRACE_LANE_LABELS,
  TRACE_WAIT_LABEL_MIN_MS,
  type TraceActor,
  type TraceEdge,
  type TraceEdgeKind,
  type TraceModel,
  type TraceNode,
} from './trace-types';

/**
 * Where the cards and arrows of the trace diagram go, in SVG units (1 unit = 1 px at 100%). Pure geometry: the
 * component only draws what this returns, and the tests can check that no two cards overlap.
 *
 * Columns run left to right and follow the arrows; each row (a "lane") belongs to one of: Hệ thống, AI, Nhân viên, Khách.
 * A card is 168 x 72; two columns are 48 apart, or 136 apart when an arrow into the next column carries a waiting time
 * (the number sits in that gap); two cards of one lane that share a column are 24 apart.
 */

export const TRACE_NODE_W = 168;
export const TRACE_NODE_H = 72;
export const TRACE_GAP_X = 48;
/** Gap before a column that an arrow with a waiting time leads into. */
export const TRACE_GAP_X_LABELLED = 136;
export const TRACE_GAP_Y = 24;
/** Space above and below the cards of a lane: the "Đang ở đây" tag sits in the space above. */
export const TRACE_LANE_PAD_Y = 14;
export const TRACE_PAD_X = 20;
export const TRACE_PAD_TOP = 4;
export const TRACE_PAD_BOTTOM = 4;

export interface TraceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TraceLaneBand {
  actor: TraceActor;
  label: string;
  y: number;
  height: number;
}

export interface TraceEdgeShape {
  from: string;
  to: string;
  kind: TraceEdgeKind;
  waitMs: number;
  /** SVG path from the right side of `from` to the left side of `to`. */
  path: string;
  /** "Chờ 3 phút 12 giây" when the wait is longer than 5 seconds, else null. */
  label: string | null;
  labelX: number;
  labelY: number;
}

export interface TraceLayout {
  width: number;
  height: number;
  nodes: Record<string, TraceRect>;
  lanes: TraceLaneBand[];
  edges: TraceEdgeShape[];
  /** x of the left side of each column. */
  columnX: number[];
}

/** The words on an arrow that waited. Null when the wait is too short to be worth a number. */
export function edgeWaitLabel(waitMs: number): string | null {
  return waitMs > TRACE_WAIT_LABEL_MIN_MS ? `Chờ ${formatDuration(waitMs)}` : null;
}

function edgePath(from: TraceRect, to: TraceRect, columnsBetween: number): string {
  const x1 = from.x + from.w;
  const y1 = from.y + from.h / 2;
  const x2 = to.x;
  const y2 = to.y + to.h / 2;
  if (y1 === y2 && columnsBetween <= 1) return `M ${x1} ${y1} L ${x2} ${y2}`;
  if (y1 === y2) {
    // Same row, columns apart: arc over the cards in between instead of running through them.
    const lift = 64;
    return `M ${x1} ${y1} C ${x1 + 40} ${y1 - lift}, ${x2 - 40} ${y2 - lift}, ${x2} ${y2}`;
  }
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

export function layoutTrace(model: TraceModel): TraceLayout {
  const byId = new Map<string, TraceNode>(model.nodes.map((n) => [n.id, n]));

  // Columns: an arrow that carries a waiting time widens the gap in front of the column it leads into.
  const widened = new Set<number>();
  for (const edge of model.edges) {
    const target = byId.get(edge.to);
    if (target && edgeWaitLabel(edge.waitMs) !== null) widened.add(target.column);
  }
  const columnX: number[] = [];
  for (let c = 0; c < model.columns; c++) {
    columnX.push(c === 0 ? TRACE_PAD_X : columnX[c - 1] + TRACE_NODE_W + (widened.has(c) ? TRACE_GAP_X_LABELLED : TRACE_GAP_X));
  }

  // Lanes: as tall as the deepest stack of cards they hold.
  const rowsOfLane = model.lanes.map((_, lane) =>
    model.nodes.reduce((rows, n) => (n.lane === lane ? Math.max(rows, n.row + 1) : rows), 1),
  );
  const laneTop: number[] = [];
  const lanes: TraceLaneBand[] = [];
  let y = TRACE_PAD_TOP;
  model.lanes.forEach((actor, lane) => {
    const rows = rowsOfLane[lane];
    const height = TRACE_LANE_PAD_Y * 2 + rows * TRACE_NODE_H + (rows - 1) * TRACE_GAP_Y;
    laneTop.push(y);
    lanes.push({ actor, label: TRACE_LANE_LABELS[actor], y, height });
    y += height;
  });

  const nodes: Record<string, TraceRect> = {};
  for (const node of model.nodes) {
    nodes[node.id] = {
      x: columnX[node.column] ?? TRACE_PAD_X,
      y: (laneTop[node.lane] ?? TRACE_PAD_TOP) + TRACE_LANE_PAD_Y + node.row * (TRACE_NODE_H + TRACE_GAP_Y),
      w: TRACE_NODE_W,
      h: TRACE_NODE_H,
    };
  }

  const edges: TraceEdgeShape[] = [];
  for (const edge of model.edges as readonly TraceEdge[]) {
    const from = nodes[edge.from];
    const to = nodes[edge.to];
    const source = byId.get(edge.from);
    const target = byId.get(edge.to);
    if (!from || !to || !source || !target) continue;
    const columnsBetween = target.column - source.column;
    const label = edgeWaitLabel(edge.waitMs);
    const gapBefore = to.x - (columnX[target.column - 1] ?? to.x - TRACE_GAP_X) - TRACE_NODE_W;
    const adjacent = columnsBetween <= 1;
    edges.push({
      from: edge.from,
      to: edge.to,
      kind: edge.kind,
      waitMs: edge.waitMs,
      path: edgePath(from, to, columnsBetween),
      label,
      labelX: to.x - gapBefore / 2,
      labelY: adjacent ? (from.y + to.y + from.h) / 2 : to.y + to.h / 2,
    });
  }

  const lastColumnX = columnX[columnX.length - 1] ?? TRACE_PAD_X;
  return {
    width: model.columns === 0 ? TRACE_PAD_X * 2 : lastColumnX + TRACE_NODE_W + TRACE_PAD_X,
    height: y + TRACE_PAD_BOTTOM,
    nodes,
    lanes,
    edges,
    columnX,
  };
}
