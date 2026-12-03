import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PlaybookType, SagaStepStatus } from '@shared/types';
import { buildSagaPlan, type SagaPlanId } from '@server/engine/saga-orchestrator';
import { bannedTermsIn } from './helpers/banned-terms';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts): relative
// imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import { isKnownErrorCode } from '../src/client/lib/copy/error-explainer';
// eslint-disable-next-line no-restricted-imports
import { PB1_STEP_IDS, PB2_STEP_IDS, PB3_STEP_IDS, PB4_STEP_IDS, indexOfStep } from '../src/client/navigation/playbook-steps';
// eslint-disable-next-line no-restricted-imports
import { buildTraceModel, type TraceModel, type TraceNode } from '../src/client/components/trace/trace-model';
// eslint-disable-next-line no-restricted-imports
import { explainFailure, nodeToWizardStep, type FailureExplanation } from '../src/client/components/trace/trace-remedy';
import {
  PB1_SIGNED,
  PB1_STEP4_END,
  T0,
  at,
  lookup,
  makeApproval,
  makeDetail,
  makeHandoff,
  makeStep,
  makeTask,
  pb1Opening,
  pb1Rollback,
  pb1Steps,
  pb1WaitingForCustomer,
  synthesis,
} from './helpers/trace-fixtures';

/**
 * What a person can do about a card that went wrong (plan 05, task 4). The advice must match what the system really
 * does: a step that fails stops the run and undoes the earlier steps; the run is then final (signing again only replays
 * the first decision, and a run that is not waiting for a decision refuses a new one), so there is no "try again".
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

function listTsFiles(dir: string): string[] {
  const absolute = join(REPO_ROOT, dir);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute)
    .sort()
    .flatMap((name) => {
      const child = join(absolute, name);
      if (statSync(child).isDirectory()) return listTsFiles(relative(REPO_ROOT, child).split(sep).join('/'));
      return /\.ts$/.test(name) && !name.endsWith('.d.ts') ? [relative(REPO_ROOT, child).split(sep).join('/')] : [];
    });
}

/**
 * Every `ERR_*` code the code that runs jobs and steps can write into a job or a step: the engine (steps, the worker, OCR),
 * the FinQL engine and the wallet adapter. The routes' own codes (HTTP answers) are not written to a card.
 */
function codesWrittenToCards(): string[] {
  const codes = new Set<string>();
  for (const dir of ['src/server/engine', 'src/server/finql', 'src/server/adapter']) {
    for (const file of listTsFiles(dir)) {
      for (const match of readFileSync(join(REPO_ROOT, file), 'utf8').matchAll(/'(ERR_[A-Z0-9_]+)'/g)) codes.add(match[1]);
    }
  }
  return [...codes].sort();
}

/** The words of an explanation, together. */
function wordsOf(failure: FailureExplanation): string {
  return [failure.cause, failure.whatHappened, ...failure.nextSteps].join(' ');
}

function expectPlain(failure: FailureExplanation): void {
  const text = wordsOf(failure);
  expect(bannedTermsIn(text), `banned word in: ${text}`).toEqual([]);
  expect(text, `a code inside: ${text}`).not.toMatch(/\bERR_[A-Z0-9_]+/);
}

function explainStepCode(code: string): FailureExplanation | null {
  const detail = pb1Rollback();
  detail.sagaSteps = detail.sagaSteps.map((s) => (s.status === 'FAILED' ? { ...s, error_code: code } : s));
  const model = buildTraceModel(detail, { now: T0 + 999_999 });
  const failed = model.nodes.find((n) => n.status === 'FAILED');
  return failed ? explainFailure(failed, model) : null;
}

function explainTaskCode(code: string, status: 'FAILED_VALIDATION' | 'DEAD_LETTERED'): FailureExplanation | null {
  const detail = makeDetail({
    status: 'INVESTIGATING',
    tasks: [lookup('TSK-F1', 0, 400, { status, error_code: code, attempt_count: status === 'DEAD_LETTERED' ? 3 : 1 })],
  });
  const model = buildTraceModel(detail, { now: T0 + 5_000 });
  const failed = model.nodes.find((n) => n.status === 'FAILED');
  return failed ? explainFailure(failed, model) : null;
}

