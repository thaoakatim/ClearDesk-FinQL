import { useState } from 'react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { ProgressTracePanel } from '@client/components/trace/ProgressTracePanel';
import { cx } from '@client/lib/cx';
import { CopilotChatTab } from './CopilotChatTab';
import { FinqlConsoleTab } from './FinqlConsoleTab';
import type { FinqlQuickTestId } from './finql-quick-tests';

/** Internal tab ids. Only the labels below are shown. */
export type CopilotPaneTab = 'chat' | 'finql' | 'trace';

const TABS: ReadonlyArray<{ id: CopilotPaneTab; label: string }> = [
  { id: 'chat', label: 'Hỏi trợ lý' },
  { id: 'finql', label: 'FinQL Console' },
  { id: 'trace', label: 'Tasks & Audit log' },
];

export interface CopilotFinqlPaneProps {
  /** Tab shown first. Default `chat`. */
  initialTab?: CopilotPaneTab;
  /**
   * Opens the FinQL Console and focuses its editor whenever the value changes
   * (for example `Date.now()` from a hub tile). `undefined` and the first render do nothing extra.
   */
  focusConsoleToken?: string | number;
  /** Loads a quick-test query into the console editor when the console mounts (not run automatically). */
  initialQuickTest?: FinqlQuickTestId;
}

/**
 * The assistant pane: "Hỏi trợ lý", "FinQL Console" and "Tasks & Audit log" (the same panel as the Home page drawer,
 * with its own tabs for the trace diagram, Tasks and Audit log). It fills the height its parent gives it and scrolls inside.
 * Shared by the "Trợ lý" tab and the assistant drawer of the workflow screens.
 */
export function CopilotFinqlPane({ initialTab = 'chat', focusConsoleToken, initialQuickTest }: CopilotFinqlPaneProps = {}) {
  const { activeRunId, activeRunDetail } = useWorkspace();
  const [tab, setTab] = useState<CopilotPaneTab>(focusConsoleToken !== undefined ? 'finql' : initialTab);
  const [seenToken, setSeenToken] = useState(focusConsoleToken);
  const loading = activeRunId !== null && activeRunDetail === null;

  // A new token while mounted switches to the console (state adjusted during render, no effect needed).
  if (focusConsoleToken !== seenToken) {
    setSeenToken(focusConsoleToken);
    if (focusConsoleToken !== undefined) setTab('finql');
  }

  return (
    <section
      aria-label="Trợ lý: hỏi đáp, FinQL Console và Tasks & Audit log"
      className="flex h-full min-h-[420px] flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card desk:min-h-0"
    >
      <div role="tablist" aria-label="Công cụ của trợ lý" className="flex shrink-0 flex-wrap gap-1.5 border-b border-line p-2.5">
        {TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              id={`copilot-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="copilot-tabpanel"
              onClick={() => setTab(item.id)}
              className={cx(
                'h-8 rounded-full px-3.5 text-[13px] transition-momo focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
                active
                  ? 'bg-momo-pink-minus2 font-semibold text-momo-pink-plus2'
                  : 'font-medium text-ink-muted hover:bg-subtle hover:text-ink',
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {loading && <div className="h-0.5 w-full shrink-0 animate-pulse bg-momo-pink-plus1" aria-hidden="true" />}
      <div
        id="copilot-tabpanel"
        role="tabpanel"
        aria-labelledby={`copilot-tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 md:p-4"
      >
        {/* Remount per loaded run: the FinQL console starts from that run's compiled query. */}
        <ErrorBoundary key={`${tab}:${activeRunDetail ? activeRunDetail.run.run_id : 'loading'}`} scope="pane" label="Khung trợ lý">
          {tab === 'chat' && <CopilotChatTab />}
          {tab === 'finql' && <FinqlConsoleTab initialQuickTest={initialQuickTest} focusToken={focusConsoleToken} />}
          {tab === 'trace' && <ProgressTracePanel nested />}
        </ErrorBoundary>
      </div>
    </section>
  );
}
