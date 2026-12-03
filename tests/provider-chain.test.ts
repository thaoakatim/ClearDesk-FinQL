import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { AiMode, HealthResponse } from '@shared/types';
import { AiProviderRouter, aiRouter, describeAiFailure, type IAiProvider } from '@server/ai/provider';
import { aiConfigWarnings, loadEnv } from '@server/config/env';
import { closeHttp, http } from './http/helpers';

afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(closeHttp);

type Outcome = { answer: unknown } | { fail: Error };

/** Mock provider that records start/end of every call on a shared timeline. */
function mockProvider(name: AiMode, outcome: Outcome, timeline: string[], delayMs = 5): IAiProvider {
  async function respond<T>(op: string): Promise<T> {
    timeline.push(`${name}:${op}:start`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    timeline.push(`${name}:${op}:end`);
    if ('fail' in outcome) throw outcome.fail;
    return outcome.answer as T;
  }
  return {
    providerName: name,
    generateStructuredSpec: <T>() => respond<T>('generateStructuredSpec'),
    analyzeImage: <T>() => respond<T>('analyzeImage'),
    synthesizeText: () => respond<string>('synthesizeText'),
  };
}

const PII_PROMPT = 'Khách SĐT 0909123456, CCCD 079201004512 hỏi về giao dịch';

describe('H13 — provider chain Bedrock → Gemini → deterministic fallback', () => {
  it('Bedrock fails, Gemini answers: aiMode "gemini" and one log line per step down', async () => {
    const timeline: string[] = [];
    const log = vi.fn();
    const router = new AiProviderRouter({
      primary: mockProvider('bedrock', { fail: new Error('BEDROCK_PROXY_HTTP_502') }, timeline),
      secondary: mockProvider('gemini', { answer: 'Câu trả lời từ Gemini' }, timeline),
      log,
    });

    const out = await router.synthesizeText(PII_PROMPT);
    expect(out).toEqual({ data: 'Câu trả lời từ Gemini', aiMode: 'gemini' });
    expect(router.lastAnsweredBy).toBe('gemini');
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('[AI] bedrock -> gemini op=synthesizeText reason=BEDROCK_PROXY_HTTP_502');
  });

  it('both fail: the deterministic fallback answers, with two log lines and no prompt/PII in them', async () => {
    const timeline: string[] = [];
    const log = vi.fn();
    const router = new AiProviderRouter({
      primary: mockProvider('bedrock', { fail: new Error('BEDROCK_PROXY_HTTP_503') }, timeline),
      secondary: mockProvider('gemini', { fail: new Error('GEMINI_TIMEOUT') }, timeline),
      log,
    });

    const out = await router.analyzeImage<{ extractedTxnId: string }>(Buffer.from('png'), 'image/png', PII_PROMPT, {});
    expect(out.aiMode).toBe('fallback');
    expect(out.data.extractedTxnId).toBe('TXN-FAKE-999999'); // deterministic fallback OCR
    expect(router.lastAnsweredBy).toBe('fallback');
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      '[AI] bedrock -> gemini op=analyzeImage reason=BEDROCK_PROXY_HTTP_503',
      '[AI] gemini -> fallback op=analyzeImage reason=GEMINI_TIMEOUT',
    ]);
    for (const [line] of log.mock.calls) {
      expect(line).not.toContain('0909123456');
      expect(line).not.toContain('079201004512');
    }
  });

  it('without Gemini a Bedrock failure goes straight to the fallback with one log line (pre-H13 behaviour)', async () => {
    const log = vi.fn();
    const router = new AiProviderRouter({
      primary: mockProvider('bedrock', { fail: new SyntaxError('Unexpected token "S", "Sure! 0909123456" is not valid JSON') }, []),
      log,
    });
    expect(router.providerChain).toEqual(['bedrock', 'fallback']);

    const out = await router.generateStructuredSpec<{ kind: string }>('PLAYBOOK_2_RECONCILE TXN-NAPAS-TIMEOUT-881', {});
    expect(out.aiMode).toBe('fallback');
    expect(out.data.kind).toBe('RECONCILE_TXN');
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('[AI] bedrock -> fallback op=generateStructuredSpec reason=BEDROCK_INVALID_JSON');
  });

  it('is strictly sequential: the second provider starts only after the first one rejected', async () => {
    const timeline: string[] = [];
    const router = new AiProviderRouter({
      primary: mockProvider('bedrock', { fail: new Error('BEDROCK_PROXY_HTTP_429') }, timeline, 40),
      secondary: mockProvider('gemini', { answer: 'ok' }, timeline, 10),
      log: () => undefined,
    });

    await router.synthesizeText('xin chào');
    expect(timeline).toEqual([
      'bedrock:synthesizeText:start',
      'bedrock:synthesizeText:end',
      'gemini:synthesizeText:start',
      'gemini:synthesizeText:end',
    ]);
  });

  it('deadline: a slow provider is cut at the time left and the fallback answers within the budget', async () => {
    const log = vi.fn();
    const router = new AiProviderRouter({
      primary: mockProvider('bedrock', { answer: 'quá muộn' }, [], 3_000),
      secondary: mockProvider('gemini', { answer: 'cũng quá muộn' }, [], 3_000),
      log,
    });
    const started = Date.now();
    const out = await router.synthesizeText('x', { deadlineAt: Date.now() + 2_300 });
    const elapsed = Date.now() - started;

    expect(out.aiMode).toBe('fallback');
    expect(elapsed).toBeLessThan(2_800);
    // Bedrock used the budget; with < 2s left Gemini is skipped instead of being started.
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      '[AI] bedrock -> gemini op=synthesizeText reason=AI_DEADLINE_EXCEEDED',
      '[AI] gemini -> fallback op=synthesizeText reason=DEADLINE_EXCEEDED',
    ]);
  });

  it('deadline: with less than 2s left no provider is called at all', async () => {
    const timeline: string[] = [];
    const router = new AiProviderRouter({
      primary: mockProvider('bedrock', { answer: 'x' }, timeline),
      secondary: mockProvider('gemini', { answer: 'y' }, timeline),
      log: () => undefined,
    });
    const out = await router.generateStructuredSpec<{ kind: string }>('PLAYBOOK_2_RECONCILE TXN-NAPAS-TIMEOUT-881', {}, {
      deadlineAt: Date.now() + 500,
    });
    expect(out.aiMode).toBe('fallback');
    expect(timeline).toEqual([]);
  });

  it('a provider that answers ends the chain: Gemini is never called', async () => {
    const timeline: string[] = [];
    const log = vi.fn();
    const router = new AiProviderRouter({
      primary: mockProvider('bedrock', { answer: 'từ Bedrock' }, timeline),
      secondary: mockProvider('gemini', { answer: 'từ Gemini' }, timeline),
      log,
    });
    expect(await router.synthesizeText('x')).toEqual({ data: 'từ Bedrock', aiMode: 'bedrock' });
    expect(timeline.some((e) => e.startsWith('gemini'))).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it('reports SDK HTTP errors by status, never by message text', () => {
    const apiError = Object.assign(new Error('{"error":{"code":429,"message":"quota for 0909123456"}}'), {
      name: 'ApiError',
      status: 429,
    });
    expect(describeAiFailure('gemini', apiError)).toBe('GEMINI_HTTP_429');
    expect(describeAiFailure('gemini', Object.assign(new Error('upstream'), { status: 503 }))).toBe('GEMINI_HTTP_503');
  });
});

