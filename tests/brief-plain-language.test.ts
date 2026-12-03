import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  EstateAuditResult,
  EstateSettlementEvidence,
  PlaybookType,
  PolicyEvaluationResult,
  ScenarioId,
  Transaction3WayRecord,
} from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { FinQLQuerySpecSchema } from '@shared/finql/spec';
import { SCENARIO_DEFINITIONS } from '@server/adapter/sandbox/scenarios';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import {
  buildFixedBrief,
  MAX_BRIEF_PART_CHARS,
  synthesizeDecisionBrief,
  type DecisionBriefRequest,
  type FixedBrief,
} from '@server/ai/copilot-agent';
import { aiRouter } from '@server/ai/provider';
import { FallbackAiProvider } from '@server/ai/providers/fallback.provider';
import { createTestDb } from '@server/db/client';
import { ensureSession } from '@server/db/repositories/session.repo';
import { evaluatePolicy, type PolicyContext } from '@server/engine/policy-engine';
import { executeFinQL } from '@server/finql/executor';
import { bannedTermsIn } from './helpers/banned-terms';
import { createScenarioTicketRun, finqlContext } from './helpers/finql-context';

/**
 * Task 6 of plan 05: the text the server writes for the staff is plain Vietnamese. The fixed templates of the four
 * playbooks carry no banned technical term and no machine code; PB3 (and the customer message of PB1) get AI-written
 * parts that each fall back on their own; the prompts hold only masked facts; the policy keeps its codes apart from
 * its sentences; the sample tickets still make the offline query writer choose the right query.
 */

const SID = 'sess-brief-plain';
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

