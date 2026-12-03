// Relative on purpose: tests load this module under tsconfig.server.json, which has no `@client/*` path.
import { foldText } from '../hub/hub-logic';
import type { TraceNode } from './trace-types';

export type TraceViewMode = 'diagram' | 'lookup' | 'narrative';

export const TRACE_VIEW_ORDER: readonly TraceViewMode[] = ['diagram', 'lookup', 'narrative'];

export const TRACE_VIEW_LABELS: Readonly<Record<TraceViewMode, string>> = {
  diagram: 'Sơ đồ',
  lookup: 'Tra cứu',
  narrative: 'Cách đọc và diễn biến',
};

/** Cycles left or right across the 3 trace view modes with wrap-around. */
export function nextTraceViewMode(current: TraceViewMode, step: 1 | -1): TraceViewMode {
  const index = TRACE_VIEW_ORDER.indexOf(current);
  const start = index === -1 ? 0 : index;
  return TRACE_VIEW_ORDER[(start + step + TRACE_VIEW_ORDER.length) % TRACE_VIEW_ORDER.length];
}

/**
 * Orders diagram nodes for the lookup list: nodes that encountered errors (`FAILED`) come first so ops can inspect
 * problems immediately, followed by the remaining nodes in their diagram order (column, lane, row).
 */
export function sortNodesForLookup(nodes: readonly TraceNode[]): TraceNode[] {
  return [...nodes].sort((a, b) => {
    const aFailed = a.status === 'FAILED' ? 0 : 1;
    const bFailed = b.status === 'FAILED' ? 0 : 1;
    if (aFailed !== bFailed) return aFailed - bFailed;
    if (a.column !== b.column) return a.column - b.column;
    if (a.lane !== b.lane) return a.lane - b.lane;
    return a.row - b.row;
  });
}

/**
 * Accent-insensitive filter matching every whitespace-separated token in `query` against either the plain-Vietnamese
 * label (`node.label`) or the lookup code (`node.displayId`), keeping failed nodes first.
 */
export function filterTraceNodes(nodes: readonly TraceNode[], query: string): TraceNode[] {
  const ordered = sortNodesForLookup(nodes);
  const tokens = foldText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return ordered;
  return ordered.filter((node) => {
    const haystack = foldText(`${node.label} ${node.displayId}`);
    return tokens.every((token) => haystack.includes(token));
  });
}
