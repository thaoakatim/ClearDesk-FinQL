import { XCircle } from 'lucide-react';
import { Button, Modal } from '@client/components/ui';

const TITLE_ID = 'pb2-reject-title';
const BODY_ID = 'pb2-reject-body';

export interface RejectConfirmModalProps {
  open: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirms the Từ chối decision. Keeping the run is the safe default: it has initial focus and Escape. */
export function RejectConfirmModal({ open, busy, onConfirm, onCancel }: RejectConfirmModalProps) {
  return (
    <Modal open={open} onClose={onCancel} width={400} labelledBy={TITLE_ID} describedBy={BODY_ID} className="p-6">
      <div className="flex flex-col items-center text-center">
        <div
          aria-hidden="true"
          className="flex size-12 items-center justify-center rounded-xl border border-danger-border bg-danger-bg"
        >
          <XCircle className="size-6 text-danger-solid" />
        </div>
        <h2 id={TITLE_ID} className="mt-4 text-lg font-bold leading-snug text-ink">
          Từ chối hồ sơ đối soát này?
        </h2>
        <p id={BODY_ID} className="mt-2 text-sm leading-normal text-ink-secondary">
          Run sẽ kết thúc và Saga không chạy: không có bút toán nào được ghi vào Core và không gửi cảnh báo cho Chủ quán.
        </p>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-[10px]">
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="transition-momo h-11 rounded-xl border border-danger-border bg-danger-bg px-3 text-sm font-semibold text-danger-text hover:bg-[#FEE4E2] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Từ chối hồ sơ
        </button>
        <Button variant="primary" size="lg" data-autofocus onClick={onCancel} disabled={busy}>
          Giữ lại hồ sơ
        </Button>
      </div>
    </Modal>
  );
}
