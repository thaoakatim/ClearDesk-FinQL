import crypto from 'node:crypto';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { ScenarioId, TaskType } from '@shared/types';
import { answerGroundedCopilotQuestion } from '@server/ai/copilot-agent';
import { aiRouter, type AiCallResult } from '@server/ai/provider';
import { FallbackAiProvider } from '@server/ai/providers/fallback.provider';
import { listAuditLogsByRun } from '@server/db/repositories/audit.repo';
import {
  getRun,
  getTask,
  getTicket,
  insertDependentTaskOnce,
  insertTask,
} from '@server/db/repositories/workflow.repo';
import { processNextQueuedTask, processTaskById } from '@server/engine/worker';
import {
  NOTARIZED_SAMPLE,
  closeHttp,
  confirmEstateEvidence,
  db,
  http,
  inject,
  newSession,
  runDetail,
  staff,
} from './helpers';
import { synthesisTasks, waitFor, waitForDecisionBrief, waitForSynthesisDone } from './wait-helpers';

afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(closeHttp);

const VIETNAMESE = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

/** Raw identifiers from seed-data.ts and the notarized sample: never in a prompt, a brief or an answer. */
const SEED_PII = [
  '079201004512', '024881992', '0912345102', '0909123456', // CIF-1001
  '079195008321', '023441109', '0938111222', '0938999000', // CIF-1002
  '079198002777', '0988777666', '0399000111', // CIF-1003
  '079199006543', '0901112233', '0908000301', '0908000901', '0908000902', '0908000903', // CIF-3001, mules
  '079160009001', '0907000118', // CIF-ESTATE-001
  '079165001201', '079192001202', // heirs
];

const ALL_SCENARIOS: ScenarioId[] = [
  'duplicate-clean',
  'duplicate-paylater-blocker',
  'duplicate-ato-scam',
  'saga-rollback-fault',
  'fake-bill-napas-timeout',
  'scam-3hop',
  'estate-phase1-postmortem-fraud',
  'estate-phase2-notarized-settle',
];

/** Words only the right playbook template produces, from the seeded data. */
const BRIEF_EXPECTATIONS: Array<[ScenarioId, string[]]> = [
  ['duplicate-clean', ['Đủ điều kiện hợp nhất ví', 'khách CIF-1001', 'hủy liên kết ngân hàng cũ', 'số điện thoại chính chủ']],
  ['duplicate-paylater-blocker', ['Chưa thể hợp nhất ví', 'dư nợ Ví Trả Sau 1.250.000đ', 'Nút ký duyệt bị khóa']],
  // CIF-1003 also owns the seeded mule wallets, so the cluster's highest account-takeover score is 95.
  ['duplicate-ato-scam', ['nguy cơ chiếm đoạt tài khoản là 95/100', 'vượt mức cho phép (80/100)', 'khách CIF-1003', 'ticket chuyển cấp']],
  ['saga-rollback-fault', ['Đủ điều kiện hợp nhất ví', 'khách CIF-1001']],
  // PB2 bill and PB3 freeze summaries name the evidence ids from the seeded data.
  ['fake-bill-napas-timeout', ['bill giả mạo', 'không có trong sổ cái', 'TXN-FAKE-999999']],
  ['scam-3hop', ['khóa chiều tiền ra', 'ACC-VICTIM-301', '45.000.000đ', 'ACC-MULE-F2A', 'ACC-MULE-F2B']],
  ['estate-phase1-postmortem-fraud', ['Tạm khóa ví để bảo vệ di sản', 'sau ngày mất', '15.059.000đ', 'Di sản ròng dự kiến 36.250.000đ']],
  ['estate-phase2-notarized-settle', ['Tạm khóa ví để bảo vệ di sản', 'văn bản công chứng', 'Di sản ròng dự kiến 36.250.000đ']],
];

/** Which AI-written parts each playbook's brief carries: the explanation is PB3 only, the customer message PB1 and PB3. */
const BRIEF_PARTS: Record<ScenarioId, { explanation: boolean; reassurance: boolean }> = {
  'duplicate-clean': { explanation: false, reassurance: true },
  'duplicate-paylater-blocker': { explanation: false, reassurance: true },
  'duplicate-ato-scam': { explanation: false, reassurance: true },
  'saga-rollback-fault': { explanation: false, reassurance: true },
  'fake-bill-napas-timeout': { explanation: false, reassurance: false },
  'scam-3hop': { explanation: true, reassurance: true },
  'estate-phase1-postmortem-fraud': { explanation: false, reassurance: false },
  'estate-phase2-notarized-settle': { explanation: false, reassurance: false },
};

