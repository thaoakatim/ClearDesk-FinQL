import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { CloseRunOutcome } from '@shared/types';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Button, Modal } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { apiClient } from '@client/lib/api-client';
import { toApiError, type ApiError } from '@client/lib/api-error';
import { cx } from '@client/lib/cx';
import { pushToast } from '@client/lib/toast-store';

export interface CloseRunModalProps {
  open: boolean;
  runId: string | null;
  onClose: () => void;
  onCompleted: (runId: string) => void;
}

const TITLE_ID = 'close-run-modal-title';
const BODY_ID = 'close-run-modal-body';

const OUTCOMES: readonly { id: CloseRunOutcome; title: string; hint: string }[] = [
  {
    id: 'RESOLVED_NO_ISSUE',
    title: 'Không phát hiện vấn đề / Không cần tra soát nữa',
    hint: 'Ví dụ: cảnh báo nhầm, khách xác nhận giao dịch hợp lệ hoặc hồ sơ không cần xử lý thêm.',
  },
  {
    id: 'CANNOT_COMPLETE',
    title: 'Gặp lỗi / Không thể hoàn thành tra soát',
    hint: 'Đóng phiên làm việc hiện tại để lần sau mở lại sẽ bắt đầu phiên mới.',
  },
];

/**
 * Lets staff explicitly mark an open workflow session as completed/closed (no issue or unrecoverable error)
 * so the ticket leaves the active/draft queue and the next click starts a fresh session.
 */
export function CloseRunModal({ open, runId, onClose, onCompleted }: CloseRunModalProps) {
  const { persona } = useWorkspace();
  const [outcome, setOutcome] = useState<CloseRunOutcome>('RESOLVED_NO_ISSUE');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  if (!runId) return null;

  const handleConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.closeRun(runId, { outcome, note: note.trim() || undefined }, persona.id);
      pushToast({
        tone: 'success',
        title: 'Đã hoàn thành & đóng phiên làm việc',
        message: 'Ticket đã được đóng. Lần mở tiếp theo từ Trang chủ sẽ tạo phiên làm việc mới.',
      });
      onCompleted(runId);
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width={460} labelledBy={TITLE_ID} describedBy={BODY_ID} className="p-6">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-momo-pink-plus2">
          <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
          <h2 id={TITLE_ID} className="type-h2 text-ink">
            Đánh dấu hoàn thành &amp; đóng phiên
          </h2>
        </div>
        <p id={BODY_ID} className="type-caption text-ink-secondary">
          Kết thúc phiên làm việc hiện tại khi không có vấn đề phát sinh hoặc không thể tiếp tục tra soát.
        </p>
      </div>

      <div className="mt-4 space-y-2" role="radiogroup" aria-label="Lý do đóng phiên">
        {OUTCOMES.map((item) => {
          const active = outcome === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setOutcome(item.id)}
              className={cx(
                'transition-momo w-full rounded-tile border p-3 text-left',
                active
                  ? 'border-momo-pink-plus2 bg-momo-pink-minus2'
                  : 'border-line bg-surface hover:border-momo-pink-minus1',
              )}
            >
              <div className="text-[13px] font-semibold text-ink">{item.title}</div>
              <div className="type-caption mt-0.5 text-ink-muted">{item.hint}</div>
            </button>
          );
        })}
      </div>

      <div className="mt-3 space-y-1">
        <label htmlFor="close-run-note" className="type-caption font-medium text-ink-secondary">
          Ghi chú (tuỳ chọn)
        </label>
        <input
          id="close-run-note"
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          placeholder="Ví dụ: Đã kiểm tra và xác nhận không có dấu hiệu bất thường…"
          className="h-10 w-full rounded-squircle border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted focus:border-momo-pink-plus2 focus:outline-none focus:ring-3 focus:ring-momo-pink-minus2"
        />
      </div>

      {error && (
        <div className="mt-3">
          <ErrorNotice error={error} />
        </div>
      )}

      <div className="mt-5 flex gap-2.5">
        <Button variant="outline" onClick={onClose} disabled={busy} className="flex-1">
          Quay lại
        </Button>
        <Button
          variant="primary"
          loading={busy}
          onClick={() => void handleConfirm()}
          className="flex-1"
        >
          Xác nhận đóng phiên
        </Button>
      </div>
    </Modal>
  );
}
