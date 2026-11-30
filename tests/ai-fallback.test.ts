import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScenarioId } from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { FinQLQuerySpecSchema, type FinQLQuerySpec } from '@shared/finql/spec';
import { SCENARIO_DEFINITIONS } from '@server/adapter/sandbox/scenarios';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { aiRouter } from '@server/ai/provider';
import { FallbackAiProvider } from '@server/ai/providers/fallback.provider';
import { generateFinqlSpecFromNaturalLanguage } from '@server/ai/spec-generator';
import {
  analyzeEstateDocuments,
  toEstateSettlementEvidence,
  type EstateVisionResult,
} from '@server/ai/vision-analyzer';
import { createTestDb } from '@server/db/client';
import { ensureSession } from '@server/db/repositories/session.repo';
import { evaluateEstatePhase2 } from '@server/engine/policy-engine';
import { executeFinQL } from '@server/finql/executor';
import { createScenarioTicketRun, finqlContext } from './helpers/finql-context';

const fallback = new FallbackAiProvider();
const PNG = Buffer.from('synthetic-image');

async function specFor(prompt: string): Promise<FinQLQuerySpec> {
  return FinQLQuerySpecSchema.parse(await fallback.generateStructuredSpec<unknown>(prompt, {}));
}

/** Prompt shape built by copilot.routes.ts: the user's text first, then the server-built ticket context. */
function copilotPrompt(message: string, playbook: string, subject: string): string {
  return `${message}\n[Ticket context: ${playbook} ${subject}]`;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Fallback spec generation takes the target from the ticket context, not a hardcoded id', () => {
  it('does not default to ACC-VICTIM-301 on a PB1 ticket when the user asks to trace', async () => {
    const spec = await specFor(copilotPrompt('Hãy trace dòng tiền của khách', 'PLAYBOOK_1_CONSOLIDATION', 'CIF-1001'));
    expect(spec.kind).toBe('IDENTITY_CLUSTER');
    expect(compileSpecToFinQL(spec)).toContain('cif_id = "CIF-1001"');
    expect(compileSpecToFinQL(spec)).not.toContain('ACC-VICTIM-301');
  });

  it('does not default to TXN-FAKE-999999 on a PB1 ticket when the user mentions a bill', async () => {
    const spec = await specFor(copilotPrompt('Khách gửi bill chuyển khoản', 'PLAYBOOK_1_CONSOLIDATION', 'CIF-1002'));
    expect(spec).toMatchObject({ kind: 'IDENTITY_CLUSTER' });
    expect(compileSpecToFinQL(spec)).toContain('"CIF-1002"');
  });

  it('does not default to CIF-ESTATE-001 on a non-estate ticket that mentions thừa kế', async () => {
    const spec = await specFor(copilotPrompt('Giải thích thủ tục thừa kế', 'PLAYBOOK_1_CONSOLIDATION', 'CIF-1001'));
    expect(spec.kind).toBe('IDENTITY_CLUSTER');
  });

  it('uses the ticket subject for each playbook when the message names no target', async () => {
    expect(await specFor(copilotPrompt('Tóm tắt vụ việc', 'PLAYBOOK_3_SCAM_FREEZE', 'ACC-VICTIM-301'))).toMatchObject({
      kind: 'TRACE_MONEY_TRAIL',
      sourceAccountId: 'ACC-VICTIM-301',
    });
    expect(await specFor(copilotPrompt('Tóm tắt vụ việc', 'PLAYBOOK_2_RECONCILE', 'TXN-NAPAS-TIMEOUT-881'))).toMatchObject({
      kind: 'RECONCILE_TXN',
      transactionId: 'TXN-NAPAS-TIMEOUT-881',
    });
    expect(await specFor(copilotPrompt('Tóm tắt vụ việc', 'PLAYBOOK_4_ESTATE', 'CIF-ESTATE-001'))).toMatchObject({
      kind: 'AUDIT_ESTATE_CLAIM',
      nationalIdOrCif: 'CIF-ESTATE-001',
    });
    expect(await specFor(copilotPrompt('Tóm tắt vụ việc', 'PLAYBOOK_1_CONSOLIDATION', 'CIF-1003'))).toMatchObject({
      kind: 'IDENTITY_CLUSTER',
    });
  });

  it('prefers an id the user typed over the ticket subject', async () => {
    expect(await specFor(copilotPrompt('trace ACC-OLD-A giúp tôi', 'PLAYBOOK_1_CONSOLIDATION', 'CIF-1001'))).toMatchObject({
      kind: 'TRACE_MONEY_TRAIL',
      sourceAccountId: 'ACC-OLD-A',
    });
    expect(
      await specFor(copilotPrompt('đối soát txn-napas-timeout-881', 'PLAYBOOK_1_CONSOLIDATION', 'CIF-1001')),
    ).toMatchObject({ kind: 'RECONCILE_TXN', transactionId: 'TXN-NAPAS-TIMEOUT-881' });
  });

  it('reads the leading "PLAYBOOK SUBJECT" prompt used by ticket creation and scenario inject', async () => {
    expect(await specFor('PLAYBOOK_3_SCAM_FREEZE ACC-VICTIM-301 Khách báo mất tiền')).toMatchObject({
      kind: 'TRACE_MONEY_TRAIL',
      sourceAccountId: 'ACC-VICTIM-301',
    });
  });

  it('keeps the demo defaults only when the prompt contains no id at all', async () => {
    expect(await specFor('kiểm tra bill giả')).toMatchObject({ kind: 'RECONCILE_TXN', transactionId: 'TXN-FAKE-999999' });
    expect(await specFor('trace dòng tiền lừa đảo')).toMatchObject({
      kind: 'TRACE_MONEY_TRAIL',
      sourceAccountId: 'ACC-VICTIM-301',
    });
    expect(await specFor('hồ sơ thừa kế')).toMatchObject({ kind: 'AUDIT_ESTATE_CLAIM', nationalIdOrCif: 'CIF-ESTATE-001' });
    expect(await specFor('xin chào')).toMatchObject({ kind: 'IDENTITY_CLUSTER' });
  });

  it.each([
    ['duplicate-clean', 'PLAYBOOK_1_CONSOLIDATION'],
    ['fake-bill-napas-timeout', 'PLAYBOOK_2_RECONCILE'],
    ['scam-3hop', 'PLAYBOOK_3_SCAM_FREEZE'],
    ['estate-phase1-postmortem-fraud', 'PLAYBOOK_4_ESTATE'],
  ] as Array<[ScenarioId, string]>)(
    'Copilot Chat on a %s ticket never raises a false SOC alert (fallback mode)',
    async (scenarioId, playbook) => {
      const db = createTestDb();
      ensureSession(db, 'sess-copilot', seedSandboxForSession);
      const tr = createScenarioTicketRun(db, 'sess-copilot', scenarioId);
      const subject = SCENARIO_DEFINITIONS[scenarioId].subjectRefId;

      for (const message of [
        'Hãy trace dòng tiền và kiểm tra bill giả',
        'Giải thích quy trình thừa kế',
        'Tóm tắt vụ việc',
      ]) {
        const spec = await specFor(copilotPrompt(message, playbook, subject));
        await expect(executeFinQL(db, finqlContext(tr), compileSpecToFinQL(spec)), message).resolves.toBeDefined();
      }

      const alerts = db
        .prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = 'sess-copilot' AND action = 'SOC_INSIDER_THREAT_ALERT'")
        .get() as { n: number };
      expect(alerts.n).toBe(0);
      db.close();
    },
  );
});

