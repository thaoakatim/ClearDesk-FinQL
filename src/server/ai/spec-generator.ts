import { compileSpecToFinQL } from '@shared/finql/compiler';
import { FinQLQuerySpecSchema, type FinQLQuerySpec } from '@shared/finql/spec';
import type { AiMode } from '@shared/types';
import { aiRouter, type AiCallOptions } from './provider';
import { FallbackAiProvider } from './providers/fallback.provider';

const SPEC_SCHEMA = {
  type: 'object',
  properties: { kind: { type: 'string' } },
  required: ['kind'],
};

const deterministicProvider = new FallbackAiProvider();

function toSpecAndQuery(data: unknown): { spec: FinQLQuerySpec; compiledFinql: string } {
  const spec = FinQLQuerySpecSchema.parse(data);
  return { spec, compiledFinql: compileSpecToFinQL(spec) };
}

/**
 * Natural language → validated FinQL spec. The router already falls back when the provider fails;
 * this also falls back when the provider answers with JSON that is not a valid spec (wrong shape,
 * unknown kind, or an identifier that compiles to empty), so a bad model answer never reaches the UI as an error.
 */
export async function generateFinqlSpecFromNaturalLanguage(
  prompt: string,
  options: AiCallOptions = {},
): Promise<{ spec: FinQLQuerySpec; compiledFinql: string; aiMode: AiMode }> {
  // Zero-PII-to-LLM: a CCCD/CMND/phone typed by staff is the lookup target, so it cannot simply be
  // masked. The model sees a placeholder and the real value is put back into its answer locally.
  const tokens = tokenizeLongDigitRuns(prompt);
  const result = await aiRouter.generateStructuredSpec<unknown>(tokens.prompt, SPEC_SCHEMA, options);

  // The router's own fallback only saw placeholders; the deterministic provider runs locally, so
  // it can (and must) read the original prompt.
  if (result.aiMode === 'fallback' && tokens.hasTokens) {
    const data = await deterministicProvider.generateStructuredSpec<unknown>(prompt, SPEC_SCHEMA);
    return { ...toSpecAndQuery(data), aiMode: 'fallback' };
  }

  try {
    const restored = tokens.restore(result.data);
    return { ...toSpecAndQuery(restored), aiMode: result.aiMode };
  } catch (err) {
    if (result.aiMode === 'fallback') throw err;
    console.warn(
      `[AI] ${result.aiMode} returned an invalid FinQL spec; using deterministic fallback:`,
      err instanceof Error ? err.name : 'unknown error',
    );
    const fallbackData = await deterministicProvider.generateStructuredSpec<unknown>(prompt, SPEC_SCHEMA);
    return { ...toSpecAndQuery(fallbackData), aiMode: 'fallback' };
  }
}

const LONG_DIGIT_RUN = /\d{9,}/g;
const PLACEHOLDER = /\{\{ID_\d+\}\}/;

interface DigitTokens {
  /** The prompt with every 9+ digit run (CCCD, CMND, phone) replaced by `{{ID_n}}`. */
  prompt: string;
  hasTokens: boolean;
  /** Puts the original values back into a model answer. Throws if a placeholder survives unresolved. */
  restore(data: unknown): unknown;
}

export function tokenizeLongDigitRuns(prompt: string): DigitTokens {
  const byValue = new Map<string, string>();
  const byToken = new Map<string, string>();
  const tokenized = prompt.replace(LONG_DIGIT_RUN, (value) => {
    let token = byValue.get(value);
    if (!token) {
      token = `{{ID_${byValue.size + 1}}}`;
      byValue.set(value, token);
      byToken.set(token, value);
    }
    return token;
  });

  const restoreText = (text: string): string => {
    let out = text;
    for (const [token, value] of byToken) out = out.split(token).join(value);
    if (PLACEHOLDER.test(out)) throw new Error('ERR_AI_PLACEHOLDER_UNRESOLVED');
    return out;
  };
  const restoreValue = (value: unknown): unknown => {
    if (typeof value === 'string') return restoreText(value);
    if (Array.isArray(value)) return value.map(restoreValue);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restoreValue(v)]));
    }
    return value;
  };

  return {
    prompt: tokenized,
    hasTokens: byValue.size > 0,
    // No tokens: leave the answer untouched (a model string may legitimately contain braces).
    restore: (data) => (byValue.size === 0 ? data : restoreValue(data)),
  };
}
