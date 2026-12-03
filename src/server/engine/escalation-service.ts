import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  ActorRole,
  AuditLog,
  EstateAuditResult,
  IdentityClusterResult,
  PlaybookType,
  Run,
  RunStatus,
} from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import type { FinQLQuerySpec } from '@shared/finql/spec';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import {
  findChildRun,
  getRun,
  insertRun,
  insertTask,
  listTasks,
  updateRunStatus,
  updateTicketStatusForRun,
} from '@server/db/repositories/workflow.repo';
import { isAnomalousDevice } from '@server/finql/pii-masker';
import { latestEvidenceTask } from './run-context';
import { publishAudit, publishRunUpdated } from './run-events';
import { WorkflowError } from './workflow-error';

/** PB3 trace opened by every escalation (architecture §5.3). */
const TRACE_DEPTH_HOPS = 3;
const TRACE_WITHIN_MINUTES = 15;

/** A PB1 parent that has not executed anything yet is replaced by the PB3 investigation. */
const PB1_REPLACEABLE_STATUSES: ReadonlySet<RunStatus> = new Set(['INVESTIGATING', 'WAITING_HUMAN', 'BLOCKED_POLICY']);

const TRIGGER_BY_PARENT: Partial<Record<PlaybookType, string>> = {
  PLAYBOOK_1_CONSOLIDATION: 'ESCALATED_FROM_ATO',
  PLAYBOOK_4_ESTATE: 'POST_MORTEM_DRAINING_ALERT',
};

/**
 * Account the PB3 money trail starts from.
 * - PB1: the account under takeover, i.e. a high-ATO account on a trusted device (the rogue/mule
 *   devices are where the money goes), then the highest balance.
 * - PB4: the estate account with the largest outflow after the date of death.
 */
