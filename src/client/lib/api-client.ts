import type {
  ActorSwitchResponse,
  ApproveRunRequest,
  AuditVerifyResponse,
  ApproveRunResponse,
  CloseRunRequest,
  CloseRunResponse,
  ConfirmTraceTargetResponse,
  CopilotChatAcceptedResponse,
  CreateTicketRequest,
  CreateTicketResponse,
  CustomerDirectoryItem,
  CustomerHandoff,
  EscalateScamRequest,
  EscalateScamResponse,
  FinqlExplainResponse,
  HandoffCheckPhoneResponse,
  HandoffVerifyRequest,
  ListCustomersResponse,
  ListTicketsResponse,
  ListWalletsResponse,
  OpenEstatePhase2Response,
  RerunEvidenceResponse,
  RunDetailResponse,
  ScenarioId,
  Task,
  TicketListItem,
  VisionAnalyzeRequest,
  VisionAnalyzeResponse,
  VisionConfirmRequest,
  VisionConfirmResponse,
  WalletDirectoryItem,
} from '@shared/types';
import { MOCK_RUN_DETAILS, MOCK_TICKETS } from '@shared/mocks/ui-fixtures';
import { ApiError, NETWORK_ERROR_CODE, SERVER_UNREACHABLE_CODE, parseErrorEnvelope } from './api-error';
import { reportNetworkFailure, reportNetworkSuccess } from './connectivity';
import { USE_MOCK } from './env';
import { getOrCreateDemoSessionId } from './session';

/** POST /api/sandbox/inject/:scenarioId (201). */
export interface InjectScenarioResponse {
  scenarioId: ScenarioId;
  ticketId: string;
  runId: string;
  taskId: string;
}

export interface ResetSandboxResponse {
  reset: boolean;
  sessionId: string;
}

export interface FinqlExecuteResponse {
  task: Task | null;
}

/** GET /api/handoff/:token: the handoff row without token hash, demo token or staff session id. */
export type HandoffPublicView = Omit<CustomerHandoff, 'token_hash' | 'demo_handoff_token' | 'session_id'>;

export interface HandoffDetailResponse {
  handoff: HandoffPublicView;
}

export interface HandoffVerifyResponse {
  status: 'VERIFIED';
  runId: string;
}

export interface HandoffExpireResponse {
  expired: boolean;
  runId: string;
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  /** Sent as X-Actor-Persona; the server derives the role from the persona (H14). */
  personaId?: string;
  /** Workspace routes are scoped by X-Demo-Session; the public Handoff routes must not send it. */
  withSession?: boolean;
}

type JsonBody = { ok: true; value: unknown } | { ok: false };

async function readJsonBody(res: Response): Promise<JsonBody> {
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('json')) return { ok: false };
  try {
    return { ok: true, value: (await res.json()) as unknown };
  } catch (err) {
    console.warn(`[API] JSON không hợp lệ (HTTP ${res.status}):`, err);
    return { ok: false };
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.withSession !== false) headers['X-Demo-Session'] = getOrCreateDemoSessionId();
  if (options.personaId) headers['X-Actor-Persona'] = options.personaId;

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store',
    });
  } catch (err) {
    reportNetworkFailure();
    throw new ApiError({
      status: 0,
      code: NETWORK_ERROR_CODE,
      message: 'Không kết nối được máy chủ.',
      details: err instanceof Error ? err.message : String(err),
    });
  }

  const body = await readJsonBody(res);
  if (res.ok) {
    reportNetworkSuccess();
    if (!body.ok) {
      throw new ApiError({ status: res.status, code: 'ERR_BAD_RESPONSE', message: 'Phản hồi không phải JSON.' });
    }
    return body.value as T;
  }

  const envelope = body.ok ? parseErrorEnvelope(body.value) : null;
  if (!envelope && res.status >= 500) {
    // The Vite proxy / Caddy answers 500/502/504 itself when the API process is down.
    reportNetworkFailure();
    throw new ApiError({ status: res.status, code: SERVER_UNREACHABLE_CODE, message: `Máy chủ không phản hồi (HTTP ${res.status}).` });
  }
  // The API itself answered, so it is reachable even though it refused the request.
  reportNetworkSuccess();
  throw new ApiError({
    status: res.status,
    code: envelope?.code ?? `HTTP_${res.status}`,
    message: envelope?.message ?? `HTTP ${res.status}`,
    details: envelope?.details,
    requestId: envelope?.requestId ?? res.headers.get('X-Request-Id'),
    retryAfterSeconds: parseRetryAfter(res.headers.get('Retry-After')),
  });
}

const seg = encodeURIComponent;

function mockRunDetail(runId: string): RunDetailResponse {
  const detail = Object.values(MOCK_RUN_DETAILS).find((d) => d.run.run_id === runId);
  if (!detail) throw new ApiError({ status: 404, code: 'ERR_RUN_NOT_FOUND', message: 'Run not found in mock fixtures' });
  return detail;
}

function isHealthBody(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const status = (value as { status?: unknown }).status;
  return status === 'ok' || status === 'degraded';
}

