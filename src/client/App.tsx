import { CustomerHandoffModal } from '@client/components/handoff/CustomerHandoffModal';
import { CustomerHandoffPage } from '@client/components/handoff/CustomerHandoffPage';
import { ConnectionBanner } from '@client/components/layout/ConnectionBanner';
import { ToastViewport } from '@client/components/layout/ToastViewport';
import { AppShell } from '@client/components/shell/AppShell';
import { TraceScreen } from '@client/components/trace/TraceScreen';
import { StepWizardShell } from '@client/components/wizard/StepWizardShell';
import { WizardControlsProvider } from '@client/components/wizard/wizard-controls';
import { WorkspaceProvider } from '@client/context/workspace-context';
import { NavigationProvider, useNavigation } from '@client/navigation/navigation-context';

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

/** Hub (3 tabs + bottom nav) or the step-by-step wizard, depending on the navigation mode. */
function StaffApp() {
  const { mode, traceScreenOpen } = useNavigation();
  return (
    <>
      <div inert={traceScreenOpen ? true : undefined}>
        {mode === 'HUB' ? <AppShell /> : <StepWizardShell />}
        {/* Mounted at the root so any view can open it through the workspace context. */}
        <CustomerHandoffModal />
      </div>
      <TraceScreen />
    </>
  );
}

function StaffWorkspace() {
  return (
    <WorkspaceProvider>
      <NavigationProvider>
        <WizardControlsProvider>
          <StaffApp />
        </WizardControlsProvider>
      </NavigationProvider>
    </WorkspaceProvider>
  );
}

export function App() {
  const route = resolveRoute(window.location.pathname);

  return (
    <>
      <ConnectionBanner />
      {route.kind === 'handoff' ? <CustomerHandoffPage token={route.token} /> : <StaffWorkspace />}
      <ToastViewport />
    </>
  );
}
