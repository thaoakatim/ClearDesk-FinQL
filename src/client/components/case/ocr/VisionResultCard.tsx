import type { VisionOcrFields, VisionResult } from '@shared/types';
import { personaDisplayName } from '@shared/personas';
import { VISION_SAMPLE_CATALOG } from '@shared/vision-samples';
import { TriangleAlert, ZoomIn } from 'lucide-react';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { Card, Pill, type PillTone } from '@client/components/ui';
import { formatBytes, formatDateTime, formatVnd } from '@client/lib/format';
import { OCR_MODE_LABELS, VISION_TARGET_LABELS } from '@client/lib/run-rules';

const OCR_MODE_TONES: Record<VisionResult['ocrMode'], PillTone> = {
  SAMPLE_CANNED: 'neutral',
  MODEL: 'info',
  MANUAL_ENTRY: 'warning',
};

export function OcrModeBadge({ mode }: { mode: VisionResult['ocrMode'] }) {
  return <Pill tone={OCR_MODE_TONES[mode]}>{OCR_MODE_LABELS[mode]}</Pill>;
}

export function VisionStatusPill({ status }: { status: VisionResult['status'] }) {
  return status === 'CONFIRMED' ? <Pill tone="success">Đã xác nhận</Pill> : <Pill tone="warning">Chờ xác nhận</Pill>;
}

export function sampleLabel(sampleId: VisionResult['sampleId']): string | null {
  if (!sampleId) return null;
  return VISION_SAMPLE_CATALOG.find((s) => s.id === sampleId)?.label ?? sampleId;
}

export function samplePath(sampleId: VisionResult['sampleId']): string | null {
  if (!sampleId) return null;
  return VISION_SAMPLE_CATALOG.find((s) => s.id === sampleId)?.publicPath ?? `/samples/${sampleId}.png`;
}

function shown(value: string): string {
  return value.trim() === '' ? '(trống)' : value;
}

