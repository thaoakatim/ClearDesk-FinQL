import crypto from 'node:crypto';
import { Router } from 'express';
import type { ScenarioId } from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { SCENARIO_DEFINITIONS } from '@server/adapter/sandbox/scenarios';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { getDb } from '@server/db/client';
import { resetSession } from '@server/db/repositories/session.repo';
import { processNextQueuedTask } from '@server/engine/worker';
import { getSessionContext } from '../middleware/session-context';

export const sandboxRoutes = Router();

sandboxRoutes.post('/sandbox/inject/:scenarioId', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const scenarioId = req.params.scenarioId as ScenarioId;
    const scenario = SCENARIO_DEFINITIONS[scenarioId];
    if (!scenario) {
      res.status(404).json({ error: { code: 'ERR_UNKNOWN_SCENARIO', message: 'Unknown scenarioId' } });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    const ticketId = `TKT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const runId = `RUN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const taskId = `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const generated = await generateFinqlSpecFromNaturalLanguage(
      `${scenario.playbook} ${scenario.subjectRefId} ${scenario.description}`,
    );
    const compiled = compileSpecToFinQL(generated.spec);

    db.prepare(
      `INSERT INTO tickets (
         ticket_id, session_id, channel, severity, playbook_type, status,
         subject_ref_id, title, description, created_at
       ) VALUES (?, ?, ?, ?, ?, 'WAITING_HUMAN', ?, ?, ?, ?)`,
    ).run(
      ticketId,
      sReq.demoSessionId,
      scenario.channel,
      scenario.severity,
      scenario.playbook,
      scenario.subjectRefId,
      scenario.title,
      scenario.description,
      now,
    );

    db.prepare(
      `INSERT INTO runs (
         run_id, session_id, ticket_id, playbook_type, trigger_source,
         initiated_role, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'WAITING_HUMAN', ?, ?)`,
    ).run(
      runId,
      sReq.demoSessionId,
      ticketId,
      scenario.playbook,
      `SCENARIO:${scenarioId}`,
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
      `inject:${runId}`,
      JSON.stringify(generated.spec),
      compiled,
      now,
    );

    await processNextQueuedTask(db);
    res.status(201).json({ scenarioId, ticketId, runId, taskId });
  } catch (err) {
    next(err);
  }
});

sandboxRoutes.post('/sandbox/reset', (req, res) => {
  const sReq = getSessionContext(req);
  resetSession(getDb(), sReq.demoSessionId, seedSandboxForSession);
  res.json({ reset: true, sessionId: sReq.demoSessionId });
});
