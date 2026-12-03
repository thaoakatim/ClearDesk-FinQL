import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DecisionBrief, PlaybookType, Ticket } from '../src/shared/types';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts):
// relative imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  briefDockMode,
  briefDockReducer,
  buildBriefContent,
  initialBriefDock,
  type BriefDockEvent,
  type BriefDockState,
} from '../src/client/components/wizard/brief-dock-state';
// eslint-disable-next-line no-restricted-imports
import { PLAYBOOK_NAMES, PLAYBOOK_ROLE_LINE, TICKET_SUMMARY_LABEL } from '../src/client/lib/copy/terms';

const PB1: PlaybookType = 'PLAYBOOK_1_CONSOLIDATION';
const PB3: PlaybookType = 'PLAYBOOK_3_SCAM_FREEZE';

function run(events: readonly BriefDockEvent[], from: BriefDockState = initialBriefDock()): BriefDockState {
  return events.reduce(briefDockReducer, from);
}

const changed = (runId: string | null): BriefDockEvent => ({ type: 'RUN_CHANGED', runId });
const MINIMIZE: BriefDockEvent = { type: 'MINIMIZE' };
const EXPAND: BriefDockEvent = { type: 'EXPAND' };

describe('"Tóm tắt ticket" box state', () => {
  it('shows nothing before the wizard has a run', () => {
    expect(briefDockMode(initialBriefDock())).toBe('hidden');
  });

  it('opens by itself when the wizard gets a run', () => {
    const state = run([changed('RUN-1')]);
    expect(state).toEqual({ runId: 'RUN-1', open: true });
    expect(briefDockMode(state)).toBe('open');
  });

  it('folds into the corner card on "Thu nhỏ" and opens again on a click on the card', () => {
    const folded = run([changed('RUN-1'), MINIMIZE]);
    expect(briefDockMode(folded)).toBe('minimized');
    expect(briefDockMode(run([EXPAND], folded))).toBe('open');
  });

  it('keeps the choice of the user while the run stays the same', () => {
    const folded = run([changed('RUN-1'), MINIMIZE]);
    // The wizard syncs the same run again on every render: the very same object comes back.
    expect(briefDockReducer(folded, changed('RUN-1'))).toBe(folded);
    expect(briefDockMode(briefDockReducer(folded, changed('RUN-1')))).toBe('minimized');
  });

  it('opens again for another run, even for the ticket of another run after the user folded the box', () => {
    const folded = run([changed('RUN-1'), MINIMIZE]);
    const next = briefDockReducer(folded, changed('RUN-2'));
    expect(next).toEqual({ runId: 'RUN-2', open: true });
    expect(briefDockMode(next)).toBe('open');
  });

  it('hides when the wizard has no run, ignores the buttons then, and opens again for a run that comes back', () => {
    const hidden = run([changed('RUN-1'), changed(null)]);
    expect(briefDockMode(hidden)).toBe('hidden');
    expect(briefDockReducer(hidden, MINIMIZE)).toBe(hidden);
    expect(briefDockReducer(hidden, EXPAND)).toBe(hidden);
    expect(briefDockMode(run([changed('RUN-1')], hidden))).toBe('open');
  });

  it('returns the same object when a button changes nothing', () => {
    const open = run([changed('RUN-1')]);
    expect(briefDockReducer(open, EXPAND)).toBe(open);
    const folded = run([MINIMIZE], open);
    expect(briefDockReducer(folded, MINIMIZE)).toBe(folded);
    expect(briefDockReducer(initialBriefDock(), changed(null))).toEqual(initialBriefDock());
  });

  it('property: hidden exactly when the last synced run is null, and a different run always opens the box', () => {
    const runIds = fc.constantFrom<string | null>('RUN-1', 'RUN-2', 'RUN-3', null);
    const events = fc.array(
      fc.oneof(
        fc.constantFrom<BriefDockEvent>(MINIMIZE, EXPAND),
        runIds.map((runId): BriefDockEvent => changed(runId)),
      ),
      { maxLength: 40 },
    );
    fc.assert(
      fc.property(events, (sequence) => {
        let state = initialBriefDock();
        for (const event of sequence) {
          const before = state;
          state = briefDockReducer(state, event);
          if (event.type === 'RUN_CHANGED') {
            expect(state.runId).toBe(event.runId);
            if (event.runId !== null && event.runId !== before.runId) expect(briefDockMode(state)).toBe('open');
          } else {
            expect(state.runId).toBe(before.runId);
          }
          expect(briefDockMode(state) === 'hidden').toBe(state.runId === null);
        }
      }),
    );
  });
});

