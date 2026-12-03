import { XCircle } from 'lucide-react';
import { Button, Modal } from '@client/components/ui';

export interface RejectConfirmModalProps {
  open: boolean;
  /** The reject request is in flight: both buttons are blocked. */
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const TITLE_ID = 'pb1-reject-title';
const BODY_ID = 'pb1-reject-body';

/** Confirmation before posting `REJECTED`. Keeping the case (Hủy) has initial focus and Escape. */
export function RejectConfirmModal({ open, busy, onConfirm, onCancel }: RejectConfirmModalProps) {
  return (
    <Modal
      open={open}
      onClose={busy ? () => undefined : onCancel}
      closeOnBackdropClick={!busy}
      width={400}
      labelledBy={TITLE_ID}
      describedBy={BODY_ID}
      className="p-6"
    >
      <div className="flex flex-col items-center text-center">
        <div
          aria-hidden="true"
          className="flex size-12 items-center justify-center rounded-xl border border-danger-border bg-danger-bg"
        >
          <XCircle className="size-6 text-danger-solid" />
        </div>
        <h2 id={TITLE_ID} className="mt-4 text-lg font-bold leading-snug text-ink-black">
          Từ chối hồ sơ này?
        </h2>
        <p id={BODY_ID} className="mt-2 text-sm leading-normal text-ink-secondary">
          Ticket sẽ dừng xử lý và hệ thống sẽ không thực hiện hợp nhất hai ví. Quyết định này được ghi vào Audit log và không thể hoàn tác.
        </p>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-[10px]">
        <Button variant="outline" size="lg" data-autofocus disabled={busy} onClick={onCancel}>
          Giữ hồ sơ
        </Button>
        <Button variant="danger" size="lg" loading={busy} onClick={onConfirm}>
          Từ chối hồ sơ
        </Button>
      </div>
    </Modal>
  );
}