describe('generateFinqlSpecFromNaturalLanguage falls back when the model answers with an invalid spec', () => {
  it('returns the deterministic spec with aiMode "fallback" for JSON of the wrong shape', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(aiRouter, 'generateStructuredSpec').mockResolvedValue({ data: { kind: 'DROP_EVERYTHING' }, aiMode: 'bedrock' });

    const out = await generateFinqlSpecFromNaturalLanguage(
      copilotPrompt('Tóm tắt vụ việc', 'PLAYBOOK_1_CONSOLIDATION', 'CIF-1001'),
    );
    expect(out.aiMode).toBe('fallback');
    expect(out.compiledFinql).toContain('cif_id = "CIF-1001"');
  });

  it('falls back when an identifier compiles to empty (ERR_FINQL_EMPTY_IDENTIFIER)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(aiRouter, 'generateStructuredSpec').mockResolvedValue({
      data: { kind: 'RECONCILE_TXN', transactionId: ' ; ', across: ['CORE_LEDGER'] },
      aiMode: 'gemini',
    });

    const out = await generateFinqlSpecFromNaturalLanguage('PLAYBOOK_2_RECONCILE TXN-NAPAS-TIMEOUT-881 tra soát');
    expect(out.aiMode).toBe('fallback');
    expect(out.compiledFinql).toBe('RECONCILE TXN "TXN-NAPAS-TIMEOUT-881" ACROSS (CORE_LEDGER, NAPAS_SWITCH, MERCHANT_ACK)');
  });

  it('keeps a valid model spec and its aiMode', async () => {
    vi.spyOn(aiRouter, 'generateStructuredSpec').mockResolvedValue({
      data: { kind: 'RECONCILE_TXN', transactionId: 'TXN-NAPAS-TIMEOUT-881', across: ['CORE_LEDGER'] },
      aiMode: 'bedrock',
    });
    const out = await generateFinqlSpecFromNaturalLanguage('bất kỳ');
    expect(out.aiMode).toBe('bedrock');
    expect(out.compiledFinql).toBe('RECONCILE TXN "TXN-NAPAS-TIMEOUT-881" ACROSS (CORE_LEDGER)');
  });
});

