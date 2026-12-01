import type { IdentityClusterResult, RunDetailResponse } from '@shared/types';
import { Smartphone } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { CopyButton } from '@client/components/common/CopyButton';
import { formatVnd } from '@client/lib/format';
import { isIdentityClusterPayload, latestFinqlPayload } from '@client/lib/run-rules';

export function ConsolidationView({ detail }: { detail: RunDetailResponse }) {
  const { setHandoffTokenOpen, handoffTokenByRun } = useWorkspace();
  const cluster = latestFinqlPayload(detail, isIdentityClusterPayload) as unknown as IdentityClusterResult | null;
  const handoff = detail.customerHandoff;
  const handoffToken = handoff?.demo_handoff_token ?? handoffTokenByRun[detail.run.run_id] ?? null;
  const handoffLink = handoffToken ? `${window.location.origin}/handoff/${encodeURIComponent(handoffToken)}` : null;

  return (
    <div className="space-y-3">
      {cluster?.accounts && cluster.accounts.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {cluster.accounts.map((acc) => (
            <div key={acc.account_id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1">
              <div className="flex justify-between font-semibold text-white">
                <span>{acc.account_id}</span>
                <span className="font-mono text-cyan-300">{acc.status}</span>
              </div>
              <div className="text-slate-300">Chủ ví: {acc.full_name}</div>
              <div className="text-slate-400 font-mono">CCCD/CMND: {acc.national_id}</div>
              <div className="text-slate-400 font-mono">SĐT: {acc.phone}</div>
              <div className="text-emerald-300">
                Số dư: {formatVnd(acc.available_vnd)} | Ví Trả Sau: {formatVnd(acc.paylater_active_debt_vnd)}
              </div>
              <div className="text-amber-300">ATO Risk: {acc.ato_risk_score}/100</div>
            </div>
          ))}
        </div>
      )}

      {handoffToken && handoffLink && handoff?.status === 'PENDING' && (
        <div className="rounded-lg border border-pink-700/50 bg-pink-950/20 p-3 space-y-2 text-xs">
          <div className="font-semibold text-pink-200">Pha 2: khách hàng tự xác thực SĐT chính chủ (TTL 30 phút)</div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setHandoffTokenOpen(handoffToken)}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-pink-600 hover:bg-pink-500 px-4 py-2.5 font-semibold text-white"
            >
              <Smartphone className="h-4 w-4" />
              Mở màn hình Khách hàng (Customer Handoff Portal)
            </button>
            <CopyButton text={handoffLink} label="Sao chép link" copiedLabel="Đã sao chép link" className="py-2.5" />
          </div>
          <div className="break-all font-mono text-[10px] text-slate-400">{handoffLink}</div>
          <div className="text-[10px] text-slate-500">
            Dán link vào một tab ẩn danh khác để đóng vai khách hàng — trang khách không cần X-Demo-Session.
          </div>
        </div>
      )}
    </div>
  );
}
