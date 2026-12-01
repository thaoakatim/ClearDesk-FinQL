import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import crypto from 'node:crypto';

const client = new BedrockRuntimeClient({
  region: process.env.BEDROCK_REGION || 'ap-southeast-1',
});

function verifySecret(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Chuyển đổi ảnh base64 từ JSON sang Buffer cho Bedrock Vision (Playbook 2 & 4)
function hydrateMessages(messages = []) {
  return messages.map((msg) => ({
    ...msg,
    content: (msg.content || []).map((block) => {
      if (block.image?.source?.bytesBase64) {
        return {
          image: {
            format: block.image.format,
            source: { bytes: Buffer.from(block.image.source.bytesBase64, 'base64') },
          },
        };
      }
      return block;
    }),
  }));
}

export const handler = async (event) => {
  const secret = event.headers?.['x-proxy-secret'] || event.headers?.['X-Proxy-Secret'];
  if (!verifySecret(secret, process.env.PROXY_SECRET)) {
    return { statusCode: 401, body: JSON.stringify({ error: 'UNAUTHORIZED' }) };
  }

  try {
    const body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    const command = new ConverseCommand({
      modelId: body.modelId || 'apac.amazon.nova-lite-v1:0',
      messages: hydrateMessages(body.messages),
      system: body.system,
      inferenceConfig: body.inferenceConfig || { maxTokens: 1500, temperature: 0.1 },
      toolConfig: body.toolConfig,
    });

    const response = await client.send(command);
    return {
      statusCode: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(response),
    };
  } catch (err) {
    console.error('Bedrock error:', err);
    return {
      statusCode: 502,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ error: 'BEDROCK_ERROR', message: err.message }),
    };
  }
};