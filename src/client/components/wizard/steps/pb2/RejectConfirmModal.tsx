import { useState } from 'react';
import { Button, Modal } from '@client/components/ui';

interface RejectConfirmModalProps {
  open: boolean;
  submitting: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

const TITLE_ID = 'pb2-reject-title';
const BODY_ID = 'pb2-reject-body';

/** Confirmation modal before closing a reconciliation case without ledger writes. */
export function RejectConfirmModal({ open, submitting, onClose, onConfirm }: RejectConfirmModalProps) {
  const [reason, setReason] = useState('');

  return (
    <Modal
      open={open}
      onClose={submitting ? () => undefined : onClose}
      closeOnBackdropClick={!submitting}
      width={440}
      labelledBy={TITLE_ID}
      describedBy={BODY_ID}
      className="p-6"
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <h2 id={TITLE_ID} className="text-lg font-bold leading-snug text-ink-black">
            Từ chối &amp; đóng hồ sơ?
          </h2>
          <p id={BODY_ID} className="text-sm leading-normal text-ink-secondary">
            Từ chối sẽ đóng hồ sơ đối soát này và không thực hiện bút toán tài chính nào. Bạn vẫn có thể xem lại nhật ký sau.
          </p>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-ink-secondary">Lý do từ chối (tùy chọn)</span>
          <textarea
            rows={3}
            value={reason}
            disabled={submitting}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ví dụ: chờ thêm chứng từ từ ngân hàng hoặc khách hàng rút yêu cầu…"
            className="w-full rounded-[10px] border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-disabled focus:border-momo-pink-plus2 focus:outline-none focus:ring-3 focus:ring-momo-pink-minus2"
          />
        </label>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" disabled={submitting} onClick={onClose}>
            Quay lại
          </Button>
          <Button
            variant="danger"
            loading={submitting}
            onClick={() => onConfirm(reason.trim())}
          >
            Xác nhận từ chối
          </Button>
        </div>
      </div>
    </Modal>
  );
}
