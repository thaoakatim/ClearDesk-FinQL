import { z } from 'zod';
import { ESTATE_PHASE2_TRIGGER } from '@shared/types';
import type { EstateSettlementEvidence, PlaybookType, PolicyEvaluationResult, Run, Task } from '@shared/types';
import { evaluatePolicy, type BillOcrContext, type PolicyContext } from './policy-engine';
import { readVisionPayload } from './vision-payload';

/**
 * Facts derived from a run's stored tasks. GET /runs/:id and the approve route both call
 * `evaluateRunPolicy`, so the policy the approver sees is the policy the server enforces.
 */

export type FinqlResultKind = 'IDENTITY_CLUSTER' | 'RECONCILE_TXN' | 'TRACE_MONEY_TRAIL' | 'AUDIT_ESTATE_CLAIM';

/** The FinQL result each playbook's policy and Saga are built from. */
export const EVIDENCE_KIND_BY_PLAYBOOK: Readonly<Record<PlaybookType, FinqlResultKind>> = {
  PLAYBOOK_1_CONSOLIDATION: 'IDENTITY_CLUSTER',
  PLAYBOOK_2_RECONCILE: 'RECONCILE_TXN',
  PLAYBOOK_3_SCAM_FREEZE: 'TRACE_MONEY_TRAIL',
  PLAYBOOK_4_ESTATE: 'AUDIT_ESTATE_CLAIM',
};

/** Classifies a stored result by shape; FinQL Console tasks carry no ai_spec_json to read the kind from. */
export function classifyFinqlResult(payload: Record<string, unknown> | null): FinqlResultKind | null {
  if (!payload) return null;
  if (Array.isArray(payload.accounts) && Array.isArray(payload.matchedCifIds)) return 'IDENTITY_CLUSTER';
  if (payload.reconciliationStatus === 'FOUND' || payload.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
    return 'RECONCILE_TXN';
  }
  if (Array.isArray(payload.edges) && Array.isArray(payload.flaggedAccountIds)) return 'TRACE_MONEY_TRAIL';
  if (Array.isArray(payload.obligations) && Array.isArray(payload.postDateTransactions)) return 'AUDIT_ESTATE_CLAIM';
  return null;
}

/**
 * Latest SUCCEEDED FinQL task whose result matches the playbook. A Copilot question that ran a
 * different query kind on the same run never replaces the evidence the policy is built from.
 */
export function latestEvidenceTask(tasks: readonly Task[], playbook: PlaybookType): Task | null {
  const kind = EVIDENCE_KIND_BY_PLAYBOOK[playbook];
  for (let i = tasks.length - 1; i >= 0; i--) {
    const t = tasks[i];
    if (t.task_type === 'FINQL_QUERY' && t.status === 'SUCCEEDED' && classifyFinqlResult(t.result_payload) === kind) {
      return t;
    }
  }
  return null;
}

// Shape check only; the Phase 2 policy validates dates, the 15-day notice and the 100% share total.
const ConfirmedEstateEvidenceSchema = z.object({
  noticeStartDate: z.string().max(40),
  notarizedDate: z.string().max(40),
  heirs: z
    .array(
      z.object({
        fullName: z.string().min(1).max(120),
        nationalId: z.string().max(20),
        sharePercent: z.number(),
      }),
    )
    .min(1)
    .max(20),
});

export interface ConfirmedEstateEvidence {
  taskId: string;
  evidence: EstateSettlementEvidence;
}

/**
 * PB4 Phase 2 evidence: the notarized heir agreement a human confirmed after OCR. It is read from
 * `result_payload.confirmedEvidence` of the latest SUCCEEDED VISION_FORENSICS task (written by the
 * OCR confirm step). Unconfirmed OCR output is never used.
 */
export function findConfirmedEstateEvidence(tasks: readonly Task[]): ConfirmedEstateEvidence | null {
  for (let i = tasks.length - 1; i >= 0; i--) {
    const t = tasks[i];
    if (t.task_type !== 'VISION_FORENSICS' || t.status !== 'SUCCEEDED') continue;
    const parsed = ConfirmedEstateEvidenceSchema.safeParse(t.result_payload?.confirmedEvidence);
    if (parsed.success) return { taskId: t.task_id, evidence: parsed.data };
  }
  return null;
}

/** Transaction id of a stored RECONCILE TXN result (FOUND or NOT_FOUND_IN_LEDGER). */
function reconciledTxnId(payload: Record<string, unknown>): string | null {
  if (payload.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
    return typeof payload.txn_id === 'string' ? payload.txn_id : null;
  }
  const record = payload.record;
  if (payload.reconciliationStatus === 'FOUND' && record && typeof record === 'object' && 'txn_id' in record) {
    return typeof record.txn_id === 'string' ? record.txn_id : null;
  }
  return null;
}

