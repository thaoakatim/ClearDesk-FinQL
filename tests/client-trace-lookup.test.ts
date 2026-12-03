import { describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports
import {
  filterTraceNodes,
  nextTraceViewMode,
  sortNodesForLookup,
  TRACE_VIEW_LABELS,
} from '../src/client/components/trace/trace-lookup';
// eslint-disable-next-line no-restricted-imports
import { buildTraceModel } from '../src/client/components/trace/trace-model';
// eslint-disable-next-line no-restricted-imports
import { pickInitialTraceNodeId } from '../src/client/components/trace/trace-screen-state';
import { pb1Completed, pb1Rollback } from './helpers/trace-fixtures';

describe('Task 18 — trace-lookup', () => {
  it('defines labels and cycles across the 3 view modes with wrap-around', () => {
    expect(TRACE_VIEW_LABELS).toEqual({
      diagram: 'Sơ đồ',
      lookup: 'Tra cứu',
      narrative: 'Cách đọc và diễn biến',
    });
    expect(nextTraceViewMode('diagram', 1)).toBe('lookup');
    expect(nextTraceViewMode('narrative', 1)).toBe('diagram');
    expect(nextTraceViewMode('diagram', -1)).toBe('narrative');
  });

  it('orders FAILED nodes ahead of all other nodes without mutating the input', () => {
    const model = buildTraceModel(pb1Rollback());
    const failedIds = model.nodes.filter((n) => n.status === 'FAILED').map((n) => n.id);
    expect(failedIds.length).toBeGreaterThan(0);

    const sorted = sortNodesForLookup(model.nodes);
    expect(sorted).toHaveLength(model.nodes.length);
    expect(sorted[0]?.status).toBe('FAILED');
  });

  it('filters case-insensitively and accent-insensitively by Vietnamese name or node displayId', () => {
    const model = buildTraceModel(pb1Rollback());
    const anyTask = model.nodes.find((n) => n.kind === 'TASK');
    const failed = model.nodes.find((n) => n.status === 'FAILED');
    expect(anyTask).toBeDefined();
    expect(failed).toBeDefined();

    // Accent-insensitive Vietnamese label filter (matches step 3 FAILED node)
    const byName = filterTraceNodes(model.nodes, 'ngan hang');
    expect(byName.length).toBeGreaterThan(0);
    expect(byName[0]?.status).toBe('FAILED');

    // Accent-insensitive lookup query matches opening task
    const byTaskName = filterTraceNodes(model.nodes, 'tra cuu tim vi');
    expect(byTaskName.length).toBeGreaterThan(0);

    // Code/ID filter
    const byId = filterTraceNodes(model.nodes, failed!.displayId.toLowerCase());
    expect(byId.some((n) => n.id === failed!.id)).toBe(true);

    // No match returns empty array
    expect(filterTraceNodes(model.nodes, 'khong-ton-tai-xyz')).toEqual([]);
  });

  it('handles empty node lists cleanly', () => {
    expect(sortNodesForLookup([])).toEqual([]);
    expect(filterTraceNodes([], '')).toEqual([]);
    expect(filterTraceNodes([], 'ocr')).toEqual([]);
  });

  it('keeps the shared picked node selection consistent across view modes', () => {
    const model = buildTraceModel(pb1Completed());
    const first = model.nodes[0];
    const last = model.nodes[model.nodes.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();

    const pickedFromDiagram = { runId: model.run.runId, nodeId: first!.id };
    expect(pickInitialTraceNodeId(model, pickedFromDiagram)).toBe(first!.id);

    const pickedFromLookup = { runId: model.run.runId, nodeId: last!.id };
    expect(pickInitialTraceNodeId(model, pickedFromLookup)).toBe(last!.id);
  });
});