afterEach(() => {
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------------------------------------- fixtures */

/** Raw FinQL result of a sample ticket's own query, as the inject route builds it (offline query writer, real DB). */
async function scenarioEvidence(scenarioId: ScenarioId): Promise<Record<string, unknown>> {
  const db = createTestDb();
  try {
    ensureSession(db, SID, seedSandboxForSession);
    const ticketRun = createScenarioTicketRun(db, SID, scenarioId);
    const scenario = SCENARIO_DEFINITIONS[scenarioId];
    const spec = await new FallbackAiProvider().generateStructuredSpec<unknown>(
      `${scenario.playbook} ${scenario.subjectRefId} ${scenario.description}`,
      {},
    );
    const out = await executeFinQL(db, finqlContext(ticketRun), compileSpecToFinQL(FinQLQuerySpecSchema.parse(spec)));
    return out.rawResult as Record<string, unknown>;
  } finally {
    db.close();
  }
}

const RECORD: Transaction3WayRecord = {
  session_id: SID,
  txn_id: 'TXN-NAPAS-TIMEOUT-881',
  partner_ref_id: 'PARTNER-881',
  account_id: 'ACC-VICTIM-301',
  merchant_id: 'MRC-PHO-24',
  amount_vnd: 320_000,
  wallet_ledger_status: 'DEBITED',
  bank_switch_status: 'TIMEOUT_68',
  merchant_ack_status: 'UNNOTIFIED',
  error_code: 'TIMEOUT_68',
  created_at: '2026-12-01T00:00:00.000Z',
};

/** A RECONCILE TXN result that found the transaction, with some fields changed. */
const foundTxn = (over: Partial<Transaction3WayRecord>): Record<string, unknown> => ({
  reconciliationStatus: 'FOUND',
  record: { ...RECORD, ...over },
});

const NOTARIZED_OK: EstateSettlementEvidence = {
  noticeStartDate: '2026-11-19',
  notarizedDate: '2026-12-07',
  heirs: [
    { fullName: 'Người thừa kế A', nationalId: '079165001201', sharePercent: 60 },
    { fullName: 'Người thừa kế B', nationalId: '079192001202', sharePercent: 40 },
  ],
};

interface BriefCase {
  name: string;
  request: DecisionBriefRequest;
}

function briefCase(
  name: string,
  playbook: PlaybookType,
  raw: Record<string, unknown>,
  context: PolicyContext = {},
): BriefCase {
  const policy = evaluatePolicy(playbook, raw, context);
  return {
    name,
    request: {
      playbook,
      rawFinqlResult: raw,
      policy,
      citedTaskIds: ['TSK-TEST'],
      ...(playbook === 'PLAYBOOK_4_ESTATE' ? { estatePhase: context.estateSettlement ? ('PHASE_2' as const) : ('PHASE_1' as const) } : {}),
    },
  };
}

/** Every tier of every playbook, and both phases of the inheritance workflow. */
async function buildCases(): Promise<BriefCase[]> {
  const pb1Clean = await scenarioEvidence('duplicate-clean');
  const pb1Blocked = await scenarioEvidence('duplicate-paylater-blocker');
  const pb1Ato = await scenarioEvidence('duplicate-ato-scam');
  const pb3 = await scenarioEvidence('scam-3hop');
  const estate = (await scenarioEvidence('estate-phase1-postmortem-fraud')) as unknown as EstateAuditResult;

  const cluster = pb1Clean as { accounts: Array<Record<string, unknown>> };
  const threeWallets = { ...pb1Clean, accounts: [...cluster.accounts, { ...cluster.accounts[0], account_id: 'ACC-EXTRA-C' }] };

  // A second authorized loan makes the debts larger than the estate (the cap of Điều 615), next to the seeded open dispute.
  const withBigLoan: EstateAuditResult = {
    ...estate,
    obligations: [
      ...estate.obligations,
      { ...estate.obligations[0], obligation_id: 'OBL-BIG', category: 'PARTNER_LOAN', amount_vnd: 90_000_000, status: 'ACTIVE' },
    ],
  };

  return [
    briefCase('PB1 hợp nhất được', 'PLAYBOOK_1_CONSOLIDATION', pb1Clean),
    briefCase('PB1 còn nợ Ví Trả Sau', 'PLAYBOOK_1_CONSOLIDATION', pb1Blocked),
    briefCase('PB1 nguy cơ chiếm đoạt', 'PLAYBOOK_1_CONSOLIDATION', pb1Ato),
    briefCase('PB1 chưa rõ ví cũ ví mới', 'PLAYBOOK_1_CONSOLIDATION', threeWallets),
    briefCase('PB2 không có trong sổ cái', 'PLAYBOOK_2_RECONCILE', { reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: 'TXN-FAKE-999999' }),
    briefCase('PB2 ngân hàng chưa phản hồi', 'PLAYBOOK_2_RECONCILE', foundTxn({})),
    briefCase('PB2 ngân hàng báo lỗi', 'PLAYBOOK_2_RECONCILE', foundTxn({ bank_switch_status: 'FAILED' })),
    briefCase('PB2 đã đối soát xong', 'PLAYBOOK_2_RECONCILE', foundTxn({ wallet_ledger_status: 'REFUNDED', bank_switch_status: 'FAILED' })),
    briefCase('PB2 số tiền trên ảnh khác sổ cái', 'PLAYBOOK_2_RECONCILE', foundTxn({}), {
      billOcr: { txnId: 'TXN-NAPAS-TIMEOUT-881', claimedAmountVnd: 500_000, visualAnomalyScore: 90, ocrMode: 'MODEL' },
    }),
    briefCase('PB3 có ví cần khóa', 'PLAYBOOK_3_SCAM_FREEZE', pb3),
    briefCase('PB3 chưa có ví cần khóa', 'PLAYBOOK_3_SCAM_FREEZE', { ...pb3, flaggedAccountIds: [] }),
    briefCase('PB4 tạm khóa, có rút tiền sau ngày mất', 'PLAYBOOK_4_ESTATE', estate as unknown as Record<string, unknown>),
    briefCase('PB4 tạm khóa, không có rút tiền', 'PLAYBOOK_4_ESTATE', { ...estate, postDateTransactions: [] }),
    briefCase('PB4 chi trả, đủ điều kiện', 'PLAYBOOK_4_ESTATE', estate as unknown as Record<string, unknown>, { estateSettlement: NOTARIZED_OK }),
    briefCase('PB4 chi trả, nợ vượt di sản', 'PLAYBOOK_4_ESTATE', withBigLoan as unknown as Record<string, unknown>, { estateSettlement: NOTARIZED_OK }),
    briefCase('PB4 chi trả, bị chặn', 'PLAYBOOK_4_ESTATE', estate as unknown as Record<string, unknown>, {
      estateSettlement: { ...NOTARIZED_OK, notarizedDate: '2026-11-25', heirs: NOTARIZED_OK.heirs.slice(0, 1) },
    }),
  ];
}

const casesPromise = buildCases();

/* ------------------------------------------------------------------------------------------------- helpers */

/** A machine code (`TIMEOUT_68`, `ERR_LEGAL_NOTICE_UNDER_15D`) or a word only engineers use. */
const MACHINE_CODE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/;
const ENGINEER_WORDS = /\bFinQL\b|\bBLDS\b|\bBank Token\b|\bSoft-Consolidation\b|\bIdempotent\b|\bhold_vnd\b|\bPII\b/i;

function technicalWordsIn(text: string): string[] {
  return [...(MACHINE_CODE.exec(text) ?? []), ...(ENGINEER_WORDS.exec(text) ?? [])];
}

function textsOf(brief: FixedBrief, policy: PolicyEvaluationResult | null): string[] {
  return [
    brief.summary,
    ...brief.keyFindings,
    brief.recommendedAction,
    ...(brief.customerDraftMessage ? [brief.customerDraftMessage] : []),
    ...(brief.explanation ? [brief.explanation] : []),
    ...(brief.reassurance ? [brief.reassurance] : []),
    ...(policy
      ? [...policy.blockers, ...policy.deterministicRules, ...(policy.warnings ?? []).map((w) => w.message), policy.recommendedAction]
      : []),
  ];
}

function plainViolations(texts: readonly string[]): string[] {
  return texts.flatMap((text) => {
    const words = [...bannedTermsIn(text), ...technicalWordsIn(text)];
    return words.length > 0 ? [`${words.join(', ')} in: ${text}`] : [];
  });
}

/** The task block of the system prompt plus the user prompt: where the instructions of one brief part now live. */
function partText(prompt: string, options?: { system?: readonly string[] }): string {
  return [options?.system?.[1] ?? '', prompt].join('\n');
}
const SUMMARY_PROMPT = 'Nhiệm vụ: viết bản tóm tắt';
const EXPLANATION_PROMPT = 'Nhiệm vụ: giải thích cho nhân viên';
const SCAM_REASSURANCE_PROMPT = 'Nhiệm vụ: soạn lời trấn an';
const CUSTOMER_MESSAGE_PROMPT = 'Nhiệm vụ: soạn tin nhắn gợi ý gửi khách hàng';

async function requestOf(name: string): Promise<DecisionBriefRequest> {
  const match = (await casesPromise).find((c) => c.name === name);
  if (!match) throw new Error(`no case ${name}`);
  return match.request;
}

/* ------------------------------------------------------------------------------------------------- (a) fixed templates */

describe('the plain-language guard catches what it is meant to catch', () => {
  it('flags a banned term, a machine code and an engineer word, and passes plain sentences', () => {
    expect(plainViolations(['Cảnh báo Fake Bill cho chủ quán'])).toEqual([expect.stringContaining('Fake Bill')]);
    expect(plainViolations(['Giao dịch trả TIMEOUT_68 nên gạch nợ bù'])).toEqual([expect.stringContaining('TIMEOUT_68')]);
    expect(plainViolations(['ERR_LEGAL_NOTICE_UNDER_15D: niêm yết chưa đủ ngày'])).toEqual([expect.stringContaining('ERR_LEGAL_NOTICE_UNDER_15D')]);
    expect(plainViolations(['Chạy Saga qua FinQL, hủy Bank Token'])).toEqual([expect.stringContaining('Saga')]);
    expect(plainViolations(['Điều 650–651 BLDS 2015'])).toEqual([expect.stringContaining('BLDS')]);
    expect(
      plainViolations([
        'Ví cũ còn dư nợ Ví Trả Sau 1.250.000đ, cần tất toán trước khi hợp nhất.',
        'Mã giao dịch TXN-FAKE-999999 không có trong sổ cái; ví ACC-MULE-F2A bị khóa chiều tiền ra.',
        'Điều 59 Luật Công chứng 2024: niêm yết 18 ngày, đạt. Quét OCR rồi xem Audit log.',
      ]),
    ).toEqual([]);
  });
});

describe('the fixed texts of the four playbooks are plain Vietnamese', () => {
  it('cover every tier and both phases of the inheritance workflow', async () => {
    const cases = await casesPromise;
    const tiers = new Set(cases.map((c) => c.request.policy?.tier));
    expect([...tiers].sort()).toEqual(['AUTO_ESCALATE_ATO', 'HARD_BLOCKER', 'HUMAN_APPROVAL_REQUIRED']);
    for (const playbook of ['PLAYBOOK_1_CONSOLIDATION', 'PLAYBOOK_2_RECONCILE', 'PLAYBOOK_3_SCAM_FREEZE', 'PLAYBOOK_4_ESTATE'] as const) {
      expect(cases.filter((c) => c.request.playbook === playbook).length, playbook).toBeGreaterThanOrEqual(2);
    }
    const phases = new Set(cases.map((c) => c.request.estatePhase).filter(Boolean));
    expect([...phases].sort()).toEqual(['PHASE_1', 'PHASE_2']);
  });

  it('carry no banned technical term, no machine code and no engineer word, in the brief or in the policy it reads', async () => {
    for (const { name, request } of await casesPromise) {
      const brief = buildFixedBrief(request);
      expect(plainViolations(textsOf(brief, request.policy)), name).toEqual([]);
    }
  });

  it('keep the figures, the articles of law and the product names the staff look for', async () => {
    const summaryOf = async (name: string) => buildFixedBrief(await requestOf(name)).summary;

    const clean = await summaryOf('PB1 hợp nhất được');
    expect(clean).toContain('Đủ điều kiện hợp nhất ví');
    expect(clean).toContain('Ví Trả Sau');
    expect(clean).toContain('Túi Thần Tài');
    expect(await summaryOf('PB1 còn nợ Ví Trả Sau')).toContain('dư nợ Ví Trả Sau 1.250.000đ');
    expect(await summaryOf('PB1 nguy cơ chiếm đoạt')).toContain('nguy cơ chiếm đoạt tài khoản');
    expect(await summaryOf('PB2 không có trong sổ cái')).toContain('không có trong sổ cái');
    expect(await summaryOf('PB2 ngân hàng chưa phản hồi')).toContain('gạch nợ bù');
    expect(await summaryOf('PB2 ngân hàng chưa phản hồi')).toContain('ngân hàng (NAPAS) chưa phản hồi');
    expect(await summaryOf('PB3 có ví cần khóa')).toContain('khóa chiều tiền ra');

    const handover = await summaryOf('PB4 tạm khóa, có rút tiền sau ngày mất');
    expect(handover).toContain('Tạm khóa ví để bảo vệ di sản');
    expect(handover).toContain('Di sản ròng dự kiến 36.250.000đ');
    expect(handover).toContain('Túi Thần Tài');

    const payout = await summaryOf('PB4 chi trả, đủ điều kiện');
    expect(payout).toContain('Điều 59 Luật Công chứng 2024');
    expect(payout).toContain('Điều 615 Bộ luật Dân sự 2015');
    expect(payout).toContain('chi trả ròng 36.250.000đ');

    const blocked = await summaryOf('PB4 chi trả, bị chặn');
    expect(blocked).toContain('Điều 59 Luật Công chứng 2024');
    expect(blocked).toContain('Điều 650–651 Bộ luật Dân sự 2015');
  });
});

/* ------------------------------------------------------------------------------------------------- (b) parts, fallback */

describe('PB3 brief: an explanation and a reassurance, each marked "fallback" when the AI is the fallback', () => {
  it('has both parts with the fixed templates and aiMode fallback', async () => {
    const request = await requestOf('PB3 có ví cần khóa');
    const fixed = buildFixedBrief(request);
    const brief = await synthesizeDecisionBrief(request);

    expect(brief.aiMode).toBe('fallback');
    expect(brief.summary).toBe(fixed.summary);
    expect(brief.explanation).toEqual({ text: fixed.explanation, aiMode: 'fallback' });
    expect(brief.reassurance).toEqual({ text: fixed.reassurance, aiMode: 'fallback' });
    expect(brief.citedTaskIds).toEqual(['TSK-TEST']);
  });

  it('explains what happened and what is proposed and why, in 2 to 4 sentences', async () => {
    const text = buildFixedBrief(await requestOf('PB3 có ví cần khóa')).explanation ?? '';
    const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(4);
    expect(text).toContain('chuyển qua nhiều ví');
    expect(text).toContain('đề xuất khóa chiều tiền ra');
    expect(text).toContain('Risk Ops Hội sở ký duyệt');
  });

  it('reassures warmly: names what MoMo is doing, reminds not to share an OTP, promises no recovery', async () => {
    for (const name of ['PB3 có ví cần khóa', 'PB3 chưa có ví cần khóa']) {
      const text = buildFixedBrief(await requestOf(name)).reassurance ?? '';
      const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
      expect(sentences.length, name).toBeGreaterThanOrEqual(2);
      expect(sentences.length, name).toBeLessThanOrEqual(4);
      expect(text, name).toContain('OTP');
      expect(text, name).not.toMatch(/ACC-|\d{9,}/);
      expect(text, name).not.toMatch(/(chắc chắn|đảm bảo|sẽ) (sẽ )?(thu hồi|lấy lại)/i); // no promise of getting the money back
    }
    const withTargets = buildFixedBrief(await requestOf('PB3 có ví cần khóa')).reassurance ?? '';
    expect(withTargets).toContain('chưa thể cam kết thu hồi');
    expect(withTargets).toContain('truy vết dòng tiền');
  });

  it('still has a reassurance (a follow-up message) when no wallet is high risk', async () => {
    const request = await requestOf('PB3 chưa có ví cần khóa');
    expect(request.policy?.tier).toBe('HARD_BLOCKER');
    const brief = await synthesizeDecisionBrief(request);
    expect(brief.reassurance).toEqual({ text: expect.stringContaining('tiếp tục theo dõi dòng tiền'), aiMode: 'fallback' });
    expect(brief.explanation?.aiMode).toBe('fallback');
  });

  it('PB1 gets only the message to the customer; PB2 and PB4 get neither part', async () => {
    const pb1 = await synthesizeDecisionBrief(await requestOf('PB1 hợp nhất được'));
    expect(pb1.explanation).toBeUndefined();
    expect(pb1.reassurance).toEqual({ text: pb1.customerDraftMessage, aiMode: 'fallback' });

    for (const name of ['PB2 không có trong sổ cái', 'PB2 ngân hàng chưa phản hồi', 'PB4 tạm khóa, có rút tiền sau ngày mất', 'PB4 chi trả, đủ điều kiện']) {
      const brief = await synthesizeDecisionBrief(await requestOf(name));
      expect(brief.explanation, name).toBeUndefined();
      expect(brief.reassurance, name).toBeUndefined();
      expect(brief.customerDraftMessage, name).toBeDefined();
    }
  });
});

/* ------------------------------------------------------------------------------------------------- (c) model answers */

describe('with a model answering, each part is written on its own request and keeps its own mode', () => {
  const MODEL_SUMMARY = '  Tóm tắt do mô hình. Số CCCD 079201004512 không được lộ.  ';

  function mockModel() {
    const prompts: string[] = [];
    let started = 0;
    const startedWhenAnswered: number[] = [];
    vi.spyOn(aiRouter, 'synthesizeText').mockImplementation(async (prompt: string, options?: { system?: readonly string[] }) => {
      const text = partText(prompt, options);
      prompts.push(text);
      started += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      startedWhenAnswered.push(started);
      if (text.includes(SUMMARY_PROMPT)) return { data: MODEL_SUMMARY, aiMode: 'bedrock' };
      if (text.includes(EXPLANATION_PROMPT)) return { data: 'Giải thích rất dài. '.repeat(500), aiMode: 'gemini' };
      return { data: '   ', aiMode: 'bedrock' }; // the reassurance: an empty answer
    });
    return { prompts, startedWhenAnswered };
  }

  it('writes the summary, the capped explanation and the template reassurance, each with its own mode', async () => {
    const request = await requestOf('PB3 có ví cần khóa');
    const fixed = buildFixedBrief(request);
    const { startedWhenAnswered } = mockModel();

    const brief = await synthesizeDecisionBrief(request);

    expect(brief.summary).toBe('Tóm tắt do mô hình. Số CCCD 079******512 không được lộ.'); // trimmed, digit run masked
    expect(brief.aiMode).toBe('bedrock');
    expect(brief.explanation?.aiMode).toBe('gemini');
    expect(brief.explanation?.text.length).toBeLessThanOrEqual(MAX_BRIEF_PART_CHARS);
    expect(brief.explanation?.text.endsWith('…')).toBe(true);
    expect(brief.reassurance).toEqual({ text: fixed.reassurance, aiMode: 'fallback' }); // empty answer → own template
    // The fixed parts never come from the model.
    expect(brief.recommendedAction).toBe(fixed.recommendedAction);
    expect(brief.keyFindings).toEqual(fixed.keyFindings);
    expect(brief.customerDraftMessage).toBe(fixed.customerDraftMessage);
    // The three requests ran side by side: all three had started before the first one was answered.
    expect(startedWhenAnswered).toEqual([3, 3, 3]);
  });

  it('masks a long digit run and keeps the mode of a model answer for the customer message of PB1', async () => {
    vi.spyOn(aiRouter, 'synthesizeText').mockImplementation(async (prompt: string, options?: { system?: readonly string[] }) => {
      const isCustomerMessage = partText(prompt, options).includes(CUSTOMER_MESSAGE_PROMPT);
      return {
        data: isCustomerMessage ? 'Chào bạn, số 0912345102 đã được xử lý.' : 'Tóm tắt.',
        aiMode: isCustomerMessage ? ('gemini' as const) : ('bedrock' as const),
      };
    });
    const brief = await synthesizeDecisionBrief(await requestOf('PB1 hợp nhất được'));
    expect(brief.reassurance).toEqual({ text: 'Chào bạn, số 091******102 đã được xử lý.', aiMode: 'gemini' });
    expect(brief.aiMode).toBe('bedrock');
  });

  it('a model that answers only some parts leaves the others on their templates', async () => {
    const request = await requestOf('PB3 có ví cần khóa');
    const fixed = buildFixedBrief(request);
    vi.spyOn(aiRouter, 'synthesizeText').mockImplementation(async (prompt: string, options?: { system?: readonly string[] }) =>
      partText(prompt, options).includes(SCAM_REASSURANCE_PROMPT)
        ? { data: 'Chào bạn, MoMo đang xử lý và sẽ báo lại cho bạn.', aiMode: 'gemini' }
        : { data: 'Chế độ dự phòng.', aiMode: 'fallback' },
    );
    const brief = await synthesizeDecisionBrief(request);
    expect(brief.summary).toBe(fixed.summary);
    expect(brief.aiMode).toBe('fallback');
    expect(brief.explanation).toEqual({ text: fixed.explanation, aiMode: 'fallback' });
    expect(brief.reassurance).toEqual({ text: 'Chào bạn, MoMo đang xử lý và sẽ báo lại cho bạn.', aiMode: 'gemini' });
  });
});

/* ------------------------------------------------------------------------------------------------- prompts */

describe('the prompts hold only masked facts and ask for plain Vietnamese', () => {
  const PII = [
    'Nguyễn Minh Anh', // CIF-1001, in the raw cluster
    '079201004512',
    '024881992',
    '0912345102',
    '0909123456',
    'Trần Thị Bích Ngọc', // a wallet holder the PB3 evidence may carry
    '0908000301',
    'Võ Văn Thịnh', // the deceased of CIF-ESTATE-001
    '079160009001',
  ];

  async function promptsFor(name: string, patch: (raw: Record<string, unknown>) => Record<string, unknown> = (raw) => raw) {
    const request = await requestOf(name);
    const prompts: string[] = [];
    vi.spyOn(aiRouter, 'synthesizeText').mockImplementation(async (prompt: string, options?: { system?: readonly string[] }) => {
      prompts.push(partText(prompt, options));
      return { data: 'Nội dung do mô hình soạn.', aiMode: 'bedrock' };
    });
    await synthesizeDecisionBrief({ ...request, rawFinqlResult: patch(request.rawFinqlResult) });
    return prompts;
  }

  const withHolderName = (raw: Record<string, unknown>) => ({
    ...raw,
    wallets: [{ account_id: 'ACC-VICTIM-301', holder_name: 'Trần Thị Bích Ngọc', phone: '0908000301' }],
  });

  it('PB3: three prompts, none with a person name, a phone or a 9-digit run, each asking for plain Vietnamese', async () => {
    const prompts = await promptsFor('PB3 có ví cần khóa', withHolderName);
    expect(prompts).toHaveLength(3);
    expect(prompts.map((p) => [SUMMARY_PROMPT, EXPLANATION_PROMPT, SCAM_REASSURANCE_PROMPT].filter((m) => p.includes(m)).length)).toEqual([1, 1, 1]);
    for (const prompt of prompts) {
      for (const piece of PII) expect(prompt, piece).not.toContain(piece);
      expect(prompt).not.toMatch(/\d{9,}/);
      expect(prompt).toContain('tiếng Việt dễ hiểu');
      expect(prompt).toMatch(/2–4 câu/);
      expect(prompt).toContain('không bịa số liệu');
    }
    const explanation = prompts.find((p) => p.includes(EXPLANATION_PROMPT)) ?? '';
    expect(explanation).toContain('hệ thống đề xuất làm gì và vì sao');
    expect(explanation).toContain('ACC-MULE-F2A'); // opaque ids, statuses and amounts do reach the model
    const reassurance = prompts.find((p) => p.includes(SCAM_REASSURANCE_PROMPT)) ?? '';
    expect(reassurance).toContain('mã OTP');
    expect(reassurance).toContain('Không hứa chắc chắn thu hồi');
    expect(reassurance).not.toMatch(/ACC-/); // the message goes to the customer: no wallet ids
    expect(reassurance).toContain('"highRiskWalletCount":3');
  });

  it('PB1: two prompts, the raw cluster (names, CMND, CCCD, phones) never reaches them', async () => {
    const prompts = await promptsFor('PB1 hợp nhất được');
    expect(prompts).toHaveLength(2);
    expect(prompts.some((p) => p.includes(SUMMARY_PROMPT))).toBe(true);
    expect(prompts.some((p) => p.includes(CUSTOMER_MESSAGE_PROMPT))).toBe(true);
    for (const prompt of prompts) {
      for (const piece of PII) expect(prompt, piece).not.toContain(piece);
      expect(prompt).not.toMatch(/\d{9,}/);
      expect(prompt).toContain('tiếng Việt dễ hiểu');
    }
    expect(prompts.find((p) => p.includes(CUSTOMER_MESSAGE_PROMPT))).toContain('không chia sẻ mã OTP');
  });

  it('PB2 and PB4: one prompt each, with the statuses in words, not as codes', async () => {
    const pb2 = await promptsFor('PB2 ngân hàng chưa phản hồi');
    expect(pb2).toHaveLength(1);
    expect(pb2[0]).toContain('ngân hàng (NAPAS) chưa phản hồi');
    expect(pb2[0]).not.toMatch(/TIMEOUT_68|DEBITED|UNNOTIFIED/);

    const pb4 = await promptsFor('PB4 tạm khóa, có rút tiền sau ngày mất');
    expect(pb4).toHaveLength(1);
    for (const piece of PII) expect(pb4[0], piece).not.toContain(piece);
    expect(pb4[0]).toContain('Khoản vay đối tác');
    expect(pb4[0]).not.toMatch(/PARTNER_LOAN|AUTO_DEBIT_BANK|SUSPENDED_ESTATE|POST_MORTEM/);
  });
});

/* ------------------------------------------------------------------------------------------------- (d) policy */

describe('the policy of the four playbooks: plain sentences, machine codes kept apart', () => {
  it('no blocker, rule, warning or recommendation carries a code, and the codes stay in errorCodes and warnings[].code', async () => {
    const cases = await casesPromise;
    for (const { name, request } of cases) {
      const policy = request.policy as PolicyEvaluationResult;
      const sentences = [...policy.blockers, ...policy.deterministicRules, ...(policy.warnings ?? []).map((w) => w.message), policy.recommendedAction];
      expect(plainViolations(sentences), name).toEqual([]);
      for (const sentence of sentences) expect(sentence, name).not.toMatch(/\bERR_[A-Z0-9_]+/);
    }

    const byName = async (name: string) => (await requestOf(name)).policy as PolicyEvaluationResult;
    // The client card of the legal checks (estate/EstateLegalPolicyCard.tsx, deriveLegalRows) finds the rows that
    // passed by the article each rule starts with, so the sentences keep naming it first.
    const payout = await byName('PB4 chi trả, đủ điều kiện');
    expect(payout.deterministicRules.some((rule) => rule.startsWith('Điều 59 Luật Công chứng 2024: niêm yết 18 ngày'))).toBe(true);
    expect(payout.deterministicRules.some((rule) => rule.startsWith('Điều 650–651 Bộ luật Dân sự 2015'))).toBe(true);

    const shortNotice = await byName('PB4 chi trả, bị chặn');
    expect(shortNotice.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D', 'ERR_LEGAL_SHARE_MISMATCH']);
    expect(shortNotice.blockers).toHaveLength(2);
    expect(shortNotice.blockers[0]).toContain('Điều 59 Luật Công chứng 2024');
    expect(shortNotice.blockers[1]).toContain('Điều 650–651 Bộ luật Dân sự 2015');

    const unresolved = await byName('PB1 chưa rõ ví cũ ví mới');
    expect(unresolved.tier).toBe('HARD_BLOCKER');
    expect(unresolved.errorCodes).toEqual(['ERR_CONSOLIDATION_PLAN_UNRESOLVED']);
    expect(unresolved.blockers[0]).toContain('Cần đúng 2 ví đang hoạt động');

    const mismatch = await byName('PB2 số tiền trên ảnh khác sổ cái');
    expect(mismatch.warnings?.map((w) => w.code)).toEqual(['AMOUNT_MISMATCH']);
    expect(mismatch.warnings?.[0].message).toContain('500.000đ');

    const dispute = await byName('PB4 chi trả, nợ vượt di sản');
    expect(dispute.warnings?.map((w) => w.code)).toEqual(['ERR_PENDING_DISPUTE_HOLD']);
    expect(dispute.estateSettlement?.capApplied).toBe(true);
  });

  it('every PB4 and PB1 blocker has the code of its own index (same order as the blockers)', async () => {
    for (const { name, request } of await casesPromise) {
      const policy = request.policy as PolicyEvaluationResult;
      if (policy.errorCodes && policy.errorCodes.length > 0) expect(policy.errorCodes, name).toHaveLength(policy.blockers.length);
    }
  });
});

/* ------------------------------------------------------------------------------------------------- scenarios */

describe('the sample tickets are plain and still make the offline query writer choose the right query', () => {
  const EXPECTED_QUERY: Record<ScenarioId, { kind: string; target: string }> = {
    'duplicate-clean': { kind: 'IDENTITY_CLUSTER', target: 'CIF-1001' },
    'duplicate-paylater-blocker': { kind: 'IDENTITY_CLUSTER', target: 'CIF-1002' },
    'duplicate-ato-scam': { kind: 'IDENTITY_CLUSTER', target: 'CIF-1003' },
    'saga-rollback-fault': { kind: 'IDENTITY_CLUSTER', target: 'CIF-1001' },
    'fake-bill-napas-timeout': { kind: 'RECONCILE_TXN', target: 'TXN-FAKE-999999' },
    'scam-3hop': { kind: 'TRACE_MONEY_TRAIL', target: 'ACC-VICTIM-301' },
    'estate-phase1-postmortem-fraud': { kind: 'AUDIT_ESTATE_CLAIM', target: 'CIF-ESTATE-001' },
    'estate-phase2-notarized-settle': { kind: 'AUDIT_ESTATE_CLAIM', target: 'CIF-ESTATE-001' },
  };

  it.each(Object.keys(SCENARIO_DEFINITIONS) as ScenarioId[])('%s: short plain title, description and label', (scenarioId) => {
    const scenario = SCENARIO_DEFINITIONS[scenarioId];
    for (const text of [scenario.label, scenario.title, scenario.description]) {
      expect(text.trim().length, text).toBeGreaterThan(10);
      expect(bannedTermsIn(text), text).toEqual([]);
      expect(technicalWordsIn(text), text).toEqual([]);
      expect(text, text).not.toMatch(/\bPB[1-4]\b|Money-Trail|\bhops?\b|Handoff|Rollback|Phase [12]|Pha [12]/i);
    }
    expect(scenario.title.length).toBeLessThanOrEqual(90);
  });

  it.each(Object.keys(SCENARIO_DEFINITIONS) as ScenarioId[])('%s: the offline writer picks the matching query for the target', async (scenarioId) => {
    const scenario = SCENARIO_DEFINITIONS[scenarioId];
    const spec = (await new FallbackAiProvider().generateStructuredSpec(
      `${scenario.playbook} ${scenario.subjectRefId} ${scenario.description}`,
      {},
    )) as Record<string, unknown>;
    const expected = EXPECTED_QUERY[scenarioId];
    expect(spec.kind).toBe(expected.kind);
    const compiled = compileSpecToFinQL(FinQLQuerySpecSchema.parse(spec));
    expect(compiled).toContain(`"${expected.target}"`);
  });

  it('the two examples of the plan are the ones in use', () => {
    expect(SCENARIO_DEFINITIONS['scam-3hop'].title).toBe('Khách báo mất 45.000.000đ qua 3 ví');
    expect(SCENARIO_DEFINITIONS['scam-3hop'].description).toBe(
      'Khách gọi tổng đài báo bị lừa lộ OTP, cần truy vết dòng tiền trong 15 phút gần nhất.',
    );
  });
});

/* ------------------------------------------------------------------------------------------------- sentences in source */

describe('the Vietnamese sentences written in the server source are plain', () => {
  /** Files that hold sentences a person reads: policy, briefs, prompts, errors, documents and the sample tickets. */
  const FILES = [
    'src/server/ai/copilot-agent.ts',
    'src/server/ai/plain-terms.ts',
    'src/server/engine/policy-engine.ts',
    'src/server/engine/approval-service.ts',
    'src/server/engine/escalation-service.ts',
    'src/server/engine/estate-documents.ts',
    'src/server/engine/vision-service.ts',
    'src/server/engine/saga-orchestrator.ts',
    'src/server/http/routes/copilot.routes.ts',
    'src/server/adapter/sandbox/scenarios.ts',
  ];

  const VIETNAMESE_LETTER = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

  function sentencesIn(file: string): string[] {
    const source = readFileSync(`${REPO_ROOT}${file}`, 'utf8');
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isLiteralTypeNode(node)) return;
      const isText =
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node);
      if (isText) {
        const parent = node.parent;
        const isKey = ts.isPropertyAssignment(parent) && (parent.name as ts.Node) === node;
        if (!isKey && VIETNAMESE_LETTER.test(node.text)) found.push(node.text);
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return found;
  }

  it.each(FILES)('%s: no banned term, machine code or engineer word in a Vietnamese sentence', (file) => {
    const sentences = sentencesIn(file);
    expect(sentences.length, 'the scan found sentences').toBeGreaterThan(0);
    // Prompts to the model may name the codes they forbid, but they do not: nothing in these files needs an exemption.
    expect(plainViolations(sentences)).toEqual([]);
  });
});
