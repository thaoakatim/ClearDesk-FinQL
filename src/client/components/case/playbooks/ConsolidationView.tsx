import type { IdentityClusterResult, RunDetailResponse } from '@shared/types';
import { useWorkspace } from '@client/context/workspace-context';
import { Smartphone } from 'lucide-react';

export function ConsolidationView({ detail }: { detail: RunDetailResponse }) {
  const { setHandoffTokenOpen } = useWorkspace();
  const finqlTask = detail.tasks.find((t) => t.task_type === 'FINQL_QUERY' && t.result_payload);
  const cluster = (finqlTask?.result_payload ?? null) as unknown as IdentityClusterResult | null;
  const handoffToken = detail.customerHandoff?.demo_handoff_token;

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
                Số dư: {acc.available_vnd.toLocaleString('vi-VN')}đ | Ví Trả Sau: {acc.paylater_active_debt_vnd.toLocaleString('vi-VN')}đ
              </div>
              <div className="text-amber-300">ATO Risk: {acc.ato_risk_score}/100</div>
            </div>
          ))}
        </div>
      )}

      {handoffToken && detail.customerHandoff?.status === 'PENDING' && (
        <button
          type="button"
          onClick={() => setHandoffTokenOpen(handoffToken)}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-pink-600 hover:bg-pink-500 px-4 py-2.5 text-xs font-semibold text-white"
        >
          <Smartphone className="h-4 w-4" />
          Mở màn hình Khách hàng (Customer Handoff Portal)
        </button>
      )}
    </div>
  );
}
