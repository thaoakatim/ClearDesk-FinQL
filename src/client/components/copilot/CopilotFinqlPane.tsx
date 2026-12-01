import { useState } from 'react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { CopilotChatTab } from './CopilotChatTab';
import { FinqlConsoleTab } from './FinqlConsoleTab';
import { TasksAuditTab } from './TasksAuditTab';

type TabId = 'chat' | 'finql' | 'trace';

export function CopilotFinqlPane() {
  const { activeRunId, activeRunDetail } = useWorkspace();
  const [tab, setTab] = useState<TabId>('chat');
  const loading = activeRunId !== null && activeRunDetail === null;

  return (
    <aside className="border-l border-slate-800 bg-slate-900/30 flex flex-col">
      <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-900/70 text-xs">
        {(
          [
            { id: 'chat', label: 'Copilot Chat' },
            { id: 'finql', label: 'FinQL Console' },
            { id: 'trace', label: 'Tasks & Audit' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`py-2.5 font-medium border-b-2 transition ${
              tab === item.id
                ? 'border-pink-500 text-white bg-slate-800/40'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && <div className="h-0.5 w-full animate-pulse bg-pink-600/60" aria-hidden="true" />}
      <div className="p-3 flex-1 overflow-hidden flex flex-col">
        {/* Remount per loaded run: the FinQL console starts from that run's compiled query. */}
        <ErrorBoundary
          key={`${tab}:${activeRunDetail ? activeRunDetail.run.run_id : 'loading'}`}
          scope="pane"
          label="Cột Copilot / FinQL / Audit"
        >
          {tab === 'chat' && <CopilotChatTab />}
          {tab === 'finql' && <FinqlConsoleTab />}
          {tab === 'trace' && <TasksAuditTab />}
        </ErrorBoundary>
      </div>
    </aside>
  );
}
