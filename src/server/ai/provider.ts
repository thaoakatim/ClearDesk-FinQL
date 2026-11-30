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

export class AiProviderRouter {
  private readonly primary: IAiProvider;
  private readonly fallback = new FallbackAiProvider();

  constructor() {
    const env = loadEnv();
    const aiProvider = env.AI_PROVIDER;
    const aiProviderConfigured =
      (aiProvider === 'bedrock' &&
        Boolean(env.BEDROCK_PROXY_URL && env.BEDROCK_PROXY_SECRET)) ||
      (aiProvider === 'gemini' && Boolean(env.GEMINI_API_KEY));

    if (aiProvider === 'bedrock' && aiProviderConfigured && env.BEDROCK_PROXY_URL && env.BEDROCK_PROXY_SECRET) {
      this.primary = new BedrockAiProvider(
        env.BEDROCK_PROXY_URL,
        env.BEDROCK_PROXY_SECRET,
        env.BEDROCK_MODEL_ID,
      );
    } else if (aiProvider === 'gemini' && aiProviderConfigured && env.GEMINI_API_KEY) {
      this.primary = new GeminiAiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL_ID);
    } else {
      this.primary = this.fallback;
    }
  }

  get activeProviderName(): AiMode {
    return this.primary.providerName;
  }

  get isConfigured(): boolean {
    return this.primary.providerName !== 'fallback';
  }

  async generateStructuredSpec<T>(prompt: string, schema: object): Promise<AiCallResult<T>> {
    if (this.primary.providerName === 'fallback') {
      return { data: await this.fallback.generateStructuredSpec<T>(prompt, schema), aiMode: 'fallback' };
    }
    try {
      const data = await this.primary.generateStructuredSpec<T>(prompt, schema);
      return { data, aiMode: this.primary.providerName };
    } catch {
      return { data: await this.fallback.generateStructuredSpec<T>(prompt, schema), aiMode: 'fallback' };
    }
  }

  async analyzeImage<T>(
    imageBuffer: Buffer,
    mimeType: string,
    prompt: string,
    schema: object,
  ): Promise<AiCallResult<T>> {
    if (this.primary.providerName === 'fallback') {
      return {
        data: await this.fallback.analyzeImage<T>(imageBuffer, mimeType, prompt, schema),
        aiMode: 'fallback',
      };
    }
    try {
      const data = await this.primary.analyzeImage<T>(imageBuffer, mimeType, prompt, schema);
      return { data, aiMode: this.primary.providerName };
    } catch {
      return {
        data: await this.fallback.analyzeImage<T>(imageBuffer, mimeType, prompt, schema),
        aiMode: 'fallback',
      };
    }
  }

  async synthesizeText(prompt: string): Promise<AiCallResult<string>> {
    if (this.primary.providerName === 'fallback') {
      return { data: await this.fallback.synthesizeText(prompt), aiMode: 'fallback' };
    }
    try {
      const data = await this.primary.synthesizeText(prompt);
      return { data, aiMode: this.primary.providerName };
    } catch {
      return { data: await this.fallback.synthesizeText(prompt), aiMode: 'fallback' };
    }
  }
}

export const aiRouter = new AiProviderRouter();
