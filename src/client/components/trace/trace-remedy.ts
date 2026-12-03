import type { PlaybookType, RunDetailResponse } from '@shared/types';
// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { explainErrorCode, isKnownErrorCode } from '../../lib/copy/error-explainer';
import { compensationLabel } from '../../lib/copy/saga-labels';
import type { Pb1StepId, Pb2StepId, Pb3StepId, Pb4StepId } from '../../navigation/playbook-steps';
import { buildTraceModel } from './trace-model';
import { stepRangeText } from './trace-nodes';
import { joinSentences, lowerFirst, splitSentences } from './trace-text';
import { formatDuration } from './trace-time';
import type { TraceModel, TraceNode } from './trace-types';

/**
 * What a person can do about a card that went wrong, and which screen of the ticket's workflow shows the same thing.
 * The advice follows what the system really does (src/server/engine/saga-orchestrator.ts, approval-service.ts):
 * - a step that fails stops the run and undoes every earlier step, from the last one back to the first;
 * - a run that rolled back is final: signing again only replays the first decision, and a run that is not waiting for a
 *   decision refuses a new one. The ticket goes back to "Chờ duyệt" so that staff see it, but the run takes no decision;
 * - so there is no "try again" for the run. The way forward is to find the cause, open a new ticket if the customer still
 *   needs the work, or report the code to the technical team.
 * Nothing here writes anything: it only reads the model and returns words.
 */

export interface FailureExplanation {
  /** Why it went wrong, in plain words (from `explainErrorCode`). Never holds the code. */
  cause: string;
  /** What the system did about it: what it undid, what it did not run, where the ticket stands now. */
  whatHappened: string;
  /** What the staff member can do, one sentence each. Never empty. */
  nextSteps: string[];
  /** The screen of the workflow that shows this card, when there is one. */
  openStep?: { playbook: PlaybookType; stepId: string };
}

/* ------------------------------------------------------------------ small helpers */

const RUN_IS_FINAL = 'Lượt xử lý này đã dừng và không ký duyệt lại được.';
const OPEN_NEW_TICKET = 'Nếu khách vẫn cần xử lý, hãy mở ticket mới.';
const REPORT_WITH_CODE = 'Nếu lỗi lặp lại, báo bộ phận kỹ thuật kèm mã lỗi bên dưới.';

/** What to do after a run stopped for good, when the cause gives no more specific advice. */
const AFTER_STOP: readonly string[] = [RUN_IS_FINAL, OPEN_NEW_TICKET, REPORT_WITH_CODE];

function isModel(source: TraceModel | RunDetailResponse): source is TraceModel {
  return 'nodes' in source && 'edges' in source;
}

/** The names of the steps the system undid, from the last step back to the first. */
function undoneStepNames(model: TraceModel): string[] {
  return model.nodes
    .filter((n) => n.kind === 'ROLLBACK')
    .sort((a, b) => (b.meta.stepIndex ?? 0) - (a.meta.stepIndex ?? 0))
    .map((n) => lowerFirst(compensationLabel(n.meta.compensateAction)));
}

/** "4 bước còn lại (bước 4 đến 7) không được thực hiện." Empty when every step ran. */
function notRunSentence(model: TraceModel): string {
  const group = model.nodes.find((n) => n.kind === 'SAGA_STEP' && n.status === 'SKIPPED');
  const indexes = group?.meta.stepIndexes ?? [];
  if (indexes.length === 0) return '';
  const range = lowerFirst(stepRangeText(indexes));
  return indexes.length === 1 ? `${range} không được thực hiện.` : `${indexes.length} bước còn lại (${range}) không được thực hiện.`;
}

/** Where the ticket stands after a run stopped. A child ticket shares the parent's ticket, which it does not move. */
function ticketStandsSentence(model: TraceModel): string {
  if (model.run.status !== 'ROLLED_BACK') return '';
  return model.run.parentRunId === null
    ? 'Ticket hiện lại ở trạng thái "Chờ duyệt" để nhân viên biết còn việc, nhưng lượt xử lý này không nhận quyết định nữa.'
    : 'Lượt xử lý này không nhận quyết định nữa.';
}

/** Why the run stopped, in a clause that continues "...được hoàn lại vì": the step that failed, or the link that ran out. */
function stopReason(model: TraceModel): string {
  const failed = model.nodes.find((n) => n.kind === 'SAGA_STEP' && n.status === 'FAILED');
  if (failed) return `bước ${failed.meta.stepIndex} gặp sự cố`;
  if (model.nodes.some((n) => n.kind === 'WAIT_CUSTOMER' && n.status === 'FAILED')) return 'khách không xác thực kịp trong 30 phút';
  return 'một bước sau gặp sự cố';
}

