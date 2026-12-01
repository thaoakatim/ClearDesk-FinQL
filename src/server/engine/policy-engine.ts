import type {
  EstateAuditResult,
  EstateObligation,
  EstateObligationCategory,
  EstatePolicyCode,
  EstateSettlementEvidence,
  EstateSettlementPlan,
  HtkhEstateAdvisory,
  IdentityClusterAccount,
  IdentityClusterResult,
  MoneyTrailGraph,
  OcrMode,
  PlaybookType,
  PolicyEvaluationResult,
  PolicyWarning,
  Transaction3WayRecord,
  Transaction3WayResult,
} from '@shared/types';
import { synthesizeFamilyCondolenceDraft } from '@server/ai/copilot-agent';

/** PB2 bill fields a staff member confirmed after OCR, for the reconciled transaction (O3). */
export interface BillOcrContext {
  txnId: string;
  claimedAmountVnd: number | null;
  visualAnomalyScore: number | null;
  /** How the fields were obtained (AI reading, stored sample, or typed by hand). */
  ocrMode: OcrMode;
}

/**
 * Optional evidence. When `estateSettlement` is present, PB4 is evaluated as Phase 2. `billOcr` adds
 * the confirmed bill to PB2 as secondary findings; the PB2 verdict itself always comes from the ledger.
 */
export interface PolicyContext {
  estateSettlement?: EstateSettlementEvidence;
  billOcr?: BillOcrContext;
}

/** PB2: a visual tampering score at or above this is shown as a secondary signal (never a verdict). */
export const VISUAL_ANOMALY_SIGNAL_THRESHOLD = 70;

const OCR_SOURCE_LABEL: Record<OcrMode, string> = {
  MODEL: 'AI đọc ảnh',
  SAMPLE_CANNED: 'Ảnh mẫu',
  MANUAL_ENTRY: 'nhập tay',
};

interface PolicyFindings {
  rules: string[];
  warnings: PolicyWarning[];
}

/**
 * PB2 findings from the confirmed bill: AMOUNT_MISMATCH (warning; the Saga uses the ledger amount)
 * and a high visual anomaly score (secondary signal only). Applies only to the reconciled txn.
 */
function billOcrFindings(recon: Transaction3WayResult, ocr: BillOcrContext | undefined): PolicyFindings {
  const findings: PolicyFindings = { rules: [], warnings: [] };
  if (!ocr) return findings;
  const txnId = recon.reconciliationStatus === 'FOUND' ? recon.record.txn_id : recon.txn_id;
  if (ocr.txnId.trim().toUpperCase() !== txnId.trim().toUpperCase()) return findings;

  if (recon.reconciliationStatus === 'FOUND' && ocr.claimedAmountVnd !== null) {
    const ledger = recon.record.amount_vnd;
    if (ocr.claimedAmountVnd !== ledger) {
      findings.warnings.push({
        code: 'AMOUNT_MISMATCH',
        message: `AMOUNT_MISMATCH: số tiền trên bill ${formatVnd(ocr.claimedAmountVnd)} khác số tiền Sổ cái ${formatVnd(ledger)} của giao dịch ${txnId}.`,
      });
      findings.rules.push(
        `Saga dùng số tiền Sổ cái ${formatVnd(ledger)}, không dùng số tiền đọc từ bill (${formatVnd(ocr.claimedAmountVnd)}).`,
      );
    } else {
      findings.rules.push(`Số tiền trên bill đã xác nhận (${formatVnd(ledger)}) khớp Sổ cái.`);
    }
  }

  const score = ocr.visualAnomalyScore;
  if (score !== null && score >= VISUAL_ANOMALY_SIGNAL_THRESHOLD) {
    const source = OCR_SOURCE_LABEL[ocr.ocrMode];
    findings.rules.push(
      recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER'
        ? `Tín hiệu phụ: điểm bất thường hình ảnh ${score}/100 (${source}) — chỉ để tham khảo; kết luận Fake Bill dựa trên NOT_FOUND_IN_LEDGER của Sổ cái, không dựa trên ảnh.`
        : `Tín hiệu phụ: điểm bất thường hình ảnh ${score}/100 (${source}) — chỉ để tham khảo; giao dịch có trong Sổ cái nên ảnh không đủ để kết luận Fake Bill.`,
    );
  }
  return findings;
}

