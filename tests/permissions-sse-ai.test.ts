import type { Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { can, PERMISSION_ACTIONS, PERMISSION_MATRIX, type PermissionAction } from '@shared/permissions';
import type { SseEvent, StaffRole } from '@shared/types';
import { AiProviderRouter, describeAiFailure } from '@server/ai/provider';
import { BedrockAiProvider } from '@server/ai/providers/bedrock.provider';
import { aiConfigWarnings, loadEnv } from '@server/config/env';
import { MAX_STREAMS_PER_SESSION, sseHub } from '@server/engine/sse-hub';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('H14-c — shared permission matrix (vision-scope §3.1)', () => {
  const expected: Record<PermissionAction, StaffRole[]> = {
    RUN_FINQL_CONSOLE: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    APPROVE_PB1_PHASE1: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    APPROVE_PB2: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    APPROVE_PB4_PHASE1: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    SUBMIT_TO_HQ_LEGAL: ['CSKH_TIER1'],
    APPROVE_PB3_EMERGENCY_FREEZE: ['RISK_OPS_TIER2'],
    SIGN_PB4_PHASE2_PAYOUT: ['RISK_OPS_TIER2'],
    VIEW_UNMASKED_PII: ['RISK_OPS_TIER2'],
    ESCALATE_TO_PB3: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    ESCALATE_TO_RISK_REVIEW: ['CSKH_TIER1'],
    UPLOAD_CONFIRM_OCR: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    OPEN_ESTATE_PHASE2: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    INJECT_SCENARIO: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    CREATE_TICKET: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    CONFIRM_TRACE_TARGET: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    USE_COPILOT: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    RERUN_EVIDENCE_QUERY: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
    RESET_SANDBOX: ['CSKH_TIER1', 'RISK_OPS_TIER2'],
  };

  it.each(PERMISSION_ACTIONS)('%s: every (role × action) pair matches the table', (action) => {
    for (const role of ['CSKH_TIER1', 'RISK_OPS_TIER2'] as const) {
      expect(can(role, action)).toBe(expected[action].includes(role));
    }
    expect(can('CUSTOMER_HANDOFF', action)).toBe(false);
    expect(PERMISSION_MATRIX[action].label.length).toBeGreaterThan(0);
    expect(PERMISSION_MATRIX[action].deniedReason.length).toBeGreaterThan(0);
  });

  it('lists every action exactly once', () => {
    expect(new Set(PERMISSION_ACTIONS)).toEqual(new Set(Object.keys(expected)));
  });
});

interface FakeStream {
  res: Response;
  frames: string[];
  ended: () => boolean;
}

function fakeStream(opts: { throwOnWrite?: boolean } = {}): FakeStream {
  const frames: string[] = [];
  const state = { writableEnded: false, destroyed: false };
  const res = {
    get writableEnded() {
      return state.writableEnded;
    },
    get destroyed() {
      return state.destroyed;
    },
    write(frame: string) {
      if (opts.throwOnWrite) throw new Error('EPIPE');
      frames.push(frame);
      return true;
    },
    end() {
      state.writableEnded = true;
    },
    on() {
      return res;
    },
  };
  return { res: res as unknown as Response, frames, ended: () => state.writableEnded };
}

const runEvent = (runId: string): SseEvent => ({
  type: 'copilot.progress',
  payload: { runId, taskId: 'TSK-1', stage: 'COMPLETED', message: 'ok' },
});

describe('H8-d — SSE connection cap and dead-subscriber cleanup', () => {
  it(`a 6th stream in one session closes the oldest; ${MAX_STREAMS_PER_SESSION} remain`, () => {
    const sid = 'sess-sse-cap';
    const streams = Array.from({ length: 6 }, () => fakeStream());
    const unsubscribe = streams.map((s) => sseHub.subscribe(s.res, sid, 'RUN-SSE', 'CSKH_TIER1'));

    expect(sseHub.countForSession(sid)).toBe(MAX_STREAMS_PER_SESSION);
    expect(streams[0].ended()).toBe(true);
    expect(streams.slice(1).every((s) => !s.ended())).toBe(true);

    sseHub.publish(sid, 'RUN-SSE', runEvent('RUN-SSE'));
    expect(streams[0].frames).toHaveLength(0);
    expect(streams.slice(1).every((s) => s.frames.length === 1)).toBe(true);
    unsubscribe.forEach((u) => u());
    expect(sseHub.countForSession(sid)).toBe(0);
  });

  it('a subscriber whose write throws is dropped and the others still receive', () => {
    const sid = 'sess-sse-dead';
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const dead = fakeStream({ throwOnWrite: true });
    const alive = fakeStream();
    sseHub.subscribe(dead.res, sid, 'RUN-SSE', 'CSKH_TIER1');
    const off = sseHub.subscribe(alive.res, sid, 'RUN-SSE', 'CSKH_TIER1');

    expect(() => sseHub.publish(sid, 'RUN-SSE', runEvent('RUN-SSE'))).not.toThrow();
    expect(alive.frames).toHaveLength(1);
    expect(sseHub.countForSession(sid)).toBe(1);
    off();
  });
});

describe('H10 — AI fallback is observable without leaking prompts', () => {
  it('logs reason=BEDROCK_PROXY_HTTP_502 and answers with aiMode "fallback"', async () => {
    const log = vi.fn();
    const router = new AiProviderRouter({
      primary: new BedrockAiProvider('https://bedrock-proxy.example.test/converse', 'test-secret'),
      log,
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 502 }));

    const out = await router.synthesizeText('Khách hỏi về SĐT 0909123456');
    expect(out.aiMode).toBe('fallback');
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(line).toContain('reason=BEDROCK_PROXY_HTTP_502');
    expect(line).toContain('op=synthesizeText');
    expect(line).not.toContain('0909123456');
  });

  it('classifies timeouts, network errors and invalid JSON by type, never by message text', () => {
    expect(describeAiFailure('bedrock', new DOMException('aborted due to timeout', 'TimeoutError'))).toBe('BEDROCK_TIMEOUT');
    expect(describeAiFailure('bedrock', new TypeError('fetch failed'))).toBe('BEDROCK_NETWORK_ERROR');
    expect(describeAiFailure('bedrock', new SyntaxError('Unexpected token "S", "Sure! 0909123456" is not valid JSON'))).toBe(
      'BEDROCK_INVALID_JSON',
    );
    expect(describeAiFailure('gemini', new Error('GEMINI_TIMEOUT'))).toBe('GEMINI_TIMEOUT');
    expect(describeAiFailure('gemini', 'boom')).toBe('GEMINI_UNKNOWN_ERROR');
  });

  it('warns at startup when Bedrock is selected without its proxy URL/secret (names only)', () => {
    const missing = aiConfigWarnings(loadEnv({ AI_PROVIDER: 'bedrock', BEDROCK_PROXY_SECRET: 's3cr3t-value' }));
    expect(missing).toHaveLength(1);
    expect(missing[0]).toContain('BEDROCK_PROXY_URL');
    expect(missing[0]).not.toContain('s3cr3t-value');
    expect(
      aiConfigWarnings(loadEnv({ AI_PROVIDER: 'bedrock', BEDROCK_PROXY_URL: 'https://x', BEDROCK_PROXY_SECRET: 'y' })),
    ).toEqual([]);
    expect(aiConfigWarnings(loadEnv({ AI_PROVIDER: 'fallback' }))).toEqual([]);
  });
});
