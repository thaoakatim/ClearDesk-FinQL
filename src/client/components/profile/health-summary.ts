import type { AiMode, HealthResponse } from '@shared/types';
// Relative on purpose: tests load this module under tsconfig.server.json, which has no `@client/*` path.
import type { StatusTone } from '../../lib/copy/status-labels';
import { AI_LABELS } from '../../lib/copy/terms';

/**
 * System health of the Tôi tab in plain Vietnamese: the three readings of `GET /api/health` as short sentences
 * ("Cơ sở dữ liệu: kết nối tốt"). Pure: no React, no DOM.
 */

export type HealthChecks = HealthResponse['checks'];

export type HealthItemId = 'database' | 'worker' | 'ai';

export interface HealthItem {
  id: HealthItemId;
  /** What is being checked, for example `Cơ sở dữ liệu`. */
  label: string;
  /** The reading, for example `Kết nối tốt`. */
  value: string;
  tone: StatusTone;
  /** One sentence for a tooltip: what the reading means for the staff member. */
  detail: string;
}

const PROVIDER_NAMES: Readonly<Record<AiMode, string>> = {
  bedrock: AI_LABELS.bedrock,
  gemini: AI_LABELS.gemini,
  fallback: AI_LABELS.fallback,
};

/** Name of an AI provider on screen. `bedrock` is Nova Lite; an unknown provider counts as the backup. */
export function aiProviderName(mode: string): string {
  return Object.hasOwn(PROVIDER_NAMES, mode) ? PROVIDER_NAMES[mode as AiMode] : AI_LABELS.fallback;
}

/** "Nova Lite → Gemini → AI dự phòng": the order in which the system tries the AI providers. */
export function describeAiChain(checks: HealthChecks): string {
  const chain = checks.aiProviderChain && checks.aiProviderChain.length > 0 ? checks.aiProviderChain : [checks.aiProvider];
  return chain.map(aiProviderName).join(' → ');
}

/** How long ago the background process last answered, in words. */
export function describeHeartbeatAge(ageMs: number): string {
  if (!Number.isFinite(ageMs) || ageMs < 1500) return 'vừa phản hồi';
  return `phản hồi lần cuối cách đây ${Math.round(ageMs / 1000)} giây`;
}

export function describeHealth(checks: HealthChecks): HealthItem[] {
  const databaseOk = checks.database === 'connected';
  const workerOk = checks.backgroundWorker === 'running';
  const answeredBy = checks.aiLastAnsweredBy ?? null;

  const ai: HealthItem =
    answeredBy === null
      ? {
          id: 'ai',
          label: 'AI trả lời gần nhất',
          value: 'Chưa có câu trả lời nào',
          tone: 'neutral',
          detail: `Hệ thống chưa nhận yêu cầu AI nào. Thứ tự dùng: ${describeAiChain(checks)}.`,
        }
      : {
          id: 'ai',
          label: 'AI trả lời gần nhất',
          value: aiProviderName(answeredBy),
          tone: answeredBy === 'fallback' ? 'warning' : 'success',
          detail:
            answeredBy === 'fallback'
              ? `Lần gần nhất AI dự phòng trả lời, vì các AI trước đó chưa dùng được. Thứ tự dùng: ${describeAiChain(checks)}.`
              : `Thứ tự dùng: ${describeAiChain(checks)}.`,
        };

  return [
    {
      id: 'database',
      label: 'Cơ sở dữ liệu',
      value: databaseOk ? 'Kết nối tốt' : 'Mất kết nối',
      tone: databaseOk ? 'success' : 'danger',
      detail: databaseOk
        ? 'Hệ thống đọc và ghi dữ liệu bình thường.'
        : 'Hệ thống không đọc được dữ liệu. Báo bộ phận kỹ thuật.',
    },
    {
      id: 'worker',
      label: 'Tiến trình nền',
      value: workerOk ? 'Đang chạy bình thường' : 'Ngừng phản hồi',
      tone: workerOk ? 'success' : 'danger',
      detail: workerOk
        ? `Tiến trình xử lý việc chạy nền ${describeHeartbeatAge(checks.workerHeartbeatAgeMs)}.`
        : 'Các việc chạy nền (như tra cứu và thực hiện các bước) có thể bị chậm. Báo bộ phận kỹ thuật nếu kéo dài.',
    },
    ai,
  ];
}
