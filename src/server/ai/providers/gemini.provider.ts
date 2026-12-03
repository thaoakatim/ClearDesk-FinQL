import { GoogleGenAI, type GenerateContentParameters } from '@google/genai';
import type { IAiProvider, SynthesizeOptions } from '../provider';

/** Hard per-call limit (AGENTS.md §3.D); the router then moves on to the next provider. */
const GEMINI_TIMEOUT_MS = 15_000;

export class GeminiAiProvider implements IAiProvider {
  readonly providerName = 'gemini' as const;
  private readonly ai: GoogleGenAI;

  constructor(
    apiKey: string,
    private readonly modelId: string,
  ) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  /**
   * One generateContent call with the 15s limit. The timer is always cleared once the call settles,
   * and on timeout the request is aborted so it does not keep running next to the next provider.
   */
  private async generate(
    contents: GenerateContentParameters['contents'],
    json: boolean,
    extra: { systemInstruction?: string; temperature?: number } = {},
  ): Promise<string | undefined> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('GEMINI_TIMEOUT'));
        controller.abort();
      }, GEMINI_TIMEOUT_MS);
    });
    try {
      const resp = await Promise.race([
        this.ai.models.generateContent({
          model: this.modelId,
          contents,
          config: {
            abortSignal: controller.signal,
            ...(json ? { responseMimeType: 'application/json' } : {}),
            ...(extra.systemInstruction ? { systemInstruction: extra.systemInstruction } : {}),
            ...(extra.temperature !== undefined ? { temperature: extra.temperature } : {}),
          },
        }),
        timeout,
      ]);
      return resp.text;
    } finally {
      clearTimeout(timer);
    }
  }

  async generateStructuredSpec<T>(prompt: string, schema: object): Promise<T> {
    const text = await this.generate(
      `Return ONLY valid JSON matching schema ${JSON.stringify(schema)}.\nRequest: ${prompt}`,
      true,
    );
    return JSON.parse(text ?? '{}') as T;
  }

  async analyzeImage<T>(
    imageBuffer: Buffer,
    mimeType: string,
    prompt: string,
    schema: object,
  ): Promise<T> {
    const text = await this.generate(
      [
        {
          inlineData: {
            data: imageBuffer.toString('base64'),
            mimeType,
          },
        },
        `Return ONLY valid JSON matching schema ${JSON.stringify(schema)}. ${prompt}`,
      ],
      true,
    );
    return JSON.parse(text ?? '{}') as T;
  }

  /**
   * System blocks go to `config.systemInstruction`, never into `contents`. Same temperature as Bedrock
   * (0.2). No maxOutputTokens: on gemini-2.5-flash the thinking tokens count against it, so a low
   * limit can leave the answer empty. A safety-blocked answer has no text and becomes ''.
   */
  async synthesizeText(prompt: string, options?: SynthesizeOptions): Promise<string> {
    const blocks = (options?.system ?? []).filter((text) => text.trim() !== '');
    const systemInstruction = blocks.length > 0 ? blocks.join('\n\n') : undefined;
    return ((await this.generate(prompt, false, { systemInstruction, temperature: 0.2 })) ?? '').trim();
  }
}
