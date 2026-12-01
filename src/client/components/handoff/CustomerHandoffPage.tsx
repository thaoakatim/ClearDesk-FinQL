import { ShieldCheck } from 'lucide-react';
import { HandoffVerificationPanel } from './HandoffVerificationPanel';

/**
 * Public customer portal for /handoff/:token (F8). Standalone: no WorkspaceProvider, no
 * X-Demo-Session, so the link works in a fresh incognito tab or on a phone.
 */
export function CustomerHandoffPage({ token }: { token: string | null }) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto w-full max-w-[440px] px-4 py-6 space-y-4">
        <header className="rounded-2xl bg-linear-to-br from-pink-700 to-pink-500 px-5 py-4 text-white shadow-lg">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold">Cổng Xác Thực Khách Hàng</h1>
              <p className="text-xs text-white/80">Gắn số điện thoại chính chủ cho ví đã hợp nhất · liên kết dùng 1 lần</p>
            </div>
          </div>
        </header>

        <main className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          {token ? (
            <HandoffVerificationPanel token={token} />
          ) : (
            <div role="alert" className="rounded-lg border border-rose-700/60 bg-rose-950/40 p-3 text-xs text-rose-100">
              Liên kết không hợp lệ. Vui lòng mở đúng đường dẫn MoMo đã gửi cho bạn.
            </div>
          )}
        </main>

        <p className="text-center text-[10px] text-slate-500">
          ClearDesk FinQL · Dữ liệu demo 100% giả lập · Trang khách hàng không dùng phiên của nhân viên
        </p>
      </div>
    </div>
  );
}
