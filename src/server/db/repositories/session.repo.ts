import type Database from 'better-sqlite3';

/** Thrown when a NEW demo session would exceed the active-session cap (existing sessions keep working). */
export class SessionCapacityError extends Error {
  readonly code = 'ERR_CAPACITY' as const;

  constructor(readonly maxSessions: number) {
    super(`ERR_CAPACITY: ${maxSessions} active demo sessions reached.`);
    this.name = 'SessionCapacityError';
  }
}

export function ensureSession(
  db: Database.Database,
  sessionId: string,
  seedFn: (database: Database.Database, sid: string) => void,
  options: { maxSessions?: number } = {},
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

    if (options.maxSessions !== undefined) {
      const { active } = db.prepare('SELECT COUNT(*) AS active FROM demo_sessions').get() as { active: number };
      if (active >= options.maxSessions) throw new SessionCapacityError(options.maxSessions);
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
