import { describe, expect, it } from 'vitest';
import type { IdentityClusterAccount, IdentityClusterResult } from '@shared/types';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { createTestDb } from '@server/db/client';
import { ensureSession } from '@server/db/repositories/session.repo';
import { computeIdentityMatchScore, evaluatePolicy } from '@server/engine/policy-engine';
import { applyRbacPiiMask } from '@server/finql/pii-masker';

/** One wallet of Nguyễn Minh Anh (CIF-1001) unless overridden. */
function account(over: Partial<IdentityClusterAccount> = {}): IdentityClusterAccount {
  return {
    account_id: 'ACC-NEW-B',
    cif_id: 'CIF-1001',
    full_name: 'Nguyễn Minh Anh',
    national_id: '079201004512',
    legacy_cmnd_9: '024881992',
    phone: '0909123456',
    status: 'ACTIVE',
    available_vnd: 150_000,
    paylater_active_debt_vnd: 0,
    savings_pending_withdrawal_vnd: 0,
    pending_txn_count: 0,
    bank_tokens: [],
    device_fingerprint: 'dev_new_iphone_15',
    is_recycled_sim: false,
    ato_risk_score: 14,
    biometric_template_hash: 'bio_hash_1001',
    ...over,
  };
}

const legacyWallet = (over: Partial<IdentityClusterAccount> = {}) =>
  account({ account_id: 'ACC-OLD-A', phone: '0912345102', available_vnd: 2_450_000, is_recycled_sim: true, ...over });

/** Two wallets of one customer: what `duplicate-clean` produces. */
function sameCifCluster(extra: Partial<IdentityClusterResult> = {}): IdentityClusterResult {
  return { matchedCifIds: ['CIF-1001'], accounts: [legacyWallet(), account()], ...extra };
}

/** A recycled SIM now owned by someone else: another CIF, another CCCD/CMND and biometric, similar name. */
function differentPersonCluster(): IdentityClusterResult {
  return {
    matchedCifIds: ['CIF-9001', 'CIF-1001'],
    accounts: [
      legacyWallet({
        cif_id: 'CIF-9001',
        full_name: 'Nguyễn Văn Anh',
        national_id: '079300009001',
        legacy_cmnd_9: '025551234',
        biometric_template_hash: 'bio_hash_9001',
      }),
      account(),
    ],
  };
}

const run = (cluster: IdentityClusterResult) => evaluatePolicy('PLAYBOOK_1_CONSOLIDATION', cluster as unknown as Record<string, unknown>);

