import { GoogleGenAI } from '@google/genai';
import type { IAiProvider } from '../provider';

export class GeminiAiProvider implements IAiProvider {
  readonly providerName = 'gemini' as const;
  private readonly ai: GoogleGenAI;

  constructor(
    apiKey: string,
    private readonly modelId: string,
  ) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  async generateStructuredSpec<T>(prompt: string, schema: object): Promise<T> {
    const resp = await Promise.race([
      this.ai.models.generateContent({
        model: this.modelId,
        contents: `Return ONLY valid JSON matching schema ${JSON.stringify(schema)}.\nRequest: ${prompt}`,
        config: { responseMimeType: 'application/json' },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), 15_000)),
    ]);
    return JSON.parse(resp.text ?? '{}') as T;
  }

  async analyzeImage<T>(
    imageBuffer: Buffer,
    mimeType: string,
    prompt: string,
    schema: object,
  ): Promise<T> {
    const resp = await Promise.race([
      this.ai.models.generateContent({
        model: this.modelId,
        contents: [
          {
            inlineData: {
              data: imageBuffer.toString('base64'),
              mimeType,
            },
          },
          `Return ONLY valid JSON matching schema ${JSON.stringify(schema)}. ${prompt}`,
        ],
        config: { responseMimeType: 'application/json' },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), 15_000)),
    ]);
    return JSON.parse(resp.text ?? '{}') as T;
  }

  async synthesizeText(prompt: string): Promise<string> {
    const resp = await Promise.race([
      this.ai.models.generateContent({
        model: this.modelId,
        contents: prompt,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), 15_000)),
    ]);
    return (resp.text ?? '').trim();
  }
}
