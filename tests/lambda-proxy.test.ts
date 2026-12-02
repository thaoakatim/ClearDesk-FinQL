import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildImageConverseRequest } from '@server/ai/providers/bedrock.provider';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// The SDK is mocked: these tests never reach AWS. `sent` records every Converse input.
const sdk = vi.hoisted(() => ({
  sent: [] as Array<Record<string, unknown>>,
  respond: async (_input: Record<string, unknown>): Promise<unknown> => ({
    output: { message: { content: [{ text: 'ok' }] } },
    stopReason: 'end_turn',
  }),
}));

vi.mock('@aws-sdk/client-bedrock-runtime', () => ({
  BedrockRuntimeClient: class {
    async send(command: { input: Record<string, unknown> }): Promise<unknown> {
      sdk.sent.push(command.input);
      return sdk.respond(command.input);
    }
  },
  ConverseCommand: class {
    constructor(readonly input: Record<string, unknown>) {}
  },
}));

import { ALLOWED_MODEL_ID, MAX_TOKENS_CAP, handler, type ProxyEvent } from '../deploy/lambda-bedrock-proxy/index.mjs';

const SECRET = 'test-proxy-secret-not-real';
const textRequest = (extra: Record<string, unknown> = {}) => ({
  messages: [{ role: 'user', content: [{ text: 'Tóm tắt giúp tôi' }] }],
  ...extra,
});

function call(body: unknown, headers: Record<string, string> = { 'x-proxy-secret': SECRET }, extra: Partial<ProxyEvent> = {}) {
  return handler({ headers, body: typeof body === 'string' ? body : JSON.stringify(body), ...extra });
}

const parse = (res: { body: string }) => JSON.parse(res.body) as Record<string, unknown>;
const lastSent = () => sdk.sent[sdk.sent.length - 1];

beforeEach(() => {
  process.env.PROXY_SECRET = SECRET;
  sdk.sent.length = 0;
  sdk.respond = async () => ({ output: { message: { content: [{ text: 'ok' }] } }, stopReason: 'end_turn' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  delete process.env.PROXY_SECRET;
  vi.restoreAllMocks();
});

describe('P3 — authentication (fail closed)', () => {
  it('a missing or wrong X-Proxy-Secret → 401 and Bedrock is never called', async () => {
    expect((await call(textRequest(), {})).statusCode).toBe(401);
    expect((await call(textRequest(), { 'x-proxy-secret': 'wrong' })).statusCode).toBe(401);
    expect((await call(textRequest(), { 'x-proxy-secret': `${SECRET}x` })).statusCode).toBe(401);
    expect((await handler({ body: JSON.stringify(textRequest()) })).statusCode).toBe(401);
    expect(sdk.sent).toHaveLength(0);
  });

  it('PROXY_SECRET not configured → 401 for everyone, even an empty or matching-looking header', async () => {
    delete process.env.PROXY_SECRET;
    expect((await call(textRequest(), { 'x-proxy-secret': '' })).statusCode).toBe(401);
    expect((await call(textRequest(), { 'x-proxy-secret': 'undefined' })).statusCode).toBe(401);
    expect(sdk.sent).toHaveLength(0);
  });

  it('accepts the header in any casing', async () => {
    expect((await call(textRequest(), { 'X-Proxy-Secret': SECRET })).statusCode).toBe(200);
    expect(sdk.sent).toHaveLength(1);
  });
});

describe('P3 — request hardening (a leaked secret cannot be abused)', () => {
  it('forces the Nova Lite model and ignores the caller modelId', async () => {
    const res = await call(textRequest({ modelId: 'anthropic.claude-3-opus-20240229-v1:0' }));
    expect(res.statusCode).toBe(200);
    expect(lastSent().modelId).toBe(ALLOWED_MODEL_ID);
    expect(ALLOWED_MODEL_ID).toBe('apac.amazon.nova-lite-v1:0');
  });

  it('clamps maxTokens to 1500 and temperature to 0..1; defaults when absent', async () => {
    await call(textRequest({ inferenceConfig: { maxTokens: 999_999, temperature: 7 } }));
    expect(lastSent().inferenceConfig).toEqual({ maxTokens: MAX_TOKENS_CAP, temperature: 1 });
    expect(MAX_TOKENS_CAP).toBe(1500);

    await call(textRequest({ inferenceConfig: { maxTokens: -5, temperature: -1 } }));
    expect(lastSent().inferenceConfig).toEqual({ maxTokens: 1, temperature: 0 });

    await call(textRequest({ inferenceConfig: { maxTokens: 600, temperature: 0 } }));
    expect(lastSent().inferenceConfig).toEqual({ maxTokens: 600, temperature: 0 });

    await call(textRequest());
    expect(lastSent().inferenceConfig).toEqual({ maxTokens: 600, temperature: 0.1 });
  });

  it('turns image bytesBase64 into a Buffer for Converse', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from('fake image bytes')]);
    const res = await call({
      messages: [
        {
          role: 'user',
          content: [
            { image: { format: 'png', source: { bytesBase64: png.toString('base64') } } },
            { text: 'Đọc ảnh' },
          ],
        },
      ],
    });
    expect(res.statusCode).toBe(200);
    const content = (lastSent().messages as Array<{ content: Array<Record<string, unknown>> }>)[0].content;
    const image = content[0].image as { format: string; source: { bytes: Buffer } };
    expect(image.format).toBe('png');
    expect(Buffer.isBuffer(image.source.bytes)).toBe(true);
    expect(image.source.bytes.equals(png)).toBe(true);
    expect(JSON.stringify(content[0])).not.toContain('bytesBase64');
  });

  it('drops toolConfig and every field it does not know', async () => {
    await call(textRequest({ toolConfig: { tools: [] }, guardrailConfig: { id: 'x' }, additionalModelRequestFields: { a: 1 } }));
    expect(Object.keys(lastSent()).sort()).toEqual(['inferenceConfig', 'messages', 'modelId']);
  });

  it('accepts exactly what the app sends for every registered sample image (no false 400 on Live)', async () => {
    const dir = path.resolve(__dirname, '../public/samples');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png'));
    expect(files).toHaveLength(5);
    for (const file of files) {
      const request = buildImageConverseRequest(
        'apac.amazon.nova-lite-v1:0',
        fs.readFileSync(path.join(dir, file)),
        'image/png',
        'Đọc các trường trên chứng từ.',
        { type: 'object' },
      );
      const res = await call(request);
      expect(res.statusCode, file).toBe(200);
    }
    expect(sdk.sent).toHaveLength(5);
  });

  it('keeps a bounded system prompt', async () => {
    await call(textRequest({ system: [{ text: 'Chỉ trả lời JSON.' }] }));
    expect(lastSent().system).toEqual([{ text: 'Chỉ trả lời JSON.' }]);
    expect((await call(textRequest({ system: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] }))).statusCode).toBe(400);
  });
});

