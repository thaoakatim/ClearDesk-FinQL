import type {
  AiMode,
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
import { detectOutOfScope, matchesOutOfScopeKeywords } from './copilot-scope';
import { capText, normalizePlainText } from './output-format';
import { aiRouter } from './provider';
import { COPILOT_OUT_OF_SCOPE_MESSAGE, promptBlock, systemPromptFor } from './system-prompts';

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

/** Obligations still live (not yet DEDUCTED or CANCELLED). */
function openObligations(audit: EstateAuditResult): EstateAuditResult['obligations'] {
  return audit.obligations.filter((o) => o.status !== 'DEDUCTED' && o.status !== 'CANCELLED');
}

// -----------------------------------------------------------------------------
// Decision Brief (H5): deterministic per-playbook text built from the policy result. A real model
// may only rewrite `summary`; findings, action and the customer draft stay deterministic.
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

type BriefDraft = Omit<DecisionBrief, 'citedTaskIds' | 'aiMode'>;

const MAX_KEY_FINDINGS = 5;
const MAX_MODEL_SUMMARY_CHARS = 1200;

const TIER_LABEL: Record<PolicyEvaluationResult['tier'], string> = {
  HARD_BLOCKER: 'Bị chặn (Hard Blocker)',
  AUTO_ESCALATE_ATO: 'Tự động chuyển cấp (ATO)',
  HUMAN_APPROVAL_REQUIRED: 'Cần phê duyệt',
};

const LEGAL_CODE_LABEL: Record<string, string> = {
  ERR_LEGAL_NOTICE_UNDER_15D: 'thời hạn niêm yết tối thiểu 15 ngày (Điều 59 Luật Công chứng 2024)',
  ERR_LEGAL_SHARE_MISMATCH: 'tổng tỷ lệ hưởng đúng 100% (Điều 650–651 BLDS 2015)',
};

/** Blockers first, then non-blocking warnings, then the rules that will run (at most 5, no repeats). */
function keyFindingsOf(policy: PolicyEvaluationResult): string[] {
  const all = [...policy.blockers, ...(policy.warnings ?? []).map((w) => w.message), ...policy.deterministicRules];
  return [...new Set(all.map((s) => s.trim()).filter((s) => s !== ''))].slice(0, MAX_KEY_FINDINGS);
}

function policyBase(policy: PolicyEvaluationResult): Pick<BriefDraft, 'keyFindings' | 'recommendedAction'> {
  return { keyFindings: keyFindingsOf(policy), recommendedAction: policy.recommendedAction };
}

function genericBrief(policy: PolicyEvaluationResult | null): BriefDraft {
  if (!policy) {
    return {
      summary: 'Chưa có kết quả FinQL hợp lệ để đánh giá Policy cho hồ sơ này.',
      keyFindings: [],
      recommendedAction: 'Chạy lại truy vấn FinQL của hồ sơ trước khi trình duyệt',
    };
  }
  return { ...policyBase(policy), summary: `${TIER_LABEL[policy.tier]}: ${policy.recommendedAction}.` };
}

function consolidationBrief(policy: PolicyEvaluationResult, cluster: IdentityClusterResult): BriefDraft {
  const accounts = cluster.accounts ?? [];
  const owner = cluster.matchedCifIds?.length ? cluster.matchedCifIds.join(', ') : 'cùng chủ thể';
  const group = `cụm ${accounts.length} ví của ${owner}`;
  const maxAto = policy.atoRiskScore ?? Math.max(0, ...accounts.map((a) => a.ato_risk_score ?? 0));

  if (policy.tier === 'AUTO_ESCALATE_ATO') {
    return {
      ...policyBase(policy),
      summary: `Cảnh báo chiếm đoạt tài khoản (ATO): điểm rủi ro ${maxAto}/100 vượt ngưỡng 80 trên ${group}. Nút hợp nhất bị khóa; hồ sơ được chuyển cấp khẩn cấp sang Playbook 3 để truy vết và khóa chiều tiền ra (Risk Ops Tier 2 phê duyệt phong tỏa).`,
      customerDraftMessage:
        'Chào bạn, để bảo vệ tài khoản, MoMo đã tạm dừng yêu cầu hợp nhất ví vì phát hiện thao tác từ thiết bị lạ. Tuyệt đối không cung cấp mã OTP cho bất kỳ ai; nhân viên MoMo sẽ liên hệ lại để xác minh.',
    };
  }

  if (policy.tier === 'HARD_BLOCKER') {
    const debt = sum(accounts.map((a) => a.paylater_active_debt_vnd ?? 0));
    const pending = sum(accounts.map((a) => a.savings_pending_withdrawal_vnd ?? 0));
    const reasons = [
      ...(debt > 0 ? [`dư nợ Ví Trả Sau ${vnd(debt)}`] : []),
      ...(pending > 0 ? [`lệnh rút Túi Thần Tài ${vnd(pending)} đang chờ`] : []),
    ];
    if (reasons.length === 0) {
      return {
        ...policyBase(policy),
        summary: `Chưa thể hợp nhất ví: chưa xác định rõ ví nguồn và ví đích trong ${group}. Cần rà soát lại cụm định danh bằng FinQL trước khi trình duyệt.`,
        customerDraftMessage:
          'Chào bạn, MoMo cần thêm thời gian kiểm tra thông tin các ví của bạn trước khi hợp nhất. Nhân viên MoMo sẽ liên hệ nếu cần bổ sung giấy tờ.',
      };
    }
    return {
      ...policyBase(policy),
      summary: `Chưa thể hợp nhất ví: ${group} còn ${reasons.join(' và ')} (Hard Blocker). Nút Duyệt bị khóa cho tới khi khách hàng tất toán.`,
      customerDraftMessage:
        'Chào bạn, yêu cầu hợp nhất ví chưa thể thực hiện vì ví còn dư nợ Ví Trả Sau hoặc lệnh rút Túi Thần Tài đang xử lý. Vui lòng tất toán rồi gửi lại yêu cầu.',
    };
  }

  return {
    ...policyBase(policy),
    summary: `Đủ điều kiện hợp nhất ví (Soft-Consolidation 2 Pha): ${group} không còn dư nợ Ví Trả Sau hay lệnh rút Túi Thần Tài, điểm rủi ro ATO cao nhất ${maxAto}/100. Khi được duyệt, Saga chuyển số dư ví cũ sang ví đích, hủy Bank Token cũ rồi chờ khách tự gắn SĐT chính chủ qua Customer Handoff (TTL 30 phút).`,
    customerDraftMessage:
      'Chào bạn, yêu cầu hợp nhất ví đã được kiểm tra hợp lệ. Sau khi được duyệt, bạn sẽ nhận liên kết bảo mật để gắn SĐT chính chủ mới bằng OTP và xác thực khuôn mặt/NFC (hiệu lực 30 phút).',
  };
}

function reconcileBrief(policy: PolicyEvaluationResult, recon: Transaction3WayResult): BriefDraft {
  const mismatch = policy.warnings?.some((w) => w.code === 'AMOUNT_MISMATCH')
    ? ' Lưu ý: số tiền trên ảnh bill khác Sổ cái (AMOUNT_MISMATCH).'
    : '';

  if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
    return {
      ...policyBase(policy),
      summary: `Kết luận FAKE BILL: mã ${recon.txn_id} không tồn tại trên Sổ cái (NOT_FOUND_IN_LEDGER), không có giao dịch thật nào để gạch nợ hay hoàn tiền. Khi duyệt: không ghi bút toán Core, chỉ lưu Audit FAKE_BILL_CONFIRMED và gửi cảnh báo kèm bằng chứng Sổ cái cho Chủ quán.`,
      customerDraftMessage: `Chào Quý chủ quán, MoMo đã đối soát mã ${recon.txn_id} trên Sổ cái và không tìm thấy giao dịch này. Ảnh chuyển khoản Quý chủ quán nhận được không phải giao dịch thật; vui lòng không giao hàng hay hoàn tiền dựa trên ảnh này.`,
    };
  }

  const r = recon.record;
  const amount = vnd(r.amount_vnd);
  if (policy.tier === 'HARD_BLOCKER') {
    return {
      ...policyBase(policy),
      summary: `Giao dịch ${r.txn_id} (${amount}) đã đối soát xong (Wallet=${r.wallet_ledger_status}, NAPAS=${r.bank_switch_status}, Merchant=${r.merchant_ack_status}), không còn hành động Core nào cần duyệt. Chỉ cần thông báo kết quả đối soát cho khách hàng và Chủ quán.${mismatch}`,
      customerDraftMessage: `Chào bạn, MoMo đã đối soát giao dịch ${r.txn_id} (${amount}) và xác nhận giao dịch đã được xử lý xong. Không phát sinh hoàn tiền thêm.`,
    };
  }
  if (r.bank_switch_status === 'TIMEOUT_68') {
    return {
      ...policyBase(policy),
      summary: `Tiền kẹt giữa Ví và NAPAS: giao dịch ${r.txn_id} ${amount} đã trừ ví khách (Wallet=${r.wallet_ledger_status}) nhưng cổng NAPAS báo TIMEOUT_68 và Chủ quán chưa được báo có (Merchant=${r.merchant_ack_status}). Đề xuất RETRY_SETTLEMENT: gạch nợ bù cho Chủ quán 1 chạm, có Idempotency-Key chống chi trả 2 lần.${mismatch}`,
      customerDraftMessage: `Chào bạn, giao dịch ${r.txn_id} (${amount}) đã trừ tiền nhưng cổng NAPAS phản hồi chậm (mã 68). MoMo đang gạch nợ bù cho Chủ quán; bạn không cần thanh toán lại.`,
    };
  }
  return {
    ...policyBase(policy),
    summary: `Giao dịch ${r.txn_id} ${amount} đã trừ ví khách nhưng NAPAS báo ${r.bank_switch_status} nên tiền không tới Chủ quán. Đề xuất REFUND: hoàn ${amount} về ví khách 1 chạm (Idempotent).${mismatch}`,
    customerDraftMessage: `Chào bạn, giao dịch ${r.txn_id} (${amount}) không thành công tại cổng NAPAS. MoMo sẽ hoàn ${amount} về ví của bạn sau khi yêu cầu được duyệt.`,
  };
}

