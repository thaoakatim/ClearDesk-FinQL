import type Database from 'better-sqlite3';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { EstateObligationCategory, EstateObligationStatus } from '@shared/types';
import { createTestDb } from '@server/db/client';
import { ensureSession, resetSession } from '@server/db/repositories/session.repo';

// Feature: b1-shared-contract-sqlite, Property 2: Composite-FK session isolation
// **Validates: Requirements 2.2, 2.4**

const SESSION_A = 'judge-A';
const SESSION_B = 'judge-B';

const CATEGORIES: EstateObligationCategory[] = [
  'PARTNER_LOAN',
  'AUTO_DEBIT_BANK',
  'RECURRING_SUBSCRIPTION',
  'PENDING_DISPUTE_FEE',
];
const STATUSES: EstateObligationStatus[] = [
  'ACTIVE',
  'SUSPENDED_ESTATE',
  'HELD_FOR_DISPUTE',
  'DEDUCTED',
  'CANCELLED',
];

interface GenAccount {
  accountId: string;
  phone: string;
  status: string;
  isSensitive: boolean;
  reason: 'VIP' | 'UNDER_INVESTIGATION' | null;
}
interface GenObligation {
  obligationId: string;
  accountIndex: number;
  category: EstateObligationCategory;
  provider: string;
  amountVnd: number;
  hasDebitAuth: boolean;
  status: EstateObligationStatus;
  note: string | null;
}
interface GenMerchant {
  merchantId: string;
  businessName: string;
}
interface GenSeed {
  accounts: GenAccount[];
  obligations: GenObligation[];
  merchants: GenMerchant[];
}

const accountsArb = fc
  .uniqueArray(fc.integer({ min: 1, max: 9999 }), { minLength: 1, maxLength: 4 })
  .chain((nums) =>
    fc.tuple(
      ...nums.map((n) =>
        fc.record({
          accountId: fc.constant(`ACC-${n}`),
          phone: fc.constant(`09${String(n).padStart(8, '0')}`),
          status: fc.constantFrom('ACTIVE', 'FROZEN_ESTATE_HOLD', 'CLOSED_ESTATE_SETTLED', 'FROZEN_OUTBOUND'),
          isSensitive: fc.boolean(),
          reason: fc.constantFrom<'VIP' | 'UNDER_INVESTIGATION' | null>('VIP', 'UNDER_INVESTIGATION', null),
        }),
      ),
    ),
  );

const seedArb: fc.Arbitrary<GenSeed> = accountsArb.chain((accounts) =>
  fc.record({
    accounts: fc.constant(accounts as GenAccount[]),
    obligations: fc
      .uniqueArray(fc.integer({ min: 1, max: 9999 }), { maxLength: 6 })
      .chain((ids) =>
        fc.tuple(
          ...ids.map((id) =>
            fc.record({
              obligationId: fc.constant(`OBL-${id}`),
              accountIndex: fc.nat({ max: accounts.length - 1 }),
              category: fc.constantFrom(...CATEGORIES),
              provider: fc.string({ minLength: 1, maxLength: 20 }),
              amountVnd: fc.integer({ min: 0, max: 500_000_000 }),
              hasDebitAuth: fc.boolean(),
              status: fc.constantFrom(...STATUSES),
              note: fc.option(fc.string({ maxLength: 30 }), { nil: null }),
            }),
          ),
        ),
      )
      .map((t) => t as GenObligation[]),
    merchants: fc
      .uniqueArray(fc.integer({ min: 1, max: 9999 }), { maxLength: 3 })
      .chain((ids) =>
        fc.tuple(
          ...ids.map((id) =>
            fc.record({
              merchantId: fc.constant(`MRC-${id}`),
              businessName: fc.string({ minLength: 1, maxLength: 30 }),
            }),
          ),
        ),
      )
      .map((t) => t as GenMerchant[]),
  }),
);

