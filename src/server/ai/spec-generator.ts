import { compileSpecToFinQL } from '@shared/finql/compiler';
import { FinQLQuerySpecSchema, type FinQLQuerySpec } from '@shared/finql/spec';
import type { AiMode } from '@shared/types';
import { aiRouter } from './provider';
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
): Promise<{ spec: FinQLQuerySpec; compiledFinql: string; aiMode: AiMode }> {
  const result = await aiRouter.generateStructuredSpec<unknown>(prompt, SPEC_SCHEMA);
  try {
    return { ...toSpecAndQuery(result.data), aiMode: result.aiMode };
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
