import type { AiMode } from '@shared/types';
import { Pill } from '@client/components/ui';
import { aiModeInfo } from '@client/lib/copy/status-labels';

/**
 * Who wrote a text: "Nova Lite", "Gemini", or "Soạn theo mẫu" when no AI was used (lib/copy/status-labels.ts).
 * The tooltip says it in a sentence.
 */
export function AiModeBadge({ mode }: { mode: AiMode }) {
  const info = aiModeInfo(mode);
  return (
    <Pill tone={info.tone} title={info.explanation}>
      {info.label}
    </Pill>
  );
}