/** Appends findings; without any the result is returned unchanged (same object, no `warnings` key). */
function withFindings(result: PolicyEvaluationResult, findings: PolicyFindings): PolicyEvaluationResult {
  if (findings.rules.length === 0 && findings.warnings.length === 0) return result;
  return {
    ...result,
    deterministicRules: [...result.deterministicRules, ...findings.rules],
    ...(findings.warnings.length > 0 ? { warnings: [...(result.warnings ?? []), ...findings.warnings] } : {}),
  };
}

// =============================================================================
// Saga inputs derived from FinQL results. The policy text and the Saga use the same
// functions, so the approver sees exactly which wallets and which action will run.
// =============================================================================

export interface ConsolidationPlan {
  masterCifId: string;
  sourceAccountId: string;
  targetAccountId: string;
  amountVnd: number;
}

export type ConsolidationPlanResult =
  | { ok: true; plan: ConsolidationPlan }
  | { ok: false; code: 'ERR_CONSOLIDATION_PLAN_UNRESOLVED'; reason: string };

/**
 * A legacy wallet is the one on a recycled SIM, or registered with a 9-digit CMND. In the Sandbox the
 * CMND lives on the CIF (both wallets share it), so `is_recycled_sim` is what separates them there.
 */
function isLegacyWallet(acc: IdentityClusterAccount): boolean {
  return acc.is_recycled_sim || /^\d{9}$/.test(acc.national_id ?? '');
}

/**
 * PB1 Soft-Consolidation: source = the only legacy wallet, target = the other ACTIVE wallet of the same
 * CIF, amount = the source's available balance. Anything else is ambiguous and never guessed.
 */
export function deriveConsolidationPlan(cluster: IdentityClusterResult): ConsolidationPlanResult {
  const active = (cluster.accounts ?? []).filter((a) => a.status === 'ACTIVE');
  if (active.length !== 2) {
    return {
      ok: false,
      code: 'ERR_CONSOLIDATION_PLAN_UNRESOLVED',
      reason: `Cần đúng 2 ví ACTIVE để hợp nhất, tìm thấy ${active.length} ví.`,
    };
  }
  if (active[0].cif_id !== active[1].cif_id) {
    return {
      ok: false,
      code: 'ERR_CONSOLIDATION_PLAN_UNRESOLVED',
      reason: 'Hai ví không cùng một Master CIF — không hợp nhất chéo chủ thể.',
    };
  }
  const legacy = active.filter(isLegacyWallet);
  if (legacy.length !== 1) {
    return {
      ok: false,
      code: 'ERR_CONSOLIDATION_PLAN_UNRESOLVED',
      reason: 'Không xác định được duy nhất ví cũ (SIM thu hồi / CMND 9 số) làm ví nguồn.',
    };
  }
  const source = legacy[0];
  const target = active.find((a) => a.account_id !== source.account_id)!;
  return {
    ok: true,
    plan: {
      masterCifId: source.cif_id,
      sourceAccountId: source.account_id,
      targetAccountId: target.account_id,
      amountVnd: Math.max(0, source.available_vnd),
    },
  };
}

/** PB3 freeze targets: flagged money-trail accounts, never the traced root (the victim). */
export function freezeCandidates(graph: Pick<MoneyTrailGraph, 'rootAccountId' | 'flaggedAccountIds'>): string[] {
  const root = graph.rootAccountId?.trim().toUpperCase();
  return [...new Set(graph.flaggedAccountIds ?? [])].filter((id) => id.trim().toUpperCase() !== root);
}

export type ReconcileAction = 'RETRY_SETTLEMENT' | 'REFUND';

/**
 * PB2 money stuck between Wallet and NAPAS: TIMEOUT_68 means the switch may still settle, so the
 * settlement is retried to the merchant; FAILED means it never will, so the customer is refunded.
 * Anything already settled or refunded needs no Core write.
 */