/* ------------------------------------------------------------------ the workflow screen of a card */

type StepPick<Id extends string> = (node: TraceNode) => Id;

const PB1_STEP: Readonly<Record<'summary' | 'approval' | 'saga' | 'final', Pb1StepId>> = {
  summary: 'case-summary',
  approval: 'policy-approval',
  saga: 'saga-handoff',
  final: 'final-result',
};
const PB2_STEP: Readonly<Record<'ocr' | 'reconcile' | 'saga', Pb2StepId>> = {
  ocr: 'bill-vision',
  reconcile: 'reconcile-approval',
  saga: 'saga-audit',
};
const PB3_STEP: Readonly<Record<'trail' | 'freeze' | 'saga', Pb3StepId>> = {
  trail: 'money-trail',
  freeze: 'freeze-scope',
  saga: 'saga-incident',
};
const PB4_STEP: Readonly<Record<'intake' | 'hold' | 'notary' | 'settle', Pb4StepId>> = {
  intake: 'estate-intake',
  hold: 'estate-hold',
  notary: 'estate-notary',
  settle: 'estate-settle',
};

/** Steps of the first part of the inheritance workflow (a reversible hold) and of the second (the payout). */
const ESTATE_HOLD_ACTIONS: ReadonlySet<string> = new Set([
  'FREEZE_ESTATE_HOLD',
  'SUSPEND_AUTO_DEBITS_GROUP_2_3',
  'HOLD_LOANS_AND_DISPUTES_GROUP_1_4',
  'RELEASE_ESTATE_OUTBOX',
]);
const ESTATE_SETTLE_ACTIONS: ReadonlySet<string> = new Set([
  'LIQUIDATE_SAVINGS_TO_ESTATE',
  'DEDUCT_PARTNER_LOANS_WITHIN_ESTATE',
  'CANCEL_AUTO_DEBITS_AND_TOKENS',
  'PAY_NET_ESTATE_AND_CLOSE',
]);

/** A decision is for the payout when it submits to Hội sở or approves a plan that liquidates the estate. */
function isPayoutDecision(node: TraceNode): boolean {
  if (node.meta.decision === 'SUBMIT_TO_HQ_LEGAL') return true;
  return node.meta.decision === 'APPROVED' && (node.meta.plan ?? []).some((name) => ESTATE_SETTLE_ACTIONS.has(name));
}

const pickPb1: StepPick<Pb1StepId> = (node) => {
  if (node.kind === 'HUMAN_DECISION') return PB1_STEP.approval;
  if (node.kind === 'WAIT_CUSTOMER' || node.kind === 'ROLLBACK') return PB1_STEP.saga;
  if (node.kind === 'SAGA_STEP') return node.meta.actionName === 'AUDIT_AND_CLOSE_TICKET' ? PB1_STEP.final : PB1_STEP.saga;
  return PB1_STEP.summary;
};

const pickPb2: StepPick<Pb2StepId> = (node) => {
  if (node.meta.ocrConfirm === true || node.meta.taskType === 'VISION_FORENSICS') return PB2_STEP.ocr;
  if (node.kind === 'SAGA_STEP' || node.kind === 'ROLLBACK' || node.kind === 'WAIT_CUSTOMER') return PB2_STEP.saga;
  return PB2_STEP.reconcile;
};

const pickPb3: StepPick<Pb3StepId> = (node) => {
  if (node.kind === 'SAGA_STEP' || node.kind === 'ROLLBACK' || node.kind === 'WAIT_CUSTOMER') return PB3_STEP.saga;
  if (node.kind === 'HUMAN_DECISION' || node.meta.taskType === 'COPILOT_SYNTHESIS') return PB3_STEP.freeze;
  return PB3_STEP.trail;
};

const pickPb4: StepPick<Pb4StepId> = (node) => {
  if (node.meta.visionTarget === 'PB4_NOTARIZED') return PB4_STEP.notary;
  if (node.meta.visionTarget === 'PB4_DEATH_CERT' || node.meta.taskType === 'VISION_FORENSICS') return PB4_STEP.intake;
  if (node.kind === 'HUMAN_DECISION') {
    if (node.meta.ocrConfirm === true) return PB4_STEP.intake;
    return isPayoutDecision(node) || node.meta.payout === true ? PB4_STEP.settle : PB4_STEP.hold;
  }
  if (node.kind === 'SAGA_STEP' || node.kind === 'ROLLBACK') {
    const action = node.meta.actionName ?? '';
    if (ESTATE_SETTLE_ACTIONS.has(action)) return PB4_STEP.settle;
    if (ESTATE_HOLD_ACTIONS.has(action)) return PB4_STEP.hold;
    return PB4_STEP.hold;
  }
  if (node.kind === 'WAIT_CUSTOMER') return PB4_STEP.hold;
  if (node.meta.taskType === 'COPILOT_SYNTHESIS') return PB4_STEP.hold;
  return PB4_STEP.intake;
};

