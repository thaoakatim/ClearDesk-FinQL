import type { AiMode } from '@shared/types';
import { loadEnv, type AppEnv } from '@server/config/env';
import { BedrockAiProvider } from './providers/bedrock.provider';
import { FallbackAiProvider } from './providers/fallback.provider';
import { GeminiAiProvider } from './providers/gemini.provider';

export interface AiCallOptions {
  /**
   * Epoch ms by which the whole call (every provider down the chain) must answer. A provider gets
   * only the time left; under MIN_PROVIDER_BUDGET_MS the router goes straight to the deterministic
   * fallback. Without it each provider keeps its own 15s limit.
   */
  deadlineAt?: number;
}

export interface SynthesizeOptions extends AiCallOptions {
  /**
   * System prompt blocks (see system-prompts.ts), sent as Bedrock `system` and Gemini
   * `systemInstruction`. At most 2 blocks (Lambda proxy limit). Static text only, never PII.
   */
  system?: readonly string[];
}

/** A model call with less time than this left would almost certainly time out: skip it. */
export const MIN_PROVIDER_BUDGET_MS = 2_000;

/** NL → FinQL spec of a route that answers synchronously (ticket creation, scenario inject). */
export const SPEC_AI_BUDGET_MS = 20_000;

/** One deadline for a whole request that makes several AI calls. */
export function aiDeadline(budgetMs: number): number {
  return Date.now() + budgetMs;
}

class AiDeadlineError extends Error {
  constructor() {
    super('AI_DEADLINE_EXCEEDED');
    this.name = 'AiDeadlineError';
  }
}

async function withinDeadline<T>(work: Promise<T>, remainingMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AiDeadlineError()), remainingMs);
  });
  // A provider call that loses the race keeps running until its own 15s limit; its result is ignored.
  work.catch(() => undefined);
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export interface IAiProvider {
  readonly providerName: AiMode;
  generateStructuredSpec<T>(prompt: string, schema: object): Promise<T>;
  analyzeImage<T>(imageBuffer: Buffer, mimeType: string, prompt: string, schema: object): Promise<T>;
  synthesizeText(prompt: string, options?: SynthesizeOptions): Promise<string>;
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
    // SDK errors (e.g. Gemini ApiError) carry the HTTP status: 429 / 5xx.
    const status: unknown = (err as { status?: unknown }).status;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
      return `${prefix}_HTTP_${status}`;
    }
    return `${prefix}_${err.name.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'ERROR'}`;
  }
  return `${prefix}_UNKNOWN_ERROR`;
}

/**
 * Model providers tried in order before the deterministic fallback (H13), from the environment:
 *   AI_PROVIDER=bedrock  → Bedrock (proxy URL + secret set), then Gemini (key set)
 *   AI_PROVIDER=gemini   → Gemini (key set)
 *   AI_PROVIDER=fallback → none
 * A provider without its configuration is left out, so the chain never fails on missing config.
 */
export function providersFromEnv(env: AppEnv): IAiProvider[] {
  const gemini = (): IAiProvider[] =>
    env.GEMINI_API_KEY ? [new GeminiAiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL_ID)] : [];
  switch (env.AI_PROVIDER) {
    case 'bedrock':
      return [
        ...(env.BEDROCK_PROXY_URL && env.BEDROCK_PROXY_SECRET
          ? [new BedrockAiProvider(env.BEDROCK_PROXY_URL, env.BEDROCK_PROXY_SECRET, env.BEDROCK_MODEL_ID)]
          : []),
        ...gemini(),
      ];
    case 'gemini':
      return gemini();
    case 'fallback':
      return [];
  }
}

export interface AiRouterOptions {
  /**
   * First provider (tests). Replaces the environment chain: without `secondary` the chain is
   * `primary → fallback`, exactly the behaviour before H13.
   */
  primary?: IAiProvider;
  /** Tried after `primary` fails and before the deterministic fallback. Only used with `primary`. */
  secondary?: IAiProvider;
  /** Environment the chain is built from when `primary` is not given (default: process.env). */
  env?: AppEnv;
  /** Receives one line per step down the chain; defaults to console.warn. */
  log?: (line: string) => void;
}