describe('computeIdentityMatchScore', () => {
  it('scores wallets of one Master CIF (and a single wallet) as 100', () => {
    expect(computeIdentityMatchScore(sameCifCluster())).toBe(100);
    expect(computeIdentityMatchScore({ matchedCifIds: [], accounts: [account({ cif_id: '' })] })).toBe(100);
    expect(computeIdentityMatchScore({ matchedCifIds: [], accounts: [] })).toBe(100);
  });

  it('respects an explicit identityMatchScore, rounded and clamped to 0–100; NaN is ignored', () => {
    expect(computeIdentityMatchScore(sameCifCluster({ identityMatchScore: 42 }))).toBe(42);
    expect(computeIdentityMatchScore(sameCifCluster({ identityMatchScore: 75.4 }))).toBe(75);
    expect(computeIdentityMatchScore(sameCifCluster({ identityMatchScore: 150 }))).toBe(100);
    expect(computeIdentityMatchScore(sameCifCluster({ identityMatchScore: -5 }))).toBe(0);
    expect(computeIdentityMatchScore(sameCifCluster({ identityMatchScore: Number.NaN }))).toBe(100);
  });

  it('same CCCD + same biometric + same name across two CIFs = 100', () => {
    const cluster: IdentityClusterResult = {
      matchedCifIds: ['CIF-1001', 'CIF-1001B'],
      accounts: [legacyWallet({ cif_id: 'CIF-1001B' }), account()],
    };
    expect(computeIdentityMatchScore(cluster)).toBe(100);
  });

  it('ignores case, diacritics and spacing in names, and keeps a similar-but-different name above 75 with ID + biometric', () => {
    const sameNameOtherSpelling = computeIdentityMatchScore({
      matchedCifIds: [],
      accounts: [legacyWallet({ cif_id: 'CIF-X', full_name: '  NGUYEN  minh anh ' }), account()],
    });
    expect(sameNameOtherSpelling).toBe(100);

    const otherGivenName = computeIdentityMatchScore({
      matchedCifIds: [],
      accounts: [legacyWallet({ cif_id: 'CIF-X', full_name: 'Nguyễn Minh Khoa' }), account()],
    });
    expect(otherGivenName).toBeGreaterThan(75);
    expect(otherGivenName).toBeLessThan(100);
  });

  it('a matching ID without biometric data cannot pass on its own (45 + 25 = 70)', () => {
    const cluster: IdentityClusterResult = {
      matchedCifIds: [],
      accounts: [legacyWallet({ cif_id: 'CIF-X', biometric_template_hash: undefined }), account({ biometric_template_hash: undefined })],
    };
    expect(computeIdentityMatchScore(cluster)).toBe(70);
  });

  it('the masking placeholder REDACTED is never treated as a biometric match', () => {
    const cluster: IdentityClusterResult = {
      matchedCifIds: [],
      accounts: [
        legacyWallet({ cif_id: 'CIF-X', biometric_template_hash: 'REDACTED' }),
        account({ biometric_template_hash: 'REDACTED' }),
      ],
    };
    expect(computeIdentityMatchScore(cluster)).toBe(70);
  });

  it('gives only 15 points when just the last 4 digits of an ID match', () => {
    const cluster: IdentityClusterResult = {
      matchedCifIds: [],
      accounts: [
        account({ cif_id: 'CIF-A', full_name: '', national_id: '079100000001', legacy_cmnd_9: null, biometric_template_hash: 'bio_a' }),
        account({ cif_id: 'CIF-B', full_name: '', national_id: '079200009999', legacy_cmnd_9: '024339999', biometric_template_hash: 'bio_b' }),
      ],
    };
    // 0001 vs 9999: no match at all.
    expect(computeIdentityMatchScore(cluster)).toBe(0);

    cluster.accounts[1] = account({ cif_id: 'CIF-B', full_name: '', national_id: '079200000001', legacy_cmnd_9: null, biometric_template_hash: 'bio_b' });
    expect(computeIdentityMatchScore(cluster)).toBe(15);
  });

  it('a recycled-SIM / different-person cluster scores at most 75 (only the partly similar name counts)', () => {
    const score = computeIdentityMatchScore(differentPersonCluster());
    expect(score).toBeLessThanOrEqual(75);
    expect(score).toBeLessThan(25);
  });

  it('uses the weakest pair: two matching CIFs plus an unrelated one is not a match', () => {
    const cluster: IdentityClusterResult = {
      matchedCifIds: [],
      accounts: [
        legacyWallet({ cif_id: 'CIF-1001B' }),
        account(),
        account({
          account_id: 'ACC-OTHER',
          cif_id: 'CIF-7777',
          full_name: 'Lê Hoàng Nam',
          national_id: '079198002777',
          legacy_cmnd_9: null,
          biometric_template_hash: 'bio_hash_7777',
        }),
      ],
    };
    expect(computeIdentityMatchScore(cluster)).toBeLessThanOrEqual(75);
  });

  it('fails closed: accounts without a cif_id are not assumed to be one person', () => {
    const bare = { cif_id: '', full_name: '', national_id: '', legacy_cmnd_9: null, biometric_template_hash: undefined };
    const unlinked: IdentityClusterResult = {
      matchedCifIds: [],
      accounts: [account({ ...bare }), account({ ...bare, account_id: 'ACC-2' })],
    };
    expect(computeIdentityMatchScore(unlinked)).toBe(0);

    // No CIF link is not a veto: identical CCCD, biometric and name still prove the same person.
    const sameEvidence: IdentityClusterResult = {
      matchedCifIds: [],
      accounts: [account({ cif_id: '' }), account({ account_id: 'ACC-2', cif_id: '' })],
    };
    expect(computeIdentityMatchScore(sameEvidence)).toBe(100);
  });
});

