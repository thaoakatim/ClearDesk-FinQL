import { useState } from 'react';
import { Activity, ArrowUpRight } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { Button } from '@client/components/ui';
import { PLAYBOOK_NAMES } from '@client/lib/copy/terms';
import { cx } from '@client/lib/cx';
import { useNavigation } from '@client/navigation/navigation-context';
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
  /** Called before opening the full-screen Tasks & Audit log view (used by `CopilotDrawer` to close itself). */
  onOpenTrace?: () => void;
}

/**
 * The assistant pane: "Hỏi trợ lý", "FinQL Console", and an entry card opening the full-screen "Tasks & Audit log"
 * screen. It fills the height its parent gives it and scrolls inside. Shared by the "Trợ lý" tab and the workflow
 * assistant drawer.
 */
export function CopilotFinqlPane({
  initialTab = 'chat',
  focusConsoleToken,
  initialQuickTest,
  onOpenTrace,
}: CopilotFinqlPaneProps = {}) {
  const { activeRunId, activeRunDetail } = useWorkspace();
  const { openTraceScreen } = useNavigation();
  const [tab, setTab] = useState<CopilotPaneTab>(focusConsoleToken !== undefined ? 'finql' : initialTab);
  const [seenToken, setSeenToken] = useState(focusConsoleToken);
  const loading = activeRunId !== null && activeRunDetail === null;

  // A new token while mounted switches to the console (state adjusted during render, no effect needed).
  if (focusConsoleToken !== seenToken) {
    setSeenToken(focusConsoleToken);
    if (focusConsoleToken !== undefined) setTab('finql');
  }

  const handleOpenTraceScreen = () => {
    onOpenTrace?.();
    openTraceScreen();
  };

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
          {tab === 'trace' && (
            <div className="flex flex-1 items-center justify-center p-2">
              <div className="w-full max-w-md space-y-3 rounded-card border border-line bg-subtle p-4 text-center">
                <div className="mx-auto inline-flex size-10 items-center justify-center rounded-squircle bg-info-bg text-info-text">
                  <Activity aria-hidden="true" className="size-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="type-card-label text-ink">Tasks &amp; Audit log mở ở màn hình riêng</h3>
                  <p className="type-caption text-ink-secondary">
                    Xem sơ đồ truy vết theo 3 chế độ (Sơ đồ, Tra cứu, Cách đọc và diễn biến), danh sách Tasks và Audit
                    log đầy đủ. Bấm Quay lại sẽ về đúng nơi bạn đang làm việc.
                  </p>
                </div>
                {activeRunDetail ? (
                  <p className="type-caption rounded-xl border border-line bg-surface px-3 py-1.5 text-ink-secondary">
                    Đang mở ticket{' '}
                    <code className="font-mono text-[11px] font-semibold text-ink">
                      {activeRunDetail.ticket.ticket_id}
                    </code>{' '}
                    · {PLAYBOOK_NAMES[activeRunDetail.run.playbook_type]}
                  </p>
                ) : (
                  <p className="type-caption text-ink-muted">
                    Bạn có thể chọn bất kỳ ticket nào ở thanh trên cùng của màn hình Tasks &amp; Audit log.
                  </p>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  rightIcon={<ArrowUpRight aria-hidden="true" className="size-4" />}
                  onClick={handleOpenTraceScreen}
                >
                  Mở màn hình Tasks &amp; Audit log
                </Button>
              </div>
            </div>
          )}
        </ErrorBoundary>
      </div>
    </section>
  );
}
