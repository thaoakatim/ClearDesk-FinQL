import { useMemo, useState } from 'react';
import type { PlaybookType } from '@shared/types';
import { CustomerDirectoryModal } from '@client/components/hub/CustomerDirectoryModal';
import { FeatureHubCard } from '@client/components/hub/FeatureHubCard';
import { HandoffGuideSheet } from '@client/components/hub/HandoffGuideSheet';
import { HubHeader } from '@client/components/hub/HubHeader';
import {
  FEATURE_TILES,
  filterFeatureTiles,
  filterTickets,
  findPendingHandoffToken,
  previewTickets,
  type FeatureTileId,
} from '@client/components/hub/hub-logic';
import { RecentTicketsPanel } from '@client/components/hub/RecentTicketsPanel';
import { PlaybookSessionModal } from '@client/components/hub/PlaybookSessionModal';
import { ScenarioPickerSheet } from '@client/components/hub/ScenarioPickerSheet';
import { useHealth } from '@client/components/hub/use-health';
import { useWorkspace } from '@client/context/workspace-context';
import { getOrCreateDemoSessionId } from '@client/lib/session';
import { pushToast } from '@client/lib/toast-store';
import {
  findResumableSession,
  loadPlaybookDrafts,
  type ResumableSession,
} from '@client/navigation/draft-store';
import { setFinqlIntent, type FinqlIntentQuickTest } from '@client/navigation/hub-intent';
import { getSteps, useNavigation } from '@client/navigation/navigation-context';

type HubSheet = 'scenarios' | 'handoff-guide' | 'customers' | null;

const FEATURE_PLAYBOOK: Partial<Record<FeatureTileId, PlaybookType>> = {
  pb1: 'PLAYBOOK_1_CONSOLIDATION',
  pb2: 'PLAYBOOK_2_RECONCILE',
  pb3: 'PLAYBOOK_3_SCAM_FREEZE',
  pb4: 'PLAYBOOK_4_ESTATE',
};

/**
 * `Trang chủ`: header (greeting, search, AI status), left "Ticket gần đây" column (3 parts) and right 8 feature
 * tiles (7 parts). From `desk:` the page never scrolls: the header is one row and the two columns share the rest
 * of the height with internal scrolling in the ticket list. The bottom clearance comes from `AppShell`.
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
  const sessionId = getOrCreateDemoSessionId();
  const { setHubTab, startNewCase, openRun, openTicket, openTraceScreen } = useNavigation();
  const { health, state: healthState } = useHealth();

  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<HubSheet>(null);
  const [sessionPrompt, setSessionPrompt] = useState<{ playbook: PlaybookType; session: ResumableSession } | null>(null);

  const drafts = loadPlaybookDrafts(sessionId);
  const draftRunIds = useMemo(
    () =>
      new Set(
        Object.values(drafts)
          .map((d) => d?.runId)
          .filter((id): id is string => typeof id === 'string'),
      ),
    [drafts],
  );

  const searching = query.trim() !== '';
  const visibleTiles = useMemo(() => filterFeatureTiles(FEATURE_TILES, query), [query]);
  const matchingTickets = useMemo(
    () => previewTickets(searching ? filterTickets(tickets, query) : []),
    [tickets, query, searching],
  );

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
      const resumable = findResumableSession(playbook, drafts, tickets);
      if (resumable) {
        setSessionPrompt({ playbook, session: resumable });
      } else {
        startNewCase(playbook);
      }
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
        openTraceScreen();
        break;
    }
  };

  const handleOpenTicket = (ticketId: string) => {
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
        health={health}
        healthState={healthState}
        searchQuery={query}
        onSearchChange={setQuery}
        matchingTickets={matchingTickets}
        onOpenTicket={handleOpenTicket}
        onOpenCustomers={() => setSheet('customers')}
      />

      {/* Announces result counts only; the typed text is never repeated. */}
      <p role="status" aria-live="polite" className="sr-only">
        {searching ? `${visibleTiles.length} chức năng và ${matchingTickets.total} ticket phù hợp.` : ''}
      </p>

      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,7fr)] lg:gap-4 desk:min-h-0 desk:flex-1 desk:grid-rows-[minmax(0,1fr)]">
        <RecentTicketsPanel
          tickets={tickets}
          draftRunIds={draftRunIds}
          status={ticketsStatus}
          error={ticketsError}
          onRetry={() => void reloadTickets()}
          onOpenTicket={handleOpenTicket}
          onOpenScenarioPicker={() => setSheet('scenarios')}
        />
        <FeatureHubCard tiles={visibleTiles} searching={searching} onSelect={handleFeature} />
      </div>

      <PlaybookSessionModal
        open={sessionPrompt !== null}
        playbook={sessionPrompt?.playbook ?? null}
        session={sessionPrompt?.session ?? null}
        onClose={() => setSessionPrompt(null)}
        onStartNew={() => {
          const pb = sessionPrompt?.playbook;
          setSessionPrompt(null);
          if (pb) startNewCase(pb);
        }}
        onResume={() => {
          if (!sessionPrompt) return;
          const { playbook, session } = sessionPrompt;
          const stepId = session.stepIndex !== undefined ? getSteps(playbook)[session.stepIndex]?.id : undefined;
          setSessionPrompt(null);
          openRun(session.runId, stepId);
        }}
      />

      <CustomerDirectoryModal open={sheet === 'customers'} onClose={closeSheet} />
      <ScenarioPickerSheet open={sheet === 'scenarios'} onClose={closeSheet} />
      <HandoffGuideSheet
        open={sheet === 'handoff-guide'}
        onClose={closeSheet}
        onOpenScenarioPicker={() => setSheet('scenarios')}
      />
    </div>
  );
}
