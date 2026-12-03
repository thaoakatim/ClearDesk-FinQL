import { X } from 'lucide-react';
import { BottomSheet } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { pushToast } from '@client/lib/toast-store';
import { HandoffVerificationPanel } from './HandoffVerificationPanel';

const TITLE_ID = 'customer-handoff-title';

/**
 * In-app simulation of the customer's phone; same panel as the public /handoff/:token page.
 * Desktop: centered 440px dialog (radius 20). Mobile: bottom sheet (top radius 20). Escape and a
 * backdrop click close it (handled by the shared overlay).
 */
export function CustomerHandoffModal() {
  const { handoffTokenOpen, setHandoffTokenOpen, refreshActiveRun } = useWorkspace();

  const close = () => setHandoffTokenOpen(null);

  const handleVerified = (runId: string) => {
    void refreshActiveRun();
    pushToast({ tone: 'success', title: 'Khách hàng đã xác thực', message: `Saga Pha 2 của ${runId} tiếp tục chạy.` });
    setHandoffTokenOpen(null);
  };

  const handleExpired = (runId: string) => {
    void refreshActiveRun();
    pushToast({ tone: 'warning', title: 'Đã mô phỏng hết hạn TTL', message: `Run ${runId} hoàn nguyên Saga (rollback).` });
    setHandoffTokenOpen(null);
  };

  return (
    <BottomSheet
      open={Boolean(handoffTokenOpen)}
      onClose={close}
      labelledBy={TITLE_ID}
      showHandle={false}
      centerOnDesktop
      desktopWidth={440}
    >
      <div className="bg-momo-gradient px-5 pb-4 pt-3 text-white">
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/50 md:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id={TITLE_ID} className="text-[16px] font-bold leading-tight tracking-[-0.01em] text-white">
              Customer Handoff Portal (1-Time)
            </h3>
            <p className="mt-1 text-xs text-white/85">Gắn SĐT chính chủ mới + OTP + Face/NFC (TTL 30 phút)</p>
          </div>
          <button
            type="button"
            aria-label="Đóng cổng khách hàng"
            onClick={close}
            className="flex size-8 shrink-0 items-center justify-center rounded-squircle bg-white/20 text-white transition-momo hover:bg-white/30 focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
      <div className="bg-canvas p-4">
        {handoffTokenOpen ? (
          <HandoffVerificationPanel
            key={handoffTokenOpen}
            token={handoffTokenOpen}
            onVerified={handleVerified}
            onExpired={handleExpired}
          />
        ) : null}
      </div>
    </BottomSheet>
  );
}
