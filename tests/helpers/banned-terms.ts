/**
 * The words the staff UI must not show (plan 05, section 2). One list for every test that checks display text:
 * tests/client-copy-guard.test.ts scans the source files with it, tests/client-plain-language.test.ts checks the
 * labels and sentences the UI builds at run time. The words the plan keeps on purpose (ticket, Tasks, Audit log, OCR,
 * FinQL Console, Nova Lite) are not banned.
 */

export interface BannedTerm {
  /** Name used in failures and by the exemption lists of the copy guard. */
  term: string;
  /** The term as it is written in display text. */
  pattern: RegExp;
  /**
   * Also match any letter case when the text reads like a sentence (has a space or a Vietnamese letter, or is
   * JSX text or a label attribute). A single lower-case token such as `'handoff'` is an id, not copy.
   */
  loose?: boolean;
}

export const BANNED_TERMS: readonly BannedTerm[] = [
  { term: 'PB1–PB4', pattern: /\bPB[1-4]\b/ },
  { term: 'Playbook', pattern: /\bPlaybooks?\b/, loose: true },
  { term: 'Saga', pattern: /\bSaga\b/, loose: true },
  { term: 'Hash-chain', pattern: /\bHash[- ]?[Cc]hain\b/, loose: true },
  { term: 'Policy-as-Code', pattern: /\bPolicy-as-Code\b/, loose: true },
  { term: 'Idempotency', pattern: /\bIdempotency\b/, loose: true },
  { term: 'Outbox', pattern: /\bOutbox\b/, loose: true },
  { term: 'Handoff', pattern: /\bHandoff\b/, loose: true },
  { term: 'Money-Trail', pattern: /\bMoney[- ]Trail\b/, loose: true },
  { term: 'Hard Blocker', pattern: /\bHard Blockers?\b/, loose: true },
  { term: 'Human-in-the-Loop', pattern: /\bHuman-in-the-Loop\b/, loose: true },
  { term: 'Mask-on-Read', pattern: /\bMask-on-Read\b/, loose: true },
  { term: 'Tier 1 / Tier 2', pattern: /\bTier ?[12]\b/, loose: true },
  { term: 'TTL', pattern: /\bTTL\b/ },
  { term: 'ATO', pattern: /\bATO\b/ },
  { term: 'Fake Bill', pattern: /\bFake Bill\b/, loose: true },
  { term: 'Rollback', pattern: /\bRollbacks?\b/, loose: true },
  { term: 'FinQL Chat', pattern: /\bFinQL Chat\b/, loose: true },
  { term: 'Sandbox', pattern: /\bSandbox\b/, loose: true },
  { term: 'Realtime', pattern: /\bReal-?time\b/, loose: true },
  { term: 'Decision Brief', pattern: /\bDecision Brief\b/, loose: true },
  { term: 'Pha 1 / Pha 2', pattern: /\bPha [12]\b/, loose: true },
  { term: 'Face/NFC', pattern: /\bFace\/NFC\b/, loose: true },
  { term: 'Expire Now', pattern: /\bExpire Now\b/, loose: true },
];

/** Banned terms found in one label or sentence, which is always read as text: the `loose` terms match in any letter case. */
export function bannedTermsIn(text: string): string[] {
  return BANNED_TERMS.filter((rule) => rule.pattern.test(text) || (rule.loose === true && new RegExp(rule.pattern.source, 'i').test(text))).map(
    (rule) => rule.term,
  );
}
