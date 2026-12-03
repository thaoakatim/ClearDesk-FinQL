import { describe, expect, it } from 'vitest';
import type { DecisionBrief, PolicyEvaluationResult } from '../src/shared/types';
import { MOCK_RUN_DETAILS, MOCK_TICKETS } from '../src/shared/mocks/ui-fixtures';
// Client unit tests load pure client modules on purpose (same approach as tests/client-brief-dock.test.ts):
// relative imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import { customerMessageOf, customerMessageTitle, explanationOf } from '../src/client/components/case/brief-parts';
// eslint-disable-next-line no-restricted-imports
import {
  buildPolicyCheckItems,
  POLICY_ALLOWED_LABEL,
  POLICY_BLOCKED_LABEL,
  policyRiskScoreLabel,
  policyVerdictLabel,
} from '../src/client/components/case/policy-check-items';
import { bannedTermsIn } from './helpers/banned-terms';

/**
 * "Kết quả kiểm tra điều kiện" and "Tóm tắt và gợi ý của AI" (Task 6): the pure parts of the two cards. The cards
 * themselves only draw what these functions return.
 */

function policy(over: Partial<PolicyEvaluationResult> = {}): PolicyEvaluationResult {
  return {
    tier: 'HUMAN_APPROVAL_REQUIRED',
    allowedToExecute: true,
    blockers: [],
    deterministicRules: [],
    recommendedAction: 'Ký duyệt.',
    ...over,
  };
}

function brief(over: Partial<DecisionBrief> = {}): DecisionBrief {
  return { summary: 'Tóm tắt.', keyFindings: [], recommendedAction: 'Ký duyệt.', citedTaskIds: [], aiMode: 'fallback', ...over };
}

