import type { VisionResult } from '@shared/types';
import { personaDisplayName } from '@shared/personas';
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
    <div className="space-y-1 text-[11px]">
      <div className="font-semibold text-slate-300">Các lần OCR của run ({results.length})</div>
      {newestFirst.map((result) => {
        const selected = result.taskId === selectedTaskId;
        return (
          <button
            key={result.taskId}
            type="button"
            onClick={() => onSelect(result.taskId)}
            aria-pressed={selected}
            className={`flex w-full flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left transition ${
              selected ? 'border-cyan-600 bg-cyan-950/20' : 'border-slate-800 bg-slate-950/50 hover:border-slate-600'
            }`}
          >
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-slate-400">{formatTime(result.createdAt)}</span>
              <span className="text-slate-200">{sampleLabel(result.sampleId) ?? `Ảnh tải lên · ${formatBytes(result.imageBytes)}`}</span>
              <OcrModeBadge mode={result.ocrMode} />
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              <VisionStatusPill status={result.status} />
              {result.confirmedBy && <span className="text-slate-400">bởi {personaDisplayName(result.confirmedBy)}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
