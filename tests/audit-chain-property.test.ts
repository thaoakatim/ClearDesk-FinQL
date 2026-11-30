import type Database from 'better-sqlite3';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AuditLog } from '@shared/types';
import { createTestDb } from '@server/db/client';
import { appendAuditLog, GENESIS_HASH, verifyAuditChain } from '@server/db/repositories/audit.repo';
import { ensureSession } from '@server/db/repositories/session.repo';

const SESSION_POOL = ['judge-A', 'judge-B', 'judge-C'] as const;

const ACTOR_TYPES: ReadonlyArray<AuditLog['actor_type']> = [
  'AGENT_1',
  'WORKER_FINQL',
  'HUMAN_STAFF',
  'AGENT_2_SAGA',
  'CUSTOMER_HANDOFF',
  'TTL_REAPER',
  'SERIALIZER_RBAC',
];

const noopSeed = (_db: Database.Database, _sid: string): void => {
  void _db;
  void _sid;
};

const auditEntryArb = (sessionCount: number) =>
  fc.record({
    sessionIndex: fc.integer({ min: 0, max: sessionCount - 1 }),
    runId: fc.constantFrom('RUN-1', 'RUN-2', 'RUN-3'),
    actorType: fc.constantFrom(...ACTOR_TYPES),
    action: fc.constantFrom(
      'FINQL_OK',
      'VISION_OK',
      'ESTATE_INTAKE',
      'SOC_INSIDER_THREAT_ALERT',
      'POST_MORTEM_DRAINING_ALERT',
    ),
    detail: fc.dictionary(fc.string({ maxLength: 8 }), fc.oneof(fc.string({ maxLength: 16 }), fc.integer())),
  });

const scenarioArb = fc
  .integer({ min: 1, max: 3 })
  .chain((sessionCount) =>
    fc.record({
      sessionCount: fc.constant(sessionCount),
      entries: fc.array(auditEntryArb(sessionCount), { minLength: 1, maxLength: 30 }),
    }),
  );

interface ChainRow {
  prev_hash: string;
  entry_hash: string;
}

function readChain(db: Database.Database, sessionId: string): ChainRow[] {
  return db
    .prepare('SELECT prev_hash, entry_hash FROM audit_logs WHERE session_id = ? ORDER BY rowid ASC')
    .all(sessionId) as ChainRow[];
}

describe('Feature: b1-shared-contract-sqlite, Property 3: Per-session audit hash-chain is linear under concurrent appends', () => {
  /** **Validates: Requirements 2.6, 3.3** */
  it('keeps each session chain linear, fork-free and verifiable; tampering is detected', () => {
    fc.assert(
      fc.property(scenarioArb, ({ sessionCount, entries }) => {
        const db = createTestDb();
        try {
          const sessions = SESSION_POOL.slice(0, sessionCount);
          for (const sid of sessions) ensureSession(db, sid, noopSeed);

          // Interleave appends across sessions in generated order.
          const expectedCounts = new Map<string, number>(sessions.map((s) => [s, 0]));
          for (const e of entries) {
            const sessionId = sessions[e.sessionIndex];
            appendAuditLog(db, {
              sessionId,
              runId: e.runId,
              actorType: e.actorType,
              actorId: 'prop-actor',
              action: e.action,
              detail: e.detail,
            });
            expectedCounts.set(sessionId, (expectedCounts.get(sessionId) ?? 0) + 1);
          }

          for (const sid of sessions) {
            const chain = readChain(db, sid);
            const n = expectedCounts.get(sid) ?? 0;
            expect(chain).toHaveLength(n);

            if (n > 0) expect(chain[0].prev_hash).toBe(GENESIS_HASH);
            for (let i = 1; i < chain.length; i++) {
              expect(chain[i].prev_hash).toBe(chain[i - 1].entry_hash);
            }
            const prevHashes = chain.map((r) => r.prev_hash);
            expect(new Set(prevHashes).size).toBe(prevHashes.length);

            expect(verifyAuditChain(db, sid)).toEqual({ valid: true, count: n });
          }

          // Tamper one row's entry_hash in a session that has entries.
          const target = sessions.find((s) => (expectedCounts.get(s) ?? 0) > 0);
          if (target === undefined) throw new Error('generator produced no entries');
          const victim = db
            .prepare('SELECT rowid AS rid FROM audit_logs WHERE session_id = ? ORDER BY rowid ASC LIMIT 1')
            .get(target) as { rid: number };
          db.prepare('UPDATE audit_logs SET entry_hash = ? WHERE rowid = ?').run('f'.repeat(64), victim.rid);

          const tampered = verifyAuditChain(db, target);
          expect(tampered.valid).toBe(false);
          expect(tampered.count).toBe(expectedCounts.get(target));

          // Other sessions' chains stay valid.
          for (const sid of sessions) {
            if (sid === target) continue;
            expect(verifyAuditChain(db, sid).valid).toBe(true);
          }
        } finally {
          db.close();
        }
      }),
      { numRuns: 100 },
    );
  });
});