export function deriveTraceSource(playbook: PlaybookType, result: Record<string, unknown>): string | null {
  if (playbook === 'PLAYBOOK_1_CONSOLIDATION') {
    const accounts = [...((result as unknown as IdentityClusterResult).accounts ?? [])];
    accounts.sort(
      (a, b) =>
        Number(b.ato_risk_score > 80) - Number(a.ato_risk_score > 80) ||
        Number(isAnomalousDevice(a.device_fingerprint ?? '')) - Number(isAnomalousDevice(b.device_fingerprint ?? '')) ||
        (b.available_vnd ?? 0) - (a.available_vnd ?? 0) ||
        a.account_id.localeCompare(b.account_id),
    );
    return accounts[0]?.account_id ?? null;
  }
  if (playbook === 'PLAYBOOK_4_ESTATE') {
    const audit = result as unknown as EstateAuditResult;
    const outflow = new Map<string, number>();
    for (const t of audit.postDateTransactions ?? []) {
      if (t.direction === 'DEBIT') outflow.set(t.account_id, (outflow.get(t.account_id) ?? 0) + t.amount_vnd);
    }
    const [top] = [...outflow.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return top?.[0] ?? audit.obligations?.[0]?.account_id ?? null;
  }
  return null;
}

export interface EscalationRequest {
  sessionId: string;
  parentRunId: string;
  initiatedRole: ActorRole;
  actorId: string;
  /** true when opened by the policy after FinQL (ATO > 80 / POST_MORTEM_DRAINING_ALERT). */
  auto: boolean;
}

export interface EscalationResult {
  parentRunId: string;
  childRunId: string;
  traceTaskId: string | null;
  /** false when the parent already had its PB3 child run. */
  created: boolean;
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

function existingResult(db: Database.Database, sessionId: string, parentRunId: string, child: Run): EscalationResult {
  const trace = listTasks(db, sessionId, { runId: child.run_id }).find((t) => t.task_type === 'FINQL_QUERY');
  return { parentRunId, childRunId: child.run_id, traceTaskId: trace?.task_id ?? null, created: false };
}

/**
 * Opens the single PB3 child run of a PB1/PB4 parent, with a queued TRACE MONEY_TRAIL task that goes
 * through the NĐ 13/2023 scope guard like any query. Opening it freezes nothing: the freeze is a
 * separate Tier 2 approval on the child. Calling it again returns the existing child.
 */
export function ensureScamEscalation(db: Database.Database, req: EscalationRequest): EscalationResult {
  const { sessionId, parentRunId } = req;
  const { outcome, audits } = db
    .transaction((): { outcome: EscalationResult; audits: AuditLog[] } => {
      const parent = getRun(db, sessionId, parentRunId);
      if (!parent) throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');

      const existing = findChildRun(db, sessionId, parentRunId, 'PLAYBOOK_3_SCAM_FREEZE');
      if (existing) return { outcome: existingResult(db, sessionId, parentRunId, existing), audits: [] };

      const trigger = TRIGGER_BY_PARENT[parent.playbook_type];
      if (!trigger) {
        throw new WorkflowError(
          409,
          'ERR_ESCALATION_NOT_APPLICABLE',
          'Chỉ ticket hợp nhất ví (nghi chiếm đoạt tài khoản) hoặc ticket thừa kế ví (có rút tiền sau ngày mất) mới được chuyển sang chặn tiền lừa đảo.',
          { playbook: parent.playbook_type },
        );
      }

      const evidence = latestEvidenceTask(listTasks(db, sessionId, { runId: parentRunId }), parent.playbook_type);
      const sourceAccountId = evidence?.result_payload
        ? deriveTraceSource(parent.playbook_type, evidence.result_payload)
        : null;
      if (!sourceAccountId) {
        throw new WorkflowError(
          409,
          'ERR_ESCALATION_SOURCE_UNKNOWN',
          'Chưa có kết quả tra cứu dữ liệu để biết nên bắt đầu truy vết dòng tiền từ ví nào.',
        );
      }

      const now = new Date().toISOString();
      const childRunId = newId('RUN');
      const traceTaskId = newId('TSK');
      const spec: FinQLQuerySpec = {
        kind: 'TRACE_MONEY_TRAIL',
        sourceAccountId,
        depthHops: TRACE_DEPTH_HOPS,
        withinMinutes: TRACE_WITHIN_MINUTES,
      };

      insertRun(db, {
        sessionId,
        runId: childRunId,
        ticketId: parent.ticket_id,
        playbookType: 'PLAYBOOK_3_SCAM_FREEZE',
        triggerSource: trigger,
        initiatedRole: req.initiatedRole,
        status: 'WAITING_HUMAN',
        parentRunId,
        createdAt: now,
      });
      insertTask(db, {
        sessionId,
        taskId: traceTaskId,
        runId: childRunId,
        ticketId: parent.ticket_id,
        taskType: 'FINQL_QUERY',
        stepOrder: 1,
        status: 'QUEUED',
        requestedByRole: req.initiatedRole,
        idempotencyKey: `escalation:${childRunId}:trace`,
        aiSpec: spec,
        compiledFinql: compileSpecToFinQL(spec),
        inputPayload: { actorId: req.actorId, source: req.auto ? 'AUTO_ESCALATION' : 'ESCALATE_SCAM', parentRunId },
        createdAt: now,
      });

      // PB4 keeps its own approval (the estate still needs Phase 1); PB1 consolidation is replaced.
      if (parent.playbook_type === 'PLAYBOOK_1_CONSOLIDATION' && PB1_REPLACEABLE_STATUSES.has(parent.status)) {
        updateRunStatus(db, sessionId, parentRunId, 'ESCALATED_SCAM', now);
        updateTicketStatusForRun(db, sessionId, parentRunId, 'ESCALATED');
      }

      const parentAudit = appendAuditLog(db, {
        sessionId,
        runId: parentRunId,
        actorType: req.auto ? 'AGENT_1' : 'HUMAN_STAFF',
        actorId: req.actorId,
        action: 'ESCALATED_TO_PLAYBOOK_3',
        detail: { child_run_id: childRunId, trigger, trace_source_account_id: sourceAccountId, auto: req.auto },
      });
      const childAudit = appendAuditLog(db, {
        sessionId,
        runId: childRunId,
        taskId: traceTaskId,
        actorType: req.auto ? 'AGENT_1' : 'HUMAN_STAFF',
        actorId: req.actorId,
        action: 'ESCALATION_RUN_OPENED',
        detail: { parent_run_id: parentRunId, trigger, trace_source_account_id: sourceAccountId },
      });

      return { outcome: { parentRunId, childRunId, traceTaskId, created: true }, audits: [parentAudit, childAudit] };
    })
    .immediate();

  // SSE only after commit, so subscribers never see rows that were rolled back.
  for (const audit of audits) publishAudit(sessionId, audit.run_id, audit);
  if (outcome.created) publishRunUpdated(db, sessionId, parentRunId);
  return outcome;
}
