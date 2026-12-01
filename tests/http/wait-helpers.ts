import type { DecisionBrief, Task } from '@shared/types';
import { getTicket, listTasks } from '@server/db/repositories/workflow.repo';
import { db } from './helpers';

/** Polls `read` until it returns a value (not null/undefined) or the timeout passes. */
export async function waitFor<T>(read: () => T | null | undefined, timeoutMs = 2_000, intervalMs = 20): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== null && value !== undefined) return value;
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** The ticket's Decision Brief once it exists and matches `accept` (e.g. a given evidence task). */
export function waitForDecisionBrief(
  sessionId: string,
  ticketId: string,
  accept: (brief: DecisionBrief) => boolean = () => true,
  timeoutMs = 2_000,
): Promise<DecisionBrief | null> {
  return waitFor(() => {
    const brief = getTicket(db(), sessionId, ticketId)?.decision_brief_json ?? null;
    return brief && accept(brief) ? brief : null;
  }, timeoutMs);
}

/** COPILOT_SYNTHESIS tasks of a run, oldest first. */
export function synthesisTasks(sessionId: string, runId: string): Task[] {
  return listTasks(db(), sessionId, { runId }).filter((t) => t.task_type === 'COPILOT_SYNTHESIS');
}

/** Waits until every synthesis task of the run reached a terminal status. */
export function waitForSynthesisDone(sessionId: string, runId: string, timeoutMs = 2_000): Promise<Task[] | null> {
  return waitFor(() => {
    const tasks = synthesisTasks(sessionId, runId);
    const done = tasks.length > 0 && tasks.every((t) => ['SUCCEEDED', 'FAILED_VALIDATION', 'DEAD_LETTERED'].includes(t.status));
    return done ? tasks : null;
  }, timeoutMs);
}
