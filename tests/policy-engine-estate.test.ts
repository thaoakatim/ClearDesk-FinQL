import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  EstateAuditResult,
  EstateObligation,
  EstateSettlementEvidence,
  PolicyEvaluationResult,
} from '@shared/types';
import { MOCK_HTKH_ESTATE_ADVISORY } from '@shared/mocks/ui-fixtures';
import { computeEstateSettlement, createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { aiRouter } from '@server/ai/provider';
import { createTestDb } from '@server/db/client';
import { ensureSession } from '@server/db/repositories/session.repo';
import {
  buildHtkhEstateAdvisory,
  computeEstateSettlementPlan,
  daysBetweenIsoDates,
  evaluatePolicy,
} from '@server/engine/policy-engine';

const PB4 = 'PLAYBOOK_4_ESTATE';

function obligation(
  o: Pick<EstateObligation, 'obligation_id' | 'category' | 'amount_vnd'> & Partial<EstateObligation>,
): EstateObligation {
  return {
    session_id: 'sess',
    account_id: 'ACC-ESTATE-001',
    provider_name: 'Đối tác giả lập',
    has_debit_authorization: true,
    status: 'ACTIVE',
    note: null,
    ...o,
  };
}

/** Estate of 48.500.000đ (18.500.000đ Ví + 30.000.000đ Túi Thần Tài), like the seeded CIF-ESTATE-001. */
function audit(overrides: Partial<EstateAuditResult> = {}): EstateAuditResult {
  return {
    nationalIdOrCif: 'CIF-ESTATE-001',
    effectiveDate: '2026-11-18',
    walletBalanceVnd: 18_500_000,
    savingsBalanceVnd: 30_000_000,
    obligations: [obligation({ obligation_id: 'OBL-1', category: 'PARTNER_LOAN', amount_vnd: 12_000_000 })],
    postDateTransactions: [],
    projectedNetEstateVnd: 0,
    ...overrides,
  };
}

function evidence(overrides: Partial<EstateSettlementEvidence> = {}): EstateSettlementEvidence {
  return {
    noticeStartDate: '2026-11-19',
    notarizedDate: '2026-12-07', // 18 days
    heirs: [
      { fullName: 'Người thừa kế A', nationalId: '079165001201', sharePercent: 60 },
      { fullName: 'Người thừa kế B', nationalId: '079192001202', sharePercent: 40 },
    ],
    ...overrides,
  };
}

function phase2(a: EstateAuditResult, e: EstateSettlementEvidence): PolicyEvaluationResult {
  return evaluatePolicy(PB4, a as unknown as Record<string, unknown>, { estateSettlement: e });
}

function seededAudit(): Promise<EstateAuditResult> {
  const db = createTestDb();
  ensureSession(db, 'sess-estate', seedSandboxForSession);
  const adapter = createFintechAdapter(db, 'sess-estate');
  return adapter.auditEstateClaim('CIF-ESTATE-001', '2026-11-18').finally(() => db.close());
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PB4 Phase 2: Điều 59 Luật Công chứng 2024 (notice >= 15 days)', () => {
  it('hard-blocks ERR_LEGAL_NOTICE_UNDER_15D when notarized_date - notice_start_date < 15 days', () => {
    const result = phase2(audit(), evidence({ noticeStartDate: '2026-11-19', notarizedDate: '2026-12-03' })); // 14 days

    expect(result.tier).toBe('HARD_BLOCKER');
    expect(result.allowedToExecute).toBe(false);
    expect(result.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D']);
    expect(result.blockers).toHaveLength(1);
    expect(result.blockers[0]).not.toContain('ERR_'); // the code stays in errorCodes, never inside the sentence
    expect(result.blockers[0]).toContain('14 ngày');
    expect(result.blockers[0]).toContain('Điều 59 Luật Công chứng 2024');
  });

  it('allows exactly 15 days (boundary) and longer notices', () => {
    const exactly15 = phase2(audit(), evidence({ noticeStartDate: '2026-11-19', notarizedDate: '2026-12-04' }));
    expect(exactly15.errorCodes).toEqual([]);
    expect(exactly15.allowedToExecute).toBe(true);
    expect(exactly15.tier).toBe('HUMAN_APPROVAL_REQUIRED');
    expect(exactly15.deterministicRules.join('\n')).toContain('15 ngày');

    const longer = phase2(audit(), evidence()); // 18 days
    expect(longer.allowedToExecute).toBe(true);
    expect(longer.blockers).toEqual([]);
  });

  it('counts real calendar days across month ends and leap years', () => {
    expect(daysBetweenIsoDates('2028-02-20', '2028-03-06')).toBe(15); // 2028 is a leap year
    expect(daysBetweenIsoDates('2027-02-20', '2027-03-06')).toBe(14);
    expect(daysBetweenIsoDates('2026-12-25', '2027-01-09')).toBe(15);

    expect(phase2(audit(), evidence({ noticeStartDate: '2028-02-20', notarizedDate: '2028-03-06' })).allowedToExecute).toBe(true);
    expect(phase2(audit(), evidence({ noticeStartDate: '2027-02-20', notarizedDate: '2027-03-06' })).errorCodes).toEqual([
      'ERR_LEGAL_NOTICE_UNDER_15D',
    ]);
  });

  it('fails closed when a date is missing, malformed or not a real calendar day', () => {
    for (const bad of ['', 'khong-phai-ngay', '2026-13-45', '2026-02-30', '07/12/2026']) {
      const result = phase2(audit(), evidence({ notarizedDate: bad }));
      expect(result.allowedToExecute, bad).toBe(false);
      expect(result.errorCodes, bad).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D']);
    }
    expect(phase2(audit(), evidence({ noticeStartDate: '' })).allowedToExecute).toBe(false);
  });

  it('blocks a notarized date that is before the notice start', () => {
    const result = phase2(audit(), evidence({ noticeStartDate: '2026-12-07', notarizedDate: '2026-11-19' }));
    expect(result.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D']);
    expect(result.blockers[0]).toContain('trước ngày bắt đầu niêm yết');
  });
});

describe('PB4 Phase 2: Điều 650–651 BLDS 2015 (heir shares must total exactly 100%)', () => {
  const heir = (sharePercent: number) => ({ fullName: 'NTK', nationalId: '079100000000', sharePercent });

  it('hard-blocks ERR_LEGAL_SHARE_MISMATCH when the total is not 100%', () => {
    for (const shares of [[60, 30], [60, 50], [100, 1], [99.9]]) {
      const result = phase2(audit(), evidence({ heirs: shares.map(heir) }));
      expect(result.tier, shares.join('+')).toBe('HARD_BLOCKER');
      expect(result.allowedToExecute).toBe(false);
      expect(result.errorCodes).toEqual(['ERR_LEGAL_SHARE_MISMATCH']);
      expect(result.blockers[0]).not.toContain('ERR_');
      expect(result.blockers[0]).toContain('Điều 650–651 Bộ luật Dân sự 2015');
    }
    const ninety = phase2(audit(), evidence({ heirs: [heir(60), heir(30)] }));
    expect(ninety.blockers[0]).toContain('90%');
  });

  it('passes when the total is exactly 100% (including float-noisy splits)', () => {
    for (const shares of [[100], [60, 40], [50, 25, 25], [33.33, 33.33, 33.34]]) {
      const result = phase2(audit(), evidence({ heirs: shares.map(heir) }));
      expect(result.errorCodes, shares.join('+')).toEqual([]);
      expect(result.allowedToExecute).toBe(true);
    }
  });

  it('fails closed on an empty heir list or invalid shares', () => {
    for (const heirs of [[], [heir(120), heir(-20)], [heir(Number.NaN), heir(100)]]) {
      const result = phase2(audit(), evidence({ heirs }));
      expect(result.errorCodes).toEqual(['ERR_LEGAL_SHARE_MISMATCH']);
      expect(result.allowedToExecute).toBe(false);
    }
  });

  it('reports both violations together', () => {
    const result = phase2(
      audit(),
      evidence({ noticeStartDate: '2026-11-19', notarizedDate: '2026-11-25', heirs: [heir(70)] }),
    );
    expect(result.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D', 'ERR_LEGAL_SHARE_MISMATCH']);
    expect(result.blockers).toHaveLength(2);
    expect(result.tier).toBe('HARD_BLOCKER');
  });
});

describe('PB4 Phase 2: CAP_DEBT_TO_ESTATE (Điều 615 BLDS 2015)', () => {
  it('caps a 90.000.000đ authorized debt at the 48.500.000đ estate', () => {
    const a = audit({
      obligations: [obligation({ obligation_id: 'OBL-BIG', category: 'PARTNER_LOAN', amount_vnd: 90_000_000 })],
    });
    const result = phase2(a, evidence());

    expect(result.estateSettlement).toEqual({
      totalEstateAssetsVnd: 48_500_000,
      authorizedPartnerLoansVnd: 90_000_000,
      deductedDebtVnd: 48_500_000,
      capApplied: true,
      holdVnd: 0,
      netPayoutVnd: 0,
    });
    const rules = result.deterministicRules.join('\n');
    expect(rules).toContain('Khấu trừ nợ'); // Điều 615: the debt is capped at the estate
    expect(rules).toContain('48.500.000');
    expect(rules).toContain('41.500.000'); // 90.000.000 - 48.500.000 is not recoverable from the heirs
    expect(result.allowedToExecute).toBe(true); // a capped debt is a rule, not a blocker
  });

  it('deducts the full debt when it fits in the estate (12.000.000đ → net 36.500.000đ)', () => {
    const result = phase2(audit(), evidence());
    expect(result.estateSettlement).toMatchObject({ deductedDebtVnd: 12_000_000, capApplied: false, netPayoutVnd: 36_500_000 });
    expect(result.estateSettlement?.netPayoutVnd).toBe(MOCK_HTKH_ESTATE_ADVISORY.assetAndObligationTable.projectedNetEstateVnd);
  });

  it('ignores partner loans without debit authorization and loans that are already settled', () => {
    const a = audit({
      obligations: [
        obligation({ obligation_id: 'OBL-NOAUTH', category: 'PARTNER_LOAN', amount_vnd: 90_000_000, has_debit_authorization: false }),
        obligation({ obligation_id: 'OBL-DONE', category: 'PARTNER_LOAN', amount_vnd: 5_000_000, status: 'DEDUCTED' }),
      ],
    });
    const plan = computeEstateSettlementPlan(a);
    expect(plan.authorizedPartnerLoansVnd).toBe(0);
    expect(plan.deductedDebtVnd).toBe(0);
    expect(plan.netPayoutVnd).toBe(48_500_000);
  });

  it('matches the adapter settlement maths the Saga will execute', () => {
    const scenarios: EstateObligation[][] = [
      [obligation({ obligation_id: 'A', category: 'PARTNER_LOAN', amount_vnd: 90_000_000 })],
      [
        obligation({ obligation_id: 'A', category: 'PARTNER_LOAN', amount_vnd: 12_000_000 }),
        obligation({ obligation_id: 'B', category: 'PARTNER_LOAN', amount_vnd: 40_000_000 }),
        obligation({ obligation_id: 'D', category: 'PENDING_DISPUTE_FEE', amount_vnd: 250_000, has_debit_authorization: false }),
      ],
      [
        obligation({ obligation_id: 'A', category: 'PARTNER_LOAN', amount_vnd: 48_000_000 }),
        obligation({ obligation_id: 'D', category: 'PENDING_DISPUTE_FEE', amount_vnd: 5_000_000, has_debit_authorization: false }),
      ],
    ];
    for (const obligations of scenarios) {
      const plan = computeEstateSettlementPlan({ walletBalanceVnd: 18_500_000, savingsBalanceVnd: 30_000_000, obligations });
      const adapter = computeEstateSettlement(48_500_000, obligations);
      expect(plan.deductedDebtVnd).toBe(adapter.deductedDebtVnd);
      expect(plan.holdVnd).toBe(adapter.disputedHoldVnd);
      expect(plan.netPayoutVnd).toBe(adapter.netPayoutVnd);
    }
  });
});

describe('PB4 Phase 2: Group 4 ERR_PENDING_DISPUTE_HOLD is a warning, not a block', () => {
  const dispute = (amount: number, overrides: Partial<EstateObligation> = {}) =>
    obligation({
      obligation_id: 'OBL-DISPUTE',
      category: 'PENDING_DISPUTE_FEE',
      amount_vnd: amount,
      has_debit_authorization: false,
      ...overrides,
    });

  it('holds only the disputed 250.000đ and still pays out the undisputed estate', () => {
    const a = audit({
      obligations: [
        obligation({ obligation_id: 'OBL-1', category: 'PARTNER_LOAN', amount_vnd: 12_000_000 }),
        dispute(250_000),
      ],
    });
    const result = phase2(a, evidence());

    expect(result.allowedToExecute).toBe(true);
    expect(result.tier).toBe('HUMAN_APPROVAL_REQUIRED');
    expect(result.blockers).toEqual([]);
    expect(result.errorCodes).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings?.[0].code).toBe('ERR_PENDING_DISPUTE_HOLD');
    expect(result.warnings?.[0].message).not.toContain('ERR_');
    expect(result.warnings?.[0].message).toContain('giữ lại 250.000đ'); // only the disputed amount is held
    expect(result.warnings?.[0].message).toContain('36.250.000đ'); // the undisputed estate is still paid out
    expect(result.estateSettlement).toMatchObject({ holdVnd: 250_000, netPayoutVnd: 36_250_000 });
  });

  it('holds only what is left of the estate when the dispute exceeds it', () => {
    const a = audit({
      obligations: [
        obligation({ obligation_id: 'OBL-1', category: 'PARTNER_LOAN', amount_vnd: 45_000_000 }),
        dispute(5_000_000),
      ],
    });
    const result = phase2(a, evidence());
    expect(result.estateSettlement).toMatchObject({ deductedDebtVnd: 45_000_000, holdVnd: 3_500_000, netPayoutVnd: 0 });
    expect(result.warnings?.[0].code).toBe('ERR_PENDING_DISPUTE_HOLD');
    expect(result.allowedToExecute).toBe(true);
  });

  it('emits no warning once the dispute is resolved', () => {
    for (const status of ['CANCELLED', 'DEDUCTED'] as const) {
      const result = phase2(audit({ obligations: [dispute(250_000, { status })] }), evidence());
      expect(result.warnings).toEqual([]);
      expect(result.estateSettlement?.holdVnd).toBe(0);
    }
  });

  it('keeps the warning next to a legal block, and the block still wins', () => {
    const result = phase2(audit({ obligations: [dispute(250_000)] }), evidence({ notarizedDate: '2026-11-25' }));
    expect(result.tier).toBe('HARD_BLOCKER');
    expect(result.errorCodes).toEqual(['ERR_LEGAL_NOTICE_UNDER_15D']);
    expect(result.warnings?.map((w) => w.code)).toEqual(['ERR_PENDING_DISPUTE_HOLD']);
  });
});

describe('PB4 Phase 1: POST_MORTEM_DRAINING_ALERT and the 4 obligation groups', () => {
  it('recommends a PB3 child run when postDateTransactions.length > 0', async () => {
    const result = evaluatePolicy(PB4, (await seededAudit()) as unknown as Record<string, unknown>);

    expect(result.tier).toBe('HUMAN_APPROVAL_REQUIRED'); // the Phase 1 freeze still needs 1-click approval
    expect(result.allowedToExecute).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.escalation).toMatchObject({
      targetPlaybook: 'PLAYBOOK_3_SCAM_FREEZE',
      trigger: 'POST_MORTEM_DRAINING_ALERT',
      totalOutflowVnd: 15_059_000,
    });
    expect(result.escalation?.suspiciousTxnIds).toEqual(['LED-EST-POST-1119', 'LED-EST-DRAIN-1120']);
    expect(result.deterministicRules[0]).toContain('sau ngày mất');
    expect(result.deterministicRules[0]).toContain('15.059.000đ');
    expect(result.recommendedAction).toContain('chặn tiền lừa đảo');
  });

  it('does not escalate when nothing happened after the date of death', () => {
    const result = evaluatePolicy(PB4, audit() as unknown as Record<string, unknown>);
    expect(result.escalation).toBeUndefined();
    expect(result.allowedToExecute).toBe(true);
    expect(result.recommendedAction).toContain('tạm khóa ví');
  });

  it('breaks down all 4 MoMo obligation categories and projects the net estate', async () => {
    const seeded = await seededAudit();
    const result = evaluatePolicy(PB4, seeded as unknown as Record<string, unknown>);
    const rules = result.deterministicRules.join('\n');

    for (const group of [
      'Nhóm 1 (Khoản vay đối tác): 1 khoản, tổng 12.000.000đ',
      'Nhóm 2 (Trích nợ tự động ngân hàng): 1 khoản, tổng 1.500.000đ',
      'Nhóm 3 (Thu hộ và đăng ký định kỳ): 2 khoản, tổng 179.000đ',
      'Nhóm 4 (Phí và giao dịch đang tranh chấp): 1 khoản, tổng 250.000đ',
    ]) {
      expect(rules, group).toContain(group);
    }
    expect(result.estateSettlement).toMatchObject({ deductedDebtVnd: 12_000_000, holdVnd: 250_000, netPayoutVnd: 36_250_000 });
    expect(result.estateSettlement?.netPayoutVnd).toBe(seeded.projectedNetEstateVnd); // agrees with the adapter projection
  });

  it('fails closed when the latest FinQL result is not an estate audit', () => {
    for (const raw of [{}, { accounts: [] }, { obligations: [], postDateTransactions: [] }]) {
      const result = evaluatePolicy(PB4, raw);
      expect(result.tier).toBe('HARD_BLOCKER');
      expect(result.allowedToExecute).toBe(false);
    }
  });
});

describe('PB4 HtkhEstateAdvisory (3 blocks)', () => {
  it('builds the urgent alert and the 4-group table from the audit, with a deterministic family draft in fallback mode', async () => {
    const synth = vi
      .spyOn(aiRouter, 'synthesizeText')
      .mockResolvedValue({ data: '[Fallback Grounded Summary] chuỗi chung của provider', aiMode: 'fallback' });

    const advisory = await buildHtkhEstateAdvisory(await seededAudit());

    expect(advisory.internalUrgentAlert.postMortemDrainingDetected).toBe(true);
    expect(advisory.internalUrgentAlert.autoDebitCountPending).toBe(3); // 1 AUTO_DEBIT_BANK + 2 RECURRING_SUBSCRIPTION
    expect(advisory.internalUrgentAlert.headline).toContain('2 giao dịch');
    expect(advisory.internalUrgentAlert.headline).toContain('18/11/2026');
    expect(advisory.internalUrgentAlert.headline).toContain('3 lệnh trích nợ tự động');

    expect(advisory.assetAndObligationTable).toMatchObject({
      walletBalanceVnd: 18_500_000,
      savingsBalanceVnd: 30_000_000,
      projectedNetEstateVnd: 36_250_000,
    });
    expect(advisory.assetAndObligationTable.obligationGroups).toEqual([
      { category: 'PARTNER_LOAN', totalVnd: 12_000_000, itemCount: 1 },
      { category: 'AUTO_DEBIT_BANK', totalVnd: 1_500_000, itemCount: 1 },
      { category: 'RECURRING_SUBSCRIPTION', totalVnd: 179_000, itemCount: 2 },
      { category: 'PENDING_DISPUTE_FEE', totalVnd: 250_000, itemCount: 1 },
    ]);

    const draft = advisory.familyCondolenceDraft;
    expect(synth).toHaveBeenCalledTimes(1);
    expect(draft.aiMode).toBe('fallback');
    expect(draft.greeting).toBe('Kính gửi Quý gia đình,');
    expect(draft.body).not.toContain('Fallback Grounded Summary');
    expect(draft.body).toContain('chia buồn');
    expect(draft.nextSteps.join('\n')).toContain('15 ngày');
    expect(draft.nextSteps.join('\n')).toContain('100%');
  });

  it('always lists all 4 groups, even when the estate has no obligations', async () => {
    vi.spyOn(aiRouter, 'synthesizeText').mockResolvedValue({ data: '', aiMode: 'fallback' });
    const advisory = await buildHtkhEstateAdvisory(audit({ obligations: [] }));

    expect(advisory.assetAndObligationTable.obligationGroups.map((g) => g.category)).toEqual([
      'PARTNER_LOAN',
      'AUTO_DEBIT_BANK',
      'RECURRING_SUBSCRIPTION',
      'PENDING_DISPUTE_FEE',
    ]);
    expect(advisory.assetAndObligationTable.obligationGroups.every((g) => g.totalVnd === 0 && g.itemCount === 0)).toBe(true);
    expect(advisory.internalUrgentAlert.postMortemDrainingDetected).toBe(false);
    expect(advisory.assetAndObligationTable.projectedNetEstateVnd).toBe(48_500_000);
  });

  it('Zero-PII-to-LLM: the family-draft prompt never contains the raw CCCD, phone, names or balances', async () => {
    const synth = vi
      .spyOn(aiRouter, 'synthesizeText')
      .mockResolvedValue({ data: 'Xin chia buồn cùng gia đình trong giờ phút mất mát này.', aiMode: 'bedrock' });
    const piiAudit = audit({
      nationalIdOrCif: '079160009001', // staff queried by CCCD
      obligations: [
        obligation({
          obligation_id: 'OBL-PII',
          category: 'PARTNER_LOAN',
          amount_vnd: 12_000_000,
          provider_name: 'Vay Nhanh EVNFinance',
          note: 'Khách Võ Văn Thịnh SĐT 0907000118 CCCD 079160009001',
        }),
        obligation({ obligation_id: 'OBL-AD', category: 'AUTO_DEBIT_BANK', amount_vnd: 1_500_000 }),
      ],
    });

    const advisory = await buildHtkhEstateAdvisory(piiAudit);

    const prompt = synth.mock.calls[0][0];
    expect(prompt).not.toContain('079160009001');
    expect(prompt).not.toContain('0907000118');
    expect(prompt).not.toContain('Võ Văn Thịnh');
    expect(prompt).not.toMatch(/\d{9,}/); // no CCCD/CMND/phone-length digit run
    expect(prompt).not.toContain('18500000'); // balances stay out of the prompt
    expect(prompt).toContain('"autoDebitCount":1'); // counts and flags do reach the model

    expect(advisory.familyCondolenceDraft.aiMode).toBe('bedrock');
    expect(advisory.familyCondolenceDraft.body).toBe('Xin chia buồn cùng gia đình trong giờ phút mất mát này.');
    expect(JSON.stringify(advisory)).not.toContain('079160009001');
    expect(JSON.stringify(advisory)).not.toContain('0907000118');
  });

  it('falls back to the deterministic draft when the model returns an empty answer', async () => {
    vi.spyOn(aiRouter, 'synthesizeText').mockResolvedValue({ data: '   ', aiMode: 'bedrock' });
    const draft = (await buildHtkhEstateAdvisory(audit())).familyCondolenceDraft;
    expect(draft.aiMode).toBe('fallback');
    expect(draft.body).toContain('chia buồn');
  });
});

describe('PB1–PB3 policy results are unchanged by the PB4 work', () => {
  it('still hard-blocks a PB1 consolidation with Ví Trả Sau debt', () => {
    const result = evaluatePolicy('PLAYBOOK_1_CONSOLIDATION', {
      matchedCifIds: ['CIF-1002'],
      accounts: [{ account_id: 'ACC-PAYLATER-A', paylater_active_debt_vnd: 1_250_000, savings_pending_withdrawal_vnd: 0, ato_risk_score: 18 }],
    });
    expect(result.tier).toBe('HARD_BLOCKER');
    expect(result.errorCodes).toBeUndefined();
  });
});
