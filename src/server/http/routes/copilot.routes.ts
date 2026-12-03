import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { CopilotChatAcceptedResponse, FinqlExplainResponse } from '@shared/types';
import { answerGroundedCopilotQuestion, explainFinqlResult } from '@server/ai/copilot-agent';
import { aiDeadline } from '@server/ai/provider';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import { getDb } from '@server/db/client';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { getRun, getTask, getTicket, insertTask, listTasks } from '@server/db/repositories/workflow.repo';
import { publishAudit } from '@server/engine/run-events';
import { sseHub } from '@server/engine/sse-hub';
import { runTaskNow } from '@server/engine/worker';
import { assertCan, WorkflowError } from '@server/engine/workflow-error';
import { serializeTaskForActor } from '../middleware/mask-serializer';
import { aiRateLimiter, finqlConsoleRateLimiter } from '../middleware/rate-limiter';
import { getSessionContext } from '../middleware/session-context';

export const copilotRoutes = Router();

/** actor id on the COPILOT_OUT_OF_SCOPE audit row. */
const COPILOT_AGENT_ID = 'agent-1-copilot';
/** Spec generation + synthesis of one chat answer, every provider included. */
export const COPILOT_AI_BUDGET_MS = 25_000;

const ChatSchema = z.object({
  runId: z.string().min(1),
  message: z.string().min(1).max(1000),
});

/** Vietnamese, user-facing reason for a Copilot query that did not run. No query text or PII. */
function copilotFailureMessage(errorCode: string): string {
  switch (errorCode) {
    case 'ERR_FINQL_OUT_OF_TICKET_SCOPE':
      return 'Truy vấn nằm ngoài phạm vi ticket (Nghị định 13/2023/NĐ-CP) nên đã bị chặn trước khi đọc dữ liệu. Cảnh báo SOC đã được ghi nhận.';
    case 'ERR_FINQL_MUTATION_FORBIDDEN':
      return 'Hệ thống chỉ cho phép đọc dữ liệu; câu lệnh ghi hoặc xóa đã bị chặn.';
    case 'ERR_TASK_NOT_FINISHED':
      return 'Truy vấn chưa hoàn tất trong thời gian chờ. Vui lòng thử lại sau ít giây.';
    default:
      return 'Không thể thực hiện việc tra cứu. Vui lòng kiểm tra lại câu hỏi hoặc thử lại.';
  }
}

const FinqlExecuteSchema = z.object({
  runId: z.string().min(1),
  query: z.string().min(1).max(2000),
});

copilotRoutes.post('/copilot/chat', aiRateLimiter, (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'USE_COPILOT');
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

    // One AI budget for the whole answer (spec generation + synthesis).
    const deadlineAt = aiDeadline(COPILOT_AI_BUDGET_MS);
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
        const generated = await generateFinqlSpecFromNaturalLanguage(prompt, { deadlineAt });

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

        // A query that did not succeed has no data to ground an answer on. Say so, with the reason,
        // instead of answering from `{}` and reporting COMPLETED.
        if (!targetTask || targetTask.status !== 'SUCCEEDED') {
          const errorCode = targetTask?.error_code ?? 'ERR_TASK_NOT_FINISHED';
          sseHub.publish(sReq.demoSessionId, body.runId, {
            type: 'copilot.progress',
            payload: {
              runId: body.runId,
              taskId,
              stage: 'FAILED',
              message: copilotFailureMessage(errorCode),
              errorCode,
            },
          });
          return;
        }

        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'SYNTHESIZING',
            message: 'Đang soạn câu trả lời từ dữ liệu đã che thông tin cá nhân...',
          },
        });

        const citedTaskIds = [targetTask.task_id];
        const grounded = await answerGroundedCopilotQuestion({
          question: body.message,
          rawFinqlResult: targetTask.result_payload ?? {},
          citedTaskIds,
          deadlineAt,
        });

        if (grounded.outOfScope) {
          // SOC trail of refused questions. audit_logs is readable by Tier 1: never the question text.
          try {
            const audit = appendAuditLog(db, {
              sessionId: sReq.demoSessionId,
              runId: body.runId,
              taskId,
              actorType: 'AGENT_1',
              actorId: COPILOT_AGENT_ID,
              action: 'COPILOT_OUT_OF_SCOPE',
              detail: {
                ai_mode: grounded.aiMode,
                detected_by: grounded.detectedBy,
                requested_by: sReq.actorId,
                requested_by_role: sReq.actorRole,
              },
            });
            publishAudit(sReq.demoSessionId, body.runId, audit);
          } catch (auditErr) {
            console.error(`[Copilot] COPILOT_OUT_OF_SCOPE audit failed on run ${body.runId} task ${taskId}:`, auditErr);
          }
        }

        sseHub.publish(sReq.demoSessionId, body.runId, {
          type: 'copilot.progress',
          payload: {
            runId: body.runId,
            taskId,
            stage: 'COMPLETED',
            message: grounded.outOfScope ? 'Câu hỏi nằm ngoài phạm vi hỗ trợ.' : 'Hoàn tất tổng hợp câu trả lời.',
            answer: grounded.answer,
            aiMode: grounded.aiMode,
            ...(grounded.outOfScope ? { outOfScope: true } : { citedTaskIds }),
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

copilotRoutes.post('/finql/execute', finqlConsoleRateLimiter, async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    const body = FinqlExecuteSchema.parse(req.body);
    assertCan(sReq.actorRole, 'RUN_FINQL_CONSOLE');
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

/** FinQL Console explanation: the model gets one budget of this length (15s server timeout, AGENTS.md section D). */
export const FINQL_EXPLAIN_BUDGET_MS = 15_000;

const FinqlExplainSchema = z.object({
  runId: z.string().min(1),
  taskId: z.string().min(1),
});

/**
 * Explains the result of a FinQL Console command in plain Vietnamese. The data comes from the task row of this session
 * (never from the request body), is masked before it reaches the model, and the answer is not stored anywhere.
 */
copilotRoutes.post('/finql/explain', aiRateLimiter, async (req, res, next) => {
  try {
    const sReq = getSessionContext(req);
    assertCan(sReq.actorRole, 'RUN_FINQL_CONSOLE');
    const body = FinqlExplainSchema.parse(req.body);
    const db = getDb();

    if (!getRun(db, sReq.demoSessionId, body.runId)) {
      throw new WorkflowError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');
    }
    const task = getTask(db, sReq.demoSessionId, body.taskId);
    if (!task || task.run_id !== body.runId || task.task_type !== 'FINQL_QUERY') {
      throw new WorkflowError(404, 'ERR_TASK_NOT_FOUND', 'FinQL task not found in this run');
    }
    if (task.status !== 'SUCCEEDED') {
      throw new WorkflowError(409, 'ERR_TASK_NOT_FINISHED', 'FinQL task has no result to explain');
    }

    const explanation = await explainFinqlResult({
      compiledFinql: task.compiled_finql,
      rawFinqlResult: task.result_payload ?? {},
      citedTaskIds: [task.task_id],
      deadlineAt: aiDeadline(FINQL_EXPLAIN_BUDGET_MS),
    });
    const response: FinqlExplainResponse = explanation;
    res.json(response);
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
