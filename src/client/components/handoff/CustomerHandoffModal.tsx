import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { pushToast } from '@client/lib/toast-store';
import { HandoffVerificationPanel } from './HandoffVerificationPanel';

/** In-app simulation of the customer's phone; same panel as the public /handoff/:token page. */
export function CustomerHandoffModal() {
  const { handoffTokenOpen, setHandoffTokenOpen, refreshActiveRun } = useWorkspace();

  useEffect(() => {
    if (!handoffTokenOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHandoffTokenOpen(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [handoffTokenOpen, setHandoffTokenOpen]);

  if (!handoffTokenOpen) return null;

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
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cổng xác thực khách hàng"
        className="w-full max-w-[440px] max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Customer Handoff Portal (1-Time)</h3>
            <p className="text-xs text-slate-400">Gắn SĐT chính chủ mới + OTP + Face/NFC (TTL 30 phút)</p>
          </div>
          <button
            type="button"
            aria-label="Đóng cổng khách hàng"
            onClick={() => setHandoffTokenOpen(null)}
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <HandoffVerificationPanel
          key={handoffTokenOpen}
          token={handoffTokenOpen}
          onVerified={handleVerified}
          onExpired={handleExpired}
        />
      </div>
    </div>
  );
}
