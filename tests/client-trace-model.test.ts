import { describe, expect, it } from 'vitest';
import type { ChildRunSummary, RunDetailResponse, TaskType, VisionResult } from '@shared/types';
import { buildSagaPlan, type SagaPlanId } from '@server/engine/saga-orchestrator';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts): relative
// imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import { buildTraceModel, traceElapsedMs, type TraceModel, type TraceNode } from '../src/client/components/trace/trace-model';
// eslint-disable-next-line no-restricted-imports
import {
  TRACE_GAP_X,
  TRACE_GAP_X_LABELLED,
  TRACE_NODE_H,
  TRACE_NODE_W,
  edgeWaitLabel,
  layoutTrace,
} from '../src/client/components/trace/trace-layout';
// eslint-disable-next-line no-restricted-imports
import { isKnownSagaStepShortLabel, sagaStepShortLabel } from '../src/client/lib/copy/saga-labels';
// eslint-disable-next-line no-restricted-imports
import { FINQL_VERB_LABELS, TASK_TYPE_LABELS, finqlVerbOf, taskTypeLabel } from '../src/client/lib/copy/task-labels';
import {
  PB1_SIGNED,
  PB1_STEP4_END,
  RUN_ID,
  T0,
  at,
  lookup,
  makeApproval,
  makeDetail,
  makeHandoff,
  makeStep,
  makeTask,
  pb1Completed,
  pb1Opening,
  pb1Rollback,
  pb1Steps,
  pb1WaitingForCustomer,
  synthesis,
} from './helpers/trace-fixtures';

/**
 * The trace of a ticket (plan 05, task 4): cards, arrows, columns and rows, the card that is "Đang ở đây", and the
 * geometry. Times in the fixtures are offsets from T0; `now` is always passed so nothing depends on the clock.
 */

const NOW_WAITING = T0 + PB1_STEP4_END + 125_000;

function node(model: TraceModel, id: string): TraceNode {
  const found = model.nodes.find((n) => n.id === id);
  if (!found) throw new Error(`no card ${id}; cards: ${model.nodes.map((n) => n.id).join(', ')}`);
  return found;
}

function hasEdge(model: TraceModel, from: string, to: string, kind?: string): boolean {
  return model.edges.some((e) => e.from === from && e.to === to && (kind === undefined || e.kind === kind));
}

/** True when the arrows form no loop (a topological order exists). */
function isAcyclic(model: TraceModel): boolean {
  const incoming = new Map(model.nodes.map((n) => [n.id, 0]));
  for (const e of model.edges) incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  const ready = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
  let seen = 0;
  while (ready.length > 0) {
    const id = ready.pop() as string;
    seen += 1;
    for (const e of model.edges.filter((x) => x.from === id)) {
      const left = (incoming.get(e.to) ?? 1) - 1;
      incoming.set(e.to, left);
      if (left === 0) ready.push(e.to);
    }
  }
  return seen === model.nodes.length;
}

/** Every card but the ones nothing came before has an arrow in, and every arrow points to a later column. */
function expectWellFormed(model: TraceModel): void {
  expect(isAcyclic(model)).toBe(true);
  const ids = new Set(model.nodes.map((n) => n.id));
  expect(ids.size).toBe(model.nodes.length);
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  for (const e of model.edges) {
    expect(ids.has(e.from) && ids.has(e.to)).toBe(true);
    expect(byId.get(e.to)!.column).toBeGreaterThan(byId.get(e.from)!.column);
    expect(e.waitMs).toBeGreaterThanOrEqual(0);
  }
  expect(model.nodes.filter((n) => n.isCurrent).length).toBe(model.currentNodeId === null ? 0 : 1);
}

