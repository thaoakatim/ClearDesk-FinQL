import { afterAll, describe, expect, it } from 'vitest';
import type { OpenEstatePhase2Response } from '@shared/types';
import { ESTATE_PHASE2_TRIGGER } from '@shared/types';
import { verifyAuditChain } from '@server/db/repositories/audit.repo';
import { getTicket, listSagaSteps } from '@server/db/repositories/workflow.repo';
import { accountStatus, approve, balance, closeHttp, countRows, db, http, inject, newSession, runDetail, staff } from './helpers';
import { analyzeSample, confirmOk } from './vision-helpers';
import { waitForDecisionBrief } from './wait-helpers';

afterAll(closeHttp);

function openPhase2(sessionId: string, runId: string, role: 'CSKH_TIER1' | 'RISK_OPS_TIER2' = 'CSKH_TIER1') {
  return http().post(`/api/runs/${runId}/estate-phase2`).set(staff(sessionId, role));
}

/** Injects the PB4 Phase 1 scenario and completes Phase 1 (Tier 1 approval). */
async function completePhase1(label: string) {
  const sid = newSession(label);
  const { runId, ticketId } = await inject(sid, 'estate-phase1-postmortem-fraud');
  const phase1 = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
  expect(phase1.status).toBe(200);
  expect(phase1.body.runStatus).toBe('COMPLETED');
  return { sid, runId, ticketId };
}