describe('PB1 policy: personal-identity match must be > 75%', () => {
  it('75% (boundary) is a HARD_BLOCKER with ERR_IDENTITY_MATCH_BELOW_75', () => {
    const result = run(sameCifCluster({ identityMatchScore: 75 }));

    expect(result).toMatchObject({
      tier: 'HARD_BLOCKER',
      allowedToExecute: false,
      errorCodes: ['ERR_IDENTITY_MATCH_BELOW_75'],
      identityMatchScore: 75,
    });
    expect(result.blockers).toHaveLength(1);
    expect(result.blockers[0]).toContain('ERR_IDENTITY_MATCH_BELOW_75');
    expect(result.blockers[0]).toContain('75%');
    expect(result.blockers[0]).toContain('> 75%');
  });

  it('shows the exact percentage in the explanation', () => {
    const result = run(sameCifCluster({ identityMatchScore: 42 }));
    expect(result.blockers[0]).toContain('chỉ đạt 42%');
    expect(result.identityMatchScore).toBe(42);
  });

  it.each([76, 100])('%i% passes the identity check and is recorded in the rules', (score) => {
    const result = run(sameCifCluster({ identityMatchScore: score }));

    expect(result).toMatchObject({ tier: 'HUMAN_APPROVAL_REQUIRED', allowedToExecute: true, identityMatchScore: score });
    expect(result.errorCodes).toBeUndefined();
    expect(result.blockers).toEqual([]);
    expect(result.deterministicRules).toContain(`Độ khớp thông tin cá nhân: ${score}% (đạt ngưỡng bắt buộc > 75%)`);
  });

  it('a computed 100 (same Master CIF, no override) passes', () => {
    const result = run(sameCifCluster());
    expect(result).toMatchObject({ allowedToExecute: true, identityMatchScore: 100 });
    expect(result.deterministicRules).toContain('Độ khớp thông tin cá nhân: 100% (đạt ngưỡng bắt buộc > 75%)');
  });

  it('a recycled-SIM / different-person cluster is hard-blocked with its real percentage', () => {
    const cluster = differentPersonCluster();
    const result = run(cluster);

    expect(result).toMatchObject({ tier: 'HARD_BLOCKER', allowedToExecute: false, errorCodes: ['ERR_IDENTITY_MATCH_BELOW_75'] });
    expect(result.identityMatchScore).toBe(computeIdentityMatchScore(cluster));
    expect(result.identityMatchScore).toBeLessThanOrEqual(75);
    expect(result.blockers[0]).toContain(`${result.identityMatchScore}%`);
  });

  it('ATO > 80 still escalates first, even when the identity score is 0', () => {
    const result = run(sameCifCluster({ identityMatchScore: 0, accounts: [legacyWallet({ ato_risk_score: 94 }), account({ ato_risk_score: 94 })] }));

    expect(result.tier).toBe('AUTO_ESCALATE_ATO');
    expect(result.allowedToExecute).toBe(false);
    expect(result.errorCodes).toBeUndefined();
  });

  it('other PB1 blockers still apply once the identity check passes', () => {
    const result = run(sameCifCluster({ accounts: [legacyWallet({ paylater_active_debt_vnd: 1_250_000 }), account()] }));

    expect(result).toMatchObject({ tier: 'HARD_BLOCKER', allowedToExecute: false, identityMatchScore: 100 });
    expect(result.errorCodes).toBeUndefined();
    expect(result.blockers.join(' ')).toContain('Ví Trả Sau');
  });
});

describe('PB1 identity match on the real Sandbox clusters', () => {
  const clusterOf = async (cifId: string) => {
    const db = createTestDb();
    ensureSession(db, 'sess-identity', seedSandboxForSession);
    const cluster = await createFintechAdapter(db, 'sess-identity').findIdentityCluster({
      matchPredicates: [{ field: 'cif_id', op: '=', value: cifId }],
      combinator: 'OR',
    });
    db.close();
    return cluster;
  };

  it.each(['CIF-1001', 'CIF-1002', 'CIF-1003', 'CIF-3001'])('%s: every wallet of the cluster is one person (100)', async (cifId) => {
    const cluster = await clusterOf(cifId);
    expect(cluster.accounts.length).toBeGreaterThan(1);
    expect(cluster.accounts.every((a) => typeof a.biometric_template_hash === 'string' && a.biometric_template_hash !== '')).toBe(true);
    expect(computeIdentityMatchScore(cluster)).toBe(100);
  });

  it('duplicate-clean still plans the consolidation and records the score', async () => {
    const result = run(await clusterOf('CIF-1001'));
    expect(result).toMatchObject({ tier: 'HUMAN_APPROVAL_REQUIRED', allowedToExecute: true, identityMatchScore: 100 });
  });

  it('the biometric template reaches Tier 2 only; Tier 1 and the Handoff get REDACTED', async () => {
    const cluster = await clusterOf('CIF-1001');
    expect(applyRbacPiiMask(cluster, 'RISK_OPS_TIER2').accounts[0].biometric_template_hash).toBe('bio_hash_1001');
    expect(applyRbacPiiMask(cluster, 'CSKH_TIER1').accounts[0].biometric_template_hash).toBe('REDACTED');
    expect(applyRbacPiiMask(cluster, 'CUSTOMER_HANDOFF').accounts[0].biometric_template_hash).toBe('REDACTED');
  });
});
