import { useState } from 'react';
import { useWorkspace } from '@client/context/workspace-context';
import { Play } from 'lucide-react';

export function FinqlConsoleTab() {
  const { activeRunDetail, executeFinqlConsole } = useWorkspace();
  const latestCompiled =
    activeRunDetail?.tasks.find((t) => t.compiled_finql)?.compiled_finql ??
    'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001") INCLUDE (WALLET.balance, PAYLATER.active_debt) CHECK POLICY "SAFE_CONSOLIDATION_V1"';

  const [query, setQuery] = useState(latestCompiled);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleRun = async () => {
    const res = await executeFinqlConsole(query);
    setFeedback(res.ok ? 'Thực thi FinQL thành công.' : (res.error ?? 'Lỗi thực thi.'));
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="text-slate-400">
        Thử sửa hoặc chạy trực tiếp lệnh <span className="font-mono text-cyan-300">DELETE FROM wallet</span> để kiểm chứng Read-Only AST Validator.
      </div>
      <textarea
        rows={5}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 font-mono text-[11px] text-emerald-300 focus:outline-none focus:border-cyan-500"
      />
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => void handleRun()}
          className="flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 font-semibold text-white"
        >
          <Play className="h-3.5 w-3.5" />
          Chạy FinQL
        </button>
        <button
          type="button"
          onClick={() => setQuery('DELETE FROM wallet_accounts WHERE account_id = "ACC-OLD-A"')}
          className="rounded border border-rose-600/50 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/40"
        >
          Test Injection DELETE
        </button>
      </div>
      {feedback && (
        <div className="p-2 rounded bg-slate-900 border border-slate-700 font-mono text-[11px] text-amber-200">
          {feedback}
        </div>
      )}
    </div>
  );
}
