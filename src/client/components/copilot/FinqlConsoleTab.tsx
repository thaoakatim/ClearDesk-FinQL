import { useState } from 'react';
import { Loader2, Lock, Play } from 'lucide-react';
import { useWorkspace, type FinqlConsoleOutcome } from '@client/context/workspace-context';
import { permissionLock } from '@client/lib/run-rules';

export function FinqlConsoleTab() {
  const { activeRunId, activeRunDetail, actorRole, executeFinqlConsole } = useWorkspace();
  const latestCompiled =
    activeRunDetail?.tasks.find((t) => t.compiled_finql)?.compiled_finql ??
    'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001") INCLUDE (WALLET.balance, PAYLATER.active_debt) CHECK POLICY "SAFE_CONSOLIDATION_V1"';

  const [query, setQuery] = useState(latestCompiled);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<FinqlConsoleOutcome | null>(null);
  const lock = permissionLock(actorRole, 'RUN_FINQL_CONSOLE');

  const handleRun = async () => {
    if (running || lock || !activeRunId) return;
    setRunning(true);
    try {
      setOutcome(await executeFinqlConsole(query));
    } finally {
      setRunning(false);
    }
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
          disabled={running || lock !== null || !activeRunId}
          title={lock ?? (!activeRunId ? 'Chọn một run trước khi chạy FinQL' : undefined)}
          onClick={() => void handleRun()}
          className="flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
        >
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : lock ? <Lock className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {running ? 'Đang chạy…' : 'Chạy FinQL'}
        </button>
        <button
          type="button"
          onClick={() => setQuery('DELETE FROM wallet_accounts WHERE account_id = "ACC-OLD-A"')}
          className="rounded border border-rose-600/50 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/40"
        >
          Test Injection DELETE
        </button>
      </div>
      {!activeRunId && <div className="text-[11px] text-slate-500">Chọn một run để chạy FinQL trong phạm vi ticket đó.</div>}
      {lock && <div className="text-[11px] text-amber-200/90">🔒 {lock}</div>}
      {outcome && (
        <div
          role="status"
          className={`p-2 rounded border font-mono text-[11px] ${
            outcome.ok ? 'border-emerald-700/50 bg-emerald-950/30 text-emerald-200' : 'border-rose-700/50 bg-rose-950/40 text-rose-200'
          }`}
        >
          {outcome.ok ? (
            <>
              Thực thi FinQL thành công{outcome.taskId ? ` · ${outcome.taskId}` : ''}
              {outcome.status ? ` · ${outcome.status}` : ''}
            </>
          ) : (
            <>
              <span className="font-semibold">{outcome.code}</span>: {outcome.message}
            </>
          )}
        </div>
      )}
    </div>
  );
}