function makeSeedFn(seed: GenSeed): (db: Database.Database, sid: string) => void {
  return (db, sid) => {
    db.prepare(
      `INSERT INTO master_cifs (session_id, cif_id, full_name, national_id_12, biometric_template_hash, kyc_tier)
       VALUES (?, 'CIF-GEN-1', 'Synthetic Holder', '000000000001', 'bio-hash', 'TIER_2')`,
    ).run(sid);
    const insAcc = db.prepare(
      `INSERT INTO wallet_accounts (session_id, account_id, cif_id, phone, status, device_fingerprint,
         is_sensitive_flagged, sensitive_flag_reason)
       VALUES (?, ?, 'CIF-GEN-1', ?, ?, 'dev-fp', ?, ?)`,
    );
    for (const a of seed.accounts) {
      insAcc.run(sid, a.accountId, a.phone, a.status, a.isSensitive ? 1 : 0, a.reason);
    }
    const insObl = db.prepare(
      `INSERT INTO estate_obligations (session_id, obligation_id, account_id, category, provider_name,
         amount_vnd, has_debit_authorization, status, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const o of seed.obligations) {
      insObl.run(
        sid,
        o.obligationId,
        seed.accounts[o.accountIndex].accountId,
        o.category,
        o.provider,
        o.amountVnd,
        o.hasDebitAuth ? 1 : 0,
        o.status,
        o.note,
      );
    }
    const insMrc = db.prepare('INSERT INTO merchants (session_id, merchant_id, business_name) VALUES (?, ?, ?)');
    for (const m of seed.merchants) {
      insMrc.run(sid, m.merchantId, m.businessName);
    }
  };
}

const SNAPSHOT_TABLES: Array<{ table: string; orderBy: string }> = [
  { table: 'master_cifs', orderBy: 'cif_id' },
  { table: 'wallet_accounts', orderBy: 'account_id' },
  { table: 'estate_obligations', orderBy: 'obligation_id' },
  { table: 'merchants', orderBy: 'merchant_id' },
];

function snapshot(db: Database.Database, sid: string, includeSessionRow = true): Record<string, unknown[]> {
  const snap: Record<string, unknown[]> = {};
  for (const { table, orderBy } of SNAPSHOT_TABLES) {
    snap[table] = db.prepare(`SELECT * FROM ${table} WHERE session_id = ? ORDER BY ${orderBy}`).all(sid);
  }
  if (includeSessionRow) {
    snap.demo_sessions = db.prepare('SELECT * FROM demo_sessions WHERE session_id = ?').all(sid);
  }
  return snap;
}

function mutateSessionA(db: Database.Database, seed: GenSeed): void {
  db.prepare(
    "UPDATE wallet_accounts SET status = 'FROZEN_ESTATE_HOLD', is_sensitive_flagged = 1 WHERE session_id = ?",
  ).run(SESSION_A);
  db.prepare(
    "UPDATE estate_obligations SET status = 'CANCELLED', amount_vnd = amount_vnd + 1 WHERE session_id = ?",
  ).run(SESSION_A);
  db.prepare("UPDATE merchants SET business_name = business_name || '-mutated' WHERE session_id = ?").run(SESSION_A);
  // Delete one account in A; its obligations must cascade within A only.
  db.prepare('DELETE FROM wallet_accounts WHERE session_id = ? AND account_id = ?').run(
    SESSION_A,
    seed.accounts[0].accountId,
  );
  db.prepare("INSERT INTO merchants (session_id, merchant_id, business_name) VALUES (?, 'MRC-EXTRA-A', 'Extra')").run(
    SESSION_A,
  );
}

type OrphanKind =
  | 'obligation_missing_account'
  | 'obligation_cross_session_account'
  | 'account_missing_cif'
  | 'merchant_missing_session'
  | 'txn3way_missing_merchant';

describe('Feature: b1-shared-contract-sqlite, Property 2: Composite-FK session isolation', () => {
  it('reset or delete of session A leaves every session B row unchanged', () => {
    fc.assert(
      fc.property(seedArb, fc.constantFrom<'reset' | 'delete'>('reset', 'delete'), (seed, op) => {
        const db = createTestDb();
        try {
          const seedFn = makeSeedFn(seed);
          ensureSession(db, SESSION_A, seedFn);
          ensureSession(db, SESSION_B, seedFn);

          const freshA = snapshot(db, SESSION_A, false);
          const beforeB = snapshot(db, SESSION_B);

          mutateSessionA(db, seed);
          expect(snapshot(db, SESSION_B)).toEqual(beforeB);

          if (op === 'reset') {
            resetSession(db, SESSION_A, seedFn);
            expect(snapshot(db, SESSION_A, false)).toEqual(freshA);
          } else {
            db.prepare('DELETE FROM demo_sessions WHERE session_id = ?').run(SESSION_A);
            const afterA = snapshot(db, SESSION_A);
            for (const rows of Object.values(afterA)) {
              expect(rows).toHaveLength(0);
            }
          }

          expect(snapshot(db, SESSION_B)).toEqual(beforeB);
        } finally {
          db.close();
        }
      }),
      { numRuns: 100 },
    );
  });

  it('rejects every orphan Sandbox child insert with a FOREIGN KEY error', () => {
    const orphanArb = fc.record({
      seed: seedArb,
      kind: fc.constantFrom<OrphanKind>(
        'obligation_missing_account',
        'obligation_cross_session_account',
        'account_missing_cif',
        'merchant_missing_session',
        'txn3way_missing_merchant',
      ),
      suffix: fc.integer({ min: 1, max: 999_999 }),
      category: fc.constantFrom(...CATEGORIES),
      status: fc.constantFrom(...STATUSES),
    });

    fc.assert(
      fc.property(orphanArb, ({ seed, kind, suffix, category, status }) => {
        const db = createTestDb();
        try {
          const seedFn = makeSeedFn(seed);
          ensureSession(db, SESSION_A, seedFn);
          // Session B exists but holds no sandbox rows.
          ensureSession(db, SESSION_B, () => undefined);
          const orphanId = `ORPHAN-${suffix}`;
          const existingAccountInA = seed.accounts[0].accountId;

          const insertOrphan = (): void => {
            switch (kind) {
              case 'obligation_missing_account':
                db.prepare(
                  `INSERT INTO estate_obligations (session_id, obligation_id, account_id, category, provider_name, status)
                   VALUES (?, ?, ?, ?, 'P', ?)`,
                ).run(SESSION_A, orphanId, orphanId, category, status);
                break;
              case 'obligation_cross_session_account':
                // account exists in A only; (B, account) has no parent.
                db.prepare(
                  `INSERT INTO estate_obligations (session_id, obligation_id, account_id, category, provider_name, status)
                   VALUES (?, ?, ?, ?, 'P', ?)`,
                ).run(SESSION_B, orphanId, existingAccountInA, category, status);
                break;
              case 'account_missing_cif':
                db.prepare(
                  `INSERT INTO wallet_accounts (session_id, account_id, cif_id, phone, status, device_fingerprint)
                   VALUES (?, ?, ?, ?, 'ACTIVE', 'fp')`,
                ).run(SESSION_A, orphanId, orphanId, `ph-${orphanId}`);
                break;
              case 'merchant_missing_session':
                db.prepare('INSERT INTO merchants (session_id, merchant_id, business_name) VALUES (?, ?, ?)').run(
                  `no-such-session-${suffix}`,
                  orphanId,
                  'Ghost',
                );
                break;
              case 'txn3way_missing_merchant':
                db.prepare(
                  `INSERT INTO transactions_3way (session_id, txn_id, partner_ref_id, account_id, merchant_id, amount_vnd,
                     wallet_ledger_status, bank_switch_status, merchant_ack_status, created_at)
                   VALUES (?, ?, 'REF', ?, ?, 1000, 'S', 'S', 'S', '2026-01-01T00:00:00Z')`,
                ).run(SESSION_A, orphanId, existingAccountInA, orphanId);
                break;
            }
          };

          expect(insertOrphan).toThrow(/FOREIGN KEY constraint failed/);
        } finally {
          db.close();
        }
      }),
      { numRuns: 100 },
    );
  });
});
