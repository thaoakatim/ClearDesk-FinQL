import { AlertTriangle } from 'lucide-react';
import { Modal } from '@client/components/ui';

export interface UnsavedExitModalProps {
  open: boolean;
  /** Pending, unconfirmed work to list under the body (from `useUnsavedReasons()`). */
  reasons?: readonly string[];
  /** "Hủy phiên làm việc" / "Thoát không lưu": cancel the active session or drop unsaved work. */
  onConfirm: () => void;
  /** "Lưu bản nháp & Thoát": keep at most 1 draft for this workflow in Tasks and Ticket gần đây. */
  onSaveDraft?: () => void;
  /** "Ở lại tiếp tục", Escape and backdrop click. */
  onCancel: () => void;
  busy?: boolean;
}

const TITLE_ID = 'unsaved-exit-title';
const BODY_ID = 'unsaved-exit-body';

/**
 * docs/ui-design-system.md §6.1: 400px (max 92vw), radius 20, padding 24, squircle warning icon,
 * two equal buttons. Staying is the safe default: it has initial focus and Escape triggers it.
 */
export function UnsavedExitModal({ open, reasons = [], onConfirm, onSaveDraft, onCancel, busy = false }: UnsavedExitModalProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      width={onSaveDraft ? 440 : 400}
      labelledBy={TITLE_ID}
      describedBy={BODY_ID}
      className="p-6"
    >
      <div className="flex flex-col items-center text-center">
        <div
          aria-hidden="true"
          className="flex size-12 items-center justify-center rounded-xl border border-[#FEDF89] bg-[#FFFAEB]"
        >
          <AlertTriangle className="size-6 text-[#B54708]" />
        </div>
        <h2 id={TITLE_ID} className="mt-4 text-lg font-bold leading-snug text-black">
          {onSaveDraft ? 'Rời khỏi phiên làm việc?' : 'Thoát khỏi bước đang xử lý?'}
        </h2>
        <p id={BODY_ID} className="mt-2 text-sm leading-normal text-[#475467]">
          {onSaveDraft
            ? 'Bạn có thể lưu bản nháp để tiếp tục sau trong mục Ticket gần đây và Tasks, hoặc hủy hẳn phiên làm việc này.'
            : 'Dữ liệu bạn đang nhập hoặc bước chưa xác nhận sẽ chưa được lưu. Bạn có chắc chắn muốn quay về Trang chủ không?'}
        </p>
      </div>

      {reasons.length > 0 && (
        <div className="mt-3 rounded-xl border border-[#FEDF89] bg-[#FFFAEB] px-3 py-2.5 text-left">
          <p className="text-xs font-semibold text-[#B54708]">Chưa hoàn tất:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-snug text-[#475467]">
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      {onSaveDraft ? (
        <div className="mt-6 flex flex-col gap-2">
          <button
            type="button"
            data-autofocus
            disabled={busy}
            onClick={onCancel}
            className="transition-momo h-11 w-full rounded-xl bg-[#A50064] px-3 text-sm font-bold text-white hover:bg-[#870052] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
          >
            Ở lại tiếp tục
          </button>
          <div className="grid grid-cols-2 gap-[10px]">
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="transition-momo h-11 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-3 text-sm font-semibold text-[#B42318] hover:bg-[#FEE4E2] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
            >
              Hủy phiên làm việc
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onSaveDraft}
              className="transition-momo h-11 rounded-xl border border-momo-pink-minus1 bg-momo-pink-minus2 px-3 text-sm font-semibold text-momo-pink-plus2 hover:bg-momo-pink-minus1/60 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
            >
              Lưu bản nháp &amp; Thoát
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-[10px]">
          <button
            type="button"
            onClick={onConfirm}
            className="transition-momo h-11 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-3 text-sm font-semibold text-[#B42318] hover:bg-[#FEE4E2] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
          >
            Thoát không lưu
          </button>
          <button
            type="button"
            data-autofocus
            onClick={onCancel}
            className="transition-momo h-11 rounded-xl bg-[#A50064] px-3 text-sm font-bold text-white hover:bg-[#870052] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
          >
            Ở lại tiếp tục
          </button>
        </div>
      )}
    </Modal>
  );
}
