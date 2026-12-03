import type {
  EstateAuditResult,
  EstateObligation,
  EstateObligationCategory,
  EstateSettlementEvidence,
  EstateSettlementPlan,
  HtkhEstateAdvisory,
  IdentityClusterAccount,
  IdentityClusterResult,
  MoneyTrailGraph,
  OcrMode,
  PlaybookType,
  PolicyErrorCode,
  PolicyEvaluationResult,
  PolicyWarning,
  Transaction3WayRecord,
  Transaction3WayResult,
} from '@shared/types';
import { IDENTITY_MATCH_MIN_EXCLUSIVE } from '@shared/types';
import { synthesizeFamilyCondolenceDraft } from '@server/ai/copilot-agent';
import { describeReconcileState, OBLIGATION_GROUP_NAMES } from '@server/ai/plain-terms';

/**
 * Every text this module returns (blockers, rules, warnings, recommended action, reasons) is read by a back-office
 * clerk, so it is plain Vietnamese: no status or code in a sentence (`ERR_*`, `NOT_FOUND_IN_LEDGER`, `FROZEN_*`) and
 * no technical word (Saga, Playbook, Tier, Hard Blocker). The machine codes stay in `errorCodes`, `warnings[].code`
 * and `escalation.trigger`, next to the sentence and never inside it. tests/brief-plain-language.test.ts guards this.
 */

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

/** PB2: a visual tampering score at or above this is shown as a secondary hint (never a verdict). */
export const VISUAL_ANOMALY_SIGNAL_THRESHOLD = 70;

/** PB1: an account-takeover risk score above this blocks the consolidation and calls for a trace of the money. */
export const ATO_ESCALATION_THRESHOLD = 80;

const OCR_SOURCE_LABEL: Record<OcrMode, string> = {
  MODEL: 'AI đọc ảnh',
  SAMPLE_CANNED: 'ảnh mẫu',
  MANUAL_ENTRY: 'nhân viên nhập tay',
};

interface PolicyFindings {
  rules: string[];
  warnings: PolicyWarning[];
}

/**
 * PB2 findings from the confirmed bill: AMOUNT_MISMATCH (warning; the Saga uses the ledger amount)
 * and a high visual anomaly score (secondary hint only). Applies only to the reconciled txn.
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
        message: `Số tiền trên ảnh bill (${formatVnd(ocr.claimedAmountVnd)}) khác số tiền trong sổ cái (${formatVnd(ledger)}) của giao dịch ${txnId}.`,
      });
      findings.rules.push(
        `Hệ thống dùng số tiền trong sổ cái ${formatVnd(ledger)}, không dùng số tiền đọc từ ảnh bill (${formatVnd(ocr.claimedAmountVnd)}).`,
      );
    } else {
      findings.rules.push(`Số tiền trên ảnh bill đã xác nhận (${formatVnd(ledger)}) khớp với sổ cái.`);
    }
  }

  const score = ocr.visualAnomalyScore;
  if (score !== null && score >= VISUAL_ANOMALY_SIGNAL_THRESHOLD) {
    const source = OCR_SOURCE_LABEL[ocr.ocrMode];
    findings.rules.push(
      recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER'
        ? `Gợi ý phụ: ảnh bill có điểm bất thường ${score}/100 (${source}), chỉ để tham khảo. Kết luận bill giả mạo dựa trên việc giao dịch không có trong sổ cái, không dựa vào ảnh.`
        : `Gợi ý phụ: ảnh bill có điểm bất thường ${score}/100 (${source}), chỉ để tham khảo. Giao dịch có trong sổ cái nên ảnh không đủ để kết luận bill giả mạo.`,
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
      reason: `Cần đúng 2 ví đang hoạt động để hợp nhất, nhưng hệ thống tìm thấy ${active.length} ví.`,
    };
  }
  if (active[0].cif_id !== active[1].cif_id) {
    return {
      ok: false,
      code: 'ERR_CONSOLIDATION_PLAN_UNRESOLVED',
      reason: 'Hai ví không thuộc cùng một khách nên không thể hợp nhất.',
    };
  }
  const legacy = active.filter(isLegacyWallet);
  if (legacy.length !== 1) {
    return {
      ok: false,
      code: 'ERR_CONSOLIDATION_PLAN_UNRESOLVED',
      reason: 'Chưa xác định được duy nhất ví cũ (ví dùng SIM đã thu hồi hoặc CMND 9 số) để chuyển số dư đi.',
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

// =============================================================================
// PB1 identity-match guardrail: consolidation needs a personal-identity match > 75%.
// =============================================================================

/** Points of the 100-point identity score. */
export const IDENTITY_SCORE_POINTS = { LEGAL_ID: 45, LEGAL_ID_LAST4: 15, BIOMETRIC: 30, NAME_MAX: 25 } as const;

