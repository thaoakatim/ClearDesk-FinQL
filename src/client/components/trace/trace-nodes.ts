import type {
  ActorRole,
  Approval,
  ChildRunSummary,
  CustomerHandoff,
  Run,
  RunStatus,
  SagaStep,
  Task,
  TaskStatus,
  VisionResult,
  VisionTarget,
} from '@shared/types';
// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { compensationLabel, sagaStepShortLabel } from '../../lib/copy/saga-labels';
import {
  decisionCardLabel,
  FINQL_VERB_CARD_LABELS,
  finqlVerbOf,
  GENERIC_VISION_LABEL,
  isVisionTarget,
  SIDE_QUERY_LABELS,
  taskSourceInfo,
  taskTypeLabel,
  VISION_TARGET_CARD_LABELS,
} from '../../lib/copy/task-labels';
import { PLAYBOOK_NAMES, ROLE_NAMES } from '../../lib/copy/terms';
import { lowerFirst } from './trace-text';
import { span, toMs } from './trace-time';
import { HANDOFF_VALID_MS, type TraceActor, type TraceNode, type TraceStatus } from './trace-types';

/**
 * Builders of the cards of the trace diagram: one function per kind of card. Each reads only the facts a card needs
 * (times, status, error code, ids); a task's `result_payload` is never read, so no personal value can reach a card.
 */

/* ------------------------------------------------------------------ ids of the cards */

export const nodeIdForTask = (taskId: string): string => `task:${taskId}`;
export const nodeIdForStep = (stepId: string): string => `step:${stepId}`;
export const nodeIdForStepGroup = (firstStepId: string): string => `steps:${firstStepId}`;
export const nodeIdForUndo = (stepId: string): string => `undo:${stepId}`;
export const nodeIdForApproval = (approvalId: string): string => `approval:${approvalId}`;
export const nodeIdForOcrConfirm = (visionTaskId: string): string => `ocr-confirm:${visionTaskId}`;
export const nodeIdForHandoff = (handoffId: string): string => `handoff:${handoffId}`;
export const nodeIdForRun = (runId: string): string => `run:${runId}`;
export const PENDING_DECISION_NODE_ID = 'pending:decision';

/** The action name of the step that hands the customer their link. The wait for the customer follows it. */
export const HANDOFF_STEP_ACTION = 'STAGE_HANDOFF_PENDING_PHONE';

/* ------------------------------------------------------------------ small helpers */

type NodeInit = Omit<TraceNode, 'column' | 'lane' | 'row' | 'isCurrent'>;

function makeNode(init: NodeInit): TraceNode {
  return { ...init, column: 0, lane: 0, row: 0, isCurrent: false };
}

