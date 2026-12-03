import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiMode } from '@shared/types';
import { explainFinqlResult, MAX_COPILOT_ANSWER_CHARS } from '@server/ai/copilot-agent';
import { aiRouter } from '@server/ai/provider';
import { FINQL_CONSOLE_EXPLAIN_PROMPT, systemPromptFor } from '@server/ai/system-prompts';
import { bannedTermsIn } from './helpers/banned-terms';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Two wallets of one customer with a raw national id and phone number, as the worker stores them. */
const RAW_RESULT = {
  matchedCifIds: ['CIF-1001'],
  accounts: [
    {
      account_id: 'ACC-OLD-A',
      cif_id: 'CIF-1001',
      full_name: 'Nguyễn Minh Anh',
      national_id: '079201004512',
      phone: '0912345102',
      status: 'ACTIVE',
      available_vnd: 2_450_000,
      paylater_active_debt_vnd: 0,
      savings_pending_withdrawal_vnd: 0,
      pending_txn_count: 0,
      bank_tokens: [],
      device_fingerprint: 'dev_old_iphone_12',
      is_recycled_sim: false,
      ato_risk_score: 14,
    },
  ],
};

function explain(compiledFinql: string | null = 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001")') {
  return explainFinqlResult({ compiledFinql, rawFinqlResult: RAW_RESULT, citedTaskIds: ['TSK-ABC'] });
}

function mockModel(data: string, aiMode: AiMode = 'bedrock') {
  return vi.spyOn(aiRouter, 'synthesizeText').mockResolvedValue({ data, aiMode });
}

describe('FinQL Console explanation (explainFinqlResult)', () => {
  it('sends [BASE, FINQL_CONSOLE_EXPLAIN] as system and only tagged data as the user message', async () => {
    const synth = mockModel('Khách có 1 ví.');
    await explain();

    const [prompt, options] = synth.mock.calls[0];
    expect(options?.system).toEqual(systemPromptFor('FINQL_CONSOLE_EXPLAIN'));
    expect(prompt).toMatch(/^<du_lieu>\nTask FinQL: TSK-ABC\nLệnh đã chạy: .*\nKết quả: \{.*\}\n<\/du_lieu>$/s);
    expect(prompt).not.toContain('Bạn là');
    expect(prompt).not.toContain('<cau_hoi>');
  });

  it('the model never sees the raw national id or phone number (Zero-PII-to-LLM)', async () => {
    const synth = mockModel('Khách có 1 ví.');
    await explain();

    const prompt = synth.mock.calls[0][0];
    expect(prompt).not.toContain('079201004512');
    expect(prompt).not.toContain('0912345102');
    expect(prompt).not.toMatch(/\d{9,}/);
    // Non-personal facts the explanation needs are still there.
    expect(prompt).toContain('ACC-OLD-A');
    expect(prompt).toContain('2450000');
  });

  it('a national id typed in the command is masked before the prompt is built', async () => {
    const synth = mockModel('Khách có 1 ví.');
    await explain('FIND IDENTITY_CLUSTER MATCHING (national_id FUZZY "079201004512")');
    expect(synth.mock.calls[0][0]).not.toContain('079201004512');
  });

  it('a command that is unknown is passed as "không rõ", not as an empty line', async () => {
    const synth = mockModel('Khách có 1 ví.');
    await explain(null);
    expect(synth.mock.calls[0][0]).toContain('Lệnh đã chạy: không rõ');
  });

  it('markdown from the model becomes plain text, with no "Nguồn:" line and the cited task id returned', async () => {
    mockModel('### Kết quả\n* **1 ví** của khách: ACC-OLD-A\n* Điểm rủi ro **14/100**\n\nNguồn: task TSK-ABC');
    const out = await explain();
    expect(out).toEqual({
      answer: 'Kết quả\n- 1 ví của khách: ACC-OLD-A\n- Điểm rủi ro 14/100',
      aiMode: 'bedrock',
      citedTaskIds: ['TSK-ABC'],
    });
  });

  it('the answer is capped and digit runs in it are masked', async () => {
    mockModel(`SĐT 0909123456. ${'x'.repeat(3000)}`);
    const out = await explain();
    expect(out.answer.length).toBe(MAX_COPILOT_ANSWER_CHARS);
    expect(out.answer).not.toMatch(/\d{9,}/);
  });

  it('an empty model answer falls back to the fixed sentence', async () => {
    mockModel('   ');
    const out = await explain();
    expect(out.aiMode).toBe('fallback');
    expect(out.answer).not.toBe('');
    expect(out.answer).not.toContain('Nguồn:');
    expect(out.answer).not.toMatch(/\d{9,}/);
  });

  it('with no model configured (fallback provider) it answers with the fixed sentence, never an error', async () => {
    const out = await explain(); // vitest runs with AI_PROVIDER=fallback
    expect(out).toMatchObject({ aiMode: 'fallback', citedTaskIds: ['TSK-ABC'] });
    expect(out.answer).not.toBe('');
  });

  it('an empty result is still explained, with the fixed "no data" sentence on the fallback path', async () => {
    const out = await explainFinqlResult({ compiledFinql: null, rawFinqlResult: {}, citedTaskIds: ['TSK-ABC'] });
    expect(out.aiMode).toBe('fallback');
    expect(out.answer).toContain('chưa trả về dữ liệu');
  });

  it('the task prompt is plain Vietnamese: no banned technical word, no digit run of 9 or more', () => {
    expect(bannedTermsIn(FINQL_CONSOLE_EXPLAIN_PROMPT)).toEqual([]);
    expect(FINQL_CONSOLE_EXPLAIN_PROMPT).not.toMatch(/\d{9,}/);
  });
});
