import { ShieldCheck } from 'lucide-react';
import { HandoffVerificationPanel } from './HandoffVerificationPanel';

/**
 * Public customer portal for /handoff/:token (F8). Standalone: no WorkspaceProvider, no
 * X-Demo-Session, so the link works in a fresh incognito tab or on a phone.
 */
export function CustomerHandoffPage({ token }: { token: string | null }) {
  return (
    <div className="min-h-screen bg-canvas pb-safe text-ink">
      <div className="mx-auto w-full max-w-[440px] space-y-4 px-4 py-6">
        <header className="rounded-card bg-momo-gradient px-5 py-4 text-white shadow-modal">
          <div className="flex items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-squircle bg-white/20">
              <ShieldCheck className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/80">MoMo</p>
              <h1 className="text-[16px] font-bold leading-tight tracking-[-0.01em]">Cổng Xác Thực Khách Hàng</h1>
              <p className="mt-0.5 text-xs text-white/85">Gắn số điện thoại chính chủ cho ví đã hợp nhất · liên kết dùng 1 lần</p>
            </div>
          </div>
        </header>

        <main className="rounded-card border border-line bg-surface p-4 shadow-card">
          {token ? (
            <HandoffVerificationPanel token={token} />
          ) : (
            <div role="alert" className="rounded-xl border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-text">
              Liên kết không hợp lệ. Vui lòng mở đúng đường dẫn MoMo đã gửi cho bạn.
            </div>
          )}
        </main>

        <p className="text-center text-[11px] text-ink-muted">
          ClearDesk FinQL · Dữ liệu demo 100% giả lập · Trang khách hàng không dùng phiên của nhân viên
        </p>
      </div>
    </div>
  );
}