const NAPAS_QUERY = 'RECONCILE TXN "TXN-NAPAS-TIMEOUT-881" ACROSS (CORE_LEDGER, NAPAS_SWITCH, MERCHANT_ACK)';
const ESTATE_QUERY = 'AUDIT ESTATE_CLAIM FOR "CIF-ESTATE-001" EFFECTIVE_DATE "2026-11-18"';

function execute(sessionId: string, runId: string, query: string) {
  return http().post('/api/finql/execute').set(staff(sessionId)).send({ runId, query });
}

function expectNoSeedPii(text: string): void {
  for (const pii of SEED_PII) expect(text, pii).not.toContain(pii);
}

describe('H5 (a) — every scenario gets a Vietnamese, playbook-specific Decision Brief (fallback mode)', () => {
  it.each(BRIEF_EXPECTATIONS)('%s', async (scenarioId, words) => {
    const sid = newSession(`brief-${scenarioId}`);
    const { ticketId, runId, taskId } = await inject(sid, scenarioId);

    const brief = await waitForDecisionBrief(sid, ticketId);
    expect(brief, 'decision_brief_json written within 2s').not.toBeNull();
    expect(brief!.aiMode).toBe('fallback');
    expect(brief!.citedTaskIds).toEqual([taskId]);
    for (const word of words) expect(brief!.summary).toContain(word);
    expect(brief!.summary).toMatch(VIETNAMESE);
    expect(brief!.customerDraftMessage).toMatch(VIETNAMESE);
    expect(brief!.keyFindings.length).toBeGreaterThan(0);
    expect(brief!.keyFindings.length).toBeLessThanOrEqual(5);

    // Each AI-written part carries its own mode; with no model every part is the fixed text, marked "fallback".
    const parts = BRIEF_PARTS[scenarioId];
    expect(brief!.explanation !== undefined, 'explanation').toBe(parts.explanation);
    expect(brief!.reassurance !== undefined, 'reassurance').toBe(parts.reassurance);
    for (const part of [brief!.explanation, brief!.reassurance]) {
      if (part) {
        expect(part.aiMode).toBe('fallback');
        expect(part.text).toMatch(VIETNAMESE);
      }
    }

    const detail = await runDetail(sid, runId);
    expect(brief!.recommendedAction).toBe(detail.policyEvaluation?.recommendedAction);
    expect(detail.ticket.decision_brief_json).toEqual(brief);
    const text = JSON.stringify(brief);
    expect(text).not.toContain('Fallback Grounded Summary');
    expectNoSeedPii(text);
  });

  it('queues exactly one COPILOT_SYNTHESIS per evidence task, also when the FinQL task runs again', async () => {
    const sid = newSession('brief-once');
    const { ticketId, runId, taskId } = await inject(sid, 'duplicate-clean');
    await waitForDecisionBrief(sid, ticketId);
    const done = await waitForSynthesisDone(sid, runId);
    expect(done).toHaveLength(1);
    expect(done![0]).toMatchObject({
      status: 'SUCCEEDED',
      depends_on_task_id: taskId,
      idempotency_key: `synth:${taskId}`,
      sensitivity_level: 'PUBLIC_OPS',
      requested_by_role: 'CSKH_TIER1',
      input_payload: { actorId: 'agent-copilot-synthesis', evidenceTaskId: taskId },
      lease_owner: null,
      lease_expires_at: null,
    });
    expect(done![0].result_payload).toMatchObject({ evidenceTaskId: taskId, superseded: false, decisionBrief: { aiMode: 'fallback' } });

    // Lease recovery re-runs the same FinQL task: the idempotency key keeps a single synthesis.
    db().prepare("UPDATE tasks SET status = 'QUEUED' WHERE task_id = ?").run(taskId);
    expect(await processTaskById(db(), sid, taskId)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(synthesisTasks(sid, runId)).toHaveLength(1);

    const ready = listAuditLogsByRun(db(), sid, runId).filter((a) => a.action === 'DECISION_BRIEF_READY');
    expect(ready).toHaveLength(1);
    expect(ready[0].detail_json).toEqual({ ai_mode: 'fallback', evidence_task_id: taskId }); // no brief text

    // Injecting the scenario again is a new ticket with its own evidence and its own synthesis.
    const second = await inject(sid, 'duplicate-clean');
    expect(await waitForDecisionBrief(sid, second.ticketId)).not.toBeNull();
    expect(synthesisTasks(sid, second.runId)).toHaveLength(1);
    expect(synthesisTasks(sid, runId)).toHaveLength(1);
  });

  it('a PB3 child run gets no synthesis; the PB1 parent ticket keeps the ATO brief', async () => {
    const sid = newSession('brief-child');
    const { ticketId, runId } = await inject(sid, 'duplicate-ato-scam');
    expect((await waitForDecisionBrief(sid, ticketId))?.summary).toContain('nguy cơ chiếm đoạt tài khoản');

    const parent = await runDetail(sid, runId);
    expect(parent.childRuns).toHaveLength(1);
    expect(synthesisTasks(sid, parent.childRuns![0].run_id)).toHaveLength(0);
    expect(synthesisTasks(sid, runId)).toHaveLength(1);
  });

  it('PB2: a newer RECONCILE result replaces the evidence and the brief switches to the retry-settlement case', async () => {
    const sid = newSession('brief-pb2');
    const { ticketId, runId, taskId } = await inject(sid, 'fake-bill-napas-timeout');
    await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(taskId));

    const res = await execute(sid, runId, NAPAS_QUERY);
    expect(res.body.task.status).toBe('SUCCEEDED');
    const napasTaskId = res.body.task.task_id as string;
    const brief = await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(napasTaskId));
    expect(brief?.summary).toContain('gạch nợ bù');
    expect(brief?.summary).toContain('ngân hàng (NAPAS) chưa phản hồi');
    expect(brief?.summary).toContain('320.000đ');
    expect(brief?.customerDraftMessage).toContain('ngân hàng phản hồi chậm');
    expect(brief?.recommendedAction).toBe((await runDetail(sid, runId)).policyEvaluation?.recommendedAction);
    expect(synthesisTasks(sid, runId)).toHaveLength(2);
  });

  it('a synthesis whose evidence was superseded writes nothing to the ticket', async () => {
    const sid = newSession('brief-stale');
    const { ticketId, runId, taskId: oldEvidence } = await inject(sid, 'fake-bill-napas-timeout');
    await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(oldEvidence));
    const res = await execute(sid, runId, NAPAS_QUERY);
    const newEvidence = res.body.task.task_id as string;
    const current = await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(newEvidence));
    await waitForSynthesisDone(sid, runId);

    // A late synthesis of the old evidence (e.g. a retry after lease recovery).
    const run = getRun(db(), sid, runId)!;
    const { taskId: staleId } = insertDependentTaskOnce(db(), {
      sessionId: sid,
      taskId: `TSK-STALE-${crypto.randomUUID().slice(0, 8)}`,
      runId,
      ticketId: run.ticket_id,
      taskType: 'COPILOT_SYNTHESIS',
      status: 'QUEUED',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: `test-stale:${oldEvidence}`,
      dependsOnTaskId: oldEvidence,
      sensitivityLevel: 'PUBLIC_OPS',
      inputPayload: { actorId: 'agent-copilot-synthesis', evidenceTaskId: oldEvidence },
      createdAt: new Date().toISOString(),
    });
    const synth = vi.spyOn(aiRouter, 'synthesizeText');
    expect(await processTaskById(db(), sid, staleId)).toBe(true);

    expect(getTask(db(), sid, staleId)).toMatchObject({
      status: 'SUCCEEDED',
      result_payload: { evidenceTaskId: oldEvidence, superseded: true },
    });
    expect(synth).not.toHaveBeenCalled(); // no model call for an outdated evidence
    expect(getTicket(db(), sid, ticketId)?.decision_brief_json).toEqual(current);
    const ready = listAuditLogsByRun(db(), sid, runId).filter((a) => a.action === 'DECISION_BRIEF_READY');
    expect(ready.map((a) => a.detail_json.evidence_task_id)).toEqual([oldEvidence, newEvidence]);
  });

  it('PB4: GET /runs/:id returns the stored 3-block HTKH advisory without calling a model', async () => {
    const sid = newSession('brief-advisory');
    const { ticketId, runId } = await inject(sid, 'estate-phase1-postmortem-fraud');
    await waitForDecisionBrief(sid, ticketId);
    await waitForSynthesisDone(sid, runId);

    const synth = vi.spyOn(aiRouter, 'synthesizeText');
    const detail = await runDetail(sid, runId);
    expect(synth).not.toHaveBeenCalled();

    expect(detail.estateAdvisory).toMatchObject({
      internalUrgentAlert: { postMortemDrainingDetected: true, autoDebitCountPending: 3 },
      assetAndObligationTable: { walletBalanceVnd: 18_500_000, savingsBalanceVnd: 30_000_000, projectedNetEstateVnd: 36_250_000 },
      familyCondolenceDraft: { greeting: 'Kính gửi Quý gia đình,', aiMode: 'fallback' },
    });
    expect(detail.estateAdvisory?.internalUrgentAlert.headline).toContain('18/11/2026');
    expect(detail.estateAdvisory?.assetAndObligationTable.obligationGroups.map((g) => g.category)).toEqual([
      'PARTNER_LOAN',
      'AUTO_DEBIT_BANK',
      'RECURRING_SUBSCRIPTION',
      'PENDING_DISPUTE_FEE',
    ]);
    expect(detail.estateAdvisory?.familyCondolenceDraft.body).toContain('chia buồn');
    expect(detail.estateAdvisory?.familyCondolenceDraft.nextSteps.join(' ')).toContain('15 ngày');
    expectNoSeedPii(JSON.stringify(detail.estateAdvisory));

    const pb1 = await inject(sid, 'duplicate-clean');
    expect((await runDetail(sid, pb1.runId)).estateAdvisory).toBeNull();
  });

  it('PB4 Phase 2: after the notarized agreement is confirmed, a new AUDIT result yields the Phase 2 verdict', async () => {
    const sid = newSession('brief-pb4-p2');
    const { ticketId, runId, taskId } = await inject(sid, 'estate-phase2-notarized-settle');
    await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(taskId));

    const ocrTaskId = confirmEstateEvidence(sid, runId, NOTARIZED_SAMPLE);
    const res = await execute(sid, runId, ESTATE_QUERY);
    expect(res.body.task.status).toBe('SUCCEEDED');
    const auditTaskId = res.body.task.task_id as string;
    const brief = await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(auditTaskId));
    expect(brief?.citedTaskIds).toEqual([auditTaskId, ocrTaskId]);
    expect(brief?.summary).toContain('Đủ điều kiện chi trả thừa kế');
    expect(brief?.summary).toContain('Điều 59 Luật Công chứng 2024');
    expect(brief?.summary).toContain('chi trả ròng 36.250.000đ');
    expect(brief?.recommendedAction).toContain('Trình Risk Ops Hội sở ký duyệt');
    expectNoSeedPii(JSON.stringify(brief));

    const short = newSession('brief-pb4-short');
    const shortCase = await inject(short, 'estate-phase2-notarized-settle');
    confirmEstateEvidence(short, shortCase.runId, { ...NOTARIZED_SAMPLE, notarizedDate: '2026-11-27' }); // 8 days
    const shortRes = await execute(short, shortCase.runId, ESTATE_QUERY);
    const blocked = await waitForDecisionBrief(short, shortCase.ticketId, (b) =>
      b.citedTaskIds.includes(shortRes.body.task.task_id as string),
    );
    expect(blocked?.summary).toContain('Chưa thể chi trả thừa kế');
    expect(blocked?.summary).toContain('thời hạn niêm yết tối thiểu 15 ngày');
    expect(blocked?.keyFindings[0]).toContain('Điều 59 Luật Công chứng 2024');
    // The code is not in the text any more: it stays in the policy's errorCodes.
    expect(JSON.stringify(blocked)).not.toContain('ERR_');
  });

  it('the route answers before a slow model finishes; the brief lands afterwards', async () => {
    vi.spyOn(aiRouter, 'synthesizeText').mockImplementation(
      () =>
        new Promise<AiCallResult<string>>((resolve) =>
          setTimeout(() => resolve({ data: 'Bản tóm tắt chậm từ mô hình.', aiMode: 'gemini' }), 1_200),
        ),
    );
    const sid = newSession('brief-slow');
    const startedAt = Date.now();
    const { ticketId } = await inject(sid, 'duplicate-clean');
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect(getTicket(db(), sid, ticketId)?.decision_brief_json).toBeNull();

    const brief = await waitForDecisionBrief(sid, ticketId, () => true, 3_000);
    expect(brief).toMatchObject({ summary: 'Bản tóm tắt chậm từ mô hình.', aiMode: 'gemini' });
  });

  it('a synthesis error follows retry → dead-letter and never touches the FinQL task', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(aiRouter, 'synthesizeText').mockRejectedValue(new Error('SYNTH_TEST_FAILURE'));
    const sid = newSession('brief-retry');
    const { ticketId, runId, taskId } = await inject(sid, 'duplicate-clean');

    const retried = await waitFor(() => {
      const [t] = synthesisTasks(sid, runId);
      return t && t.status === 'QUEUED' && t.attempt_count === 1 ? t : null;
    });
    expect(retried).toMatchObject({ error_code: 'ERR_WORKER_EXECUTION', error_message: 'SYNTH_TEST_FAILURE' });
    // Backoff: the retry is not claimable before next_attempt_at.
    expect(retried!.next_attempt_at).toEqual(expect.any(String));
    expect(await processTaskById(db(), sid, retried!.task_id)).toBe(false);
    const elapse = () => db().prepare('UPDATE tasks SET next_attempt_at = NULL WHERE task_id = ?').run(retried!.task_id);
    // max_retries = 3 means 3 attempts in total: attempts 2 and 3 follow the first failure.
    elapse();
    expect(await processTaskById(db(), sid, retried!.task_id)).toBe(true);
    expect(getTask(db(), sid, retried!.task_id)).toMatchObject({ status: 'QUEUED', attempt_count: 2 });
    elapse();
    expect(await processTaskById(db(), sid, retried!.task_id)).toBe(true);
    expect(getTask(db(), sid, retried!.task_id)).toMatchObject({
      status: 'DEAD_LETTERED',
      attempt_count: 3,
      error_code: 'ERR_WORKER_EXECUTION',
    });
    expect(getTask(db(), sid, taskId)?.status).toBe('SUCCEEDED');
    expect(getTicket(db(), sid, ticketId)?.decision_brief_json).toBeNull();
  });
});

