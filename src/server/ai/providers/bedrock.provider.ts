import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { IAiProvider } from '../provider';

export class BedrockAiProvider implements IAiProvider {
  readonly providerName = 'bedrock' as const;
  private readonly client: BedrockRuntimeClient;

  constructor(
    region: string,
    private readonly modelId: string,
  ) {
    this.client = new BedrockRuntimeClient({ region });
  }

  async generateStructuredSpec<T>(prompt: string, schema: object): Promise<T> {
    const command = new ConverseCommand({
      modelId: this.modelId,
      messages: [
        {
          role: 'user',
          content: [
            {
              text: `Return ONLY valid JSON matching this schema: ${JSON.stringify(schema)}\n\nRequest: ${prompt}`,
            },
          ],
        },
      ],
      inferenceConfig: { maxTokens: 600, temperature: 0 },
    });
    const resp = await this.client.send(command, { abortSignal: AbortSignal.timeout(15_000) });
    const text = resp.output?.message?.content?.[0]?.text ?? '{}';
    const cleaned = text.replace(/```json|```/g, '').trim();
    return JSON.parse(cleaned) as T;
  }

  async analyzeImage<T>(
    imageBuffer: Buffer,
    mimeType: string,
    prompt: string,
    schema: object,
  ): Promise<T> {
    const format = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpeg';
    const command = new ConverseCommand({
      modelId: this.modelId,
      messages: [
        {
          role: 'user',
          content: [
            { image: { format, source: { bytes: imageBuffer } } },
            { text: `Return ONLY valid JSON matching schema ${JSON.stringify(schema)}. ${prompt}` },
          ],
        },
      ],
      inferenceConfig: { maxTokens: 600, temperature: 0 },
    });
    const resp = await this.client.send(command, { abortSignal: AbortSignal.timeout(15_000) });
    const text = resp.output?.message?.content?.[0]?.text ?? '{}';
    const cleaned = text.replace(/```json|```/g, '').trim();
    return JSON.parse(cleaned) as T;
  }

  async synthesizeText(prompt: string): Promise<string> {
    const command = new ConverseCommand({
      modelId: this.modelId,
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 600, temperature: 0.2 },
    });
    const resp = await this.client.send(command, { abortSignal: AbortSignal.timeout(15_000) });
    return resp.output?.message?.content?.[0]?.text?.trim() ?? '';
  }
}
