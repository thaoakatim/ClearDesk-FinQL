import { useState } from 'react';
import { CopilotChatTab } from './CopilotChatTab';
import { FinqlConsoleTab } from './FinqlConsoleTab';
import { TasksAuditTab } from './TasksAuditTab';

type TabId = 'chat' | 'finql' | 'trace';

export function CopilotFinqlPane() {
  const [tab, setTab] = useState<TabId>('chat');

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

      <div className="p-3 flex-1 overflow-hidden flex flex-col">
        {tab === 'chat' && <CopilotChatTab />}
        {tab === 'finql' && <FinqlConsoleTab />}
        {tab === 'trace' && <TasksAuditTab />}
      </div>
    </aside>
  );
}