export function decideReconcileAction(record: Transaction3WayRecord): ReconcileAction | null {
  if (record.wallet_ledger_status !== 'DEBITED') return null;
  if (record.bank_switch_status === 'TIMEOUT_68') return 'RETRY_SETTLEMENT';
  if (record.bank_switch_status === 'FAILED') return 'REFUND';
  return null;
}

export function evaluatePolicy(
  playbook: PlaybookType,
  rawResult: Record<string, unknown>,
  context: PolicyContext = {},
): PolicyEvaluationResult {
  if (playbook === 'PLAYBOOK_1_CONSOLIDATION') {
    const cluster = rawResult as unknown as IdentityClusterResult;
    const accounts = cluster.accounts ?? [];
    const maxAto = accounts.reduce((acc, a) => Math.max(acc, a.ato_risk_score ?? 0), 0);

    if (maxAto > 80) {
      return {
        tier: 'AUTO_ESCALATE_ATO',
        allowedToExecute: false,
        blockers: [`Điểm rủi ro chiếm đoạt tài khoản ATO = ${maxAto}/100 (> ngưỡng 80).`],
        deterministicRules: ['Tự động khóa nút hợp nhất & tạo Run con chuyển cấp sang Playbook 3 (Emergency Freeze).'],
        recommendedAction: 'Chuyển cấp khẩn cấp sang Playbook 3 để phong tỏa dòng tiền ra',
        atoRiskScore: maxAto,
      };
    }

    const blockers: string[] = [];
    for (const acc of accounts) {
      if (acc.paylater_active_debt_vnd > 0) {
        blockers.push(
          `Ví ${acc.account_id} đang có dư nợ Ví Trả Sau ${acc.paylater_active_debt_vnd.toLocaleString('vi-VN')}đ (Hard Blocker).`,
        );
      }
      if (acc.savings_pending_withdrawal_vnd > 0) {
        blockers.push(
          `Ví ${acc.account_id} có lệnh rút Túi Thần Tài đang chờ (${acc.savings_pending_withdrawal_vnd.toLocaleString('vi-VN')}đ).`,
        );
      }
    }

    if (blockers.length > 0) {
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers,
        deterministicRules: ['Khóa cứng nút Duyệt hợp nhất cho tới khi khách hàng tất toán hoàn toàn dư nợ.'],
        recommendedAction: 'Hướng dẫn khách hàng tất toán Ví Trả Sau trước khi mở lại yêu cầu',
        atoRiskScore: maxAto,
      };
    }

    const planned = deriveConsolidationPlan(cluster);
    if (!planned.ok) {
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers: [`${planned.code}: ${planned.reason}`],
        deterministicRules: ['Không tự đoán ví nguồn/ví đích khi dữ liệu định danh chưa rõ ràng.'],
        recommendedAction: 'Rà soát lại cụm định danh bằng FinQL trước khi trình duyệt hợp nhất',
        atoRiskScore: maxAto,
      };
    }
    const { plan } = planned;

    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        `Soft-Consolidation: chuyển ${plan.amountVnd.toLocaleString('vi-VN')}đ từ ví cũ ${plan.sourceAccountId} sang ví ${plan.targetAccountId} bằng bút toán nội bộ, đóng mềm ví cũ về Master CIF ${plan.masterCifId} (không DELETE).`,
        'Hủy toàn bộ Bank Token cũ để tránh rủi ro token mồ côi.',
        'Tạm dừng ở PENDING_PHONE_BINDING (TTL 30m) để Khách hàng tự gắn SĐT chính chủ mới.',
      ],
      recommendedAction: 'Duyệt chạy Saga 2 Pha (Chuyển số dư → Customer Handoff)',
      atoRiskScore: maxAto,
    };
  }

  if (playbook === 'PLAYBOOK_2_RECONCILE') {
    const recon = rawResult as unknown as Transaction3WayResult;
    const ocr = billOcrFindings(recon, context.billOcr);
    if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
      return withFindings(
        {
          tier: 'HUMAN_APPROVAL_REQUIRED',
          allowedToExecute: true,
          blockers: [],
          deterministicRules: [
            `Mã ${recon.txn_id} trả trạng thái NOT_FOUND_IN_LEDGER — Bằng chứng Sổ cái xác nhận 100% Fake Bill.`,
            'Không ghi bút toán nào vào Core: chỉ lưu Audit FAKE_BILL_CONFIRMED và bản nháp cảnh báo Chủ quán.',
          ],
          recommendedAction: 'Duyệt gửi cảnh báo Fake Bill kèm bằng chứng Sổ cái cho Chủ quán',
        },
        ocr,
      );
    }

    const { record } = recon;
    const stateRule = `Giao dịch ${record.txn_id}: Wallet=${record.wallet_ledger_status}, NAPAS=${record.bank_switch_status}, Merchant=${record.merchant_ack_status}.`;
    const action = decideReconcileAction(record);
    if (!action) {
      return withFindings(
        {
          tier: 'HARD_BLOCKER',
          allowedToExecute: false,
          blockers: [`Giao dịch ${record.txn_id} đã đối soát xong — không còn hành động Core nào để duyệt.`],
          deterministicRules: [stateRule],
          recommendedAction: 'Thông báo kết quả đối soát cho khách hàng / chủ quán, không hoàn tiền thêm',
        },
        ocr,
      );
    }

    return withFindings(
      {
        tier: 'HUMAN_APPROVAL_REQUIRED',
        allowedToExecute: true,
        blockers: [],
        deterministicRules: [
          stateRule,
          action === 'RETRY_SETTLEMENT'
            ? `Hành động khi duyệt: RETRY_SETTLEMENT — tiền đã trừ ví nhưng NAPAS ${record.bank_switch_status}, gạch nợ bù ${record.amount_vnd.toLocaleString('vi-VN')}đ cho Chủ quán.`
            : `Hành động khi duyệt: REFUND — NAPAS ${record.bank_switch_status}, hoàn ${record.amount_vnd.toLocaleString('vi-VN')}đ về ví khách hàng.`,
          'Bắt buộc có Idempotency-Key chống hoàn tiền/gạch nợ 2 lần.',
        ],
        recommendedAction:
          action === 'RETRY_SETTLEMENT'
            ? 'Duyệt gạch nợ bù 1 chạm cho Chủ quán (Idempotent)'
            : 'Duyệt hoàn tiền 1 chạm cho khách hàng (Idempotent)',
      },
      ocr,
    );
  }

  if (playbook === 'PLAYBOOK_3_SCAM_FREEZE') {
    const graph = rawResult as unknown as MoneyTrailGraph;
    const traceRule = `Truy vết ${graph.edges?.length ?? 0} cạnh chuyển tiền; phát hiện ${graph.flaggedAccountIds?.length ?? 0} ví đích nguy cơ cao.`;
    const targets = freezeCandidates(graph);
    if (targets.length === 0) {
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers: ['Không có ví đích nguy cơ cao (risk ≥ 75) trong đồ thị dòng tiền để phong tỏa.'],
        deterministicRules: [traceRule],
        recommendedAction: 'Tiếp tục theo dõi dòng tiền; chưa có ví nào đủ điều kiện phong tỏa khẩn cấp',
      };
    }
    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        traceRule,
        `EMERGENCY_FREEZE khóa chiều tiền ra (FROZEN_OUTBOUND) ${targets.length} ví: ${targets.join(', ')}. Không bao giờ phong tỏa ví nạn nhân hay tài khoản is_sensitive_flagged.`,
      ],
      recommendedAction: 'Kích hoạt Saga EMERGENCY_FREEZE khóa chiều tiền ra các ví đích',
    };
  }

  // PLAYBOOK_4_ESTATE: Phase 1 (reversible freeze) or, with legal evidence, Phase 2 (irreversible settlement).
  const audit = asEstateAudit(rawResult);
  if (!audit) {
    // Fail closed: never approve a freeze or payout without a valid AUDIT ESTATE_CLAIM result.
    return {
      tier: 'HARD_BLOCKER',
      allowedToExecute: false,
      blockers: ['Chưa có kết quả AUDIT ESTATE_CLAIM hợp lệ để đối chiếu di sản (thiếu bảng nghĩa vụ hoặc giao dịch sau ngày mất).'],
      deterministicRules: ['Phải chạy AUDIT ESTATE_CLAIM (Read-Only) trước khi trình duyệt bất kỳ pha nào của Thừa kế Tài sản Ví.'],
      recommendedAction: 'Chạy lại truy vấn AUDIT ESTATE_CLAIM cho hồ sơ thừa kế',
    };
  }
  return context.estateSettlement
    ? evaluateEstatePhase2(audit, context.estateSettlement)
    : evaluateEstatePhase1(audit);
}

