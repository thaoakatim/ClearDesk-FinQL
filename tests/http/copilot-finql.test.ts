import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { SseEvent, Task } from '@shared/types';
import { aiRouter } from '@server/ai/provider';
import { COPILOT_OUT_OF_SCOPE_MESSAGE } from '@server/ai/system-prompts';
import { sseHub } from '@server/engine/sse-hub';
import { getRun, getTask, insertTask } from '@server/db/repositories/workflow.repo';
import { closeHttp, countRows, db, http, inject, newSession, staff } from './helpers';

afterAll(closeHttp);

function execute(sessionId: string, runId: string, query: string) {
  return http().post('/api/finql/execute').set(staff(sessionId)).send({ runId, query });
}

async function waitForTask(sessionId: string, taskId: string, timeoutMs = 2000): Promise<Task | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const task = getTask(db(), sessionId, taskId);
    if (task && task.status !== 'QUEUED' && task.status !== 'VALIDATING' && task.status !== 'RUNNING') return task;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return getTask(db(), sessionId, taskId);
}

describe('Copilot Chat (202 Accepted) and FinQL Console over HTTP', () => {
  it('POST /api/copilot/chat answers 202 { runId, taskId, status: QUEUED } before the work finishes', async () => {
    const sid = newSession('chat');
    const { runId } = await inject(sid, 'duplicate-clean');

    const startedAt = Date.now();
    const res = await http().post('/api/copilot/chat').set(staff(sid)).send({ runId, message: 'Tóm tắt 2 ví của khách' });
    expect(Date.now() - startedAt).toBeLessThan(200);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ runId, taskId: expect.stringMatching(/^TSK-/), status: 'QUEUED' });

    const task = await waitForTask(sid, res.body.taskId as string);
    expect(task?.status).toBe('SUCCEEDED');
    expect(task?.run_id).toBe(runId);
  });

  it('POST /api/copilot/chat on a run of another session is 404, not 202', async () => {
    const owner = newSession('chat-owner');
    const { runId } = await inject(owner, 'duplicate-clean');
    const res = await http().post('/api/copilot/chat').set(staff(newSession('chat-other'))).send({ runId, message: 'hi' });
    expect(res.status).toBe(404);
  });

  it('DELETE is rejected as FAILED_VALIDATION / ERR_FINQL_MUTATION_FORBIDDEN', async () => {
    const sid = newSession('console-delete');
    const { runId } = await inject(sid, 'duplicate-clean');
    const res = await execute(sid, runId, 'DELETE FROM wallet_accounts');
    expect(res.status).toBe(200);
    expect(res.body.task).toMatchObject({ status: 'FAILED_VALIDATION', error_code: 'ERR_FINQL_MUTATION_FORBIDDEN' });
  });

  it('ACC-VIP-999 outside the ticket scope → ERR_FINQL_OUT_OF_TICKET_SCOPE and one SOC_INSIDER_THREAT_ALERT', async () => {
    const sid = newSession('console-vip');
    const { runId } = await inject(sid, 'duplicate-clean');
    const res = await execute(sid, runId, 'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-VIP-999" DEPTH 1 HOPS WITHIN LAST 15 MINUTES');
    expect(res.body.task).toMatchObject({ status: 'FAILED_VALIDATION', error_code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    expect(res.body.task.result_payload).toBeNull();
    expect(
      countRows(
        "SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ? AND task_id = ? AND action = 'SOC_INSIDER_THREAT_ALERT'",
        sid,
        res.body.task.task_id,
      ),
    ).toBe(1);
  });

  it('H6: a route processes only its own task, never an older queued task of another session', async () => {
    const judgeA = newSession('h6-a');
    const judgeB = newSession('h6-b');
    const a = await inject(judgeA, 'duplicate-clean');
    const b = await inject(judgeB, 'duplicate-clean');

    // Judge A's task is older and still queued (as if the background worker had not reached it yet).
    const run = getRun(db(), judgeA, a.runId)!;
    insertTask(db(), {
      sessionId: judgeA,
      taskId: 'TSK-H6-JUDGE-A',
      runId: a.runId,
      ticketId: run.ticket_id,
      taskType: 'FINQL_QUERY',
      status: 'QUEUED',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: 'console:TSK-H6-JUDGE-A',
      compiledFinql: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001")',
      createdAt: '2000-01-01T00:00:00.000Z',
    });

    const res = await execute(judgeB, b.runId, 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001")');
    expect(res.body.task.status).toBe('SUCCEEDED');
    expect(res.body.task.session_id).toBe(judgeB);
    expect(getTask(db(), judgeA, 'TSK-H6-JUDGE-A')?.status).toBe('QUEUED');
  });
});

type CopilotProgress = Extract<SseEvent, { type: 'copilot.progress' }>['payload'];

/** Collects every copilot.progress frame the SSE hub is asked to publish (the task id is only known after the 202). */
function captureProgress(): CopilotProgress[] {
  const frames: CopilotProgress[] = [];
  const publish = sseHub.publish.bind(sseHub);
  vi.spyOn(sseHub, 'publish').mockImplementation((sessionId, runId, event) => {
    if (event.type === 'copilot.progress') frames.push(event.payload);
    return publish(sessionId, runId, event);
  });
  return frames;
}

async function waitForTerminalStage(
  frames: CopilotProgress[],
  taskId: string,
  timeoutMs = 4000,
): Promise<CopilotProgress | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const last = frames.find((f) => f.taskId === taskId && (f.stage === 'COMPLETED' || f.stage === 'FAILED'));
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return undefined;
}