function scamFreezeBrief(policy: PolicyEvaluationResult, graph: MoneyTrailGraph): BriefDraft {
  const root = graph.rootAccountId ?? '';
  const edges = graph.edges ?? [];
  // Same target rule as the Saga (policy-engine freezeCandidates): flagged accounts, never the traced root.
  const rootKey = root.trim().toUpperCase();
  const targets = [...new Set(graph.flaggedAccountIds ?? [])].filter((id) => id.trim().toUpperCase() !== rootKey);
  const outflow = sum(edges.filter((e) => e.from_account_id === root).map((e) => e.amount_vnd));

  if (policy.tier === 'HUMAN_APPROVAL_REQUIRED' && targets.length > 0) {
    return {
      ...policyBase(policy),
      summary: `Truy vết dòng tiền ${graph.depthHops} tầng trong ${graph.withinMinutes} phút từ ví ${root}: ${edges.length} giao dịch chuyển tiền, ${vnd(outflow)} rời ví gốc, ${targets.length} ví đích nguy cơ cao (${targets.join(', ')}). Đề xuất EMERGENCY_FREEZE khóa chiều tiền ra (FROZEN_OUTBOUND) các ví đích, cần Risk Ops Tier 2 phê duyệt; không phong tỏa ví nạn nhân.`,
      customerDraftMessage:
        'Chào bạn, MoMo đã tiếp nhận báo cáo lừa đảo và đang khẩn cấp truy vết, khóa chiều tiền ra của các ví nhận tiền. Tuyệt đối không cung cấp mã OTP cho bất kỳ ai; MoMo sẽ thông báo kết quả xử lý.',
    };
  }
  return {
    ...policyBase(policy),
    summary: `Truy vết dòng tiền từ ví ${root}: ${edges.length} giao dịch chuyển tiền, chưa có ví đích nào đủ điều kiện phong tỏa khẩn cấp (risk ≥ 75). Tiếp tục theo dõi dòng tiền.`,
    customerDraftMessage:
      'Chào bạn, MoMo đã tiếp nhận báo cáo và đang tiếp tục theo dõi dòng tiền liên quan. Tuyệt đối không cung cấp mã OTP cho bất kỳ ai.',
  };
}