describe('advice for every error code a job or a step can end with', () => {
  const codes = codesWrittenToCards();

  it('finds the codes the engine, FinQL and the adapter write (a scan that finds nothing would pass for the wrong reason)', () => {
    expect(codes.length).toBeGreaterThanOrEqual(15);
    for (const code of ['ERR_BANK_TOKEN_REVOKE_TIMEOUT', 'ERR_ESTATE_HOLD_TIMEOUT', 'ERR_WORKER_EXECUTION', 'ERR_FINQL_OUT_OF_TICKET_SCOPE']) {
      expect(codes).toContain(code);
    }
  });

  it.each(codes)('%s: a failed step gets a cause, what happened and at least one thing to do, in plain words', (code) => {
    const failure = explainStepCode(code);
    expect(failure, code).not.toBeNull();
    expect(failure!.cause.length).toBeGreaterThan(0);
    expect(failure!.whatHappened.length).toBeGreaterThan(0);
    expect(failure!.nextSteps.length).toBeGreaterThan(0);
    expectPlain(failure!);
  });

  it.each(codes)('%s: a refused or dead job gets a cause, what happened and at least one thing to do, in plain words', (code) => {
    for (const status of ['FAILED_VALIDATION', 'DEAD_LETTERED'] as const) {
      const failure = explainTaskCode(code, status);
      expect(failure, `${code} ${status}`).not.toBeNull();
      expect(failure!.nextSteps.length).toBeGreaterThan(0);
      expectPlain(failure!);
    }
  });

  it('knows every code the engine writes to a step: none falls back to the common advice for an unknown code', () => {
    const stepCodes = ['ERR_BANK_TOKEN_REVOKE_TIMEOUT', 'ERR_ESTATE_HOLD_TIMEOUT', 'ERR_SAGA_STEP_FAILED', 'ERR_SAGA_STEP_MISSING', 'ERR_OUTBOX_GUARD', 'ERR_RECONCILE_NOTHING_TO_EXECUTE'];
    for (const code of stepCodes) {
      expect(isKnownErrorCode(code), code).toBe(true);
      expect(wordsOf(explainStepCode(code)!), code).not.toContain('Chưa rõ nguyên nhân cụ thể');
    }
  });

  it('gives a code nobody wrote an explanation for the common advice instead of nothing', () => {
    const failure = explainStepCode('ERR_SOMETHING_NEW');
    expect(failure?.nextSteps[0]).toContain('Chưa rõ nguyên nhân cụ thể');
    expect(failure?.nextSteps.join(' ')).toContain('không ký duyệt lại được');
    expect(failure?.nextSteps.join(' ')).toContain('mở ticket mới');
  });
});

