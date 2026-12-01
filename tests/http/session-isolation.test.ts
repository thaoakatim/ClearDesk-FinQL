import { afterAll, describe, expect, it } from 'vitest';
import { approve, balance, closeHttp, http, inject, newSession, staff } from './helpers';

afterAll(closeHttp);

describe('Multi-judge session isolation over HTTP', () => {
  it("judge B neither sees nor acts on judge A's tickets and runs", async () => {
    const judgeA = newSession('iso-a');
    const judgeB = newSession('iso-b');
    const { runId, ticketId } = await inject(judgeA, 'duplicate-clean');

    const listB = await http().get('/api/tickets').set(staff(judgeB));
    expect(listB.status).toBe(200);
    expect((listB.body.tickets as Array<{ ticket_id: string }>).some((t) => t.ticket_id === ticketId)).toBe(false);

    expect((await http().get(`/api/runs/${runId}`).set(staff(judgeB))).status).toBe(404);
    expect((await approve(judgeB, runId, 'CSKH_TIER1', { decision: 'APPROVED' })).status).toBe(404);
    expect((await http().post(`/api/runs/${runId}/escalate-scam`).set(staff(judgeB)).send({})).status).toBe(404);
    expect(
      (await http().post('/api/finql/execute').set(staff(judgeB)).send({ runId, query: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001")' }))
        .status,
    ).toBe(404);
    expect(balance(judgeA, 'ACC-OLD-A').available_vnd).toBe(2_450_000);
  });

  it("Reset Sandbox in judge A's session leaves judge B's data untouched", async () => {
    const judgeA = newSession('reset-a');
    const judgeB = newSession('reset-b');
    const a = await inject(judgeA, 'duplicate-clean');
    const b = await inject(judgeB, 'duplicate-clean');
    expect((await approve(judgeB, b.runId, 'CSKH_TIER1', { decision: 'APPROVED' })).status).toBe(200);
    expect(balance(judgeB, 'ACC-NEW-B').available_vnd).toBe(2_600_000);

    const reset = await http().post('/api/sandbox/reset').set(staff(judgeA));
    expect(reset.body).toEqual({ reset: true, sessionId: judgeA });

    expect((await http().get(`/api/runs/${a.runId}`).set(staff(judgeA))).status).toBe(404);
    expect((await http().get(`/api/runs/${b.runId}`).set(staff(judgeB))).status).toBe(200);
    expect(balance(judgeB, 'ACC-NEW-B').available_vnd).toBe(2_600_000);
  });
});