describe('PB4 Phase 2 as a linked child run (POST /api/runs/:runId/estate-phase2)', () => {
  it('Phase 1 → open Phase 2 → confirm notarized OCR → Tier 1 submits → Tier 2 signs → estate settled, ticket RESOLVED', async () => {
    const { sid, runId: parentId, ticketId } = await completePhase1('p2-full');
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('FROZEN_ESTATE_HOLD');
    expect(getTicket(db(), sid, ticketId)?.status).toBe('WAITING_CUSTOMER');

    const opened = await openPhase2(sid, parentId);
    expect(opened.status).toBe(201);
    const body = opened.body as OpenEstatePhase2Response;
    expect(body).toMatchObject({ parentRunId: parentId, deduplicated: false, childRunId: expect.stringMatching(/^RUN-/) });
    const childId = body.childRunId;

    // The AUDIT ran inline: the child now waits for a human, and the ticket needs a staff action again.
    const child = await runDetail(sid, childId);
    expect(child.run).toMatchObject({
      parent_run_id: parentId,
      trigger_source: ESTATE_PHASE2_TRIGGER,
      playbook_type: 'PLAYBOOK_4_ESTATE',
      status: 'WAITING_HUMAN',
    });
    expect(getTicket(db(), sid, ticketId)?.status).toBe('WAITING_HUMAN');
    // Blocked until the notarized agreement is confirmed on THIS run.
    expect(child.policyEvaluation).toMatchObject({ allowedToExecute: false, errorCodes: ['ERR_OCR_NOT_CONFIRMED'] });

    // The parent lists the child; the PB3 child opened at intake is untouched (still exactly one).
    const parent = await runDetail(sid, parentId);
    expect((parent.childRuns ?? []).map((c) => [c.playbook_type, c.trigger_source])).toEqual([
      ['PLAYBOOK_3_SCAM_FREEZE', 'POST_MORTEM_DRAINING_ALERT'],
      ['PLAYBOOK_4_ESTATE', ESTATE_PHASE2_TRIGGER],
    ]);
    expect(parent.run.status).toBe('COMPLETED');

    // OCR → confirm on the child run, as Tier 1.
    const read = await analyzeSample(sid, childId, 'notarized-estate-sample');
    await confirmOk(sid, childId, read.taskId, read.fields);
    const detail = await runDetail(sid, childId);
    expect(detail.policyEvaluation).toMatchObject({ allowedToExecute: true, errorCodes: [] });

    // The ticket brief moves on to the Phase 2 text.
    expect((await waitForDecisionBrief(sid, ticketId, (b) => b.summary.startsWith('Đủ điều kiện chi trả thừa kế')))?.summary).toContain(
      'Đủ điều kiện chi trả thừa kế',
    );

    // Maker-checker over HTTP: Tier 1 cannot sign, Tier 2 cannot sign before Tier 1 submits.
    expect((await approve(sid, childId, 'CSKH_TIER1', { decision: 'APPROVED' })).status).toBe(403);
    const tooEarly = await approve(sid, childId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.error.code).toBe('ERR_MAKER_CHECKER');
    expect((await approve(sid, childId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' })).status).toBe(200);
    const signed = await approve(sid, childId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(signed.status).toBe(200);
    expect(signed.body.runStatus).toBe('COMPLETED');

    // Estate settled: 48.500.000đ − 12.000.000đ debt − 250.000đ dispute hold = 36.250.000đ net payout.
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('CLOSED_ESTATE_SETTLED');
    const steps = listSagaSteps(db(), sid, childId);
    expect(steps.map((s) => s.status)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
    expect(steps[3].result_json).toMatchObject({ netPayoutVnd: 36_250_000, accountStatus: 'CLOSED_ESTATE_SETTLED' });
    expect(balance(sid, 'ACC-ESTATE-001').hold_vnd).toBe(250_000);

    // Phase 1's steps stay on the parent run; the ticket is resolved by the Phase 2 run.
    expect(listSagaSteps(db(), sid, parentId).map((s) => s.status)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
    expect(getTicket(db(), sid, ticketId)?.status).toBe('RESOLVED');
    expect((await runDetail(sid, childId)).outbox?.map((o) => [o.kind, o.status])).toEqual([['SETTLEMENT_NOTICE', 'RELEASED']]);
    expect(verifyAuditChain(db(), sid).valid).toBe(true);
  });

  it('is idempotent: a second call returns the same child (200, deduplicated) and creates nothing', async () => {
    const { sid, runId } = await completePhase1('p2-idempotent');
    const first = await openPhase2(sid, runId);
    const [again, concurrent] = await Promise.all([openPhase2(sid, runId), openPhase2(sid, runId)]);

    expect(first.status).toBe(201);
    for (const res of [again, concurrent]) {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ childRunId: first.body.childRunId, deduplicated: true });
    }
    expect(
      countRows("SELECT COUNT(*) AS n FROM runs WHERE session_id = ? AND parent_run_id = ? AND playbook_type = 'PLAYBOOK_4_ESTATE'", sid, runId),
    ).toBe(1);
    expect(
      countRows("SELECT COUNT(*) AS n FROM tasks WHERE session_id = ? AND run_id = ? AND task_type = 'FINQL_QUERY'", sid, first.body.childRunId),
    ).toBe(1);
  });

  it('an unconfirmed Phase 2 run can neither be submitted nor signed, and never holds the estate a second time', async () => {
    const { sid, runId } = await completePhase1('p2-blocked');
    const childId = (await openPhase2(sid, runId)).body.childRunId as string;

    const submit = await approve(sid, childId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(submit.status).toBe(409);
    expect(submit.body.error).toMatchObject({ code: 'ERR_POLICY_BLOCKED', details: { errorCodes: ['ERR_OCR_NOT_CONFIRMED'] } });

    const sign = await approve(sid, childId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(sign.status).toBe(409);
    expect(sign.body.error.code).toBe('ERR_POLICY_BLOCKED');

    expect(listSagaSteps(db(), sid, childId)).toHaveLength(0);
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('FROZEN_ESTATE_HOLD');
  });

  it('a notarization with < 15 days of notice blocks the Phase 2 run (ERR_LEGAL_NOTICE_UNDER_15D)', async () => {
    const { sid, runId } = await completePhase1('p2-short');
    const childId = (await openPhase2(sid, runId)).body.childRunId as string;
    const read = await analyzeSample(sid, childId, 'notarized-estate-short-notice');
    await confirmOk(sid, childId, read.taskId, read.fields);

    const policy = (await runDetail(sid, childId)).policyEvaluation;
    expect(policy).toMatchObject({ tier: 'HARD_BLOCKER', allowedToExecute: false, errorCodes: ['ERR_LEGAL_NOTICE_UNDER_15D'] });
    const submit = await approve(sid, childId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(submit.status).toBe(409);
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('FROZEN_ESTATE_HOLD');
  });

  it('the Phase 2 run never opens a second PB3 investigation', async () => {
    const { sid, runId } = await completePhase1('p2-no-pb3');
    const childId = (await openPhase2(sid, runId)).body.childRunId as string;
    expect(((await runDetail(sid, runId)).childRuns ?? []).filter((c) => c.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE')).toHaveLength(1);
    expect((await runDetail(sid, childId)).childRuns).toHaveLength(0);
  });

  it('is refused before Phase 1 completes, for other playbooks, for the Phase 2 run itself and for unknown runs', async () => {
    const sid = newSession('p2-guards');
    const early = await inject(sid, 'estate-phase1-postmortem-fraud');
    const notDone = await openPhase2(sid, early.runId);
    expect(notDone.status).toBe(409);
    expect(notDone.body.error.code).toBe('ERR_ESTATE_PHASE1_NOT_COMPLETED');

    const pb1 = await inject(sid, 'duplicate-clean');
    const wrongPlaybook = await openPhase2(sid, pb1.runId);
    expect(wrongPlaybook.status).toBe(409);
    expect(wrongPlaybook.body.error.code).toBe('ERR_ESTATE_PHASE2_NOT_APPLICABLE');

    expect((await openPhase2(sid, 'RUN-DOES-NOT-EXIST')).status).toBe(404);

    const done = await completePhase1('p2-guards-ok');
    const childId = (await openPhase2(done.sid, done.runId)).body.childRunId as string;
    const nested = await openPhase2(done.sid, childId);
    expect(nested.status).toBe(409);
    expect(nested.body.error.code).toBe('ERR_ESTATE_PHASE2_NOT_APPLICABLE');

    // Another session cannot open (or even see) it.
    expect((await openPhase2(newSession('p2-other'), done.runId)).status).toBe(404);
  });

  it('OCR confirmed on the COMPLETED Phase 1 parent first: the child still opens and needs its own confirmation', async () => {
    const { sid, runId: parentId, ticketId } = await completePhase1('p2-ocr-on-parent');

    // The dead end this fix removes: evidence confirmed on the parent, which can no longer be decided.
    const parentRead = await analyzeSample(sid, parentId, 'notarized-estate-sample');
    await confirmOk(sid, parentId, parentRead.taskId, parentRead.fields);
    expect((await runDetail(sid, parentId)).run.status).toBe('COMPLETED');
    const stuck = await approve(sid, parentId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(stuck.status).toBe(409);
    expect(stuck.body.error.code).toBe('ERR_RUN_NOT_APPROVABLE');

    const opened = await openPhase2(sid, parentId);
    expect(opened.status).toBe(201);
    const childId = (opened.body as OpenEstatePhase2Response).childRunId;

    // Evidence of the parent does not carry over to the child.
    const child = await runDetail(sid, childId);
    expect(child.run.status).toBe('WAITING_HUMAN');
    expect(child.policyEvaluation).toMatchObject({ allowedToExecute: false, errorCodes: ['ERR_OCR_NOT_CONFIRMED'] });

    const read = await analyzeSample(sid, childId, 'notarized-estate-sample');
    await confirmOk(sid, childId, read.taskId, read.fields);
    expect((await runDetail(sid, childId)).policyEvaluation).toMatchObject({ allowedToExecute: true, errorCodes: [] });
    expect((await approve(sid, childId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' })).status).toBe(200);
    const signed = await approve(sid, childId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(signed.status).toBe(200);
    expect(signed.body.runStatus).toBe('COMPLETED');

    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('CLOSED_ESTATE_SETTLED');
    expect(listSagaSteps(db(), sid, childId).map((s) => s.status)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
    expect(listSagaSteps(db(), sid, parentId).map((s) => s.status)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
    expect(getTicket(db(), sid, ticketId)?.status).toBe('RESOLVED');

    // Calling again returns the same child.
    const again = await openPhase2(sid, parentId);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ childRunId: childId, deduplicated: true });
    expect(verifyAuditChain(db(), sid).valid).toBe(true);
  });

  it('a scenario #8 run that already settled (COMPLETED, approved, evidence confirmed) still cannot open a child', async () => {
    const sid = newSession('p2-scenario8-settled');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    const read = await analyzeSample(sid, runId, 'notarized-estate-sample');
    await confirmOk(sid, runId, read.taskId, read.fields);
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' })).status).toBe(200);
    const signed = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(signed.body.runStatus).toBe('COMPLETED');
    expect(listSagaSteps(db(), sid, runId)[0]?.action_name).toBe('LIQUIDATE_SAVINGS_TO_ESTATE');

    const res = await openPhase2(sid, runId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_ESTATE_PHASE2_NOT_APPLICABLE');
    expect(
      countRows("SELECT COUNT(*) AS n FROM runs WHERE session_id = ? AND parent_run_id = ? AND playbook_type = 'PLAYBOOK_4_ESTATE'", sid, runId),
    ).toBe(0);
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('CLOSED_ESTATE_SETTLED');
  });

  it('a scenario #8 run (Phase 2 on the root run) is unchanged and cannot open a child', async () => {
    const sid = newSession('p2-scenario8');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    const read = await analyzeSample(sid, runId, 'notarized-estate-sample');
    await confirmOk(sid, runId, read.taskId, read.fields);

    const res = await openPhase2(sid, runId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_ESTATE_PHASE2_NOT_APPLICABLE');
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' })).status).toBe(200);
    expect((await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' })).body.runStatus).toBe('COMPLETED');
  });
});