describe('H5 (b) — no "fake success" task types', () => {
  function queueTask(sid: string, runId: string, taskType: TaskType, compiledFinql: string | null = null): string {
    const run = getRun(db(), sid, runId)!;
    const taskId = `TSK-${taskType}-${crypto.randomUUID().slice(0, 8)}`;
    insertTask(db(), {
      sessionId: sid,
      taskId,
      runId,
      ticketId: run.ticket_id,
      taskType,
      status: 'QUEUED',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: `test:${taskId}`,
      compiledFinql,
      createdAt: new Date().toISOString(),
    });
    return taskId;
  }

  it('a QUEUED task of a type the worker does not execute ends FAILED_VALIDATION / ERR_TASK_TYPE_UNSUPPORTED', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sid = newSession('task-unsupported');
    const { runId } = await inject(sid, 'duplicate-clean');
    for (const taskType of ['SAGA_STEP', 'POLICY_EVAL', 'SAGA_COMPENSATE', 'CUSTOMER_HANDOFF_WAIT', 'VISION_FORENSICS'] as const) {
      const taskId = queueTask(sid, runId, taskType);
      expect(await processTaskById(db(), sid, taskId)).toBe(true);
      expect(getTask(db(), sid, taskId), taskType).toMatchObject({
        status: 'FAILED_VALIDATION',
        error_code: 'ERR_TASK_TYPE_UNSUPPORTED',
        lease_owner: null,
        lease_expires_at: null,
        result_payload: null,
      });
      expect(getTask(db(), sid, taskId)?.completed_at).not.toBeNull();
    }
  });

  it('a FINQL_QUERY without compiled FinQL ends FAILED_VALIDATION / ERR_FINQL_EMPTY_QUERY', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sid = newSession('task-empty-finql');
    const { runId } = await inject(sid, 'duplicate-clean');
    for (const query of [null, '   ']) {
      const taskId = queueTask(sid, runId, 'FINQL_QUERY', query);
      expect(await processTaskById(db(), sid, taskId)).toBe(true);
      expect(getTask(db(), sid, taskId)).toMatchObject({ status: 'FAILED_VALIDATION', error_code: 'ERR_FINQL_EMPTY_QUERY' });
    }
  });

  it('never touches a VISION_FORENSICS task the OCR route left RUNNING', async () => {
    const sid = newSession('task-vision-running');
    const { runId } = await inject(sid, 'fake-bill-napas-timeout');
    const run = getRun(db(), sid, runId)!;
    const taskId = `TSK-OCR-${crypto.randomUUID().slice(0, 8)}`;
    insertTask(db(), {
      sessionId: sid,
      taskId,
      runId,
      ticketId: run.ticket_id,
      taskType: 'VISION_FORENSICS',
      status: 'RUNNING',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: `vision:${taskId}`,
      createdAt: new Date().toISOString(),
    });
    expect(await processTaskById(db(), sid, taskId)).toBe(false);
    await processNextQueuedTask(db());
    expect(getTask(db(), sid, taskId)).toMatchObject({ status: 'RUNNING', error_code: null, attempt_count: 0 });
  });
});

