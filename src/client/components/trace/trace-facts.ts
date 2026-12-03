import type { RunDetailResponse } from '@shared/types';
import { personaDisplayName } from '@shared/personas';
// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { compensationLabel, sagaStepLabel } from '../../lib/copy/saga-labels';
import { runStatusInfo } from '../../lib/copy/status-labels';
import { taskSourceInfo, taskTypeLabel, VISION_TARGET_CARD_LABELS } from '../../lib/copy/task-labels';
import { PLAYBOOK_NAMES } from '../../lib/copy/terms';
import { lowerFirst } from './trace-text';
import { formatClock, formatDuration, span, toMs } from './trace-time';
import { TRACE_KIND_LABELS, TRACE_LANE_LABELS, TRACE_STATUS_LABELS, type TraceNode } from './trace-types';

/**
 * The rows of the detail panel of a card: code, kind, who did it, when it started and ended, how long it took or waited,
 * how many tries, and the facts that belong to its kind. This is the one place a code is shown on purpose (the code of
 * the card), so a person can quote it. Never a payload or a personal value.
 */

export interface NodeFact {
  label: string;
  value: string;
  /** Set in the code font (a code to quote). */
  mono?: boolean;
  /** One line each, instead of `value`. */
  items?: readonly string[];
}

function whoDid(node: TraceNode): string {
  if (node.kind === 'HUMAN_DECISION' && node.meta.approverId) {
    const name = personaDisplayName(node.meta.approverId);
    return node.meta.approverRoleName ? `${name} (${node.meta.approverRoleName})` : name;
  }
  if (node.kind === 'HUMAN_DECISION' && node.meta.pendingDecision === true) return `${TRACE_LANE_LABELS.STAFF} (${node.meta.waitingFor ?? 'nhân viên'})`;
  return TRACE_LANE_LABELS[node.actor];
}

export function buildNodeFacts(node: TraceNode, detail: RunDetailResponse, now: number): NodeFact[] {
  const facts: NodeFact[] = [];
  const isLink = node.kind === 'PARENT_RUN' || node.kind === 'CHILD_RUN';

  facts.push({ label: 'Mã', value: node.displayId, mono: true });
  const kind =
    node.kind === 'TASK' && node.meta.taskType ? `${TRACE_KIND_LABELS.TASK} (${lowerFirst(taskTypeLabel(node.meta.taskType))})` : TRACE_KIND_LABELS[node.kind];
  facts.push({ label: 'Loại', value: kind });
  if (!isLink) facts.push({ label: 'Ai làm', value: whoDid(node) });
  // A link to another ticket says that ticket's own state further down.
  if (!isLink) facts.push({ label: 'Trạng thái', value: TRACE_STATUS_LABELS[node.status] });

  if (node.startedAt) {
    const waiting = node.status === 'WAITING';
    facts.push({ label: isLink ? 'Chuyển cấp lúc' : waiting ? 'Bắt đầu chờ lúc' : 'Bắt đầu lúc', value: formatClock(node.startedAt) });
  }
  if (node.endedAt && node.endedAt !== node.startedAt && !isLink) facts.push({ label: 'Kết thúc lúc', value: formatClock(node.endedAt) });
  if (node.durationMs !== null && node.kind !== 'HUMAN_DECISION' && !isLink) {
    facts.push({ label: 'Thời gian xử lý', value: formatDuration(node.durationMs) });
  }

  const waited = node.status === 'WAITING' ? span(toMs(node.startedAt), now) : node.waitedMs;
  if (waited !== null && !isLink) {
    facts.push({ label: node.status === 'WAITING' ? 'Đã chờ đến nay' : 'Đã chờ trước khi xảy ra', value: formatDuration(waited) });
  }

  if (node.kind === 'TASK') {
    const attempts = node.meta.attempts ?? 0;
    if (attempts > 0) facts.push({ label: 'Số lần thử', value: `${attempts} lần` });
    const source = taskSourceInfo(node.meta.source);
    if (source) facts.push({ label: 'Bắt đầu vì', value: source.explanation });
    if (node.meta.visionTarget) facts.push({ label: 'Giấy tờ', value: VISION_TARGET_CARD_LABELS[node.meta.visionTarget] });
  }

  if (node.kind === 'SAGA_STEP' || node.kind === 'ROLLBACK') {
    if (node.meta.stepIndexes !== undefined) {
      const wanted = new Set(node.meta.stepIndexes);
      const items = detail.sagaSteps
        .filter((s) => wanted.has(s.step_index))
        .sort((a, b) => a.step_index - b.step_index)
        .map((s) => `Bước ${s.step_index}: ${sagaStepLabel(s.action_name)}`);
      facts.push({ label: 'Các bước', value: '', items });
    } else {
      facts.push({ label: 'Việc của bước', value: sagaStepLabel(node.meta.actionName) });
      if (node.kind === 'SAGA_STEP' && node.meta.compensateAction) {
        facts.push({ label: 'Nếu bước sau lỗi', value: `Hệ thống hoàn lại bằng cách: ${lowerFirst(compensationLabel(node.meta.compensateAction))}` });
      }
    }
    if (node.ref.taskId) facts.push({ label: 'Mã tác vụ của bước', value: node.ref.taskId, mono: true });
  }

  if (node.kind === 'WAIT_CUSTOMER') {
    if (node.meta.expiresAt) facts.push({ label: 'Liên kết có hiệu lực đến', value: formatClock(node.meta.expiresAt) });
    const attempts = detail.customerHandoff?.failed_attempts ?? 0;
    if (attempts > 0) facts.push({ label: 'Khách nhập sai', value: `${attempts} lần` });
  }

  if (isLink) {
    if (node.meta.playbook) facts.push({ label: 'Quy trình', value: PLAYBOOK_NAMES[node.meta.playbook] });
    if (node.meta.runStatus) facts.push({ label: 'Trạng thái ticket đó', value: runStatusInfo(node.meta.runStatus).label });
  }

  return facts;
}
