import type { PolicyEvaluationResult } from '@shared/types';

/**
 * The rows of "Kết quả kiểm tra điều kiện": one per thing the server checked, in the order a reader needs them.
 * Pure (no React, no DOM): `PolicyCard` only draws what this returns, and tests/client-policy-card.test.ts loads it
 * through a relative path.
 *
 * - `fail`: a blocker, a condition that is not met (red). Its machine code, if the server sent one, is in `code`.
 * - `warn`: a warning that does not block (amber).
 * - `pass`: a check that passed or a rule the server applies (green).
 *
 * The sentences come from the server in plain Vietnamese with no code inside (policy-engine.ts); the code is kept
 * apart so the card can show it small and grey next to the sentence.
 */

export type PolicyCheckKind = 'fail' | 'warn' | 'pass';

export interface PolicyCheckItem {
  kind: PolicyCheckKind;
  text: string;
  /** Machine code (`ERR_LEGAL_NOTICE_UNDER_15D`, `AMOUNT_MISMATCH`...) for a person who reports the problem; null when there is none. */
  code: string | null;
}

/** Blockers first, then warnings, then the rules that passed or apply. Blank texts are dropped. */
export function buildPolicyCheckItems(policy: PolicyEvaluationResult): PolicyCheckItem[] {
  const items: PolicyCheckItem[] = [];
  // `errorCodes` has the same order as `blockers`, so the code of a blocker is the one at its index.
  policy.blockers.forEach((text, index) => {
    items.push({ kind: 'fail', text, code: policy.errorCodes?.[index] ?? null });
  });
  for (const warning of policy.warnings ?? []) {
    items.push({ kind: 'warn', text: warning.message, code: warning.code });
  }
  for (const rule of policy.deterministicRules) {
    items.push({ kind: 'pass', text: rule, code: null });
  }
  return items.filter((item) => item.text.trim() !== '');
}

/** Words of the verdict chip. */
export const POLICY_ALLOWED_LABEL = 'Được phép thực hiện sau khi duyệt';
export const POLICY_BLOCKED_LABEL = 'Chưa đủ điều kiện';

export function policyVerdictLabel(policy: Pick<PolicyEvaluationResult, 'allowedToExecute'>): string {
  return policy.allowedToExecute ? POLICY_ALLOWED_LABEL : POLICY_BLOCKED_LABEL;
}

/** Text of the account-takeover chip; null when the policy carries no score. */
export function policyRiskScoreLabel(policy: Pick<PolicyEvaluationResult, 'atoRiskScore'>): string | null {
  return policy.atoRiskScore === undefined ? null : `Điểm nguy cơ chiếm đoạt ${policy.atoRiskScore}/100`;
}
