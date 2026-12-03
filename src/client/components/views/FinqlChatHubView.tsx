import { useEffect } from 'react';
import { MessageSquareCode } from 'lucide-react';
import { CopilotFinqlPane } from '@client/components/copilot/CopilotFinqlPane';
import { TicketScopeBar } from '@client/components/finql-chat/TicketScopeBar';
import { Button, Card, IconTile } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { clearFinqlIntent, useFinqlIntent } from '@client/navigation/hub-intent';
import { useNavigation } from '@client/navigation/navigation-context';

function EmptyState({ title, body, action }: { title: string; body: string; action?: { label: string; onClick: () => void } }) {
  return (
    <Card as="section" aria-label={title} className="flex flex-col items-center gap-3 py-8 text-center">
      <IconTile icon={MessageSquareCode} size={48} tint="brand" />
      <div>
        <h2 className="type-h2 text-ink">{title}</h2>
        <p className="type-body mx-auto mt-1 max-w-md text-ink-secondary">{body}</p>
      </div>
      {action && (
        <Button variant="secondary-brand" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </Card>
  );
}

/**
 * Tab "Trợ lý" (docs/ui-design-system.md §5): a one-row ticket picker above the assistant pane (ask the assistant,
 * FinQL Console, Tasks & Audit log). Picking a ticket opens its latest run through the workspace `selectRun`, which is the
 * scope the server binds every FinQL query to (NĐ 13/2023). From `desk:` the pane takes all the height below the picker and
 * the page never scrolls; below it the pane keeps a fixed height and the page scrolls. The internal tab id stays `FINQL_CHAT`.
 */
export function FinqlChatHubView() {
  const { tickets, ticketsStatus, reloadTickets, activeRunId, activeRunDetail, selectRun } = useWorkspace();
  const { setHubTab } = useNavigation();
  const intent = useFinqlIntent();

  const paneVisible = tickets.length > 0;
  // The pane remounts its tab once the run detail for the active run has loaded, so keep the one-shot
  // hint until then. After that the console has taken it and later visits start clean.
  const runDetailSettled = activeRunId === null || (activeRunDetail !== null && activeRunDetail.run.run_id === activeRunId);
  const hasIntent = intent !== null;
  useEffect(() => {
    if (hasIntent && paneVisible && runDetailSettled) clearFinqlIntent();
  }, [hasIntent, paneVisible, runDetailSettled]);

  const detailTicketId = activeRunDetail && activeRunDetail.run.run_id === activeRunId ? activeRunDetail.run.ticket_id : null;
  const activeTicketId =
    detailTicketId ?? (activeRunId ? (tickets.find((t) => t.latest_run_id === activeRunId)?.ticket_id ?? null) : null);

  let body;
  if (ticketsStatus === 'loading' && tickets.length === 0) {
    body = (
      <div role="status" className="type-body rounded-card border border-line bg-surface p-5 text-ink-muted shadow-card">
        Đang tải danh sách ticket…
      </div>
    );
  } else if (ticketsStatus === 'error' && tickets.length === 0) {
    body = (
      <EmptyState
        title="Chưa tải được danh sách ticket"
        body="Kiểm tra kết nối tới máy chủ rồi thử lại."
        action={{ label: 'Tải lại', onClick: () => void reloadTickets() }}
      />
    );
  } else if (tickets.length === 0) {
    body = (
      <EmptyState
        title="Chưa có ticket nào trong phiên này"
        body="Trợ lý và FinQL Console chỉ tra cứu trong phạm vi một ticket. Hãy nạp ticket mẫu ở Trang chủ, rồi quay lại đây để hỏi trợ lý hoặc chạy FinQL Console."
        action={{ label: 'Về Trang chủ', onClick: () => setHubTab('HOME') }}
      />
    );
  } else {
    body = (
      <>
        <TicketScopeBar tickets={tickets} activeTicketId={activeTicketId} onSelectRun={selectRun} />
        <div className="h-[68dvh] min-h-[420px] desk:h-auto desk:min-h-0 desk:flex-1">
          <CopilotFinqlPane focusConsoleToken={intent?.token} initialQuickTest={intent?.quickTest ?? undefined} />
        </div>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3 py-4 desk:h-full desk:min-h-0">
      <h1 className="sr-only">Trợ lý: hỏi đáp, FinQL Console và Tasks &amp; Audit log</h1>
      {body}
    </div>
  );
}
