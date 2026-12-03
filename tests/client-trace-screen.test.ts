import { describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports
import {
  formatTraceTicketOption,
  nextTraceScreenTab,
  pickInitialTraceNodeId,
  selectableTraceTickets,
  traceScreenTabLabels,
} from '../src/client/components/trace/trace-screen-state';
// eslint-disable-next-line no-restricted-imports
import { buildTraceModel } from '../src/client/components/trace/trace-model';
import { pb1Completed, pb1Rollback } from './helpers/trace-fixtures';

describe('Task 17 — trace-screen-state', () => {
  it('builds tab labels with dynamic Task and Audit counts', () => {
    expect(traceScreenTabLabels(4, 11)).toEqual({
      trace: 'Sơ đồ truy vết',
      tasks: 'Tasks (4)',
      audit: 'Audit log (11)',
    });
  });

  it('cycles vertical/horizontal tabs cleanly with wrap-around', () => {
    expect(nextTraceScreenTab('trace', 1)).toBe('tasks');
    expect(nextTraceScreenTab('audit', 1)).toBe('trace');
    expect(nextTraceScreenTab('trace', -1)).toBe('audit');
  });

  it('picks node in order: user picked node -> first FAILED node -> currentNodeId', () => {
    const failedModel = buildTraceModel(pb1Rollback());
    const failedNode = failedModel.nodes.find((n) => n.status === 'FAILED');
    const otherNode = failedModel.nodes.find((n) => n.id !== failedNode?.id);
    expect(failedNode).toBeDefined();
    expect(otherNode).toBeDefined();

    // User-picked node on same run wins
    expect(pickInitialTraceNodeId(failedModel, { runId: failedModel.run.runId, nodeId: otherNode!.id })).toBe(
      otherNode!.id,
    );
    // Picked node on different run is ignored -> falls back to FAILED node
    expect(pickInitialTraceNodeId(failedModel, { runId: 'OTHER-RUN', nodeId: otherNode!.id })).toBe(failedNode!.id);
    // Clean run without failed node falls back to currentNodeId
    const okModel = buildTraceModel(pb1Completed());
    expect(pickInitialTraceNodeId(okModel, null)).toBe(okModel.currentNodeId);
  });

  it('filters tickets with a run and formats option label without banned words', () => {
    const detail = pb1Completed();
    const list = selectableTraceTickets([
      { ...detail.ticket, latest_run_id: detail.run.run_id },
      { ...detail.ticket, ticket_id: 'TCK-NORUN', latest_run_id: null },
    ]);
    expect(list).toHaveLength(1);
    expect(formatTraceTicketOption(list[0])).toContain('Hợp nhất ví');
  });
});
