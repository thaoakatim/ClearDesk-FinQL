export interface SmokeResult {
  name: string;
  ok: boolean;
  ms: number;
  detail: string;
}

export function runSmoke(baseUrl: string, options?: { rateLimit?: boolean }): Promise<SmokeResult[]>;
