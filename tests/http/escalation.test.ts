import { afterAll, describe, expect, it } from 'vitest';
import type { MoneyTrailGraph } from '@shared/types';
import { accountStatus, approve, closeHttp, countRows, http, inject, newSession, runDetail, staff } from './helpers';

afterAll(closeHttp);

function escalate(sessionId: string, runId: string) {
  return http()
    .post(`/api/runs/${runId}/escalate-scam`)
    .set(staff(sessionId))
    .send({ reason: 'Nghi vấn chiếm đoạt tài khoản', idempotencyKey: `esc:${runId}` });
}

const childCount = (sid: string, parentRunId: string) =>
  countRows('SELECT COUNT(*) AS n FROM runs WHERE session_id = ? AND parent_run_id = ?', sid, parentRunId);

describe('H3 — PB1→PB3 and PB4→PB3 escalation', () => {
  it('duplicate-ato-scam auto-opens exactly one PB3 child with a SUCCEEDED TRACE that has edges', async () => {
    const sid = newSession('esc-ato');
    const { runId } = await inject(sid, 'duplicate-ato-scam');

    const parent = await runDetail(sid, runId);
    expect(parent.policyEvaluation?.tier).toBe('AUTO_ESCALATE_ATO');
    expect(parent.run.status).toBe('ESCALATED_SCAM');
    expect(parent.ticket.status).toBe('ESCALATED');
    expect(parent.childRuns).toHaveLength(1);
    expect(parent.childRuns?.[0]).toMatchObject({
      playbook_type: 'PLAYBOOK_3_SCAM_FREEZE',
      status: 'WAITING_HUMAN',
      trigger_source: 'ESCALATED_FROM_ATO',
    });

    const child = await runDetail(sid, parent.childRuns![0].run_id);
    expect(child.run.parent_run_id).toBe(runId);
    const trace = child.tasks.find((t) => t.task_type === 'FINQL_QUERY');
    expect(trace?.status).toBe('SUCCEEDED');
    expect(trace?.compiled_finql).toBe(
      'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-ATO-TARGET" DEPTH 3 HOPS WITHIN LAST 15 MINUTES',
    );
    const graph = trace?.result_payload as unknown as MoneyTrailGraph;
    expect(graph.edges.length).toBeGreaterThan(0);
    expect(graph.flaggedAccountIds).toContain('ACC-ATO-ROGUE');
    expect(child.policyEvaluation?.allowedToExecute).toBe(true);
    // Opening the child froze nothing.
    expect(accountStatus(sid, 'ACC-ATO-ROGUE')).toBe('ACTIVE');
    expect(countRows("SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ? AND action = 'SOC_INSIDER_THREAT_ALERT'", sid)).toBe(0);

    // The consolidation itself stays blocked.
    const consolidate = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(consolidate.status).toBe(409);
  });

  it('calling escalate-scam twice still leaves one child (deduplicated)', async () => {
    const sid = newSession('esc-twice');
    const { runId } = await inject(sid, 'duplicate-ato-scam');
    const autoChild = (await runDetail(sid, runId)).childRuns![0].run_id;

    const first = await escalate(sid, runId);
    const second = await escalate(sid, runId);
    for (const res of [first, second]) {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ parentRunId: runId, escalatedRunId: autoChild, deduplicated: true });
    }
    expect(childCount(sid, runId)).toBe(1);
  });

  it('estate-phase1-postmortem-fraud opens one PB3 child tracing the drain; the PB4 parent stays approvable', async () => {
    const sid = newSession('esc-estate');
    const { runId } = await inject(sid, 'estate-phase1-postmortem-fraud');

    const parent = await runDetail(sid, runId);
    expect(parent.policyEvaluation?.escalation?.trigger).toBe('POST_MORTEM_DRAINING_ALERT');
    expect(parent.run.status).toBe('WAITING_HUMAN');
    expect(parent.childRuns).toHaveLength(1);
    expect(parent.childRuns?.[0].trigger_source).toBe('POST_MORTEM_DRAINING_ALERT');

    const child = await runDetail(sid, parent.childRuns![0].run_id);
    const trace = child.tasks.find((t) => t.task_type === 'FINQL_QUERY');
    expect(trace?.status).toBe('SUCCEEDED');
    const graph = trace?.result_payload as unknown as MoneyTrailGraph;
    expect(graph.rootAccountId).toBe('ACC-ESTATE-001');
    expect(graph.edges.some((e) => e.to_account_id === 'ACC-MULE-F1')).toBe(true);

    // The estate still needs its own Phase 1 protection.
    const phase1 = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    expect(phase1.status).toBe(200);
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('FROZEN_ESTATE_HOLD');
    expect(childCount(sid, runId)).toBe(1);
  });

  it('the PB3 child freeze needs Tier 2 and never freezes the account under takeover', async () => {
    const sid = newSession('esc-freeze');
    const { runId } = await inject(sid, 'duplicate-ato-scam');
    const childRunId = (await runDetail(sid, runId)).childRuns![0].run_id;

    expect((await approve(sid, childRunId, 'CSKH_TIER1', { decision: 'APPROVED' })).status).toBe(403);
    const res = await approve(sid, childRunId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(res.status).toBe(200);
    expect(accountStatus(sid, 'ACC-ATO-ROGUE')).toBe('FROZEN_OUTBOUND');
    expect(accountStatus(sid, 'ACC-ATO-TARGET')).toBe('ACTIVE');
    // The PB1 parent handed the case to PB3: once the freeze is done, the ticket is resolved.
    expect((await runDetail(sid, runId)).ticket.status).toBe('RESOLVED');
  });

  it('a PB3 child of a PB4 estate does not close the estate ticket (Phase 1 still decides it)', async () => {
    const sid = newSession('esc-estate-freeze');
    const { runId, ticketId } = await inject(sid, 'estate-phase1-postmortem-fraud');
    const childRunId = (await runDetail(sid, runId)).childRuns![0].run_id;
    expect((await approve(sid, childRunId, 'RISK_OPS_TIER2', { decision: 'APPROVED' })).body.runStatus).toBe('COMPLETED');
    expect((await runDetail(sid, runId)).ticket).toMatchObject({ ticket_id: ticketId, status: 'WAITING_HUMAN' });
  });

  it('a clean PB1 case is escalated only on demand; PB2 cannot be escalated', async () => {
    const sid = newSession('esc-manual');
    const { runId } = await inject(sid, 'duplicate-clean');
    expect(childCount(sid, runId)).toBe(0);

    const created = await escalate(sid, runId);
    expect(created.status).toBe(201);
    expect(created.body.deduplicated).toBe(false);
    const child = await runDetail(sid, created.body.escalatedRunId as string);
    expect(child.tasks.find((t) => t.task_id === created.body.traceTaskId)?.status).toBe('SUCCEEDED');
    expect((await runDetail(sid, runId)).run.status).toBe('ESCALATED_SCAM');

    const fakeBill = await inject(sid, 'fake-bill-napas-timeout');
    const refused = await escalate(sid, fakeBill.runId);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('ERR_ESCALATION_NOT_APPLICABLE');
  });
});