// =============================================================================
// PLAYBOOK 4 — Digital Estate Settlement (BLDS 2015, Luật Công chứng 2024)
// =============================================================================

/** Điều 59 Luật Công chứng 2024: minimum public notice before notarizing an estate agreement. */
export const NOTARY_NOTICE_MIN_DAYS = 15;

/** Heir shares are percentages; tolerate float noise only (33.33 + 33.33 + 33.34). */
const SHARE_TOTAL_EPSILON = 1e-6;

const ESTATE_CATEGORIES: readonly EstateObligationCategory[] = [
  'PARTNER_LOAN',
  'AUTO_DEBIT_BANK',
  'RECURRING_SUBSCRIPTION',
  'PENDING_DISPUTE_FEE',
];

const CATEGORY_LABEL: Record<EstateObligationCategory, string> = {
  PARTNER_LOAN: 'Nhóm 1 — Khoản vay đối tác (PARTNER_LOAN)',
  AUTO_DEBIT_BANK: 'Nhóm 2 — Trích nợ tự động ngân hàng (AUTO_DEBIT_BANK)',
  RECURRING_SUBSCRIPTION: 'Nhóm 3 — Thu hộ/đăng ký định kỳ (RECURRING_SUBSCRIPTION)',
  PENDING_DISPUTE_FEE: 'Nhóm 4 — Phí & giao dịch đang tranh chấp (PENDING_DISPUTE_FEE)',
};

