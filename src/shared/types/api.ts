import type { ActorRole, StaffRole } from './rbac';
import type {
  AiMode,
  Approval,
  AuditLog,
  CustomerHandoff,
  EstateOutboxEntry,
  HtkhEstateAdvisory,
  PlaybookType,
  PolicyEvaluationResult,
  Run,
  RunStatus,
  SagaStep,
  Task,
  TaskStatus,
  Ticket,
  TicketChannel,
  TicketSeverity,
  TicketStatus,
} from './workflow';

/**
 * GET /api/tickets item (H11): the ticket plus its most recent top-level run
 * (`parent_run_id IS NULL`). PB3 child runs are reached from the parent's `childRuns`.
 */
export interface TicketListItem extends Ticket {
  latest_run_id: string | null;
}

export interface ListTicketsResponse {
  tickets: TicketListItem[];
}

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

export interface CreateTicketResponse {
  ticketId: string;
  runId: string;
  taskId: string;
  aiMode: AiMode;
}

export interface WalletDirectoryItem {
  account_id: string;
  holder_name: string;
  phone: string;
  status: string;
  has_recent_outbound: boolean;
}

export interface ListWalletsResponse {
  wallets: WalletDirectoryItem[];
}

export interface CustomerDirectoryWallet {
  account_id: string;
  phone: string;
  status: string;
  device_fingerprint: string;
  is_recycled_sim: boolean;
  ato_risk_score: number;
  available_vnd: number;
  paylater_debt_vnd: number;
  savings_pending_withdrawal_vnd: number;
}

export interface CustomerDirectoryItem {
  cif_id: string;
  full_name: string;
  national_id_12: string;
  kyc_tier: string;
  wallets: CustomerDirectoryWallet[];
}

export interface ListCustomersResponse {
  customers: CustomerDirectoryItem[];
}

