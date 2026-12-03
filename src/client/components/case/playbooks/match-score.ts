import type { IdentityClusterAccount } from '@shared/types';

/**
 * PB1 "Độ khớp" (identity match) between the wallets of an identity cluster.
 *
 * Pure and deterministic: the score only looks at fields FinQL already returned, so the staff
 * member can see exactly why two wallets are treated as one person. It is a display aid; the
 * consolidation plan itself is decided by the server policy engine (`deriveConsolidationPlan`).
 *
 * Weights (sum = 100):
 *   same Master CIF            40
 *   same national id           25  (legacy 9-digit CMND of one wallet equal to the id of the other also counts)
 *   same full name             15  (case, diacritics and spacing ignored)
 *   same device fingerprint    10
 *   same phone number          10  (compared as returned, i.e. masked for CSKH_TIER1)
 *
 * For 2 wallets the score is the sum of the matching weights. For N > 2 wallets it is the average
 * over all wallet pairs, and a signal is shown as matched only when every pair matches.
 * Fewer than 2 wallets: `applicable = false` (nothing to compare).
 */

/** A score strictly above this value is shown with the `> 75%` chip. */
export const MATCH_SCORE_THRESHOLD = 75;

export type MatchSignalId = 'CIF' | 'NATIONAL_ID' | 'FULL_NAME' | 'DEVICE' | 'PHONE';

export interface MatchSignal {
  id: MatchSignalId;
  /** Vietnamese label for the UI. */
  label: string;
  weight: number;
  /** True when every pair of wallets in the cluster matches on this signal. */
  matched: boolean;
}

export interface MatchScoreResult {
  /** Integer 0–100. 0 when `applicable` is false. */
  score: number;
  /** False for fewer than 2 wallets. */
  applicable: boolean;
  /** True when `score > MATCH_SCORE_THRESHOLD`. */
  aboveThreshold: boolean;
  accountCount: number;
  signals: MatchSignal[];
}

const SIGNAL_DEFS: ReadonlyArray<{ id: MatchSignalId; label: string; weight: number }> = [
  { id: 'CIF', label: 'Cùng Master CIF', weight: 40 },
  { id: 'NATIONAL_ID', label: 'Cùng số CCCD / CMND', weight: 25 },
  { id: 'FULL_NAME', label: 'Cùng họ tên', weight: 15 },
  { id: 'DEVICE', label: 'Cùng thiết bị', weight: 10 },
  { id: 'PHONE', label: 'Cùng số điện thoại', weight: 10 },
];

/** Upper-case, no diacritics, single spaces. Empty string means "no data" and never matches. */
function normalizeText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeText(a);
  return left !== '' && left === normalizeText(b);
}

function sameNationalId(a: IdentityClusterAccount, b: IdentityClusterAccount): boolean {
  return (
    sameText(a.national_id, b.national_id) ||
    sameText(a.legacy_cmnd_9, b.national_id) ||
    sameText(a.national_id, b.legacy_cmnd_9) ||
    sameText(a.legacy_cmnd_9, b.legacy_cmnd_9)
  );
}

const MATCHERS: Record<MatchSignalId, (a: IdentityClusterAccount, b: IdentityClusterAccount) => boolean> = {
  CIF: (a, b) => sameText(a.cif_id, b.cif_id),
  NATIONAL_ID: sameNationalId,
  FULL_NAME: (a, b) => sameText(a.full_name, b.full_name),
  DEVICE: (a, b) => sameText(a.device_fingerprint, b.device_fingerprint),
  PHONE: (a, b) => sameText(a.phone, b.phone),
};

export function computeMatchScore(accounts: readonly IdentityClusterAccount[]): MatchScoreResult {
  const list = accounts ?? [];
  if (list.length < 2) {
    return {
      score: 0,
      applicable: false,
      aboveThreshold: false,
      accountCount: list.length,
      signals: SIGNAL_DEFS.map((def) => ({ ...def, matched: false })),
    };
  }

  const pairs: Array<[IdentityClusterAccount, IdentityClusterAccount]> = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) pairs.push([list[i], list[j]]);
  }

  let total = 0;
  const signals: MatchSignal[] = SIGNAL_DEFS.map((def) => {
    const matches = pairs.filter(([a, b]) => MATCHERS[def.id](a, b)).length;
    total += (def.weight * matches) / pairs.length;
    return { ...def, matched: matches === pairs.length };
  });

  const score = Math.max(0, Math.min(100, Math.round(total)));
  return { score, applicable: true, aboveThreshold: score > MATCH_SCORE_THRESHOLD, accountCount: list.length, signals };
}
