import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { NotarizedAgreementOcrFields, VisionResult } from '@shared/types';
import { verifyAuditChain } from '@server/db/repositories/audit.repo';
import { accountStatus, approve, closeHttp, countRows, db, inject, newSession, runDetail } from './helpers';
import {
  analyzeSample,
  auditDetails,
  auditText,
  confirm,
  confirmOk,
  countTasks,
  taskRow,
} from './vision-helpers';
import { waitForDecisionBrief } from './wait-helpers';

afterAll(closeHttp);
afterEach(() => {
  vi.restoreAllMocks();
});

const RAW_HEIR_IDS = ['079165001201', '079192001202'];

function notarized(result: VisionResult): NotarizedAgreementOcrFields {
  if (result.fields.target !== 'PB4_NOTARIZED') throw new Error('not a notarized agreement');
  return result.fields;
}

describe('O4 — PB4 death certificate → AUDIT ESTATE_CLAIM on the confirmed date', () => {
  it('confirming death-certificate-sample runs a new AUDIT ESTATE_CLAIM with EFFECTIVE_DATE "2026-11-18"', async () => {
    const sid = newSession('pb4-ocr-death');
    const { runId, taskId: initialAudit } = await inject(sid, 'estate-phase1-postmortem-fraud');
    const read = await analyzeSample(sid, runId, 'death-certificate-sample');
    const confirmed = await confirmOk(sid, runId, read.taskId, read.fields);

    expect(confirmed).toMatchObject({ status: 'CONFIRMED', confirmedFields: read.fields });
    expect(confirmed.followUpTaskId).not.toBe(initialAudit);
    const followUp = taskRow(sid, confirmed.followUpTaskId!);
    expect(followUp.status).toBe('SUCCEEDED');
    expect(followUp.compiled_finql).toContain('AUDIT ESTATE_CLAIM FOR "CIF-ESTATE-001" EFFECTIVE_DATE "2026-11-18"');
    expect(JSON.parse(followUp.result_payload!)).toMatchObject({ nationalIdOrCif: 'CIF-ESTATE-001', effectiveDate: '2026-11-18' });

    // The new audit is the policy evidence; Phase 1 stays approvable.
    const detail = await runDetail(sid, runId);
    expect(detail.policyEvaluation).toMatchObject({ allowedToExecute: true, escalation: { trigger: 'POST_MORTEM_DRAINING_ALERT' } });
    expect(detail.childRuns).toHaveLength(1); // still one PB3 child per parent
  });

  it('the confirmed death date replaces the fallback default as EFFECTIVE_DATE', async () => {
    const sid = newSession('pb4-ocr-death-edit');
    const { runId } = await inject(sid, 'estate-phase1-postmortem-fraud');
    const read = await analyzeSample(sid, runId, 'death-certificate-sample');
    const confirmed = await confirmOk(sid, runId, read.taskId, { ...read.fields, deathDate: '2026-11-21' });
    expect(taskRow(sid, confirmed.followUpTaskId!).compiled_finql).toContain('EFFECTIVE_DATE "2026-11-21"');
    expect(auditDetails(sid, 'OCR_CONFIRMED_BY_HUMAN')[0]).toMatchObject({
      diff: [{ field: 'deathDate', before: '2026-11-18', after: '2026-11-21' }],
    });
  });

  it('a death certificate of another subject → 409 ERR_OCR_SUBJECT_MISMATCH; the reading stays pending', async () => {
    const sid = newSession('pb4-ocr-subject');
    const { runId } = await inject(sid, 'estate-phase1-postmortem-fraud');
    const read = await analyzeSample(sid, runId, 'death-certificate-sample');
    const finqlBefore = countTasks(sid, runId, 'FINQL_QUERY');

    const res = await confirm(sid, runId, read.taskId, { ...read.fields, subjectRef: 'CIF-1001' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_OCR_SUBJECT_MISMATCH');
    expect(taskRow(sid, read.taskId).status).toBe('WAITING_HUMAN');
    expect(countTasks(sid, runId, 'FINQL_QUERY')).toBe(finqlBefore);
    expect((await runDetail(sid, runId)).visionResults?.[0].status).toBe('PENDING_CONFIRMATION');

    // Trimmed, case-insensitive match with the ticket subject.
    const ok = await confirmOk(sid, runId, read.taskId, { ...read.fields, subjectRef: ' cif-estate-001 ' });
    expect(ok.confirmedFields).toMatchObject({ subjectRef: 'CIF-ESTATE-001' });
  });
});

describe('O4/O5 — PB4 notarized agreement → Phase 2 policy', () => {
  it('before confirmation the run is still Phase 1: SUBMIT_TO_HQ_LEGAL → 409 ERR_OCR_NOT_CONFIRMED', async () => {
    const sid = newSession('pb4-ocr-pending');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    await analyzeSample(sid, runId, 'notarized-estate-sample');
    const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ERR_OCR_NOT_CONFIRMED');
  });

  it('notarized-estate-sample confirmed by Tier 1 (masked CCCDs sent back) → Phase 2: Tier 1 submits, Tier 2 settles', async () => {
    const sid = newSession('pb4-ocr-settle');
    const { runId, ticketId } = await inject(sid, 'estate-phase2-notarized-settle');
    expect((await waitForDecisionBrief(sid, ticketId))?.summary).toContain('Tạm khóa ví để bảo vệ di sản');
    const read = await analyzeSample(sid, runId, 'notarized-estate-sample');
    expect(notarized(read).heirs.map((h) => h.nationalId)).toEqual(['079******201', '079******202']);

    // Tier 1 confirms the form as displayed: the masked ids stand for the ids OCR read.
    const confirmed = await confirmOk(sid, runId, read.taskId, read.fields);
    expect(confirmed.followUpTaskId).toBeNull();
    // Same AUDIT evidence, new Phase 2 policy: the ticket brief is re-synthesized.
    const phase2Brief = await waitForDecisionBrief(sid, ticketId, (b) => b.summary.startsWith('Đủ điều kiện chi trả thừa kế'));
    expect(phase2Brief?.summary).toContain('Đủ điều kiện chi trả thừa kế');
    const stored = JSON.parse(taskRow(sid, read.taskId).result_payload!) as {
      confirmedEvidence: { noticeStartDate: string; notarizedDate: string; heirs: Array<{ nationalId: string }> };
    };
    expect(stored.confirmedEvidence).toMatchObject({ noticeStartDate: '2026-11-19', notarizedDate: '2026-12-07' });
    expect(stored.confirmedEvidence.heirs.map((h) => h.nationalId)).toEqual(RAW_HEIR_IDS);

    const policy = (await runDetail(sid, runId)).policyEvaluation;
    expect(policy).toMatchObject({ tier: 'HUMAN_APPROVAL_REQUIRED', allowedToExecute: true, errorCodes: [] });
    expect(policy?.deterministicRules.join(' ')).toContain('niêm yết 18 ngày');

    const submitted = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(submitted.status).toBe(200);
    const signed = await approve(sid, runId, 'RISK_OPS_TIER2', { decision: 'APPROVED' });
    expect(signed.status).toBe(200);
    expect(signed.body.runStatus).toBe('COMPLETED');
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('CLOSED_ESTATE_SETTLED');
  });

  it('notarized-estate-short-notice confirmed → HARD_BLOCKER with ERR_LEGAL_NOTICE_UNDER_15D', async () => {
    const sid = newSession('pb4-ocr-short');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    const read = await analyzeSample(sid, runId, 'notarized-estate-short-notice', 'RISK_OPS_TIER2');
    await confirmOk(sid, runId, read.taskId, read.fields, 'RISK_OPS_TIER2');

    const policy = (await runDetail(sid, runId)).policyEvaluation;
    expect(policy?.tier).toBe('HARD_BLOCKER');
    expect(policy?.allowedToExecute).toBe(false);
    expect(policy?.errorCodes).toContain('ERR_LEGAL_NOTICE_UNDER_15D');
    const submit = await approve(sid, runId, 'CSKH_TIER1', { decision: 'SUBMIT_TO_HQ_LEGAL' });
    expect(submit.status).toBe(409);
    expect(submit.body.error.code).toBe('ERR_POLICY_BLOCKED');
    expect(accountStatus(sid, 'ACC-ESTATE-001')).toBe('ACTIVE');
  });

  it('editing the notarized date in the confirm form changes the policy and audits the diff', async () => {
    const sid = newSession('pb4-ocr-edit');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    expect((await runDetail(sid, runId)).policyEvaluation?.tier).toBe('HUMAN_APPROVAL_REQUIRED'); // Phase 1

    const first = await analyzeSample(sid, runId, 'notarized-estate-sample');
    await confirmOk(sid, runId, first.taskId, { ...first.fields, notarizedDate: '2026-11-27' });
    const blocked = (await runDetail(sid, runId)).policyEvaluation;
    expect(blocked?.tier).toBe('HARD_BLOCKER');
    expect(blocked?.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D']);
    expect(auditDetails(sid, 'OCR_CONFIRMED_BY_HUMAN')).toEqual([
      expect.objectContaining({
        target: 'PB4_NOTARIZED',
        changed_fields: ['notarizedDate'],
        diff: [{ field: 'notarizedDate', before: '2026-12-07', after: '2026-11-27' }],
      }),
    ]);

    // A new reading confirmed with the date as printed: the latest confirmed evidence wins.
    const second = await analyzeSample(sid, runId, 'notarized-estate-sample');
    await confirmOk(sid, runId, second.taskId, second.fields);
    expect((await runDetail(sid, runId)).policyEvaluation).toMatchObject({ allowedToExecute: true, errorCodes: [] });
  });
});

describe('O10 — Mask-on-Read and no raw CCCD in audit_logs', () => {
  it('heir CCCDs are masked for CSKH_TIER1 in the analyze response, visionResults and tasks; unmasked (and audited) for Tier 2', async () => {
    const sid = newSession('pb4-ocr-mask');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    const read = await analyzeSample(sid, runId, 'notarized-estate-sample', 'CSKH_TIER1');
    expect(JSON.stringify(read)).not.toMatch(/079165001201|079192001202/);

    // Tier 2 corrects one heir CCCD: the diff in audit_logs shows masked values only.
    const corrected = {
      ...notarized(read),
      heirs: [
        { ...notarized(read).heirs[0], nationalId: '079165001299' },
        { ...notarized(read).heirs[1], nationalId: '079192001202' },
      ],
    };
    const confirmed = await confirmOk(sid, runId, read.taskId, corrected, 'RISK_OPS_TIER2');
    expect(notarized({ ...confirmed, fields: confirmed.confirmedFields! }).heirs.map((h) => h.nationalId)).toEqual([
      '079165001299',
      '079192001202',
    ]);

    const tier1 = await runDetail(sid, runId, 'CSKH_TIER1');
    const tier1Json = JSON.stringify({ visionResults: tier1.visionResults, tasks: tier1.tasks });
    expect(tier1Json).not.toMatch(/079165001201|079165001299|079192001202/);
    expect(tier1Json).toContain('079******299');
    expect(tier1.visionResults?.[0].confirmedFields).toMatchObject({ heirs: [{ nationalId: '079******299' }, { nationalId: '079******202' }] });

    const viewsBefore = countRows(
      "SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ? AND task_id = ? AND action = 'PII_UNMASKED_VIEW'",
      sid,
      read.taskId,
    );
    expect(viewsBefore).toBe(1); // the Tier 2 confirm response itself was an audited unmasked view
    const tier2 = await runDetail(sid, runId, 'RISK_OPS_TIER2');
    expect(JSON.stringify(tier2.visionResults)).toContain('079165001299');

    const audits = auditText(sid);
    for (const raw of [...RAW_HEIR_IDS, '079165001299']) expect(audits).not.toContain(raw);
    expect(auditDetails(sid, 'OCR_CONFIRMED_BY_HUMAN')[0]).toMatchObject({
      diff: [{ field: 'heirs[0].nationalId', before: '079******201', after: '079******299' }],
    });
    expect(verifyAuditChain(db(), sid).valid).toBe(true);
  });

  it('Tier 1 cannot smuggle a partially edited masked CCCD: it must be a full 9–12 digit id', async () => {
    const sid = newSession('pb4-ocr-mask-edit');
    const { runId } = await inject(sid, 'estate-phase2-notarized-settle');
    const read = await analyzeSample(sid, runId, 'notarized-estate-sample');
    const fields = notarized(read);
    const res = await confirm(sid, runId, read.taskId, {
      ...fields,
      heirs: [{ ...fields.heirs[0], nationalId: '079******209' }, fields.heirs[1]],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('ERR_OCR_INVALID_FIELDS');
    expect(res.body.error.details.issues).toEqual([expect.objectContaining({ path: 'heirs.0.nationalId' })]);
  });

  it('rejects death certificate confirmation with 409 ERR_OCR_IDENTITY_MISMATCH when fullName or nationalId mismatches subject', async () => {
    const sid = newSession('pb4-ocr-identity-mismatch');
    const { runId } = await inject(sid, 'estate-phase1-postmortem-fraud');
    const read = await analyzeSample(sid, runId, 'death-certificate-sample');
    const badName = await confirm(sid, runId, read.taskId, {
      target: 'PB4_DEATH_CERT',
      subjectRef: 'CIF-ESTATE-001',
      deathDate: '2026-11-18',
      fullName: 'Nguyễn Văn Khác',
    });
    expect(badName.status).toBe(409);
    expect(badName.body.error.code).toBe('ERR_OCR_IDENTITY_MISMATCH');

    const badId = await confirm(sid, runId, read.taskId, {
      target: 'PB4_DEATH_CERT',
      subjectRef: 'CIF-ESTATE-001',
      deathDate: '2026-11-18',
      fullName: 'Võ Văn Thịnh',
      nationalId: '079160009999',
    });
    expect(badId.status).toBe(409);
    expect(badId.body.error.code).toBe('ERR_OCR_IDENTITY_MISMATCH');
  });
});
