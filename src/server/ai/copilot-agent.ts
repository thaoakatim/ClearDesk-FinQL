import type {
  AiMode,
  BriefPart,
  DecisionBrief,
  EstateAuditResult,
  HtkhEstateAdvisory,
  IdentityClusterResult,
  MoneyTrailGraph,
  PlaybookType,
  PolicyEvaluationResult,
  Transaction3WayResult,
} from '@shared/types';
import { applyRbacPiiMask, maskNationalId } from '@server/finql/pii-masker';
import {
  BANK_SWITCH_WORDS,
  describeMaskedDevice,
  describeMoneyDirection,
  describeReconcileState,
  MERCHANT_ACK_WORDS,
  OBLIGATION_GROUP_NAMES,
  OBLIGATION_STATUS_WORDS,
  WALLET_LEDGER_WORDS,
  WALLET_STATUS_WORDS,
  wordsOf,
} from './plain-terms';
import { detectOutOfScope, matchesOutOfScopeKeywords } from './copilot-scope';
import { capText, normalizePlainText } from './output-format';
import { aiRouter } from './provider';
import {
  COPILOT_OUT_OF_SCOPE_MESSAGE,
  promptBlock,
  systemPromptFor,
  type SynthesisTask,
} from './system-prompts';

/**
 * Enforces Zero-PII-to-LLM: always masks any raw FinQL payload with CSKH_TIER1
 * before sending context to Bedrock/Gemini so unmasked CCCD/phone never leak into prose.
 */
export function sanitizePayloadForLlm<T>(rawPayload: T): T {
  return applyRbacPiiMask(rawPayload, 'CSKH_TIER1');
}

/**
 * Last Zero-PII-to-LLM guard for text the field masker cannot see (a typed question, a free-text
 * note): every run of 9+ digits (CMND 9, phone 10, CCCD 12) is masked. Amounts in prompts are
 * formatted like "2.450.000đ", so they never form such a run.
 */
export function redactLongDigitRuns(text: string): string {
  return text.replace(/\d{9,}/g, (run) => maskNationalId(run));
}

// -----------------------------------------------------------------------------
// FinQL result shapes (same checks as classifyFinqlResult in engine/run-context; this module
// must not import the engine, which imports it).
// -----------------------------------------------------------------------------

function asIdentityCluster(p: Record<string, unknown>): IdentityClusterResult | null {
  return Array.isArray(p.accounts) && Array.isArray(p.matchedCifIds) ? (p as unknown as IdentityClusterResult) : null;
}

function asReconcile(p: Record<string, unknown>): Transaction3WayResult | null {
  if (p.reconciliationStatus === 'NOT_FOUND_IN_LEDGER' && typeof p.txn_id === 'string') {
    return p as unknown as Transaction3WayResult;
  }
  if (p.reconciliationStatus === 'FOUND' && typeof p.record === 'object' && p.record !== null) {
    return p as unknown as Transaction3WayResult;
  }
  return null;
}

function asMoneyTrail(p: Record<string, unknown>): MoneyTrailGraph | null {
  return Array.isArray(p.edges) && Array.isArray(p.flaggedAccountIds) ? (p as unknown as MoneyTrailGraph) : null;
}

function asEstateAudit(p: Record<string, unknown>): EstateAuditResult | null {
  const ok =
    Array.isArray(p.obligations) &&
    Array.isArray(p.postDateTransactions) &&
    typeof p.walletBalanceVnd === 'number' &&
    typeof p.savingsBalanceVnd === 'number';
  return ok ? (p as unknown as EstateAuditResult) : null;
}

function vnd(amount: number): string {
  return `${(Number.isFinite(amount) ? amount : 0).toLocaleString('vi-VN')}đ`;
}

function viDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, v) => total + (Number.isFinite(v) ? v : 0), 0);
}

