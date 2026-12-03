import { useMemo, useRef, useState } from 'react';
import type { PlaybookType } from '@shared/types';
import { ProgressDrawer } fro@client/components/hub/ProgressDrawerDrawer';
import { FeatureHubCard } from '@client/components/hub/FeatureHubCard';
import { HandoffGuideSheet } from '@client/components/hub/HandoffGuideSheet';
import { HubHeader } from '@client/components/hub/HubHeader';
import {
  FEATURE_TILES,
  countWaitingHuman,
  filterFeatureTiles,
  filterTickets,
  findPendingHandoffToken,
  previewTickets,
  type FeatureTileId,
} from '@client/components/hub/hub-logic';
import { NotificationPopover } from '@client/components/hub/NotificationPopover';
import { QuickActionsRail, type QuickActionId } from '@client/components/hub/QuickActionsRail';
import { ScanChooserSheet } from '@client/components/hub/ScanChooserSheet';
import { ScenarioPickerSheet } from '@client/components/hub/ScenarioPickerSheet';
import { useHealth } from '@client/components/hub/use-health';
import { useWorkspace } from '@client/context/workspace-context';
import { pushToast } from '@client/lib/toast-store';
import { setFinqlIntent, type FinqlIntentQuickTest } from '@client/navigation/hub-intent';
import { useNavigation } from '@client/navigation/navigation-context';

type HubSheet = 'scenarios' | 'scan' | 'handoff-guide' | null;

const FEATURE_PLAYBOOK: Partial<Record<FeatureTileId, PlaybookType>> = {
  pb1: 'PLAYBOOK_1_CONSOLIDATION',
  pb2: 'PLAYBOOK_2_RECONCILE',
  pb3: 'PLAYBOOK_3_SCAM_FREEZE',
  pb4: 'PLAYBOOK_4_ESTATE',
};

/**
 * `Trang chủ`: header (greeting, search, AI status, bell), the quick actions column and the 8 feature tiles.
 * From `desk:` the page never scrolls: the header is one row and the two columns share the rest of the height.
 * Recent tickets live in the popover under the bell; the tickets that match the search words hang under the
 * search box. The bottom clearance comes from AppShell.
 */
export function HomeHubView() {
  const {
    persona,
    tickets,
    ticketsStatus,
    ticketsError,
    reloadTickets,
    activeRunId,
    activeRunDetail,
    handoffTokenByRun,
    setHandoffTokenOpen,
  } = useWorkspace();
  const { setHubTab, openPlaybook, openTicket } = useNavigation();
  const { health, state: healthState } = useHealth();

  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<HubSheet>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const bellRef = useRef<HTMLButtonElement>(null);

  const searching = query.trim() !== '';
  const visibleTiles = useMemo(() => filterFeatureTiles(FEATURE_TILES, query), [query]);
  const matchingTickets = useMemo(
    () => previewTickets(searching ? filterTickets(tickets, query) : []),
    [tickets, query, searching],
  );
  const waitingCount = ticketsStatus === 'loading' ? null : countWaitingHuman(tickets);

  const goFinql = (quickTest: FinqlIntentQuickTest) => {
    if (!activeRunId) {
      pushToast({
        tone: 'info',
        title: 'Chưa mở ticket nào',
        message:
          'FinQL Console chạy theo phạm vi của ticket đang mở. Hãy nạp một ticket mẫu hoặc mở một ticket trước khi chạy bài kiểm tra.',
      });
    }
    setFinqlIntent({ quickTest });
    setHubTab('FINQL_CHAT');
  };

  const openHandoff = () => {
    const token = findPendingHandoffToken(tickets, handoffTokenByRun, activeRunDetail);
    if (token) setHandoffTokenOpen(token);
    else setSheet('handoff-guide');
  };

  const handleFeature = (id: FeatureTileId) => {
    const playbook = FEATURE_PLAYBOOK[id];
    if (playbook) {
      openPlaybook(playbook);
      return;
    }
    switch (id) {
      case 'handoff':
        openHandoff();
        break;
      case 'insider':
        goFinql('nd13');
        break;
      case 'scenarios':
        setSheet('scenarios');
        break;
      case 'audit':
        setAuditOpen(true);
        break;
    }
  };

  const handleQuickAction = (id: QuickActionId) => {
    switch (id) {
      case 'scenarios':
        setSheet('scenarios');
        break;
      case 'scan':
        setSheet('scan');
        break;
      case 'finql':
        goFinql('nd13');
        break;
      case 'audit':
        setAuditOpen(true);
        break;
    }
  };

  const handleScanChoice = (playbook: PlaybookType) => {
    setSheet(null);
    openPlaybook(playbook);
  };

  const handleOpenTicket = (ticketId: string) => {
    setNotificationsOpen(false);
    if (!openTicket(ticketId)) {
      pushToast({
        tone: 'warning',
        title: 'Ticket chưa có lượt xử lý để mở',
        message: 'Ticket này chưa được tạo quy trình xử lý. Hãy nạp lại ticket mẫu hoặc chọn ticket khác.',
      });
    }
  };

  const closeSheet = () => setSheet(null);

  return (
    <div className="flex flex-col gap-3 pb-3 lg:gap-4 lg:py-4 desk:h-full">
      <HubHeader
        persona={persona}
        waitingCount={waitingCount}
        health={health}
        healthState={healthState}
        searchQuery={query}
        onSearchChange={setQuery}
        matchingTickets={matchingTickets}
        onOpenTicket={handleOpenTicket}
        bellRef={bellRef}
        bellExpanded={notificationsOpen}
        onBellClick={() => setNotificationsOpen((open) => !open)}
      />

      {/* Announces result counts only; the typed text is never repeated. */}
      <p role="status" aria-live="polite" className="sr-only">
        {searching ? `${visibleTiles.length} chức năng và ${matchingTickets.total} ticket phù hợp.` : ''}
      </p>

      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-4 desk:min-h-0 desk:flex-1 desk:grid-rows-[minmax(0,1fr)]">
        <QuickActionsRail onAction={handleQuickAction} />
        <FeatureHubCard tiles={visibleTiles} searching={searching} onSelect={handleFeature} />
      </div>

      <NotificationPopover
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        anchorRef={bellRef}
        tickets={tickets}
        status={ticketsStatus}
        error={ticketsError}
        onRetry={() => void reloadTickets()}
        onOpenTicket={handleOpenTicket}
        onOpenScenarioPicker={() => {
          setNotificationsOpen(false);
          setSheet('scenarios');
        }}
      />
      <ScenarioPickerSheet open={sheet === 'scenarios'} onClose={closeSheet} />
      <ScanChooserSheet open={sheet === 'scan'} onClose={closeSheet} onChoose={handleScanChoice} />
      <HandoffGuideSheet open={sheet === 'handoff-guide'} onClose={closeSheet} onOpenScenarioPicker={() => setSheet('scenarios')} />
      <ProgressDrawer
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        onPickTicket={() => {
          setAuditOpen(false);
          setNotificationsOpen(true);
        }}
      />
    </div>
  );
}
