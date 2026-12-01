import { CaseDetailPane } from '@client/components/case/CaseDetailPane';
import { CopilotFinqlPane } from '@client/components/copilot/CopilotFinqlPane';
import { CustomerHandoffModal } from '@client/components/handoff/CustomerHandoffModal';
import { CustomerHandoffPage } from '@client/components/handoff/CustomerHandoffPage';
import { ConnectionBanner } from '@client/components/layout/ConnectionBanner';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { GuidedTourBanner } from '@client/components/layout/GuidedTourBanner';
import { ToastViewport } from '@client/components/layout/ToastViewport';
import { WorkspaceShell } from '@client/components/layout/WorkspaceShell';
import { TicketQueuePane } from '@client/components/queue/TicketQueuePane';
import { WorkspaceProvider } from '@client/context/workspace-context';

type Route = { kind: 'workspace' } | { kind: 'handoff'; token: string | null };

/** No router (F8): `/handoff/:token` is the public customer portal, everything else the staff workspace. */
function resolveRoute(pathname: string): Route {
  const match = /^\/handoff(?:\/([^/]*))?\/?$/.exec(pathname);
  if (!match) return { kind: 'workspace' };
  const raw = match[1] ?? '';
  if (!raw) return { kind: 'handoff', token: null };
  try {
    return { kind: 'handoff', token: decodeURIComponent(raw) };
  } catch (err) {
    console.warn('[Route] Token trong đường dẫn không giải mã được:', err);
    return { kind: 'handoff', token: null };
  }
}

function StaffWorkspace() {
  return (
    <WorkspaceProvider>
      <WorkspaceShell>
        <GuidedTourBanner />
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[260px_1fr_360px] min-h-0">
          <ErrorBoundary scope="pane" label="Cột hàng đợi ticket">
            <TicketQueuePane />
          </ErrorBoundary>
          <CaseDetailPane />
          <CopilotFinqlPane />
        </div>
        <CustomerHandoffModal />
      </WorkspaceShell>
    </WorkspaceProvider>
  );
}

export function App() {
  const route = resolveRoute(window.location.pathname);

  return (
    <>
      {route.kind === 'handoff' ? (
        <>
          <ConnectionBanner />
          <CustomerHandoffPage token={route.token} />
        </>
      ) : (
        <StaffWorkspace />
      )}
      <ToastViewport />
    </>
  );
}
