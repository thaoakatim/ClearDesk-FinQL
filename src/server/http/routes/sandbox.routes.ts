import crypto from 'node:crypto';
import { Router } from 'express';
import type { ListCustomersResponse, ListWalletsResponse, ScenarioId } from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { SCENARIO_DEFINITIONS } from '@server/adapter/sandbox/scenarios';
import { ensureExtendedCoverageSeeded, seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { aiDeadline, SPEC_AI_BUDGET_MS } from '@server/ai/provider';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { getDb } from '@server/db/client';
import { resetSession } from '@server/db/repositories/session.repo';
import { insertRun, insertTask, insertTicket } from '@server/db/repositories/workflow.repo';
import { runTaskNow } from '@server/engine/worker';
import { assertCan } from '@server/engine/workflow-error';
import { applyRbacPiiMask } from '@server/finql/pii-masker';
import { aiRateLimiter } from '../middleware/rate-limiter';
import { getSessionContext } from '../middleware/session-context';

export const sandboxRoutes = Router();

// Inject calls the AI spec generator, so it shares the 2-tier AI rate limit.
sandboxRoutes.post('/sandbox/inject/:scenarioId', aiRateLimiter, async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'INJECT_SCENARIO');
    const scenarioId = req.params.scenarioId as ScenarioId;
    // Own keys only: "constructor" or "__proto__" must not resolve to Object.prototype members.
    const scenario = Object.hasOwn(SCENARIO_DEFINITIONS, scenarioId) ? SCENARIO_DEFINITIONS[scenarioId] : undefined;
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
      { deadlineAt: aiDeadline(SPEC_AI_BUDGET_MS) },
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

    await runTaskNow(db, sReq.demoSessionId, taskId);
    res.status(201).json({ scenarioId, ticketId, runId, taskId });
  } catch (err) {
    next(err);
  }
});

sandboxRoutes.get('/sandbox/wallets', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'CREATE_TICKET');
    const adapter = createFintechAdapter(getDb(), sReq.demoSessionId);
    const wallets = await adapter.listWalletDirectory();
    const body: ListWalletsResponse = { wallets };
    res.json(body);
  } catch (err) {
    next(err);
  }
});

sandboxRoutes.get('/sandbox/customers', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'CREATE_TICKET');
    const db = getDb();
    ensureExtendedCoverageSeeded(db, sReq.demoSessionId);
    const adapter = createFintechAdapter(db, sReq.demoSessionId);
    const rawCustomers = await adapter.listCustomerDirectory();
    const customers =
      sReq.actorRole === 'CSKH_TIER1'
        ? (applyRbacPiiMask({ customers: rawCustomers }, sReq.actorRole).customers as ListCustomersResponse['customers'])
        : rawCustomers;
    const body: ListCustomersResponse = { customers };
    res.json(body);
  } catch (err) {
    next(err);
  }
});

sandboxRoutes.post('/sandbox/reset', (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'RESET_SANDBOX');
    resetSession(getDb(), sReq.demoSessionId, seedSandboxForSession);
    res.json({ reset: true, sessionId: sReq.demoSessionId });
  } catch (err) {
    next(err);
  }
});
