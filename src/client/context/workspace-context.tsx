import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  AiMode,
  ApproveRunResponse,
  ConfirmTraceTargetResponse,
  CreateTicketRequest,
  CreateTicketResponse,
  EscalateScamResponse,
  OpenEstatePhase2Response,
  RerunEvidenceResponse,
  RunDetailResponse,
  ScenarioId,
  SseEvent,
  StaffRole,
  TicketListItem,
  VisionAnalyzeRequest,
  VisionOcrFields,
  VisionResult,
  WalletDirectoryItem,
} from '@shared/types';
import { findPersona, type StaffPersona } from '@shared/personas';
import { apiClient } from '@client/lib/api-client';
import {
  ApiError,
  CLIENT_ERROR_CODE,
  describeApiError,
  isTransportError,
  notifyApiError,
  toApiError,
} from '@client/lib/api-error';
import { getConnectivityStatus, subscribeConnectivity } from '@client/lib/connectivity';
import { USE_MOCK } from '@client/lib/env';
import { approvalIdempotencyKey, type ApprovalDecision } from '@client/lib/run-rules';
import { getStoredPersona, storePersonaId } from '@client/lib/session';
import { pushToast } from '@client/lib/toast-store';
import { useRunDetail } from '@client/lib/use-run-detail';
import { useRunStream, type RefreshReason, type StreamStatus } from '@client/lib/use-run-stream';

export interface CopilotFeedItem {
  id: string;
  sender: 'USER' | 'COPILOT';
  text: string;
  stage?: string;
  aiMode?: string;
  failed?: boolean;
  /** Copilot refused the question as out of scope (fixed notice, no citation). */
  outOfScope?: boolean;
}

export type TicketsStatus = 'loading' | 'ready' | 'error';

export type FinqlConsoleOutcome =
  | { ok: true; taskId: string | null; status: string | null }
  | { ok: false; code: string; message: string };

/** What the explanation of a console result returns: the Nova Lite text (or the fixed sentence) or a plain failure. */
export type FinqlExplainOutcome =
  | { ok: true; answer: string; aiMode: AiMode }
  | { ok: false; code: string; message: string };

interface WorkspaceContextValue {
  persona: StaffPersona;
  actorRole: StaffRole;
  /** Switches the persona of this tab; audits the switch on the open run without waiting for it. */
  switchPersona: (personaId: string) => void;

  tickets: TicketListItem[];
  ticketsStatus: TicketsStatus;
  ticketsError: ApiError | null;
  reloadTickets: () => Promise<void>;

  activeRunId: string | null;
  activeRunDetail: RunDetailResponse | null;
  runLoading: boolean;
  runError: ApiError | null;
  streamStatus: StreamStatus;
  selectRun: (runId: string) => void;
  clearActiveRun: () => void;
  refreshActiveRun: () => Promise<void>;

  copilotMessages: CopilotFeedItem[];
  sendCopilotMessage: (message: string) => Promise<void>;
  executeFinqlConsole: (query: string) => Promise<FinqlConsoleOutcome>;
  /** Asks the server to explain the result of a console task of the open run in plain Vietnamese. */
  explainFinqlConsole: (taskId: string) => Promise<FinqlExplainOutcome>;

  /** Throw ApiError; the caller shows it. */
  injectScenario: (scenarioId: ScenarioId) => Promise<void>;
  createCase: (request: CreateTicketRequest) => Promise<CreateTicketResponse>;
  listWallets: () => Promise<WalletDirectoryItem[]>;
  confirmTraceTarget: (runId: string) => Promise<ConfirmTraceTargetResponse>;
  resetSandbox: () => Promise<void>;
  submitDecision: (runId: string, decision: ApprovalDecision) => Promise<ApproveRunResponse>;
  escalateToPb3: (runId: string, reason: string) => Promise<EscalateScamResponse>;
  /** Opens the payout run of an estate ticket and selects it; the wizard follows. */
  openEstatePhase2: (runId: string) => Promise<OpenEstatePhase2Response>;
  /** Runs the failed evidence query of a run again. */
  rerunEvidence: (runId: string) => Promise<RerunEvidenceResponse>;
  analyzeVision: (runId: string, request: VisionAnalyzeRequest) => Promise<VisionResult>;
  confirmVision: (runId: string, taskId: string, fields: VisionOcrFields) => Promise<VisionResult>;