function estateBrief(policy: PolicyEvaluationResult, audit: EstateAuditResult, phase: EstateBriefPhase): BriefDraft {
  const plan = policy.estateSettlement;

  if (phase === 'PHASE_2') {
    if (!policy.allowedToExecute) {
      const codes = policy.errorCodes ?? [];
      const unmet = codes.map((c) => LEGAL_CODE_LABEL[c]).filter((label): label is string => Boolean(label));
      return {
        ...policyBase(policy),
        summary: `Pha 2 Tất toán di sản bị chặn${codes.length > 0 ? ` (${codes.join(', ')})` : ''}: Văn bản công chứng chưa đáp ứng ${unmet.length > 0 ? unmet.join(' và ') : 'điều kiện pháp lý'} nên chưa thể trình Hội sở. Yêu cầu gia đình bổ sung hoặc sửa Văn bản công chứng.`,
        customerDraftMessage:
          'Kính gửi Quý gia đình, Văn bản công chứng phân chia di sản chưa đáp ứng điều kiện về thời hạn niêm yết hoặc tỷ lệ hưởng. Vui lòng bổ sung hoặc sửa văn bản để MoMo tiếp tục thủ tục thừa kế.',
      };
    }
    const cap = plan?.capApplied
      ? `; phần nợ vượt di sản ${vnd(plan.authorizedPartnerLoansVnd - plan.deductedDebtVnd)} không truy thu từ người thừa kế`
      : '';
    return {
      ...policyBase(policy),
      summary: `Pha 2 Tất toán di sản đủ điều kiện: niêm yết đủ 15 ngày (Điều 59 Luật Công chứng 2024) và tổng tỷ lệ hưởng đúng 100%. Khấu trừ nợ có ủy quyền ${vnd(plan?.deductedDebtVnd ?? 0)} trong phạm vi di sản (Điều 615 BLDS 2015)${cap}, tạm giữ ${vnd(plan?.holdVnd ?? 0)} đang tranh chấp và chi trả ròng ${vnd(plan?.netPayoutVnd ?? 0)} cho người thừa kế. Cần HTKH Tier 1 trình và Hội sở Tier 2 ký duyệt.`,
      customerDraftMessage:
        'Kính gửi Quý gia đình, hồ sơ thừa kế đã đủ điều kiện và đang chờ Hội sở ký duyệt chi trả. MoMo sẽ thông báo ngay khi khoản di sản được chuyển cho người thừa kế.',
    };
  }

  const autoDebits = openObligations(audit).filter(
    (o) => o.category === 'AUTO_DEBIT_BANK' || o.category === 'RECURRING_SUBSCRIPTION',
  ).length;
  const deathDate = viDate(audit.effectiveDate);
  const finding = policy.escalation
    ? `POST_MORTEM_DRAINING_ALERT, ${audit.postDateTransactions.length} giao dịch phát sinh sau ngày mất ${deathDate}, tổng rút ${vnd(policy.escalation.totalOutflowVnd)}`
    : `chưa phát hiện giao dịch nào sau ngày mất ${deathDate}`;
  const proposal = `Đề xuất phong tỏa tạm thời (FROZEN_ESTATE_HOLD) và tạm dừng ${autoDebits} lệnh trích nợ tự động/định kỳ (Nhóm 2 & 3)${policy.escalation ? ', đồng thời mở Run con Playbook 3 truy vết dòng tiền' : ''}.`;
  const net = plan
    ? ` Di sản ròng dự kiến ${vnd(plan.netPayoutVnd)} = Ví ${vnd(audit.walletBalanceVnd)} + Túi Thần Tài ${vnd(audit.savingsBalanceVnd)} − nợ có ủy quyền ${vnd(plan.deductedDebtVnd)} − tạm giữ tranh chấp ${vnd(plan.holdVnd)}.`
    : '';
  return {
    ...policyBase(policy),
    summary: `Pha 1 Thừa kế Tài sản Ví: ${finding}. ${proposal}${net} Pha 2 (tất toán) chỉ trình được sau khi xác nhận Văn bản công chứng phân chia di sản.`,
    customerDraftMessage:
      'Kính gửi Quý gia đình, MoMo xin chia buồn cùng gia đình. Tài sản trong ví sẽ được tạm giữ để bảo vệ di sản trong thời gian Quý gia đình hoàn tất thủ tục; vui lòng niêm yết thông báo thừa kế tối thiểu 15 ngày và công chứng văn bản phân chia di sản để MoMo tiến hành tất toán.',
  };
}

