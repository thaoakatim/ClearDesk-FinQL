import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { ESTATE_PHASE2_TRIGGER } from '@shared/types';
import type { ActorRole, AuditLog, EstateAuditResult } from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import type { FinQLQuerySpec } from '@shared/finql/spec';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import {
  findChildRun,
  getRun,
  insertRun,
  insertTask,
  listApprovals,
  listSagaSteps,
  listTasks,
} from '@server/db/repositories/workflow.repo';
import { findConfirmedEstateEvidence, latestEvidenceTask } from './run-context';
import { publishAudit, publishRunUpdated } from './run-events';
import { ESTATE_INCLUDE_FIELDS } from './vision-service';
import { WorkflowError } from './workflow-error';

export interface EstatePhase2Request {
  sessionId: string;
  parentRunId: string;
  initiatedRole: ActorRole;
  actorId: string;
}

export interface EstatePhase2Result {
  parentRunId: string;
  childRunId: string;
  /** AUDIT ESTATE_CLAIM task queued on the child run (null only if the child predates this call and has none). */
  auditTaskId: string | null;
  /** false when the parent already had its Phase 2 run. */
  created: boolean;
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

/**
 * Opens the single PB4 Phase 2 child run of an estate whose Phase 1 run is COMPLETED.
 *
 * Phase 1 ends its run (steps 1–4 are on that run, the Outbox is released), and a run never goes back
 * to WAITING_HUMAN, so Phase 2 gets its own run with its own saga steps instead of reusing the first.
 * The child starts INVESTIGATING with a queued AUDIT ESTATE_CLAIM (same subject and date of death as
 * Phase 1, through the NĐ 13/2023 scope guard like any query); once it succeeds the run waits for a human.
 * Its policy stays blocked (ERR_OCR_NOT_CONFIRMED) until staff confirm the notarized agreement on THIS
 * run, so approving it can never hold the estate a second time. Calling it again returns the same child.
 *
 * Staff may already have confirmed the notarized agreement on the COMPLETED Phase 1 run, which can no
 * longer be decided (only WAITING_HUMAN runs accept decisions). That must not block the child. Policy is
 * evaluated from a run's own tasks, so the evidence does not carry over: the child stays blocked with
 * ERR_OCR_NOT_CONFIRMED until the agreement is confirmed again on the child.
 *
 * A scenario #8 root run (Phase 2 on the root run, saga starting at LIQUIDATE_SAVINGS_TO_ESTATE) never
 * opens a child, before or after it settles: ERR_ESTATE_PHASE2_NOT_APPLICABLE.
 */
export function ensureEstatePhase2Run(db: Database.Database, req: EstatePhase2Request): EstatePhase2Result {
  const { sessionId, parentRunId } = req;
  const { outcome, audits } = db
    .transaction((): { outcome: EstatePhase2Result; audits: AuditLog[] } => {
      const parent = getRun(db, sessionId, parentRunId);
      if (!parent) throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');

      if (
        parent.playbook_type !== 'PLAYBOOK_4_ESTATE' ||
        parent.parent_run_id !== null ||
        parent.trigger_source === ESTATE_PHASE2_TRIGGER
      ) {
        throw new WorkflowError(
          409,
          'ERR_ESTATE_PHASE2_NOT_APPLICABLE',
          'Chỉ hồ sơ Thừa kế (Playbook 4) Pha 1 mới mở được Run Pha 2.',
          { playbook: parent.playbook_type },
        );
      }

      const existing = findChildRun(db, sessionId, parentRunId, 'PLAYBOOK_4_ESTATE');
      if (existing) {
        const audit = listTasks(db, sessionId, { runId: existing.run_id }).find((t) => t.task_type === 'FINQL_QUERY');
        return {
          outcome: { parentRunId, childRunId: existing.run_id, auditTaskId: audit?.task_id ?? null, created: false },
          audits: [],
        };
      }

      const parentTasks = listTasks(db, sessionId, { runId: parentRunId });
      // Phase 1 is done only when THIS run executed the hold: COMPLETED, approved, and saga step 1 is the
      // Phase 1 FREEZE_ESTATE_HOLD. A scenario #8 root run (Phase 2 on the root run) starts its saga with
      // LIQUIDATE_SAVINGS_TO_ESTATE, so it never counts, even when it has settled and is COMPLETED too.
      const phase1HoldDone =
        parent.status === 'COMPLETED' &&
        listApprovals(db, sessionId, parentRunId).some((a) => a.decision === 'APPROVED') &&
        listSagaSteps(db, sessionId, parentRunId).some(
          (s) => s.step_index === 1 && s.action_name === 'FREEZE_ESTATE_HOLD' && s.status === 'SUCCEEDED',
        );
      // Confirmed notarized evidence on a run that did not execute Phase 1 means it carries Phase 2 itself.
      // Evidence confirmed on a COMPLETED Phase 1 run does not block opening the child (see the JSDoc).
      if (findConfirmedEstateEvidence(parentTasks) && !phase1HoldDone) {
        throw new WorkflowError(
          409,
          'ERR_ESTATE_PHASE2_NOT_APPLICABLE',
          'Run này đã có Văn bản công chứng được xác nhận nên xử lý Pha 2 ngay trên chính nó.',
        );
      }
      if (!phase1HoldDone) {
        throw new WorkflowError(
          409,
          'ERR_ESTATE_PHASE1_NOT_COMPLETED',
          'Chỉ mở được Run Pha 2 sau khi Pha 1 (phong tỏa tạm thời) đã được duyệt và hoàn tất.',
          { status: parent.status },
        );
      }

      const evidence = latestEvidenceTask(parentTasks, parent.playbook_type);
      const audit = evidence?.result_payload as unknown as EstateAuditResult | undefined;
      if (!audit?.nationalIdOrCif || !audit.effectiveDate) {
        throw new WorkflowError(409, 'ERR_POLICY_NOT_READY', 'Chưa có kết quả AUDIT ESTATE_CLAIM của Pha 1.');
      }

      const now = new Date().toISOString();
      const childRunId = newId('RUN');
      const auditTaskId = newId('TSK');
      const spec: FinQLQuerySpec = {
        kind: 'AUDIT_ESTATE_CLAIM',
        nationalIdOrCif: audit.nationalIdOrCif,
        effectiveDate: audit.effectiveDate,
        includeFields: [...ESTATE_INCLUDE_FIELDS],
      };

      insertRun(db, {
        sessionId,
        runId: childRunId,
        ticketId: parent.ticket_id,
        playbookType: 'PLAYBOOK_4_ESTATE',
        triggerSource: ESTATE_PHASE2_TRIGGER,
        initiatedRole: req.initiatedRole,
        // INVESTIGATING until the AUDIT succeeds; onFinqlTaskSucceeded then moves it to WAITING_HUMAN.
        status: 'INVESTIGATING',
        parentRunId,
        createdAt: now,
      });
      insertTask(db, {
        sessionId,
        taskId: auditTaskId,
        runId: childRunId,
        ticketId: parent.ticket_id,
        taskType: 'FINQL_QUERY',
        stepOrder: 1,
        status: 'QUEUED',
        requestedByRole: req.initiatedRole,
        idempotencyKey: `estate-phase2:${childRunId}:audit`,
        aiSpec: spec,
        compiledFinql: compileSpecToFinQL(spec),
        inputPayload: { actorId: req.actorId, source: 'ESTATE_PHASE2_OPEN', parentRunId },
        createdAt: now,
      });

      const parentAudit = appendAuditLog(db, {
        sessionId,
        runId: parentRunId,
        actorType: 'HUMAN_STAFF',
        actorId: req.actorId,
        action: 'ESTATE_PHASE2_OPENED',
        detail: { child_run_id: childRunId, role: req.initiatedRole },
      });
      const childAudit = appendAuditLog(db, {
        sessionId,
        runId: childRunId,
        taskId: auditTaskId,
        actorType: 'HUMAN_STAFF',
        actorId: req.actorId,
        action: 'ESTATE_PHASE2_RUN_OPENED',
        detail: { parent_run_id: parentRunId, role: req.initiatedRole },
      });
      return { outcome: { parentRunId, childRunId, auditTaskId, created: true }, audits: [parentAudit, childAudit] };
    })
    .immediate();

  // SSE only after commit, so subscribers never see rows that were rolled back.
  for (const audit of audits) publishAudit(sessionId, audit.run_id, audit);
  if (outcome.created) publishRunUpdated(db, sessionId, parentRunId);
  return outcome;
}
