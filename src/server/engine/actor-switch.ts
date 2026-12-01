import type Database from 'better-sqlite3';
import type { StaffRole } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { getRun } from '@server/db/repositories/workflow.repo';
import { publishAudit } from './run-events';

/** Persona switches on one run within this window become one ROLE_SWITCHED row (H14-e). */
export const ACTOR_SWITCH_COALESCE_MS = 5_000;

export interface SwitchActor {
  personaId: string;
  role: StaffRole;
}

interface PendingSwitch {
  db: Database.Database;
  sessionId: string;
  runId: string;
  /** Persona that held the screen when the first switch of the window happened. */
  from: SwitchActor;
  /** Latest target persona. */
  to: SwitchActor;
  switchCount: number;
  timer: NodeJS.Timeout;
}

const pending = new Map<string, PendingSwitch>();

function keyOf(sessionId: string, runId: string): string {
  return `${sessionId}|${runId}`;
}

function writeSwitch(entry: PendingSwitch): void {
  // A to-and-fro inside the window (A → B → A) changed nothing: no row.
  if (entry.from.personaId === entry.to.personaId) return;
  // The session may have been reset while the switch was pending.
  if (!getRun(entry.db, entry.sessionId, entry.runId)) return;
  const audit = appendAuditLog(entry.db, {
    sessionId: entry.sessionId,
    runId: entry.runId,
    actorType: 'HUMAN_STAFF',
    actorId: entry.from.personaId,
    action: 'ROLE_SWITCHED',
    detail: {
      from_persona_id: entry.from.personaId,
      from_role: entry.from.role,
      to_persona_id: entry.to.personaId,
      to_role: entry.to.role,
      switch_count: entry.switchCount,
      window_seconds: ACTOR_SWITCH_COALESCE_MS / 1000,
    },
  });
  publishAudit(entry.sessionId, entry.runId, audit);
}

function flushKey(key: string): void {
  const entry = pending.get(key);
  if (!entry) return;
  pending.delete(key);
  clearTimeout(entry.timer);
  try {
    writeSwitch(entry);
  } catch (err) {
    console.error(`[ActorSwitch] Could not write ROLE_SWITCHED for run ${entry.runId}:`, err);
  }
}

/**
 * Records a persona switch on an open run. The first switch opens a 5-second window; later switches
 * in the window only move the target. When the window closes, one row records first `from` → last `to`.
 */
export function recordActorSwitch(
  db: Database.Database,
  input: { sessionId: string; runId: string; from: SwitchActor; to: SwitchActor },
  windowMs: number = ACTOR_SWITCH_COALESCE_MS,
): { coalesced: boolean } {
  const key = keyOf(input.sessionId, input.runId);
  const existing = pending.get(key);
  if (existing) {
    existing.to = input.to;
    existing.switchCount += 1;
    return { coalesced: true };
  }
  const timer = setTimeout(() => flushKey(key), windowMs);
  timer.unref();
  pending.set(key, { db, ...input, switchCount: 1, timer });
  return { coalesced: false };
}

/** Writes every pending switch now (graceful shutdown, tests). Returns how many windows were closed. */
export function flushPendingActorSwitches(): number {
  const keys = [...pending.keys()];
  for (const key of keys) flushKey(key);
  return keys.length;
}
