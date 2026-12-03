import type { IAiProvider, SynthesizeOptions } from '../provider';

/** Same limit as MAX_SYSTEM_BLOCKS in deploy/lambda-bedrock-proxy/index.mjs. */
export const MAX_BEDROCK_SYSTEM_BLOCKS = 2;

/** Converse `system` field from the options; undefined when there is no non-empty block. */
export function toBedrockSystem(options?: SynthesizeOptions): Array<{ text: string }> | undefined {
  const blocks = (options?.system ?? []).filter((text) => text.trim() !== '');
  if (blocks.length === 0) return undefined;
  if (blocks.length > MAX_BEDROCK_SYSTEM_BLOCKS) throw new Error('BEDROCK_TOO_MANY_SYSTEM_BLOCKS');
  return blocks.map((text) => ({ text }));
}

interface BedrockConverseProxyResponse {
  output?: {
    message?: {
      content?: Array<{ text?: string }>;
    };
  };
}

export interface BedrockProxyRequest {
  modelId: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: Array<
      | { text: string }
      | {
          image: {
            format: 'png' | 'jpeg' | 'webp';
            source: { bytesBase64: string };
          };
        }
    >;
  }>;
  system?: Array<{ text: string }>;
  inferenceConfig?: {
    maxTokens?: number;
    temperature?: number;
  };
  toolConfig?: Record<string, unknown>;
}

/**
 * Converse request for one image + instruction. Exported so scripts/verify-bedrock.mjs sends exactly
 * what the app sends.
 */
export function buildImageConverseRequest(
  modelId: string,
  imageBuffer: Buffer,
  mimeType: string,
  prompt: string,
  schema: object,
): BedrockProxyRequest {
  const format = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpeg';
  return {
    modelId,
    messages: [
      {
        role: 'user',
        content: [
          {
            image: {
              format,
              source: { bytesBase64: imageBuffer.toString('base64') },
            },
          },
          { text: `Return ONLY valid JSON matching schema ${JSON.stringify(schema)}. ${prompt}` },
        ],
      },
    ],
    inferenceConfig: { maxTokens: 600, temperature: 0 },
  };
}

/** Model text → JSON value, tolerating a ```json fence. Throws SyntaxError for anything else. */
export function parseModelJson<T>(text: string): T {
  const cleaned = (text || '{}').replace(/```json|```/g, '').trim();
  return JSON.parse(cleaned) as T;
}

export class BedrockAiProvider implements IAiProvider {
  readonly providerName = 'bedrock' as const;
  private readonly modelId: string;

  constructor(
    private readonly proxyUrl: string,
    private readonly proxySecret: string,
    modelId: string = process.env.BEDROCK_MODEL_ID || 'apac.amazon.nova-lite-v1:0',
  ) {
    this.modelId = modelId || 'apac.amazon.nova-lite-v1:0';
  }

  private async invokeConverse(payload: BedrockProxyRequest): Promise<string> {
    const response = await fetch(this.proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Proxy-Secret': this.proxySecret,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`BEDROCK_PROXY_HTTP_${response.status}`);
    }

    const data = (await response.json()) as BedrockConverseProxyResponse;
    return data.output?.message?.content?.[0]?.text ?? '';
  }

  async generateStructuredSpec<T>(prompt: string, schema: object): Promise<T> {
    const text = await this.invokeConverse({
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
    const cleaned = (text || '{}').replace(/```json|```/g, '').trim();
    return JSON.parse(cleaned) as T;
  }

  async analyzeImage<T>(
    imageBuffer: Buffer,
    mimeType: string,
    prompt: string,
    schema: object,
  ): Promise<T> {
    const text = await this.invokeConverse(buildImageConverseRequest(this.modelId, imageBuffer, mimeType, prompt, schema));
    return parseModelJson<T>(text);
  }

  async synthesizeText(prompt: string, options?: SynthesizeOptions): Promise<string> {
    const system = toBedrockSystem(options);
    const text = await this.invokeConverse({
      modelId: this.modelId,
      ...(system ? { system } : {}),
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 600, temperature: 0.2 },
    });
    return text.trim();
  }
}