function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`;
}

function formatIsoDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function asEstateAudit(raw: Record<string, unknown>): EstateAuditResult | null {
  const ok =
    Array.isArray(raw.obligations) &&
    Array.isArray(raw.postDateTransactions) &&
    typeof raw.walletBalanceVnd === 'number' &&
    typeof raw.savingsBalanceVnd === 'number';
  return ok ? (raw as unknown as EstateAuditResult) : null;
}

/** Obligations still live (not yet DEDUCTED or CANCELLED). */
function isOpenObligation(o: Pick<EstateObligation, 'status'>): boolean {
  return o.status === 'ACTIVE' || o.status === 'SUSPENDED_ESTATE' || o.status === 'HELD_FOR_DISPUTE';
}

/**
 * Settlement maths. Mirrors the adapter's computeEstateSettlement (a test asserts they agree), but
 * stays independent of the sandbox module so the engine only depends on the audit result.
 *   CAP_DEBT_TO_ESTATE: deducted = min(authorized_partner_loans, total_estate_assets)   (Điều 615 BLDS 2015)
 *   hold               = min(open disputes, estate left after the debt)                 (kept in hold_vnd)
 *   net payout         = total - deducted - hold
 */
export function computeEstateSettlementPlan(
  audit: Pick<EstateAuditResult, 'walletBalanceVnd' | 'savingsBalanceVnd' | 'obligations'>,
): EstateSettlementPlan {
  const total = Math.max(0, audit.walletBalanceVnd + audit.savingsBalanceVnd);
  const open = audit.obligations.filter(isOpenObligation);
  const authorizedPartnerLoansVnd = open
    .filter((o) => o.category === 'PARTNER_LOAN' && o.has_debit_authorization)
    .reduce((sum, o) => sum + o.amount_vnd, 0);
  const openDisputesVnd = open
    .filter((o) => o.category === 'PENDING_DISPUTE_FEE')
    .reduce((sum, o) => sum + o.amount_vnd, 0);

  const deductedDebtVnd = Math.max(0, Math.min(authorizedPartnerLoansVnd, total));
  const holdVnd = Math.max(0, Math.min(openDisputesVnd, total - deductedDebtVnd));
  return {
    totalEstateAssetsVnd: total,
    authorizedPartnerLoansVnd,
    deductedDebtVnd,
    capApplied: authorizedPartnerLoansVnd > total,
    holdVnd,
    netPayoutVnd: Math.max(0, total - deductedDebtVnd - holdVnd),
  };
}

/** One row per MoMo obligation group (all 4, including empty ones), open obligations only. */
export function summarizeObligationGroups(
  obligations: readonly EstateObligation[],
): HtkhEstateAdvisory['assetAndObligationTable']['obligationGroups'] {
  const open = obligations.filter(isOpenObligation);
  return ESTATE_CATEGORIES.map((category) => {
    const items = open.filter((o) => o.category === category);
    return { category, totalVnd: items.reduce((sum, o) => sum + o.amount_vnd, 0), itemCount: items.length };
  });
}

function countPendingAutoDebits(obligations: readonly EstateObligation[]): number {
  return obligations
    .filter(isOpenObligation)
    .filter((o) => o.category === 'AUTO_DEBIT_BANK' || o.category === 'RECURRING_SUBSCRIPTION').length;
}

/** Phase 1: HUMAN_APPROVAL_REQUIRED for the reversible freeze; recommends a PB3 child run on post-mortem draining. */
export function evaluateEstatePhase1(audit: EstateAuditResult): PolicyEvaluationResult {
  const plan = computeEstateSettlementPlan(audit);
  const groups = summarizeObligationGroups(audit.obligations);
  const postDeath = audit.postDateTransactions;
  const draining = postDeath.length > 0;
  const totalOutflowVnd = postDeath
    .filter((t) => t.direction === 'DEBIT')
    .reduce((sum, t) => sum + t.amount_vnd, 0);

  const rules: string[] = [
    'Pha 1 đảo ngược được: FROZEN_ESTATE_HOLD → tạm dừng (SUSPENDED_ESTATE) Nhóm 2 & 3 → tạm giữ Nhóm 1 & 4. Chỉ phát hành Xác nhận số dư & Thông báo Gia đình ở Step 4 sau khi Step 1–3 SUCCEEDED.',
    ...groups.map(
      (g) => `${CATEGORY_LABEL[g.category]}: ${g.itemCount} khoản, tổng ${formatVnd(g.totalVnd)}.`,
    ),
    `Di sản ròng dự kiến ${formatVnd(plan.netPayoutVnd)} = ${formatVnd(plan.totalEstateAssetsVnd)} (Ví + Túi Thần Tài) − khấu trừ nợ có ủy quyền ${formatVnd(plan.deductedDebtVnd)} (Điều 615 BLDS 2015) − tạm giữ tranh chấp ${formatVnd(plan.holdVnd)}.`,
  ];

  if (!draining) {
    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: rules,
      recommendedAction: 'Duyệt Phase 1: phong tỏa tạm thời (FROZEN_ESTATE_HOLD) & tạm dừng Auto-debit',
      estateSettlement: plan,
    };
  }

  const reason = `POST_MORTEM_DRAINING_ALERT: ${postDeath.length} giao dịch phát sinh sau ngày mất ${formatIsoDate(audit.effectiveDate)}, tổng rút ${formatVnd(totalOutflowVnd)}.`;
  return {
    tier: 'HUMAN_APPROVAL_REQUIRED',
    allowedToExecute: true,
    blockers: [],
    deterministicRules: [reason, 'Mở Run con Playbook 3 để truy vết dòng tiền rút sau ngày mất và đề xuất khóa ví đích.', ...rules],
    recommendedAction: 'Duyệt Phase 1 và mở Run con Playbook 3 truy vết dòng tiền rút sau ngày mất',
    escalation: {
      targetPlaybook: 'PLAYBOOK_3_SCAM_FREEZE',
      trigger: 'POST_MORTEM_DRAINING_ALERT',
      reason,
      suspiciousTxnIds: postDeath.map((t) => t.txn_id),
      totalOutflowVnd,
    },
    estateSettlement: plan,
  };
}

function parseIsoDateUtc(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  const real = d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return real ? ms : null;
}

/** Whole days from `startIso` to `endIso`; null when either is not a real YYYY-MM-DD date. */
export function daysBetweenIsoDates(startIso: string, endIso: string): number | null {
  const start = parseIsoDateUtc(startIso);
  const end = parseIsoDateUtc(endIso);
  return start === null || end === null ? null : Math.round((end - start) / 86_400_000);
}

/** Phase 2: hard-blocks illegal paperwork, enforces CAP_DEBT_TO_ESTATE, warns (not blocks) on open disputes. */
export function evaluateEstatePhase2(
  audit: EstateAuditResult,
  evidence: EstateSettlementEvidence,
): PolicyEvaluationResult {
  const plan = computeEstateSettlementPlan(audit);
  const blockers: string[] = [];
  const errorCodes: EstatePolicyCode[] = [];
  const warnings: PolicyWarning[] = [];
  const rules: string[] = [];

  // Điều 59 Luật Công chứng 2024: notarized_date - notice_start_date >= 15 days. Unverifiable dates fail closed.
  const noticeDays = daysBetweenIsoDates(evidence.noticeStartDate, evidence.notarizedDate);
  if (noticeDays === null) {
    errorCodes.push('ERR_LEGAL_NOTICE_UNDER_15D');
    blockers.push(
      `ERR_LEGAL_NOTICE_UNDER_15D: không xác định được thời hạn niêm yết (ngày niêm yết "${evidence.noticeStartDate}", ngày công chứng "${evidence.notarizedDate}") — chưa chứng minh đủ ${NOTARY_NOTICE_MIN_DAYS} ngày theo Điều 59 Luật Công chứng 2024.`,
    );
  } else if (noticeDays < NOTARY_NOTICE_MIN_DAYS) {
    errorCodes.push('ERR_LEGAL_NOTICE_UNDER_15D');
    blockers.push(
      noticeDays < 0
        ? `ERR_LEGAL_NOTICE_UNDER_15D: ngày công chứng (${formatIsoDate(evidence.notarizedDate)}) trước ngày bắt đầu niêm yết (${formatIsoDate(evidence.noticeStartDate)}) — vi phạm Điều 59 Luật Công chứng 2024.`
        : `ERR_LEGAL_NOTICE_UNDER_15D: niêm yết chỉ ${noticeDays} ngày (< ${NOTARY_NOTICE_MIN_DAYS} ngày) từ ${formatIsoDate(evidence.noticeStartDate)} đến ${formatIsoDate(evidence.notarizedDate)} — vi phạm Điều 59 Luật Công chứng 2024.`,
    );
  } else {
    rules.push(
      `Điều 59 Luật Công chứng 2024: niêm yết ${noticeDays} ngày (≥ ${NOTARY_NOTICE_MIN_DAYS} ngày) — đạt.`,
    );
  }

  // Điều 650–651 BLDS 2015: total beneficiary share must be exactly 100%.
  const shares = evidence.heirs.map((h) => h.sharePercent);
  const shareTotal = shares.reduce((sum, s) => sum + s, 0);
  const sharesValid = shares.length > 0 && shares.every((s) => Number.isFinite(s) && s >= 0);
  if (!sharesValid || Math.abs(shareTotal - 100) > SHARE_TOTAL_EPSILON) {
    errorCodes.push('ERR_LEGAL_SHARE_MISMATCH');
    blockers.push(
      sharesValid
        ? `ERR_LEGAL_SHARE_MISMATCH: tổng tỷ lệ hưởng của ${shares.length} người thừa kế là ${shareTotal}% (phải đúng 100%) — Điều 650–651 BLDS 2015.`
        : 'ERR_LEGAL_SHARE_MISMATCH: danh sách người thừa kế trống hoặc có tỷ lệ hưởng không hợp lệ — Điều 650–651 BLDS 2015.',
    );
  } else {
    rules.push(`Điều 650–651 BLDS 2015: ${shares.length} người thừa kế, tổng tỷ lệ hưởng đúng 100% — đạt.`);
  }

  // Điều 615 & 658 BLDS 2015: debts are paid only within the estate.
  rules.push(
    `CAP_DEBT_TO_ESTATE: khấu trừ min(nợ có ủy quyền ${formatVnd(plan.authorizedPartnerLoansVnd)}, tổng di sản ${formatVnd(plan.totalEstateAssetsVnd)}) = ${formatVnd(plan.deductedDebtVnd)} (Điều 615 BLDS 2015).`,
  );
  if (plan.capApplied) {
    rules.push(
      `Nợ vượt di sản ${formatVnd(plan.authorizedPartnerLoansVnd - plan.deductedDebtVnd)} không được truy thu từ người thừa kế (Điều 615, 658 BLDS 2015).`,
    );
  }

  // Group 4: an open dispute holds only its own amount; undisputed estate funds are still paid out.
  const openDisputes = audit.obligations.filter((o) => isOpenObligation(o) && o.category === 'PENDING_DISPUTE_FEE');
  if (openDisputes.length > 0) {
    warnings.push({
      code: 'ERR_PENDING_DISPUTE_HOLD',
      message: `ERR_PENDING_DISPUTE_HOLD: còn ${openDisputes.length} khoản tranh chấp chưa đối soát — giữ ${formatVnd(plan.holdVnd)} trong hold_vnd, vẫn chi trả phần di sản không tranh chấp ${formatVnd(plan.netPayoutVnd)}.`,
    });
  }

  rules.push(
    `Chi trả ròng ${formatVnd(plan.netPayoutVnd)}; Nhóm 2 & 3 hủy vĩnh viễn (CANCELLED), ví chuyển CLOSED_ESTATE_SETTLED (không đảo ngược).`,
    'Quy trình duyệt: HTKH Tier 1 trình → Hội sở Tier 2 ký duyệt giải ngân.',
  );

  const blocked = blockers.length > 0;
  return {
    tier: blocked ? 'HARD_BLOCKER' : 'HUMAN_APPROVAL_REQUIRED',
    allowedToExecute: !blocked,
    blockers,
    errorCodes,
    warnings,
    deterministicRules: rules,
    recommendedAction: blocked
      ? 'Yêu cầu gia đình bổ sung/sửa Văn bản công chứng trước khi trình Hội sở'
      : 'Trình Hội sở Tier 2 ký duyệt Pha 2: khấu trừ nợ trong phạm vi di sản & chi trả ròng cho người thừa kế',
    estateSettlement: plan,
  };
}

/**
 * Builds the 3-block HTKH advisory. Blocks 1 and 2 are deterministic (same numbers the policy uses);
 * block 3 (family notice) goes through the Zero-PII-to-LLM path in copilot-agent.
 */
export async function buildHtkhEstateAdvisory(audit: EstateAuditResult): Promise<HtkhEstateAdvisory> {
  const plan = computeEstateSettlementPlan(audit);
  const autoDebitCountPending = countPendingAutoDebits(audit.obligations);
  const postDeath = audit.postDateTransactions;
  const draining = postDeath.length > 0;
  const totalOutflowVnd = postDeath
    .filter((t) => t.direction === 'DEBIT')
    .reduce((sum, t) => sum + t.amount_vnd, 0);

  const parts: string[] = [];
  if (draining) {
    parts.push(
      `Phát hiện ${postDeath.length} giao dịch phát sinh sau ngày mất ${formatIsoDate(audit.effectiveDate)} (tổng rút ${formatVnd(totalOutflowVnd)})`,
    );
  }
  if (autoDebitCountPending > 0) {
    parts.push(`${autoDebitCountPending} lệnh trích nợ tự động đang chờ`);
  }
  const findings = parts.length > 0 ? `${parts.join(' và ')} — ` : '';
  const headline = `${findings}đề nghị phong tỏa tài sản ví (Pha 1)${draining ? ' và mở Run con Playbook 3 truy vết dòng tiền' : ''} ngay.`;

  return {
    internalUrgentAlert: { postMortemDrainingDetected: draining, autoDebitCountPending, headline },
    assetAndObligationTable: {
      walletBalanceVnd: audit.walletBalanceVnd,
      savingsBalanceVnd: audit.savingsBalanceVnd,
      obligationGroups: summarizeObligationGroups(audit.obligations),
      projectedNetEstateVnd: plan.netPayoutVnd,
    },
    familyCondolenceDraft: await synthesizeFamilyCondolenceDraft(audit),
  };
}
