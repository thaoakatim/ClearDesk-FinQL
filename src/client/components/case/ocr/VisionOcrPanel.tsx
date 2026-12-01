import { useEffect, useRef, useState } from 'react';
import type { RunDetailResponse, VisionOcrFields, VisionResult, VisionSampleId, VisionTarget } from '@shared/types';
import { samplesForTarget } from '@shared/vision-samples';
import { Loader2, ScanText, Send, Trash2 } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Lightbox } from '@client/components/common/Lightbox';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatBytes } from '@client/lib/format';
import { ImagePrepError, prepareImageForUpload, type PreparedImage } from '@client/lib/image-prep';
import { permissionLock, VISION_TARGET_LABELS, visionResultsFor } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';
import { ImageDropzone } from './ImageDropzone';
import { OcrConfirmForm } from './OcrConfirmForm';
import { SampleThumb } from './SampleThumb';
import { VisionHistoryList } from './VisionHistoryList';
import { VisionResultCard } from './VisionResultCard';

type Busy = { kind: 'sample'; sampleId: VisionSampleId } | { kind: 'upload' } | { kind: 'confirm' } | null;

interface VisionOcrPanelProps {
  detail: RunDetailResponse;
  target: VisionTarget;
  title: string;
  description?: string;
}

/** The run's copy wins unless the local one (just returned by analyze/confirm) is further along. */
function fresher(server: VisionResult | undefined, local: VisionResult | null): VisionResult | null {
  if (!server) return local;
  if (!local || local.taskId !== server.taskId) return server;
  if (local.status === 'CONFIRMED' && server.status !== 'CONFIRMED') return local;
  if (local.confirmedAt && server.confirmedAt && local.confirmedAt > server.confirmedAt) return local;
  return server;
}

/**
 * OCR block of one document type (O8): 1-click samples and uploads both call POST /vision for real,
 * the result is shown with its ocrMode, and a human confirms (or corrects) the fields before
 * anything reaches FinQL or the policy engine.
 */
