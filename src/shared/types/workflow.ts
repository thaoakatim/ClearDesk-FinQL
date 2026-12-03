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

/**
 * One text of a Decision Brief that is written on its own request to the model, with the mode that wrote it.
 * Each part falls back to its own fixed template, so a brief can mix a model summary with a template explanation.
 */
export interface BriefPart {
  text: string;
  aiMode: AiMode;
}

export interface DecisionBrief {
  summary: string;
  keyFindings: string[];
  recommendedAction: string;
  customerDraftMessage?: string;
  /**
   * PB3: what happened to the money and what the system proposes and why, for the staff member (2–4 sentences in
   * plain Vietnamese). Absent on the other playbooks and on briefs written before this field existed.
   */
  explanation?: BriefPart;
  /**
   * PB1 and PB3: a suggested message to the customer (PB3: a reassurance that promises no recovery, reminds the
   * customer not to share an OTP and says what MoMo is doing). Absent on the other playbooks.
   */
  reassurance?: BriefPart;
  citedTaskIds: string[];
  /** Mode of the `summary`. The other parts carry their own mode. */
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

/**
 * `trigger_source` of the PB4 child run that carries Phase 2 (notarized agreement, Tier 1 submission,
 * Tier 2 signature) of an estate whose Phase 1 run is already COMPLETED. Created by
 * POST /api/runs/:parentRunId/estate-phase2.
 */
export const ESTATE_PHASE2_TRIGGER = 'ESTATE_PHASE2';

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
  /**
   * Set on a retry run: the ROLLED_BACK run it replaces (same ticket, playbook, parent and trigger).
   * A retry is a new attempt, not a child: it owns the ticket exactly like the run it replaces.
   */
  retry_of_run_id: string | null;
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
  /** Retry backoff: not claimed before this instant (null = claimable now). Optional for older fixtures. */
  next_attempt_at?: string | null;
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

export type EstateOutboxKind = 'BALANCE_CONFIRMATION' | 'FAMILY_NOTICE' | 'SETTLEMENT_NOTICE';

export type EstateOutboxStatus = 'PENDING' | 'RELEASED';

/**
 * PB4 Transactional Outbox row. Phase 1 drafts are written PENDING in the same transaction
 * as Saga Step 3 and only Step 4 flips them to RELEASED (after Steps 1–3 SUCCEEDED).
 */
export interface EstateOutboxEntry {
  outbox_id: string;
  session_id: string;
  run_id: string;
  kind: EstateOutboxKind;
  payload_json: Record<string, unknown>;
  status: EstateOutboxStatus;
  idempotency_key: string;
  created_at: string;
  released_at: string | null;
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

/** PB4 Policy-as-Code codes. The first two hard-block Phase 2; the third is a non-blocking warning. */
export type EstatePolicyCode =
  | 'ERR_LEGAL_NOTICE_UNDER_15D' // Điều 59 Luật Công chứng 2024
  | 'ERR_LEGAL_SHARE_MISMATCH' // Điều 650–651 BLDS 2015
  | 'ERR_PENDING_DISPUTE_HOLD' // Group 4 dispute still open
  | 'ERR_OCR_NOT_CONFIRMED'; // Phase 2 run opened, notarized agreement not yet confirmed by staff

/** PB1 Policy-as-Code codes. */
export type Pb1PolicyCode = 'ERR_IDENTITY_MATCH_BELOW_75'; // personal-identity match must be > 75%
/** Every machine code a policy result can carry in `errorCodes` (the sentences never contain them). */
export type PolicyErrorCode = EstatePolicyCode | Pb1PolicyCode | 'ERR_CONSOLIDATION_PLAN_UNRESOLVED';

/** PB1 consolidation needs a personal-identity match strictly above this percentage. */
export const IDENTITY_MATCH_MIN_EXCLUSIVE = 75;

/** Non-blocking policy findings: PB4 dispute hold, PB2 bill amount that differs from the ledger (O3). */
export type PolicyWarningCode = EstatePolicyCode | 'AMOUNT_MISMATCH';

export interface PolicyWarning {
  code: PolicyWarningCode;
  message: string;
}

/** Recommendation to open a child run on another playbook (created by a human via the escalate route). */
export interface PolicyEscalation {
  targetPlaybook: PlaybookType;
  trigger: 'POST_MORTEM_DRAINING_ALERT';
  reason: string;
  suspiciousTxnIds: string[];
  totalOutflowVnd: number;
}

/** PB4 settlement maths (Điều 615 BLDS 2015): deducted = min(authorized_partner_loans, total_estate_assets). */
export interface EstateSettlementPlan {
  totalEstateAssetsVnd: number;
  authorizedPartnerLoansVnd: number;
  /** `CAP_DEBT_TO_ESTATE` result. */
  deductedDebtVnd: number;
  /** True when authorized loans exceeded the estate and the deduction was capped. */
  capApplied: boolean;
  /** Open Group 4 dispute amount kept in `wallet_balances.hold_vnd`; never blocks the undisputed payout. */
  holdVnd: number;
  netPayoutVnd: number;
}

export interface PolicyEvaluationResult {
  tier: 'HARD_BLOCKER' | 'AUTO_ESCALATE_ATO' | 'HUMAN_APPROVAL_REQUIRED';
  allowedToExecute: boolean;
  blockers: string[];
  deterministicRules: string[];
  recommendedAction: string;
  atoRiskScore?: number;
  /** PB4 / PB1: machine-readable codes for `blockers` (same order). */
  errorCodes?: PolicyErrorCode[];
  /** PB1: personal-identity match of the cluster, 0–100 (must be > 75 to consolidate). */
  identityMatchScore?: number;
  /** PB4: non-blocking findings such as ERR_PENDING_DISPUTE_HOLD. */
  warnings?: PolicyWarning[];
  /** PB4 Phase 1: set when POST_MORTEM_DRAINING_ALERT recommends a PB3 child run. */
  escalation?: PolicyEscalation;
  /** PB4: projected (Phase 1) or enforced (Phase 2) settlement numbers. */
  estateSettlement?: EstateSettlementPlan;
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
