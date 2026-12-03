import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { RunDetailResponse, VisionOcrFields, VisionResult, VisionSampleId, VisionTarget } from '@shared/types';
import { samplesForTarget } from '@shared/vision-samples';
import { Loader2, ScanText, Send, Trash2, ZoomIn } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Button, Card, InteractiveCard } from '@client/components/ui';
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
import { sampleLabel, samplePath, VisionResultCard } from './VisionResultCard';

type Busy = { kind: 'sample'; sampleId: VisionSampleId } | { kind: 'upload' } | { kind: 'confirm' } | null;

interface VisionOcrPanelProps {
  detail: RunDetailResponse;
  target: VisionTarget;
  title: string;
  description?: string;
  layout?: 'card' | 'split';
  extraRight?: ReactNode;
  renderConfirmForm?: (props: {
    result: VisionResult;
    lock: string | null;
    submitting: boolean;
    onConfirm: (fields: VisionOcrFields) => void;
  }) => ReactNode;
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
export function VisionOcrPanel({
  detail,
  target,
  title,
  description,
  layout = 'card',
  extraRight,
  renderConfirmForm,
}: VisionOcrPanelProps) {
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
        message: `${VISION_TARGET_LABELS[target]} đã được ghi nhận để dùng cho bước đối chiếu tiếp theo.`,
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

  const headerBlock = (
    <div className="space-y-0.5">
      <div className="type-card-label flex flex-wrap items-center gap-2 text-ink">
        <ScanText className="h-4 w-4 text-momo-pink-plus2" />
        {title}
      </div>
      {description && <p className="type-caption text-ink-muted">{description}</p>}
    </div>
  );

  const samplesBlock = (
    <div className="space-y-2">
      <div className="type-caption font-medium text-ink-secondary">Ảnh mẫu 1 chạm</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {samples.map((sample) => {
          const loading = busy?.kind === 'sample' && busy.sampleId === sample.id;
          return (
            <InteractiveCard
              key={sample.id}
              padding="sm"
              disabled={busy !== null || lock !== null}
              title={lock ?? undefined}
              onClick={() => void analyzeSample(sample.id)}
            >
              <span className="flex items-center gap-2.5 text-[13px] font-medium text-ink">
                {loading ? (
                  <Loader2 className="h-10 w-10 shrink-0 animate-spin p-2.5 text-momo-pink-plus2" />
                ) : (
                  <SampleThumb src={sample.publicPath} alt={sample.label} />
                )}
                {sample.label}
              </span>
            </InteractiveCard>
          );
        })}
      </div>
    </div>
  );

  const uploadBlock = (
    <>
      <ImageDropzone disabled={busy !== null || lock !== null} preparing={preparing} onFile={(file) => void handleFile(file)} />
      {prepError && (
        <div
          role="alert"
          className="rounded-[10px] border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-text"
        >
          {prepError}
        </div>
      )}

      {pendingUpload && (
        <div className="flex flex-wrap items-center gap-3 rounded-tile border border-line bg-subtle p-3">
          <button
            type="button"
            aria-label="Xem ảnh sẽ gửi cỡ lớn"
            onClick={() => setLightbox({ src: pendingUpload.previewUrl, caption: 'Ảnh đã nén sẽ gửi đi' })}
            className="h-16 w-16 shrink-0 overflow-hidden rounded-[10px] border border-line-strong bg-surface"
          >
            <img src={pendingUpload.previewUrl} alt="Ảnh đã nén sẽ gửi đi" className="h-full w-full object-cover" />
          </button>
          <div className="type-caption min-w-0 flex-1 text-ink-secondary">
            <div className="tabular-nums">
              Đã nén: {pendingUpload.width}×{pendingUpload.height}px · {formatBytes(pendingUpload.bytes)} JPEG
            </div>
            <div className="text-ink-muted tabular-nums">Ảnh gốc {formatBytes(pendingUpload.originalBytes)}</div>
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary-brand"
              disabled={busy !== null || lock !== null}
              onClick={() => void analyzeUpload()}
              leftIcon={
                busy?.kind === 'upload' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />
              }
            >
              {busy?.kind === 'upload' ? 'Đang đọc ảnh…' : 'Quét OCR'}
            </Button>
            <Button
              variant="outline"
              aria-label="Bỏ ảnh đã chọn"
              disabled={busy?.kind === 'upload'}
              onClick={() => replacePendingUpload(null, true)}
              className="px-2.5 hover:border-danger-border hover:bg-danger-bg hover:text-danger-text"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {(busy?.kind === 'sample' || busy?.kind === 'upload') && (
        <div role="status" className="type-caption animate-pulse text-momo-pink-plus2">
          Đang đọc ảnh… (tối đa 15 giây, quá hạn sẽ tự chuyển chế độ dự phòng)
        </div>
      )}
      {lock && <div className="type-caption text-warning-text">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
    </>
  );

  const resultBlock = selected ? (
    <>
      <VisionResultCard
        result={selected}
        uploadPreviewUrl={uploadImages[selected.taskId] ?? null}
        onOpenImage={(src, caption) => setLightbox({ src, caption })}
      />
      {selected.status === 'PENDING_CONFIRMATION' ? (
        renderConfirmForm ? (
          renderConfirmForm({
            result: selected,
            lock,
            submitting: busy?.kind === 'confirm',
            onConfirm: (fields) => void handleConfirm(fields),
          })
        ) : (
          <OcrConfirmForm
            key={formKey}
            result={selected}
            ticketSubjectRef={detail.ticket.subject_ref_id}
            lock={lock}
            submitting={busy?.kind === 'confirm'}
            onConfirm={(fields) => void handleConfirm(fields)}
          />
        )
      ) : (
        <div className="rounded-[10px] border border-success-border bg-success-bg px-3 py-2 text-xs text-success-text">
          Dữ liệu này đã được xác nhận cho bước tiếp theo. Muốn sửa, hãy đọc lại ảnh mới để tạo một lần xác nhận mới.
        </div>
      )}
    </>
  ) : null;

  if (layout === 'split') {
    const activePreviewSrc = pendingUpload?.previewUrl ?? (selected ? (samplePath(selected.sampleId) ?? uploadImages[selected.taskId] ?? null) : null);
    const activePreviewCaption = pendingUpload
      ? 'Ảnh tải lên chờ quét'
      : selected
        ? (sampleLabel(selected.sampleId) ?? `Ảnh tải lên · ${formatBytes(selected.imageBytes)}`)
        : '';

    return (
      <>
        <StepGrid cols="6:4">
          <StepPane>
            <Card className="space-y-3 text-sm">
              {headerBlock}
              {activePreviewSrc && (
                <button
                  type="button"
                  onClick={() => setLightbox({ src: activePreviewSrc, caption: activePreviewCaption })}
                  className="group relative flex h-44 w-full items-center justify-center overflow-hidden rounded-tile border border-line bg-subtle"
                  aria-label="Phóng to ảnh chứng từ"
                >
                  <img src={activePreviewSrc} alt={activePreviewCaption} className="h-full w-full object-contain" />
                  <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full border border-line bg-surface/90 px-2.5 py-1 text-[11px] font-medium text-ink shadow-xs">
                    <ZoomIn className="h-3.5 w-3.5 text-momo-pink-plus2" />
                    Phóng to
                  </span>
                </button>
              )}
              {samplesBlock}
              {uploadBlock}
            </Card>
          </StepPane>

          <StepPane className="space-y-3 pb-12">
            {resultBlock ?? (
              <Card className="text-xs text-ink-muted">
                Chọn ảnh mẫu hoặc tải ảnh lên ở bên trái để đọc mã giao dịch và số tiền trước khi xác nhận.
              </Card>
            )}
            <VisionHistoryList results={merged} selectedTaskId={selected?.taskId ?? null} onSelect={setSelectedTaskId} />
            {extraRight}
          </StepPane>
        </StepGrid>
        {lightbox && <Lightbox src={lightbox.src} alt={lightbox.caption} onClose={() => setLightbox(null)} />}
      </>
    );
  }

  return (
    <Card className="space-y-4 text-sm">
      {headerBlock}
      {samplesBlock}
      {uploadBlock}
      {resultBlock}
      <VisionHistoryList results={merged} selectedTaskId={selected?.taskId ?? null} onSelect={setSelectedTaskId} />
      {lightbox && <Lightbox src={lightbox.src} alt={lightbox.caption} onClose={() => setLightbox(null)} />}
    </Card>
  );
}
