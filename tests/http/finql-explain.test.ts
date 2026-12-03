import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { aiRouter } from '@server/ai/provider';
import { getRun, insertTask } from '@server/db/repositories/workflow.repo';
import { closeHttp, countRows, db, http, inject, newSession, staff } from './helpers';

afterAll(closeHttp);

afterEach(() => {
  vi.restoreAllMocks();
});

const IDENTITY_QUERY = 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001") CHECK POLICY "SAFE_CONSOLIDATION_V1"';

async function runConsole(sessionId: string, runId: string, query: string): Promise<{ taskId: string; status: string }> {
  const res = await http().post('/api/finql/execute').set(staff(sessionId)).send({ runId, query });
  expect(res.status).toBe(200);
  return { taskId: res.body.task.task_id as string, status: res.body.task.status as string };
}

function explain(sessionId: string, body: Record<string, unknown>, role: 'CSKH_TIER1' | 'RISK_OPS_TIER2' = 'CSKH_TIER1') {
  return http().post('/api/finql/explain').set(staff(sessionId, role)).send(body);
}

describe('POST /api/finql/explain: FinQL Console explanation over HTTP', () => {
  it('explains the result of a console task; the model sees masked data and the answer is not stored', async () => {
    const sid = newSession('explain-ok');
    const { runId } = await inject(sid, 'duplicate-clean');
    const { taskId, status } = await runConsole(sid, runId, IDENTITY_QUERY);
    expect(status).toBe('SUCCEEDED');

    const synth = vi.spyOn(aiRouter, 'synthesizeText').mockResolvedValue({ data: 'Khách có 2 ví, không có nợ.', aiMode: 'bedrock' });
    const tasksBefore = countRows('SELECT COUNT(*) AS n FROM tasks WHERE session_id = ?', sid);
    const auditBefore = countRows('SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ?', sid);

    const res = await explain(sid, { runId, taskId });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ answer: 'Khách có 2 ví, không có nợ.', aiMode: 'bedrock', citedTaskIds: [taskId] });

    const prompt = synth.mock.calls[0][0];
    expect(prompt).toContain(taskId);
    expect(prompt).not.toContain('079201004512');
    expect(prompt).not.toContain('0909123456');

    // Nothing is written: no new task and no new audit row.
    expect(countRows('SELECT COUNT(*) AS n FROM tasks WHERE session_id = ?', sid)).toBe(tasksBefore);
    expect(countRows('SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ?', sid)).toBe(auditBefore);
  });

  it('with no AI available it still answers 200 with the fixed sentence', async () => {
    const sid = newSession('explain-fallback');
    const { runId } = await inject(sid, 'duplicate-clean');
    const { taskId } = await runConsole(sid, runId, IDENTITY_QUERY);

    const res = await explain(sid, { runId, taskId }); // vitest runs with AI_PROVIDER=fallback
    expect(res.status).toBe(200);
    expect(res.body.aiMode).toBe('fallback');
    expect(typeof res.body.answer).toBe('string');
    expect(res.body.answer.length).toBeGreaterThan(0);
  });

  it('RISK_OPS_TIER2 may explain too, and the model still gets the masked data', async () => {
    const sid = newSession('explain-tier2');
    const { runId } = await inject(sid, 'duplicate-clean');
    const { taskId } = await runConsole(sid, runId, IDENTITY_QUERY);
    const synth = vi.spyOn(aiRouter, 'synthesizeText').mockResolvedValue({ data: 'Có 2 ví.', aiMode: 'bedrock' });

    const res = await explain(sid, { runId, taskId }, 'RISK_OPS_TIER2');
    expect(res.status).toBe(200);
    expect(synth.mock.calls[0][0]).not.toContain('079201004512');
  });

  it('a task of another session is 404 ERR_TASK_NOT_FOUND (or ERR_RUN_NOT_FOUND for its run)', async () => {
    const owner = newSession('explain-owner');
    const { runId } = await inject(owner, 'duplicate-clean');
    const { taskId } = await runConsole(owner, runId, IDENTITY_QUERY);

    const other = newSession('explain-other');
    const own = await inject(other, 'duplicate-clean');

    const wrongRun = await explain(other, { runId, taskId });
    expect(wrongRun.status).toBe(404);
    expect(wrongRun.body.error.code).toBe('ERR_RUN_NOT_FOUND');

    const wrongTask = await explain(other, { runId: own.runId, taskId });
    expect(wrongTask.status).toBe(404);
    expect(wrongTask.body.error.code).toBe('ERR_TASK_NOT_FOUND');
  });

  it('a task of another run of the same session is 404 ERR_TASK_NOT_FOUND', async () => {
    const sid = newSession('explain-two-runs');
    const first = await inject(sid, 'duplicate-clean');
    const second = await inject(sid, 'fake-bill-napas-timeout');
    const { taskId } = await runConsole(sid, first.runId, IDENTITY_QUERY);

    const res = await explain(sid, { runId: second.runId, taskId });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ERR_TASK_NOT_FOUND');
  });

  it('a task that did not run to the end has nothing to explain: 409 ERR_TASK_NOT_FINISHED', async () => {
    const sid = newSession('explain-refused');
    const { runId } = await inject(sid, 'duplicate-clean');
    const { taskId, status } = await runConsole(sid, runId, 'DELETE FROM wallet_accounts');
    expect(status).toBe('FAILED_VALIDATION');

    const synth = vi.spyOn(aiRouter, 'synthesizeText');
    const res = await explain(sid, { runId, taskId });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_TASK_NOT_FINISHED');
    expect(synth).not.toHaveBeenCalled();
  });

  it('a task that is not a FinQL query (the Copilot synthesis) is 404 ERR_TASK_NOT_FOUND', async () => {
    const sid = newSession('explain-wrong-type');
    const { runId } = await inject(sid, 'duplicate-clean');
    const synthesisId = 'TSK-SYNTH-TEST';
    insertTask(db(), {
      sessionId: sid,
      taskId: synthesisId,
      runId,
      ticketId: getRun(db(), sid, runId)?.ticket_id ?? '',
      taskType: 'COPILOT_SYNTHESIS',
      status: 'SUCCEEDED',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: `test:${synthesisId}`,
      createdAt: new Date().toISOString(),
    });

    const res = await explain(sid, { runId, taskId: synthesisId });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ERR_TASK_NOT_FOUND');
  });

  it('a body without runId or taskId is a 400 validation error', async () => {
    const sid = newSession('explain-bad-body');
    const res = await explain(sid, { runId: 'RUN-X' });
    expect(res.status).toBe(400);
  });

  it('shares the AI budget of the session: the 41st AI call within 10 minutes is 429', async () => {
    const sid = newSession('explain-rate');
    const { runId } = await inject(sid, 'duplicate-clean'); // 1 call
    const { taskId } = await runConsole(sid, runId, IDENTITY_QUERY); // not an AI call
    for (let i = 0; i < 39; i++) {
      expect((await explain(sid, { runId, taskId })).status).toBe(200); // calls 2 to 40
    }
    const res = await explain(sid, { runId, taskId });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ERR_RATE_LIMIT_SESSION');
  }, 30_000);
});
