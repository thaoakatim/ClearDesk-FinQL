import type {
  ApproveRunRequest,
  CopilotChatAcceptedResponse,
  HandoffCheckPhoneResponse,
  RunDetailResponse,
  ScenarioId,
  StaffRole,
  Task,
  Ticket,
} from '@shared/types';
import { MOCK_RUN_DETAILS, MOCK_TICKETS } from '@shared/mocks/ui-fixtures';
import { getOrCreateDemoSessionId } from './session';

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

async function requestJson<T>(
  path: string,
  role: StaffRole,
  init?: RequestInit,
): Promise<T> {
  const sessionId = getOrCreateDemoSessionId();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Demo-Session': sessionId,
      'X-Actor-Role': role,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(errBody?.error?.message ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export const apiClient = {
  async listTickets(role: StaffRole): Promise<Ticket[]> {
    if (USE_MOCK) return MOCK_TICKETS;
    const data = await requestJson<{ tickets: Ticket[] }>('/tickets', role);
    return data.tickets;
  },

  async injectScenario(scenarioId: ScenarioId, role: StaffRole): Promise<{ ticketId: string; runId: string }> {
    return requestJson<{ ticketId: string; runId: string }>(`/sandbox/inject/${scenarioId}`, role, {
      method: 'POST',
    });
  },

  async getRunDetail(runId: string, role: StaffRole): Promise<RunDetailResponse> {
    if (USE_MOCK) {
      return MOCK_RUN_DETAILS['TKT-PB1-001'];
    }
    return requestJson<RunDetailResponse>(`/runs/${runId}`, role);
  },

  async approveRun(
    runId: string,
    payload: ApproveRunRequest,
    role: StaffRole,
  ): Promise<{ approvalId: string; demoHandoffToken?: string }> {
    return requestJson(`/runs/${runId}/approve`, role, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async escalateScam(runId: string, role: StaffRole): Promise<{ escalatedRunId: string }> {
    return requestJson(`/runs/${runId}/escalate-scam`, role, {
      method: 'POST',
      body: JSON.stringify({ reason: 'ATO risk > 80%', idempotencyKey: `esc:${runId}` }),
    });
  },

  async sendCopilotChat(runId: string, message: string, role: StaffRole): Promise<CopilotChatAcceptedResponse> {
    return requestJson<CopilotChatAcceptedResponse>('/copilot/chat', role, {
      method: 'POST',
      body: JSON.stringify({ runId, message }),
    });
  },

  async executeFinql(runId: string, query: string, role: StaffRole): Promise<{ task: Task | null }> {
    return requestJson('/finql/execute', role, {
      method: 'POST',
      body: JSON.stringify({ runId, query }),
    });
  },

  async resetSandbox(role: StaffRole): Promise<void> {
    await requestJson('/sandbox/reset', role, { method: 'POST' });
  },

  async checkHandoffPhone(token: string, phone: string): Promise<HandoffCheckPhoneResponse> {
    const res = await fetch(`/api/handoff/${token}/check-phone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    return (await res.json()) as HandoffCheckPhoneResponse;
  },

  async verifyHandoff(
    token: string,
    payload: { phone: string; otpCode: string; biometricMatch: boolean },
  ): Promise<{ status: string; runId: string }> {
    const res = await fetch(`/api/handoff/${token}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(err?.error?.message ?? 'Xác thực thất bại');
    }
    return (await res.json()) as { status: string; runId: string };
  },

  async simulateTtlExpiry(token: string): Promise<void> {
    await fetch(`/api/handoff/${token}/expire-now`, { method: 'POST' });
  },
};