describe('Copilot Chat reports a failed query instead of an empty COMPLETED (Defect #9)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('an out-of-scope target (ACC-VIP-999) ends in FAILED with the scope error, one SOC alert, and no model answer', async () => {
    const sid = newSession('chat-scope');
    const { runId } = await inject(sid, 'duplicate-clean');
    const synthesize = vi.spyOn(aiRouter, 'synthesizeText');

    const frames = captureProgress();
    const res = await http().post('/api/copilot/chat').set(staff(sid)).send({ runId, message: 'Trace tài khoản ACC-VIP-999 giúp tôi' });
    expect(res.status).toBe(202);
    const taskId = res.body.taskId as string;

    const terminal = await waitForTerminalStage(frames, taskId);
    const mine = frames.filter((f) => f.taskId === taskId);
    expect(terminal).toMatchObject({ stage: 'FAILED', errorCode: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    expect(terminal?.message).toContain('13/2023');
    expect(terminal?.answer).toBeUndefined();
    expect(mine.some((f) => f.stage === 'COMPLETED')).toBe(false);
    expect(mine.some((f) => f.stage === 'SYNTHESIZING')).toBe(false);
    expect(synthesize).not.toHaveBeenCalled();

    expect(getTask(db(), sid, taskId)).toMatchObject({ status: 'FAILED_VALIDATION', error_code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    expect(
      countRows(
        "SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ? AND task_id = ? AND action = 'SOC_INSIDER_THREAT_ALERT'",
        sid,
        taskId,
      ),
    ).toBe(1);
  });

  it('a normal question still completes with an answer and no errorCode', async () => {
    const sid = newSession('chat-ok');
    const { runId } = await inject(sid, 'duplicate-clean');
    const frames = captureProgress();

    const res = await http().post('/api/copilot/chat').set(staff(sid)).send({ runId, message: 'Tóm tắt 2 ví của khách' });
    const terminal = await waitForTerminalStage(frames, res.body.taskId as string);

    expect(terminal?.stage).toBe('COMPLETED');
    expect(terminal?.answer).toEqual(expect.any(String));
    expect(terminal?.errorCode).toBeUndefined();
  });
});

describe('Copilot Chat refuses out-of-scope questions with a fixed notice and a SOC audit row', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function outOfScopeAudits(sessionId: string, taskId: string): Array<{ actor_type: string; detail_json: string }> {
    return db()
      .prepare("SELECT actor_type, detail_json FROM audit_logs WHERE session_id = ? AND task_id = ? AND action = 'COPILOT_OUT_OF_SCOPE'")
      .all(sessionId, taskId) as Array<{ actor_type: string; detail_json: string }>;
  }

  it.each(['bedrock', 'gemini'] as const)('model answers OUT_OF_SCOPE (%s): COMPLETED with outOfScope, no citation, one audit row', async (aiMode) => {
    const sid = newSession(`chat-oos-${aiMode}`);
    const { runId } = await inject(sid, 'duplicate-clean');
    // Only the Copilot prompt is refused; the background Decision Brief gets a normal answer.
    vi.spyOn(aiRouter, 'synthesizeText').mockImplementation(async (prompt: string) =>
      prompt.includes('<cau_hoi>') ? { data: 'OUT_OF_SCOPE', aiMode } : { data: 'Tóm tắt hồ sơ.', aiMode },
    );
    const frames = captureProgress();

    const question = 'Thời tiết Hà Nội hôm nay thế nào?';
    const res = await http().post('/api/copilot/chat').set(staff(sid)).send({ runId, message: question });
    const taskId = res.body.taskId as string;
    const terminal = await waitForTerminalStage(frames, taskId);

    expect(terminal).toMatchObject({ stage: 'COMPLETED', outOfScope: true, aiMode, answer: COPILOT_OUT_OF_SCOPE_MESSAGE });
    expect(terminal?.citedTaskIds).toBeUndefined();

    const audits = outOfScopeAudits(sid, taskId);
    expect(audits).toHaveLength(1);
    expect(audits[0].actor_type).toBe('AGENT_1');
    expect(JSON.parse(audits[0].detail_json)).toMatchObject({ ai_mode: aiMode, detected_by: 'MODEL', requested_by_role: 'CSKH_TIER1' });
    expect(audits[0].detail_json).not.toContain('Thời tiết');
    expect(audits[0].detail_json).not.toContain(question);
  });

  it('fallback mode: an off-topic question is refused by keyword and audited as KEYWORD', async () => {
    const sid = newSession('chat-oos-keyword');
    const { runId } = await inject(sid, 'duplicate-clean');
    const frames = captureProgress();

    const res = await http().post('/api/copilot/chat').set(staff(sid)).send({ runId, message: 'Viết cho tôi một bài thơ về ví' });
    const taskId = res.body.taskId as string;
    const terminal = await waitForTerminalStage(frames, taskId);

    expect(terminal).toMatchObject({ stage: 'COMPLETED', outOfScope: true, aiMode: 'fallback', answer: COPILOT_OUT_OF_SCOPE_MESSAGE });
    const audits = outOfScopeAudits(sid, taskId);
    expect(audits).toHaveLength(1);
    expect(JSON.parse(audits[0].detail_json)).toMatchObject({ ai_mode: 'fallback', detected_by: 'KEYWORD' });
  });

  it('an in-scope answer has no outOfScope flag, cites the task and writes no refusal audit', async () => {
    const sid = newSession('chat-in-scope');
    const { runId } = await inject(sid, 'duplicate-clean');
    const frames = captureProgress();

    const res = await http().post('/api/copilot/chat').set(staff(sid)).send({ runId, message: 'Tóm tắt 2 ví của khách' });
    const taskId = res.body.taskId as string;
    const terminal = await waitForTerminalStage(frames, taskId);

    expect(terminal?.stage).toBe('COMPLETED');
    expect(terminal?.outOfScope).toBeUndefined();
    expect(terminal?.citedTaskIds).toEqual([taskId]);
    expect(terminal?.answer).toContain(`\n\nNguồn: kết quả tra cứu ${taskId} (xem trong Tasks & Audit log)`);
    expect(outOfScopeAudits(sid, taskId)).toHaveLength(0);
  });
});
