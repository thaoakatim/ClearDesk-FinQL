/** Types for tests only (tests/lambda-proxy.test.ts). Deploy `index.mjs` alone; this file is not needed in Lambda. */
export interface ProxyEvent {
  headers?: Record<string, string | undefined>;
  body?: string | Record<string, unknown> | null;
  isBase64Encoded?: boolean;
}

export interface ProxyResult {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

export const ALLOWED_MODEL_ID: string;
export const MAX_TOKENS_CAP: number;
export function buildConverseInput(body: unknown): Record<string, unknown>;
export function handler(event: ProxyEvent): Promise<ProxyResult>;