/**
 * The screen of the playbook's workflow that shows this card (an id from `navigation/playbook-steps.ts`), or null for a
 * card that stands for another ticket. E.g. a lookup opens the first screen, a step of "Tiến độ thực hiện" the screen
 * with the progress, a staff decision the screen where it is signed, an OCR job the scanning screen.
 */
export function nodeToWizardStep(playbook: PlaybookType, node: TraceNode): string | null {
  if (node.kind === 'CHILD_RUN' || node.kind === 'PARENT_RUN') return null;
  switch (playbook) {
    case 'PLAYBOOK_1_CONSOLIDATION':
      return pickPb1(node);
    case 'PLAYBOOK_2_RECONCILE':
      return pickPb2(node);
    case 'PLAYBOOK_3_SCAM_FREEZE':
      return pickPb3(node);
    case 'PLAYBOOK_4_ESTATE':
      return pickPb4(node);
  }
}

/* ------------------------------------------------------------------ what went wrong and what to do */

function withStep(explanation: Omit<FailureExplanation, 'openStep'>, model: TraceModel, node: TraceNode): FailureExplanation {
  const stepId = nodeToWizardStep(model.run.playbook, node);
  return stepId ? { ...explanation, openStep: { playbook: model.run.playbook, stepId } } : explanation;
}

/**
 * Advice for a run that stopped for good. A cause the table knows brings its own advice (for a step of "Tiến độ thực
 * hiện" it already ends with "không ký duyệt lại được ... mở ticket mới ... báo bộ phận kỹ thuật"); a cause it does not
 * know gets the common closing advice. Either way the staff member is told that the run is final.
 */
function adviceAfterStop(code: string | null): string[] {
  if (!isKnownErrorCode(code)) {
    return ['Chưa rõ nguyên nhân cụ thể: xem các dòng Audit log quanh thời điểm lỗi.', ...AFTER_STOP];
  }
  const own = splitSentences(explainErrorCode(code).nextStep);
  return own.some((s) => /không ký duyệt lại được/i.test(s)) ? own : [...own, RUN_IS_FINAL];
}

function explainFailedStep(node: TraceNode, model: TraceModel): FailureExplanation {
  const known = explainErrorCode(node.errorCode);
  const undone = undoneStepNames(model);
  const whatHappened = joinSentences(
    'Bước này không làm được nên hệ thống dừng lại',
    undone.length > 0
      ? `Hệ thống đã tự hoàn lại ${undone.length} bước đã làm trước đó, từ bước sau về bước trước: ${undone.join('; ')}`
      : 'Chưa có bước nào trước đó cần hoàn lại',
    notRunSentence(model),
    ticketStandsSentence(model),
  );
  return withStep({ cause: known.cause, whatHappened, nextSteps: adviceAfterStop(node.errorCode) }, model, node);
}

function explainFailedTask(node: TraceNode, model: TraceModel): FailureExplanation {
  const known = explainErrorCode(node.errorCode);
  const attempts = node.meta.attempts ?? 0;
  let whatHappened: string;
  if (node.meta.taskType === 'VISION_FORENSICS') {
    whatHappened = 'Không có kết quả OCR nào được lưu. Dữ liệu của ticket chưa bị thay đổi.';
  } else if (node.meta.taskType === 'COPILOT_SYNTHESIS') {
    whatHappened = 'Chưa có tóm tắt của AI. Nhân viên vẫn xem được kết quả tra cứu và ký duyệt bình thường.';
  } else if (node.meta.taskStatus === 'DEAD_LETTERED') {
    whatHappened = joinSentences(
      attempts > 1 ? `Hệ thống đã thử ${attempts} lần nhưng vẫn lỗi nên dừng thử lại` : 'Hệ thống gặp lỗi nên dừng tác vụ này',
      'Dữ liệu của ticket chưa bị thay đổi',
    );
  } else {
    whatHappened = joinSentences(
      'Lệnh bị chặn trước khi lấy dữ liệu nên không có dữ liệu nào được trả về hay thay đổi',
      node.errorCode === 'ERR_FINQL_OUT_OF_TICKET_SCOPE' ? 'Lần chặn này đã được ghi vào Audit log để bộ phận bảo mật xem lại' : '',
    );
  }
  return withStep({ cause: known.cause, whatHappened, nextSteps: splitSentences(known.nextStep) }, model, node);
}

