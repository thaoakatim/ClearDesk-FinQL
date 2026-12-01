import { z } from 'zod';

// Zero static AWS keys: Bedrock is reached only through the Lambda proxy (URL + shared secret).
const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_DOMAIN: z.string().default('localhost:3000'),
  SQLITE_DB_PATH: z.string().default('./data/cleardesk.db'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  AI_PROVIDER: z.enum(['bedrock', 'gemini', 'fallback']).default('bedrock'),
  AWS_REGION: z.string().default('ap-southeast-1'),
  BEDROCK_MODEL_ID: z.string().default('apac.amazon.nova-lite-v1:0'),
  BEDROCK_PROXY_URL: z.string().optional(),
  BEDROCK_PROXY_SECRET: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL_ID: z.string().default('gemini-2.5-flash'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  return EnvSchema.parse(raw);
}

/**
 * Startup warnings for an AI provider that is selected but not usable. The app still runs (the
 * provider chain skips it: Bedrock → Gemini → deterministic fallback) and /api/health reports the
 * chain. Variable names only: secret values are never printed.
 */
export function aiConfigWarnings(env: AppEnv): string[] {
  if (env.AI_PROVIDER === 'bedrock') {
    const missing = (['BEDROCK_PROXY_URL', 'BEDROCK_PROXY_SECRET'] as const).filter((name) => !env[name]);
    if (missing.length > 0) {
      const consequence = env.GEMINI_API_KEY
        ? 'AI calls go to Gemini first, then the deterministic fallback (aiProviderChain in /api/health).'
        : 'all AI calls use the deterministic fallback (aiProviderConfigured=false in /api/health).';
      const verb = missing.length > 1 ? 'are' : 'is';
      return [`AI_PROVIDER=bedrock but ${missing.join(' and ')} ${verb} not set: ${consequence}`];
    }
  }
  if (env.AI_PROVIDER === 'gemini' && !env.GEMINI_API_KEY) {
    return [
      'AI_PROVIDER=gemini but GEMINI_API_KEY is not set: all AI calls use the deterministic fallback ' +
        '(aiProviderConfigured=false in /api/health).',
    ];
  }
  return [];
}