function FieldRows({ fields }: { fields: VisionOcrFields }) {
  const rows: Array<[string, string]> = [];
  switch (fields.target) {
    case 'PB2_BILL':
      rows.push(['Mã giao dịch', shown(fields.txnId)], ['Số tiền trên bill', formatVnd(fields.claimedAmountVnd)]);
      break;
    case 'PB4_DEATH_CERT':
      rows.push(['Mã hồ sơ', shown(fields.subjectRef)], ['Ngày mất', shown(fields.deathDate)]);
      break;
    case 'PB4_NOTARIZED':
      rows.push(
        ['Mã hồ sơ', shown(fields.subjectRef)],
        ['Bắt đầu niêm yết', shown(fields.noticeStartDate)],
        ['Ngày công chứng', shown(fields.notarizedDate)],
      );
      break;
  }
  return (
    <div className="space-y-1.5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-sans text-ink-muted">{label}</dt>
            <dd className="break-all text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {fields.target === 'PB4_NOTARIZED' && (
        <div className="overflow-hidden rounded-[10px] border border-line">
          {fields.heirs.length === 0 && <div className="px-2.5 py-1.5 text-xs text-ink-muted">(Chưa đọc được người thừa kế)</div>}
          {fields.heirs.map((heir, i) => (
            <div
              key={`${i}:${heir.fullName}`}
              className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-line px-2.5 py-1.5 font-mono text-xs tabular-nums last:border-b-0"
            >
              <span className="font-sans text-ink">{shown(heir.fullName)}</span>
              <span className="text-ink-secondary">{shown(heir.nationalId)}</span>
              <span className="text-warning-text">{heir.sharePercent}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface VisionResultCardProps {
  result: VisionResult;
  /** Local preview of an image uploaded from this browser (the server never stores image bytes). */
  uploadPreviewUrl: string | null;
  onOpenImage: (src: string, caption: string) => void;
}

/** One OCR attempt (O8): what was read, how (ocrMode), anomaly signal, sample check and status. */
export function VisionResultCard({ result, uploadPreviewUrl, onOpenImage }: VisionResultCardProps) {
  const imageSrc = samplePath(result.sampleId) ?? uploadPreviewUrl;
  const label = sampleLabel(result.sampleId) ?? `Ảnh tải lên · ${formatBytes(result.imageBytes)}`;
  const score = result.visualAnomalyScore;

  return (
    <Card padding="sm" className="space-y-3 text-sm md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label font-semibold text-ink">Kết quả OCR · {VISION_TARGET_LABELS[result.target]}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <OcrModeBadge mode={result.ocrMode} />
          <AiModeBadge mode={result.aiMode} />
          <VisionStatusPill status={result.status} />
        </div>
      </div>

      <div className="flex gap-3">
        {imageSrc ? (
          <button
            type="button"
            onClick={() => onOpenImage(imageSrc, label)}
            className="group relative h-24 w-24 shrink-0 overflow-hidden rounded-[10px] border border-line bg-subtle"
            aria-label="Xem ảnh cỡ lớn"
          >
            <img src={imageSrc} alt={label} className="h-full w-full object-contain" />
            <span className="absolute inset-0 hidden items-center justify-center bg-surface/80 group-hover:flex">
              <ZoomIn className="h-5 w-5 text-momo-pink-plus2" />
            </span>
          </button>
        ) : (
          <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-line-strong p-1 text-center text-[10px] text-ink-muted">
            Máy chủ không lưu ảnh (chỉ SHA-256)
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="type-caption text-ink-muted">
            {label} · {formatDateTime(result.createdAt)} · <span className="font-mono">{result.taskId}</span>
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">OCR đọc được</div>
          <FieldRows fields={result.fields} />
          {result.confirmedFields && (
            <>
              <div className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-success-text">
                Dữ liệu nhân viên đã xác nhận
              </div>
              <FieldRows fields={result.confirmedFields} />
            </>
          )}
        </div>
      </div>

      {score !== null && (
        <div className={`type-caption ${score >= 70 ? 'text-danger-text' : 'text-ink-secondary'}`}>
          Điểm bất thường hình ảnh: <span className="font-mono font-semibold tabular-nums">{score}/100</span>
          <span className="text-ink-muted"> — tín hiệu phụ; kết luận Fake Bill luôn dựa trên Sổ cái.</span>
        </div>
      )}
      {result.notes && <div className="type-caption italic text-ink-muted">Ghi chú OCR: {result.notes}</div>}

      {result.sampleCheck && !result.sampleCheck.matchesGroundTruth && (
        <div className="flex items-start gap-1.5 rounded-[10px] border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-text">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-solid" />
          <span>
            Mô hình AI đọc khác dữ liệu chuẩn của ảnh mẫu
            {result.sampleCheck.mismatchedFields.length > 0 && ` ở: ${result.sampleCheck.mismatchedFields.join(', ')}`}. Hãy đối
            chiếu kỹ với ảnh trước khi xác nhận.
          </span>
        </div>
      )}
      {result.amountMismatch === true && (
        <div className="rounded-[10px] border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-text">
          <span className="font-mono">AMOUNT_MISMATCH</span>: số tiền trên bill khác số tiền ghi trên Sổ cái.
        </div>
      )}

      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-muted">
        {result.confirmedBy && (
          <span>
            Xác nhận bởi <span className="text-ink-secondary">{personaDisplayName(result.confirmedBy)}</span> lúc{' '}
            {formatDateTime(result.confirmedAt)}
          </span>
        )}
        {result.followUpTaskId && (
          <span>
            Task tiếp theo: <span className="font-mono text-ink-secondary">{result.followUpTaskId}</span>
          </span>
        )}
        <span className="font-mono">sha256 {result.imageSha256.slice(0, 12)}…</span>
      </div>
    </Card>
  );
}
