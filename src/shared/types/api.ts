import type { ActorRole, StaffRole } from './rbac';
import type {
  AiMode,
  Approval,
  AuditLog,
  CustomerHandoff,
  EstateOutboxEntry,
  PlaybookType,
  PolicyEvaluationResult,
  Run,
  RunStatus,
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

export interface ApproveRunResponse {
  approvalId: string;
  runStatus: RunStatus;
  /** True when the same decision was already recorded for this run (double-click or replay). */
  deduplicated?: boolean;
  /** PB1 only: one-time Customer Handoff token for the demo "Mở màn hình Khách hàng" button. */
  demoHandoffToken?: string;
}

export interface EscalateScamRequest {
  reason: string;
  idempotencyKey: string;
}

export interface EscalateScamResponse {
  parentRunId: string;
  escalatedRunId: string;
  /** TRACE MONEY_TRAIL task queued on the child run. */
  traceTaskId: string | null;
  /** True when the parent already had its PB3 child run (one child per parent). */
  deduplicated: boolean;
}

/** PB3 child run opened from a parent run (PB1 ATO > 80 or PB4 POST_MORTEM_DRAINING_ALERT). */
export interface ChildRunSummary {
  run_id: string;
  playbook_type: PlaybookType;
  status: RunStatus;
  trigger_source: string;
  created_at: string;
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
  /** PB3 child runs of this run; the child itself points back via `run.parent_run_id`. */
  childRuns?: ChildRunSummary[];
  /** PB4 Transactional Outbox. Show "Đã phát hành" only for RELEASED rows. */
  outbox?: EstateOutboxEntry[];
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
    /** Correlates the response with the server log line (always set on 500). */
    requestId?: string;
  };
}
