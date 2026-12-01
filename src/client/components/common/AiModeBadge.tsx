import type { AiMode } from '@shared/types';

const AI_MODE_BADGES: Record<AiMode, { text: string; className: string }> = {
  bedrock: { text: 'AI: Bedrock Nova Lite', className: 'border-cyan-700/60 bg-cyan-950/40 text-cyan-300' },
  gemini: { text: 'AI: Gemini', className: 'border-sky-700/60 bg-sky-950/40 text-sky-300' },
  fallback: { text: 'Fallback xác định (không dùng AI)', className: 'border-amber-700/60 bg-amber-950/40 text-amber-300' },
};

export function AiModeBadge({ mode }: { mode: AiMode }) {
  const badge = AI_MODE_BADGES[mode] ?? AI_MODE_BADGES.fallback;
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}>{badge.text}</span>;
}
