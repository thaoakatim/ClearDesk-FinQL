import type { Response } from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { can, PERMISSION_ACTIONS, type PermissionAction } from '@shared/permissions';
import type { ScenarioId, StaffRole } from '@shared/types';
import { approve, closeHttp, confirmEstateEvidence, db, http, inject, newSession, NOTARIZED_SAMPLE, runDetail, staff } from './helpers';

afterAll(closeHttp);

const ROLES: readonly StaffRole[] = ['CSKH_TIER1', 'RISK_OPS_TIER2'];

async function runOf(sessionId: string, scenario: ScenarioId): Promise<string> {
  return (await inject(sessionId, scenario)).runId;
}

/** PB4 run whose notarized agreement was confirmed after OCR, i.e. in Phase 2. */
async function phase2Run(sessionId: string): Promise<string> {
  const runId = await runOf(sessionId, 'estate-phase2-notarized-settle');
  confirmEstateEvidence(sessionId, runId, NOTARIZED_SAMPLE);
  return runId;
}

/** One real HTTP call per action that the server gates with `can(role, action)`. */
const CALLS: Record<Exclude<PermissionAction, 'VIEW_UNMASKED_PII'>, (sid: string, role: StaffRole) => Promise<Response>> = {
  RUN_FINQL_CONSOLE: async (sid, role) => {
    const runId = await runOf(sid, 'duplicate-clean');
    return http()
      .post('/api/finql/execute')
      .set(staff(sid, role))
      .send({ runId, query: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001") CHECK POLICY "SAFE_CONSOLIDATION_V1"' });
  },
  APPROVE_PB1_PHASE1: async (sid, role) => approve(sid, await runOf(sid, 'duplicate-clean'), role, { decision: 'APPROVED' }),
  APPROVE_PB2: async (sid, role) => approve(sid, await runOf(sid, 'fake-bill-napas-timeout'), role, { decision: 'APPROVED' }),
  APPROVE_PB4_PHASE1: async (sid, role) =>
    approve(sid, await runOf(sid, 'estate-phase1-postmortem-fraud'), role, { decision: 'APPROVED' }),
  SUBMIT_TO_HQ_LEGAL: async (sid, role) => approve(sid, await phase2Run(sid), role, { decision: 'SUBMIT_TO_HQ_LEGAL' }),
  APPROVE_PB3_EMERGENCY_FREEZE: async (sid, role) => approve(sid, await runOf(sid, 'scam-3hop'), role, { decision: 'APPROVED' }),
  SIGN_PB4_PHASE2_PAYOUT: async (sid, role) => {
    const runId = await phase2Run(sid);
    const submitted = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(submitted.status).toBe(200);
    return approve(sid, runId, role, { decision: 'APPROVED' });
  },
  ESCALATE_TO_PB3: async (sid, role) => {
    const runId = await runOf(sid, 'estate-phase1-postmortem-fraud');
    return http().post(`/api/runs/${runId}/escalate-scam`).set(staff(sid, role)).send({ reason: 'matrix test' });
  },
  ESCALATE_TO_RISK_REVIEW: async (sid, role) =>
    approve(sid, await runOf(sid, 'duplicate-clean'), role, { decision: 'ESCALATE_TO_RISK' }),
  UPLOAD_CONFIRM_OCR: async (sid, role) => {
    const runId = await runOf(sid, 'fake-bill-napas-timeout');
    return http()
      .post(`/api/runs/${runId}/vision`)
      .set(staff(sid, role))
      .send({ target: 'PB2_BILL', sampleId: 'fake-bill-edited' });
  },
  RESET_SANDBOX: async (sid, role) => http().post('/api/sandbox/reset').set(staff(sid, role)),
  OPEN_ESTATE_PHASE2: async (sid, role) => {
    const runId = await runOf(sid, 'estate-phase1-postmortem-fraud');
    expect((await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' })).body.runStatus).toBe('COMPLETED');
    return http().post(`/api/runs/${runId}/estate-phase2`).set(staff(sid, role));
  },
  INJECT_SCENARIO: async (sid, role) => http().post('/api/sandbox/inject/duplicate-clean').set(staff(sid, role)),
  CREATE_TICKET: async (sid, role) =>
    http().post('/api/tickets').set(staff(sid, role)).send({
      playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
      channel: 'HOTLINE',
      severity: 'P1_CONSOLIDATION',
      subject_ref_id: 'CIF-1001',
      title: 'Khách xin gộp 2 ví',
      description: 'Khách CIF-1001 có 2 ví, muốn gộp về ví mới.',
    }),
  CONFIRM_TRACE_TARGET: async (sid, role) => {
    const runId = await runOf(sid, 'scam-3hop');
    return http().post(`/api/runs/${runId}/trace-confirm`).set(staff(sid, role));
  },
  USE_COPILOT: async (sid, role) => {
    const runId = await runOf(sid, 'duplicate-clean');
    return http().post('/api/copilot/chat').set(staff(sid, role)).send({ runId, message: 'Tóm tắt 2 ví của khách' });
  },
  RERUN_EVIDENCE_QUERY: async (sid, role) => {
    const { runId, taskId } = await inject(sid, 'duplicate-clean');
    // The evidence query failed after every retry: no result, so no policy.
    db().prepare("UPDATE tasks SET status = 'DEAD_LETTERED', result_payload = NULL, error_code = 'ERR_WORKER_EXECUTION' WHERE task_id = ?").run(taskId);
    return http().post(`/api/runs/${runId}/rerun-evidence`).set(staff(sid, role));
  },
};

describe('H14 — every (role × action) pair over HTTP matches src/shared/permissions.ts', () => {
  const cases = (Object.keys(CALLS) as Array<keyof typeof CALLS>).flatMap((action) => ROLES.map((role) => [action, role] as const));

  it('covers every gated action of the matrix (VIEW_UNMASKED_PII is checked through masking below)', () => {
    expect(new Set([...Object.keys(CALLS), 'VIEW_UNMASKED_PII'])).toEqual(new Set(PERMISSION_ACTIONS));
  });

  it.each(cases)('%s as %s', async (action, role) => {
    const res = await CALLS[action](newSession(`matrix-${action}-${role}`), role);
    if (can(role, action)) {
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    } else {
      expect(res.status).toBe(403);
      expect(res.body.error).toMatchObject({ code: 'ERR_ROLE_FORBIDDEN', details: { action, role } });
    }
  });

  it.each(ROLES)('VIEW_UNMASKED_PII as %s: raw CCCD only when the matrix allows it', async (role) => {
    const sid = newSession(`matrix-pii-${role}`);
    const runId = await runOf(sid, 'duplicate-clean');
    const body = JSON.stringify((await runDetail(sid, runId, role)).tasks);
    // CIF-1001's 12-digit CCCD from the sandbox seed (synthetic).
    expect(body.includes('079201004512')).toBe(can(role, 'VIEW_UNMASKED_PII'));
  });
});