describe('H13 — chain built from the environment (no network)', () => {
  const URL = 'https://bedrock-proxy.example.test/converse';

  it.each([
    [{ AI_PROVIDER: 'bedrock', BEDROCK_PROXY_URL: URL, BEDROCK_PROXY_SECRET: 's', GEMINI_API_KEY: 'g' }, ['bedrock', 'gemini', 'fallback']],
    [{ AI_PROVIDER: 'bedrock', BEDROCK_PROXY_URL: URL, BEDROCK_PROXY_SECRET: 's' }, ['bedrock', 'fallback']],
    [{ AI_PROVIDER: 'bedrock', BEDROCK_PROXY_URL: URL, GEMINI_API_KEY: 'g' }, ['gemini', 'fallback']],
    [{ AI_PROVIDER: 'bedrock' }, ['fallback']],
    [{ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'g', BEDROCK_PROXY_URL: URL, BEDROCK_PROXY_SECRET: 's' }, ['gemini', 'fallback']],
    [{ AI_PROVIDER: 'gemini' }, ['fallback']],
    [{ AI_PROVIDER: 'fallback', BEDROCK_PROXY_URL: URL, BEDROCK_PROXY_SECRET: 's', GEMINI_API_KEY: 'g' }, ['fallback']],
    [{}, ['fallback']], // AI_PROVIDER defaults to bedrock; nothing configured
  ] as Array<[Record<string, string>, AiMode[]]>)('%j → %j', (raw, chain) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const router = new AiProviderRouter({ env: loadEnv(raw), log: () => undefined });

    expect(router.providerChain).toEqual(chain);
    expect(router.activeProviderName).toBe(chain[0]);
    expect(router.isConfigured).toBe(chain.length > 1);
    expect(router.lastAnsweredBy).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('warns about a missing Bedrock proxy by name only, and says Gemini takes over when its key is set', () => {
    const [warning] = aiConfigWarnings(loadEnv({ AI_PROVIDER: 'bedrock', GEMINI_API_KEY: 'AIza-secret-value' }));
    expect(warning).toContain('BEDROCK_PROXY_URL and BEDROCK_PROXY_SECRET are not set');
    expect(warning).toContain('Gemini');
    expect(warning).not.toContain('AIza-secret-value');
  });
});

describe('H13 — /api/health exposes the chain', () => {
  it('returns aiProviderChain and the provider that answered last', async () => {
    const before = (await http().get('/api/health')).body as HealthResponse;
    expect(before.checks.aiProviderChain).toEqual(aiRouter.providerChain);
    expect(before.checks.aiProviderChain).toEqual(['fallback']); // tests run without provider config
    expect(before.checks.aiProvider).toBe('fallback');
    expect(before.checks.aiProviderConfigured).toBe(false);
    expect(before.checks.aiLastAnsweredBy).toBe(aiRouter.lastAnsweredBy);

    await aiRouter.synthesizeText('ping');
    const after = (await http().get('/api/health')).body as HealthResponse;
    expect(after.checks.aiLastAnsweredBy).toBe('fallback');
  });

  it('reflects a configured chain', async () => {
    vi.spyOn(aiRouter, 'providerChain', 'get').mockReturnValue(['bedrock', 'gemini', 'fallback']);
    vi.spyOn(aiRouter, 'lastAnsweredBy', 'get').mockReturnValue('gemini');
    const body = (await http().get('/api/health')).body as HealthResponse;
    expect(body.checks.aiProviderChain).toEqual(['bedrock', 'gemini', 'fallback']);
    expect(body.checks.aiLastAnsweredBy).toBe('gemini');
  });
});