/** A sentence that ends with a full stop exactly once. */
function endWithPeriod(text: string): string {
  const trimmed = text.trim();
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** Obligations still live (not yet DEDUCTED or CANCELLED). */
function openObligations(audit: EstateAuditResult): EstateAuditResult['obligations'] {
  return audit.obligations.filter((o) => o.status !== 'DEDUCTED' && o.status !== 'CANCELLED');
}

// -----------------------------------------------------------------------------
// Decision Brief (H5): fixed per-playbook text built from the policy result, written in plain Vietnamese for a
// back-office clerk. A real model may rewrite three parts, each on its own request and each falling back to its own
// fixed text: `summary` (all playbooks), `explanation` (PB3) and `reassurance` (PB1 and PB3, the suggested message to
// the customer). Findings, the recommended action and `customerDraftMessage` always stay fixed.
// -----------------------------------------------------------------------------

export type EstateBriefPhase = 'PHASE_1' | 'PHASE_2';

export interface DecisionBriefRequest {
  playbook: PlaybookType;
  rawFinqlResult: Record<string, unknown>;
  /** Policy evaluated from the same evidence (evaluateRunPolicy); null when it could not be evaluated. */
  policy: PolicyEvaluationResult | null;
  citedTaskIds: string[];
  /** PB4: phase the policy was evaluated for. Defaults to Phase 2 when the policy carries legal error codes. */
  estatePhase?: EstateBriefPhase;
  /** Overall AI deadline of the caller (epoch ms), see AiCallOptions. */
  deadlineAt?: number;
}

/** The fixed texts of a brief. Each of `summary`, `explanation` and `reassurance` is the fallback of its own model call. */
export interface FixedBrief {
  summary: string;
  keyFindings: string[];
  recommendedAction: string;
  customerDraftMessage?: string;
  /** PB3 only: what happened and what the system proposes and why. */
  explanation?: string;
  /** PB1 and PB3: the suggested message to the customer (the same text as `customerDraftMessage`). */
  reassurance?: string;
}

const MAX_KEY_FINDINGS = 5;
export const MAX_BRIEF_SUMMARY_CHARS = 1200;
/** Upper bound of a model answer for `explanation` and `reassurance` (they ask for 2–4 sentences). */
export const MAX_BRIEF_PART_CHARS = 900;

const TIER_LABEL: Record<PolicyEvaluationResult['tier'], string> = {
  HARD_BLOCKER: 'Chưa đủ điều kiện',
  AUTO_ESCALATE_ATO: 'Cần chuyển cấp ngay vì nguy cơ chiếm đoạt tài khoản',
  HUMAN_APPROVAL_REQUIRED: 'Cần nhân viên ký duyệt',
};

const LEGAL_CODE_LABEL: Record<string, string> = {
  ERR_LEGAL_NOTICE_UNDER_15D: 'thời hạn niêm yết tối thiểu 15 ngày (Điều 59 Luật Công chứng 2024)',
  ERR_LEGAL_SHARE_MISMATCH: 'tổng tỷ lệ hưởng đúng 100% (Điều 650–651 Bộ luật Dân sự 2015)',
};

/** Blockers first, then non-blocking warnings, then the rules that will run (at most 5, no repeats). */
function keyFindingsOf(policy: PolicyEvaluationResult): string[] {
  const all = [...policy.blockers, ...(policy.warnings ?? []).map((w) => w.message), ...policy.deterministicRules];
  return [...new Set(all.map((s) => s.trim()).filter((s) => s !== ''))].slice(0, MAX_KEY_FINDINGS);
}

function policyBase(policy: PolicyEvaluationResult): Pick<FixedBrief, 'keyFindings' | 'recommendedAction'> {
  return { keyFindings: keyFindingsOf(policy), recommendedAction: policy.recommendedAction };
}

function genericBrief(policy: PolicyEvaluationResult | null): FixedBrief {
  if (!policy) {
    return {
      summary: 'Chưa có kết quả tra cứu hợp lệ để kiểm tra điều kiện cho ticket này.',
      keyFindings: [],
      recommendedAction: 'Tra cứu lại dữ liệu của ticket rồi mới trình ký duyệt.',
    };
  }
  return { ...policyBase(policy), summary: `${TIER_LABEL[policy.tier]}: ${endWithPeriod(policy.recommendedAction)}` };
}

// ---- PB1: Hợp nhất ví ----

const PB1_MESSAGE_ATO =
  'Chào bạn, để bảo vệ tài khoản của bạn, MoMo đã tạm dừng yêu cầu hợp nhất ví vì phát hiện thao tác từ thiết bị lạ. ' +
  'Bạn tuyệt đối không cung cấp mã OTP cho bất kỳ ai. Nhân viên MoMo sẽ liên hệ lại để xác minh.';

const PB1_MESSAGE_UNRESOLVED =
  'Chào bạn, MoMo cần thêm thời gian kiểm tra thông tin các ví của bạn trước khi hợp nhất. ' +
  'Nhân viên MoMo sẽ liên hệ nếu cần bạn bổ sung giấy tờ.';

const PB1_MESSAGE_BLOCKED =
  'Chào bạn, yêu cầu hợp nhất ví chưa thể thực hiện vì ví còn dư nợ Ví Trả Sau hoặc có lệnh rút Túi Thần Tài đang xử lý. ' +
  'Bạn vui lòng tất toán hoặc chờ lệnh rút hoàn tất rồi gửi lại yêu cầu.';

const PB1_MESSAGE_OK =
  'Chào bạn, yêu cầu hợp nhất ví của bạn đã được kiểm tra và hợp lệ. ' +
  'Sau khi được duyệt, bạn sẽ nhận một liên kết bảo mật để gắn số điện thoại chính chủ mới: nhập mã OTP và xác thực khuôn mặt. ' +
  'Liên kết có hiệu lực 30 phút. Bạn tuyệt đối không chia sẻ mã OTP cho bất kỳ ai.';

function consolidationBrief(policy: PolicyEvaluationResult, cluster: IdentityClusterResult): FixedBrief {
  const accounts = cluster.accounts ?? [];
  const owner = cluster.matchedCifIds?.length ? `khách ${cluster.matchedCifIds.join(', ')}` : 'cùng một khách';
  const group = `nhóm ${accounts.length} ví của ${owner}`;
  const maxAto = policy.atoRiskScore ?? Math.max(0, ...accounts.map((a) => a.ato_risk_score ?? 0));

  const withMessage = (brief: Omit<FixedBrief, 'customerDraftMessage' | 'reassurance'>, message: string): FixedBrief => ({
    ...brief,
    customerDraftMessage: message,
    reassurance: message,
  });

  if (policy.tier === 'AUTO_ESCALATE_ATO') {
    return withMessage(
      {
        ...policyBase(policy),
        summary:
          `Điểm nguy cơ chiếm đoạt tài khoản là ${maxAto}/100, vượt mức cho phép (80/100) ở ${group}. ` +
          'Nút hợp nhất đã bị khóa. Hệ thống mở sẵn ticket chuyển cấp để truy vết dòng tiền; việc khóa ví nhận tiền vẫn cần Risk Ops Hội sở ký duyệt.',
      },
      PB1_MESSAGE_ATO,
    );
  }

  if (policy.tier === 'HARD_BLOCKER') {
    const debt = sum(accounts.map((a) => a.paylater_active_debt_vnd ?? 0));
    const pending = sum(accounts.map((a) => a.savings_pending_withdrawal_vnd ?? 0));
    const reasons = [
      ...(debt > 0 ? [`dư nợ Ví Trả Sau ${vnd(debt)}`] : []),
      ...(pending > 0 ? [`lệnh rút Túi Thần Tài ${vnd(pending)} đang chờ`] : []),
    ];
    if (reasons.length === 0) {
      return withMessage(
        {
          ...policyBase(policy),
          summary: `Chưa thể hợp nhất ví: chưa xác định rõ đâu là ví cũ và đâu là ví mới trong ${group}. Cần kiểm tra lại danh sách ví của khách trước khi trình ký duyệt.`,
        },
        PB1_MESSAGE_UNRESOLVED,
      );
    }
    return withMessage(
      {
        ...policyBase(policy),
        summary: `Chưa thể hợp nhất ví: ${group} còn ${reasons.join(' và ')}. Nút ký duyệt bị khóa cho tới khi khách xử lý xong.`,
      },
      PB1_MESSAGE_BLOCKED,
    );
  }

  return withMessage(
    {
      ...policyBase(policy),
      summary:
        `Đủ điều kiện hợp nhất ví: ${group} không còn dư nợ Ví Trả Sau và không có lệnh rút Túi Thần Tài đang chờ; điểm nguy cơ chiếm đoạt tài khoản cao nhất là ${maxAto}/100. ` +
        'Sau khi ký duyệt, hệ thống chuyển số dư ví cũ sang ví mới, hủy liên kết ngân hàng cũ rồi gửi khách liên kết để tự gắn số điện thoại chính chủ (hiệu lực 30 phút).',
    },
    PB1_MESSAGE_OK,
  );
}

// ---- PB2: Tra soát giao dịch ----

function reconcileBrief(policy: PolicyEvaluationResult, recon: Transaction3WayResult): FixedBrief {
  const mismatch = policy.warnings?.some((w) => w.code === 'AMOUNT_MISMATCH')
    ? ' Lưu ý: số tiền trên ảnh bill khác số tiền trong sổ cái.'
    : '';

  if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
    return {
      ...policyBase(policy),
      summary: `Kết luận: bill giả mạo. Mã giao dịch ${recon.txn_id} không có trong sổ cái nên không có giao dịch thật nào để gạch nợ hay hoàn tiền. Khi ký duyệt, hệ thống không ghi bút toán nào vào ví, chỉ lưu nhật ký và gửi cảnh báo kèm bằng chứng sổ cái cho chủ quán.${mismatch}`,
      customerDraftMessage: `Chào Quý chủ quán, MoMo đã đối soát mã ${recon.txn_id} trong sổ cái và không tìm thấy giao dịch này. Ảnh chuyển khoản Quý chủ quán nhận được không phải giao dịch thật; vui lòng không giao hàng hay hoàn tiền dựa trên ảnh này.`,
    };
  }

  const r = recon.record;
  const amount = vnd(r.amount_vnd);
  if (policy.tier === 'HARD_BLOCKER') {
    return {
      ...policyBase(policy),
      summary: `Giao dịch ${r.txn_id} (${amount}) đã được đối soát xong: ${describeReconcileState(r)}. Không còn việc nào cần ký duyệt, chỉ cần báo kết quả cho khách và chủ quán.${mismatch}`,
      customerDraftMessage: `Chào bạn, MoMo đã đối soát giao dịch ${r.txn_id} (${amount}) và xác nhận giao dịch đã được xử lý xong. Không phát sinh hoàn tiền thêm.`,
    };
  }
  if (r.bank_switch_status === 'TIMEOUT_68') {
    return {
      ...policyBase(policy),
      summary: `Tiền đang kẹt giữa ví và ngân hàng: giao dịch ${r.txn_id} (${amount}) đã trừ tiền ví khách nhưng ${wordsOf(BANK_SWITCH_WORDS, r.bank_switch_status)}, nên chủ quán chưa nhận được tiền. Đề xuất gạch nợ bù cho chủ quán; hệ thống chỉ thực hiện một lần nên không chi trả hai lần.${mismatch}`,
      customerDraftMessage: `Chào bạn, giao dịch ${r.txn_id} (${amount}) đã bị trừ tiền nhưng ngân hàng phản hồi chậm. MoMo đang gạch nợ bù cho chủ quán nên bạn không cần thanh toán lại.`,
    };
  }
  return {
    ...policyBase(policy),
    summary: `Giao dịch ${r.txn_id} (${amount}) đã trừ tiền ví khách nhưng ${wordsOf(BANK_SWITCH_WORDS, r.bank_switch_status)}, nên tiền không tới chủ quán. Đề xuất hoàn ${amount} về ví khách; hệ thống chỉ thực hiện một lần nên không hoàn tiền hai lần.${mismatch}`,
    customerDraftMessage: `Chào bạn, giao dịch ${r.txn_id} (${amount}) không thành công tại ngân hàng. MoMo sẽ hoàn ${amount} về ví của bạn sau khi yêu cầu được duyệt.`,
  };
}