function deterministicBrief(req: DecisionBriefRequest, sanitized: Record<string, unknown>): BriefDraft {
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

/** Data minimization: ids, statuses, counts and formatted amounts only (no names, phones, ID numbers or notes). */
function briefFactsForLlm(p: Record<string, unknown>): Record<string, unknown> {
  const cluster = asIdentityCluster(p);
  if (cluster) {
    return {
      accounts: cluster.accounts.map((a) => ({
        account_id: a.account_id,
        cif_id: a.cif_id,
        status: a.status,
        available: vnd(a.available_vnd),
        paylater_debt: vnd(a.paylater_active_debt_vnd),
        savings_pending_withdrawal: vnd(a.savings_pending_withdrawal_vnd),
        is_recycled_sim: a.is_recycled_sim,
        ato_risk_score: a.ato_risk_score,
        device: a.device_fingerprint, // already reduced to a NEW_DEVICE summary by the Tier 1 mask
      })),
    };
  }
  const recon = asReconcile(p);
  if (recon) {
    return recon.reconciliationStatus === 'FOUND'
      ? {
          reconciliationStatus: 'FOUND',
          txn_id: recon.record.txn_id,
          amount: vnd(recon.record.amount_vnd),
          wallet: recon.record.wallet_ledger_status,
          napas: recon.record.bank_switch_status,
          merchant: recon.record.merchant_ack_status,
        }
      : { reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: recon.txn_id };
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
        category: o.category,
        provider: o.provider_name,
        amount: vnd(o.amount_vnd),
        status: o.status,
      })),
      postDateTransactions: audit.postDateTransactions.map((t) => ({
        txn_id: t.txn_id,
        amount: vnd(t.amount_vnd),
        direction: t.direction,
        date: String(t.created_at).slice(0, 10),
      })),
    };
  }
  return {};
}