describe('Estate document OCR (PB4 Giấy chứng tử & Văn bản công chứng)', () => {
  function useFallbackVision() {
    return vi
      .spyOn(aiRouter, 'analyzeImage')
      .mockImplementation(async (buf, mime, prompt, schema) => ({
        data: await fallback.analyzeImage(buf, mime, prompt, schema),
        aiMode: 'fallback' as const,
      }));
  }

  it('reads a death certificate by default and yields no Phase 2 evidence', async () => {
    useFallbackVision();
    const result = await analyzeEstateDocuments(PNG, 'image/png');
    expect(result).toMatchObject({ documentType: 'DEATH_CERTIFICATE', subjectRef: 'CIF-ESTATE-001', deathDate: '2026-11-18' });
    expect(toEstateSettlementEvidence(result)).toBeNull();
  });

  it('reads the notarized agreement: notice date, notarized date and heirs with shares', async () => {
    const spy = useFallbackVision();
    const result = await analyzeEstateDocuments(PNG, 'image/png', 'NOTARIZED_HEIR_AGREEMENT');

    expect(result.documentType).toBe('NOTARIZED_HEIR_AGREEMENT');
    expect(result.noticeStartDate).toBe('2026-11-19');
    expect(result.notarizedDate).toBe('2026-12-07');
    expect(result.heirs?.reduce((sum, h) => sum + h.sharePercent, 0)).toBe(100);
    expect(spy.mock.calls[0][3]).toMatchObject({ required: expect.arrayContaining(['noticeStartDate', 'notarizedDate', 'heirs']) });
  });

  it('feeds the OCR evidence into the Phase 2 policy: sample passes, a short notice is blocked', async () => {
    useFallbackVision();
    const result = await analyzeEstateDocuments(PNG, 'image/png', 'NOTARIZED_HEIR_AGREEMENT');
    const evidence = toEstateSettlementEvidence(result);
    expect(evidence).not.toBeNull();

    const estate = {
      nationalIdOrCif: 'CIF-ESTATE-001',
      effectiveDate: '2026-11-18',
      walletBalanceVnd: 18_500_000,
      savingsBalanceVnd: 30_000_000,
      obligations: [],
      postDateTransactions: [],
      projectedNetEstateVnd: 48_500_000,
    };
    expect(evaluateEstatePhase2(estate, evidence!).allowedToExecute).toBe(true);

    const tooEarly = evaluateEstatePhase2(estate, { ...evidence!, notarizedDate: '2026-11-30' });
    expect(tooEarly.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D']);
  });

  it('returns no evidence when the OCR result lacks the notarized fields', () => {
    const partial: EstateVisionResult = {
      documentType: 'NOTARIZED_HEIR_AGREEMENT',
      subjectRef: 'CIF-ESTATE-001',
      deathDate: '2026-11-18',
      visualAnomalyScore: 5,
      notes: 'thiếu trường',
      aiMode: 'bedrock',
    };
    expect(toEstateSettlementEvidence(partial)).toBeNull();
  });
});
