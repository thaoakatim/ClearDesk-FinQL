import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type {
  ChildRunSummary,
  CloseRunResponse,
  ConfirmTraceTargetResponse,
  EscalateScamResponse,
  ListTicketsResponse,
  OpenEstatePhase2Response,
  RerunEvidenceResponse,
  Run,
  RunDetailResponse,
} from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { aiDeadline, SPEC_AI_BUDGET_MS } from '@server/ai/provider';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { getDb } from '@server/db/client';
import { appendAuditLog, hasAuditActionForRun, listAuditLogsByRun } from '@server/db/repositories/audit.repo';
import { listOutboxByRun } from '@server/db/repositories/outbox.repo';
import {
  findRetryRun,
  getHandoffByRun,
  getRun,
  getTicket,
  insertRun,
  insertTask,
  insertTicket,
  listApprovals,
  listChildRuns,
  listSagaSteps,
  listTasks,
  listTickets,
  updateRunStatus,
  updateTicketStatusForRun,
} from '@server/db/repositories/workflow.repo';
import { approveRun } from '@server/engine/approval-service';
import { latestEstateAdvisory } from '@server/engine/decision-brief';
import { ensureEstatePhase2Run } from '@server/engine/estate-phase2-service';
import { ensureScamEscalation } from '@server/engine/escalation-service';
import { canRerunEvidence, rerunEvidenceQuery } from '@server/engine/rerun-service';
import { evaluateRunPolicy } from '@server/engine/run-context';
import { listVisionResults } from '@server/engine/vision-results';
import { sseHub } from '@server/engine/sse-hub';
import { publishAudit, publishRunUpdated } from '@server/engine/run-events';
import { runTaskNow } from '@server/engine/worker';
import { assertCan, WorkflowError } from '@server/engine/workflow-error';
import { applyRbacPiiMask } from '@server/finql/pii-masker';
import { auditUnmaskedRunView, auditUnmaskedSseDelivery, serializeTaskForActor } from '../middleware/mask-serializer';
import { aiRateLimiter } from '../middleware/rate-limiter';
import { getSessionContext } from '../middleware/session-context';

export const ticketsRoutes = Router();

// Tier 2 streams carry unmasked frames: audit them like GET /runs/:id reads (PII_UNMASKED_VIEW, source SSE).
sseHub.setUnmaskedDeliveryAuditor((delivery) => auditUnmaskedSseDelivery(getDb(), delivery));

function retrySummary(run: Run | null): ChildRunSummary | null {
  return run
    ? {
        run_id: run.run_id,
        playbook_type: run.playbook_type,
        status: run.status,
        trigger_source: run.trigger_source,
        created_at: run.created_at,
      }
    : null;
}

const CreateTicketSchema = z.object({
  playbook_type: z.enum([
    'PLAYBOOK_1_CONSOLIDATION',
    'PLAYBOOK_2_RECONCILE',
    'PLAYBOOK_3_SCAM_FREEZE',
    'PLAYBOOK_4_ESTATE',
  ]),
  channel: z.enum(['SYSTEM_EVENT', 'HOTLINE', 'MERCHANT_PORTAL', 'COUNTER_ESTATE']),
  severity: z.enum(['P0_SCAM_FREEZE', 'P1_CONSOLIDATION', 'P1_MONEY_STUCK', 'P2_ESTATE_SETTLEMENT']),
  subject_ref_id: z.string().min(1).max(80),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(2000),
  sample_asset_ref: z.string().optional(),
});

const ApproveSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'ESCALATE_TO_RISK', 'SUBMIT_TO_HQ_LEGAL']),
  idempotencyKey: z.string().min(1).max(120),
  note: z.string().max(500).optional(),
});

