import type { AiMode } from '@shared/types';
import { loadEnv } from '@server/config/env';
import { BedrockAiProvider } from './providers/bedrock.provider';
import { FallbackAiProvider } from './providers/fallback.provider';
import { GeminiAiProvider } from './providers/gemini.provider';

export interface IAiProvider {
  readonly providerName: AiMode;
  generateStructuredSpec<T>(prompt: string, schema: object): Promise<T>;
  analyzeImage<T>(imageBuffer: Buffer, mimeType: string, prompt: string, schema: object): Promise<T>;
  synthesizeText(prompt: string): Promise<string>;
}

export interface AiCallResult<T> {
  data: T;
  aiMode: AiMode;
}

/**
 * Machine-readable reason for a fallback, built from the error type/code only. Never the prompt and
 * never a free-text message (a JSON parse error quotes the model's answer, which may echo data).
 */
export function describeAiFailure(provider: AiMode, err: unknown): string {
  const prefix = provider.toUpperCase();
  if (err instanceof Error) {
    if (/^[A-Z][A-Z0-9_]{2,80}$/.test(err.message)) return err.message; // BEDROCK_PROXY_HTTP_502, GEMINI_TIMEOUT
    if (err.name === 'TimeoutError' || err.name === 'AbortError') return `${prefix}_TIMEOUT`;
    if (err instanceof SyntaxError) return `${prefix}_INVALID_JSON`;
    if (err instanceof TypeError && /fetch failed|network/i.test(err.message)) return `${prefix}_NETWORK_ERROR`;
    return `${prefix}_${err.name.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'ERROR'}`;
  }
  return `${prefix}_UNKNOWN_ERROR`;
}

export interface AiRouterOptions {
  /** Overrides the provider chosen from the environment (tests). */
  primary?: IAiProvider;
  /** Receives one line per fallback; defaults to console.warn. */
  log?: (line: string) => void;
}

export class AiProviderRouter {
  private readonly primary: IAiProvider;
  private readonly fallback = new FallbackAiProvider();
  private readonly log: (line: string) => void;

  constructor(options: AiRouterOptions = {}) {
    this.log = options.log ?? ((line) => console.warn(line));
    this.primary = options.primary ?? this.providerFromEnv();
  }

  private providerFromEnv(): IAiProvider {
    const env = loadEnv();
    if (env.AI_PROVIDER === 'bedrock' && env.BEDROCK_PROXY_URL && env.BEDROCK_PROXY_SECRET) {
      return new BedrockAiProvider(env.BEDROCK_PROXY_URL, env.BEDROCK_PROXY_SECRET, env.BEDROCK_MODEL_ID);
    }
    if (env.AI_PROVIDER === 'gemini' && env.GEMINI_API_KEY) {
      return new GeminiAiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL_ID);
    }
    return this.fallback;
  }

  get activeProviderName(): AiMode {
    return this.primary.providerName;
  }

  get isConfigured(): boolean {
    return this.primary.providerName !== 'fallback';
  }

  /** Primary first; on any failure (429/5xx/timeout/bad JSON) the deterministic fallback answers. */
  private async route<T>(operation: string, call: (provider: IAiProvider) => Promise<T>): Promise<AiCallResult<T>> {
    if (this.primary.providerName === 'fallback') {
      return { data: await call(this.fallback), aiMode: 'fallback' };
    }
    try {
      return { data: await call(this.primary), aiMode: this.primary.providerName };
    } catch (err) {
      this.log(
        `[AI] ${this.primary.providerName} -> fallback op=${operation} reason=${describeAiFailure(this.primary.providerName, err)}`,
      );
      return { data: await call(this.fallback), aiMode: 'fallback' };
    }
  }

  async generateStructuredSpec<T>(prompt: string, schema: object): Promise<AiCallResult<T>> {
    return this.route('generateStructuredSpec', (p) => p.generateStructuredSpec<T>(prompt, schema));
  }

  async analyzeImage<T>(
    imageBuffer: Buffer,
    mimeType: string,
    prompt: string,
    schema: object,
  ): Promise<AiCallResult<T>> {
    return this.route('analyzeImage', (p) => p.analyzeImage<T>(imageBuffer, mimeType, prompt, schema));
  }

  async synthesizeText(prompt: string): Promise<AiCallResult<string>> {
    return this.route('synthesizeText', (p) => p.synthesizeText(prompt));
  }
}

export const aiRouter = new AiProviderRouter();
