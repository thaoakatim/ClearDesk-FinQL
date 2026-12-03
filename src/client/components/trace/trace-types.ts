import type {
  Approval,
  HandoffStatus,
  PlaybookType,
  RunStatus,
  TaskStatus,
  TaskType,
  VisionTarget,
} from '@shared/types';
// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import type { FinqlVerb } from '../../lib/copy/task-labels';

/**
 * Types of the trace diagram of "Tasks & Audit log" (plan 05, task 4). The diagram is a picture of one ticket's run:
 * one card per job (a lookup, an AI text, a step, a staff decision, the wait for the customer), arrows for the order
 * they ran in, one row per who did it. Everything here is plain data: no React, no DOM.
 */

export type TraceNodeKind =
  | 'TASK'
  | 'SAGA_STEP'
  | 'HUMAN_DECISION'
  | 'WAIT_CUSTOMER'
  | 'CHILD_RUN'
  | 'PARENT_RUN'
  | 'ROLLBACK';

/** Who did the job. One row of the diagram each, in this order. */
export type TraceActor = 'SYSTEM' | 'AI' | 'STAFF' | 'CUSTOMER';

export type TraceStatus = 'DONE' | 'RUNNING' | 'WAITING' | 'FAILED' | 'ROLLED_BACK' | 'SKIPPED' | 'PENDING';

/**
 * Why an arrow exists:
 * - DEPENDS: the job needs the other one (a column of the database, or the OCR confirmation that started a lookup);
 * - SEQUENCE: it ran after the other one (order of the steps, or order in time);
 * - DECISION: it goes into or out of a staff decision;
 * - ESCALATION: it links a ticket with the ticket it was handed over from or to;
 * - COMPENSATE: the system undoes a step, from the step that stopped back to the first one.
 */
export type TraceEdgeKind = 'DEPENDS' | 'SEQUENCE' | 'DECISION' | 'ESCALATION' | 'COMPENSATE';

/** Ids of the rows this card stands for, so the detail panel can find the rest of the data. */
export interface TraceNodeRef {
  taskId?: string;
  stepId?: string;
  approvalId?: string;
  handoffId?: string;
  runId?: string;
}

/** Facts the remedy, the narrative and the "open the related screen" button read. Never a payload or a personal value. */
export interface TraceNodeMeta {
  taskType?: TaskType;
  taskStatus?: TaskStatus;
  finqlVerb?: FinqlVerb | null;
  /** `input_payload.source` of the job. */
  source?: string | null;
  /** The job was asked from the assistant or FinQL Console and never leads on to the next step of the ticket. */
  side?: boolean;
  attempts?: number;
  visionTarget?: VisionTarget;
  /** The AI text was replaced by a newer one before it was used. */
  superseded?: boolean;
  /** Index of the step (or of the first step, for a card that stands for several). */
  stepIndex?: number;
  /** Indexes of every step a grouped card stands for. */
  stepIndexes?: readonly number[];
  actionName?: string;
  compensateAction?: string | null;
  decision?: Approval['decision'];
  approverId?: string;
  approverRoleName?: string;
  /** Names of the steps the decision approved (`approved_plan_json`). */
  plan?: readonly string[];
  handoffStatus?: HandoffStatus;
  /** Deadline of the customer link. */
  expiresAt?: string | null;
  /** The card is the wait for a decision that nobody has signed yet. */
  pendingDecision?: boolean;
  /** The card is the staff confirmation of an OCR reading (done, or waited for). */
  ocrConfirm?: boolean;
  /** Plain name of who the pending decision waits for. */
  waitingFor?: string;
  /** The pending decision belongs to the payout part of the inheritance workflow (a notarized agreement is confirmed). */
  payout?: boolean;
  runStatus?: RunStatus;
  playbook?: PlaybookType;
  /** id of the step a rollback card undoes. */
  undoesStepId?: string;
}