describe('trace of a consolidation waiting for the customer', () => {
  const model = buildTraceModel(pb1WaitingForCustomer(), { now: NOW_WAITING });

  it('has one card per job, step, decision and wait, in the order they happened (a step not started is one card)', () => {
    expect(model.nodes.map((n) => n.label)).toEqual([
      'Tra cứu: tìm ví cùng một chủ',
      'AI soạn tóm tắt',
      'HTKH tuyến dưới ký duyệt',
      'Bước 1: Khóa ví cũ',
      'Bước 2: Chuyển số dư sang ví mới',
      'Bước 3: Hủy liên kết ngân hàng ví cũ',
      'Bước 4: Chuẩn bị ví mới và liên kết',
      'Khách xác thực SĐT mới',
      'Bước 5 đến 7',
    ]);
    expect(model.nodes.map((n) => n.kind)).toEqual([
      'TASK',
      'TASK',
      'HUMAN_DECISION',
      'SAGA_STEP',
      'SAGA_STEP',
      'SAGA_STEP',
      'SAGA_STEP',
      'WAIT_CUSTOMER',
      'SAGA_STEP',
    ]);
    expectWellFormed(model);
  });

  it('links the cards by the strongest evidence: the database column, the step order, the decision, the wait', () => {
    expect(model.edges.map((e) => `${e.from} > ${e.to} ${e.kind}`)).toEqual(
      expect.arrayContaining([
        'task:TSK-A0000001 > task:TSK-A0000002 DEPENDS',
        'task:TSK-A0000002 > approval:APR-T0000001 DECISION',
        'approval:APR-T0000001 > step:STP-01RUN-T1 DECISION',
        'step:STP-01RUN-T1 > step:STP-02RUN-T1 SEQUENCE',
        'step:STP-02RUN-T1 > step:STP-03RUN-T1 SEQUENCE',
        'step:STP-03RUN-T1 > step:STP-04RUN-T1 SEQUENCE',
        'step:STP-04RUN-T1 > handoff:HND-T1 SEQUENCE',
        'handoff:HND-T1 > steps:STP-05RUN-T1 SEQUENCE',
      ]),
    );
    expect(model.edges).toHaveLength(8);
    // The customer wait sits between step 4 (which hands over the link) and step 5: no arrow skips it.
    expect(hasEdge(model, 'step:STP-04RUN-T1', 'steps:STP-05RUN-T1')).toBe(false);
  });

  it('puts the cards in columns that follow the arrows and in one row per actor (Hệ thống, AI, Nhân viên, Khách)', () => {
    expect(model.lanes).toEqual(['SYSTEM', 'AI', 'STAFF', 'CUSTOMER']);
    expect(model.columns).toBe(9);
    expect(model.nodes.map((n) => n.column)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(node(model, 'task:TSK-A0000001').lane).toBe(0);
    expect(node(model, 'task:TSK-A0000002').lane).toBe(1);
    expect(node(model, 'approval:APR-T0000001').lane).toBe(2);
    expect(node(model, 'handoff:HND-T1').lane).toBe(3);
    expect(node(model, 'step:STP-03RUN-T1').lane).toBe(0);
  });

  it('measures how long each job ran and how long the people were waited for', () => {
    expect(node(model, 'task:TSK-A0000001')).toMatchObject({ durationMs: 800, status: 'DONE', waitedMs: null });
    expect(node(model, 'task:TSK-A0000002')).toMatchObject({ durationMs: 2100, status: 'DONE' });
    // The decision is instant; the staff were waited for from the end of the AI text to the signature: 3 min 12 s.
    expect(node(model, 'approval:APR-T0000001')).toMatchObject({ durationMs: 0, waitedMs: 192_000, status: 'DONE' });
    expect(node(model, 'step:STP-03RUN-T1')).toMatchObject({ durationMs: 400 });
    // The customer has waited from the end of step 4 until `now`: 2 min 5 s.
    expect(node(model, 'handoff:HND-T1')).toMatchObject({ status: 'WAITING', waitedMs: 125_000, durationMs: null });
  });

  it('gives each arrow the time between the end of one card and the start of the next', () => {
    const wait = (from: string, to: string) => model.edges.find((e) => e.from === from && e.to === to)?.waitMs;
    expect(wait('task:TSK-A0000002', 'approval:APR-T0000001')).toBe(192_000);
    expect(wait('approval:APR-T0000001', 'step:STP-01RUN-T1')).toBe(90);
    expect(wait('step:STP-01RUN-T1', 'step:STP-02RUN-T1')).toBe(0);
    expect(edgeWaitLabel(192_000)).toBe('Chờ 3 phút 12 giây');
    expect(edgeWaitLabel(5_000)).toBeNull();
    expect(edgeWaitLabel(5_001)).toBe('Chờ 5 giây');
  });

  it('marks exactly one card as "Đang ở đây": the one the ticket waits for', () => {
    expect(model.currentNodeId).toBe('handoff:HND-T1');
    expect(model.nodes.filter((n) => n.isCurrent).map((n) => n.id)).toEqual(['handoff:HND-T1']);
    expect(model.finished).toBe(false);
  });

  it('shows the steps that have not started as one card that waits its turn', () => {
    const group = node(model, 'steps:STP-05RUN-T1');
    expect(group).toMatchObject({ status: 'PENDING', startedAt: null, durationMs: null });
    expect(group.meta.stepIndexes).toEqual([5, 6, 7]);
  });

  it('says when the trace began and how long it has run', () => {
    expect(model.startedAt).toBe(at(0));
    expect(traceElapsedMs(model)).toBe(PB1_STEP4_END + 125_000);
  });
});

describe('trace of a finished consolidation', () => {
  const model = buildTraceModel(pb1Completed(), { now: T0 + 999_999 });

  it('draws steps 5 to 7 after the customer wait, which is now done and says how long the customer took', () => {
    expect(model.nodes.find((n) => n.status === 'PENDING')).toBeUndefined();
    expect(node(model, 'handoff:HND-T1')).toMatchObject({ status: 'DONE', waitedMs: 180_000 });
    expect(hasEdge(model, 'handoff:HND-T1', 'step:STP-05RUN-T1', 'SEQUENCE')).toBe(true);
    expect(hasEdge(model, 'step:STP-05RUN-T1', 'step:STP-06RUN-T1')).toBe(true);
    expect(hasEdge(model, 'step:STP-06RUN-T1', 'step:STP-07RUN-T1')).toBe(true);
    expectWellFormed(model);
  });

  it('ends on the last step and says the ticket is finished', () => {
    expect(model.finished).toBe(true);
    expect(model.currentNodeId).toBe('step:STP-07RUN-T1');
    // The elapsed time stops at the last activity, not at `now`.
    expect(traceElapsedMs(model)).toBe(PB1_STEP4_END + 180_000 + 120);
  });
});

describe('trace of a consolidation that fails at step 3', () => {
  const model = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });

  it('shows the steps that were undone, the step that failed, the undo in reverse order and the steps that never ran', () => {
    expect(node(model, 'step:STP-01RUN-T1')).toMatchObject({ status: 'ROLLED_BACK', endedAt: null, durationMs: null });
    expect(node(model, 'step:STP-02RUN-T1')).toMatchObject({ status: 'ROLLED_BACK' });
    expect(node(model, 'step:STP-03RUN-T1')).toMatchObject({
      status: 'FAILED',
      errorCode: 'ERR_BANK_TOKEN_REVOKE_TIMEOUT',
      durationMs: 100,
    });
    expect(node(model, 'undo:STP-02RUN-T1')).toMatchObject({ kind: 'ROLLBACK', label: 'Hoàn lại bước 2: hoàn số dư về ví cũ', status: 'DONE' });
    expect(node(model, 'undo:STP-01RUN-T1')).toMatchObject({ kind: 'ROLLBACK', label: 'Hoàn lại bước 1: mở khóa lại ví cũ' });
    expect(node(model, 'steps:STP-04RUN-T1')).toMatchObject({ status: 'SKIPPED' });
    expect(node(model, 'steps:STP-04RUN-T1').meta.stepIndexes).toEqual([4, 5, 6, 7]);
  });

  it('draws the undo chain from the step that failed back to the first step, and times each undo', () => {
    expect(hasEdge(model, 'step:STP-03RUN-T1', 'undo:STP-02RUN-T1', 'COMPENSATE')).toBe(true);
    expect(hasEdge(model, 'undo:STP-02RUN-T1', 'undo:STP-01RUN-T1', 'COMPENSATE')).toBe(true);
    expect(hasEdge(model, 'step:STP-03RUN-T1', 'steps:STP-04RUN-T1', 'SEQUENCE')).toBe(true);
    // Each undo starts when the one before it ended; the first starts when the failing step ended.
    expect(node(model, 'undo:STP-02RUN-T1')).toMatchObject({ startedAt: at(195_600), endedAt: at(195_650), durationMs: 50 });
    expect(node(model, 'undo:STP-01RUN-T1')).toMatchObject({ startedAt: at(195_650), endedAt: at(195_700), durationMs: 50 });
    expectWellFormed(model);
  });

  it('puts "Dừng ở đây" on the last undo, and does not wait for a decision the run can no longer take', () => {
    expect(model.finished).toBe(true);
    expect(model.currentNodeId).toBe('undo:STP-01RUN-T1');
    expect(model.nodes.some((n) => n.meta.pendingDecision === true)).toBe(false);
  });
});