describe('what really happens after a step fails (a run that rolled back is final)', () => {
  const model = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });
  const failedStep = model.nodes.find((n) => n.status === 'FAILED') as TraceNode;
  const failure = explainFailure(failedStep, model) as FailureExplanation;

  it('says why, what the system undid (last step first), what it did not run, and where the ticket stands', () => {
    expect(failure.cause).toBe('Ngân hàng liên kết không phản hồi kịp khi hủy liên kết cũ của ví.');
    expect(failure.whatHappened).toBe(
      'Bước này không làm được nên hệ thống dừng lại. ' +
        'Hệ thống đã tự hoàn lại 2 bước đã làm trước đó, từ bước sau về bước trước: hoàn số dư về ví cũ; mở khóa lại ví cũ. ' +
        '4 bước còn lại (bước 4 đến 7) không được thực hiện. ' +
        'Ticket hiện lại ở trạng thái "Chờ duyệt" để nhân viên biết còn việc, nhưng lượt xử lý này không nhận quyết định nữa.',
    );
  });

  it('tells the truth about what can be done: check the cause, open a new ticket, report the code', () => {
    const advice = failure.nextSteps.join(' ');
    expect(advice).toContain('Kiểm tra kết nối với ngân hàng đối tác');
    expect(advice).toContain('Lượt xử lý này đã dừng và không ký duyệt lại được');
    expect(advice).toContain('mở ticket mới');
    expect(advice).toContain('báo bộ phận kỹ thuật kèm mã lỗi');
  });

  it('never offers to try again: the run takes no new decision', () => {
    for (const node of model.nodes) {
      const found = explainFailure(node, model);
      if (!found) continue;
      const text = wordsOf(found);
      expect(text, node.label).not.toMatch(/thử lại|ký lại|duyệt lại lượt|chạy lại lượt/i);
    }
  });

  it('does not claim the ticket went back to "Chờ duyệt" for a ticket handed over from another one', () => {
    const child = makeDetail({
      runId: 'RUN-CH',
      playbook: 'PLAYBOOK_3_SCAM_FREEZE',
      parentRunId: 'RUN-T1',
      status: 'ROLLED_BACK',
      tasks: [lookup('TSK-C1', 0, 400, {}, 'TRACE MONEY_TRAIL FROM "ACC-1" DEPTH 3 HOPS')],
      approvals: [makeApproval('APR-C1', 'APPROVED', 5_000, { approver_role: 'RISK_OPS_TIER2', approver_id: 'staff-risk_ops_tier2' })],
      sagaSteps: [makeStep(1, 'FAILED', 'EMERGENCY_FREEZE_OUTBOUND', { started_at: at(5_100), completed_at: at(5_200), error_code: 'ERR_SAGA_STEP_FAILED' })],
    });
    const childModel = buildTraceModel(child, { now: T0 + 60_000 });
    const found = explainFailure(childModel.nodes.find((n) => n.status === 'FAILED') as TraceNode, childModel) as FailureExplanation;
    expect(found.whatHappened).not.toContain('Chờ duyệt');
    expect(found.whatHappened).toContain('Chưa có bước nào trước đó cần hoàn lại');
    expect(found.whatHappened).toContain('Lượt xử lý này không nhận quyết định nữa.');
  });

  it('opens the screen that shows the failed step', () => {
    expect(failure.openStep).toEqual({ playbook: 'PLAYBOOK_1_CONSOLIDATION', stepId: 'saga-handoff' });
  });

  it('also explains the steps that were undone, the undo itself and the steps that never ran', () => {
    const undone = explainFailure(model.nodes.find((n) => n.label === 'Bước 1: Khóa ví cũ') as TraceNode, model);
    expect(undone?.cause).toBe('Bước này đã làm xong rồi được hoàn lại vì bước 3 gặp sự cố.');
    expect(undone?.whatHappened).toBe('Việc đã làm để hoàn lại: mở khóa lại ví cũ.');
    const undo = explainFailure(model.nodes.find((n) => n.kind === 'ROLLBACK') as TraceNode, model);
    expect(undo?.cause).toBe('Hệ thống tự hoàn lại bước 2 để đưa mọi thứ về như ban đầu, vì bước 3 gặp sự cố.');
    const skipped = explainFailure(model.nodes.find((n) => n.status === 'SKIPPED') as TraceNode, model);
    expect(skipped?.whatHappened).toBe('4 bước còn lại (bước 4 đến 7) không được thực hiện.');
    for (const found of [undone, undo, skipped]) {
      expect(found?.nextSteps.length).toBeGreaterThan(0);
      expectPlain(found as FailureExplanation);
    }
  });

  it('says nothing for a card that did not go wrong', () => {
    const ok = buildTraceModel(pb1WaitingForCustomer(), { now: T0 + PB1_STEP4_END + 10_000 });
    for (const node of ok.nodes.filter((n) => n.status === 'DONE' || n.status === 'WAITING' || n.status === 'PENDING')) {
      expect(explainFailure(node, ok), node.label).toBeNull();
    }
  });

  it('takes the run detail as well as the model', () => {
    const detail = pb1Rollback();
    const fromDetail = explainFailure(failedStep, detail);
    expect(fromDetail).toEqual(failure);
  });
});