// ---- PB3: Chặn tiền lừa đảo ----

const PB3_REASSURANCE_WITH_TARGETS =
  'Chào bạn, MoMo rất tiếc về sự việc bạn gặp phải và đã tiếp nhận báo cáo của bạn. ' +
  'Chúng tôi đang truy vết dòng tiền và đề xuất khóa các ví nhận tiền để chặn tiền chuyển đi tiếp. ' +
  'Hiện chưa thể cam kết thu hồi được toàn bộ số tiền, nhưng MoMo sẽ cố gắng hết sức và báo kết quả cho bạn ngay khi có. ' +
  'Bạn tuyệt đối không cung cấp mã OTP hay mật khẩu cho bất kỳ ai, kể cả người xưng là nhân viên MoMo.';

const PB3_REASSURANCE_FOLLOW_UP =
  'Chào bạn, MoMo đã tiếp nhận báo cáo của bạn và đang tiếp tục theo dõi dòng tiền liên quan. ' +
  'Hiện chưa có đủ cơ sở để khóa ví nhận tiền, nhưng chúng tôi sẽ cập nhật cho bạn ngay khi có thông tin mới. ' +
  'Bạn tuyệt đối không cung cấp mã OTP hay mật khẩu cho bất kỳ ai, và nên giữ lại tin nhắn, ảnh chuyển khoản để hỗ trợ việc xử lý.';

interface ScamFacts {
  root: string;
  edges: MoneyTrailGraph['edges'];
  /** Same target rule as the Saga (policy-engine freezeCandidates): flagged accounts, never the traced root. */
  targets: string[];
  outflowVnd: number;
  sharedDevice: boolean;
  maxTargetRisk: number;
}

function scamFacts(graph: MoneyTrailGraph): ScamFacts {
  const root = graph.rootAccountId ?? '';
  const edges = graph.edges ?? [];
  const rootKey = root.trim().toUpperCase();
  const targets = [...new Set(graph.flaggedAccountIds ?? [])].filter((id) => id.trim().toUpperCase() !== rootKey);
  const toTargets = edges.filter((e) => targets.includes(e.to_account_id));
  return {
    root,
    edges,
    targets,
    outflowVnd: sum(edges.filter((e) => e.from_account_id === root).map((e) => e.amount_vnd)),
    sharedDevice: toTargets.some((e) => e.device_shared),
    maxTargetRisk: Math.max(0, ...toTargets.map((e) => e.target_risk_score ?? 0)),
  };
}

