import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { FinqlChatHubView } from '@client/components/views/FinqlChatHubView';
import { HomeHubView } from '@client/components/views/HomeHubView';
import { ProfileAccountView } from '@client/components/views/ProfileAccountView';
import { TAB_LABELS } from '@client/lib/copy/terms';
import { useNavigation, type HubTab } from '@client/navigation/navigation-context';
import { BottomNav } from './BottomNav';

function HubView({ tab }: { tab: HubTab }) {
  switch (tab) {
    case 'HOME':
      return <HomeHubView />;
    case 'FINQL_CHAT':
      return <FinqlChatHubView />;
    case 'PROFILE':
      return <ProfileAccountView />;
  }
}

/**
 * Hub Mode layout: the active tab's view on the #F4F5F7 canvas and the fixed 68px bottom navigation. The three tabs
 * (Trang chủ, Trợ lý, Tôi) share one wide frame: up to 1600px, 16px side padding (32px from `lg`). From `desk:`
 * (>= 1024px wide and >= 560px tall) the main is exactly the screen above the navigation (`100dvh - 68px`) and never
 * scrolls, so each view splits that height between its own panes and they scroll inside themselves; the bottom clearance
 * padding is dropped there. Below that size the page scrolls as usual with 92px (+ safe area) of clearance.
 */
export function AppShell() {
  const { hubTab } = useNavigation();

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <main className="pb-hub-clear mx-auto w-full max-w-[1600px] px-4 lg:px-8 desk:h-[calc(100dvh-68px)] desk:overflow-hidden desk:pb-0">
        <ErrorBoundary key={hubTab} scope="pane" label={`Màn hình ${TAB_LABELS[hubTab]}`}>
          <HubView tab={hubTab} />
        </ErrorBoundary>
      </main>
      <BottomNav />
    </div>
  );
}
