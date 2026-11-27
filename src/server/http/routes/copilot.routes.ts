import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { CopilotChatAcceptedResponse } from '@shared/types';
import { answerGroundedCopilotQuestion } from '@server/ai/copilot-agent';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { getDb } from '@server/db/client';
import { listTasks } from '@server/db/repositories/workflow.repo';
import { sseHub } from '@server/engine/sse-hub';
import { processNextQueuedTask } from '@server/engine/worker';
import { serializeTaskForActor } from '../middleware/mask-serializer';
import { aiRateLimiter } from '../middleware/rate-limiter';
import { getSessionContext } from '../middleware/session-context';

export const copilotRoutes = Router();

const ChatSchema = z.object({
  runId: z.string().min(1),
  message: z.string().min(1).max(1000),
});

const FinqlExecuteSchema = z.object({
  runId: z.string().min(1),
  query: z.string().min(1).max(2000),
});

copilotRoutes.post('/copilot/chat', aiRateLimiter, (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const body = ChatSchema.parse(req.body);
    const db = getDb();
    const taskId = `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    // Return 202 Accepted immediately (< 200ms) and stream progress stages over SSE
    const ack: CopilotChatAcceptedResponse = {
      runId: body.runId,
      taskId,
      status: 'QUEUED',
    };
    res.status(202).json(ack);

    void (async () => {
      try {
        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'GENERATING_SPEC',
            message: 'Đang tạo truy vấn FinQL từ câu hỏi...',
          },
        });

        const generated = await generateFinqlSpecFromNaturalLanguage(body.message);
        const now = new Date().toISOString();
        const runRow = db
          .prepare('SELECT ticket_id FROM runs WHERE session_id = ? AND run_id = ?')
          .get(sReq.demoSessionId, body.runId) as { ticket_id: string } | undefined;

        if (runRow) {
          db.prepare(
            `INSERT INTO tasks (
               task_id, session_id, run_id, ticket_id, task_type, status,
               requested_by_role, idempotency_key, ai_spec_json, compiled_finql, created_at
             ) VALUES (?, ?, ?, ?, 'FINQL_QUERY', 'QUEUED', ?, ?, ?, ?, ?)`,
          ).run(
            taskId,
            sReq.demoSessionId,
            body.runId,
            runRow.ticket_id,
            sReq.actorRole,
            `copilot:${taskId}`,
            JSON.stringify(generated.spec),
            generated.compiledFinql,
            now,
          );

          sseHub.publish(sReq.demoSessionId, body.runId, {
            type: 'copilot.progress',
            payload: {
              runId: body.runId,
              taskId,
              stage: 'EXECUTING_FINQL',
              message: 'Đang thực thi truy vấn Read-Only trên Sandbox...',
            },
          });

          await processNextQueuedTask(db);
        }

        const latestTasks = listTasks(db, sReq.demoSessionId, { runId: body.runId });
        const targetTask = latestTasks.find((t) => t.task_id === taskId) ?? latestTasks[latestTasks.length - 1];

        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'SYNTHESIZING',
            message: 'Đang tổng hợp câu trả lời (Zero-PII-to-LLM)...',
          },
        });

        const grounded = await answerGroundedCopilotQuestion({
          question: body.message,
          rawFinqlResult: targetTask?.result_payload ?? {},
          citedTaskIds: targetTask ? [targetTask.task_id] : [taskId],
        });

        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'COMPLETED',
            message: 'Hoàn tất tổng hợp câu trả lời.',
            answer: grounded.answer,
            citedTaskIds: targetTask ? [targetTask.task_id] : [taskId],
            aiMode: grounded.aiMode,
          },
        });
      } catch (err) {
        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'FAILED',
            message: err instanceof Error ? err.message : 'Copilot error',
          },
        });
      }
    })();
  } catch (err) {
    next(err);
  }
});

copilotRoutes.post('/finql/execute', async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const body = FinqlExecuteSchema.parse(req.body);
    const db = getDb();
    const runRow = db
      .prepare('SELECT ticket_id FROM runs WHERE session_id = ? AND run_id = ?')
      .get(sReq.demoSessionId, body.runId) as { ticket_id: string } | undefined;

    if (!runRow) {
      res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found' } });
      return;
    }

    const taskId = `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    db.prepare(
      `INSERT INTO tasks (
         task_id, session_id, run_id, ticket_id, task_type, status,
         requested_by_role, idempotency_key, compiled_finql, created_at
       ) VALUES (?, ?, ?, ?, 'FINQL_QUERY', 'QUEUED', ?, ?, ?, ?)`,
    ).run(
      taskId,
      sReq.demoSessionId,
      body.runId,
      runRow.ticket_id,
      sReq.actorRole,
      `console:${taskId}`,
      body.query,
      new Date().toISOString(),
    );

    await processNextQueuedTask(db);
    const created = listTasks(db, sReq.demoSessionId, { runId: body.runId }).find((t) => t.task_id === taskId);
    res.json({ task: created ? serializeTaskForActor(db, created, sReq.actorRole, sReq.actorId) : null });
  } catch (err) {
    next(err);
  }
});

copilotRoutes.get('/tasks', (req, res) => {
  const sReq = getSessionContext(req);
  const db = getDb();
  const runId = typeof req.query.run_id === 'string' ? req.query.run_id : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const tasks = listTasks(db, sReq.demoSessionId, { runId, status }).map((t) =>
    serializeTaskForActor(db, t, sReq.actorRole, sReq.actorId),
  );
  res.json({ tasks });
});