  /** Demo handoff tokens returned by PB1 approvals, by run id (the run detail also carries one). */
  handoffTokenByRun: Readonly<Record<string, string>>;
  handoffTokenOpen: string | null;
  setHandoffTokenOpen: (token: string | null) => void;
  showTaskMonitor: boolean;
  setShowTaskMonitor: (show: boolean) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
const EMPTY_FEED: CopilotFeedItem[] = [];

function upsertFeedItem(feed: CopilotFeedItem[], item: CopilotFeedItem): CopilotFeedItem[] {
  const index = feed.findIndex((m) => m.id === item.id);
  if (index < 0) return [...feed, item];
  const copy = [...feed];
  copy[index] = item;
  return copy;
}

function noRunSelected(): ApiError {
  return new ApiError({ status: 0, code: CLIENT_ERROR_CODE, message: 'Chưa chọn run để thao tác.' });
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [persona, setPersona] = useState<StaffPersona>(() => getStoredPersona());
  const personaRef = useRef(persona);

  // ---------------------------------------------------------------- tickets (F2)
  const [tickets, setTickets] = useState<TicketListItem[]>([]);
  const [ticketsStatus, setTicketsStatus] = useState<TicketsStatus>('loading');
  const [ticketsError, setTicketsError] = useState<ApiError | null>(null);

  const loadTickets = useCallback(async (silent: boolean): Promise<void> => {
    try {
      const list = await apiClient.listTickets(personaRef.current.id);
      setTickets(list);
      setTicketsStatus('ready');
      setTicketsError(null);
    } catch (err) {
      const apiErr = toApiError(err);
      setTicketsError(apiErr);
      // A failed background refresh keeps the last list on screen.
      setTicketsStatus((prev) => (prev === 'ready' ? 'ready' : 'error'));
      if (!silent) notifyApiError(apiErr, 'Không tải được danh sách ticket');
    }
  }, []);

  const reloadTickets = useCallback(() => loadTickets(false), [loadTickets]);

  useEffect(() => {
    void loadTickets(false);
  }, [loadTickets]);

  // ---------------------------------------------------------------- active run (F3)
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);

  const handleRunError = useCallback((error: ApiError, silent: boolean) => {
    if (!silent) notifyApiError(error, 'Không tải được chi tiết run');
  }, []);

  const {
    detail: activeRunDetail,
    loading: runLoading,
    error: runError,
    refresh: refreshRun,
  } = useRunDetail(activeRunId, persona.id, handleRunError);

  const selectRun = useCallback(
    (runId: string) => {
      if (activeRunIdRef.current === runId) {
        void refreshRun(false);
        return;
      }
      activeRunIdRef.current = runId;
      setActiveRunId(runId);
    },
    [refreshRun],
  );

  const clearActiveRun = useCallback(() => {
    activeRunIdRef.current = null;
    setActiveRunId(null);
  }, []);

  const refreshActiveRun = useCallback(() => refreshRun(false), [refreshRun]);

  // ---------------------------------------------------------------- live updates (F4)
  const [copilotByRun, setCopilotByRun] = useState<Record<string, CopilotFeedItem[]>>({});

  const handleStreamEvent = useCallback((event: SseEvent) => {
    if (event.type !== 'copilot.progress') return;
    const p = event.payload;
    setCopilotByRun((prev) => ({
      ...prev,
      [p.runId]: upsertFeedItem(prev[p.runId] ?? [], {
        id: p.taskId,
        sender: 'COPILOT',
        text: p.answer ?? p.message,
        stage: p.stage,
        aiMode: p.aiMode,
        failed: p.stage === 'FAILED',
        outOfScope: p.outOfScope === true,
      }),
    }));
  }, []);

  const handleStreamRefresh = useCallback(
    (reasons: ReadonlySet<RefreshReason>) => {
      void refreshRun(true);
      if (reasons.has('run.updated') || reasons.has('reconnect')) void loadTickets(true);
    },
    [refreshRun, loadTickets],
  );

  const streamStatus = useRunStream(activeRunId, persona.id, {
    onEvent: handleStreamEvent,
    onRefresh: handleStreamRefresh,
  });

  // Back online after an outage: re-read what may have changed meanwhile (F10).
  useEffect(() => {
    let previous = getConnectivityStatus();
    return subscribeConnectivity(() => {
      const current = getConnectivityStatus();
      if (previous !== 'online' && current === 'online') {
        void loadTickets(true);
        void refreshRun(true);
      }
      previous = current;
    });
  }, [loadTickets, refreshRun]);

  // ---------------------------------------------------------------- persona (F11)
  const switchPersona = useCallback((personaId: string) => {
    const next = findPersona(personaId);
    const outgoing = personaRef.current;
    if (!next || next.id === outgoing.id) return;
    const runId = activeRunIdRef.current;
    if (runId && !USE_MOCK) {
      // H14-e: the request is dispatched with the OUTGOING persona before the switch, but the
      // switch never waits for it or depends on it.
      apiClient.actorSwitch(runId, next.id, outgoing.id).catch((err: unknown) => {
        const apiErr = toApiError(err);
        console.warn('[Persona] actor-switch thất bại, vẫn đổi persona:', apiErr.code, apiErr.message);
        notifyApiError(apiErr, 'Không ghi được nhật ký đổi người thao tác', 'warning');
      });
    }
    personaRef.current = next;
    storePersonaId(next.id);
    setPersona(next);
  }, []);