function decisionBriefPrompt(req: DecisionBriefRequest, sanitized: Record<string, unknown>, draft: BriefDraft): string {
  const policy = req.policy
    ? {
        tier: req.policy.tier,
        allowedToExecute: req.policy.allowedToExecute,
        blockers: req.policy.blockers,
        warnings: (req.policy.warnings ?? []).map((w) => w.message),
        deterministicRules: req.policy.deterministicRules,
        recommendedAction: req.policy.recommendedAction,
      }
    : null;
  // Instructions live in the DECISION_BRIEF system prompt; the user message carries data only.
  return redactLongDigitRuns(
    promptBlock(
      'du_lieu',
      `Playbook: ${req.playbook}\n` +
        `Kết quả Policy: ${JSON.stringify(policy)}\n` +
        `Dữ kiện FinQL (đã che PII): ${JSON.stringify(briefFactsForLlm(sanitized))}\n` +
        `Bản tóm tắt theo quy tắc: ${draft.summary}`,
    ),
  );
}

/**
 * Model text → one clean paragraph: markdown stripped, digit runs masked, length capped. Returns ''
 * when nothing usable is left (empty answer, or a stray OUT_OF_SCOPE code), so the caller uses the
 * deterministic text instead.
 */
function cleanModelProse(text: string, max: number): string {
  if (detectOutOfScope(text)) return '';
  const prose = normalizePlainText(text, 'prose');
  return prose === '' ? '' : capText(redactLongDigitRuns(prose), max);
}