function readString(payload: Record<string, unknown> | null, key: string): string | null {
  const value = payload?.[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

/** How a staff role is called on screen; a role outside the two staff roles reads "Nhân viên". */
export function roleNameOf(role: ActorRole | string | null | undefined): string {
  return role === 'CSKH_TIER1' || role === 'RISK_OPS_TIER2' ? ROLE_NAMES[role] : 'Nhân viên';
}

/* ------------------------------------------------------------------ tasks */

const ACTIVE_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>(['QUEUED', 'VALIDATING', 'RUNNING', 'RETRYING']);

/** A job that has not reached an end state: waiting its turn, being checked, running or being retried. */
export function isActiveTask(task: Task): boolean {
  return ACTIVE_TASK_STATUSES.has(task.status);
}

function taskActor(type: string): TraceActor {
  switch (type) {
    case 'VISION_FORENSICS':
    case 'COPILOT_SYNTHESIS':
      return 'AI';
    case 'CUSTOMER_HANDOFF_WAIT':
      return 'CUSTOMER';
    default:
      return 'SYSTEM';
  }
}

function taskTraceStatus(task: Task): TraceStatus {
  switch (task.status) {
    case 'SUCCEEDED':
      return 'DONE';
    case 'QUEUED':
      return 'PENDING';
    case 'VALIDATING':
    case 'RUNNING':
    case 'RETRYING':
      return 'RUNNING';
    case 'FAILED_VALIDATION':
    case 'DEAD_LETTERED':
      return 'FAILED';
    case 'WAITING_HUMAN':
      // An OCR reading that waits for confirmation is finished work: the wait is the card of the staff confirmation.
      return task.task_type === 'VISION_FORENSICS' ? 'DONE' : 'WAITING';
    case 'WAITING_CUSTOMER':
      return 'WAITING';
  }
}

/** The paper an OCR job read: written on the job when it started, else read from the OCR result. */
export function visionTargetOf(task: Task, result: VisionResult | undefined): VisionTarget | null {
  const fromInput = task.input_payload?.target;
  if (isVisionTarget(fromInput)) return fromInput;
  return result && isVisionTarget(result.target) ? result.target : null;
}

function taskLabel(task: Task, source: string | null, target: VisionTarget | null): string {
  switch (task.task_type) {
    case 'FINQL_QUERY': {
      if (source === 'COPILOT_CHAT' || source === 'FINQL_CONSOLE') return SIDE_QUERY_LABELS[source];
      const verb = finqlVerbOf(task.compiled_finql);
      return verb ? FINQL_VERB_CARD_LABELS[verb] : taskTypeLabel(task.task_type);
    }
    case 'VISION_FORENSICS':
      return target ? VISION_TARGET_CARD_LABELS[target] : GENERIC_VISION_LABEL;
    default:
      return taskTypeLabel(task.task_type);
  }
}

export interface TaskNodeContext {
  /** The clock the open waits are measured against, in ms. */
  now: number;
  /** OCR results of the run by job id. */
  visionByTask: ReadonlyMap<string, VisionResult>;
}

/** One card for one row of `tasks`. */
export function buildTaskNode(task: Task, ctx: TaskNodeContext): TraceNode {
  const source = readString(task.input_payload, 'source');
  const sourceInfo = taskSourceInfo(source);
  const result = ctx.visionByTask.get(task.task_id);
  const target = task.task_type === 'VISION_FORENSICS' ? visionTargetOf(task, result) : null;
  const status = taskTraceStatus(task);
  const finished = status === 'DONE' || status === 'FAILED';
  const startedAt = task.started_at ?? task.created_at;
  // `completed_at` of a job that is back in the queue belongs to an earlier try: it is not the end of this card.
  const endedAt = finished ? task.completed_at : null;
  let durationMs = span(toMs(startedAt), toMs(endedAt));
  if (durationMs === null && finished && task.latency_ms !== null) durationMs = Math.max(0, task.latency_ms);

  return makeNode({
    id: nodeIdForTask(task.task_id),
    displayId: task.task_id,
    kind: 'TASK',
    label: taskLabel(task, source, target),
    actor: taskActor(task.task_type),
    status,
    startedAt,
    endedAt,
    durationMs,
    waitedMs: status === 'PENDING' ? span(toMs(task.created_at), ctx.now) : null,
    errorCode: status === 'FAILED' ? (task.error_code ?? 'ERR_WORKER_EXECUTION') : null,
    ref: { taskId: task.task_id },
    meta: {
      taskType: task.task_type,
      taskStatus: task.status,
      finqlVerb: task.task_type === 'FINQL_QUERY' ? finqlVerbOf(task.compiled_finql) : null,
      source,
      side: sourceInfo?.side === true,
      attempts: task.attempt_count,
      ...(target ? { visionTarget: target } : {}),
      ...(task.task_type === 'COPILOT_SYNTHESIS' && task.result_payload?.superseded === true ? { superseded: true } : {}),
    },
  });
}

/* ------------------------------------------------------------------ steps of "Tiến độ thực hiện" */

/** A step that ran (or is running, or was undone) has its own card. Steps that never started share one card. */
export function stepHasOwnCard(step: SagaStep): boolean {
  return step.status !== 'PENDING' && step.status !== 'SKIPPED';
}

function stepTraceStatus(status: SagaStep['status']): TraceStatus {
  switch (status) {
    case 'SUCCEEDED':
      return 'DONE';
    case 'RUNNING':
      return 'RUNNING';
    case 'FAILED':
      return 'FAILED';
    case 'COMPENSATING':
    case 'COMPENSATED':
      return 'ROLLED_BACK';
    case 'SKIPPED':
      return 'SKIPPED';
    case 'PENDING':
      return 'PENDING';
  }
}

/** One card for one step that ran. `task` is the row of `tasks` the step points at, when there is one. */
export function buildStepNode(step: SagaStep, task: Task | undefined): TraceNode {
  const status = stepTraceStatus(step.status);
  const startedAt = step.started_at ?? task?.started_at ?? null;
  // The end time of an undone step was overwritten by the undo, so it says nothing about how long the step itself took.
  const endedAt = status === 'DONE' || status === 'FAILED' ? step.completed_at : null;
  return makeNode({
    id: nodeIdForStep(step.step_id),
    displayId: step.step_id,
    kind: 'SAGA_STEP',
    label: `Bước ${step.step_index}: ${sagaStepShortLabel(step.action_name)}`,
    actor: 'SYSTEM',
    status,
    startedAt,
    endedAt,
    durationMs: span(toMs(startedAt), toMs(endedAt)),
    waitedMs: null,
    errorCode: status === 'FAILED' ? (step.error_code ?? 'ERR_SAGA_STEP_FAILED') : null,
    ref: { stepId: step.step_id, ...(task ? { taskId: task.task_id } : {}) },
    meta: {
      stepIndex: step.step_index,
      actionName: step.action_name,
      compensateAction: step.compensate_action,
      ...(task ? { taskType: task.task_type, taskStatus: task.status, attempts: task.attempt_count } : {}),
    },
  });
}

/** "Bước 5", "Bước 5 và 6", "Bước 5 đến 7", or "Bước 1, 4 và 5" when the numbers are not in a row. */
export function stepRangeText(indexes: readonly number[]): string {
  const sorted = [...indexes].sort((a, b) => a - b);
  if (sorted.length === 0) return 'Các bước còn lại';
  if (sorted.length === 1) return `Bước ${sorted[0]}`;
  const inARow = sorted.every((value, i) => i === 0 || value === sorted[i - 1] + 1);
  if (!inARow) return `Bước ${sorted.slice(0, -1).join(', ')} và ${sorted[sorted.length - 1]}`;
  return sorted.length === 2 ? `Bước ${sorted[0]} và ${sorted[1]}` : `Bước ${sorted[0]} đến ${sorted[sorted.length - 1]}`;
}

/**
 * One card for the steps that never started. `halted` is true once a step failed or was undone: they will not run any
 * more ("Không thực hiện"); otherwise they still wait for their turn ("Chưa đến lượt").
 */
export function buildStepGroupNode(steps: readonly SagaStep[], halted: boolean): TraceNode {
  const sorted = [...steps].sort((a, b) => a.step_index - b.step_index);
  const first = sorted[0];
  const indexes = sorted.map((s) => s.step_index);
  const range = stepRangeText(indexes);
  return makeNode({
    id: nodeIdForStepGroup(first.step_id),
    displayId: sorted.length > 1 ? `${first.step_id} (+${sorted.length - 1})` : first.step_id,
    kind: 'SAGA_STEP',
    label: sorted.length === 1 ? `${range}: ${sagaStepShortLabel(first.action_name)}` : range,
    actor: 'SYSTEM',
    status: halted ? 'SKIPPED' : 'PENDING',
    startedAt: null,
    endedAt: null,
    durationMs: null,
    waitedMs: null,
    errorCode: null,
    ref: { stepId: first.step_id },
    meta: { stepIndex: first.step_index, stepIndexes: indexes, actionName: first.action_name, compensateAction: first.compensate_action },
  });
}

/** The card for undoing one step. It starts when the previous undo (or the step that stopped) ended. */
export function buildRollbackNode(step: SagaStep, startedAt: string | null): TraceNode {
  const undoing = step.status === 'COMPENSATING';
  const endedAt = undoing ? null : step.completed_at;
  return makeNode({
    id: nodeIdForUndo(step.step_id),
    displayId: step.step_id,
    kind: 'ROLLBACK',
    label: `Hoàn lại bước ${step.step_index}: ${lowerFirst(compensationLabel(step.compensate_action))}`,
    actor: 'SYSTEM',
    status: undoing ? 'RUNNING' : 'DONE',
    startedAt: startedAt ?? endedAt,
    endedAt,
    durationMs: span(toMs(startedAt), toMs(endedAt)),
    waitedMs: null,
    errorCode: null,
    ref: { stepId: step.step_id },
    meta: {
      stepIndex: step.step_index,
      actionName: step.action_name,
      compensateAction: step.compensate_action,
      undoesStepId: step.step_id,
    },
  });
}

/* ------------------------------------------------------------------ staff and customer */

/** One card for one signed decision. It happens in an instant; `waitedMs` is filled in once the arrows are known. */
export function buildApprovalNode(approval: Approval): TraceNode {
  const roleName = roleNameOf(approval.approver_role);
  return makeNode({
    id: nodeIdForApproval(approval.approval_id),
    displayId: approval.approval_id,
    kind: 'HUMAN_DECISION',
    label: decisionCardLabel(approval.decision, roleName),
    actor: 'STAFF',
    status: 'DONE',
    startedAt: approval.signed_at,
    endedAt: approval.signed_at,
    durationMs: 0,
    waitedMs: null,
    errorCode: null,
    ref: { approvalId: approval.approval_id },
    meta: {
      decision: approval.decision,
      approverId: approval.approver_id,
      approverRoleName: roleName,
      plan: Array.isArray(approval.approved_plan_json) ? approval.approved_plan_json : [],
    },
  });
}

/** A decision that is still waited for ("Chờ nhân viên ký duyệt"). It starts when the case was ready for the decision. */
export function buildPendingDecisionNode(opts: { readyAt: string | null; now: number; waitingFor: string }): TraceNode {
  return makeNode({
    id: PENDING_DECISION_NODE_ID,
    displayId: '(chưa có mã)',
    kind: 'HUMAN_DECISION',
    label: `Chờ ${opts.waitingFor} ký duyệt`,
    actor: 'STAFF',
    status: 'WAITING',
    startedAt: opts.readyAt,
    endedAt: null,
    durationMs: null,
    waitedMs: span(toMs(opts.readyAt), opts.now),
    errorCode: null,
    ref: {},
    meta: { pendingDecision: true, waitingFor: opts.waitingFor },
  });
}

/** The staff confirmation of an OCR reading: done when `result.confirmedAt` is known, else waited for. */
export function buildOcrConfirmNode(visionTask: Task, result: VisionResult | undefined, now: number): TraceNode | null {
  const confirmedAt = result?.confirmedAt ?? null;
  const pending = visionTask.status === 'WAITING_HUMAN';
  if (!confirmedAt && !pending) return null;
  const readyAt = visionTask.completed_at ?? visionTask.started_at ?? visionTask.created_at;
  const base = {
    id: nodeIdForOcrConfirm(visionTask.task_id),
    displayId: visionTask.task_id,
    kind: 'HUMAN_DECISION' as const,
    actor: 'STAFF' as const,
    errorCode: null,
    ref: { taskId: visionTask.task_id },
  };
  if (confirmedAt) {
    return makeNode({
      ...base,
      label: 'Nhân viên xác nhận OCR',
      status: 'DONE',
      startedAt: confirmedAt,
      endedAt: confirmedAt,
      durationMs: 0,
      waitedMs: null,
      meta: { ocrConfirm: true, approverId: result?.confirmedBy ?? undefined, visionTarget: result?.target },
    });
  }
  return makeNode({
    ...base,
    label: 'Chờ nhân viên xác nhận OCR',
    status: 'WAITING',
    startedAt: readyAt,
    endedAt: null,
    durationMs: null,
    waitedMs: span(toMs(readyAt), now),
    meta: { ocrConfirm: true, pendingDecision: true, waitingFor: 'nhân viên', visionTarget: result?.target },
  });
}

/** The wait for the customer to verify the new phone number, from the step that handed them the link. */
export function buildHandoffNode(handoff: CustomerHandoff, stageStep: SagaStep | undefined, now: number): TraceNode {
  const expiresMs = toMs(handoff.expires_at);
  const pending = handoff.status === 'PENDING';
  // The link is made inside the step that hands it over. A step that was undone has the time of the undo as its end, so
  // its start (a few ms before the link was made) is the best time left; `expires_at` moves when "Mô phỏng hết hạn" is used.
  const stageStart = stageStep ? (stageStep.status === 'SUCCEEDED' ? (stageStep.completed_at ?? stageStep.started_at) : stageStep.started_at) : null;
  const startedAt = stageStart ?? (pending && expiresMs !== null ? new Date(expiresMs - HANDOFF_VALID_MS).toISOString() : null);
  const status: TraceStatus =
    handoff.status === 'PENDING'
      ? 'WAITING'
      : handoff.status === 'VERIFIED'
        ? 'DONE'
        : handoff.status === 'CANCELLED'
          ? 'SKIPPED'
          : 'FAILED';
  const endedAt = handoff.status === 'VERIFIED' || handoff.status === 'EXPIRED' || handoff.status === 'CANCELLED' ? handoff.completed_at : null;
  const waitedMs =
    handoff.status === 'LOCKED_FRAUD' ? null : span(toMs(startedAt), pending ? now : toMs(endedAt));
  return makeNode({
    id: nodeIdForHandoff(handoff.handoff_id),
    displayId: handoff.handoff_id,
    kind: 'WAIT_CUSTOMER',
    label: 'Khách xác thực SĐT mới',
    actor: 'CUSTOMER',
    status,
    startedAt,
    endedAt,
    durationMs: null,
    waitedMs,
    errorCode: handoff.status === 'EXPIRED' ? 'ERR_HANDOFF_EXPIRED' : handoff.status === 'LOCKED_FRAUD' ? 'ERR_LOCKED_FRAUD' : null,
    ref: { handoffId: handoff.handoff_id },
    meta: { handoffStatus: handoff.status, expiresAt: handoff.expires_at },
  });
}

/* ------------------------------------------------------------------ other tickets of the same case */

function childTraceStatus(status: RunStatus): TraceStatus {
  switch (status) {
    case 'COMPLETED':
    case 'ESCALATED_SCAM':
      return 'DONE';
    case 'ROLLED_BACK':
    case 'BLOCKED_POLICY':
      return 'FAILED';
    case 'WAITING_HUMAN':
    case 'WAITING_CUSTOMER':
      return 'WAITING';
    case 'INVESTIGATING':
    case 'EXECUTING_SAGA':
      return 'RUNNING';
  }
}

/** The ticket this one was handed over from. Its own steps are not part of this diagram: the card is a link. */
export function buildParentNode(run: Run): TraceNode | null {
  if (!run.parent_run_id) return null;
  return makeNode({
    id: nodeIdForRun(run.parent_run_id),
    displayId: run.parent_run_id,
    kind: 'PARENT_RUN',
    label: 'Ticket gốc',
    actor: 'SYSTEM',
    status: 'DONE',
    startedAt: run.created_at,
    endedAt: run.created_at,
    durationMs: 0,
    waitedMs: null,
    errorCode: null,
    ref: { runId: run.parent_run_id },
    meta: {},
  });
}

/** A ticket this one handed over to. The card is a link to it. */
export function buildChildNode(child: ChildRunSummary): TraceNode {
  return makeNode({
    id: nodeIdForRun(child.run_id),
    displayId: child.run_id,
    kind: 'CHILD_RUN',
    label: `Ticket chuyển cấp: ${PLAYBOOK_NAMES[child.playbook_type]}`,
    actor: 'SYSTEM',
    status: childTraceStatus(child.status),
    startedAt: child.created_at,
    endedAt: child.created_at,
    durationMs: 0,
    waitedMs: null,
    errorCode: null,
    ref: { runId: child.run_id },
    meta: { runStatus: child.status, playbook: child.playbook_type },
  });
}
