import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { RunDetailResponse } from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { getDb } from '@server/db/client';
import { appendAuditLog, listAuditLogsByRun } from '@server/db/repositories/audit.repo';
import {
  getHandoffByRun,
  getRun,
  getTicket,
  insertApproval,
  insertRun,
  insertTask,
  insertTicket,
  listApprovals,
  listSagaSteps,
  listTasks,
  listTickets,
  updateRunStatus,
} from '@server/db/repositories/workflow.repo';
import { evaluatePolicy } from '@server/engine/policy-engine';
import { initializeSagaSteps, runPlaybook1Phase1 } from '@server/engine/saga-orchestrator';
import { sseHub } from '@server/engine/sse-hub';
import { processNextQueuedTask } from '@server/engine/worker';
import { serializeTaskForActor } from '../middleware/mask-serializer';
import { aiRateLimiter } from '../middleware/rate-limiter';
import { getSessionContext } from '../middleware/session-context';

export const ticketsRoutes = Router();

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

ticketsRoutes.get('/tickets', (req, res) => {
  const sReq = getSessionContext(req);
  const tickets = listTickets(getDb(), sReq.demoSessionId);
  res.json({ tickets });
});

ticketsRoutes.post('/tickets', aiRateLimiter, async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const input = CreateTicketSchema.parse(req.body);
    const db = getDb();
    const now = new Date().toISOString();

    const ticketId = `TKT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const runId = `RUN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const taskId = `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const generated = await generateFinqlSpecFromNaturalLanguage(
      `${input.playbook_type} ${input.subject_ref_id} ${input.description}`,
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

    await processNextQueuedTask(db);
    res.status(201).json({ ticketId, runId, taskId, aiMode: generated.aiMode });
  } catch (err) {
    next(err);
  }
});

ticketsRoutes.get('/runs/:runId', (req, res) => {
  const sReq = getSessionContext(req);
  const db = getDb();
  const run = getRun(db, sReq.demoSessionId, req.params.runId);
  if (!run) {
    res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found in session' } });
    return;
  }

  const ticket = getTicket(db, sReq.demoSessionId, run.ticket_id)!;
  const rawTasks = listTasks(db, sReq.demoSessionId, { runId: run.run_id });
  const latestFinql = [...rawTasks].reverse().find((t) => t.task_type === 'FINQL_QUERY' && t.result_payload);
  const policyEvaluation = latestFinql?.result_payload
    ? evaluatePolicy(run.playbook_type, latestFinql.result_payload)
    : null;

  const maskedTasks = rawTasks.map((t) => serializeTaskForActor(db, t, sReq.actorRole, sReq.actorId));

  const payload: RunDetailResponse = {
    ticket,
    run,
    tasks: maskedTasks,
    sagaSteps: listSagaSteps(db, sReq.demoSessionId, run.run_id),
    approvals: listApprovals(db, sReq.demoSessionId, run.run_id),
    customerHandoff: getHandoffByRun(db, sReq.demoSessionId, run.run_id),
    auditLogs: listAuditLogsByRun(db, sReq.demoSessionId, run.run_id),
    policyEvaluation,
    viewerRole: sReq.actorRole,
  };

  res.json(payload);
});

ticketsRoutes.get('/runs/:runId/stream', (req, res) => {
  const sReq = getSessionContext(req);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  res.write(': connected\n\n');
  const unsubscribe = sseHub.subscribe(res, sReq.demoSessionId, req.params.runId, sReq.actorRole);

  req.on('close', () => {
    unsubscribe();
  });
});

ticketsRoutes.post('/runs/:runId/approve', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const body = ApproveSchema.parse(req.body);
    const db = getDb();
    const run = getRun(db, sReq.demoSessionId, req.params.runId);
    if (!run) {
      res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found' } });
      return;
    }

    const existingApproval = db
      .prepare('SELECT approval_id FROM approvals WHERE session_id = ? AND idempotency_key = ?')
      .get(sReq.demoSessionId, body.idempotencyKey) as { approval_id: string } | undefined;

    if (existingApproval) {
      res.json({ deduplicated: true, approvalId: existingApproval.approval_id });
      return;
    }

    const approvalId = `APR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const steps = initializeSagaSteps(db, sReq.demoSessionId, run.run_id, run.playbook_type);

    insertApproval(db, {
      sessionId: sReq.demoSessionId,
      approvalId,
      runId: run.run_id,
      ticketId: run.ticket_id,
      approverId: sReq.actorId,
      approverRole: sReq.actorRole,
      decision: body.decision,
      approvedPlan: steps.map((s) => s.action_name),
      idempotencyKey: body.idempotencyKey,
      note: body.note ?? null,
      signedAt: new Date().toISOString(),
    });

    appendAuditLog(db, {
      sessionId: sReq.demoSessionId,
      runId: run.run_id,
      actorType: 'HUMAN_STAFF',
      actorId: sReq.actorId,
      action: `HUMAN_${body.decision}`,
      detail: { approvalId, role: sReq.actorRole },
    });

    if (body.decision === 'APPROVED' && run.playbook_type === 'PLAYBOOK_1_CONSOLIDATION') {
      const outcome = await runPlaybook1Phase1(db, sReq.demoSessionId, run.run_id, {
        masterCifId: 'CIF-1001',
        sourceAccountId: 'ACC-OLD-A',
        targetAccountId: 'ACC-NEW-B',
        amountVnd: 2450000,
      });
      res.json({ approvalId, demoHandoffToken: outcome.demoHandoffToken });
      return;
    }

    res.json({ approvalId });
  } catch (err) {
    next(err);
  }
});

ticketsRoutes.post('/runs/:runId/escalate-scam', (req, res) => {
  const sReq = getSessionContext(req);
  const db = getDb();
  const parentRun = getRun(db, sReq.demoSessionId, req.params.runId);
  if (!parentRun) {
    res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found' } });
    return;
  }

  const now = new Date().toISOString();
  const childRunId = `RUN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  db.transaction(() => {
    updateRunStatus(db, sReq.demoSessionId, parentRun.run_id, 'ESCALATED_SCAM', now);
    insertRun(db, {
      sessionId: sReq.demoSessionId,
      runId: childRunId,
      ticketId: parentRun.ticket_id,
      playbookType: 'PLAYBOOK_3_SCAM_FREEZE',
      triggerSource: 'ESCALATED_FROM_ATO',
      initiatedRole: sReq.actorRole,
      status: 'WAITING_HUMAN',
      parentRunId: parentRun.run_id,
      createdAt: now,
    });
  })();

  res.status(201).json({ parentRunId: parentRun.run_id, escalatedRunId: childRunId });
});
