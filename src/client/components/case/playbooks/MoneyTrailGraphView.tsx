import type { MoneyTrailGraph, RunDetailResponse } from '@shared/types';
import { AlertTriangle } from 'lucide-react';

export function MoneyTrailGraphView({ detail }: { detail: RunDetailResponse }) {
  const finqlTask = detail.tasks.find((t) => t.task_type === 'FINQL_QUERY' && t.result_payload);
  const graph = (finqlTask?.result_payload ?? null) as unknown as MoneyTrailGraph | null;

  return (
    <div className="rounded-lg border border-rose-800/60 bg-rose-950/20 p-3 space-y-2 text-xs">
      <div className="flex items-center gap-1.5 font-semibold text-rose-300">
        <AlertTriangle className="h-4 w-4" />
        Đồ thị Truy vết Dòng tiền (Money-Trail Graph)
      </div>
      {graph?.edges && graph.edges.length > 0 ? (
        <div className="space-y-1.5">
          {graph.edges.map((edge) => (
            <div
              key={edge.edge_id}
              className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800 font-mono"
            >
              <span>
                {edge.from_account_id} → {edge.to_account_id}
              </span>
              <span className="text-amber-300">{edge.amount_vnd.toLocaleString('vi-VN')}đ</span>
              <span className={edge.target_risk_score > 75 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                Risk {edge.target_risk_score}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-slate-400">Chưa có cạnh dòng tiền hoặc đang đợi Worker hoàn tất TRACE MONEY_TRAIL.</p>
      )}
    </div>
  );
}
