import { useState } from 'react';
import type { RunDetailResponse, VisionSampleId } from '@shared/types';
import { VISION_SAMPLE_CATALOG } from '@shared/vision-samples';
import { Loader2, ScanText } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { SampleThumb } from '@client/components/case/ocr/SampleThumb';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Lightbox } from '@client/components/common/Lightbox';
import { Button, Card, Pill } from '@client/components/ui';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { cx } from '@client/lib/cx';
import { permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';

const SHORT_NOTICE_ID: VisionSampleId = 'notarized-estate-short-notice';
const FULL_NOTICE_ID: VisionSampleId = 'notarized-estate-sample';

function sampleInfo(id: VisionSampleId) {
  return VISION_SAMPLE_CATALOG.find((s) => s.id === id);
}

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  labelledBy: string;
  disabled?: boolean;
}

/** Accessible on/off switch (role="switch"). The knob is the white surface token, the track pink when on. */
function Switch({ checked, onChange, labelledBy, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-momo',
        'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
        checked ? 'bg-momo-pink-plus2' : 'bg-line-strong',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          'inline-block size-5 rounded-full bg-surface shadow-card transition-momo',
          checked ? 'translate-x-[22px]' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

/**
 * Notarized agreement sample picker for PB4 Phase 2. The `< 15 ngày (Điều 59)` switch only chooses which
 * registered sample to send (`notarized-estate-short-notice` or `notarized-estate-sample`); the server reads it
 * with the real OCR route and the policy engine decides, nothing is simulated in the browser.
 */
export function NotarySamplePicker({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, analyzeVision } = useWorkspace();
  const [shortNotice, setShortNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);

  const lock = permissionLock(actorRole, 'UPLOAD_CONFIRM_OCR');
  const sample = sampleInfo(shortNotice ? SHORT_NOTICE_ID : FULL_NOTICE_ID);
  if (!sample) return null;

  const handleAnalyze = async () => {
    if (busy || lock) return;
    setBusy(true);
    setError(null);
    try {
      await analyzeVision(detail.run.run_id, { target: 'PB4_NOTARIZED', sampleId: sample.id });
      pushToast({
        tone: 'info',
        title: 'Đã gửi mẫu cho OCR',
        message: 'Kiểm tra các trường OCR bên dưới rồi xác nhận để mở Pha 2.',
      });
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không đọc được ảnh mẫu');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div id="notary-switch-label" className="type-card-label text-ink">
            &lt; 15 ngày (Điều 59)
          </div>
          <p className="type-caption text-ink-muted">
            Bật để thử mẫu niêm yết chưa đủ 15 ngày và xem Policy chặn bằng ERR_LEGAL_NOTICE_UNDER_15D. Tắt để dùng
            mẫu hợp lệ (đủ 15 ngày, tổng tỷ lệ hưởng 100%).
          </p>
        </div>
        <Switch checked={shortNotice} onChange={setShortNotice} labelledBy="notary-switch-label" disabled={busy} />
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-tile border border-line bg-subtle p-3">
        <button
          type="button"
          aria-label={`Xem ảnh mẫu cỡ lớn: ${sample.label}`}
          onClick={() => setLightbox({ src: sample.publicPath, caption: sample.label })}
          className="rounded-lg focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <SampleThumb src={sample.publicPath} alt={sample.label} className="h-16 w-16" />
        </button>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-[13px] font-medium text-ink">{sample.label}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            <code className="font-mono text-[11px] text-ink-muted">{sample.id}</code>
            <Pill tone={shortNotice ? 'danger' : 'success'}>{shortNotice ? 'Dự kiến bị chặn' : 'Dự kiến đạt'}</Pill>
          </div>
        </div>
        <Button
          variant="secondary-brand"
          disabled={busy || lock !== null}
          title={lock ?? undefined}
          onClick={() => void handleAnalyze()}
          leftIcon={
            busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ScanText className="h-4 w-4" aria-hidden="true" />
            )
          }
        >
          {busy ? 'Đang đọc ảnh…' : 'Đọc mẫu này bằng OCR'}
        </Button>
      </div>

      {lock && <div className="type-caption text-warning-text">🔒 {lock}</div>}
      {error && <ErrorNotice error={error} />}
      {lightbox && <Lightbox src={lightbox.src} alt={lightbox.caption} onClose={() => setLightbox(null)} />}
    </Card>
  );
}