function scamExplanation(graph: MoneyTrailGraph, facts: ScamFacts): string {
  if (facts.targets.length === 0) {
    return [
      `Tiền từ ví của khách đã được truy vết qua ${facts.edges.length} lần chuyển trong ${graph.withinMinutes} phút gần nhất, nhưng chưa có ví nhận nào đủ dấu hiệu nguy cơ cao để khóa.`,
      'Khóa nhầm ví của người khác gây ảnh hưởng lớn nên hệ thống chỉ đề xuất khóa khi có dấu hiệu rõ ràng.',
      'Nhân viên tiếp tục theo dõi dòng tiền và truy vết lại nếu xuất hiện thêm giao dịch đáng ngờ.',
    ].join(' ');
  }
  const traits = [
    ...(facts.sharedDevice ? ['dùng chung thiết bị'] : []),
    ...(facts.maxTargetRisk > 0 ? [`điểm nguy cơ cao nhất ${facts.maxTargetRisk}/100`] : []),
  ];
  const traitText = traits.length > 0 ? ` (${traits.join(', ')})` : '';
  return [
    `Tiền từ ví của khách đã được chuyển qua nhiều ví liên tiếp trong ${graph.withinMinutes} phút gần nhất, và ${facts.targets.length} ví nhận bị đánh dấu nguy cơ cao${traitText}.`,
    'Cách chuyển này thường gặp khi kẻ lừa đảo đang tẩu tán tiền.',
    'Hệ thống đề xuất khóa chiều tiền ra của các ví nhận để tiền không chảy đi tiếp; ví của khách không bị khóa.',
    'Việc khóa chỉ được thực hiện sau khi Risk Ops Hội sở ký duyệt.',
  ].join(' ');
}

function scamFreezeBrief(policy: PolicyEvaluationResult, graph: MoneyTrailGraph): FixedBrief {
  const facts = scamFacts(graph);

  if (policy.tier === 'HUMAN_APPROVAL_REQUIRED' && facts.targets.length > 0) {
    return {
      ...policyBase(policy),
      summary:
        `Đã truy vết dòng tiền ${graph.depthHops} tầng trong ${graph.withinMinutes} phút gần nhất từ ví ${facts.root}: có ${facts.edges.length} lần chuyển tiền, ${vnd(facts.outflowVnd)} rời khỏi ví gốc và ${facts.targets.length} ví nhận có nguy cơ cao (${facts.targets.join(', ')}). ` +
        'Đề xuất khóa chiều tiền ra của các ví nhận; việc khóa cần Risk Ops Hội sở ký duyệt và không áp dụng cho ví của người bị lừa.',
      customerDraftMessage: PB3_REASSURANCE_WITH_TARGETS,
      explanation: scamExplanation(graph, facts),
      reassurance: PB3_REASSURANCE_WITH_TARGETS,
    };
  }
  return {
    ...policyBase(policy),
    summary: `Đã truy vết dòng tiền từ ví ${facts.root}: có ${facts.edges.length} lần chuyển tiền nhưng chưa có ví nhận nào đủ nguy cơ cao (từ 75/100) để khóa khẩn cấp. Tiếp tục theo dõi dòng tiền.`,
    customerDraftMessage: PB3_REASSURANCE_FOLLOW_UP,
    explanation: scamExplanation(graph, facts),
    reassurance: PB3_REASSURANCE_FOLLOW_UP,
  };
}

// ---- PB4: Thừa kế ví ----

function estateBrief(policy: PolicyEvaluationResult, audit: EstateAuditResult, phase: EstateBriefPhase): FixedBrief {
  const plan = policy.estateSettlement;

  if (phase === 'PHASE_2') {
    if (!policy.allowedToExecute) {
      const unmet = (policy.errorCodes ?? [])
        .map((c) => LEGAL_CODE_LABEL[c])
        .filter((label): label is string => Boolean(label));
      return {
        ...policyBase(policy),
        summary: `Chưa thể chi trả thừa kế: văn bản công chứng chưa đáp ứng ${unmet.length > 0 ? unmet.join(' và ') : 'điều kiện pháp lý'} nên chưa thể trình Risk Ops Hội sở. Cần gia đình bổ sung hoặc sửa văn bản công chứng.`,
        customerDraftMessage:
          'Kính gửi Quý gia đình, văn bản công chứng phân chia di sản chưa đáp ứng điều kiện về thời hạn niêm yết hoặc tỷ lệ hưởng. Vui lòng bổ sung hoặc sửa văn bản để MoMo tiếp tục thủ tục thừa kế.',
      };
    }
    const cap = plan?.capApplied
      ? `; phần nợ vượt di sản ${vnd(plan.authorizedPartnerLoansVnd - plan.deductedDebtVnd)} không được đòi từ người thừa kế`
      : '';
    return {
      ...policyBase(policy),
      summary: `Đủ điều kiện chi trả thừa kế: văn bản đã niêm yết đủ 15 ngày (Điều 59 Luật Công chứng 2024) và tổng tỷ lệ hưởng đúng 100%. Hệ thống khấu trừ nợ có ủy quyền ${vnd(plan?.deductedDebtVnd ?? 0)} trong phạm vi di sản (Điều 615 Bộ luật Dân sự 2015)${cap}, tạm giữ ${vnd(plan?.holdVnd ?? 0)} đang tranh chấp và chi trả ròng ${vnd(plan?.netPayoutVnd ?? 0)} cho người thừa kế. Cần HTKH tuyến dưới trình và Risk Ops Hội sở ký duyệt.`,
      customerDraftMessage:
        'Kính gửi Quý gia đình, hồ sơ thừa kế đã đủ điều kiện và đang chờ Risk Ops Hội sở ký duyệt chi trả. MoMo sẽ thông báo ngay khi khoản di sản được chuyển cho người thừa kế.',
    };
  }

  const autoDebits = openObligations(audit).filter(
    (o) => o.category === 'AUTO_DEBIT_BANK' || o.category === 'RECURRING_SUBSCRIPTION',
  ).length;
  const deathDate = viDate(audit.effectiveDate);
  const finding = policy.escalation
    ? `phát hiện ${audit.postDateTransactions.length} giao dịch phát sinh sau ngày mất ${deathDate}, tổng tiền rút ${vnd(policy.escalation.totalOutflowVnd)}`
    : `chưa phát hiện giao dịch nào sau ngày mất ${deathDate}`;
  const proposal = `Đề xuất tạm khóa ví và tạm dừng ${autoDebits} lệnh trích nợ tự động hoặc định kỳ${policy.escalation ? ', đồng thời mở ticket chuyển cấp để truy vết dòng tiền rút sau ngày mất' : ''}.`;
  const net = plan
    ? ` Di sản ròng dự kiến ${vnd(plan.netPayoutVnd)}: ví ${vnd(audit.walletBalanceVnd)} cộng Túi Thần Tài ${vnd(audit.savingsBalanceVnd)}, trừ nợ có ủy quyền ${vnd(plan.deductedDebtVnd)} và khoản tranh chấp tạm giữ ${vnd(plan.holdVnd)}.`
    : '';
  return {
    ...policyBase(policy),
    summary: `Tạm khóa ví để bảo vệ di sản: ${finding}. ${proposal}${net} Việc chi trả cho người thừa kế chỉ trình được sau khi xác nhận văn bản công chứng phân chia di sản.`,
    customerDraftMessage:
      'Kính gửi Quý gia đình, MoMo xin chia buồn cùng gia đình. Tài sản trong ví sẽ được tạm giữ để bảo vệ di sản trong thời gian Quý gia đình hoàn tất thủ tục; vui lòng niêm yết thông báo thừa kế tối thiểu 15 ngày và công chứng văn bản phân chia di sản để MoMo tiến hành chi trả cho người thừa kế.',
  };
}

