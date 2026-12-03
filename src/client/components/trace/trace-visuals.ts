import {
  Circle,
  CircleCheck,
  CircleMinus,
  CircleX,
  Hourglass,
  Link2,
  LoaderCircle,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import type { TraceEdgeKind, TraceNode, TraceStatus } from './trace-types';

/**
 * How the cards and arrows of the trace diagram are painted. Class names are written out in full so the style sheet
 * keeps them. Colours are the semantic sets of the design system: green done, blue running, amber waiting or undone,
 * red failed, grey not run, pink for another ticket.
 */

export interface NodeVisual {
  /** SVG `fill` class of the card. */
  fill: string;
  /** SVG `stroke` class of the card border. */
  stroke: string;
  strokeWidth: number;
  /** `stroke-dasharray` of the border; undefined is a solid line. */
  dash?: string;
  /** Text colour of the line that says how long it took or waited. */
  spanText: string;
  Icon: LucideIcon;
  iconClass: string;
  spin?: boolean;
}

const BY_STATUS: Readonly<Record<TraceStatus, NodeVisual>> = {
  DONE: {
    fill: 'fill-surface',
    stroke: 'stroke-success-solid',
    strokeWidth: 1.5,
    spanText: 'text-success-text',
    Icon: CircleCheck,
    iconClass: 'text-success-solid',
  },
  RUNNING: {
    fill: 'fill-info-bg',
    stroke: 'stroke-info-solid',
    strokeWidth: 1.75,
    spanText: 'text-info-text',
    Icon: LoaderCircle,
    iconClass: 'text-info-solid',
    spin: true,
  },
  WAITING: {
    fill: 'fill-warning-bg',
    stroke: 'stroke-warning-solid',
    strokeWidth: 1.75,
    spanText: 'text-warning-text',
    Icon: Hourglass,
    iconClass: 'text-warning-solid',
  },
  FAILED: {
    fill: 'fill-danger-bg',
    stroke: 'stroke-danger-solid',
    strokeWidth: 2,
    spanText: 'text-danger-text',
    Icon: CircleX,
    iconClass: 'text-danger-solid',
  },
  ROLLED_BACK: {
    fill: 'fill-surface',
    stroke: 'stroke-warning-solid',
    strokeWidth: 1.5,
    dash: '5 3',
    spanText: 'text-warning-text',
    Icon: Undo2,
    iconClass: 'text-warning-solid',
  },
  SKIPPED: {
    fill: 'fill-subtle',
    stroke: 'stroke-line-strong',
    strokeWidth: 1.5,
    dash: '4 3',
    spanText: 'text-ink-muted',
    Icon: CircleMinus,
    iconClass: 'text-ink-disabled',
  },
  PENDING: {
    fill: 'fill-subtle',
    stroke: 'stroke-line-strong',
    strokeWidth: 1.5,
    dash: '4 3',
    spanText: 'text-ink-muted',
    Icon: Circle,
    iconClass: 'text-ink-disabled',
  },
};

/** The undo of a step: amber like a step that was undone, but a solid card, because the undo itself happened. */
const UNDO_DONE: NodeVisual = {
  fill: 'fill-warning-bg',
  stroke: 'stroke-warning-solid',
  strokeWidth: 1.5,
  spanText: 'text-warning-text',
  Icon: Undo2,
  iconClass: 'text-warning-solid',
};

/** A link to another ticket: pink, with a link icon whatever the other ticket's state is. */
const LINK: NodeVisual = {
  fill: 'fill-momo-pink-minus2',
  stroke: 'stroke-momo-pink-plus1',
  strokeWidth: 1.5,
  spanText: 'text-momo-pink-plus2',
  Icon: Link2,
  iconClass: 'text-momo-pink-plus2',
};

export function nodeVisual(node: TraceNode): NodeVisual {
  if (node.kind === 'PARENT_RUN' || node.kind === 'CHILD_RUN') return LINK;
  if (node.kind === 'ROLLBACK' && node.status === 'DONE') return UNDO_DONE;
  return BY_STATUS[node.status];
}

/* ------------------------------------------------------------------ arrows */

export interface EdgeVisual {
  stroke: string;
  /** Fill of the arrowhead, a class of the same colour as the line. */
  head: string;
  width: number;
  dash?: string;
}

const EDGE_BY_KIND: Readonly<Record<TraceEdgeKind, EdgeVisual>> = {
  SEQUENCE: { stroke: 'stroke-ink-muted', head: 'fill-ink-muted', width: 1.5 },
  DEPENDS: { stroke: 'stroke-ink-secondary', head: 'fill-ink-secondary', width: 1.75 },
  DECISION: { stroke: 'stroke-momo-pink-plus2', head: 'fill-momo-pink-plus2', width: 1.75 },
  ESCALATION: { stroke: 'stroke-danger-solid', head: 'fill-danger-solid', width: 1.75, dash: '6 4' },
  COMPENSATE: { stroke: 'stroke-warning-solid', head: 'fill-warning-solid', width: 1.75, dash: '5 4' },
};

/** An arrow into a card that has not run is drawn faint and dashed: it shows what comes next, not what happened. */
const EDGE_FUTURE: EdgeVisual = { stroke: 'stroke-line-strong', head: 'fill-line-strong', width: 1.5, dash: '3 3' };

export function edgeVisual(kind: TraceEdgeKind, targetStatus: TraceStatus): EdgeVisual {
  return targetStatus === 'PENDING' || targetStatus === 'SKIPPED' ? EDGE_FUTURE : EDGE_BY_KIND[kind];
}

/** The kinds of arrow, each with the visual of a card that did run, for the legend. */
export const EDGE_LEGEND: ReadonlyArray<{ kind: TraceEdgeKind; label: string }> = [
  { kind: 'SEQUENCE', label: 'Việc tiếp theo' },
  { kind: 'DEPENDS', label: 'Cần kết quả của việc trước' },
  { kind: 'DECISION', label: 'Qua quyết định của nhân viên' },
  { kind: 'ESCALATION', label: 'Chuyển cấp sang ticket khác' },
  { kind: 'COMPENSATE', label: 'Hệ thống hoàn lại' },
];

export function visualOfEdgeKind(kind: TraceEdgeKind): EdgeVisual {
  return EDGE_BY_KIND[kind];
}

/** The statuses shown in the legend, in the order a person meets them. */
export const STATUS_LEGEND: ReadonlyArray<TraceStatus> = ['DONE', 'RUNNING', 'WAITING', 'FAILED', 'ROLLED_BACK', 'PENDING'];

export function visualOfStatus(status: TraceStatus): NodeVisual {
  return BY_STATUS[status];
}