  // ---------------------------------------------------------------- copilot & FinQL console
  const sendCopilotMessage = useCallback(async (message: string) => {
    const runId = activeRunIdRef.current;
    if (!runId) return;
    const userItem: CopilotFeedItem = { id: `usr-${Date.now()}`, sender: 'USER', text: message };
    setCopilotByRun((prev) => ({ ...prev, [runId]: [...(prev[runId] ?? []), userItem] }));
    try {
      await apiClient.sendCopilotChat(runId, message, personaRef.current.id);
    } catch (err) {
      const apiErr = toApiError(err);
      const text = describeApiError(apiErr);
      const failedItem: CopilotFeedItem = {
        id: `err-${userItem.id}`,
        sender: 'COPILOT',
        text: `${text.title}: ${text.message}`,
        stage: apiErr.code,
        failed: true,
      };
      setCopilotByRun((prev) => ({ ...prev, [runId]: [...(prev[runId] ?? []), failedItem] }));
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không gửi được câu hỏi cho Copilot');
    }
  }, []);

  const executeFinqlConsole = useCallback(
    async (query: string): Promise<FinqlConsoleOutcome> => {
      const runId = activeRunIdRef.current;
      if (!runId) return { ok: false, code: 'ERR_NO_RUN', message: 'Chưa chọn run để chạy FinQL.' };
      try {
        const { task } = await apiClient.executeFinql(runId, query, personaRef.current.id);
        void refreshRun(true);
        if (task && (task.status === 'FAILED_VALIDATION' || task.status === 'DEAD_LETTERED')) {
          return { ok: false, code: task.error_code ?? task.status, message: task.error_message ?? 'FinQL bị từ chối.' };
        }
        return { ok: true, taskId: task?.task_id ?? null, status: task?.status ?? null };
      } catch (err) {
        const apiErr = toApiError(err);
        if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không chạy được FinQL');
        return { ok: false, code: apiErr.code, message: describeApiError(apiErr).message };
      }
    },
    [refreshRun],
  );

  const explainFinqlConsole = useCallback(async (taskId: string): Promise<FinqlExplainOutcome> => {
    const runId = activeRunIdRef.current;
    if (!runId) return { ok: false, code: 'ERR_NO_RUN', message: 'Chưa chọn ticket để giải thích kết quả.' };
    try {
      const { answer, aiMode } = await apiClient.explainFinql(runId, taskId, personaRef.current.id);
      return { ok: true, answer, aiMode };
    } catch (err) {
      const apiErr = toApiError(err);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không giải thích được kết quả FinQL');
      return { ok: false, code: apiErr.code, message: describeApiError(apiErr).message };
    }
  }, []);

  // ---------------------------------------------------------------- sandbox
  const [handoffTokenByRun, setHandoffTokenByRun] = useState<Record<string, string>>({});
  const [handoffTokenOpen, setHandoffTokenOpen] = useState<string | null>(null);
  const [showTaskMonitor, setShowTaskMonitor] = useState(false);

  const injectScenario = useCallback(
    async (scenarioId: ScenarioId) => {
      const created = await apiClient.injectScenario(scenarioId, personaRef.current.id);
      await loadTickets(true);
      selectRun(created.runId);
    },
    [loadTickets, selectRun],
  );

  const createCase = useCallback(
    async (request: CreateTicketRequest): Promise<CreateTicketResponse> => {
      const created = await apiClient.createTicket(request, personaRef.current.id);
      await loadTickets(true);
      selectRun(created.runId);
      return created;
    },
    [loadTickets, selectRun],
  );

  const listWallets = useCallback((): Promise<WalletDirectoryItem[]> => {
    return apiClient.listWallets(personaRef.current.id);
  }, []);

  const confirmTraceTarget = useCallback(
    async (runId: string): Promise<ConfirmTraceTargetResponse> => {
      if (!runId) throw noRunSelected();
      const result = await apiClient.confirmTraceTarget(runId, personaRef.current.id);
      if (activeRunIdRef.current === runId) await refreshRun(true);
      return result;
    },
    [refreshRun],
  );

  const resetSandbox = useCallback(async () => {
    await apiClient.resetSandbox(personaRef.current.id);
    activeRunIdRef.current = null;
    setActiveRunId(null);
    setCopilotByRun({});
    setHandoffTokenByRun({});
    setHandoffTokenOpen(null);
    await loadTickets(false);
    pushToast({
      tone: 'success',
      title: 'Đã đặt lại dữ liệu thử nghiệm của tab này',
      message: 'Chỉ dữ liệu của tab hiện tại bị đặt lại; các tab khác giữ nguyên dữ liệu.',
    });
  }, [loadTickets]);

