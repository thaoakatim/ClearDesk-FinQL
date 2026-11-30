import type { ActorRole, StaffRole } from './rbac';
import type {
  AiMode,
  Approval,
  AuditLog,
  CustomerHandoff,
  PlaybookType,
  PolicyEvaluationResult,
  Run,
  SagaStep,
  Task,
  Ticket,
  TicketChannel,
  TicketSeverity,
} from './workflow';

export type ScenarioId =
  | 'duplicate-clean'
  | 'duplicate-paylater-blocker'
  | 'duplicate-ato-scam'
  | 'saga-rollback-fault'
  | 'fake-bill-napas-timeout'
  | 'scam-3hop'
  | 'estate-phase1-postmortem-fraud'
  | 'estate-phase2-notarized-settle';

export interface CreateTicketRequest {
  playbook_type: PlaybookType;
  channel: TicketChannel;
  severity: TicketSeverity;
  subject_ref_id: string;
  title: string;
  description: string;
  sample_asset_ref?: string;
}

export interface CopilotChatRequest {
  runId: string;
  message: string;
}

export interface CopilotChatAcceptedResponse {
  runId: string;
  taskId: string;
  status: 'QUEUED';
}

export interface FinqlExecuteRequest {
  runId: string;
  query: string;
}

export interface ApproveRunRequest {
  decision: 'APPROVED' | 'REJECTED' | 'ESCALATE_TO_RISK' | 'SUBMIT_TO_HQ_LEGAL';
  idempotencyKey: string;
  note?: string;
}

export interface EscalateScamRequest {
  reason: string;
  idempotencyKey: string;
}

export interface HandoffCheckPhoneRequest {
  phone: string;
}

export interface HandoffCheckPhoneResponse {
  available: boolean;
  conflictAccountId?: string;
  isRecycledSim?: boolean;
  message: string;
}

export interface HandoffVerifyRequest {
  phone: string;
  otpCode: string;
  biometricMatch: boolean;
}

export interface RunDetailResponse {
  ticket: Ticket;
  run: Run;
  tasks: Task[];
  sagaSteps: SagaStep[];
  approvals: Approval[];
  customerHandoff: CustomerHandoff | null;
  auditLogs: AuditLog[];
  policyEvaluation: PolicyEvaluationResult | null;
  viewerRole: StaffRole | ActorRole;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  uptimeSeconds: number;
  checks: {
    database: 'connected' | 'error';
    backgroundWorker: 'running' | 'stalled';
    workerHeartbeatAgeMs: number;
    aiProvider: AiMode;
    aiProviderConfigured: boolean;
  };
}

export type SseEvent =
  | { type: 'task.updated'; payload: Task }
  | { type: 'saga.step'; payload: SagaStep }
  | {
      type: 'copilot.progress';
      payload: {
        runId: string;
        taskId: string;
        stage: 'GENERATING_SPEC' | 'EXECUTING_FINQL' | 'SYNTHESIZING' | 'COMPLETED' | 'FAILED';
        message: string;
        answer?: string;
        citedTaskIds?: string[];
        aiMode?: AiMode;
      };
    }
  | { type: 'run.updated'; payload: Run }
  | { type: 'audit.appended'; payload: AuditLog };

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