function fixedBrief(req: DecisionBriefRequest, sanitized: Record<string, unknown>): FixedBrief {
  const { policy } = req;
  if (!policy) return genericBrief(null);
  switch (req.playbook) {
    case 'PLAYBOOK_1_CONSOLIDATION': {
      const cluster = asIdentityCluster(sanitized);
      return cluster ? consolidationBrief(policy, cluster) : genericBrief(policy);
    }
    case 'PLAYBOOK_2_RECONCILE': {
      const recon = asReconcile(sanitized);
      return recon ? reconcileBrief(policy, recon) : genericBrief(policy);
    }
    case 'PLAYBOOK_3_SCAM_FREEZE': {
      const graph = asMoneyTrail(sanitized);
      return graph ? scamFreezeBrief(policy, graph) : genericBrief(policy);
    }
    case 'PLAYBOOK_4_ESTATE': {
      const audit = asEstateAudit(sanitized);
      const phase = req.estatePhase ?? (policy.errorCodes ? 'PHASE_2' : 'PHASE_1');
      return audit ? estateBrief(policy, audit, phase) : genericBrief(policy);
    }
  }
}

/**
 * The fixed texts of the brief of a ticket, with no model call: what every part falls back to. Exported so a test
 * can check the four playbooks' templates for technical words without a provider.
 */
export function buildFixedBrief(req: DecisionBriefRequest): FixedBrief {
  return fixedBrief(req, sanitizePayloadForLlm(req.rawFinqlResult));
}

// -----------------------------------------------------------------------------
// Model prompts. Every prompt asks for plain Vietnamese a back-office clerk understands, and holds only masked facts:
// ids, statuses in words, counts and formatted amounts (never a name, a phone or an ID number), wrapped in
// `redactLongDigitRuns` as the last guard.
// -----------------------------------------------------------------------------

/** What the staff UI calls each workflow; the model never sees the internal playbook code. */
const PLAYBOOK_TOPIC: Record<PlaybookType, string> = {
  PLAYBOOK_1_CONSOLIDATION: 'hợp nhất ví',
  PLAYBOOK_2_RECONCILE: 'tra soát giao dịch',
  PLAYBOOK_3_SCAM_FREEZE: 'chặn tiền lừa đảo',
  PLAYBOOK_4_ESTATE: 'thừa kế ví',
};

/** Data minimization: ids, statuses in words, counts and formatted amounts only (no names, phones, ID numbers or notes). */
function briefFactsForLlm(p: Record<string, unknown>): Record<string, unknown> {
  const cluster = asIdentityCluster(p);
  if (cluster) {
    return {
      accounts: cluster.accounts.map((a) => ({
        account_id: a.account_id,
        cif_id: a.cif_id,
        status: wordsOf(WALLET_STATUS_WORDS, a.status),
        available: vnd(a.available_vnd),
        paylater_debt: vnd(a.paylater_active_debt_vnd),
        savings_pending_withdrawal: vnd(a.savings_pending_withdrawal_vnd),
        sim_recycled: a.is_recycled_sim,
        account_takeover_risk_score: a.ato_risk_score,
        device: describeMaskedDevice(a.device_fingerprint), // already reduced to a NEW_DEVICE summary by the Tier 1 mask
      })),
    };
  }
  const recon = asReconcile(p);
  if (recon) {
    return recon.reconciliationStatus === 'FOUND'
      ? {
          result: 'có trong sổ cái',
          txn_id: recon.record.txn_id,
          amount: vnd(recon.record.amount_vnd),
          wallet: wordsOf(WALLET_LEDGER_WORDS, recon.record.wallet_ledger_status),
          bank: wordsOf(BANK_SWITCH_WORDS, recon.record.bank_switch_status),
          merchant: wordsOf(MERCHANT_ACK_WORDS, recon.record.merchant_ack_status),
        }
      : { result: 'không có trong sổ cái', txn_id: recon.txn_id };
  }
  const graph = asMoneyTrail(p);
  if (graph) {
    return {
      rootAccountId: graph.rootAccountId,
      depthHops: graph.depthHops,
      withinMinutes: graph.withinMinutes,
      edges: graph.edges.map((e) => ({
        from: e.from_account_id,
        to: e.to_account_id,
        amount: vnd(e.amount_vnd),
        device_shared: e.device_shared,
        target_risk_score: e.target_risk_score,
      })),
      flaggedAccountIds: graph.flaggedAccountIds,
    };
  }
  const audit = asEstateAudit(p);
  if (audit) {
    return {
      effectiveDate: audit.effectiveDate,
      wallet: vnd(audit.walletBalanceVnd),
      savings: vnd(audit.savingsBalanceVnd),
      obligations: audit.obligations.map((o) => ({
        group: wordsOf(OBLIGATION_GROUP_NAMES, o.category),
        provider: o.provider_name,
        amount: vnd(o.amount_vnd),
        status: wordsOf(OBLIGATION_STATUS_WORDS, o.status),
      })),
      postDateTransactions: audit.postDateTransactions.map((t) => ({
        txn_id: t.txn_id,
        amount: vnd(t.amount_vnd),
        direction: describeMoneyDirection(t.direction),
        date: String(t.created_at).slice(0, 10),
      })),
    };
  }
  return {};
}

/** The policy as the model reads it: a verdict and sentences, no tier or code. */
function policyFactsForLlm(policy: PolicyEvaluationResult | null): Record<string, unknown> | null {
  if (!policy) return null;
  return {
    ketLuan: policy.allowedToExecute ? 'Được phép thực hiện sau khi nhân viên ký duyệt' : 'Chưa đủ điều kiện',
    dieuKienChuaDat: policy.blockers,
    luuY: (policy.warnings ?? []).map((w) => w.message),
    quyTacApDung: policy.deterministicRules,
    deXuat: policy.recommendedAction,
  };
}

