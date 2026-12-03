import type { VisionResult } from '@shared/types';
import { personaDisplayName } from '@shared/personas';
import { InteractiveCard } from '@client/components/ui';
import { formatBytes, formatTime } from '@client/lib/format';
import { OcrModeBadge, sampleLabel, VisionStatusPill } from './VisionResultCard';

interface VisionHistoryListProps {
  results: VisionResult[];
  selectedTaskId: string | null;
  onSelect: (taskId: string) => void;
}

/** Earlier OCR attempts of this run for one document type (newest first). */
export function VisionHistoryList({ results, selectedTaskId, onSelect }: VisionHistoryListProps) {
  if (results.length === 0) return null;
  const newestFirst = [...results].reverse();

  return (
    <div className="space-y-1.5 text-xs">
      <div className="text-[13px] font-semibold text-ink">Các lần đọc OCR trước ({results.length})</div>
      {newestFirst.map((result) => {
        const selected = result.taskId === selectedTaskId;
        return (
          <InteractiveCard
            key={result.taskId}
            padding="sm"
            selected={selected}
            onClick={() => onSelect(result.taskId)}
            className="rounded-tile"
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono tabular-nums text-ink-muted">{formatTime(result.createdAt)}</span>
                <span className="text-ink">
                  {sampleLabel(result.sampleId) ?? `Ảnh tải lên · ${formatBytes(result.imageBytes)}`}
                </span>
                <OcrModeBadge mode={result.ocrMode} />
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <VisionStatusPill status={result.status} />
                {result.confirmedBy && <span className="text-ink-muted">bởi {personaDisplayName(result.confirmedBy)}</span>}
              </span>
            </span>
          </InteractiveCard>
        );
      })}
    </div>
  );
}