function explainCustomerWait(node: TraceNode, model: TraceModel): FailureExplanation {
  const known = explainErrorCode(node.errorCode);
  if (node.errorCode === 'ERR_LOCKED_FRAUD') {
    return withStep(
      {
        cause: known.cause,
        whatHappened:
          'Khách không xác thực tiếp được. Các bước đã làm vẫn giữ nguyên và chưa được hoàn lại, ticket vẫn ở trạng thái chờ khách.',
        nextSteps: [
          ...splitSentences(known.nextStep),
          'Màn hình này chưa có thao tác mở lại liên kết: báo bộ phận kỹ thuật kèm mã lỗi bên dưới.',
        ],
      },
      model,
      node,
    );
  }
  const undone = undoneStepNames(model);
  const whatHappened = joinSentences(
    'Khách không xác thực kịp trong 30 phút',
    undone.length > 0
      ? `Hệ thống đã tự hoàn lại ${undone.length} bước đã làm, từ bước sau về bước trước: ${undone.join('; ')}`
      : 'Chưa có bước nào cần hoàn lại',
    ticketStandsSentence(model),
  );
  return withStep(
    {
      cause: known.cause,
      whatHappened,
      nextSteps: ['Liên hệ khách để biết vì sao chưa xác thực.', RUN_IS_FINAL, 'Nếu khách vẫn muốn hợp nhất ví, hãy mở ticket mới.'],
    },
    model,
    node,
  );
}

/**
 * Cause, what the system did and what to do, for a card that went wrong; null for a card with nothing to explain.
 * Covers a job or step that failed, the customer link that expired or was locked, a step that was undone, the undo
 * itself, and steps that never ran. `source` is the model, or the run detail it is built from.
 */
export function explainFailure(node: TraceNode, source: TraceModel | RunDetailResponse): FailureExplanation | null {
  const model = isModel(source) ? source : buildTraceModel(source);

  if (node.status === 'FAILED') {
    if (node.kind === 'SAGA_STEP') return explainFailedStep(node, model);
    if (node.kind === 'WAIT_CUSTOMER') return explainCustomerWait(node, model);
    if (node.kind === 'TASK') return explainFailedTask(node, model);
    return null;
  }

  if (node.status === 'ROLLED_BACK' && node.kind === 'SAGA_STEP') {
    const undo = node.meta.compensateAction
      ? `Việc đã làm để hoàn lại: ${lowerFirst(compensationLabel(node.meta.compensateAction))}`
      : 'Bước này không có việc hoàn lại riêng';
    return withStep(
      {
        cause: `Bước này đã làm xong rồi được hoàn lại vì ${stopReason(model)}.`,
        whatHappened: joinSentences(undo),
        nextSteps: ['Không cần làm gì thêm cho bước này.', 'Xem nguyên nhân ở ô gặp sự cố rồi làm theo gợi ý ở đó.'],
      },
      model,
      node,
    );
  }

  if (node.kind === 'ROLLBACK') {
    const took = node.durationMs !== null && node.durationMs > 0 ? `, mất ${formatDuration(node.durationMs)}` : '';
    return withStep(
      {
        cause: `Hệ thống tự hoàn lại bước ${node.meta.stepIndex} để đưa mọi thứ về như ban đầu, vì ${stopReason(model)}.`,
        whatHappened: joinSentences(`Việc hoàn lại: ${lowerFirst(compensationLabel(node.meta.compensateAction))}${took}`),
        nextSteps: ['Không cần làm gì thêm cho bước này.', 'Xem nguyên nhân ở ô gặp sự cố rồi làm theo gợi ý ở đó.'],
      },
      model,
      node,
    );
  }

  if (node.status === 'SKIPPED' && node.kind === 'SAGA_STEP') {
    return withStep(
      {
        cause: 'Các bước này không chạy vì bước trước đã dừng.',
        whatHappened: joinSentences(notRunSentence(model) || 'Các bước này không được thực hiện'),
        nextSteps: ['Không cần làm gì: các bước này sẽ không chạy trong lượt xử lý này.'],
      },
      model,
      node,
    );
  }

  return null;
}
