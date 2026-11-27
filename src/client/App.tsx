import { CaseDetailPane } from './components/case/CaseDetailPane';
import { CopilotFinqlPane } from './components/copilot/CopilotFinqlPane';
import { CustomerHandoffModal } from './components/handoff/CustomerHandoffModal';
import { GuidedTourBanner } from './components/layout/GuidedTourBanner';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { TicketQueuePane } from './components/queue/TicketQueuePane';
import { WorkspaceProvider } from './context/workspace-context';

export function App() {
  return (
    <WorkspaceProvider>
      <WorkspaceShell>
        <GuidedTourBanner />
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[260px_1fr_360px] min-h-0">
          <TicketQueuePane />
          <CaseDetailPane />
          <CopilotFinqlPane />
        </div>
        <CustomerHandoffModal />
      </WorkspaceShell>
    </WorkspaceProvider>
  );
}