function decisionBriefPrompt(req: DecisionBriefRequest, sanitized: Record<string, unknown>, fixed: FixedBrief): string {
  return redactLongDigitRuns(
    promptBlock(
      'du_lieu',
      `Loại ticket: ${PLAYBOOK_TOPIC[req.playbook]}\n` +
        `Kết quả kiểm tra điều kiện: ${JSON.stringify(policyFactsForLlm(req.policy))}\n` +
        `Dữ kiện đã che thông tin cá nhân: ${JSON.stringify(briefFactsForLlm(sanitized))}\n` +
        `Bản tóm tắt theo mẫu (tham khảo, hãy viết lại cho dễ đọc): ${fixed.summary}`,
    ),
  );
}

/** PB3: explain to the staff what happened to the money and what the system proposes and why. */
function explanationPrompt(req: DecisionBriefRequest, sanitized: Record<string, unknown>, template: string): string {
  return redactLongDigitRuns(
    promptBlock(
      'du_lieu',
      `Đề xuất của hệ thống: ${req.policy?.recommendedAction ?? ''}\n` +
        `Dữ kiện dòng tiền đã che thông tin cá nhân: ${JSON.stringify(briefFactsForLlm(sanitized))}\n` +
        `Giải thích theo mẫu (tham khảo, hãy viết lại cho dễ đọc): ${template}`,
    ),
  );
}

/** PB3: a warm message the staff may send to the customer who reported the scam. */
function scamReassurancePrompt(sanitized: Record<string, unknown>, template: string): string {
  const graph = asMoneyTrail(sanitized);
  const facts = graph ? scamFacts(graph) : null;
  const counts = {
    transferCount: facts?.edges.length ?? 0,
    highRiskWalletCount: facts?.targets.length ?? 0,
    amountLeftCustomerWallet: vnd(facts?.outflowVnd ?? 0),
  };
  return redactLongDigitRuns(
    promptBlock(
      'du_lieu',
      `Dữ kiện đã che thông tin cá nhân: ${JSON.stringify(counts)}\n` +
        `Lời trấn an theo mẫu (tham khảo, hãy viết lại cho tự nhiên): ${template}`,
    ),
  );
}

/** PB1: a short message to the customer about the consolidation request. */
function consolidationMessagePrompt(req: DecisionBriefRequest, template: string): string {
  const policy = req.policy;
  const situation =
    policy?.tier === 'AUTO_ESCALATE_ATO'
      ? 'MoMo tạm dừng yêu cầu hợp nhất ví để bảo vệ tài khoản vì phát hiện thao tác từ thiết bị lạ'
      : policy?.allowedToExecute
        ? 'yêu cầu hợp nhất ví hợp lệ; sau khi nhân viên ký duyệt, khách nhận một liên kết bảo mật có hiệu lực 30 phút để gắn số điện thoại chính chủ mới'
        : 'yêu cầu hợp nhất ví chưa thể thực hiện (còn dư nợ Ví Trả Sau, lệnh rút Túi Thần Tài đang chờ, hoặc cần kiểm tra thêm)';
  return redactLongDigitRuns(
    promptBlock('du_lieu', `Tình huống: ${situation}.\n` + `Tin nhắn theo mẫu (tham khảo, hãy viết lại cho tự nhiên): ${template}`),
  );
}

/**
 * Model text → one clean paragraph: markdown stripped, digit runs masked, length capped. Returns ''
 * when nothing usable is left (empty answer, or a stray OUT_OF_SCOPE code), so the caller uses the
 * part's own fixed text instead.
 */
function cleanModelProse(text: string, max: number): string {
  if (detectOutOfScope(text)) return '';
  const prose = normalizePlainText(text, 'prose');
  return prose === '' ? '' : capText(redactLongDigitRuns(prose), max);
}

/**
 * One model request for one part of the brief: a task system prompt, the data in a <du_lieu> block,
 * and the overall deadline. A fallback answer or an empty one gives the part's own fixed text (mode
 * `fallback`); a real answer is cleaned to plain prose, masked for digit runs, capped, and keeps the
 * mode of the provider that wrote it.
 */
async function writePart(
  task: SynthesisTask,
  prompt: string,
  fixed: string,
  maxChars: number,
  deadlineAt?: number,
): Promise<BriefPart> {
  const res = await aiRouter.synthesizeText(prompt, { system: systemPromptFor(task), deadlineAt });
  const modelText = res.aiMode === 'fallback' ? '' : cleanModelProse(res.data, maxChars);
  if (modelText === '') return { text: fixed, aiMode: 'fallback' };
  return { text: modelText, aiMode: res.aiMode };
}

/**
 * Builds the ticket's Decision Brief from the policy result. Zero-PII-to-LLM: every prompt holds only policy texts and
 * facts taken from `sanitizePayloadForLlm(raw)`. The summary, and for PB3 the explanation and the reassurance (PB1: the
 * message to the customer), are separate requests that run side by side, so a brief takes as long as the slowest
 * one. Each falls back to its own fixed text; `aiMode` of the brief is the mode of the summary.
 */
export async function synthesizeDecisionBrief(req: DecisionBriefRequest): Promise<DecisionBrief> {
  const sanitized = sanitizePayloadForLlm(req.rawFinqlResult);
  const fixed = fixedBrief(req, sanitized);
  const { deadlineAt } = req;
  const [summary, explanation, reassurance] = await Promise.all([
    writePart('BRIEF_SUMMARY', decisionBriefPrompt(req, sanitized, fixed), fixed.summary, MAX_BRIEF_SUMMARY_CHARS, deadlineAt),
    fixed.explanation === undefined
      ? undefined
      : writePart(
          'BRIEF_EXPLANATION',
          explanationPrompt(req, sanitized, fixed.explanation),
          fixed.explanation,
          MAX_BRIEF_PART_CHARS,
          deadlineAt,
        ),
    fixed.reassurance === undefined
      ? undefined
      : req.playbook === 'PLAYBOOK_3_SCAM_FREEZE'
        ? writePart('BRIEF_REASSURANCE', scamReassurancePrompt(sanitized, fixed.reassurance), fixed.reassurance, MAX_BRIEF_PART_CHARS, deadlineAt)
        : writePart(
            'BRIEF_CUSTOMER_MESSAGE',
            consolidationMessagePrompt(req, fixed.reassurance),
            fixed.reassurance,
            MAX_BRIEF_PART_CHARS,
            deadlineAt,
          ),
  ]);
  return {
    summary: summary.text,
    keyFindings: fixed.keyFindings,
    recommendedAction: fixed.recommendedAction,
    ...(fixed.customerDraftMessage === undefined ? {} : { customerDraftMessage: fixed.customerDraftMessage }),
    ...(explanation ? { explanation } : {}),
    ...(reassurance ? { reassurance } : {}),
    citedTaskIds: [...req.citedTaskIds],
    aiMode: summary.aiMode,
  };
}

