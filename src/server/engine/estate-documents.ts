import type { EstateAuditResult, EstateSettlementEvidence } from '@shared/types';
import type { EstateSettlementOutcome } from '@server/adapter/interface';
import { buildFamilyNoticeTemplate } from '@server/ai/copilot-agent';
import { computeEstateSettlementPlan, summarizeObligationGroups } from './policy-engine';

/**
 * Official PB4 documents released through the Transactional Outbox. Deterministic text and figures
 * only: no model call, no CCCD/phone (heirs are listed by name and share).
 */

export function buildBalanceConfirmation(
  audit: EstateAuditResult,
  accountId: string,
  issuedAt: string,
): Record<string, unknown> {
  const plan = computeEstateSettlementPlan(audit);
  return {
    title: 'Giấy xác nhận số dư tài sản ví (Thừa kế Tài sản Ví)',
    accountId,
    effectiveDate: audit.effectiveDate,
    walletBalanceVnd: audit.walletBalanceVnd,
    savingsBalanceVnd: audit.savingsBalanceVnd,
    totalEstateAssetsVnd: plan.totalEstateAssetsVnd,
    obligationGroups: summarizeObligationGroups(audit.obligations),
    projectedNetEstateVnd: plan.netPayoutVnd,
    accountStatus: 'FROZEN_ESTATE_HOLD',
    note: 'Tài sản ví được tạm giữ để bảo vệ di sản; chỉ chi trả cho người thừa kế hợp pháp sau khi hoàn tất thủ tục chi trả thừa kế.',
    issuedAt,
  };
}

export function buildFamilyNotice(audit: EstateAuditResult, issuedAt: string): Record<string, unknown> {
  return {
    title: 'Thông báo Gia đình — Thừa kế Tài sản Ví',
    ...buildFamilyNoticeTemplate(audit),
    issuedAt,
  };
}

/** Splits the net payout by share; rounding residue goes to the last heir so the parts sum exactly. */
export function splitNetPayout(netPayoutVnd: number, sharePercents: readonly number[]): number[] {
  const parts = sharePercents.map((share) => Math.floor((netPayoutVnd * share) / 100));
  if (parts.length > 0) {
    parts[parts.length - 1] += netPayoutVnd - parts.reduce((sum, p) => sum + p, 0);
  }
  return parts;
}

export function buildSettlementNotice(input: {
  accountId: string;
  evidence: EstateSettlementEvidence;
  outcome: EstateSettlementOutcome;
  capApplied: boolean;
  issuedAt: string;
}): Record<string, unknown> {
  const { evidence, outcome } = input;
  const payouts = splitNetPayout(
    outcome.netPayoutVnd,
    evidence.heirs.map((h) => h.sharePercent),
  );
  return {
    title: 'Thông báo tất toán di sản ví điện tử',
    accountId: input.accountId,
    accountStatus: 'CLOSED_ESTATE_SETTLED',
    totalEstateAssetsVnd: outcome.totalEstateAssetsVnd,
    deductedDebtVnd: outcome.deductedDebtVnd,
    capApplied: input.capApplied,
    holdVnd: outcome.holdVnd,
    netPayoutVnd: outcome.netPayoutVnd,
    heirs: evidence.heirs.map((h, i) => ({ fullName: h.fullName, sharePercent: h.sharePercent, payoutVnd: payouts[i] })),
    noticeStartDate: evidence.noticeStartDate,
    notarizedDate: evidence.notarizedDate,
    legalBasis: [
      'Điều 59 Luật Công chứng 2024',
      'Điều 615 Bộ luật Dân sự 2015',
      'Điều 650–651 Bộ luật Dân sự 2015',
    ],
    issuedAt: input.issuedAt,
  };
}