function makeBrief(over: Partial<DecisionBrief> = {}): DecisionBrief {
  return {
    summary: 'Cụm 2 ví cùng một chủ, đủ điều kiện hợp nhất.',
    keyFindings: [],
    recommendedAction: 'Duyệt hợp nhất',
    citedTaskIds: [],
    aiMode: 'fallback',
    ...over,
  };
}

function makeTicket(over: Partial<Ticket> = {}): Ticket {
  return {
    ticket_id: 'TKT-1',
    session_id: 'S1',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    playbook_type: PB1,
    status: 'WAITING_HUMAN',
    subject_ref_id: 'CIF-1',
    title: 'Trùng danh tính hai ví',
    description: 'Ví A trùng chủ với ví B.',
    decision_brief_json: null,
    created_at: '2026-11-20T00:00:00.000Z',
    ...over,
  };
}

describe('"Tóm tắt ticket" box content', () => {
  it('names the workflow and says what it does, from the plain-Vietnamese tables', () => {
    const content = buildBriefContent(makeTicket(), PB1);
    expect(content.playbookName).toBe('Hợp nhất ví');
    expect(content.roleLine).toBe('Gộp hai ví cùng một chủ rồi cho khách xác thực số điện thoại mới.');
  });

  it('describes the workflow the wizard is on, not the one the ticket was created for', () => {
    const content = buildBriefContent(makeTicket({ playbook_type: PB1 }), PB3);
    expect(content.playbookName).toBe(PLAYBOOK_NAMES[PB3]);
    expect(content.roleLine).toBe(PLAYBOOK_ROLE_LINE[PB3]);
  });

  it('shows where the ticket stands in plain words', () => {
    expect(buildBriefContent(makeTicket({ status: 'WAITING_HUMAN' }), PB1)).toMatchObject({
      statusLabel: 'Chờ duyệt',
      statusTone: 'warning',
    });
    expect(buildBriefContent(makeTicket({ status: 'RESOLVED' }), PB1)).toMatchObject({
      statusLabel: 'Đã xử lý',
      statusTone: 'success',
    });
  });

  it('keeps a long description whole (the box scrolls) and trims the edges', () => {
    const long = `${'Khách báo mất tiền qua nhiều ví. '.repeat(120)}Hết.`;
    const content = buildBriefContent(makeTicket({ title: '  Báo mất tiền  ', description: `\n ${long} \n` }), PB3);
    expect(content.title).toBe('Báo mất tiền');
    expect(content.description).toBe(long);
    expect(content.description.length).toBeGreaterThan(3000);
  });

  it('shows the AI summary with the mode that wrote it, once the decision brief exists', () => {
    expect(buildBriefContent(makeTicket(), PB1).aiSummary).toBeNull();
    const withBrief = makeTicket({ decision_brief_json: makeBrief({ summary: '  Hai ví cùng một chủ.  ', aiMode: 'bedrock' }) });
    expect(buildBriefContent(withBrief, PB1).aiSummary).toEqual({ text: 'Hai ví cùng một chủ.', aiMode: 'bedrock' });
  });

  it('leaves the AI section out when the summary is blank', () => {
    const blank = makeTicket({ decision_brief_json: makeBrief({ summary: '   ' }) });
    expect(buildBriefContent(blank, PB1).aiSummary).toBeNull();
  });

  it('does not throw on a ticket row that lacks text fields', () => {
    const partial = makeTicket({ description: undefined as unknown as string, title: null as unknown as string });
    expect(buildBriefContent(partial, PB1)).toMatchObject({ title: '', description: '', aiSummary: null });
  });
});

describe('"Tóm tắt ticket" copy', () => {
  it('has one plain sentence for each workflow', () => {
    expect(PLAYBOOK_ROLE_LINE).toEqual({
      PLAYBOOK_1_CONSOLIDATION: 'Gộp hai ví cùng một chủ rồi cho khách xác thực số điện thoại mới.',
      PLAYBOOK_2_RECONCILE: 'Đối chiếu giao dịch với sổ cái, ví, NAPAS và cửa hàng để tìm bill giả hoặc tiền kẹt.',
      PLAYBOOK_3_SCAM_FREEZE: 'Truy vết dòng tiền và chặn các ví nhận tiền lừa đảo.',
      PLAYBOOK_4_ESTATE: 'Tạm khóa ví của người đã mất, thẩm định văn bản thừa kế rồi chi trả cho người thừa kế.',
    });
  });

  it('names the box and the corner card "Tóm tắt ticket"', () => {
    expect(TICKET_SUMMARY_LABEL).toBe('Tóm tắt ticket');
  });
});
