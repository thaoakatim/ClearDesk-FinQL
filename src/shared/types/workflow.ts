import type { EstateObligationCategory } from './fintech';
import type { ActorRole, SensitivityLevel } from './rbac';

export type PlaybookType =
  | 'PLAYBOOK_1_CONSOLIDATION'
  | 'PLAYBOOK_2_RECONCILE'
  | 'PLAYBOOK_3_SCAM_FREEZE'
  | 'PLAYBOOK_4_ESTATE';

export type TicketSeverity =
  | 'P0_SCAM_FREEZE'
  | 'P1_CONSOLIDATION'
  | 'P1_MONEY_STUCK'
  | 'P2_ESTATE_SETTLEMENT';

export type TicketChannel =
  | 'SYSTEM_EVENT'
  | 'HOTLINE'
  | 'MERCHANT_PORTAL'
  | 'COUNTER_ESTATE';

export type TicketStatus =
  | 'OPEN'
  | 'INVESTIGATING'
  | 'WAITING_HUMAN'
  | 'WAITING_CUSTOMER'
  | 'RESOLVED'
  | 'ESCALATED';

export type RunStatus =
  | 'INVESTIGATING'
  | 'WAITING_HUMAN'
  | 'EXECUTING_SAGA'
  | 'WAITING_CUSTOMER'
  | 'COMPLETED'
  | 'BLOCKED_POLICY'
  | 'ROLLED_BACK'
  | 'ESCALATED_SCAM';

export type TaskType =
  | 'FINQL_QUERY'
  | 'VISION_FORENSICS'
  | 'POLICY_EVAL'
  | 'SAGA_STEP'
  | 'CUSTOMER_HANDOFF_WAIT'
  | 'SAGA_COMPENSATE'
  | 'COPILOT_SYNTHESIS';

export type TaskStatus =
  | 'QUEUED'
  | 'VALIDATING'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'RETRYING'
  | 'FAILED_VALIDATION'
  | 'DEAD_LETTERED'
  | 'WAITING_HUMAN'
  | 'WAITING_CUSTOMER';

export type SagaStepStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'COMPENSATING'
  | 'COMPENSATED'
  | 'SKIPPED';

export type HandoffStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'EXPIRED'
  | 'LOCKED_FRAUD'
  | 'CANCELLED';

export type AiMode = 'bedrock' | 'gemini' | 'fallback';

export interface DemoSession {
  session_id: string;
  created_at: string;
  last_active_at: string;
}

export interface DecisionBrief {
  summary: string;
  keyFindings: string[];
  recommendedAction: string;
  customerDraftMessage?: string;
  citedTaskIds: string[];
  aiMode: AiMode;
}

export interface Ticket {
  ticket_id: string;
  session_id: string;
  channel: TicketChannel;
  severity: TicketSeverity;
  playbook_type: PlaybookType;
  status: TicketStatus;
  subject_ref_id: string;
  title: string;
  description: string;
  decision_brief_json: DecisionBrief | null;
  created_at: string;
}

export interface Run {
  run_id: string;
  session_id: string;
  ticket_id: string;
  playbook_type: PlaybookType;
  /**
   * Free-text trigger origin, e.g. 'EVENT_DUPLICATE_ID', 'ESTATE_INTAKE',
   * 'SOC_INSIDER_THREAT_ALERT', 'POST_MORTEM_DRAINING_ALERT'. Kept as `string` on purpose.
   */
  trigger_source: string;
  initiated_role: ActorRole;
  status: RunStatus;
  parent_run_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  task_id: string;
  session_id: string;
  run_id: string;
  ticket_id: string;
  task_type: TaskType;
  step_order: number | null;
  depends_on_task_id: string | null;
  status: TaskStatus;
  requested_by_role: ActorRole;
  sensitivity_level: SensitivityLevel;
  idempotency_key: string;
  ai_spec_json: Record<string, unknown> | null;
  compiled_finql: string | null;
  input_payload: Record<string, unknown> | null;
  result_payload: Record<string, unknown> | null;
  error_code: string | null;
  error_message: string | null;
  attempt_count: number;
  max_retries: number;
  lease_owner: string | null;
  lease_expires_at: string | null;
  latency_ms: number | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface SagaStep {
  step_id: string;
  session_id: string;
  run_id: string;
  step_index: number;
  action_name: string;
  compensate_action: string | null;
  status: SagaStepStatus;
  task_id: string | null;
  idempotency_key: string;
  result_json: Record<string, unknown> | null;
  error_code: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface Approval {
  approval_id: string;
  session_id: string;
  run_id: string;
  ticket_id: string;
  approver_id: string;
  approver_role: ActorRole;
  decision: 'APPROVED' | 'REJECTED' | 'ESCALATE_TO_RISK' | 'SUBMIT_TO_HQ_LEGAL';
  approved_plan_json: string[];
  idempotency_key: string;
  note: string | null;
  signed_at: string;
}

export interface CustomerHandoff {
  handoff_id: string;
  session_id: string;
  token_hash: string;
  demo_handoff_token: string | null;
  run_id: string;
  master_cif_id: string;
  target_account_id: string;
  source_account_id: string;
  status: HandoffStatus;
  new_phone_input: string | null;
  otp_verified: boolean;
  biometric_verified: boolean;
  failed_attempts: number;
  expires_at: string;
  completed_at: string | null;
}

export interface AuditLog {
  audit_id: string;
  session_id: string;
  run_id: string;
  task_id: string | null;
  actor_type:
    | 'AGENT_1'
    | 'WORKER_FINQL'
    | 'HUMAN_STAFF'
    | 'AGENT_2_SAGA'
    | 'CUSTOMER_HANDOFF'
    | 'TTL_REAPER'
    | 'SERIALIZER_RBAC';
  actor_id: string;
  /**
   * Free-text audit action, e.g. 'FINQL_OK', 'VISION_OK', 'ESTATE_INTAKE',
   * 'SOC_INSIDER_THREAT_ALERT', 'POST_MORTEM_DRAINING_ALERT'. Kept as `string` on purpose.
   */
  action: string;
  detail_json: Record<string, unknown>;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
}

export interface PolicyEvaluationResult {
  tier: 'HARD_BLOCKER' | 'AUTO_ESCALATE_ATO' | 'HUMAN_APPROVAL_REQUIRED';
  allowedToExecute: boolean;
  blockers: string[];
  deterministicRules: string[];
  recommendedAction: string;
  atoRiskScore?: number;
}

/** PB4 HTKH estate advisory: exactly 3 blocks (internal alert, asset/obligation table, family draft). */
export interface HtkhEstateAdvisory {
  internalUrgentAlert: {
    postMortemDrainingDetected: boolean;
    autoDebitCountPending: number;
    headline: string;
  };
  assetAndObligationTable: {
    walletBalanceVnd: number;
    savingsBalanceVnd: number;
    /** One entry per EstateObligationCategory (all 4), including empty groups. */
    obligationGroups: Array<{ category: EstateObligationCategory; totalVnd: number; itemCount: number }>;
    projectedNetEstateVnd: number;
  };
  familyCondolenceDraft: {
    greeting: string;
    body: string;
    nextSteps: string[];
    aiMode: AiMode;
  };
}
