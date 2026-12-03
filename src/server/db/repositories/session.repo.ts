import type Database from 'better-sqlite3';

/** Thrown when a NEW demo session would exceed the active-session cap (existing sessions keep working). */
export class SessionCapacityError extends Error {
  readonly code = 'ERR_CAPACITY' as const;

  constructor(readonly maxSessions: number) {
    super(`ERR_CAPACITY: ${maxSessions} active demo sessions reached.`);
    this.name = 'SessionCapacityError';
  }
}

/** Thrown when one client creates too many NEW demo sessions in the rate-limit window. */
export class SessionCreationRateError extends Error {
  readonly code = 'ERR_RATE_LIMIT_NEW_SESSION' as const;

  constructor() {
    super('ERR_RATE_LIMIT_NEW_SESSION: too many new demo sessions from this client.');
    this.name = 'SessionCreationRateError';
  }
}

export interface EnsureSessionOptions {
  maxSessions?: number;
  /**
   * At the cap, the least recently active session idle for at least this long is deleted to make
   * room (its data is synthetic). Without it, or when every session is busier, the cap refuses.
   */
  evictIdleMs?: number;
  /** Asked only when the session is NEW (e.g. the per-IP creation limit); false refuses it. */
  allowCreate?: () => boolean;
}

export function ensureSession(
  db: Database.Database,
  sessionId: string,
  seedFn: (database: Database.Database, sid: string) => void,
  options: EnsureSessionOptions = {},
): void {
  const tx = db.transaction((sid: string) => {
    const existing = db
      .prepare('SELECT session_id FROM demo_sessions WHERE session_id = ?')
      .get(sid) as { session_id: string } | undefined;

    const now = new Date().toISOString();
    if (existing) {
      db.prepare('UPDATE demo_sessions SET last_active_at = ? WHERE session_id = ?').run(now, sid);
      return;
    }

    if (options.allowCreate && !options.allowCreate()) throw new SessionCreationRateError();

    if (options.maxSessions !== undefined) {
      const { active } = db.prepare('SELECT COUNT(*) AS active FROM demo_sessions').get() as { active: number };
      if (active >= options.maxSessions) {
        const idleBefore =
          options.evictIdleMs !== undefined ? new Date(Date.now() - options.evictIdleMs).toISOString() : null;
        const victim = idleBefore
          ? (db
              .prepare(
                'SELECT session_id FROM demo_sessions WHERE last_active_at < ? ORDER BY last_active_at ASC, rowid ASC LIMIT 1',
              )
              .get(idleBefore) as { session_id: string } | undefined)
          : undefined;
        if (!victim) throw new SessionCapacityError(options.maxSessions);
        // ON DELETE CASCADE removes the whole Sandbox of the evicted session.
        db.prepare('DELETE FROM demo_sessions WHERE session_id = ?').run(victim.session_id);
        console.warn(`[Session] Cap ${options.maxSessions} reached: evicted idle session ${victim.session_id.slice(0, 13)}…`);
      }
    }

    db.prepare(
      'INSERT INTO demo_sessions (session_id, created_at, last_active_at) VALUES (?, ?, ?)',
    ).run(sid, now, now);

    seedFn(db, sid);
  });

  tx.immediate(sessionId);
}

export function resetSession(
  db: Database.Database,
  sessionId: string,
  seedFn: (database: Database.Database, sid: string) => void,
): void {
  const tx = db.transaction((sid: string) => {
    db.prepare('DELETE FROM demo_sessions WHERE session_id = ?').run(sid);
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO demo_sessions (session_id, created_at, last_active_at) VALUES (?, ?, ?)',
    ).run(sid, now, now);
    seedFn(db, sid);
  });

  tx.immediate(sessionId);
}

export function purgeExpiredSessions(db: Database.Database, ttlHours = 24): number {
  const cutoff = new Date(Date.now() - ttlHours * 60 * 60 * 1000).toISOString();
  const result = db.prepare('DELETE FROM demo_sessions WHERE last_active_at < ?').run(cutoff);
  return result.changes;
}
