import { Router } from 'express';
import { z } from 'zod';
import type { ActorSwitchResponse } from '@shared/types';
import { findPersona } from '@shared/personas';
import { getDb } from '@server/db/client';
import { getRun } from '@server/db/repositories/workflow.repo';
import { recordActorSwitch } from '@server/engine/actor-switch';
import { WorkflowError } from '@server/engine/workflow-error';
import { getSessionContext } from '../middleware/session-context';

export const actorRoutes = Router();

const ActorSwitchSchema = z.object({
  toPersonaId: z.string().min(1).max(80),
});

/** H14-e: audit trail of who holds the screen on an open run (sent with the outgoing persona). */
actorRoutes.post('/runs/:runId/actor-switch', (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const body = ActorSwitchSchema.parse(req.body);
    const target = findPersona(body.toPersonaId);
    if (!target) {
      throw new WorkflowError(400, 'ERR_UNKNOWN_PERSONA', 'Persona đích không tồn tại trong danh sách nhân viên demo.');
    }
    const db = getDb();
    if (!getRun(db, sReq.demoSessionId, req.params.runId)) {
      throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');
    }

    const from = { personaId: sReq.actorId, role: sReq.actorRole };
    const to = { personaId: target.id, role: target.role };
    const { coalesced } = recordActorSwitch(db, { sessionId: sReq.demoSessionId, runId: req.params.runId, from, to });
    const response: ActorSwitchResponse = { runId: req.params.runId, from, to, coalesced };
    res.status(202).json(response);
  } catch (err) {
    next(err);
  }
});