describe('trace of a ticket that waits for staff', () => {
  const opening = pb1Opening();

  it('adds the decision nobody has signed as the card the ticket waits on, with the time waited so far', () => {
    const model = buildTraceModel(makeDetail({ tasks: opening, status: 'WAITING_HUMAN' }), { now: T0 + 2910 + 90_000 });
    const pending = node(model, 'pending:decision');
    expect(pending).toMatchObject({
      kind: 'HUMAN_DECISION',
      label: 'Chờ nhân viên ký duyệt',
      status: 'WAITING',
      startedAt: at(2910),
      endedAt: null,
      waitedMs: 90_000,
    });
    expect(model.currentNodeId).toBe('pending:decision');
    expect(hasEdge(model, 'task:TSK-A0000002', 'pending:decision', 'DECISION')).toBe(true);
    expectWellFormed(model);
  });

  it('names Risk Ops Hội sở when only Hội sở may sign (a money-trail freeze) or the ticket was passed up', () => {
    const freeze = buildTraceModel(makeDetail({ playbook: 'PLAYBOOK_3_SCAM_FREEZE', tasks: [lookup('TSK-C1', 0, 500, {}, 'TRACE MONEY_TRAIL FROM "ACC-1" DEPTH 3 HOPS')] }), {
      now: T0 + 10_000,
    });
    expect(node(freeze, 'pending:decision').label).toBe('Chờ Risk Ops Hội sở ký duyệt');

    const passedUp = buildTraceModel(
      makeDetail({ tasks: opening, approvals: [makeApproval('APR-UP', 'ESCALATE_TO_RISK', 20_000)] }),
      { now: T0 + 60_000 },
    );
    expect(node(passedUp, 'approval:APR-UP').label).toBe('Chuyển lên Risk Ops Hội sở');
    expect(node(passedUp, 'pending:decision').label).toBe('Chờ Risk Ops Hội sở ký duyệt');
    expect(hasEdge(passedUp, 'approval:APR-UP', 'pending:decision', 'DECISION')).toBe(true);
  });

  it('waits for no decision while a lookup is still running: the lookup is where the ticket is', () => {
    const running = lookup('TSK-RUN', 0, 0, { status: 'RUNNING', completed_at: null });
    const model = buildTraceModel(makeDetail({ tasks: [running], status: 'WAITING_HUMAN' }), { now: T0 + 4000 });
    expect(model.nodes.map((n) => n.id)).toEqual(['task:TSK-RUN']);
    expect(model.nodes[0]).toMatchObject({ status: 'RUNNING', endedAt: null, durationMs: null, isCurrent: true });
  });
});