export const apiClient = {
  async listTickets(personaId: string): Promise<TicketListItem[]> {
    if (USE_MOCK) return MOCK_TICKETS;
    const data = await request<ListTicketsResponse>('/tickets', { personaId });
    return data.tickets;
  },

  injectScenario(scenarioId: ScenarioId, personaId: string): Promise<InjectScenarioResponse> {
    return request(`/sandbox/inject/${seg(scenarioId)}`, { method: 'POST', personaId });
  },

  createTicket(payload: CreateTicketRequest, personaId: string): Promise<CreateTicketResponse> {
    return request('/tickets', { method: 'POST', body: payload, personaId });
  },

  async listWallets(personaId: string): Promise<WalletDirectoryItem[]> {
    const data = await request<ListWalletsResponse>('/sandbox/wallets', { personaId });
    return data.wallets;
  },

  async listCustomers(personaId: string): Promise<CustomerDirectoryItem[]> {
    const data = await request<ListCustomersResponse>('/sandbox/customers', { personaId });
    return data.customers;
  },

  confirmTraceTarget(runId: string, personaId: string): Promise<ConfirmTraceTargetResponse> {
    return request(`/runs/${seg(runId)}/trace-confirm`, { method: 'POST', personaId });
  },

  async getRunDetail(runId: string, personaId: string): Promise<RunDetailResponse> {
    if (USE_MOCK) return mockRunDetail(runId);
    return request<RunDetailResponse>(`/runs/${seg(runId)}`, { personaId });
  },

  approveRun(runId: string, payload: ApproveRunRequest, personaId: string): Promise<ApproveRunResponse> {
    return request(`/runs/${seg(runId)}/approve`, { method: 'POST', body: payload, personaId });
  },

  closeRun(runId: string, payload: CloseRunRequest, personaId: string): Promise<CloseRunResponse> {
    return request(`/runs/${seg(runId)}/close`, { method: 'POST', body: payload, personaId });
  },

  escalateScam(runId: string, payload: Partial<EscalateScamRequest>, personaId: string): Promise<EscalateScamResponse> {
    return request(`/runs/${seg(runId)}/escalate-scam`, { method: 'POST', body: payload, personaId });
  },

  /** Opens (or returns) the payout run of an estate ticket whose first step finished. 409 ERR_ESTATE_PHASE1_NOT_COMPLETED otherwise. */
  openEstatePhase2(runId: string, personaId: string): Promise<OpenEstatePhase2Response> {
    return request(`/runs/${seg(runId)}/estate-phase2`, { method: 'POST', personaId });
  },
  /** Runs the failed evidence query of a run again. 409 ERR_EVIDENCE_PRESENT / ERR_EVIDENCE_QUERY_NOT_FAILED / ERR_RUN_NOT_RERUNNABLE. */
  rerunEvidence(runId: string, personaId: string): Promise<RerunEvidenceResponse> {
    return request(`/runs/${seg(runId)}/rerun-evidence`, { method: 'POST', personaId });
  },
  /** The server recomputes the audit hash chain of this session. */
  verifyAudit(personaId: string): Promise<AuditVerifyResponse> {
    return request('/audit/verify', { personaId });
  },
  /** H14-e: must carry the OUTGOING persona; the body names the incoming one. */
  actorSwitch(runId: string, toPersonaId: string, fromPersonaId: string): Promise<ActorSwitchResponse> {
    return request(`/runs/${seg(runId)}/actor-switch`, {
      method: 'POST',
      body: { toPersonaId },
      personaId: fromPersonaId,
    });
  },

  analyzeVision(runId: string, payload: VisionAnalyzeRequest, personaId: string): Promise<VisionAnalyzeResponse> {
    return request(`/runs/${seg(runId)}/vision`, { method: 'POST', body: payload, personaId });
  },

  confirmVision(
    runId: string,
    taskId: string,
    payload: VisionConfirmRequest,
    personaId: string,
  ): Promise<VisionConfirmResponse> {
    return request(`/runs/${seg(runId)}/vision/${seg(taskId)}/confirm`, { method: 'POST', body: payload, personaId });
  },

  sendCopilotChat(runId: string, message: string, personaId: string): Promise<CopilotChatAcceptedResponse> {
    return request('/copilot/chat', { method: 'POST', body: { runId, message }, personaId });
  },

  executeFinql(runId: string, query: string, personaId: string): Promise<FinqlExecuteResponse> {
    return request('/finql/execute', { method: 'POST', body: { runId, query }, personaId });
  },

  explainFinql(runId: string, taskId: string, personaId: string): Promise<FinqlExplainResponse> {
    return request('/finql/explain', { method: 'POST', body: { runId, taskId }, personaId });
  },

  resetSandbox(personaId: string): Promise<ResetSandboxResponse> {
    return request('/sandbox/reset', { method: 'POST', personaId });
  },

  // --- Public Customer Handoff portal: resolved by token only, never sends X-Demo-Session (F8) ---

  getHandoff(token: string): Promise<HandoffDetailResponse> {
    return request(`/handoff/${seg(token)}`, { withSession: false });
  },

  checkHandoffPhone(token: string, phone: string): Promise<HandoffCheckPhoneResponse> {
    return request(`/handoff/${seg(token)}/check-phone`, { method: 'POST', body: { phone }, withSession: false });
  },

  verifyHandoff(token: string, payload: HandoffVerifyRequest): Promise<HandoffVerifyResponse> {
    return request(`/handoff/${seg(token)}/verify`, { method: 'POST', body: payload, withSession: false });
  },

  expireHandoffNow(token: string): Promise<HandoffExpireResponse> {
    return request(`/handoff/${seg(token)}/expire-now`, { method: 'POST', withSession: false });
  },

  /** True when the API answers /api/health (200 ok or 503 degraded both mean "reachable"). */
  async checkHealth(): Promise<boolean> {
    try {
      const res = await fetch('/api/health', { cache: 'no-store', headers: { Accept: 'application/json' } });
      const body = await readJsonBody(res);
      const reachable = body.ok && isHealthBody(body.value);
      if (reachable) reportNetworkSuccess();
      return reachable;
    } catch (err) {
      console.debug('[Health] Máy chủ chưa phản hồi:', err);
      return false;
    }
  },
};