describe('"Kết quả kiểm tra điều kiện": one row per check', () => {
  it('lists blockers (red), then warnings (amber), then the rules that passed (green)', () => {
    const items = buildPolicyCheckItems(
      policy({
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers: ['Ví còn dư nợ Ví Trả Sau 1.250.000đ.', 'Lệnh rút Túi Thần Tài đang chờ.'],
        warnings: [{ code: 'ERR_PENDING_DISPUTE_HOLD', message: 'Còn 1 khoản tranh chấp.' }],
        deterministicRules: ['Điều 59 Luật Công chứng 2024: niêm yết 18 ngày, đạt.'],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(['fail', 'fail', 'warn', 'pass']);
    expect(items.map((i) => i.text)).toEqual([
      'Ví còn dư nợ Ví Trả Sau 1.250.000đ.',
      'Lệnh rút Túi Thần Tài đang chờ.',
      'Còn 1 khoản tranh chấp.',
      'Điều 59 Luật Công chứng 2024: niêm yết 18 ngày, đạt.',
    ]);
  });

  it('keeps the machine code apart from the sentence: the code of a blocker is the one at its index', () => {
    const items = buildPolicyCheckItems(
      policy({
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers: ['Niêm yết chỉ 14 ngày.', 'Tổng tỷ lệ hưởng là 90%.'],
        errorCodes: ['ERR_LEGAL_NOTICE_UNDER_15D', 'ERR_LEGAL_SHARE_MISMATCH'],
        warnings: [{ code: 'AMOUNT_MISMATCH', message: 'Số tiền trên ảnh bill khác sổ cái.' }],
      }),
    );
    expect(items[0]).toEqual({ kind: 'fail', text: 'Niêm yết chỉ 14 ngày.', code: 'ERR_LEGAL_NOTICE_UNDER_15D' });
    expect(items[1]).toEqual({ kind: 'fail', text: 'Tổng tỷ lệ hưởng là 90%.', code: 'ERR_LEGAL_SHARE_MISMATCH' });
    expect(items[2]).toEqual({ kind: 'warn', text: 'Số tiền trên ảnh bill khác sổ cái.', code: 'AMOUNT_MISMATCH' });
    for (const item of items) expect(item.text).not.toMatch(/ERR_|AMOUNT_MISMATCH/);
  });

  it('has no code for a blocker the server sent without one, and no row for a blank text', () => {
    const items = buildPolicyCheckItems(
      policy({ tier: 'HARD_BLOCKER', allowedToExecute: false, blockers: ['Ví còn dư nợ.', '  '], deterministicRules: ['', 'Quy tắc.'] }),
    );
    expect(items).toEqual([
      { kind: 'fail', text: 'Ví còn dư nợ.', code: null },
      { kind: 'pass', text: 'Quy tắc.', code: null },
    ]);
  });

  it('is empty for a policy with nothing to say (the card still shows the verdict and the recommendation)', () => {
    expect(buildPolicyCheckItems(policy())).toEqual([]);
  });

  it('says "Được phép thực hiện sau khi duyệt" or "Chưa đủ điều kiện", never a tier', () => {
    expect(policyVerdictLabel(policy())).toBe(POLICY_ALLOWED_LABEL);
    expect(POLICY_ALLOWED_LABEL).toBe('Được phép thực hiện sau khi duyệt');
    for (const tier of ['HARD_BLOCKER', 'AUTO_ESCALATE_ATO'] as const) {
      expect(policyVerdictLabel(policy({ tier, allowedToExecute: false }))).toBe(POLICY_BLOCKED_LABEL);
    }
    expect(POLICY_BLOCKED_LABEL).toBe('Chưa đủ điều kiện');
    expect(`${POLICY_ALLOWED_LABEL} ${POLICY_BLOCKED_LABEL}`).not.toMatch(/Tầng|Hard Blocker|Tier|Policy/);
  });

  it('writes the account-takeover score in words, only when the policy has one', () => {
    expect(policyRiskScoreLabel(policy({ atoRiskScore: 94 }))).toBe('Điểm nguy cơ chiếm đoạt 94/100');
    expect(policyRiskScoreLabel(policy({ atoRiskScore: 0 }))).toBe('Điểm nguy cơ chiếm đoạt 0/100');
    expect(policyRiskScoreLabel(policy())).toBeNull();
    expect(bannedTermsIn(policyRiskScoreLabel(policy({ atoRiskScore: 94 })) ?? '')).toEqual([]);
  });
});

describe('"Tóm tắt và gợi ý của AI": the parts besides the summary', () => {
  it('shows the explanation only when the brief has one with some text, with its own mode', () => {
    expect(explanationOf(brief())).toBeNull();
    expect(explanationOf(brief({ explanation: { text: '  ', aiMode: 'bedrock' } }))).toBeNull();
    expect(explanationOf(brief({ explanation: { text: 'Tiền đã chuyển qua nhiều ví.', aiMode: 'bedrock' } }))).toEqual({
      title: 'Giải thích',
      text: 'Tiền đã chuyển qua nhiều ví.',
      aiMode: 'bedrock',
    });
  });

  it('prefers the AI-written reassurance, else the fixed draft (always a template)', () => {
    const pb3 = 'PLAYBOOK_3_SCAM_FREEZE' as const;
    const both = brief({ customerDraftMessage: 'Mẫu cố định.', reassurance: { text: 'Lời trấn an do AI soạn.', aiMode: 'gemini' } });
    expect(customerMessageOf(both, pb3)).toEqual({ title: 'Gợi ý lời trấn an khách', text: 'Lời trấn an do AI soạn.', aiMode: 'gemini' });

    const draftOnly = brief({ customerDraftMessage: 'Mẫu cố định.' });
    expect(customerMessageOf(draftOnly, pb3)).toEqual({ title: 'Gợi ý lời trấn an khách', text: 'Mẫu cố định.', aiMode: 'fallback' });

    const blankReassurance = brief({ customerDraftMessage: 'Mẫu cố định.', reassurance: { text: '', aiMode: 'bedrock' } });
    expect(customerMessageOf(blankReassurance, pb3)?.text).toBe('Mẫu cố định.');
    expect(customerMessageOf(brief(), pb3)).toBeNull();
    expect(customerMessageOf(brief({ customerDraftMessage: '   ' }), pb3)).toBeNull();
  });

  it('calls the message a reassurance for a scam victim and a message about the request for everyone else', () => {
    expect(customerMessageTitle('PLAYBOOK_3_SCAM_FREEZE')).toBe('Gợi ý lời trấn an khách');
    for (const playbook of ['PLAYBOOK_1_CONSOLIDATION', 'PLAYBOOK_2_RECONCILE', 'PLAYBOOK_4_ESTATE'] as const) {
      expect(customerMessageTitle(playbook)).toBe('Tin nhắn gợi ý gửi khách');
    }
  });
});

describe('the UI fixtures show the new contract in plain Vietnamese', () => {
  const pb3 = MOCK_TICKETS.find((t) => t.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE');

  it('the PB3 mock brief has an explanation and a reassurance, each with its own mode', () => {
    expect(pb3?.decision_brief_json?.explanation).toMatchObject({ aiMode: 'bedrock' });
    expect(pb3?.decision_brief_json?.reassurance).toMatchObject({ aiMode: 'bedrock' });
    expect(pb3?.decision_brief_json?.reassurance?.text).toContain('OTP');
  });

  it('no mock ticket, brief or policy carries a banned term', () => {
    const texts: string[] = [];
    for (const ticket of MOCK_TICKETS) {
      texts.push(ticket.title, ticket.description);
      const b = ticket.decision_brief_json;
      if (b) {
        texts.push(b.summary, ...b.keyFindings, b.recommendedAction, b.customerDraftMessage ?? '');
        texts.push(b.explanation?.text ?? '', b.reassurance?.text ?? '');
      }
    }
    for (const detail of Object.values(MOCK_RUN_DETAILS)) {
      const p = detail.policyEvaluation;
      if (p) texts.push(...p.blockers, ...p.deterministicRules, p.recommendedAction, p.escalation?.reason ?? '');
      texts.push(detail.estateAdvisory?.internalUrgentAlert.headline ?? '');
      texts.push(...(detail.estateAdvisory?.familyCondolenceDraft.nextSteps ?? []));
    }
    for (const text of texts.filter((t) => t.trim() !== '')) {
      expect(bannedTermsIn(text), text).toEqual([]);
      expect(text, text).not.toMatch(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|FinQL|Fake Bill|FAKE BILL/);
    }
  });
});