describe('H5 (c) — no prompt echo, Zero-PII-to-LLM', () => {
  it('the fallback provider answers with the same neutral sentence whatever the prompt', async () => {
    const fallback = new FallbackAiProvider();
    const a = await fallback.synthesizeText('Khách Nguyễn Minh Anh CCCD 079201004512 hỏi về ví ACC-OLD-A');
    const b = await fallback.synthesizeText('PLAYBOOK_4_ESTATE CIF-ESTATE-001 SĐT 0907000118');
    expect(a).toBe(b);
    expect(a).toMatch(VIETNAMESE);
    for (const piece of ['Nguyễn Minh Anh', '079201004512', 'ACC-OLD-A', 'CIF-ESTATE-001', '0907000118']) {
      expect(a).not.toContain(piece);
    }
  });

  it('with a real model answering, every prompt is free of raw CCCD/CMND/phone and asks for plain Vietnamese; each AI part is written on its own request', async () => {
    const modelText = 'Tóm tắt do mô hình viết cho nhân viên vận hành.';
    const prompts: string[] = [];
    vi.spyOn(aiRouter, 'synthesizeText').mockImplementation(async (prompt: string, options?: { system?: readonly string[] }) => {
      // The instructions live in the system prompt, the data in the user prompt: check both together.
      prompts.push([...(options?.system ?? []), prompt].join('\n'));
      return { data: modelText, aiMode: 'bedrock' };
    });

    const sid = newSession('brief-zero-pii');
    for (const scenarioId of ALL_SCENARIOS) {
      const { ticketId, runId, taskId } = await inject(sid, scenarioId);
      const brief = await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(taskId));
      expect(brief, scenarioId).toMatchObject({ summary: modelText, aiMode: 'bedrock' });
      // The explanation (PB3) and the customer message (PB1, PB3) come from the model too, each with its own mode.
      const parts = BRIEF_PARTS[scenarioId];
      expect(brief!.explanation, scenarioId).toEqual(parts.explanation ? { text: modelText, aiMode: 'bedrock' } : undefined);
      expect(brief!.reassurance, scenarioId).toEqual(parts.reassurance ? { text: modelText, aiMode: 'bedrock' } : undefined);
      // Findings, action and the customer draft stay deterministic.
      const detail = await runDetail(sid, runId);
      expect(brief!.recommendedAction).toBe(detail.policyEvaluation?.recommendedAction);
      expect(brief!.customerDraftMessage).toMatch(VIETNAMESE);

      if (scenarioId === 'estate-phase1-postmortem-fraud') {
        // Staff query the estate by the deceased's raw CCCD: the stored result echoes it, the prompt must not.
        const res = await execute(sid, runId, 'AUDIT ESTATE_CLAIM FOR "079160009001" EFFECTIVE_DATE "2026-11-18"');
        expect(res.body.task.status).toBe('SUCCEEDED');
        expect(JSON.stringify(getTask(db(), sid, res.body.task.task_id as string)?.result_payload)).toContain('079160009001');
        expect(await waitForDecisionBrief(sid, ticketId, (b) => b.citedTaskIds.includes(res.body.task.task_id as string))).not.toBeNull();
      }
    }
    await waitFor(() => (prompts.length >= ALL_SCENARIOS.length + 1 ? prompts : null));

    expect(prompts.length).toBeGreaterThanOrEqual(ALL_SCENARIOS.length + 1);
    for (const prompt of prompts) {
      expectNoSeedPii(prompt);
      expect(prompt).not.toMatch(/\d{9,}/);
      expect(prompt).toMatch(/tiếng Việt/);
      // The family condolence draft has its own tone rules; every brief part asks for easy-to-read text.
      if (!prompt.includes('thư chia buồn')) expect(prompt).toMatch(/dễ hiểu/);
    }
    expect(prompts.some((p) => p.includes('ACC-MULE-F2A'))).toBe(true); // opaque ids still reach the model
  });
});