// -----------------------------------------------------------------------------
// Copilot Chat
// -----------------------------------------------------------------------------

function describeFinqlResult(p: Record<string, unknown>): string {
  const cluster = asIdentityCluster(p);
  if (cluster) {
    const accounts = cluster.accounts;
    const maxAto = Math.max(0, ...accounts.map((a) => a.ato_risk_score ?? 0));
    const debt = sum(accounts.map((a) => a.paylater_active_debt_vnd ?? 0));
    const ids = accounts.map((a) => a.account_id).join(', ');
    const owner = cluster.matchedCifIds.length > 0 ? cluster.matchedCifIds.join(', ') : '(không có mã khách khớp)';
    return `Nhóm ví của khách ${owner} gồm ${accounts.length} ví${ids ? ` (${ids})` : ''}; điểm nguy cơ chiếm đoạt tài khoản cao nhất ${maxAto}/100${debt > 0 ? `; dư nợ Ví Trả Sau ${vnd(debt)}` : ''}.`;
  }
  const recon = asReconcile(p);
  if (recon) {
    if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
      return `Mã ${recon.txn_id} không có trong sổ cái, đây là dấu hiệu của bill giả mạo.`;
    }
    const r = recon.record;
    return `Giao dịch ${r.txn_id} (${vnd(r.amount_vnd)}) đã được đối chiếu 3 bên: ${describeReconcileState(r)}.`;
  }
  const graph = asMoneyTrail(p);
  if (graph) {
    const flagged = graph.flaggedAccountIds;
    return `Dòng tiền truy vết từ ví ${graph.rootAccountId}: ${graph.edges.length} giao dịch chuyển tiền, ${flagged.length} ví nguy cơ cao${flagged.length > 0 ? ` (${flagged.join(', ')})` : ''}.`;
  }
  const audit = asEstateAudit(p);
  if (audit) {
    const open = openObligations(audit);
    return `Hồ sơ thừa kế (ngày mất ${viDate(audit.effectiveDate)}): Ví ${vnd(audit.walletBalanceVnd)}, Túi Thần Tài ${vnd(audit.savingsBalanceVnd)}, ${open.length} nghĩa vụ còn hiệu lực (tổng ${vnd(sum(open.map((o) => o.amount_vnd)))}), ${audit.postDateTransactions.length} giao dịch phát sinh sau ngày mất.`;
  }
  return 'Việc tra cứu chưa trả về dữ liệu để trả lời câu hỏi này; vui lòng kiểm tra trạng thái trong Tasks & Audit log.';
}

/** Cap on the model-written part of a Copilot answer (the source line is added after it). */
export const MAX_COPILOT_ANSWER_CHARS = 1500;

/** Cap on the model-written family condolence body. */
export const MAX_FAMILY_BODY_CHARS = 800;

/** How an out-of-scope question was recognised: the model's OUT_OF_SCOPE code or the fallback keyword list. */
export type OutOfScopeDetection = 'MODEL' | 'KEYWORD';

export interface GroundedCopilotAnswer {
  answer: string;
  aiMode: AiMode;
  sanitizedContext: Record<string, unknown>;
  /** True when the question was refused; `answer` is then COPILOT_OUT_OF_SCOPE_MESSAGE with no source line. */
  outOfScope: boolean;
  detectedBy: OutOfScopeDetection | null;
}

function sourceLine(citedTaskIds: readonly string[]): string {
  return citedTaskIds.length > 0
    ? `\n\nNguồn: kết quả tra cứu ${citedTaskIds.join(', ')} (xem trong Tasks & Audit log)`
    : '';
}

/** Copilot user message: the typed question and the masked FinQL result as two tagged data blocks. */
function copilotUserPrompt(question: string, sanitizedContext: Record<string, unknown>, citedTaskIds: readonly string[]): string {
  // The typed question and free-text fields are not covered by the field masker: redact digit runs.
  return redactLongDigitRuns(
    `${promptBlock('cau_hoi', question)}\n` +
      promptBlock('du_lieu', `Task FinQL: ${citedTaskIds.join(', ')}\n${JSON.stringify(sanitizedContext)}`),
  );
}

export async function answerGroundedCopilotQuestion(params: {
  question: string;
  rawFinqlResult: Record<string, unknown>;
  citedTaskIds: string[];
  /** Overall AI deadline of the chat request (epoch ms). */
  deadlineAt?: number;
}): Promise<GroundedCopilotAnswer> {
  const sanitizedContext = sanitizePayloadForLlm(params.rawFinqlResult);
  const prompt = copilotUserPrompt(params.question, sanitizedContext, params.citedTaskIds);
  const refused = (aiMode: AiMode, detectedBy: OutOfScopeDetection): GroundedCopilotAnswer => ({
    answer: COPILOT_OUT_OF_SCOPE_MESSAGE,
    aiMode,
    sanitizedContext,
    outOfScope: true,
    detectedBy,
  });

  const res = await aiRouter.synthesizeText(prompt, {
    system: systemPromptFor('COPILOT_ANSWER'),
    deadlineAt: params.deadlineAt,
  });
  if (res.aiMode !== 'fallback' && detectOutOfScope(res.data)) return refused(res.aiMode, 'MODEL');

  const modelAnswer = res.aiMode === 'fallback' ? '' : normalizePlainText(res.data, 'list');
  if (modelAnswer === '') {
    // Deterministic path (no model, or an empty model answer): only the keyword list can refuse here.
    if (matchesOutOfScopeKeywords(params.question)) return refused('fallback', 'KEYWORD');
    return {
      answer: `${describeFinqlResult(sanitizedContext)}${sourceLine(params.citedTaskIds)}`,
      aiMode: 'fallback',
      sanitizedContext,
      outOfScope: false,
      detectedBy: null,
    };
  }
  return {
    answer: `${capText(redactLongDigitRuns(modelAnswer), MAX_COPILOT_ANSWER_CHARS)}${sourceLine(params.citedTaskIds)}`,
    aiMode: res.aiMode,
    sanitizedContext,
    outOfScope: false,
    detectedBy: null,
  };
}

export interface FinqlConsoleExplanation {
  answer: string;
  aiMode: AiMode;
  citedTaskIds: string[];
}

