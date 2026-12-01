import type { VisionOcrFields, VisionResult } from '@shared/types';
import { personaDisplayName } from '@shared/personas';
import { VISION_SAMPLE_CATALOG } from '@shared/vision-samples';
import { TriangleAlert, ZoomIn } from 'lucide-react';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { formatBytes, formatDateTime, formatVnd } from '@client/lib/format';
import { OCR_MODE_LABELS, VISION_TARGET_LABELS } from '@client/lib/run-rules';

const OCR_MODE_STYLES: Record<VisionResult['ocrMode'], string> = {
  SAMPLE_CANNED: 'border-slate-600 bg-slate-800 text-slate-200',
  MODEL: 'border-cyan-700/60 bg-cyan-950/40 text-cyan-300',
  MANUAL_ENTRY: 'border-amber-700/60 bg-amber-950/40 text-amber-300',
};

export function OcrModeBadge({ mode }: { mode: VisionResult['ocrMode'] }) {
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${OCR_MODE_STYLES[mode]}`}>{OCR_MODE_LABELS[mode]}</span>;
}

export function VisionStatusPill({ status }: { status: VisionResult['status'] }) {
  return status === 'CONFIRMED' ? (
    <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">Đã xác nhận</span>
  ) : (
    <span className="rounded bg-amber-950 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">Chờ xác nhận</span>
  );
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
    <div className="space-y-1">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-[11px]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-sans text-slate-500">{label}</dt>
            <dd className="text-slate-100 break-all">{value}</dd>
          </div>
        ))}
      </dl>
      {fields.target === 'PB4_NOTARIZED' && (
        <div className="rounded border border-slate-800">
          {fields.heirs.length === 0 && <div className="px-2 py-1 text-[11px] text-slate-500">(Chưa đọc được người thừa kế)</div>}
          {fields.heirs.map((heir, i) => (
            <div
              key={`${i}:${heir.fullName}`}
              className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-slate-800 px-2 py-1 font-mono text-[11px] last:border-b-0"
            >
              <span className="font-sans text-slate-100">{shown(heir.fullName)}</span>
              <span className="text-slate-300">{shown(heir.nationalId)}</span>
              <span className="text-amber-300">{heir.sharePercent}%</span>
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
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-slate-100">Kết quả OCR · {VISION_TARGET_LABELS[result.target]}</div>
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
            className="group relative h-24 w-24 shrink-0 overflow-hidden rounded border border-slate-700 bg-slate-950"
            aria-label="Xem ảnh cỡ lớn"
          >
            <img src={imageSrc} alt={label} className="h-full w-full object-contain" />
            <span className="absolute inset-0 hidden items-center justify-center bg-black/50 group-hover:flex">
              <ZoomIn className="h-5 w-5 text-white" />
            </span>
          </button>
        ) : (
          <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded border border-dashed border-slate-700 p-1 text-center text-[10px] text-slate-500">
            Máy chủ không lưu ảnh (chỉ SHA-256)
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[11px] text-slate-400">
            {label} · {formatDateTime(result.createdAt)} · <span className="font-mono">{result.taskId}</span>
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">OCR đọc được</div>
          <FieldRows fields={result.fields} />
          {result.confirmedFields && (
            <>
              <div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-400">
                Dữ liệu nhân viên đã xác nhận
              </div>
              <FieldRows fields={result.confirmedFields} />
            </>
          )}
        </div>
      </div>

      {score !== null && (
        <div className={`text-[11px] ${score >= 70 ? 'text-rose-300' : 'text-slate-300'}`}>
          Điểm bất thường hình ảnh: <span className="font-mono font-semibold">{score}/100</span>
          <span className="text-slate-500"> — tín hiệu phụ; kết luận Fake Bill luôn dựa trên Sổ cái.</span>
        </div>
      )}
      {result.notes && <div className="text-[11px] italic text-slate-400">Ghi chú OCR: {result.notes}</div>}

      {result.sampleCheck && !result.sampleCheck.matchesGroundTruth && (
        <div className="flex items-start gap-1.5 rounded border border-amber-700/60 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-100">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            Mô hình AI đọc khác dữ liệu chuẩn của ảnh mẫu
            {result.sampleCheck.mismatchedFields.length > 0 && ` ở: ${result.sampleCheck.mismatchedFields.join(', ')}`}. Hãy đối
            chiếu kỹ với ảnh trước khi xác nhận.
          </span>
        </div>
      )}
      {result.amountMismatch === true && (
        <div className="rounded border border-amber-700/60 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-100">
          AMOUNT_MISMATCH: số tiền trên bill khác số tiền ghi trên Sổ cái.
        </div>
      )}

      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
        {result.confirmedBy && (
          <span>
            Xác nhận bởi <span className="text-slate-300">{personaDisplayName(result.confirmedBy)}</span> lúc{' '}
            {formatDateTime(result.confirmedAt)}
          </span>
        )}
        {result.followUpTaskId && (
          <span>
            Task tiếp theo: <span className="font-mono text-slate-300">{result.followUpTaskId}</span>
          </span>
        )}
        <span className="font-mono">sha256 {result.imageSha256.slice(0, 12)}…</span>
      </div>
    </div>
  );
}
