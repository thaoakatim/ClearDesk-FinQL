import type { AuditLog, RunDetailResponse, RunStatus, SagaStep, TaskStatus } from '@shared/types';
import type { TrailNode } from '../../../case/playbooks/money-trail-model';
import { isMoneyTrailPayload, latestFinqlPayload } from '../../../../lib/run-rules';

/**
 * Pure rules behind the three PB3 wizard steps (no React). Unit-tested in `tests/client-pb3-steps.test.ts`.
 * Kept free of component imports so the test can load it without the workspace context.
 */

// ---------------------------------------------------------------------------------------------
// Step 1: trace state and trigger source
// ---------------------------------------------------------------------------------------------

export type TraceState =
  /** A SUCCEEDED `TRACE MONEY_TRAIL` result exists. */
  | 'READY'
  /** The Worker has not finished the trace yet. */
  | 'RUNNING'
  /** Every FinQL task of the run was rejected or dead-lettered and no result exists. */
  | 'FAILED'
  /** Nothing is running and nothing was produced. */
  | 'MISSING';

const ACTIVE_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>(['QUEUED', 'VALIDATING', 'RUNNING', 'RETRYING']);
const FAILED_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>(['FAILED_VALIDATION', 'DEAD_LETTERED']);

export function traceState(detail: RunDetailResponse): TraceState {
  if (latestFinqlPayload(detail, isMoneyTrailPayload)) return 'READY';
  const finql = detail.tasks.filter((t) => t.task_type === 'FINQL_QUERY');
  if (finql.some((t) => ACTIVE_TASK_STATUSES.has(t.status))) return 'RUNNING';
  if (finql.length > 0 && finql.every((t) => FAILED_TASK_STATUSES.has(t.status))) return 'FAILED';
  // A run that is still INVESTIGATING has not queued its trace yet.
  if (detail.run.status === 'INVESTIGATING') return 'RUNNING';
  return 'MISSING';
}

/** Vietnamese label of `run.trigger_source` for a PB3 run. Unknown values are shown as they are. */
export function triggerSourceLabel(source: string): string {
  if (source === 'POST_MORTEM_DRAINING_ALERT') return 'Cảnh báo rút tiền sau tử vong (từ hồ sơ Thừa kế)';
  if (source === 'ESCALATED_FROM_ATO' || /^ATO$/i.test(source)) return 'Cảnh báo chiếm đoạt tài khoản';
  if (source.startsWith('SCENARIO:')) return 'Kịch bản demo 1 chạm';
  return source;
}

// ---------------------------------------------------------------------------------------------
// Step 2: the emergency-freeze gate
// ---------------------------------------------------------------------------------------------

export const FREEZE_LABEL = 'Xác nhận khóa các ví này';
export const FREEZE_SENDING_LABEL = 'Đang khóa ví…';
export const NO_TARGET_REASON =
  'Không có ví đủ điều kiện phong tỏa (đã loại ví nạn nhân và tài khoản nhạy cảm), nên không thể kích hoạt.';
export const TRACE_PENDING_REASON = 'Đang đợi kết quả truy vết dòng tiền trước khi xác định phạm vi.';

/** Red danger flags explaining why a target wallet is scheduled for outbound freeze. */
export function buildDangerFlags(node: Pick<TrailNode, 'riskScore' | 'flagged' | 'incoming' | 'outgoing'>): string[] {
  const flags: string[] = [];
  if (node.riskScore !== null && node.riskScore >= 75) {
    flags.push(`Điểm rủi ro cao (${node.riskScore}/100)`);
  } else if (node.flagged) {
    flags.push('Bị hệ thống gắn cờ cảnh báo');
  }
  if (node.incoming.some((e) => e.device_shared)) {
    flags.push('Dùng chung thiết bị với ví khác');
  }
  if (node.incoming.length > 0 && node.outgoing.length > 0) {
    flags.push(`Nhận rồi chuyển tiếp (${node.outgoing.length} giao dịch ra)`);
  }
  return flags;
}

export interface FreezeGateInput {
  runStatus: RunStatus;
  /** The viewer's role holds `APPROVE_PB3_EMERGENCY_FREEZE`. */
  roleAllowed: boolean;
  /** `lock` of the APPROVED option of `buildOptions` (role reason first, then Policy-as-Code); null = open. */
  approveLock: string | null;
  /** An APPROVED decision is already recorded on the run. */
  approvedAlready: boolean;
  traceRunning: boolean;
  /** Wallets the freeze would lock; null when no trace result exists. */
  targetCount: number | null;
  sending: boolean;
}

