import { ROLE_LABELS, type StaffRole } from '@shared/types';
import { useWorkspace } from '@client/context/workspace-context';
import { ShieldCheck, RefreshCw, Activity } from 'lucide-react';
import type { ReactNode } from 'react';

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { actorRole, setActorRole, resetSandbox, showTaskMonitor, setShowTaskMonitor } = useWorkspace();

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-pink-600 flex items-center justify-center font-bold text-white">
            FQ
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-wide text-white">ClearDesk FinQL</h1>
            <p className="text-xs text-slate-400">AI Multi-Agent FinOps · Read-Only FinQL · 2-Phase Saga</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 p-1">
            <ShieldCheck className="h-4 w-4 text-emerald-400 ml-1" />
            {(Object.keys(ROLE_LABELS) as StaffRole[]).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setActorRole(role)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition ${
                  actorRole === role
                    ? 'bg-pink-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {ROLE_LABELS[role].title}
              </button>
            ))}
          </div>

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
            onClick={() => void resetSandbox()}
            className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-900/50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reset Session
          </button>
        </div>
      </header>
      <main className="flex-1 flex flex-col">{children}</main>
    </div>
  );
}
