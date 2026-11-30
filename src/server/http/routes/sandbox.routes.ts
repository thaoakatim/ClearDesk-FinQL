import crypto from 'node:crypto';
import { Router } from 'express';
import type { ScenarioId } from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { SCENARIO_DEFINITIONS } from '@server/adapter/sandbox/scenarios';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { getDb } from '@server/db/client';
import { resetSession } from '@server/db/repositories/session.repo';
import { insertRun, insertTask, insertTicket } from '@server/db/repositories/workflow.repo';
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

    db.transaction(() => {
      insertTicket(db, {
        sessionId: sReq.demoSessionId,
        ticketId,
        channel: scenario.channel,
        severity: scenario.severity,
        playbookType: scenario.playbook,
        status: 'WAITING_HUMAN',
        subjectRefId: scenario.subjectRefId,
        title: scenario.title,
        description: scenario.description,
        createdAt: now,
      });
      insertRun(db, {
        sessionId: sReq.demoSessionId,
        runId,
        ticketId,
        playbookType: scenario.playbook,
        triggerSource: `SCENARIO:${scenarioId}`,
        initiatedRole: sReq.actorRole,
        status: 'WAITING_HUMAN',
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
        idempotencyKey: `inject:${runId}`,
        aiSpec: generated.spec,
        compiledFinql: compiled,
        inputPayload: { actorId: sReq.actorId, source: `SCENARIO:${scenarioId}` },
        createdAt: now,
      });
    })();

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