/**
 * Builds the ticket's Decision Brief from the policy result. Zero-PII-to-LLM: the prompt holds only
 * policy texts and facts taken from `sanitizePayloadForLlm(raw)`. With a real model answer only the
 * summary comes from the model; in fallback mode the whole brief is the deterministic template.
 */
export async function synthesizeDecisionBrief(req: DecisionBriefRequest): Promise<DecisionBrief> {
  const sanitized = sanitizePayloadForLlm(req.rawFinqlResult);
  const draft = deterministicBrief(req, sanitized);

  const res = await aiRouter.synthesizeText(decisionBriefPrompt(req, sanitized, draft), {
    system: systemPromptFor('DECISION_BRIEF'),
    deadlineAt: req.deadlineAt,
  });
  const modelSummary = res.aiMode === 'fallback' ? '' : cleanModelProse(res.data, MAX_MODEL_SUMMARY_CHARS);
  if (modelSummary === '') {
    return { ...draft, citedTaskIds: [...req.citedTaskIds], aiMode: 'fallback' };
  }
  return {
    ...draft,
    summary: modelSummary,
    citedTaskIds: [...req.citedTaskIds],
    aiMode: res.aiMode,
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
    const owner = cluster.matchedCifIds.length > 0 ? cluster.matchedCifIds.join(', ') : '(không có CIF khớp)';
    return `Cụm định danh ${owner} gồm ${accounts.length} ví${ids ? ` (${ids})` : ''}; điểm rủi ro ATO cao nhất ${maxAto}/100${debt > 0 ? `; dư nợ Ví Trả Sau ${vnd(debt)}` : ''}.`;
  }
  const recon = asReconcile(p);
  if (recon) {
    if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
      return `Mã ${recon.txn_id} không có trên Sổ cái (NOT_FOUND_IN_LEDGER), dấu hiệu Fake Bill.`;
    }
    const r = recon.record;
    return `Giao dịch ${r.txn_id} (${vnd(r.amount_vnd)}) đối soát 3 bên: FOUND, Wallet=${r.wallet_ledger_status}, NAPAS=${r.bank_switch_status}, Merchant=${r.merchant_ack_status}.`;
  }
  const graph = asMoneyTrail(p);
  if (graph) {
    const flagged = graph.flaggedAccountIds;
    return `Truy vết dòng tiền từ ví ${graph.rootAccountId}: ${graph.edges.length} giao dịch chuyển tiền, ${flagged.length} ví nguy cơ cao${flagged.length > 0 ? ` (${flagged.join(', ')})` : ''}.`;
  }
  const audit = asEstateAudit(p);
  if (audit) {
    const open = openObligations(audit);
    return `Hồ sơ thừa kế (ngày hiệu lực ${viDate(audit.effectiveDate)}): Ví ${vnd(audit.walletBalanceVnd)}, Túi Thần Tài ${vnd(audit.savingsBalanceVnd)}, ${open.length} nghĩa vụ còn hiệu lực (tổng ${vnd(sum(open.map((o) => o.amount_vnd)))}), ${audit.postDateTransactions.length} giao dịch phát sinh sau ngày mất.`;
  }
  return 'Truy vấn FinQL chưa trả về dữ liệu để trả lời câu hỏi này; vui lòng kiểm tra trạng thái task trong Task Trace.';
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
  return citedTaskIds.length > 0 ? `\n\nNguồn: FinQL task ${citedTaskIds.join(', ')}` : '';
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
  'Mang Văn bản công chứng và giấy tờ tùy thân của người thừa kế đến quầy để hoàn tất Pha 2.',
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
  const prompt = redactLongDigitRuns(promptBlock('du_lieu', `Dữ liệu đã che PII: ${JSON.stringify(context)}`));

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