export interface TraceNode {
  /** Unique inside one diagram. Not shown: `displayId` is what a person reads. */
  id: string;
  /** The code of the thing the card stands for (`TSK-...`, `STP-...`, `APR-...`, `RUN-...`). */
  displayId: string;
  kind: TraceNodeKind;
  /** Plain-Vietnamese name of the job. */
  label: string;
  actor: TraceActor;
  status: TraceStatus;
  startedAt: string | null;
  endedAt: string | null;
  /** How long the job ran. A staff decision is instant (0). Null when it is unknown or still running. */
  durationMs: number | null;
  /** How long the job waited for a person or the customer before it happened, or has waited so far. */
  waitedMs: number | null;
  errorCode: string | null;
  ref: TraceNodeRef;
  meta: TraceNodeMeta;
  /** Position in the diagram: left to right. */
  column: number;
  /** Index into `TraceModel.lanes`. */
  lane: number;
  /** Place inside the lane when two cards share a column and a lane. */
  row: number;
  /** "Đang ở đây": the job being done or waited for, or else the last one that finished. */
  isCurrent: boolean;
}

export interface TraceEdge {
  from: string;
  to: string;
  kind: TraceEdgeKind;
  /** Time between the end of `from` and the start of `to`. 0 when either time is unknown. */
  waitMs: number;
}

export interface TraceRunSummary {
  runId: string;
  ticketId: string;
  playbook: PlaybookType;
  status: RunStatus;
  parentRunId: string | null;
  createdAt: string;
  ticketCreatedAt: string;
}

export interface TraceModel {
  /** Ordered by column, then row of the lane, then place in the lane. */
  nodes: TraceNode[];
  edges: TraceEdge[];
  /** Number of columns (0 when there is nothing to draw). */
  columns: number;
  /** Rows that hold at least one card, in the order of `TRACE_LANE_ORDER`. */
  lanes: TraceActor[];
  currentNodeId: string | null;
  run: TraceRunSummary;
  /** When the run was opened (the start of the trace). */
  startedAt: string;
  /** The latest moment any card started or ended; null when there is no card. */
  lastActivityAt: string | null;
  /** The run reached its last state: nothing more will happen without a new ticket. */
  finished: boolean;
  /** The clock the open waits were measured against, in ms. */
  now: number;
}

/** Order of the rows of the diagram. */
export const TRACE_LANE_ORDER: readonly TraceActor[] = ['SYSTEM', 'AI', 'STAFF', 'CUSTOMER'];

export const TRACE_LANE_LABELS: Readonly<Record<TraceActor, string>> = {
  SYSTEM: 'Hệ thống',
  AI: 'AI',
  STAFF: 'Nhân viên',
  CUSTOMER: 'Khách',
};

/** Longer names of the rows, for a sentence or a tooltip. */
export const TRACE_LANE_HINTS: Readonly<Record<TraceActor, string>> = {
  SYSTEM: 'Việc hệ thống tự làm: tra cứu dữ liệu và các bước thực hiện',
  AI: 'Việc AI làm: đọc ảnh bằng OCR và soạn tóm tắt',
  STAFF: 'Việc của nhân viên: ký duyệt, từ chối, xác nhận kết quả OCR',
  CUSTOMER: 'Việc của khách: xác thực số điện thoại mới',
};

/** What kind of thing a card is, for the detail panel. */
export const TRACE_KIND_LABELS: Readonly<Record<TraceNodeKind, string>> = {
  TASK: 'Tác vụ của hệ thống',
  SAGA_STEP: 'Bước thực hiện',
  HUMAN_DECISION: 'Quyết định của nhân viên',
  WAIT_CUSTOMER: 'Chờ khách',
  CHILD_RUN: 'Ticket chuyển cấp',
  PARENT_RUN: 'Ticket gốc',
  ROLLBACK: 'Việc hoàn lại',
};

/** Words for the state of a card, with the colour family the UI paints it in. */
export const TRACE_STATUS_LABELS: Readonly<Record<TraceStatus, string>> = {
  DONE: 'Xong',
  RUNNING: 'Đang chạy',
  WAITING: 'Đang chờ',
  FAILED: 'Gặp sự cố',
  ROLLED_BACK: 'Đã hoàn lại',
  SKIPPED: 'Không thực hiện',
  PENDING: 'Chưa đến lượt',
};

/** A wait shorter than this gets no number on its arrow. */
export const TRACE_WAIT_LABEL_MIN_MS = 5_000;

/** The customer link stays valid for 30 minutes (src/server/engine/saga-orchestrator.ts). */
export const HANDOFF_VALID_MS = 30 * 60 * 1000;

/** A run in one of these states will not change any more. */
export const FINISHED_RUN_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>(['COMPLETED', 'ROLLED_BACK', 'ESCALATED_SCAM']);