export interface ConfirmTraceTargetResponse {
  runId: string;
  confirmed: true;
  deduplicated: boolean;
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

/** POST /api/finql/explain: the plain-language explanation of the result of one FinQL Console task. */
export interface FinqlExplainRequest {
  runId: string;
  taskId: string;
}

export interface FinqlExplainResponse {
  answer: string;
  /** `fallback` means the fixed sentence, not a model. */
  aiMode: AiMode;
  citedTaskIds: string[];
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

/** POST /api/runs/:runId/estate-phase2 (no body). 201 when created, 200 when the parent already had its Phase 2 run. */
export interface OpenEstatePhase2Response {
  parentRunId: string;
  /** PB4 child run (`trigger_source = ESTATE_PHASE2`, `parent_run_id = parentRunId`). */
  childRunId: string;
  /** AUDIT ESTATE_CLAIM task queued on the child run (evidence for the Phase 2 policy). */
  auditTaskId: string | null;
  deduplicated: boolean;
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

/** POST /api/runs/:runId/rerun-evidence (no body, 201): the run's failed evidence query, queued again. */
export interface RerunEvidenceResponse {
  runId: string;
  taskId: string;
  /** Status of the new task after the route waited for it (≤ 3s). */
  taskStatus: TaskStatus;
}

/** GET /api/audit/verify: the session's audit hash chain recomputed on the server. */
export interface AuditVerifyResponse {
  valid: boolean;
  count: number;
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
  /**
   * PB4 only: the 3-block HTKH advisory stored by the run's latest COPILOT_SYNTHESIS task (H5).
   * GET never calls a model; null until the synthesis task has finished.
   */
  estateAdvisory?: HtkhEstateAdvisory | null;
  /** OCR results of this run, oldest first, masked for the viewer role (O2–O6). */
  visionResults?: VisionResult[];
  /** ROLLED_BACK run: the retry run opened for the same ticket (`retry_of_run_id` = this run). */
  retryRun?: ChildRunSummary | null;
  /** True when the evidence query dead-lettered and POST /runs/:id/rerun-evidence would queue it again. */
  evidenceRerunAvailable?: boolean;
  /** PB4 only: masked subject identity for verifying death certificate fields. */
  estateSubject?: { cifId: string; fullName: string; nationalId: string } | null;
}

// -----------------------------------------------------------------------------
// OCR / Vision (Batch 4.5 Group B). OCR output is a suggestion only: nothing reaches FinQL or the
// policy engine until a staff member confirms the fields (POST /runs/:runId/vision/:taskId/confirm).
// -----------------------------------------------------------------------------

/** Document being read. PB2 runs accept PB2_BILL; PB4 runs accept PB4_*; other playbooks reject OCR (409). */
export type VisionTarget = 'PB2_BILL' | 'PB4_DEATH_CERT' | 'PB4_NOTARIZED';

/** 1-click synthetic samples served from `public/samples/<id>.png` (allowlist, server-side registry). */
export type VisionSampleId =
  | 'fake-bill-edited'
  | 'napas-timeout-bill'
  | 'death-certificate-sample'
  | 'notarized-estate-sample'
  | 'notarized-estate-short-notice';

export type VisionImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

/**
 * MODEL: a real provider (Bedrock / Gemini) read the image.
 * SAMPLE_CANNED: AI unavailable, a registered sample returns its stored ground truth.
 * MANUAL_ENTRY: AI unavailable (or unreadable output) for an uploaded image: fields are empty and
 * must be typed by staff. Never shows made-up values as if they were read from the user's image.
 */
export type OcrMode = 'MODEL' | 'SAMPLE_CANNED' | 'MANUAL_ENTRY';

export type VisionStatus = 'PENDING_CONFIRMATION' | 'CONFIRMED';

/**
 * POST /api/runs/:runId/vision. Exactly one image source: `sampleId`, or `imageBase64` + `mimeType`
 * (raw base64 without a `data:` prefix, at most 3MB decoded; PNG/JPEG/WEBP checked by magic bytes).
 */
export interface VisionAnalyzeRequest {
  target: VisionTarget;
  sampleId?: VisionSampleId;
  imageBase64?: string;
  mimeType?: VisionImageMimeType;
}

export interface BillOcrFields {
  target: 'PB2_BILL';
  /** Must match ^TXN-[A-Z0-9-]{3,60}$ to be confirmed; '' when it has to be typed. */
  txnId: string;
  claimedAmountVnd: number | null;
}

export interface DeathCertificateOcrFields {
  target: 'PB4_DEATH_CERT';
  /** Must equal the ticket's subject_ref_id (else ERR_OCR_SUBJECT_MISMATCH). */
  subjectRef: string;
  /** YYYY-MM-DD; once confirmed it is the EFFECTIVE_DATE of AUDIT ESTATE_CLAIM. */
  deathDate: string;
  fullName?: string;
  dateOfBirth?: string;
  nationalId?: string;
  hometown?: string;
  placeOfDeath?: string;
}

export interface NotarizedAgreementOcrFields {
  target: 'PB4_NOTARIZED';
  subjectRef: string;
  /** YYYY-MM-DD start of the public notice (Điều 59 Luật Công chứng 2024). */
  noticeStartDate: string;
  /** YYYY-MM-DD notarization date. */
  notarizedDate: string;
  heirs: Array<{ fullName: string; nationalId: string; sharePercent: number }>;
}

export type VisionOcrFields = BillOcrFields | DeathCertificateOcrFields | NotarizedAgreementOcrFields;

/** Registered sample read by a real model: comparison with the stored ground truth (field names only). */
export interface VisionSampleCheck {
  matchesGroundTruth: boolean;
  mismatchedFields: string[];
}

/** One OCR attempt (a VISION_FORENSICS task). Returned by the analyze and confirm routes and listed in RunDetailResponse. */
export interface VisionResult {
  runId: string;
  taskId: string;
  target: VisionTarget;
  sampleId: VisionSampleId | null;
  ocrMode: OcrMode;
  /** True when ocrMode is MANUAL_ENTRY: the UI must show an empty entry form. */
  requiresManualEntry: boolean;
  status: VisionStatus;
  /** Provider that produced `fields` ('fallback' for SAMPLE_CANNED and MANUAL_ENTRY). */
  aiMode: AiMode;
  /** What OCR read; empty strings / null / [] when requiresManualEntry. */
  fields: VisionOcrFields;
  /** Fields a staff member confirmed (possibly corrected). Only these feed FinQL and the policy engine. */
  confirmedFields: VisionOcrFields | null;
  /** 0–100 visual tampering signal. A secondary hint only: a Fake Bill verdict always comes from the ledger. */
  visualAnomalyScore: number | null;
  /** Display-only model note, at most 200 chars. Untrusted text: never sent to an LLM. */
  notes: string | null;
  sampleCheck: VisionSampleCheck | null;
  /** FinQL task created on confirmation: PB2 RECONCILE TXN, PB4 death certificate AUDIT ESTATE_CLAIM. */
  followUpTaskId: string | null;
  /** PB2: confirmed claimed amount differs from the ledger record (AMOUNT_MISMATCH); null until reconciled or when NOT_FOUND_IN_LEDGER. */
  amountMismatch: boolean | null;
  /** SHA-256 of the image bytes (the bytes themselves are never stored). */
  imageSha256: string;
  imageBytes: number;
  createdAt: string;
  confirmedAt: string | null;
  /** Persona id of the confirming staff member. */
  confirmedBy: string | null;
}

export type VisionAnalyzeResponse = VisionResult;

/** POST /api/runs/:runId/vision/:taskId/confirm. `fields.target` must equal the task's target. */
export interface VisionConfirmRequest {
  fields: VisionOcrFields;
}

export type VisionConfirmResponse = VisionResult;

// -----------------------------------------------------------------------------
// Persona switch audit (H14-e)
// -----------------------------------------------------------------------------

/**
 * POST /api/runs/:runId/actor-switch, sent with the CURRENT (outgoing) persona headers. Consecutive
 * switches on one run within 5 seconds are merged into a single ROLE_SWITCHED audit row.
 */
export interface ActorSwitchRequest {
  toPersonaId: string;
}

export interface ActorSwitchResponse {
  runId: string;
  from: { personaId: string; role: StaffRole };
  to: { personaId: string; role: StaffRole };
  /** True when this switch was merged into a pending one (still inside the 5-second window). */
  coalesced: boolean;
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
    /** Providers tried in order (H13), e.g. ['bedrock', 'gemini', 'fallback']. */
    aiProviderChain?: AiMode[];
    /** Provider that answered the most recent AI call since start; null before the first call. */
    aiLastAnsweredBy?: AiMode | null;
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
        /**
         * Set on `FAILED` when the cause is known (e.g. `ERR_FINQL_OUT_OF_TICKET_SCOPE`,
         * `ERR_FINQL_MUTATION_FORBIDDEN`, `ERR_TASK_NOT_FINISHED`). Optional: older clients ignore it.
         */
        errorCode?: string;
        /**
         * Set to true on `COMPLETED` when Copilot refused an out-of-scope question; `answer` is then a
         * fixed notice with no citation. Optional: older clients ignore it.
         */
        outOfScope?: boolean;
      };
    }
  | { type: 'run.updated'; payload: Run }
  | { type: 'audit.appended'; payload: AuditLog }
  /** Sent to every open stream right before a graceful shutdown closes it (H7). */
  | { type: 'server.shutdown'; payload: { reason: string } };

export type CloseRunOutcome = 'RESOLVED_NO_ISSUE' | 'CANNOT_COMPLETE' | 'CANCELLED_DRAFT';

export interface CloseRunRequest {
  outcome: CloseRunOutcome;
  note?: string;
}

export interface CloseRunResponse {
  runId: string;
  status: RunStatus;
  ticketStatus: TicketStatus;
  outcome: CloseRunOutcome;
  deduplicated: boolean;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
    /** Correlates the response with the server log line (always set on 500). */
    requestId?: string;
  };
}