describe('trace of a bill check with an OCR reading', () => {
  function ocrResult(over: Partial<VisionResult> = {}): VisionResult {
    return {
      runId: RUN_ID,
      taskId: 'TSK-B0000003',
      target: 'PB2_BILL',
      sampleId: 'fake-bill-edited',
      ocrMode: 'SAMPLE_CANNED',
      requiresManualEntry: false,
      status: 'CONFIRMED',
      aiMode: 'fallback',
      fields: { target: 'PB2_BILL', txnId: 'TXN-1', claimedAmountVnd: 500000 },
      confirmedFields: { target: 'PB2_BILL', txnId: 'TXN-1', claimedAmountVnd: 500000 },
      visualAnomalyScore: 40,
      notes: null,
      sampleCheck: null,
      followUpTaskId: 'TSK-B0000004',
      amountMismatch: null,
      imageSha256: 'x',
      imageBytes: 1,
      createdAt: at(60_000),
      confirmedAt: at(75_000),
      confirmedBy: 'staff-cskh_tier1',
      ...over,
    };
  }

  const reconcile = 'RECONCILE TXN "TXN-1" ACROSS CORE_LEDGER, NAPAS_SWITCH, MERCHANT_ACK';
  const tasks = [
    lookup('TSK-B0000001', 0, 900, {}, reconcile),
    synthesis('TSK-B0000002', 'TSK-B0000001', 910, 3000),
    makeTask({
      task_id: 'TSK-B0000003',
      task_type: 'VISION_FORENSICS',
      status: 'SUCCEEDED',
      created_at: at(60_000),
      started_at: at(60_000),
      completed_at: at(62_500),
      input_payload: { actorId: 'staff-cskh_tier1', source: 'OCR_SAMPLE', target: 'PB2_BILL' },
    }),
    lookup('TSK-B0000004', 75_000, 75_800, {
      created_at: at(75_000),
      started_at: at(75_100),
      input_payload: { actorId: 'staff-cskh_tier1', source: 'OCR_CONFIRMED', visionTaskId: 'TSK-B0000003' },
    }, reconcile),
    synthesis('TSK-B0000005', 'TSK-B0000004', 75_900, 78_000),
  ];
  const detail = makeDetail({
    playbook: 'PLAYBOOK_2_RECONCILE',
    status: 'COMPLETED',
    tasks,
    visionResults: [ocrResult()],
    approvals: [makeApproval('APR-B1', 'APPROVED', 90_000)],
    sagaSteps: [
      makeStep(1, 'SUCCEEDED', 'CONFIRM_FAKE_BILL_NO_CORE_WRITE', { started_at: at(90_100), completed_at: at(90_200) }),
      makeStep(2, 'SUCCEEDED', 'AUDIT_AND_CLOSE_TICKET', { started_at: at(90_200), completed_at: at(90_300) }),
    ],
  });
  const model = buildTraceModel(detail, { now: T0 + 500_000 });

  it('shows the OCR job on the AI row and the staff confirmation on the staff row', () => {
    expect(node(model, 'task:TSK-B0000003')).toMatchObject({ label: 'Đọc ảnh bill bằng OCR', actor: 'AI', durationMs: 2500, status: 'DONE' });
    expect(node(model, 'ocr-confirm:TSK-B0000003')).toMatchObject({
      label: 'Nhân viên xác nhận OCR',
      actor: 'STAFF',
      status: 'DONE',
      startedAt: at(75_000),
      // Waited from the end of the reading (62,5 s) to the confirmation (75 s).
      waitedMs: 12_500,
    });
  });

  it('chains OCR, its confirmation, the lookup it started and the AI text by the explicit links', () => {
    expect(hasEdge(model, 'task:TSK-B0000003', 'ocr-confirm:TSK-B0000003', 'DECISION')).toBe(true);
    expect(hasEdge(model, 'ocr-confirm:TSK-B0000003', 'task:TSK-B0000004', 'DECISION')).toBe(true);
    expect(hasEdge(model, 'task:TSK-B0000004', 'task:TSK-B0000005', 'DEPENDS')).toBe(true);
    expect(hasEdge(model, 'task:TSK-B0000001', 'task:TSK-B0000002', 'DEPENDS')).toBe(true);
    // The reading started after the first AI text ended: order in time links them.
    expect(hasEdge(model, 'task:TSK-B0000002', 'task:TSK-B0000003', 'SEQUENCE')).toBe(true);
    // The signature follows the last AI text, and the first step follows the signature.
    expect(hasEdge(model, 'task:TSK-B0000005', 'approval:APR-B1', 'DECISION')).toBe(true);
    expect(hasEdge(model, 'approval:APR-B1', 'step:STP-01RUN-T1', 'DECISION')).toBe(true);
    expectWellFormed(model);
  });

  it('knows which lookup each card came from: no card is linked twice for the same reason', () => {
    expect(model.edges.filter((e) => e.to === 'task:TSK-B0000004')).toHaveLength(1);
    expect(model.edges.filter((e) => e.to === 'task:TSK-B0000003')).toHaveLength(1);
  });

  it('waits for the staff confirmation (not for a signature) while a reading is not confirmed', () => {
    const pendingTask = { ...tasks[2], status: 'WAITING_HUMAN' as const };
    const waiting = buildTraceModel(
      makeDetail({
        playbook: 'PLAYBOOK_2_RECONCILE',
        status: 'WAITING_HUMAN',
        tasks: [tasks[0], tasks[1], pendingTask],
        visionResults: [ocrResult({ status: 'PENDING_CONFIRMATION', confirmedAt: null, confirmedBy: null, followUpTaskId: null })],
      }),
      { now: T0 + 70_000 },
    );
    expect(node(waiting, 'task:TSK-B0000003').status).toBe('DONE');
    expect(node(waiting, 'ocr-confirm:TSK-B0000003')).toMatchObject({ label: 'Chờ nhân viên xác nhận OCR', status: 'WAITING', waitedMs: 7_500 });
    expect(waiting.nodes.some((n) => n.id === 'pending:decision')).toBe(false);
    expect(waiting.currentNodeId).toBe('ocr-confirm:TSK-B0000003');
  });

  it('keeps an OCR reading and the lookup that runs beside it on separate places (no two cards overlap)', () => {
    // The reading starts while the first AI text still runs: both sit in the AI row, one column apart or stacked.
    const parallel = buildTraceModel(
      makeDetail({
        playbook: 'PLAYBOOK_2_RECONCILE',
        tasks: [
          lookup('TSK-P1', 0, 900, {}, reconcile),
          synthesis('TSK-P2', 'TSK-P1', 910, 3000),
          makeTask({
            task_id: 'TSK-P3',
            task_type: 'VISION_FORENSICS',
            status: 'RUNNING',
            created_at: at(1500),
            started_at: at(1500),
            input_payload: { target: 'PB2_BILL', source: 'OCR_UPLOAD' },
          }),
        ],
      }),
      { now: T0 + 2000 },
    );
    expectWellFormed(parallel);
    const slots = parallel.nodes.map((n) => `${n.lane}:${n.column}:${n.row}`);
    expect(new Set(slots).size).toBe(slots.length);
    expect(hasEdge(parallel, 'task:TSK-P1', 'task:TSK-P3', 'SEQUENCE')).toBe(true);
    expect(parallel.currentNodeId).toBe('task:TSK-P3');
  });
});