describe('what to do about a customer link that failed', () => {
  function waitModel(status: 'EXPIRED' | 'LOCKED_FRAUD'): { model: TraceModel; wait: TraceNode } {
    const detail = makeDetail({
      status: status === 'EXPIRED' ? 'ROLLED_BACK' : 'WAITING_CUSTOMER',
      tasks: pb1Opening(),
      approvals: [makeApproval('APR-T0000001', 'APPROVED', PB1_SIGNED)],
      sagaSteps: pb1Steps(
        [1, 2, 3, 4].map((i) => ({
          status: (status === 'EXPIRED' ? 'COMPENSATED' : 'SUCCEEDED') as SagaStepStatus,
          start: 195_000 + i * 100,
          end: status === 'EXPIRED' ? 2_000_000 + i * 20 : 195_100 + i * 100,
        })),
      ),
      handoff: makeHandoff(status, PB1_STEP4_END + 1_800_000, {
        completed_at: status === 'EXPIRED' ? at(2_000_300) : null,
        failed_attempts: status === 'LOCKED_FRAUD' ? 3 : 0,
      }),
    });
    const model = buildTraceModel(detail, { now: T0 + 5_000_000 });
    return { model, wait: model.nodes.find((n) => n.kind === 'WAIT_CUSTOMER') as TraceNode };
  }

  it('an expired link: the steps were undone, the run is final, the customer can be contacted', () => {
    const { model, wait } = waitModel('EXPIRED');
    const failure = explainFailure(wait, model) as FailureExplanation;
    expect(failure.cause).toBe('Liên kết đã hết hạn (hiệu lực 30 phút).');
    expect(failure.whatHappened).toContain('Khách không xác thực kịp trong 30 phút');
    expect(failure.whatHappened).toContain('Hệ thống đã tự hoàn lại 4 bước đã làm, từ bước sau về bước trước:');
    expect(failure.nextSteps).toEqual([
      'Liên hệ khách để biết vì sao chưa xác thực.',
      'Lượt xử lý này đã dừng và không ký duyệt lại được.',
      'Nếu khách vẫn muốn hợp nhất ví, hãy mở ticket mới.',
    ]);
    expect(failure.openStep).toEqual({ playbook: 'PLAYBOOK_1_CONSOLIDATION', stepId: 'saga-handoff' });
    expectPlain(failure);
  });

  it('a locked link: nothing was undone and the ticket still waits for the customer', () => {
    const { model, wait } = waitModel('LOCKED_FRAUD');
    const failure = explainFailure(wait, model) as FailureExplanation;
    expect(failure.whatHappened).toContain('chưa được hoàn lại');
    expect(failure.nextSteps.join(' ')).toContain('rà soát danh tính khách');
    expect(failure.nextSteps.join(' ')).toContain('báo bộ phận kỹ thuật kèm mã lỗi');
    expectPlain(failure);
  });
});

describe('what to do about a job that failed', () => {
  it('a refused command was stopped before any data left: nothing changed, and the block is in the Audit log', () => {
    const failure = explainTaskCode('ERR_FINQL_OUT_OF_TICKET_SCOPE', 'FAILED_VALIDATION') as FailureExplanation;
    expect(failure.whatHappened).toContain('không có dữ liệu nào được trả về hay thay đổi');
    expect(failure.whatHappened).toContain('đã được ghi vào Audit log');
    expect(failure.nextSteps.join(' ')).toContain('thuộc ticket này');
  });

  it('a job that failed after tries says how many, and that the data of the ticket is untouched', () => {
    const failure = explainTaskCode('ERR_WORKER_EXECUTION', 'DEAD_LETTERED') as FailureExplanation;
    expect(failure.whatHappened).toContain('Hệ thống đã thử 3 lần nhưng vẫn lỗi nên dừng thử lại');
    expect(failure.whatHappened).toContain('Dữ liệu của ticket chưa bị thay đổi');
  });

  it('an OCR reading that failed saved nothing, and the AI text that failed leaves the lookup usable', () => {
    const detail = makeDetail({
      playbook: 'PLAYBOOK_2_RECONCILE',
      status: 'WAITING_HUMAN',
      tasks: [
        lookup('TSK-L1', 0, 500),
        synthesis('TSK-S1', 'TSK-L1', 510, 900, { status: 'DEAD_LETTERED', error_code: 'ERR_SYNTHESIS_EVIDENCE_MISSING' }),
        makeTask({
          task_id: 'TSK-V1',
          task_type: 'VISION_FORENSICS',
          status: 'DEAD_LETTERED',
          error_code: 'ERR_VISION_FAILED',
          created_at: at(2_000),
          started_at: at(2_000),
          completed_at: at(2_900),
          input_payload: { target: 'PB2_BILL', source: 'OCR_UPLOAD' },
        }),
      ],
    });
    const model = buildTraceModel(detail, { now: T0 + 10_000 });
    const vision = explainFailure(model.nodes.find((n) => n.meta.taskType === 'VISION_FORENSICS') as TraceNode, model) as FailureExplanation;
    expect(vision.whatHappened).toBe('Không có kết quả OCR nào được lưu. Dữ liệu của ticket chưa bị thay đổi.');
    expect(vision.nextSteps.join(' ')).toContain('nhập tay');
    expect(vision.openStep).toEqual({ playbook: 'PLAYBOOK_2_RECONCILE', stepId: 'bill-vision' });
    const text = explainFailure(model.nodes.find((n) => n.meta.taskType === 'COPILOT_SYNTHESIS') as TraceNode, model) as FailureExplanation;
    expect(text.whatHappened).toContain('Nhân viên vẫn xem được kết quả tra cứu và ký duyệt bình thường');
    expect(text.openStep).toEqual({ playbook: 'PLAYBOOK_2_RECONCILE', stepId: 'reconcile-approval' });
  });
});

