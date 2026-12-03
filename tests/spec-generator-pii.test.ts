import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiRouter } from '@server/ai/provider';
import { generateFinqlSpecFromNaturalLanguage, tokenizeLongDigitRuns } from '@server/ai/spec-generator';

const CCCD = '079203001234';
const PHONE = '0909123456';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Zero-PII-to-LLM on the natural language → FinQL path', () => {
  it('never sends a 9+ digit identifier to the model and restores it in the answer', async () => {
    const seen: string[] = [];
    vi.spyOn(aiRouter, 'generateStructuredSpec').mockImplementation(async (prompt) => {
      seen.push(prompt);
      const token = /\{\{ID_\d+\}\}/.exec(prompt)?.[0] ?? '';
      return { data: { kind: 'IDENTITY_CLUSTER', matchPredicates: [{ field: 'national_id', op: '=', value: token }], combinator: 'OR', policyId: 'SAFE_CONSOLIDATION_V1' }, aiMode: 'bedrock' } as never;
    });

    const out = await generateFinqlSpecFromNaturalLanguage(`Tra cứu khách CCCD ${CCCD} giúp tôi`);

    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toMatch(/\d{9,}/);
    expect(seen[0]).toContain('{{ID_1}}');
    expect(out.aiMode).toBe('bedrock');
    expect(out.compiledFinql).toContain(CCCD);
    expect(out.compiledFinql).not.toContain('{{');
  });

  it('uses one placeholder per distinct value and masks every occurrence', () => {
    const tokens = tokenizeLongDigitRuns(`CCCD ${CCCD}, SĐT ${PHONE}, lại ${CCCD}`);
    expect(tokens.prompt).toBe('CCCD {{ID_1}}, SĐT {{ID_2}}, lại {{ID_1}}');
    expect(tokens.restore({ a: ['{{ID_1}}', { b: 'x {{ID_2}}' }] })).toEqual({ a: [CCCD, { b: `x ${PHONE}` }] });
  });

  it('keeps short ids such as TXN-… / ACC-VIP-999 / CIF-1001 untouched', () => {
    const text = 'PLAYBOOK_2_RECONCILE TXN-NAPAS-TIMEOUT-881 ACC-VIP-999 CIF-1001 2.450.000đ';
    const tokens = tokenizeLongDigitRuns(text);
    expect(tokens.prompt).toBe(text);
    expect(tokens.hasTokens).toBe(false);
  });

  it('falls back to the deterministic spec built from the ORIGINAL prompt when the model leaves a placeholder unresolved', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(aiRouter, 'generateStructuredSpec').mockResolvedValue({
      data: { kind: 'IDENTITY_CLUSTER', matchPredicates: [{ field: 'phone', op: '=', value: '{{ID_9}}' }], combinator: 'OR', policyId: 'SAFE_CONSOLIDATION_V1' },
      aiMode: 'gemini',
    } as never);

    const out = await generateFinqlSpecFromNaturalLanguage(`PLAYBOOK_1_CONSOLIDATION CIF-1001 số ${PHONE}`);

    expect(out.aiMode).toBe('fallback');
    expect(out.compiledFinql).not.toContain('{{');
  });

  it('when the router itself fell back, the deterministic provider reads the original prompt (not placeholders)', async () => {
    vi.spyOn(aiRouter, 'generateStructuredSpec').mockResolvedValue({
      data: { kind: 'IDENTITY_CLUSTER', matchPredicates: [{ field: 'phone', op: '=', value: '{{ID_1}}' }], combinator: 'OR', policyId: 'SAFE_CONSOLIDATION_V1' },
      aiMode: 'fallback',
    } as never);

    const out = await generateFinqlSpecFromNaturalLanguage(`PLAYBOOK_1_CONSOLIDATION CIF-1001 ${PHONE}`);

    expect(out.aiMode).toBe('fallback');
    expect(out.compiledFinql).not.toContain('{{');
  });
});