/**
 * FinQL Console: explains the result of a command the staff member just ran. There is no typed question, so the
 * out-of-scope check of `answerGroundedCopilotQuestion` does not apply. The result is masked first (Zero-PII-to-LLM) and
 * the query text goes through the digit-run redaction, so a national id typed in the command never reaches the model.
 * A model failure, a timeout or an empty answer falls back to the fixed sentence, never to an error.
 */
export async function explainFinqlResult(params: {
  compiledFinql: string | null;
  rawFinqlResult: Record<string, unknown>;
  citedTaskIds: string[];
  deadlineAt?: number;
}): Promise<FinqlConsoleExplanation> {
  const sanitizedContext = sanitizePayloadForLlm(params.rawFinqlResult);
  const prompt = redactLongDigitRuns(
    promptBlock(
      'du_lieu',
      `Task FinQL: ${params.citedTaskIds.join(', ')}\nLệnh đã chạy: ${params.compiledFinql ?? 'không rõ'}\nKết quả: ${JSON.stringify(sanitizedContext)}`,
    ),
  );

  const res = await aiRouter.synthesizeText(prompt, {
    system: systemPromptFor('FINQL_CONSOLE_EXPLAIN'),
    deadlineAt: params.deadlineAt,
  });
  const modelAnswer = res.aiMode === 'fallback' ? '' : normalizePlainText(res.data, 'list');
  if (modelAnswer === '') {
    return {
      // The console shows the task id and the link to Tasks & Audit log itself, so there is no "Nguồn:" line here.
      answer: describeFinqlResult(sanitizedContext),
      aiMode: 'fallback',
      citedTaskIds: params.citedTaskIds,
    };
  }
  return {
    answer: capText(redactLongDigitRuns(modelAnswer), MAX_COPILOT_ANSWER_CHARS),
    aiMode: res.aiMode,
    citedTaskIds: params.citedTaskIds,
  };
}

// -----------------------------------------------------------------------------
// PB4: Bản nháp Thông báo Chia buồn & Hướng dẫn Gia đình (Block 3 of HtkhEstateAdvisory)
// -----------------------------------------------------------------------------

type FamilyCondolenceDraft = HtkhEstateAdvisory['familyCondolenceDraft'];

const FAMILY_GREETING = 'Kính gửi Quý gia đình,';

/** Fixed legal guidance (not model-generated): the 15-day notice, notarization and partner services. */
const FAMILY_NEXT_STEPS: readonly string[] = [
  'Niêm yết thông báo thừa kế tại UBND cấp xã tối thiểu 15 ngày theo Điều 59 Luật Công chứng 2024.',
  'Công chứng Văn bản thỏa thuận phân chia di sản, ghi rõ tỷ lệ hưởng của từng người thừa kế (tổng đúng 100%).',
  'Chủ động đóng hoặc hủy các dịch vụ liên kết tại đối tác (ngân hàng, Apple, Google...) nếu Quý gia đình không muốn tiếp tục.',
  'Mang Văn bản công chứng và giấy tờ tùy thân của người thừa kế đến quầy để hoàn tất thủ tục chi trả thừa kế.',
];

function deterministicFamilyBody(hasAutoDebits: boolean): string {
  const autoDebitSentence = hasAutoDebits
    ? ' Các lệnh trích nợ tự động liên kết với ví đã được tạm dừng để tránh phát sinh khoản trừ ngoài ý muốn.'
    : '';
  return (
    'MoMo xin gửi lời chia buồn sâu sắc tới Quý gia đình. ' +
    'Chúng tôi đã tạm giữ tài sản trong ví để bảo vệ di sản trong thời gian Quý gia đình hoàn tất thủ tục thừa kế.' +
    autoDebitSentence +
    ' Mọi khoản tiền chỉ được chi trả cho người thừa kế hợp pháp sau khi hồ sơ được Hội sở xác nhận.'
  );
}

/**
 * Data minimization first: the model gets counts and flags only (no identifiers, names, balances).
 * `sanitizePayloadForLlm` still runs over the context as a backstop for any field added later.
 */
function buildFamilyDraftContext(audit: EstateAuditResult): Record<string, unknown> {
  const open = openObligations(audit);
  const count = (category: string) => open.filter((o) => o.category === category).length;
  return sanitizePayloadForLlm({
    effectiveDate: audit.effectiveDate,
    autoDebitCount: count('AUTO_DEBIT_BANK') + count('RECURRING_SUBSCRIPTION'),
    hasPartnerLoan: count('PARTNER_LOAN') > 0,
    hasPendingDispute: count('PENDING_DISPUTE_FEE') > 0,
    hasPostDeathActivity: audit.postDateTransactions.length > 0,
  });
}

/**
 * Fixed family notice (no model call). The PB4 Saga releases this text through the Transactional
 * Outbox, and it is also the fallback draft below, so both always say the same thing.
 */
export function buildFamilyNoticeTemplate(audit: EstateAuditResult): Omit<FamilyCondolenceDraft, 'aiMode'> {
  const hasAutoDebits = Number(buildFamilyDraftContext(audit).autoDebitCount) > 0;
  return { greeting: FAMILY_GREETING, body: deterministicFamilyBody(hasAutoDebits), nextSteps: [...FAMILY_NEXT_STEPS] };
}

/**
 * Drafts the family condolence notice. Zero-PII-to-LLM: the prompt is built only from
 * `buildFamilyDraftContext`. In fallback mode (no provider, 429/5xx, timeout) the body is a
 * deterministic Vietnamese template, never the generic fallback summary string.
 */
export async function synthesizeFamilyCondolenceDraft(
  audit: EstateAuditResult,
  options: { deadlineAt?: number } = {},
): Promise<FamilyCondolenceDraft> {
  const context = buildFamilyDraftContext(audit);

  // Instructions live in the FAMILY_DRAFT system prompt; the user message carries data only.
  const prompt = redactLongDigitRuns(promptBlock('du_lieu', `Dữ liệu đã che thông tin cá nhân: ${JSON.stringify(context)}`));

  const res = await aiRouter.synthesizeText(prompt, {
    system: systemPromptFor('FAMILY_DRAFT'),
    deadlineAt: options.deadlineAt,
  });
  const aiBody = res.aiMode === 'fallback' ? '' : cleanModelProse(res.data, MAX_FAMILY_BODY_CHARS);
  if (aiBody === '') {
    return { ...buildFamilyNoticeTemplate(audit), aiMode: 'fallback' };
  }
  return { greeting: FAMILY_GREETING, body: aiBody, nextSteps: [...FAMILY_NEXT_STEPS], aiMode: res.aiMode };
}