export interface FreezeGate {
  /**
   * APPROVE: the run waits for the Tier 2 decision (danger-toned primary).
   * ADVANCE: the decision is behind us (or the run moved on), the primary just continues.
   * WAIT: the run is still being investigated.
   */
  mode: 'APPROVE' | 'ADVANCE' | 'WAIT';
  label: string;
  tone: 'primary' | 'danger';
  disabled: boolean;
  disabledReason: string | undefined;
  loading: boolean;
}

export function evaluateFreezeGate(input: FreezeGateInput): FreezeGate {
  if (input.runStatus === 'INVESTIGATING') {
    return {
      mode: 'WAIT',
      label: 'Đang truy vết…',
      tone: 'primary',
      disabled: true,
      disabledReason: TRACE_PENDING_REASON,
      loading: false,
    };
  }

  if (input.runStatus !== 'WAITING_HUMAN' || input.approvedAlready) {
    return { mode: 'ADVANCE', label: 'Tiếp tục', tone: 'primary', disabled: false, disabledReason: undefined, loading: false };
  }

  if (input.sending) {
    return {
      mode: 'APPROVE',
      label: FREEZE_SENDING_LABEL,
      tone: 'danger',
      disabled: false,
      disabledReason: undefined,
      loading: true,
    };
  }

  // Order of reasons: role first (a Tier 1 reads "cần Tier 2"), then the trace, then Policy, then an empty scope.
  let reason: string | null = null;
  if (!input.roleAllowed) reason = input.approveLock;
  else if (input.traceRunning) reason = TRACE_PENDING_REASON;
  else if (input.approveLock) reason = input.approveLock;
  else if (input.targetCount === 0) reason = NO_TARGET_REASON;

  return {
    mode: 'APPROVE',
    label: FREEZE_LABEL,
    tone: 'danger',
    disabled: reason !== null,
    disabledReason: reason ?? undefined,
    loading: false,
  };
}

// ---------------------------------------------------------------------------------------------
// Step 3: incident evidence
// ---------------------------------------------------------------------------------------------

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function sagaFrozenIds(steps: readonly SagaStep[]): string[] {
  return steps.filter((s) => s.status === 'SUCCEEDED').flatMap((s) => stringList(s.result_json?.frozenIds));
}

function freezeAudit(detail: RunDetailResponse): AuditLog | null {
  for (let i = detail.auditLogs.length - 1; i >= 0; i--) {
    if (detail.auditLogs[i].action === 'EMERGENCY_FREEZE_EXECUTED') return detail.auditLogs[i];
  }
  return null;
}

/** Accounts the Saga froze (`FROZEN_OUTBOUND`): the Saga step result, else the incident audit row. De-duplicated. */
export function frozenAccountIds(detail: RunDetailResponse): string[] {
  const fromSaga = sagaFrozenIds(detail.sagaSteps);
  const ids = fromSaga.length > 0 ? fromSaga : stringList(freezeAudit(detail)?.detail_json.frozen_ids);
  return [...new Set(ids)];
}

/** Incident report id (`INC-XXXXXXXX`) written by Saga step 2, or null before it ran. */
export function incidentReportId(detail: RunDetailResponse): string | null {
  for (const step of detail.sagaSteps) {
    const id = step.status === 'SUCCEEDED' ? step.result_json?.incidentReportId : undefined;
    if (typeof id === 'string' && id !== '') return id;
  }
  const fromAudit = freezeAudit(detail)?.detail_json.incident_report_id;
  return typeof fromAudit === 'string' && fromAudit !== '' ? fromAudit : null;
}

export interface ChainSummary {
  /** Per audit row (same order as the input): its `prev_hash` is the `entry_hash` of the row listed just before it. */
  linkedToPrevious: boolean[];
  /** Rows after the first one whose `prev_hash` points outside this list (another run of the same session). */
  crossRunLinks: number;
  /** Every row carries an `entry_hash` and a `prev_hash`. */
  complete: boolean;
}

/**
 * Hash-chain view of the run's audit rows. The chain is kept per demo session, so rows of other runs may sit
 * between two rows of this run: a `prev_hash` that does not match the previous row is a cross-run link, not
 * a break. This is a display check only; the server computes the hashes.
 */
export function summarizeChain(logs: readonly AuditLog[]): ChainSummary {
  const linkedToPrevious = logs.map((log, i) => i > 0 && log.prev_hash === logs[i - 1].entry_hash);
  return {
    linkedToPrevious,
    crossRunLinks: linkedToPrevious.filter((linked, i) => i > 0 && !linked).length,
    complete: logs.every((log) => log.entry_hash !== '' && log.prev_hash !== ''),
  };
}

/** First 12 hex characters of a hash for display; the full value stays in the tooltip. */
export function shortHash(hash: string): string {
  return hash.length > 12 ? `${hash.slice(0, 12)}…` : hash;
}