/**
 * PB2 (O3): the bill a staff member confirmed for `txnId`, from the latest SUCCEEDED (confirmed)
 * VISION_FORENSICS task whose confirmed txnId matches. Unconfirmed OCR output is never used.
 */
export function findConfirmedBillOcr(tasks: readonly Task[], txnId: string): BillOcrContext | null {
  const wanted = txnId.trim().toUpperCase();
  for (let i = tasks.length - 1; i >= 0; i--) {
    const t = tasks[i];
    if (t.task_type !== 'VISION_FORENSICS' || t.status !== 'SUCCEEDED') continue;
    const payload = readVisionPayload(t.result_payload, t.task_id);
    const confirmed = payload?.confirmedFields;
    if (!payload || confirmed?.target !== 'PB2_BILL' || confirmed.txnId.trim().toUpperCase() !== wanted) continue;
    return {
      txnId: confirmed.txnId,
      claimedAmountVnd: confirmed.claimedAmountVnd,
      visualAnomalyScore: payload.visualAnomalyScore,
      ocrMode: payload.ocrMode,
    };
  }
  return null;
}

export type EstatePhase = 'PHASE_1' | 'PHASE_2';

export interface RunPolicyView {
  evidenceTask: Task | null;
  /** null until the playbook's FinQL evidence exists (approval then fails closed). */
  policy: PolicyEvaluationResult | null;
  /** PB4 only: Phase 2 once confirmed notarized evidence exists, else Phase 1. */
  estatePhase: EstatePhase | null;
  estateEvidence: ConfirmedEstateEvidence | null;
}

/**
 * Whether a run drives its ticket's status. Root runs do; PB3 child runs share the parent's ticket and
 * never move it. The PB4 Phase 2 run is the exception: it finishes the estate case, so it settles the ticket.
 */
export function runOwnsTicket(run: Pick<Run, 'parent_run_id' | 'trigger_source'>): boolean {
  return run.parent_run_id === null || run.trigger_source === ESTATE_PHASE2_TRIGGER;
}

/** Policy shown on a Phase 2 run until staff have confirmed the notarized agreement after OCR. */
const PHASE2_AWAITING_EVIDENCE: PolicyEvaluationResult = {
  tier: 'HARD_BLOCKER',
  allowedToExecute: false,
  blockers: [
    'Chưa có văn bản công chứng được nhân viên xác nhận sau khi quét OCR, nên chưa thể trình Hội sở hoặc ký chi trả thừa kế.',
  ],
  deterministicRules: [
    'Chi trả thừa kế không hoàn lại được: cần văn bản thỏa thuận phân chia di sản đã công chứng (niêm yết từ 15 ngày trở lên), được HTKH tuyến dưới xác nhận sau khi quét OCR, rồi HTKH tuyến dưới trình và Hội sở ký duyệt.',
  ],
  recommendedAction: 'Tải văn bản công chứng lên, kiểm tra các ô đã đọc rồi bấm xác nhận.',
  errorCodes: ['ERR_OCR_NOT_CONFIRMED'],
};

export function evaluateRunPolicy(
  run: Pick<Run, 'playbook_type' | 'trigger_source'>,
  tasks: readonly Task[],
): RunPolicyView {
  const evidenceTask = latestEvidenceTask(tasks, run.playbook_type);
  const isEstate = run.playbook_type === 'PLAYBOOK_4_ESTATE';
  const isPhase2Run = isEstate && run.trigger_source === ESTATE_PHASE2_TRIGGER;
  const estateEvidence = isEstate ? findConfirmedEstateEvidence(tasks) : null;

  const context: PolicyContext = {};
  if (estateEvidence) context.estateSettlement = estateEvidence.evidence;
  if (run.playbook_type === 'PLAYBOOK_2_RECONCILE' && evidenceTask?.result_payload) {
    const txnId = reconciledTxnId(evidenceTask.result_payload);
    const billOcr = txnId ? findConfirmedBillOcr(tasks, txnId) : null;
    if (billOcr) context.billOcr = billOcr;
  }

  // A Phase 2 run must never fall back to the Phase 1 policy: approving it would hold the estate again.
  const awaitingEvidence = isPhase2Run && !estateEvidence;
  const policy = !evidenceTask?.result_payload
    ? null
    : awaitingEvidence
      ? PHASE2_AWAITING_EVIDENCE
      : evaluatePolicy(run.playbook_type, evidenceTask.result_payload, context);
  return {
    evidenceTask,
    policy,
    estatePhase: isEstate ? (estateEvidence || isPhase2Run ? 'PHASE_2' : 'PHASE_1') : null,
    estateEvidence,
  };
}