export class AiProviderRouter {
  /** Model providers in order; the deterministic fallback always answers after them. */
  private readonly providers: readonly IAiProvider[];
  private readonly fallback = new FallbackAiProvider();
  private readonly log: (line: string) => void;
  private lastAnswer: AiMode | null = null;

  constructor(options: AiRouterOptions = {}) {
    this.log = options.log ?? ((line) => console.warn(line));
    const chosen = options.primary ? [options.primary, options.secondary] : providersFromEnv(options.env ?? loadEnv());
    // The deterministic fallback is always the last step, so a 'fallback' entry adds nothing.
    this.providers = chosen.filter((p): p is IAiProvider => p !== undefined && p.providerName !== 'fallback');
  }

  /** Providers in the order they are tried, ending with 'fallback', e.g. ['bedrock', 'gemini', 'fallback']. */
  get providerChain(): AiMode[] {
    return [...this.providers.map((p) => p.providerName), 'fallback'];
  }

  /** First provider of the chain. */
  get activeProviderName(): AiMode {
    return this.providers[0]?.providerName ?? 'fallback';
  }

  /** True when at least one model provider (not only the deterministic fallback) is configured. */
  get isConfigured(): boolean {
    return this.providers.length > 0;
  }

  /** Provider that answered the most recent call since start; null before the first call. */
  get lastAnsweredBy(): AiMode | null {
    return this.lastAnswer;
  }

  /**
   * Tries each provider in turn, strictly one at a time: the next one starts only after the previous
   * one rejected (429/5xx/timeout/bad JSON). Each provider enforces its own 15s limit, so a call takes
   * at most ~15s per model provider before the deterministic fallback answers.
   */
  private async route<T>(
    operation: string,
    call: (provider: IAiProvider) => Promise<T>,
    deadlineAt?: number,
  ): Promise<AiCallResult<T>> {
    for (const [index, provider] of this.providers.entries()) {
      const remaining = deadlineAt === undefined ? Infinity : deadlineAt - Date.now();
      if (remaining < MIN_PROVIDER_BUDGET_MS) {
        this.log(`[AI] ${provider.providerName} -> fallback op=${operation} reason=DEADLINE_EXCEEDED`);
        break;
      }
      try {
        const work = call(provider);
        const data = Number.isFinite(remaining) ? await withinDeadline(work, remaining) : await work;
        return this.answered(provider.providerName, data);
      } catch (err) {
        const next = this.providers[index + 1]?.providerName ?? 'fallback';
        this.log(
          `[AI] ${provider.providerName} -> ${next} op=${operation} reason=${describeAiFailure(provider.providerName, err)}`,
        );
      }
    }
    return this.answered('fallback', await call(this.fallback));
  }

  private answered<T>(aiMode: AiMode, data: T): AiCallResult<T> {
    this.lastAnswer = aiMode;
    return { data, aiMode };
  }

  async generateStructuredSpec<T>(prompt: string, schema: object, options?: AiCallOptions): Promise<AiCallResult<T>> {
    return this.route('generateStructuredSpec', (p) => p.generateStructuredSpec<T>(prompt, schema), options?.deadlineAt);
  }

  async analyzeImage<T>(
    imageBuffer: Buffer,
    mimeType: string,
    prompt: string,
    schema: object,
    options?: AiCallOptions,
  ): Promise<AiCallResult<T>> {
    return this.route('analyzeImage', (p) => p.analyzeImage<T>(imageBuffer, mimeType, prompt, schema), options?.deadlineAt);
  }

  /** Every provider down the chain gets the same prompt and the same system blocks. */
  async synthesizeText(prompt: string, options?: SynthesizeOptions): Promise<AiCallResult<string>> {
    return this.route('synthesizeText', (p) => p.synthesizeText(prompt, options), options?.deadlineAt);
  }
}

export const aiRouter = new AiProviderRouter();
