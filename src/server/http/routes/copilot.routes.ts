import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { CopilotChatAcceptedResponse } from '@shared/types';
import { answerGroundedCopilotQuestion } from '@server/ai/copilot-agent';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { getDb } from '@server/db/client';
import { can, PERMISSION_MATRIX } from '@shared/permissions';
import { getRun, getTicket, insertTask, listTasks } from '@server/db/repositories/workflow.repo';
import { sseHub } from '@server/engine/sse-hub';
import { runTaskNow } from '@server/engine/worker';
import { WorkflowError } from '@server/engine/workflow-error';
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
    const runRow = getRun(db, sReq.demoSessionId, body.runId);
    if (!runRow) {
      res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found' } });
      return;
    }
    const ticketRow = getTicket(db, sReq.demoSessionId, runRow.ticket_id);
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
            message: 'Đang hiểu câu hỏi và chuẩn bị tra cứu...',
          },
        });

        // Message first so IDs the user typed win; the ticket context keeps generated
        // queries inside the NĐ 13/2023 ticket scope when the message names no target.
        const prompt = ticketRow
          ? `${body.message}\n[Ticket context: ${runRow.playbook_type} ${ticketRow.subject_ref_id}]`
          : body.message;
        const generated = await generateFinqlSpecFromNaturalLanguage(prompt);

        insertTask(db, {
          sessionId: sReq.demoSessionId,
          taskId,
          runId: body.runId,
          ticketId: runRow.ticket_id,
          taskType: 'FINQL_QUERY',
          status: 'QUEUED',
          requestedByRole: sReq.actorRole,
          idempotencyKey: `copilot:${taskId}`,
          aiSpec: generated.spec,
          compiledFinql: generated.compiledFinql,
          inputPayload: { actorId: sReq.actorId, source: 'COPILOT_CHAT' },
          createdAt: new Date().toISOString(),
        });

        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'EXECUTING_FINQL',
            message: 'Đang tra cứu dữ liệu của ticket (chỉ đọc, không thay đổi gì)...',
          },
        });

        // H6: only this request's own task, never the oldest task of another session.
        const targetTask = await runTaskNow(db, sReq.demoSessionId, taskId);

        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'SYNTHESIZING',
            message: 'Đang soạn câu trả lời từ dữ liệu đã che thông tin cá nhân...',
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
            message: 'Đã soạn xong câu trả lời.',
            answer: grounded.answer,
            citedTaskIds: targetTask ? [targetTask.task_id] : [taskId],
            aiMode: grounded.aiMode,
          },
        });
      } catch (err) {
        console.error(`[Copilot] Chat failed on run ${body.runId} task ${taskId}:`, err);
        const detail = err instanceof Error ? err.message : 'Copilot error';
        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'FAILED',
            message:
              process.env.NODE_ENV === 'production'
                ? 'Chưa soạn được câu trả lời. Vui lòng thử lại.'
                : detail,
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
    if (!can(sReq.actorRole, 'RUN_FINQL_CONSOLE')) {
      throw new WorkflowError(403, 'ERR_ROLE_FORBIDDEN', PERMISSION_MATRIX.RUN_FINQL_CONSOLE.deniedReason, {
        action: 'RUN_FINQL_CONSOLE',
        role: sReq.actorRole,
      });
    }
    const db = getDb();
    const runRow = getRun(db, sReq.demoSessionId, body.runId);

    if (!runRow) {
      res.status(404).json({ error: { code: 'ERR_RUN_NOT_FOUND', message: 'Run not found' } });
      return;
    }

    const taskId = `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    insertTask(db, {
      sessionId: sReq.demoSessionId,
      taskId,
      runId: body.runId,
      ticketId: runRow.ticket_id,
      taskType: 'FINQL_QUERY',
      status: 'QUEUED',
      requestedByRole: sReq.actorRole,
      idempotencyKey: `console:${taskId}`,
      compiledFinql: body.query,
      inputPayload: { actorId: sReq.actorId, source: 'FINQL_CONSOLE' },
      createdAt: new Date().toISOString(),
    });

    // H6: the response is always the task this request created, processed in this session.
    const created = await runTaskNow(db, sReq.demoSessionId, taskId);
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
