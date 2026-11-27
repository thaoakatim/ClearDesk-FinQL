import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { RunDetailResponse, ScenarioId, SseEvent, StaffRole, Ticket } from '@shared/types';
import { MOCK_RUN_DETAILS, MOCK_TICKETS } from '@shared/mocks/ui-fixtures';
import { apiClient } from '@client/lib/api-client';
import { useRunStream } from '@client/lib/use-run-stream';

interface CopilotFeedItem {
  id: string;
  sender: 'USER' | 'COPILOT';
  text: string;
  stage?: string;
  aiMode?: string;
}

interface WorkspaceContextValue {
  actorRole: StaffRole;
  setActorRole: (role: StaffRole) => void;
  tickets: Ticket[];
  activeRunId: string | null;
  activeRunDetail: RunDetailResponse | null;
  copilotMessages: CopilotFeedItem[];
  handoffTokenOpen: string | null;
  setHandoffTokenOpen: (token: string | null) => void;
  showTaskMonitor: boolean;
  setShowTaskMonitor: (show: boolean) => void;
  injectScenario: (scenarioId: ScenarioId) => Promise<void>;
  selectRunById: (runId: string) => Promise<void>;
  refreshActiveRun: () => Promise<void>;
  resetSandbox: () => Promise<void>;
  approveActiveRun: () => Promise<void>;
  sendCopilotMessage: (message: string) => Promise<void>;
  executeFinqlConsole: (query: string) => Promise<{ ok: boolean; error?: string }>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [actorRole, setActorRole] = useState<StaffRole>('CSKH_TIER1');
  const [tickets, setTickets] = useState<Ticket[]>(MOCK_TICKETS);
  const [activeRunId, setActiveRunId] = useState<string | null>('RUN-MOCK-PB1-001');
  const [activeRunDetail, setActiveRunDetail] = useState<RunDetailResponse | null>(
    MOCK_RUN_DETAILS['TKT-PB1-001'],
  );
  const [copilotMessages, setCopilotMessages] = useState<CopilotFeedItem[]>([]);
  const [handoffTokenOpen, setHandoffTokenOpen] = useState<string | null>(null);
  const [showTaskMonitor, setShowTaskMonitor] = useState(false);

  const selectRunById = useCallback(
    async (runId: string) => {
      setActiveRunId(runId);
      try {
        const detail = await apiClient.getRunDetail(runId, actorRole);
        setActiveRunDetail(detail);
      } catch {
        // Fallback smoothly to mock fixture when backend is offline in standalone UI mode
      }
    },
    [actorRole],
  );

  const refreshActiveRun = useCallback(async () => {
    if (!activeRunId) return;
    await selectRunById(activeRunId);
  }, [activeRunId, selectRunById]);

  useEffect(() => {
    void refreshActiveRun();
  }, [actorRole, refreshActiveRun]);

  const handleSseEvent = useCallback((event: SseEvent) => {
    if (event.type === 'copilot.progress') {
      const p = event.payload;
      setCopilotMessages((prev) => {
        const existingIdx = prev.findIndex((m) => m.id === p.taskId);
        const nextItem: CopilotFeedItem = {
          id: p.taskId,
          sender: 'COPILOT',
          text: p.answer ?? p.message,
          stage: p.stage,
          aiMode: p.aiMode,
        };
        if (existingIdx >= 0) {
          const copy = [...prev];
          copy[existingIdx] = nextItem;
          return copy;
        }
        return [...prev, nextItem];
      });
    }
  }, []);

  useRunStream(activeRunId, actorRole, handleSseEvent, () => {
    void refreshActiveRun();
  });

  const injectScenario = useCallback(
    async (scenarioId: ScenarioId) => {
      const created = await apiClient.injectScenario(scenarioId, actorRole);
      const list = await apiClient.listTickets(actorRole);
      setTickets(list);
      await selectRunById(created.runId);
    },
    [actorRole, selectRunById],
  );

  const resetSandbox = useCallback(async () => {
    await apiClient.resetSandbox(actorRole);
    const list = await apiClient.listTickets(actorRole);
    setTickets(list);
    setActiveRunDetail(null);
    setActiveRunId(null);
    setCopilotMessages([]);
  }, [actorRole]);

  const approveActiveRun = useCallback(async () => {
    if (!activeRunId) return;
    const res = await apiClient.approveRun(
      activeRunId,
      { decision: 'APPROVED', idempotencyKey: `approve:${activeRunId}:${Date.now()}` },
      actorRole,
    );
    await refreshActiveRun();
    if (res.demoHandoffToken) {
      setHandoffTokenOpen(res.demoHandoffToken);
    }
  }, [activeRunId, actorRole, refreshActiveRun]);

  const sendCopilotMessage = useCallback(
    async (message: string) => {
      if (!activeRunId) return;
      setCopilotMessages((prev) => [...prev, { id: `usr-${Date.now()}`, sender: 'USER', text: message }]);
      await apiClient.sendCopilotChat(activeRunId, message, actorRole);
    },
    [activeRunId, actorRole],
  );

  const executeFinqlConsole = useCallback(
    async (query: string): Promise<{ ok: boolean; error?: string }> => {
      if (!activeRunId) return { ok: false, error: 'Chưa chọn phiên xử lý.' };
      try {
        const res = await apiClient.executeFinql(activeRunId, query, actorRole);
        await refreshActiveRun();
        if (res.task?.status === 'FAILED_VALIDATION') {
          return { ok: false, error: `${res.task.error_code}: ${res.task.error_message}` };
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'FinQL execution failed' };
      }
    },
    [activeRunId, actorRole, refreshActiveRun],
  );

  return (
    <WorkspaceContext.Provider
      value={{
        actorRole,
        setActorRole,
        tickets,
        activeRunId,
        activeRunDetail,
        copilotMessages,
        handoffTokenOpen,
        setHandoffTokenOpen,
        showTaskMonitor,
        setShowTaskMonitor,
        injectScenario,
        selectRunById,
        refreshActiveRun,
        resetSandbox,
        approveActiveRun,
        sendCopilotMessage,
        executeFinqlConsole,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
