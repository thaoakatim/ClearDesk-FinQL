import { useCallback, useState, type ReactNode } from 'react';
import { Activity, ListChecks, Lock, RefreshCw } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { notifyApiError, toApiError } from '@client/lib/api-error';
import { permissionLock } from '@client/lib/run-rules';
import { ConnectionBanner } from './ConnectionBanner';
import { PersonaPicker } from './PersonaPicker';
import { RolePermissionsPanel } from './RolePermissionsPanel';

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { actorRole, resetSandbox, showTaskMonitor, setShowTaskMonitor } = useWorkspace();
  const [showPermissions, setShowPermissions] = useState(false);
  const [resetting, setResetting] = useState(false);
  const resetLock = permissionLock(actorRole, 'RESET_SANDBOX');
  const closePermissions = useCallback(() => setShowPermissions(false), []);

  const handleReset = async () => {
    if (resetting || resetLock) return;
    setResetting(true);
    try {
      await resetSandbox();
    } catch (err) {
      notifyApiError(toApiError(err), 'Không đặt lại được Sandbox');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="relative border-b border-slate-800 bg-slate-900/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-pink-600 flex items-center justify-center font-bold text-white">FQ</div>
          <div>
            <h1 className="text-sm font-semibold tracking-wide text-white">ClearDesk FinQL</h1>
            <p className="text-xs text-slate-400">AI Multi-Agent FinOps · Read-Only FinQL · 2-Phase Saga</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PersonaPicker />

          <button
            type="button"
            aria-expanded={showPermissions}
            onClick={() => setShowPermissions((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition ${
              showPermissions
                ? 'border-pink-500 bg-pink-950/40 text-pink-100'
                : 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5 text-emerald-400" />
            Vai trò này làm được gì?
          </button>

          <button
            type="button"
            onClick={() => setShowTaskMonitor(!showTaskMonitor)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
          >
            <Activity className="h-3.5 w-3.5 text-cyan-400" />
            Task &amp; RunId Monitor
          </button>

          <button
            type="button"
            disabled={resetting || resetLock !== null}
            title={resetLock ?? 'Chỉ đặt lại dữ liệu của phiên demo trong tab này'}
            onClick={() => void handleReset()}
            className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-900/50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {resetLock ? <Lock className="h-3.5 w-3.5" /> : <RefreshCw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />}
            {resetting ? 'Đang đặt lại…' : 'Reset Session'}
          </button>
        </div>

        {showPermissions && <RolePermissionsPanel onClose={closePermissions} />}
      </header>
      <ConnectionBanner />
      <main className="flex-1 flex flex-col">{children}</main>
    </div>
  );
}