/** What the score compares for one person (one Master CIF) in the cluster. */
interface IdentityRecord {
  fullName: string;
  /** CCCD (12) and CMND (9) numbers, digits only. */
  idNumbers: Set<string>;
  biometric: string;
}

/** Diacritics stripped, `đ` → `d`, lower case, single spaces: "Nguyễn  Minh Anh" ≈ "nguyen minh anh". */
function normalizeVietnameseName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** 0..1: the mean of word-set overlap (Jaccard) and character similarity (1 − edit distance / length). */
function nameSimilarity(left: string, right: string): number {
  const a = normalizeVietnameseName(left);
  const b = normalizeVietnameseName(right);
  if (a === '' || b === '') return 0;
  const tokensA = new Set(a.split(' '));
  const tokensB = new Set(b.split(' '));
  const shared = [...tokensA].filter((t) => tokensB.has(t)).length;
  const jaccard = shared / (tokensA.size + tokensB.size - shared);
  const charSimilarity = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  return (jaccard + charSimilarity) / 2;
}

function digitsOnly(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/** Legal ID linkage: an identical CCCD/CMND number = 45 points, only the last 4 digits equal = 15, else 0. */
function legalLinkPoints(a: IdentityRecord, b: IdentityRecord): number {
  for (const id of a.idNumbers) {
    if (id.length >= 9 && b.idNumbers.has(id)) return IDENTITY_SCORE_POINTS.LEGAL_ID;
  }
  for (const id of a.idNumbers) {
    for (const other of b.idNumbers) {
      if (id.length >= 4 && other.length >= 4 && id.slice(-4) === other.slice(-4)) return IDENTITY_SCORE_POINTS.LEGAL_ID_LAST4;
    }
  }
  return 0;
}

/** Equal, non-empty biometric templates. The masking placeholder is never evidence of a match. */
function biometricPoints(a: IdentityRecord, b: IdentityRecord): number {
  const usable = (v: string) => v !== '' && v !== 'REDACTED';
  return usable(a.biometric) && a.biometric === b.biometric ? IDENTITY_SCORE_POINTS.BIOMETRIC : 0;
}

function pairScore(a: IdentityRecord, b: IdentityRecord): number {
  const name = Math.round(IDENTITY_SCORE_POINTS.NAME_MAX * nameSimilarity(a.fullName, b.fullName));
  return Math.min(100, legalLinkPoints(a, b) + biometricPoints(a, b) + name);
}

/**
 * Personal-identity match of a cluster, an integer 0–100.
 *
 * - An explicit `identityMatchScore` on the cluster wins (clamped to 0–100) so tests can pin a value.
 * - Wallets of one Master CIF (or a single wallet) are the same person: 100.
 * - Otherwise each Master CIF is one person, and every pair is scored: legal ID linkage (45, or 15 for
 *   the last 4 digits only) + biometric template (30) + Vietnamese name similarity (up to 25). The
 *   cluster gets its weakest pair. An account without a `cif_id` is its own person (fail closed).
 */
export function computeIdentityMatchScore(cluster: IdentityClusterResult): number {
  const override = cluster.identityMatchScore;
  if (typeof override === 'number' && Number.isFinite(override)) {
    return Math.min(100, Math.max(0, Math.round(override)));
  }

  const people = new Map<string, IdentityRecord>();
  (cluster.accounts ?? []).forEach((account, index) => {
    const cifId = (account.cif_id ?? '').trim();
    const key = cifId !== '' ? cifId : `\u0000unlinked:${index}`;
    const person = people.get(key) ?? { fullName: account.full_name ?? '', idNumbers: new Set<string>(), biometric: '' };
    for (const id of [digitsOnly(account.national_id), digitsOnly(account.legacy_cmnd_9)]) {
      if (id !== '') person.idNumbers.add(id);
    }
    if (person.fullName === '') person.fullName = account.full_name ?? '';
    if (person.biometric === '') person.biometric = (account.biometric_template_hash ?? '').trim();
    people.set(key, person);
  });

  const records = [...people.values()];
  if (records.length <= 1) return 100;

  let weakest = 100;
  for (let i = 0; i < records.length; i++) {
    for (let j = i + 1; j < records.length; j++) {
      weakest = Math.min(weakest, pairScore(records[i], records[j]));
    }
  }
  return weakest;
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

    if (maxAto > ATO_ESCALATION_THRESHOLD) {
      return {
        tier: 'AUTO_ESCALATE_ATO',
        allowedToExecute: false,
        blockers: [
          `Điểm nguy cơ chiếm đoạt tài khoản là ${maxAto}/100, cao hơn mức cho phép (${ATO_ESCALATION_THRESHOLD}/100).`,
        ],
        deterministicRules: [
          'Khi nguy cơ chiếm đoạt tài khoản quá cao, hệ thống khóa nút hợp nhất và mở sẵn ticket chuyển cấp để truy vết dòng tiền. Chưa ví nào bị khóa cho tới khi Risk Ops Hội sở ký duyệt.',
        ],
        recommendedAction: 'Chuyển ngay sang chặn tiền lừa đảo để truy vết dòng tiền và khóa chiều tiền ra của ví nhận.',
        atoRiskScore: maxAto,
      };
    }

    // Identity guardrail (after ATO): wallets are merged only when they are, with confidence, one person.
    const identityMatchScore = computeIdentityMatchScore(cluster);
    if (identityMatchScore <= IDENTITY_MATCH_MIN_EXCLUSIVE) {
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers: [
          `Độ khớp thông tin cá nhân giữa các ví của khách chỉ đạt ${identityMatchScore}%, cần cao hơn ${IDENTITY_MATCH_MIN_EXCLUSIVE}% mới được hợp nhất.`,
        ],
        deterministicRules: [
          'Chỉ hợp nhất khi chắc chắn các ví thuộc cùng một người: khớp số giấy tờ tùy thân (45 điểm), sinh trắc học (30 điểm) và họ tên (tối đa 25 điểm).',
        ],
        recommendedAction: 'Xác minh lại danh tính chủ ví (CCCD/CMND, sinh trắc học) trước khi trình hợp nhất',
        atoRiskScore: maxAto,
        errorCodes: ['ERR_IDENTITY_MATCH_BELOW_75'],
        identityMatchScore,
      };
    }

    const blockers: string[] = [];
    let hasPaylaterDebt = false;
    let hasPendingWithdrawal = false;
    for (const acc of accounts) {
      if (acc.paylater_active_debt_vnd > 0) {
        hasPaylaterDebt = true;
        blockers.push(
          `Ví ${acc.account_id} còn dư nợ Ví Trả Sau ${acc.paylater_active_debt_vnd.toLocaleString('vi-VN')}đ. Khách cần tất toán khoản này trước khi hợp nhất.`,
        );
      }
      if (acc.savings_pending_withdrawal_vnd > 0) {
        hasPendingWithdrawal = true;
        blockers.push(
          `Ví ${acc.account_id} có lệnh rút Túi Thần Tài đang chờ xử lý (${acc.savings_pending_withdrawal_vnd.toLocaleString('vi-VN')}đ). Cần chờ lệnh rút hoàn tất trước khi hợp nhất.`,
        );
      }
    }

    if (blockers.length > 0) {
      const toDo = [
        ...(hasPaylaterDebt ? ['tất toán Ví Trả Sau'] : []),
        ...(hasPendingWithdrawal ? ['chờ lệnh rút Túi Thần Tài hoàn tất'] : []),
      ].join(' và ');
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers,
        deterministicRules: [
          'Chỉ được ký duyệt hợp nhất khi không còn dư nợ Ví Trả Sau và không còn lệnh rút Túi Thần Tài đang chờ.',
        ],
        recommendedAction: `Hướng dẫn khách ${toDo}, rồi mở lại yêu cầu hợp nhất.`,
        atoRiskScore: maxAto,
        identityMatchScore,
      };
    }

    const planned = deriveConsolidationPlan(cluster);
    if (!planned.ok) {
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers: [planned.reason],
        errorCodes: [planned.code],
        deterministicRules: ['Hệ thống không tự đoán ví cũ và ví mới khi thông tin định danh chưa rõ ràng.'],
        recommendedAction: 'Kiểm tra lại danh sách ví của khách trước khi trình ký duyệt hợp nhất.',
        atoRiskScore: maxAto,
        identityMatchScore,
      };
    }
    const { plan } = planned;

    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        'Không còn dư nợ Ví Trả Sau và không có lệnh rút Túi Thần Tài đang chờ nên có thể hợp nhất.',
        `Chuyển ${plan.amountVnd.toLocaleString('vi-VN')}đ từ ví cũ ${plan.sourceAccountId} sang ví mới ${plan.targetAccountId} bằng bút toán nội bộ, rồi đóng ví cũ (không xóa dữ liệu, ví cũ vẫn gắn với khách ${plan.masterCifId}).`,
        'Hủy các liên kết ngân hàng cũ để không còn liên kết bị bỏ sót.',
        'Sau đó hệ thống dừng lại, chờ khách tự gắn số điện thoại chính chủ mới trong 30 phút.',
        `Độ khớp thông tin cá nhân là ${identityMatchScore}%, đạt mức bắt buộc (cần cao hơn ${IDENTITY_MATCH_MIN_EXCLUSIVE}%).`,
      ],
      recommendedAction:
        'Ký duyệt để hệ thống chuyển số dư sang ví mới, hủy liên kết ngân hàng cũ rồi gửi khách liên kết để gắn số điện thoại mới.',
      atoRiskScore: maxAto,
      identityMatchScore,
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
            `Mã giao dịch ${recon.txn_id} không có trong sổ cái nên chắc chắn đây là bill giả mạo (sổ cái là bằng chứng cuối cùng).`,
            'Khi ký duyệt, hệ thống không ghi bút toán nào vào ví; chỉ lưu nhật ký và soạn sẵn cảnh báo gửi chủ quán.',
          ],
          recommendedAction: 'Ký duyệt để gửi cảnh báo bill giả mạo kèm bằng chứng sổ cái cho chủ quán.',
        },
        ocr,
      );
    }

    const { record } = recon;
    const stateRule = `Giao dịch ${record.txn_id}: ${describeReconcileState(record)}.`;
    const action = decideReconcileAction(record);
    if (!action) {
      return withFindings(
        {
          tier: 'HARD_BLOCKER',
          allowedToExecute: false,
          blockers: [`Giao dịch ${record.txn_id} đã được đối soát xong, không còn việc nào cần ký duyệt.`],
          deterministicRules: [stateRule],
          recommendedAction: 'Báo kết quả đối soát cho khách và chủ quán; không hoàn tiền thêm.',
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
            ? `Việc sẽ làm khi ký duyệt: gạch nợ bù ${record.amount_vnd.toLocaleString('vi-VN')}đ cho chủ quán, vì tiền đã trừ khỏi ví khách nhưng ngân hàng (NAPAS) chưa phản hồi.`
            : `Việc sẽ làm khi ký duyệt: hoàn ${record.amount_vnd.toLocaleString('vi-VN')}đ về ví khách, vì ngân hàng (NAPAS) báo giao dịch không thành công.`,
          'Mỗi quyết định chỉ được thực hiện một lần, nên không lo hoàn tiền hoặc gạch nợ hai lần.',
        ],
        recommendedAction:
          action === 'RETRY_SETTLEMENT'
            ? 'Ký duyệt để gạch nợ bù cho chủ quán (hệ thống chỉ thực hiện một lần).'
            : 'Ký duyệt để hoàn tiền về ví khách (hệ thống chỉ thực hiện một lần).',
      },
      ocr,
    );
  }

  if (playbook === 'PLAYBOOK_3_SCAM_FREEZE') {
    const graph = rawResult as unknown as MoneyTrailGraph;
    const traceRule = `Đã truy vết ${graph.edges?.length ?? 0} lần chuyển tiền; phát hiện ${graph.flaggedAccountIds?.length ?? 0} ví nhận có nguy cơ cao.`;
    const targets = freezeCandidates(graph);
    if (targets.length === 0) {
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers: ['Trong dòng tiền đã truy vết chưa có ví nhận nào có nguy cơ cao (từ 75/100) để khóa.'],
        deterministicRules: [traceRule],
        recommendedAction: 'Tiếp tục theo dõi dòng tiền; hiện chưa có ví nào đủ điều kiện để khóa khẩn cấp.',
      };
    }
    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        traceRule,
        `Khóa chiều tiền ra của ${targets.length} ví nhận: ${targets.join(', ')}. Ví vẫn nhận tiền vào được nhưng không chuyển tiền đi được.`,
        'Ví của người bị lừa và các tài khoản được bảo vệ đặc biệt không bao giờ bị khóa.',
      ],
      recommendedAction: 'Khóa chiều tiền ra của các ví nhận tiền lừa đảo (cần Risk Ops Hội sở ký duyệt).',
    };
  }

  // PLAYBOOK_4_ESTATE: Phase 1 (reversible freeze) or, with legal evidence, Phase 2 (irreversible settlement).
  const audit = asEstateAudit(rawResult);
  if (!audit) {
    // Fail closed: never approve a freeze or payout without a valid AUDIT ESTATE_CLAIM result.
    return {
      tier: 'HARD_BLOCKER',
      allowedToExecute: false,
      blockers: ['Chưa có kết quả kiểm kê di sản hợp lệ (thiếu bảng nghĩa vụ hoặc các giao dịch sau ngày mất).'],
      deterministicRules: ['Cần kiểm kê di sản (chỉ đọc dữ liệu, không thay đổi gì) trước khi trình ký duyệt bất kỳ bước nào của thừa kế ví.'],
      recommendedAction: 'Chạy lại việc kiểm kê di sản của ticket thừa kế.',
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

/** "Nhóm 1 (Khoản vay đối tác)" ... "Nhóm 4 (Phí và giao dịch đang tranh chấp)". */
const CATEGORY_LABEL: Record<EstateObligationCategory, string> = Object.fromEntries(
  ESTATE_CATEGORIES.map((category, index) => [category, `Nhóm ${index + 1} (${OBLIGATION_GROUP_NAMES[category]})`]),
) as Record<EstateObligationCategory, string>;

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

  // The net estate comes before the per-group lines: the brief keeps the first five sentences as its key points.
  const rules: string[] = [
    'Việc tạm khóa có thể mở lại: tạm dừng các lệnh trích nợ tự động và thu hộ định kỳ (nhóm 2 và 3), tạm giữ khoản vay đối tác và khoản tranh chấp (nhóm 1 và 4).',
    'Văn bản xác nhận số dư và thông báo cho gia đình chỉ được gửi sau khi các bước tạm khóa đều thành công.',
    `Di sản ròng dự kiến ${formatVnd(plan.netPayoutVnd)}: tổng tài sản ${formatVnd(plan.totalEstateAssetsVnd)} (ví cộng Túi Thần Tài), trừ nợ có ủy quyền trích tiền ${formatVnd(plan.deductedDebtVnd)} (Điều 615 Bộ luật Dân sự 2015) và khoản tranh chấp tạm giữ ${formatVnd(plan.holdVnd)}.`,
    ...groups.map(
      (g) => `${CATEGORY_LABEL[g.category]}: ${g.itemCount} khoản, tổng ${formatVnd(g.totalVnd)}.`,
    ),
  ];

  if (!draining) {
    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: rules,
      recommendedAction: 'Ký duyệt tạm khóa ví để bảo vệ di sản và tạm dừng các lệnh trích nợ tự động.',
      estateSettlement: plan,
    };
  }

  const reason = `Phát hiện ${postDeath.length} giao dịch phát sinh sau ngày mất ${formatIsoDate(audit.effectiveDate)}, tổng tiền rút ${formatVnd(totalOutflowVnd)}.`;
  return {
    tier: 'HUMAN_APPROVAL_REQUIRED',
    allowedToExecute: true,
    blockers: [],
    deterministicRules: [
      reason,
      'Hệ thống mở sẵn ticket chuyển cấp để truy vết dòng tiền rút sau ngày mất và đề xuất khóa ví nhận.',
      ...rules,
    ],
    recommendedAction:
      'Ký duyệt tạm khóa ví để bảo vệ di sản và mở ticket chặn tiền lừa đảo để truy vết dòng tiền rút sau ngày mất.',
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
  const errorCodes: PolicyErrorCode[] = [];
  const warnings: PolicyWarning[] = [];
  const rules: string[] = [];

  // Điều 59 Luật Công chứng 2024: notarized_date - notice_start_date >= 15 days. Unverifiable dates fail closed.
  // The sentences name the article and carry no code: the code is in `errorCodes`, at the same index.
  const noticeDays = daysBetweenIsoDates(evidence.noticeStartDate, evidence.notarizedDate);
  if (noticeDays === null) {
    errorCodes.push('ERR_LEGAL_NOTICE_UNDER_15D');
    blockers.push(
      `Không xác định được thời hạn niêm yết (ngày niêm yết "${evidence.noticeStartDate}", ngày công chứng "${evidence.notarizedDate}"), nên chưa chứng minh được đủ ${NOTARY_NOTICE_MIN_DAYS} ngày theo Điều 59 Luật Công chứng 2024.`,
    );
  } else if (noticeDays < NOTARY_NOTICE_MIN_DAYS) {
    errorCodes.push('ERR_LEGAL_NOTICE_UNDER_15D');
    blockers.push(
      noticeDays < 0
        ? `Ngày công chứng (${formatIsoDate(evidence.notarizedDate)}) trước ngày bắt đầu niêm yết (${formatIsoDate(evidence.noticeStartDate)}), vi phạm Điều 59 Luật Công chứng 2024.`
        : `Niêm yết chỉ ${noticeDays} ngày (chưa đủ ${NOTARY_NOTICE_MIN_DAYS} ngày) từ ${formatIsoDate(evidence.noticeStartDate)} đến ${formatIsoDate(evidence.notarizedDate)}, vi phạm Điều 59 Luật Công chứng 2024.`,
    );
  } else {
    rules.push(
      `Điều 59 Luật Công chứng 2024: niêm yết ${noticeDays} ngày (từ ${NOTARY_NOTICE_MIN_DAYS} ngày trở lên), đạt.`,
    );
  }

  // Điều 650–651 Bộ luật Dân sự 2015: total beneficiary share must be exactly 100%.
  const shares = evidence.heirs.map((h) => h.sharePercent);
  const shareTotal = shares.reduce((sum, s) => sum + s, 0);
  const sharesValid = shares.length > 0 && shares.every((s) => Number.isFinite(s) && s >= 0);
  if (!sharesValid || Math.abs(shareTotal - 100) > SHARE_TOTAL_EPSILON) {
    errorCodes.push('ERR_LEGAL_SHARE_MISMATCH');
    blockers.push(
      sharesValid
        ? `Tổng tỷ lệ hưởng của ${shares.length} người thừa kế là ${shareTotal}% (phải đúng 100%), theo Điều 650–651 Bộ luật Dân sự 2015.`
        : 'Danh sách người thừa kế trống hoặc có tỷ lệ hưởng không hợp lệ, theo Điều 650–651 Bộ luật Dân sự 2015.',
    );
  } else {
    rules.push(`Điều 650–651 Bộ luật Dân sự 2015: ${shares.length} người thừa kế, tổng tỷ lệ hưởng đúng 100%, đạt.`);
  }

  // Điều 615 & 658 Bộ luật Dân sự 2015: debts are paid only within the estate.
  rules.push(
    `Khấu trừ nợ: lấy số nhỏ hơn giữa nợ có ủy quyền trích tiền (${formatVnd(plan.authorizedPartnerLoansVnd)}) và tổng di sản (${formatVnd(plan.totalEstateAssetsVnd)}), tức là ${formatVnd(plan.deductedDebtVnd)} (Điều 615 Bộ luật Dân sự 2015).`,
  );
  if (plan.capApplied) {
    rules.push(
      `Phần nợ vượt di sản ${formatVnd(plan.authorizedPartnerLoansVnd - plan.deductedDebtVnd)} không được đòi từ người thừa kế (Điều 615 và 658 Bộ luật Dân sự 2015).`,
    );
  }

  // Group 4: an open dispute holds only its own amount; undisputed estate funds are still paid out.
  const openDisputes = audit.obligations.filter((o) => isOpenObligation(o) && o.category === 'PENDING_DISPUTE_FEE');
  if (openDisputes.length > 0) {
    warnings.push({
      code: 'ERR_PENDING_DISPUTE_HOLD',
      message: `Còn ${openDisputes.length} khoản tranh chấp chưa đối soát: hệ thống giữ lại ${formatVnd(plan.holdVnd)} và vẫn chi trả phần di sản không tranh chấp là ${formatVnd(plan.netPayoutVnd)}.`,
    });
  }

  rules.push(
    `Chi trả ròng ${formatVnd(plan.netPayoutVnd)}. Các lệnh trích nợ tự động và thu hộ định kỳ (nhóm 2 và 3) bị hủy hẳn, ví được đóng lại và không mở lại được.`,
    'Quy trình duyệt: HTKH tuyến dưới trình hồ sơ, Risk Ops Hội sở ký duyệt chi trả.',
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
      ? 'Yêu cầu gia đình bổ sung hoặc sửa văn bản công chứng trước khi trình Risk Ops Hội sở.'
      : 'Trình Risk Ops Hội sở ký duyệt chi trả thừa kế: khấu trừ nợ trong phạm vi di sản và chi trả phần còn lại cho người thừa kế.',
    estateSettlement: plan,
  };
}

/**
 * Builds the 3-block HTKH advisory. Blocks 1 and 2 are deterministic (same numbers the policy uses);
 * block 3 (family notice) goes through the Zero-PII-to-LLM path in copilot-agent.
 */
export async function buildHtkhEstateAdvisory(
  audit: EstateAuditResult,
  options: { deadlineAt?: number } = {},
): Promise<HtkhEstateAdvisory> {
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
  const findings = parts.length > 0 ? `${parts.join(' và ')}: ` : '';
  const headline = `${findings}đề nghị tạm khóa ví để bảo vệ di sản${draining ? ' và mở ticket chặn tiền lừa đảo để truy vết dòng tiền' : ''} ngay.`;

  return {
    internalUrgentAlert: { postMortemDrainingDetected: draining, autoDebitCountPending, headline },
    assetAndObligationTable: {
      walletBalanceVnd: audit.walletBalanceVnd,
      savingsBalanceVnd: audit.savingsBalanceVnd,
      obligationGroups: summarizeObligationGroups(audit.obligations),
      projectedNetEstateVnd: plan.netPayoutVnd,
    },
    familyCondolenceDraft: await synthesizeFamilyCondolenceDraft(audit, options),
  };
}
