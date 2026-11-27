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
  listApprovals,
  listSagaSteps,
  listTasks,
  listTickets,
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
    'PLAYBOOK_4_KYB',
  ]),
  channel: z.enum(['SYSTEM_EVENT', 'HOTLINE', 'MERCHANT_PORTAL', 'COUNTER_KYB']),
  severity: z.enum(['P0_SCAM_FREEZE', 'P1_CONSOLIDATION', 'P1_MONEY_STUCK', 'P2_KYB']),
  subject_ref_id: z.string().min(1).max(80),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(2000),
  sample_asset_ref: z.string().optional(),
});

const ApproveSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'ESCALATE_TO_RISK']),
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

    db.prepare(
      `INSERT INTO tickets (
         ticket_id, session_id, channel, severity, playbook_type, status,
         subject_ref_id, title, description, created_at
       ) VALUES (?, ?, ?, ?, ?, 'INVESTIGATING', ?, ?, ?, ?)`,
    ).run(
      ticketId,
      sReq.demoSessionId,
      input.channel,
      input.severity,
      input.playbook_type,
      input.subject_ref_id,
      input.title,
      input.description,
      now,
    );

    db.prepare(
      `INSERT INTO runs (
         run_id, session_id, ticket_id, playbook_type, trigger_source,
         initiated_role, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'INVESTIGATING', ?, ?)`,
    ).run(
      runId,
      sReq.demoSessionId,
      ticketId,
      input.playbook_type,
      input.channel,
      sReq.actorRole,
      now,
      now,
    );

    db.prepare(
      `INSERT INTO tasks (
         task_id, session_id, run_id, ticket_id, task_type, step_order, status,
         requested_by_role, idempotency_key, ai_spec_json, compiled_finql, created_at
       ) VALUES (?, ?, ?, ?, 'FINQL_QUERY', 1, 'QUEUED', ?, ?, ?, ?, ?)`,
    ).run(
      taskId,
      sReq.demoSessionId,
      runId,
      ticketId,
      sReq.actorRole,
      `finql:${runId}:init`,
      JSON.stringify(generated.spec),
      compiled,
      now,
    );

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

    db.prepare(
      `INSERT INTO approvals (
         approval_id, session_id, run_id, ticket_id, approver_id, approver_role,
         decision, approved_plan_json, idempotency_key, note, signed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      approvalId,
      sReq.demoSessionId,
      run.run_id,
      run.ticket_id,
      sReq.actorId,
      sReq.actorRole,
      body.decision,
      JSON.stringify(steps.map((s) => s.action_name)),
      body.idempotencyKey,
      body.note ?? null,
      new Date().toISOString(),
    );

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

  db.prepare("UPDATE runs SET status = 'ESCALATED_SCAM', updated_at = ? WHERE session_id = ? AND run_id = ?").run(
    now,
    sReq.demoSessionId,
    parentRun.run_id,
  );
  db.prepare(
    `INSERT INTO runs (
       run_id, session_id, ticket_id, playbook_type, trigger_source,
       initiated_role, status, parent_run_id, created_at, updated_at
     ) VALUES (?, ?, ?, 'PLAYBOOK_3_SCAM_FREEZE', 'ESCALATED_FROM_ATO', ?, 'WAITING_HUMAN', ?, ?, ?)`,
  ).run(childRunId, sReq.demoSessionId, parentRun.ticket_id, sReq.actorRole, parentRun.run_id, now, now);

  res.status(201).json({ parentRunId: parentRun.run_id, escalatedRunId: childRunId });
});