describe('P3 — bad input is a 400 with a code, not a 502', () => {
  it('malformed JSON → 400 INVALID_JSON; empty body → 400 EMPTY_BODY', async () => {
    const bad = await call('{"messages": [');
    expect(bad.statusCode).toBe(400);
    expect(parse(bad)).toEqual({ error: 'BAD_REQUEST', code: 'INVALID_JSON' });
    const empty = await handler({ headers: { 'x-proxy-secret': SECRET } });
    expect(empty.statusCode).toBe(400);
    expect(parse(empty).code).toBe('EMPTY_BODY');
    expect(sdk.sent).toHaveLength(0);
  });

  it('decodes a base64-encoded body (isBase64Encoded)', async () => {
    const encoded = Buffer.from(JSON.stringify(textRequest())).toString('base64');
    const res = await handler({ headers: { 'x-proxy-secret': SECRET }, body: encoded, isBase64Encoded: true });
    expect(res.statusCode).toBe(200);
    expect(sdk.sent).toHaveLength(1);
  });

  it.each([
    ['not an object', 'null'],
    ['no messages', JSON.stringify({})],
    ['empty messages', JSON.stringify({ messages: [] })],
    ['too many messages', JSON.stringify({ messages: Array.from({ length: 5 }, () => ({ role: 'user', content: [{ text: 'x' }] })) })],
    ['unknown role', JSON.stringify({ messages: [{ role: 'system', content: [{ text: 'x' }] }] })],
    ['empty text', JSON.stringify({ messages: [{ role: 'user', content: [{ text: '' }] }] })],
    ['unknown block', JSON.stringify({ messages: [{ role: 'user', content: [{ video: {} }] }] })],
    [
      'unsupported image format',
      JSON.stringify({ messages: [{ role: 'user', content: [{ image: { format: 'gif', source: { bytesBase64: 'AAAA' } } }] }] }),
    ],
    [
      'invalid base64',
      JSON.stringify({ messages: [{ role: 'user', content: [{ image: { format: 'png', source: { bytesBase64: 'not base64!' } } }] }] }),
    ],
  ])('%s → 400 BAD_REQUEST and no Bedrock call', async (_name, raw) => {
    const res = await call(raw);
    expect(res.statusCode).toBe(400);
    expect(parse(res).error).toBe('BAD_REQUEST');
    expect(sdk.sent).toHaveLength(0);
  });

  it('an image over the size cap or more than 2 images → 400', async () => {
    const huge = Buffer.alloc(4 * 1024 * 1024, 1).toString('base64');
    const tooBig = await call({ messages: [{ role: 'user', content: [{ image: { format: 'png', source: { bytesBase64: huge } } }] }] });
    expect(tooBig.statusCode).toBe(400);
    expect(parse(tooBig).code).toBe('IMAGE_TOO_LARGE');

    const small = Buffer.from('tiny').toString('base64');
    const block = { image: { format: 'png', source: { bytesBase64: small } } };
    const many = await call({ messages: [{ role: 'user', content: [block, block, block] }] });
    expect(many.statusCode).toBe(400);
    expect(parse(many).code).toBe('TOO_MANY_IMAGES');
    expect(sdk.sent).toHaveLength(0);
  });
});

describe('P3 — Bedrock errors never leak details', () => {
  it('a Bedrock failure → 502 with only the error class; err.message and the request are not returned or logged', async () => {
    sdk.respond = async () => {
      throw Object.assign(new Error('prompt text CCCD 079203001234 leaked in message'), {
        name: 'ThrottlingException',
        $metadata: { httpStatusCode: 429 },
      });
    };
    const res = await call(textRequest());

    expect(res.statusCode).toBe(502);
    expect(parse(res)).toEqual({ error: 'BEDROCK_ERROR', code: 'ThrottlingException' });
    expect(res.body).not.toContain('079203001234');
    expect(res.body).not.toContain('leaked');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('079203001234');
  });

  it('a successful call returns the Converse response unchanged with 200', async () => {
    const res = await call(textRequest());
    expect(res.statusCode).toBe(200);
    expect(parse(res)).toEqual({ output: { message: { content: [{ text: 'ok' }] } }, stopReason: 'end_turn' });
  });
});