describe('H5 (c) — Copilot answers', () => {
  async function evidenceOf(sid: string, scenarioId: ScenarioId): Promise<{ taskId: string; raw: Record<string, unknown> }> {
    const { taskId } = await inject(sid, scenarioId);
    return { taskId, raw: getTask(db(), sid, taskId)!.result_payload! };
  }

  it('in fallback mode summarise the FinQL result by kind, cite the task and never echo the question', async () => {
    const sid = newSession('copilot-fallback');
    const question = 'Khách SĐT 0909123456 hỏi vì sao chưa gộp được ví?';
    const ask = async (raw: Record<string, unknown>, taskId: string) => {
      const out = await answerGroundedCopilotQuestion({ question, rawFinqlResult: raw, citedTaskIds: [taskId] });
      expect(out.aiMode).toBe('fallback');
      expect(out.answer).toContain(`Nguồn: kết quả tra cứu ${taskId}`);
      expect(out.answer).not.toMatch(/FinQL|NOT_FOUND_IN_LEDGER|TIMEOUT_68|\bATO\b/);
      expect(out.answer).not.toContain('vì sao chưa gộp được ví');
      expectNoSeedPii(out.answer);
      return out.answer;
    };

    const cluster = await evidenceOf(sid, 'duplicate-clean');
    const clusterAnswer = await ask(cluster.raw, cluster.taskId);
    expect(clusterAnswer).toContain('gồm 2 ví');
    expect(clusterAnswer).toContain('14/100');

    const bill = await evidenceOf(sid, 'fake-bill-napas-timeout');
    expect(await ask(bill.raw, bill.taskId)).toContain('không có trong sổ cái');

    const trace = await evidenceOf(sid, 'scam-3hop');
    const traceAnswer = await ask(trace.raw, trace.taskId);
    expect(traceAnswer).toContain('3 giao dịch chuyển tiền');
    expect(traceAnswer).toContain('3 ví nguy cơ cao');

    const estate = await evidenceOf(sid, 'estate-phase1-postmortem-fraud');
    const estateAnswer = await ask(estate.raw, estate.taskId);
    for (const part of ['Ví 18.500.000đ', 'Túi Thần Tài 30.000.000đ', '5 nghĩa vụ', '13.929.000đ', '2 giao dịch phát sinh sau ngày mất']) {
      expect(estateAnswer).toContain(part);
    }

    const empty = await answerGroundedCopilotQuestion({ question, rawFinqlResult: {}, citedTaskIds: ['TSK-EMPTY'] });
    expect(empty.answer).toContain('chưa trả về dữ liệu');
    expect(empty.answer).not.toMatch(/FinQL|Task Trace/);
  });

  it('a typed phone/CCCD in the question never reaches the model prompt', async () => {
    const synth = vi
      .spyOn(aiRouter, 'synthesizeText')
      .mockResolvedValue({ data: 'Mô hình trả lời kèm số 0909123456.', aiMode: 'bedrock' });
    const sid = newSession('copilot-model');
    const cluster = await evidenceOf(sid, 'duplicate-clean');

    const out = await answerGroundedCopilotQuestion({
      question: 'Khách CCCD 079201004512, SĐT 0909123456 hỏi số dư',
      rawFinqlResult: cluster.raw,
      citedTaskIds: [cluster.taskId],
    });
    // The inject's background synthesis also calls the model; pick the Copilot prompt.
    const prompt = synth.mock.calls.map((call) => call[0]).find((p) => p.includes('<cau_hoi>'));
    expect(prompt).toBeDefined();
    if (!prompt) return;
    expectNoSeedPii(prompt);
    expect(prompt).not.toMatch(/\d{9,}/);
    expect(prompt).toContain(cluster.taskId);
    expect(out.aiMode).toBe('bedrock');
    expect(out.answer).not.toContain('0909123456'); // model output is redacted too
  });
});