  // ---------------------------------------------------------------- decisions (F5, F6)
  const submitDecision = useCallback(
    async (runId: string, decision: ApprovalDecision): Promise<ApproveRunResponse> => {
      if (!runId) throw noRunSelected();
      const response = await apiClient.approveRun(
        runId,
        { decision, idempotencyKey: approvalIdempotencyKey(runId, decision) },
        personaRef.current.id,
      );
      const token = response.demoHandoffToken;
      if (token) {
        setHandoffTokenByRun((prev) => ({ ...prev, [runId]: token }));
        setHandoffTokenOpen(token);
      }
      if (activeRunIdRef.current === runId) void refreshRun(true);
      void loadTickets(true);
      return response;
    },
    [refreshRun, loadTickets],
  );

  const escalateToPb3 = useCallback(
    async (runId: string, reason: string): Promise<EscalateScamResponse> => {
      if (!runId) throw noRunSelected();
      const response = await apiClient.escalateScam(
        runId,
        { reason: reason.slice(0, 300), idempotencyKey: `escalate:${runId}` },
        personaRef.current.id,
      );
      void loadTickets(true);
      selectRun(response.escalatedRunId);
      return response;
    },
    [loadTickets, selectRun],
  );

  const openEstatePhase2 = useCallback(
    async (runId: string): Promise<OpenEstatePhase2Response> => {
      if (!runId) throw noRunSelected();
      const response = await apiClient.openEstatePhase2(runId, personaRef.current.id);
      void loadTickets(true);
      selectRun(response.childRunId);
      return response;
    },
    [loadTickets, selectRun],
  );
  const rerunEvidence = useCallback(
    async (runId: string): Promise<RerunEvidenceResponse> => {
      if (!runId) throw noRunSelected();
      const response = await apiClient.rerunEvidence(runId, personaRef.current.id);
      if (activeRunIdRef.current === runId) void refreshRun(true);
      void loadTickets(true);
      return response;
    },
    [refreshRun, loadTickets],
  );
  // ---------------------------------------------------------------- OCR (O8)
  const analyzeVision = useCallback(
    async (runId: string, request: VisionAnalyzeRequest): Promise<VisionResult> => {
      const result = await apiClient.analyzeVision(runId, request, personaRef.current.id);
      if (activeRunIdRef.current === runId) void refreshRun(true);
      return result;
    },
    [refreshRun],
  );

  const confirmVision = useCallback(
    async (runId: string, taskId: string, fields: VisionOcrFields): Promise<VisionResult> => {
      const result = await apiClient.confirmVision(runId, taskId, { fields }, personaRef.current.id);
      if (activeRunIdRef.current === runId) void refreshRun(true);
      void loadTickets(true);
      return result;
    },
    [refreshRun, loadTickets],
  );

  const copilotMessages = activeRunId ? (copilotByRun[activeRunId] ?? EMPTY_FEED) : EMPTY_FEED;

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      persona,
      actorRole: persona.role,
      switchPersona,
      tickets,
      ticketsStatus,
      ticketsError,
      reloadTickets,
      activeRunId,
      activeRunDetail,
      runLoading,
      runError,
      streamStatus,
      selectRun,
      clearActiveRun,
      refreshActiveRun,
      copilotMessages,
      sendCopilotMessage,
      executeFinqlConsole,
      explainFinqlConsole,
      injectScenario,
      createCase,
      listWallets,
      confirmTraceTarget,
      resetSandbox,
      submitDecision,
      escalateToPb3,
      openEstatePhase2,
      rerunEvidence,
      analyzeVision,
      confirmVision,
      handoffTokenByRun,
      handoffTokenOpen,
      setHandoffTokenOpen,
      showTaskMonitor,
      setShowTaskMonitor,
    }),
    [
      persona,
      switchPersona,
      tickets,
      ticketsStatus,
      ticketsError,
      reloadTickets,
      activeRunId,
      activeRunDetail,
      runLoading,
      runError,
      streamStatus,
      selectRun,
      clearActiveRun,
      refreshActiveRun,
      copilotMessages,
      sendCopilotMessage,
      executeFinqlConsole,
      explainFinqlConsole,
      injectScenario,
      createCase,
      listWallets,
      confirmTraceTarget,
      resetSandbox,
      submitDecision,
      escalateToPb3,
      openEstatePhase2,
      rerunEvidence,
      analyzeVision,
      confirmVision,
      handoffTokenByRun,
      handoffTokenOpen,
      showTaskMonitor,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
