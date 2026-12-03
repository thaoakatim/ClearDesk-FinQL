import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { SseEvent } from '@shared/types';
import { sseHub } from '@server/engine/sse-hub';
import { retryDelayMs } from '@server/engine/worker';
import { closeHttp, db, http, inject, newSession, runDetail, staff } from './helpers';

afterAll(closeHttp);
afterEach(() => {
  vi.restoreAllMocks();
});

function deadLetter(taskId: string): void {
  db()
    .prepare("UPDATE tasks SET status = 'DEAD_LETTERED', result_payload = NULL, error_code = 'ERR_WORKER_EXECUTION' WHERE task_id = ?")
    .run(taskId);
}

describe('POST /runs/:runId/rerun-evidence', () => {
  it('a dead-lettered evidence query is queued again; the run gets its policy back', async () => {
    const sid = newSession('rerun-ok');
    const { runId, taskId } = await inject(sid, 'duplicate-clean');
    deadLetter(taskId);
    const before = await runDetail(sid, runId);
    expect(before.policyEvaluation).toBeNull();
    expect(before.evidenceRerunAvailable).toBe(true);

    const res = await http().post(`/api/runs/${runId}/rerun-evidence`).set(staff(sid));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ runId, taskStatus: 'SUCCEEDED' });

    const after = await runDetail(sid, runId);
    expect(after.policyEvaluation?.allowedToExecute).toBe(true);
    expect(after.evidenceRerunAvailable).toBe(false);
    expect(after.auditLogs.map((a) => a.action)).toContain('EVIDENCE_QUERY_RERUN');
  });

  it('refuses when there is evidence, when the query failed validation, and for an unknown run', async () => {
    const sid = newSession('rerun-refused');
    const { runId, taskId } = await inject(sid, 'duplicate-clean');
    const withEvidence = await http().post(`/api/runs/${runId}/rerun-evidence`).set(staff(sid));
    expect(withEvidence.status).toBe(409);
    expect(withEvidence.body.error.code).toBe('ERR_EVIDENCE_PRESENT');

    db().prepare("UPDATE tasks SET status = 'FAILED_VALIDATION', result_payload = NULL WHERE task_id = ?").run(taskId);
    const invalid = await http().post(`/api/runs/${runId}/rerun-evidence`).set(staff(sid));
    expect(invalid.status).toBe(409);
    expect(invalid.body.error.code).toBe('ERR_EVIDENCE_QUERY_NOT_FAILED');

    expect((await http().post('/api/runs/RUN-NOPE/rerun-evidence').set(staff(sid))).status).toBe(404);
  });
});

describe('Worker events and retry backoff', () => {
  it('a finished FinQL task is pushed as task.updated together with its FINQL_EXECUTED audit row', async () => {
    const events: SseEvent[] = [];
    const publish = sseHub.publish.bind(sseHub);
    vi.spyOn(sseHub, 'publish').mockImplementation((sessionId, runId, event) => {
      events.push(event);
      return publish(sessionId, runId, event);
    });
    const sid = newSession('events-finql');
    const { taskId } = await inject(sid, 'duplicate-clean');

    expect(events.some((e) => e.type === 'task.updated' && e.payload.task_id === taskId && e.payload.status === 'SUCCEEDED')).toBe(true);
    expect(events.some((e) => e.type === 'audit.appended' && e.payload.action === 'FINQL_EXECUTED' && e.payload.task_id === taskId)).toBe(true);
  });

  it('retry delays double from 1s with at most 250ms jitter', () => {
    expect(retryDelayMs(1, () => 0)).toBe(1_000);
    expect(retryDelayMs(2, () => 0)).toBe(2_000);
    expect(retryDelayMs(3, () => 0)).toBe(4_000);
    expect(retryDelayMs(1, () => 0.999)).toBe(1_249);
  });
});