export function VisionOcrPanel({ detail, target, title, description }: VisionOcrPanelProps) {
  const { actorRole, analyzeVision, confirmVision } = useWorkspace();
  const runId = detail.run.run_id;
  const samples = samplesForTarget(target);
  const lock = permissionLock(actorRole, 'UPLOAD_CONFIRM_OCR');

  const [busy, setBusyState] = useState<Busy>(null);
  // Synchronous guard: two clicks in the same frame must not send two AI requests.
  const busyRef = useRef<Busy>(null);
  const setBusy = (next: Busy) => {
    busyRef.current = next;
    setBusyState(next);
  };
  const [error, setError] = useState<ApiError | null>(null);
  const [pendingUpload, setPendingUpload] = useState<PreparedImage | null>(null);
  const pendingUploadRef = useRef<PreparedImage | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [localResults, setLocalResults] = useState<Record<string, VisionResult>>({});
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [uploadImages, setUploadImages] = useState<Record<string, string>>({});
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);

  // Every object URL created here is revoked when the panel goes away (run switch, unmount).
  const objectUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const serverResults = visionResultsFor(detail, target);
  const merged: VisionResult[] = serverResults.map((r) => fresher(r, localResults[r.taskId] ?? null) ?? r);
  for (const local of Object.values(localResults)) {
    if (local.target === target && !serverResults.some((r) => r.taskId === local.taskId)) merged.push(local);
  }
  merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const selected =
    merged.find((r) => r.taskId === selectedTaskId) ??
    [...merged].reverse().find((r) => r.status === 'PENDING_CONFIRMATION') ??
    merged[merged.length - 1] ??
    null;

  const rememberResult = (result: VisionResult) => {
    setLocalResults((prev) => ({ ...prev, [result.taskId]: result }));
    setSelectedTaskId(result.taskId);
  };

  const handleError = (err: unknown, context: string) => {
    const apiErr = toApiError(err);
    setError(apiErr);
    if (isTransportError(apiErr)) notifyApiError(apiErr, context);
  };

  const analyzeSample = async (sampleId: VisionSampleId) => {
    if (busyRef.current || lock) return;
    setBusy({ kind: 'sample', sampleId });
    setError(null);
    try {
      rememberResult(await analyzeVision(runId, { target, sampleId }));
    } catch (err) {
      handleError(err, 'Không đọc được ảnh mẫu');
    } finally {
      setBusy(null);
    }
  };

  /** Replaces the image waiting to be sent; `revoke` frees the previous preview (false once it was sent). */
  const replacePendingUpload = (next: PreparedImage | null, revoke: boolean) => {
    const previous = pendingUploadRef.current;
    if (previous && previous !== next && revoke) {
      URL.revokeObjectURL(previous.previewUrl);
      objectUrlsRef.current.delete(previous.previewUrl);
    }
    pendingUploadRef.current = next;
    setPendingUpload(next);
  };

  const handleFile = async (file: File) => {
    setPrepError(null);
    setPreparing(true);
    try {
      const prepared = await prepareImageForUpload(file);
      objectUrlsRef.current.add(prepared.previewUrl);
      replacePendingUpload(prepared, true);
    } catch (err) {
      if (err instanceof ImagePrepError) {
        setPrepError(err.message);
      } else {
        console.error('[OCR] Lỗi xử lý ảnh:', err);
        setPrepError('Không xử lý được ảnh này trên trình duyệt. Hãy thử ảnh khác.');
      }
    } finally {
      setPreparing(false);
    }
  };

  const analyzeUpload = async () => {
    if (busyRef.current || lock || !pendingUpload) return;
    const upload = pendingUpload;
    setBusy({ kind: 'upload' });
    setError(null);
    try {
      const result = await analyzeVision(runId, { target, imageBase64: upload.base64, mimeType: upload.mimeType });
      // The preview now belongs to the result (the server keeps only the SHA-256, never the bytes).
      setUploadImages((prev) => ({ ...prev, [result.taskId]: upload.previewUrl }));
      if (pendingUploadRef.current === upload) replacePendingUpload(null, false);
      rememberResult(result);
    } catch (err) {
      handleError(err, 'Không gửi được ảnh để OCR');
    } finally {
      setBusy(null);
    }
  };

  const handleConfirm = async (fields: VisionOcrFields) => {
    if (busyRef.current || lock || !selected) return;
    setBusy({ kind: 'confirm' });
    setError(null);
    try {
      const confirmed = await confirmVision(runId, selected.taskId, fields);
      rememberResult(confirmed);
      pushToast({
        tone: 'success',
        title: 'Đã xác nhận dữ liệu OCR',
        message: `${VISION_TARGET_LABELS[target]} đã được ghi nhận; FinQL / Policy sẽ dùng dữ liệu vừa xác nhận.`,
      });
    } catch (err) {
      handleError(err, 'Không xác nhận được dữ liệu OCR');
    } finally {
      setBusy(null);
    }
  };

  const formKey = selected
    ? `${selected.taskId}|${actorRole}|${JSON.stringify(selected.confirmedFields ?? selected.fields)}`
    : 'none';

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-3 text-xs">
      <div className="space-y-0.5">
        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
          <ScanText className="h-3.5 w-3.5 text-pink-400" />
          {title}
          <code className="font-mono text-[10px] font-normal text-slate-500">{target}</code>
        </div>
        {description && <p className="text-[11px] text-slate-400">{description}</p>}
      </div>

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-300">Ảnh mẫu 1-click (gọi OCR thật trên máy chủ)</div>
        <div className="flex flex-wrap gap-2">
          {samples.map((sample) => {
            const loading = busy?.kind === 'sample' && busy.sampleId === sample.id;
            return (
              <button
                key={sample.id}
                type="button"
                disabled={busy !== null || lock !== null}
                title={lock ?? undefined}
                onClick={() => void analyzeSample(sample.id)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-left text-slate-200 hover:border-pink-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? <Loader2 className="h-7 w-7 animate-spin p-1.5 text-pink-300" /> : <SampleThumb src={sample.publicPath} alt={sample.label} />}
                {sample.label}
              </button>
            );
          })}
        </div>
      </div>

      <ImageDropzone disabled={busy !== null || lock !== null} preparing={preparing} onFile={(file) => void handleFile(file)} />
      {prepError && (
        <div role="alert" className="rounded border border-rose-700/60 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
          {prepError}
        </div>
      )}

      {pendingUpload && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-700 bg-slate-950/60 p-2">
          <button
            type="button"
            aria-label="Xem ảnh sẽ gửi cỡ lớn"
            onClick={() => setLightbox({ src: pendingUpload.previewUrl, caption: 'Ảnh đã nén sẽ gửi đi' })}
            className="h-16 w-16 shrink-0 overflow-hidden rounded border border-slate-700"
          >
            <img src={pendingUpload.previewUrl} alt="Ảnh đã nén sẽ gửi đi" className="h-full w-full object-cover" />
          </button>
          <div className="min-w-0 flex-1 text-[11px] text-slate-300">
            <div>
              Đã nén: {pendingUpload.width}×{pendingUpload.height}px · {formatBytes(pendingUpload.bytes)} JPEG
            </div>
            <div className="text-slate-500">Ảnh gốc {formatBytes(pendingUpload.originalBytes)}</div>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={busy !== null || lock !== null}
              onClick={() => void analyzeUpload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-3 py-1.5 font-semibold text-white hover:bg-pink-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy?.kind === 'upload' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {busy?.kind === 'upload' ? 'Đang đọc ảnh…' : 'Gửi ảnh để OCR'}
            </button>
            <button
              type="button"
              aria-label="Bỏ ảnh đã chọn"
              disabled={busy?.kind === 'upload'}
              onClick={() => replacePendingUpload(null, true)}
              className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-rose-300 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {(busy?.kind === 'sample' || busy?.kind === 'upload') && (
        <div role="status" className="text-[11px] text-pink-200 animate-pulse">
          Đang đọc ảnh trên máy chủ… (AI có tối đa 15 giây, quá hạn sẽ tự chuyển chế độ dự phòng)
        </div>
      )}
      {lock && <div className="text-[11px] text-amber-200/90">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}

      {selected && (
        <>
          <VisionResultCard
            result={selected}
            uploadPreviewUrl={uploadImages[selected.taskId] ?? null}
            onOpenImage={(src, caption) => setLightbox({ src, caption })}
          />
          {selected.status === 'PENDING_CONFIRMATION' ? (
            <OcrConfirmForm
              key={formKey}
              result={selected}
              ticketSubjectRef={detail.ticket.subject_ref_id}
              lock={lock}
              submitting={busy?.kind === 'confirm'}
              onConfirm={(fields) => void handleConfirm(fields)}
            />
          ) : (
            // The server refuses to overwrite a confirmation (409 ERR_VISION_ALREADY_CONFIRMED).
            <div className="rounded border border-emerald-800/50 bg-emerald-950/20 px-2.5 py-1.5 text-[11px] text-emerald-100">
              Dữ liệu này đã được xác nhận và đang được FinQL / Policy sử dụng. Muốn sửa, hãy đọc lại ảnh (ảnh mẫu hoặc
              tải lên) để tạo một lần xác nhận mới — lần xác nhận mới nhất sẽ được dùng.
            </div>
          )}
        </>
      )}

      <VisionHistoryList results={merged} selectedTaskId={selected?.taskId ?? null} onSelect={setSelectedTaskId} />

      {lightbox && <Lightbox src={lightbox.src} alt={lightbox.caption} onClose={() => setLightbox(null)} />}
    </div>
  );
}
