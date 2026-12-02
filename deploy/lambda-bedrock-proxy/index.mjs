import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import crypto from 'node:crypto';

/**
 * ClearDesk FinQL — Bedrock Converse proxy (AWS Lambda Function URL, Node.js 22.x).
 *
 * The Function URL has AuthType NONE, so this handler is the only gate: a caller must know
 * PROXY_SECRET (header X-Proxy-Secret), and even then can only run ONE fixed model with bounded
 * input and output. A leaked secret therefore cannot be used to run other models, ask for huge
 * outputs or attach tools. Deploy notes: deploy/lambda-bedrock-proxy/README.md.
 */

const client = new BedrockRuntimeClient({
  region: process.env.BEDROCK_REGION || 'ap-southeast-1',
});

/** The only model this proxy will call. A `modelId` sent by the caller is ignored. */
export const ALLOWED_MODEL_ID = 'apac.amazon.nova-lite-v1:0';
export const MAX_TOKENS_CAP = 1500;
const DEFAULT_MAX_TOKENS = 600;
const MAX_MESSAGES = 4;
const MAX_BLOCKS_PER_MESSAGE = 6;
const MAX_IMAGES = 2;
const MAX_TEXT_CHARS = 30_000;
const MAX_SYSTEM_BLOCKS = 2;
/** The app sends images up to 3MB; allow a little headroom, never more than the 6MB Function URL payload. */
const MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;
const IMAGE_FORMATS = new Set(['png', 'jpeg', 'webp']);
const BASE64_BODY = /^[A-Za-z0-9+/]*={0,2}$/;

class BadRequest extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function json(statusCode, payload) {
  return { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) };
}

function verifySecret(provided, expected) {
  // Fail closed: with no PROXY_SECRET configured nobody is let in.
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Function URL headers arrive lower-cased, but a direct invoke or test may not. */
function readSecretHeader(headers) {
  if (!headers) return undefined;
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === 'x-proxy-secret') return value;
  }
  return undefined;
}

function parseBody(event) {
  let raw = event.body;
  if (raw === undefined || raw === null || raw === '') throw new BadRequest('EMPTY_BODY');
  if (typeof raw === 'string') {
    if (event.isBase64Encoded) raw = Buffer.from(raw, 'base64').toString('utf8');
    try {
      return JSON.parse(raw);
    } catch {
      throw new BadRequest('INVALID_JSON');
    }
  }
  if (typeof raw === 'object') return raw; // direct invoke with an object payload
  throw new BadRequest('INVALID_JSON');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateTextBlock(block) {
  if (typeof block.text !== 'string' || block.text.length === 0 || block.text.length > MAX_TEXT_CHARS) {
    throw new BadRequest('INVALID_TEXT_BLOCK');
  }
  return { text: block.text };
}

/** Image bytes come in as base64 (JSON cannot carry a Buffer) and are turned into a Buffer for Converse. */
function validateImageBlock(block) {
  const image = block.image;
  const base64 = image?.source?.bytesBase64;
  if (!isPlainObject(image) || !IMAGE_FORMATS.has(image.format) || typeof base64 !== 'string') {
    throw new BadRequest('INVALID_IMAGE_BLOCK');
  }
  // Check the size before decoding anything large.
  if (Math.floor((base64.length * 3) / 4) > MAX_IMAGE_BYTES) throw new BadRequest('IMAGE_TOO_LARGE');
  if (base64.length === 0 || base64.length % 4 !== 0 || !BASE64_BODY.test(base64)) {
    throw new BadRequest('INVALID_IMAGE_BLOCK');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_IMAGE_BYTES) throw new BadRequest('IMAGE_TOO_LARGE');
  return { image: { format: image.format, source: { bytes } } };
}

/**
 * Builds the Converse input from an untrusted body. Only whitelisted fields survive: `modelId` is
 * forced, `maxTokens` is clamped, `toolConfig` and every unknown field are dropped.
 */
export function buildConverseInput(body) {
  if (!isPlainObject(body)) throw new BadRequest('INVALID_BODY');

  const rawMessages = body.messages;
  if (!Array.isArray(rawMessages) || rawMessages.length === 0 || rawMessages.length > MAX_MESSAGES) {
    throw new BadRequest('INVALID_MESSAGES');
  }
  let images = 0;
  const messages = rawMessages.map((message) => {
    if (!isPlainObject(message) || (message.role !== 'user' && message.role !== 'assistant')) {
      throw new BadRequest('INVALID_MESSAGES');
    }
    if (!Array.isArray(message.content) || message.content.length === 0 || message.content.length > MAX_BLOCKS_PER_MESSAGE) {
      throw new BadRequest('INVALID_MESSAGES');
    }
    const content = message.content.map((block) => {
      if (!isPlainObject(block)) throw new BadRequest('INVALID_MESSAGES');
      if (block.image !== undefined) {
        if (++images > MAX_IMAGES) throw new BadRequest('TOO_MANY_IMAGES');
        return validateImageBlock(block);
      }
      return validateTextBlock(block);
    });
    return { role: message.role, content };
  });

  const input = { modelId: ALLOWED_MODEL_ID, messages };

  if (body.system !== undefined) {
    if (!Array.isArray(body.system) || body.system.length > MAX_SYSTEM_BLOCKS) throw new BadRequest('INVALID_SYSTEM');
    input.system = body.system.map((block) => {
      if (!isPlainObject(block)) throw new BadRequest('INVALID_SYSTEM');
      return validateTextBlock(block);
    });
  }

  const config = isPlainObject(body.inferenceConfig) ? body.inferenceConfig : {};
  const requested = Number.isFinite(config.maxTokens) ? Math.floor(config.maxTokens) : DEFAULT_MAX_TOKENS;
  const temperature = Number.isFinite(config.temperature) ? Math.min(1, Math.max(0, config.temperature)) : 0.1;
  input.inferenceConfig = { maxTokens: Math.min(MAX_TOKENS_CAP, Math.max(1, requested)), temperature };

  return input;
}

export const handler = async (event) => {
  if (!verifySecret(readSecretHeader(event?.headers), process.env.PROXY_SECRET)) {
    return json(401, { error: 'UNAUTHORIZED' });
  }

  let input;
  try {
    input = buildConverseInput(parseBody(event));
  } catch (err) {
    if (err instanceof BadRequest) return json(400, { error: 'BAD_REQUEST', code: err.code });
    console.error('Request handling failed:', err?.name ?? 'UnknownError');
    return json(500, { error: 'INTERNAL_ERROR' });
  }

  try {
    const response = await client.send(new ConverseCommand(input));
    return json(200, response);
  } catch (err) {
    // Log the error class and AWS status only: never the request (prompts and images may hold PII)
    // and never err.message back to the caller.
    const name = typeof err?.name === 'string' ? err.name.replace(/[^A-Za-z0-9_]/g, '').slice(0, 64) : 'UnknownError';
    console.error('Bedrock error:', name, err?.$metadata?.httpStatusCode ?? '');
    return json(502, { error: 'BEDROCK_ERROR', code: name || 'UnknownError' });
  }
};