// One PB3 child per parent is the idempotency rule, so the body is informational only.
const EscalateSchema = z.object({
  reason: z.string().max(300).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

ticketsRoutes.get('/tickets', (req, res) => {
  const sReq = getSessionContext(req);
  const body: ListTicketsResponse = { tickets: listTickets(getDb(), sReq.demoSessionId) };
  res.json(body);
});

function redactLongDigitRuns(text: string): string {
  return text.replace(/\d{9,}/g, '***');
}

ticketsRoutes.post('/tickets', aiRateLimiter, async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'CREATE_TICKET');
    const input = CreateTicketSchema.parse(req.body);
    const db = getDb();
    const now = new Date().toISOString();

    const ticketId = `TKT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const runId = `RUN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const taskId = `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const generated = await generateFinqlSpecFromNaturalLanguage(
      `${input.playbook_type} ${input.subject_ref_id} ${redactLongDigitRuns(input.description)}`,
      { deadlineAt: aiDeadline(SPEC_AI_BUDGET_MS) },
    );
    const compiled = compileSpecToFinQL(generated.spec);

    db.transaction(() => {
      insertTicket(db, {
        sessionId: sReq.demoSessionId,
        ticketId,
        channel: input.channel,
        severity: input.severity,
        playbookType: input.playbook_type,
        status: 'INVESTIGATING',
        subjectRefId: input.subject_ref_id,
        title: input.title,
        description: input.description,
        createdAt: now,
      });
      insertRun(db, {
        sessionId: sReq.demoSessionId,
        runId,
        ticketId,
        playbookType: input.playbook_type,
        triggerSource: input.channel,
        initiatedRole: sReq.actorRole,
        status: 'INVESTIGATING',
        createdAt: now,
      });
      insertTask(db, {
        sessionId: sReq.demoSessionId,
        taskId,
        runId,
        ticketId,
        taskType: 'FINQL_QUERY',
        stepOrder: 1,
        status: 'QUEUED',
        requestedByRole: sReq.actorRole,
        idempotencyKey: `finql:${runId}:init`,
        aiSpec: generated.spec,
        compiledFinql: compiled,
        inputPayload: { actorId: sReq.actorId, source: 'TICKET_CREATE' },
        createdAt: now,
      });
    })();

    await runTaskNow(db, sReq.demoSessionId, taskId);
    res.status(201).json({ ticketId, runId, taskId, aiMode: generated.aiMode });
  } catch (err) {
    next(err);
  }
});

ticketsRoutes.get('/runs/:runId', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const db = getDb();
    const run = getRun(db, sReq.demoSessionId, req.params.runId);
    if (!run) {
      res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found in session' } });
      return;
    }

    const ticket = getTicket(db, sReq.demoSessionId, run.ticket_id)!;
    const rawTasks = listTasks(db, sReq.demoSessionId, { runId: run.run_id });
    // Same evaluation the approve route enforces (latest evidence of the playbook's kind + PB4 evidence).
    const { policy } = evaluateRunPolicy(run, rawTasks);

    const maskedTasks = rawTasks.map((t) => serializeTaskForActor(db, t, sReq.actorRole, sReq.actorId));
    const handoff = getHandoffByRun(db, sReq.demoSessionId, run.run_id);
    const outbox = listOutboxByRun(db, sReq.demoSessionId, run.run_id);
    // Tier 2 sees unmasked run-level data too (Handoff phone, Outbox documents): audit it like task reads.
    const audited = { sessionId: sReq.demoSessionId, runId: run.run_id, actorRole: sReq.actorRole, actorId: sReq.actorId };
    auditUnmaskedRunView(db, { ...audited, source: 'CUSTOMER_HANDOFF', raw: handoff });
    auditUnmaskedRunView(db, { ...audited, source: 'OUTBOX', raw: outbox });

    const rawEstateSubject =
      run.playbook_type === 'PLAYBOOK_4_ESTATE'
        ? await createFintechAdapter(db, sReq.demoSessionId).getEstateSubject(ticket.subject_ref_id)
        : null;

    const payload: RunDetailResponse = {
      ticket,
      run,
      tasks: maskedTasks,
      sagaSteps: listSagaSteps(db, sReq.demoSessionId, run.run_id),
      approvals: listApprovals(db, sReq.demoSessionId, run.run_id),
      // Mask-on-Read: the new phone the customer typed is PII for Tier 1 too.
      customerHandoff: handoff ? applyRbacPiiMask(handoff, sReq.actorRole) : null,
      auditLogs: listAuditLogsByRun(db, sReq.demoSessionId, run.run_id),
      policyEvaluation: policy,
      viewerRole: sReq.actorRole,
      childRuns: listChildRuns(db, sReq.demoSessionId, run.run_id),
      retryRun: retrySummary(findRetryRun(db, sReq.demoSessionId, run.run_id)),
      evidenceRerunAvailable: canRerunEvidence(run, rawTasks),
      outbox: applyRbacPiiMask(outbox, sReq.actorRole),
      // Stored results only (H5 / O2): GET never calls a model.
      estateAdvisory:
        run.playbook_type === 'PLAYBOOK_4_ESTATE' ? applyRbacPiiMask(latestEstateAdvisory(rawTasks), sReq.actorRole) : null,
      visionResults: applyRbacPiiMask(listVisionResults(rawTasks), sReq.actorRole),
      estateSubject: rawEstateSubject ? applyRbacPiiMask(rawEstateSubject, sReq.actorRole) : null,
    };

    res.json(payload);
  } catch (err) {
    next(err);
  }
});

ticketsRoutes.get('/runs/:runId/stream', (req, res) => {
  const sReq = getSessionContext(req);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  res.write(': connected\n\n');
  const unsubscribe = sseHub.subscribe(res, sReq.demoSessionId, String(req.params.runId), sReq.actorRole, sReq.actorId);

  req.on('close', () => {
    unsubscribe();
  });
});

ticketsRoutes.post('/runs/:runId/approve', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const body = ApproveSchema.parse(req.body);
    const result = await approveRun(
      getDb(),
      { sessionId: sReq.demoSessionId, role: sReq.actorRole, actorId: sReq.actorId },
      req.params.runId,
      body,
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/** PB4: opens the linked Phase 2 run (notarized agreement → Tier 1 submit → Tier 2 sign) after Phase 1 completed. */
ticketsRoutes.post('/runs/:runId/estate-phase2', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'OPEN_ESTATE_PHASE2');

    const db = getDb();
    const phase2 = ensureEstatePhase2Run(db, {
      sessionId: sReq.demoSessionId,
      parentRunId: req.params.runId,
      initiatedRole: sReq.actorRole,
      actorId: sReq.actorId,
    });
    if (phase2.created && phase2.auditTaskId) {
      await runTaskNow(db, sReq.demoSessionId, phase2.auditTaskId);
    }

    const body: OpenEstatePhase2Response = {
      parentRunId: phase2.parentRunId,
      childRunId: phase2.childRunId,
      auditTaskId: phase2.auditTaskId,
      deduplicated: !phase2.created,
    };
    res.status(phase2.created ? 201 : 200).json(body);
  } catch (err) {
    next(err);
  }
});

/** The run's evidence query dead-lettered (all retries failed): queue it again and wait ≤ 3s for it. */
ticketsRoutes.post('/runs/:runId/rerun-evidence', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'RERUN_EVIDENCE_QUERY');
    const db = getDb();
    const runId = String(req.params.runId);
    const { taskId } = rerunEvidenceQuery(db, {
      sessionId: sReq.demoSessionId,
      runId,
      actorId: sReq.actorId,
      role: sReq.actorRole,
    });
    const task = await runTaskNow(db, sReq.demoSessionId, taskId);
    const body: RerunEvidenceResponse = { runId, taskId, taskStatus: task?.status ?? 'QUEUED' };
    res.status(201).json(body);
  } catch (err) {
    next(err);
  }
});

ticketsRoutes.post('/runs/:runId/escalate-scam', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    EscalateSchema.parse(req.body ?? {});
    assertCan(sReq.actorRole, 'ESCALATE_TO_PB3');

    const db = getDb();
    const escalation = ensureScamEscalation(db, {
      sessionId: sReq.demoSessionId,
      parentRunId: req.params.runId,
      initiatedRole: sReq.actorRole,
      actorId: sReq.actorId,
      auto: false,
    });
    if (escalation.created && escalation.traceTaskId) {
      await runTaskNow(db, sReq.demoSessionId, escalation.traceTaskId);
    }

    const body: EscalateScamResponse = {
      parentRunId: escalation.parentRunId,
      escalatedRunId: escalation.childRunId,
      traceTaskId: escalation.traceTaskId,
      deduplicated: !escalation.created,
    };
    res.status(escalation.created ? 201 : 200).json(body);
  } catch (err) {
    next(err);
  }
});

ticketsRoutes.post('/runs/:runId/trace-confirm', (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'CONFIRM_TRACE_TARGET');
    const db = getDb();
    const run = getRun(db, sReq.demoSessionId, req.params.runId);
    if (!run) {
      res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found in session' } });
      return;
    }
    if (run.playbook_type !== 'PLAYBOOK_3_SCAM_FREEZE') {
      res.status(409).json({
        error: {
          code: 'ERR_INVALID_PLAYBOOK',
          message: 'Chỉ quy trình Chặn tiền lừa đảo mới xác nhận ví truy vết.',
        },
      });
      return;
    }

    const already = hasAuditActionForRun(db, sReq.demoSessionId, run.run_id, 'TRACE_TARGET_CONFIRMED');
    if (!already) {
      const ticket = getTicket(db, sReq.demoSessionId, run.ticket_id);
      appendAuditLog(db, {
        sessionId: sReq.demoSessionId,
        runId: run.run_id,
        actorType: 'HUMAN_STAFF',
        actorId: sReq.actorId,
        action: 'TRACE_TARGET_CONFIRMED',
        detail: {
          account_id: ticket?.subject_ref_id ?? null,
          role: sReq.actorRole,
        },
      });
    }

    const body: ConfirmTraceTargetResponse = {
      runId: run.run_id,
      confirmed: true,
      deduplicated: already,
    };
    res.json(body);
  } catch (err) {
    next(err);
  }
});

const CloseRunSchema = z.object({
  outcome: z.enum(['RESOLVED_NO_ISSUE', 'CANNOT_COMPLETE', 'CANCELLED_DRAFT']),
  note: z.string().trim().max(500).optional(),
});

ticketsRoutes.post('/runs/:runId/close', (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const parsed = CloseRunSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'ERR_VALIDATION', message: 'Invalid close request', details: parsed.error.flatten() },
      });
      return;
    }

    const db = getDb();
    const { outcome, note } = parsed.data;

    const tx = db.transaction((): { response: CloseRunResponse; updatedRun: Run | null; audit: ReturnType<typeof appendAuditLog> | null } => {
      const run = getRun(db, sReq.demoSessionId, req.params.runId);
      if (!run) {
        throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');
      }
      if (run.status === 'EXECUTING_SAGA') {
        throw new WorkflowError(
          409,
          'ERR_RUN_NOT_CLOSABLE',
          'Hệ thống đang thực hiện các bước xử lý tự động nên chưa thể đóng phiên làm việc.',
        );
      }
      if (run.status === 'COMPLETED' || run.status === 'ROLLED_BACK') {
        const ticket = getTicket(db, sReq.demoSessionId, run.ticket_id);
        return {
          response: {
            runId: run.run_id,
            status: run.status,
            ticketStatus: ticket?.status ?? 'RESOLVED',
            outcome,
            deduplicated: true,
          },
          updatedRun: null,
          audit: null,
        };
      }

      const now = new Date().toISOString();
      updateRunStatus(db, sReq.demoSessionId, run.run_id, 'COMPLETED', now);
      updateTicketStatusForRun(db, sReq.demoSessionId, run.run_id, 'RESOLVED');

      const audit = appendAuditLog(db, {
        sessionId: sReq.demoSessionId,
        runId: run.run_id,
        actorType: 'HUMAN_STAFF',
        actorId: sReq.actorId,
        action: 'CASE_CLOSED',
        detail: {
          outcome,
          note: note ?? null,
          role: sReq.actorRole,
        },
      });

      const updatedRun = getRun(db, sReq.demoSessionId, run.run_id);
      return {
        response: {
          runId: run.run_id,
          status: 'COMPLETED',
          ticketStatus: 'RESOLVED',
          outcome,
          deduplicated: false,
        },
        updatedRun,
        audit,
      };
    });

    const result = tx.immediate();
    if (result.updatedRun) publishRunUpdated(db, sReq.demoSessionId, result.response.runId);
    if (result.audit) publishAudit(sReq.demoSessionId, result.response.runId, result.audit);

    res.json(result.response);
  } catch (err) {
    next(err);
  }
});