describe('trace of tickets handed over to or from another ticket', () => {
  it('draws a link card for the ticket handed over to, joined to the lookup that triggered it', () => {
    const child: ChildRunSummary = {
      run_id: 'RUN-CHILD1',
      playbook_type: 'PLAYBOOK_3_SCAM_FREEZE',
      status: 'WAITING_HUMAN',
      trigger_source: 'ESCALATED_FROM_ATO',
      created_at: at(900),
    };
    const model = buildTraceModel(
      makeDetail({ status: 'ESCALATED_SCAM', tasks: pb1Opening(), childRuns: [child] }),
      { now: T0 + 60_000 },
    );
    expect(node(model, 'run:RUN-CHILD1')).toMatchObject({
      kind: 'CHILD_RUN',
      displayId: 'RUN-CHILD1',
      label: 'Ticket chuyển cấp: Chặn tiền lừa đảo',
      ref: { runId: 'RUN-CHILD1' },
    });
    // The hand-over happened at 0,9 s, after the lookup (0,8 s) and before the AI text ended.
    expect(hasEdge(model, 'task:TSK-A0000001', 'run:RUN-CHILD1', 'ESCALATION')).toBe(true);
    // A link card is never "where the ticket is".
    expect(node(model, 'run:RUN-CHILD1').isCurrent).toBe(false);
    expect(model.currentNodeId).toBe('task:TSK-A0000002');
    expect(model.finished).toBe(true);
    expectWellFormed(model);
  });

  it('draws a link card for the ticket it was handed over from, ahead of its first lookup', () => {
    const detail = makeDetail({
      runId: 'RUN-CHILD1',
      playbook: 'PLAYBOOK_3_SCAM_FREEZE',
      parentRunId: RUN_ID,
      createdAt: 900,
      tasks: [
        lookup('TSK-C0000001', 900, 1900, {
          input_payload: { actorId: 'agent-1-auto-escalation', source: 'AUTO_ESCALATION', parentRunId: RUN_ID },
        }, 'TRACE MONEY_TRAIL FROM "ACC-1" DEPTH 3 HOPS'),
      ],
    });
    const model = buildTraceModel(detail, { now: T0 + 30_000 });
    expect(node(model, 'run:RUN-T1')).toMatchObject({ kind: 'PARENT_RUN', label: 'Ticket gốc', displayId: 'RUN-T1' });
    expect(hasEdge(model, 'run:RUN-T1', 'task:TSK-C0000001', 'ESCALATION')).toBe(true);
    expect(node(model, 'run:RUN-T1').column).toBeLessThan(node(model, 'task:TSK-C0000001').column);
    expect(node(model, 'pending:decision').label).toBe('Chờ Risk Ops Hội sở ký duyệt');
    expect(model.currentNodeId).toBe('pending:decision');
    expectWellFormed(model);
  });
});

describe('trace of a customer link that ran out', () => {
  it('shows the expired wait as a failure and undoes the steps from the last back to the first', () => {
    const verifiedStart = PB1_STEP4_END;
    const detail = makeDetail({
      status: 'ROLLED_BACK',
      tasks: pb1Opening(),
      approvals: [makeApproval('APR-T0000001', 'APPROVED', PB1_SIGNED)],
      sagaSteps: pb1Steps([
        { status: 'COMPENSATED', start: 195_000, end: verifiedStart + 1_800_400 },
        { status: 'COMPENSATED', start: 195_300, end: verifiedStart + 1_800_380 },
        { status: 'COMPENSATED', start: 195_500, end: verifiedStart + 1_800_360 },
        { status: 'COMPENSATED', start: 195_900, end: verifiedStart + 1_800_340 },
      ]),
      handoff: makeHandoff('EXPIRED', verifiedStart + 1_800_000, { completed_at: at(verifiedStart + 1_800_320) }),
    });
    const model = buildTraceModel(detail, { now: T0 + 5_000_000 });
    const wait = node(model, 'handoff:HND-T1');
    // Step 4 was undone, so its end time is the undo: the wait is counted from the start of step 4 (at 195,9 s).
    expect(wait).toMatchObject({
      status: 'FAILED',
      errorCode: 'ERR_HANDOFF_EXPIRED',
      startedAt: at(195_900),
      waitedMs: verifiedStart + 1_800_320 - 195_900,
    });
    expect(hasEdge(model, 'step:STP-04RUN-T1', 'handoff:HND-T1', 'SEQUENCE')).toBe(true);
    // No step failed: the undo chain starts at the wait that ran out and goes 4 → 3 → 2 → 1.
    expect(hasEdge(model, 'handoff:HND-T1', 'undo:STP-04RUN-T1', 'COMPENSATE')).toBe(true);
    expect(hasEdge(model, 'undo:STP-04RUN-T1', 'undo:STP-03RUN-T1', 'COMPENSATE')).toBe(true);
    expect(hasEdge(model, 'undo:STP-03RUN-T1', 'undo:STP-02RUN-T1', 'COMPENSATE')).toBe(true);
    expect(hasEdge(model, 'undo:STP-02RUN-T1', 'undo:STP-01RUN-T1', 'COMPENSATE')).toBe(true);
    expect(node(model, 'undo:STP-04RUN-T1').startedAt).toBe(at(verifiedStart + 1_800_320));
    expect(node(model, 'steps:STP-05RUN-T1')).toMatchObject({ status: 'SKIPPED' });
    expect(model.currentNodeId).toBe('undo:STP-01RUN-T1');
    expectWellFormed(model);
  });

  it('shows a locked link as a failure that nothing undid', () => {
    const detail = pb1WaitingForCustomer();
    detail.customerHandoff = makeHandoff('LOCKED_FRAUD', PB1_STEP4_END + 1_800_000, { failed_attempts: 3 });
    const model = buildTraceModel(detail, { now: NOW_WAITING });
    expect(node(model, 'handoff:HND-T1')).toMatchObject({ status: 'FAILED', errorCode: 'ERR_LOCKED_FRAUD', waitedMs: null });
    expect(model.nodes.some((n) => n.kind === 'ROLLBACK')).toBe(false);
  });
});

