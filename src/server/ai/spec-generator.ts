import { compileSpecToFinQL } from '@shared/finql/compiler';
import { FinQLQuerySpecSchema, type FinQLQuerySpec } from '@shared/finql/spec';
import type { AiMode } from '@shared/types';
import { aiRouter } from './provider';

export async function generateFinqlSpecFromNaturalLanguage(
  prompt: string,
): Promise<{ spec: FinQLQuerySpec; compiledFinql: string; aiMode: AiMode }> {
  const result = await aiRouter.generateStructuredSpec<FinQLQuerySpec>(prompt, {
    type: 'object',
    properties: { kind: { type: 'string' } },
    required: ['kind'],
  });
  const spec = FinQLQuerySpecSchema.parse(result.data);
  const compiledFinql = compileSpecToFinQL(spec);
  return { spec, compiledFinql, aiMode: result.aiMode };
}