describe('the screen of the workflow that shows a card', () => {
  const stepIds: Record<PlaybookType, readonly string[]> = {
    PLAYBOOK_1_CONSOLIDATION: PB1_STEP_IDS,
    PLAYBOOK_2_RECONCILE: PB2_STEP_IDS,
    PLAYBOOK_3_SCAM_FREEZE: PB3_STEP_IDS,
    PLAYBOOK_4_ESTATE: PB4_STEP_IDS,
  };

  /** A trace of the playbook with one card of every kind it can have, built from the real plan of its steps. */
  function cardsOf(playbook: PlaybookType, plans: SagaPlanId[]): TraceNode[] {
    const steps = plans.flatMap((plan) =>
      buildSagaPlan(plan).map((def) =>
        makeStep(def.stepIndex + (plan === 'PB4_PHASE2_SETTLE' ? 10 : 0), 'SUCCEEDED', def.actionName, {
          compensate_action: def.compensateAction,
          started_at: at(10_000 + def.stepIndex),
          completed_at: at(10_100 + def.stepIndex),
        }),
      ),
    );
    const detail = makeDetail({
      playbook,
      status: 'WAITING_CUSTOMER',
      tasks: [lookup('TSK-N1', 0, 500), synthesis('TSK-N2', 'TSK-N1', 510, 900)],
      approvals: [
        makeApproval('APR-N1', 'APPROVED', 5_000),
        makeApproval('APR-N2', 'REJECTED', 6_000, { idempotency_key: 'k2' }),
        makeApproval('APR-N3', 'ESCALATE_TO_RISK', 7_000, { idempotency_key: 'k3' }),
        makeApproval('APR-N4', 'SUBMIT_TO_HQ_LEGAL', 8_000, { idempotency_key: 'k4', approved_plan_json: ['LIQUIDATE_SAVINGS_TO_ESTATE'] }),
      ],
      sagaSteps: steps,
      handoff: makeHandoff('PENDING', 3_000_000),
      childRuns: [{ run_id: 'RUN-CH', playbook_type: 'PLAYBOOK_3_SCAM_FREEZE', status: 'WAITING_HUMAN', trigger_source: 'x', created_at: at(900) }],
    });
    return buildTraceModel(detail, { now: T0 + 60_000 }).nodes;
  }

  const cases: ReadonlyArray<readonly [PlaybookType, SagaPlanId[]]> = [
    ['PLAYBOOK_1_CONSOLIDATION', ['PB1_CONSOLIDATION']],
    ['PLAYBOOK_2_RECONCILE', ['PB2_RETRY_OR_REFUND', 'PB2_FAKE_BILL']],
    ['PLAYBOOK_3_SCAM_FREEZE', ['PB3_EMERGENCY_FREEZE']],
    ['PLAYBOOK_4_ESTATE', ['PB4_PHASE1_HOLD', 'PB4_PHASE2_SETTLE']],
  ];

  it.each(cases)('%s: every card opens a screen that exists, except the links to other tickets', (playbook, plans) => {
    const nodes = cardsOf(playbook, plans);
    expect(nodes.length).toBeGreaterThan(5);
    for (const node of nodes) {
      const stepId = nodeToWizardStep(playbook, node);
      if (node.kind === 'CHILD_RUN' || node.kind === 'PARENT_RUN') {
        expect(stepId, node.label).toBeNull();
      } else {
        expect(stepId, node.label).not.toBeNull();
        expect(stepIds[playbook], `${node.label} → ${stepId}`).toContain(stepId as string);
        expect(indexOfStep(playbook, stepId as string)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  const pick = (nodes: TraceNode[], match: (n: TraceNode) => boolean): TraceNode => {
    const found = nodes.find(match);
    if (!found) throw new Error('no such card');
    return found;
  };

  it('consolidation: a lookup opens the summary, a decision the signing screen, steps and the customer wait the progress', () => {
    const nodes = cardsOf('PLAYBOOK_1_CONSOLIDATION', ['PB1_CONSOLIDATION']);
    expect(nodeToWizardStep('PLAYBOOK_1_CONSOLIDATION', pick(nodes, (n) => n.meta.taskType === 'FINQL_QUERY'))).toBe('case-summary');
    expect(nodeToWizardStep('PLAYBOOK_1_CONSOLIDATION', pick(nodes, (n) => n.meta.taskType === 'COPILOT_SYNTHESIS'))).toBe('case-summary');
    expect(nodeToWizardStep('PLAYBOOK_1_CONSOLIDATION', pick(nodes, (n) => n.kind === 'HUMAN_DECISION'))).toBe('policy-approval');
    expect(nodeToWizardStep('PLAYBOOK_1_CONSOLIDATION', pick(nodes, (n) => n.meta.actionName === 'LOCK_ACCOUNT_A'))).toBe('saga-handoff');
    expect(nodeToWizardStep('PLAYBOOK_1_CONSOLIDATION', pick(nodes, (n) => n.kind === 'WAIT_CUSTOMER'))).toBe('saga-handoff');
    expect(nodeToWizardStep('PLAYBOOK_1_CONSOLIDATION', pick(nodes, (n) => n.meta.actionName === 'AUDIT_AND_CLOSE_TICKET'))).toBe('final-result');
  });

  it('bill check: the OCR job and its confirmation open the scan screen, the rest the reconciliation and the result', () => {
    const detail = makeDetail({
      playbook: 'PLAYBOOK_2_RECONCILE',
      tasks: [
        lookup('TSK-N1', 0, 500),
        makeTask({ task_id: 'TSK-V1', task_type: 'VISION_FORENSICS', status: 'WAITING_HUMAN', created_at: at(2_000), started_at: at(2_000), completed_at: at(2_900), input_payload: { target: 'PB2_BILL' } }),
      ],
    });
    const nodes = buildTraceModel(detail, { now: T0 + 10_000 }).nodes;
    expect(nodeToWizardStep('PLAYBOOK_2_RECONCILE', pick(nodes, (n) => n.meta.taskType === 'VISION_FORENSICS'))).toBe('bill-vision');
    expect(nodeToWizardStep('PLAYBOOK_2_RECONCILE', pick(nodes, (n) => n.meta.ocrConfirm === true))).toBe('bill-vision');
    expect(nodeToWizardStep('PLAYBOOK_2_RECONCILE', pick(nodes, (n) => n.meta.finqlVerb !== undefined && n.meta.taskType === 'FINQL_QUERY'))).toBe('reconcile-approval');
    const done = cardsOf('PLAYBOOK_2_RECONCILE', ['PB2_RETRY_OR_REFUND']);
    expect(nodeToWizardStep('PLAYBOOK_2_RECONCILE', pick(done, (n) => n.meta.actionName === 'EXECUTE_RECONCILE_DECISION'))).toBe('saga-audit');
  });

  it('money trail: the lookup opens the trail, the decision and the AI text the freeze screen, the steps the result', () => {
    const nodes = cardsOf('PLAYBOOK_3_SCAM_FREEZE', ['PB3_EMERGENCY_FREEZE']);
    expect(nodeToWizardStep('PLAYBOOK_3_SCAM_FREEZE', pick(nodes, (n) => n.meta.taskType === 'FINQL_QUERY'))).toBe('money-trail');
    expect(nodeToWizardStep('PLAYBOOK_3_SCAM_FREEZE', pick(nodes, (n) => n.meta.taskType === 'COPILOT_SYNTHESIS'))).toBe('freeze-scope');
    expect(nodeToWizardStep('PLAYBOOK_3_SCAM_FREEZE', pick(nodes, (n) => n.kind === 'HUMAN_DECISION'))).toBe('freeze-scope');
    expect(nodeToWizardStep('PLAYBOOK_3_SCAM_FREEZE', pick(nodes, (n) => n.meta.actionName === 'EMERGENCY_FREEZE_OUTBOUND'))).toBe('saga-incident');
  });

  it('inheritance: the hold steps and their approval open the hold screen, the payout steps and its approval the last one', () => {
    const nodes = cardsOf('PLAYBOOK_4_ESTATE', ['PB4_PHASE1_HOLD', 'PB4_PHASE2_SETTLE']);
    const at4 = (match: (n: TraceNode) => boolean) => nodeToWizardStep('PLAYBOOK_4_ESTATE', pick(nodes, match));
    expect(at4((n) => n.meta.actionName === 'FREEZE_ESTATE_HOLD')).toBe('estate-hold');
    expect(at4((n) => n.meta.actionName === 'RELEASE_ESTATE_OUTBOX')).toBe('estate-hold');
    expect(at4((n) => n.meta.actionName === 'LIQUIDATE_SAVINGS_TO_ESTATE')).toBe('estate-settle');
    expect(at4((n) => n.meta.actionName === 'PAY_NET_ESTATE_AND_CLOSE')).toBe('estate-settle');
    expect(at4((n) => n.meta.decision === 'APPROVED')).toBe('estate-hold');
    expect(at4((n) => n.meta.decision === 'SUBMIT_TO_HQ_LEGAL')).toBe('estate-settle');
    expect(at4((n) => n.meta.taskType === 'FINQL_QUERY')).toBe('estate-intake');
  });

  it('inheritance: the death certificate reading opens the first screen, the notarized agreement the third', () => {
    const vision = (id: string, target: 'PB4_DEATH_CERT' | 'PB4_NOTARIZED', start: number) =>
      makeTask({ task_id: id, task_type: 'VISION_FORENSICS', status: 'SUCCEEDED', created_at: at(start), started_at: at(start), completed_at: at(start + 900), input_payload: { target } });
    const detail = makeDetail({ playbook: 'PLAYBOOK_4_ESTATE', tasks: [lookup('TSK-N1', 0, 500), vision('TSK-D1', 'PB4_DEATH_CERT', 2_000), vision('TSK-D2', 'PB4_NOTARIZED', 9_000)] });
    const nodes = buildTraceModel(detail, { now: T0 + 20_000 }).nodes;
    expect(nodeToWizardStep('PLAYBOOK_4_ESTATE', pick(nodes, (n) => n.ref.taskId === 'TSK-D1'))).toBe('estate-intake');
    expect(nodeToWizardStep('PLAYBOOK_4_ESTATE', pick(nodes, (n) => n.ref.taskId === 'TSK-D2'))).toBe('estate-notary');
  });

  it('inheritance: a decision still waited for belongs to the payout screen once a notarized agreement is confirmed', () => {
    const detail = makeDetail({
      playbook: 'PLAYBOOK_4_ESTATE',
      status: 'WAITING_HUMAN',
      tasks: [lookup('TSK-N1', 0, 500)],
      visionResults: [
        {
          runId: 'RUN-T1',
          taskId: 'TSK-D2',
          target: 'PB4_NOTARIZED',
          sampleId: null,
          ocrMode: 'MODEL',
          requiresManualEntry: false,
          status: 'CONFIRMED',
          aiMode: 'fallback',
          fields: { target: 'PB4_NOTARIZED', subjectRef: 'CIF-1', noticeStartDate: '2026-10-01', notarizedDate: '2026-10-20', heirs: [] },
          confirmedFields: { target: 'PB4_NOTARIZED', subjectRef: 'CIF-1', noticeStartDate: '2026-10-01', notarizedDate: '2026-10-20', heirs: [] },
          visualAnomalyScore: null,
          notes: null,
          sampleCheck: null,
          followUpTaskId: null,
          amountMismatch: null,
          imageSha256: 'x',
          imageBytes: 1,
          createdAt: at(1_000),
          confirmedAt: at(2_000),
          confirmedBy: 'staff-cskh_tier1',
        },
      ],
    });
    const nodes = buildTraceModel(detail, { now: T0 + 20_000 }).nodes;
    const pending = pick(nodes, (n) => n.meta.pendingDecision === true && n.meta.ocrConfirm !== true);
    expect(nodeToWizardStep('PLAYBOOK_4_ESTATE', pending)).toBe('estate-settle');
  });
});
