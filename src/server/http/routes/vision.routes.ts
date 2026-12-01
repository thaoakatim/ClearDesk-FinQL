import type Database from 'better-sqlite3';
import { Router, type Response } from 'express';
import type { Task, VisionAnalyzeResponse, VisionConfirmResponse, VisionResult } from '@shared/types';
import { getDb } from '@server/db/client';
import { VisionError } from '@server/engine/vision-errors';
import { toVisionResult } from '@server/engine/vision-results';
import { analyzeVisionImage, confirmVisionTask, type VisionActor } from '@server/engine/vision-service';
import { serializeTaskForActor } from '../middleware/mask-serializer';
import { aiRateLimiter } from '../middleware/rate-limiter';
import { getSessionContext, type SessionContext } from '../middleware/session-context';

/**
 * OCR / Vision routes (O2, O5). OCR output is a suggestion: FinQL and the policy engine only ever
 * see fields a staff member confirmed.
 */
export const visionRoutes = Router();

function actorOf(ctx: SessionContext): VisionActor {
  return { sessionId: ctx.demoSessionId, role: ctx.actorRole, actorId: ctx.actorId };
}

/** Route parameter as a plain string (ParamsDictionary types values as `string | string[]`). */
function pathParam(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}

/**
 * The OCR result as the caller may see it, through the same serializer as GET /runs/:id tasks:
 * masked for the viewer's role, and a Tier 2 view of PII_SENSITIVE data writes PII_UNMASKED_VIEW.
 */
function resultForViewer(db: Database.Database, task: Task, ctx: SessionContext): VisionResult {
  const result = toVisionResult(serializeTaskForActor(db, task, ctx.actorRole, ctx.actorId));
  if (!result) throw new Error(`VISION_RESULT_UNREADABLE: ${task.task_id}`);
  return result;
}

/** VisionError → `{ error: { code, message, details } }`; anything else goes to the API error handler. */
function sendVisionError(res: Response, err: unknown): boolean {
  if (!(err instanceof VisionError)) return false;
  res.status(err.status).json({
    error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
  });
  return true;
}

visionRoutes.post('/runs/:runId/vision', aiRateLimiter, async (req, res, next) => {
  try {
    const ctx = getSessionContext(req);
    const db = getDb();
    const task = await analyzeVisionImage(db, actorOf(ctx), pathParam(req.params.runId), req.body);
    const body: VisionAnalyzeResponse = resultForViewer(db, task, ctx);
    res.status(201).json(body);
  } catch (err) {
    if (!sendVisionError(res, err)) next(err);
  }
});

visionRoutes.post('/runs/:runId/vision/:taskId/confirm', async (req, res, next) => {
  try {
    const ctx = getSessionContext(req);
    const db = getDb();
    const { task } = await confirmVisionTask(
      db,
      actorOf(ctx),
      pathParam(req.params.runId),
      pathParam(req.params.taskId),
      req.body,
    );
    const body: VisionConfirmResponse = resultForViewer(db, task, ctx);
    res.status(200).json(body);
  } catch (err) {
    if (!sendVisionError(res, err)) next(err);
  }
});
