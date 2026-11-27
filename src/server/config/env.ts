import { z } from 'zod';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_DOMAIN: z.string().default('localhost:3000'),
  SQLITE_DB_PATH: z.string().default('./data/cleardesk.db'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  AI_PROVIDER: z.enum(['bedrock', 'gemini', 'fallback']).default('bedrock'),
  AWS_REGION: z.string().default('ap-southeast-1'),
  BEDROCK_REGION: z.string().default('us-east-1'),
  BEDROCK_MODEL_ID: z.string().default('apac.amazon.nova-lite-v1:0'),
  BEDROCK_PROXY_URL: z.string().optional(),
  BEDROCK_PROXY_SECRET: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL_ID: z.string().default('gemini-2.5-flash'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  return EnvSchema.parse(raw);
}