describe('trace of a run that is so fast that a decision and its steps share a millisecond', () => {
  /** Opening 0 to 4 ms, the signature and the 4 steps all in the same millisecond (the clock has a resolution of 1 ms). */
  function sameMillisecond(signedAt: number, stepAt: number) {
    return makeDetail({
      status: 'WAITING_CUSTOMER',
      tasks: [lookup('TSK-A0000001', 0, 2), synthesis('TSK-A0000002', 'TSK-A0000001', 2, 4)],
      approvals: [makeApproval('APR-T0000001', 'APPROVED', signedAt)],
      sagaSteps: pb1Steps([1, 2, 3, 4].map(() => ({ status: 'SUCCEEDED' as const, start: stepAt, end: stepAt }))),
      handoff: makeHandoff('PENDING', stepAt + 30 * 60 * 1000),
    });
  }

  it.each([
    ['the signature is 1 ms before the steps', 1_000, 1_001],
    ['the signature and the steps are in the same millisecond', 1_000, 1_000],
  ])('%s: the steps still follow the signature, in one chain, with no stacked cards', (_name, signedAt, stepAt) => {
    const model = buildTraceModel(sameMillisecond(signedAt, stepAt), { now: T0 + 5_000 });
    expect(hasEdge(model, 'task:TSK-A0000002', 'approval:APR-T0000001', 'DECISION')).toBe(true);
    expect(hasEdge(model, 'approval:APR-T0000001', 'step:STP-01RUN-T1', 'DECISION')).toBe(true);
    for (const [from, to] of [
      ['step:STP-01RUN-T1', 'step:STP-02RUN-T1'],
      ['step:STP-02RUN-T1', 'step:STP-03RUN-T1'],
      ['step:STP-03RUN-T1', 'step:STP-04RUN-T1'],
      ['step:STP-04RUN-T1', 'handoff:HND-T1'],
      ['handoff:HND-T1', 'steps:STP-05RUN-T1'],
    ]) {
      expect(hasEdge(model, from, to, 'SEQUENCE'), `${from} > ${to}`).toBe(true);
    }
    // One chain of 9 cards, one column each, nobody stacked on anybody else.
    expect(model.nodes.map((n) => n.column)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(model.nodes.every((n) => n.row === 0)).toBe(true);
    expect(model.edges).toHaveLength(8);
    expectWellFormed(model);
  });

  it('does not let a step that ended in the same millisecond become what the signature follows', () => {
    const model = buildTraceModel(sameMillisecond(1_000, 1_000), { now: T0 + 5_000 });
    expect(model.edges.filter((e) => e.to === 'approval:APR-T0000001').map((e) => e.from)).toEqual(['task:TSK-A0000002']);
  });
});

describe('which card is "Đang ở đây"', () => {
  const done = lookup('TSK-D1', 0, 500);

  it('prefers what the ticket waits for over what runs, and what runs over what finished', () => {
    const waitingOnStaff = buildTraceModel(
      makeDetail({
        status: 'WAITING_HUMAN',
        tasks: [done, synthesis('TSK-D2', 'TSK-D1', 510, 0, { status: 'RUNNING', completed_at: null })],
      }),
      { now: T0 + 5_000 },
    );
    // The AI text still runs, but the ticket is ready for a decision: the decision is where it stands.
    expect(waitingOnStaff.currentNodeId).toBe('pending:decision');

    const running = buildTraceModel(
      makeDetail({
        status: 'EXECUTING_SAGA',
        tasks: [done],
        approvals: [makeApproval('APR-D', 'APPROVED', 1_000)],
        sagaSteps: [makeStep(1, 'RUNNING', 'LOCK_ACCOUNT_A', { started_at: at(1_100) })],
      }),
      { now: T0 + 3_000 },
    );
    expect(running.currentNodeId).toBe('step:STP-01RUN-T1');
    expect(node(running, 'step:STP-01RUN-T1')).toMatchObject({ status: 'RUNNING', endedAt: null, durationMs: null });

    const finishedLookup = buildTraceModel(makeDetail({ status: 'INVESTIGATING', tasks: [done] }), { now: T0 + 3_000 });
    expect(finishedLookup.currentNodeId).toBe('task:TSK-D1');
  });

  it('has no current card when there is nothing to show', () => {
    const model = buildTraceModel(makeDetail({ status: 'INVESTIGATING' }), { now: T0 });
    expect(model).toMatchObject({ nodes: [], edges: [], columns: 0, lanes: [], currentNodeId: null });
  });

  it('counts a lookup in the queue as where the ticket is', () => {
    const queued = makeTask({ task_id: 'TSK-Q1', status: 'QUEUED', created_at: at(0), compiled_finql: 'FIND IDENTITY_CLUSTER WHERE x = "y"' });
    const model = buildTraceModel(makeDetail({ status: 'INVESTIGATING', tasks: [queued] }), { now: T0 + 4_000 });
    expect(node(model, 'task:TSK-Q1')).toMatchObject({ status: 'PENDING', waitedMs: 4_000, isCurrent: true });
  });
});

describe('what a trace never does', () => {
  it('never lets a result or a command value reach a card (no personal value, no payload)', () => {
    const secret = makeTask({
      task_id: 'TSK-S1',
      compiled_finql: 'FIND IDENTITY_CLUSTER WHERE phone = "0912345678"',
      result_payload: { phone: '0912345678', nationalId: '079201001234', note: 'LEAK-ME' },
      created_at: at(0),
      started_at: at(0),
      completed_at: at(500),
    });
    const text = JSON.stringify(buildTraceModel(makeDetail({ tasks: [secret] }), { now: T0 + 1000 }));
    expect(text).not.toContain('0912345678');
    expect(text).not.toContain('079201001234');
    expect(text).not.toContain('LEAK-ME');
  });

  it('treats a lookup asked from the assistant as a side question: it follows what ended before it and leads nowhere', () => {
    const side = lookup('TSK-SIDE', 50_000, 50_400, { input_payload: { source: 'COPILOT_CHAT', actorId: 'staff-cskh_tier1' } });
    const model = buildTraceModel(
      makeDetail({ tasks: [...pb1Opening(), side], approvals: [makeApproval('APR-S', 'REJECTED', 60_000)], status: 'COMPLETED' }),
      { now: T0 + 90_000 },
    );
    expect(node(model, 'task:TSK-SIDE')).toMatchObject({ label: 'Trợ lý tra cứu theo câu hỏi' });
    expect(hasEdge(model, 'task:TSK-A0000002', 'task:TSK-SIDE')).toBe(true);
    expect(model.edges.some((e) => e.from === 'task:TSK-SIDE')).toBe(false);
    // The signature follows the AI text, not the side question.
    expect(hasEdge(model, 'task:TSK-A0000002', 'approval:APR-S', 'DECISION')).toBe(true);
    expect(hasEdge(model, 'task:TSK-SIDE', 'approval:APR-S')).toBe(false);
  });

  it('draws a step once when it names its own job row', () => {
    const stepTask = makeTask({
      task_id: 'TSK-STEP1',
      task_type: 'SAGA_STEP',
      created_at: at(195_000),
      started_at: at(195_000),
      completed_at: at(195_300),
      attempt_count: 2,
    });
    const model = buildTraceModel(
      makeDetail({
        tasks: [...pb1Opening(), stepTask],
        approvals: [makeApproval('APR-M', 'APPROVED', PB1_SIGNED)],
        sagaSteps: [makeStep(1, 'SUCCEEDED', 'LOCK_ACCOUNT_A', { task_id: 'TSK-STEP1', started_at: at(195_000), completed_at: at(195_300) })],
      }),
      { now: T0 + 200_000 },
    );
    expect(model.nodes.filter((n) => n.kind === 'SAGA_STEP')).toHaveLength(1);
    expect(model.nodes.some((n) => n.id === 'task:TSK-STEP1')).toBe(false);
    expect(model.nodes.find((n) => n.kind === 'SAGA_STEP')).toMatchObject({
      ref: { taskId: 'TSK-STEP1' },
      meta: { attempts: 2 },
    });
  });

  it('copes with a job of a kind it does not know and with jobs that have no time yet', () => {
    const odd = makeTask({ task_id: 'TSK-ODD', task_type: 'SOMETHING_NEW' as TaskType, created_at: at(0), started_at: null, completed_at: null, status: 'SUCCEEDED' });
    const model = buildTraceModel(makeDetail({ tasks: [odd] }), { now: T0 });
    expect(node(model, 'task:TSK-ODD')).toMatchObject({ label: 'Tác vụ của hệ thống', actor: 'SYSTEM', durationMs: null });
  });

  it('is the same every time for the same input', () => {
    const detail = pb1Rollback();
    expect(buildTraceModel(detail, { now: T0 + 9_000 })).toEqual(buildTraceModel(detail, { now: T0 + 9_000 }));
  });
});

describe('the words of the cards', () => {
  it('names every kind of job and every FinQL lookup in plain words', () => {
    const types = Object.keys(TASK_TYPE_LABELS) as TaskType[];
    expect(types.sort()).toEqual(
      ['COPILOT_SYNTHESIS', 'CUSTOMER_HANDOFF_WAIT', 'FINQL_QUERY', 'POLICY_EVAL', 'SAGA_COMPENSATE', 'SAGA_STEP', 'VISION_FORENSICS'],
    );
    for (const type of types) expect(taskTypeLabel(type).length).toBeGreaterThan(0);
    expect(taskTypeLabel('SOMETHING_NEW')).toBe('Tác vụ của hệ thống');
    expect(Object.keys(FINQL_VERB_LABELS).sort()).toEqual(['AUDIT_ESTATE_CLAIM', 'FIND_IDENTITY_CLUSTER', 'RECONCILE_TXN', 'TRACE_MONEY_TRAIL']);
    expect(finqlVerbOf('  trace money_trail from "ACC-1"')).toBe('TRACE_MONEY_TRAIL');
    expect(finqlVerbOf('SELECT 1')).toBeNull();
  });

  it('gives every step of every plan a short name that fits a card', () => {
    const plans: SagaPlanId[] = ['PB1_CONSOLIDATION', 'PB2_RETRY_OR_REFUND', 'PB2_FAKE_BILL', 'PB3_EMERGENCY_FREEZE', 'PB4_PHASE1_HOLD', 'PB4_PHASE2_SETTLE'];
    for (const plan of plans) {
      for (const step of buildSagaPlan(plan)) {
        expect(isKnownSagaStepShortLabel(step.actionName), `${plan}: ${step.actionName}`).toBe(true);
        expect(sagaStepShortLabel(step.actionName).length, step.actionName).toBeLessThanOrEqual(40);
      }
    }
  });
});

describe('where the cards go', () => {
  const models: ReadonlyArray<readonly [string, RunDetailResponse]> = [
    ['waiting for the customer', pb1WaitingForCustomer()],
    ['finished', pb1Completed()],
    ['rolled back', pb1Rollback()],
  ];

  it.each(models)('%s: every card has its own place of 168 x 72 and no two cards overlap', (_name, detail) => {
    const model = buildTraceModel(detail, { now: NOW_WAITING });
    const layout = layoutTrace(model);
    const rects = model.nodes.map((n) => layout.nodes[n.id]);
    for (const rect of rects) {
      expect(rect).toBeDefined();
      expect(rect.w).toBe(TRACE_NODE_W);
      expect(rect.h).toBe(TRACE_NODE_H);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(layout.width);
      expect(rect.y + rect.h).toBeLessThanOrEqual(layout.height);
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `${model.nodes[i].id} and ${model.nodes[j].id} overlap`).toBe(true);
      }
    }
  });

  it('keeps columns left to right with 48 between them, or 136 before a column an arrow with a waiting time leads into', () => {
    const model = buildTraceModel(pb1WaitingForCustomer(), { now: NOW_WAITING });
    const layout = layoutTrace(model);
    expect(layout.columnX).toHaveLength(model.columns);
    for (let c = 1; c < layout.columnX.length; c++) {
      const gap = layout.columnX[c] - layout.columnX[c - 1] - TRACE_NODE_W;
      const labelled = model.edges.some((e) => model.nodes.find((n) => n.id === e.to)?.column === c && edgeWaitLabel(e.waitMs) !== null);
      expect(gap).toBe(labelled ? TRACE_GAP_X_LABELLED : TRACE_GAP_X);
    }
    // The arrow into the decision waited 3 minutes 12 seconds: it carries that number, and its column is pushed right.
    const arrow = layout.edges.find((e) => e.from === 'task:TSK-A0000002' && e.to === 'approval:APR-T0000001');
    expect(arrow?.label).toBe('Chờ 3 phút 12 giây');
    expect(layout.edges.filter((e) => e.label !== null)).toHaveLength(
      model.edges.filter((e) => e.waitMs > 5000).length,
    );
  });

  it('draws every arrow from the right side of one card to the left side of the next', () => {
    const model = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });
    const layout = layoutTrace(model);
    expect(layout.edges).toHaveLength(model.edges.length);
    for (const edge of layout.edges) {
      const from = layout.nodes[edge.from];
      const to = layout.nodes[edge.to];
      const numbers = edge.path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
      expect(numbers.slice(0, 2)).toEqual([from.x + from.w, from.y + from.h / 2]);
      expect(numbers.slice(-2)).toEqual([to.x, to.y + to.h / 2]);
      expect(to.x).toBeGreaterThan(from.x);
    }
  });

  it('lays the rows out one under the other, as tall as the cards stacked in them, and is stable', () => {
    const model = buildTraceModel(pb1WaitingForCustomer(), { now: NOW_WAITING });
    const layout = layoutTrace(model);
    expect(layout.lanes.map((l) => l.label)).toEqual(['Hệ thống', 'AI', 'Nhân viên', 'Khách']);
    for (let i = 1; i < layout.lanes.length; i++) {
      expect(layout.lanes[i].y).toBe(layout.lanes[i - 1].y + layout.lanes[i - 1].height);
    }
    const last = layout.lanes[layout.lanes.length - 1];
    expect(layout.height).toBeGreaterThanOrEqual(last.y + last.height);
    expect(layoutTrace(model)).toEqual(layout);
    expect(layoutTrace(buildTraceModel(pb1WaitingForCustomer(), { now: NOW_WAITING }))).toEqual(layout);
  });

  it('stacks two cards that share a row and a column instead of drawing them on top of each other', () => {
    const model = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });
    // The first undo and the steps that never ran both follow the failed step in the same row.
    const undo = node(model, 'undo:STP-02RUN-T1');
    const skipped = node(model, 'steps:STP-04RUN-T1');
    expect(undo.column).toBe(skipped.column);
    expect(undo.lane).toBe(skipped.lane);
    expect(undo.row).not.toBe(skipped.row);
    const layout = layoutTrace(model);
    expect(Math.abs(layout.nodes[undo.id].y - layout.nodes[skipped.id].y)).toBe(TRACE_NODE_H + 24);
  });
});
