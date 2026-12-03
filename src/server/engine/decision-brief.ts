import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { DecisionBrief, EstateAuditResult, HtkhEstateAdvisory, Task } from '@shared/types';
import { synthesizeDecisionBrief } from '@server/ai/copilot-agent';
import { aiDeadline } from '@server/ai/provider';
import { getRun, listTasks } from '@server/db/repositories/workflow.repo';
import { buildHtkhEstateAdvisory } from './policy-engine';
import { evaluateRunPolicy, latestEvidenceTask } from './run-context';

/**
 * H5: COPILOT_SYNTHESIS turns a run's playbook evidence (its latest FinQL result) into the ticket's
 * Decision Brief and, for PB4, the 3-block HTKH advisory. Results are stored; GET routes only read them.
 */

/** AI budget of one synthesis (brief + PB4 family draft); the task lease is 120s. */
export const SYNTHESIS_AI_BUDGET_MS = 60_000;

/** actor id recorded on the synthesis task and on its DECISION_BRIEF_READY audit row. */
export const SYNTHESIS_ACTOR_ID = 'agent-copilot-synthesis';

/** One synthesis per evidence task: UNIQUE(session_id, idempotency_key) on `tasks`. */
export function synthesisIdempotencyKey(evidenceTaskId: string): string {
  return `synth:${evidenceTaskId}`;
}

export interface RunDecisionSynthesis {
  evidenceTaskId: string;
  /** null when `evidenceTaskId` was no longer the run's latest evidence: nothing was synthesized. */
  decisionBrief: DecisionBrief | null;
  /** PB4 only. */
  estateAdvisory: HtkhEstateAdvisory | null;
}

function asEstateAudit(raw: Record<string, unknown>): EstateAuditResult | null {
  const ok =
    Array.isArray(raw.obligations) &&
    Array.isArray(raw.postDateTransactions) &&
    typeof raw.walletBalanceVnd === 'number' &&
    typeof raw.savingsBalanceVnd === 'number' &&
    typeof raw.effectiveDate === 'string';
  return ok ? (raw as unknown as EstateAuditResult) : null;
}

/**
 * Builds the brief (and the PB4 advisory) from the same policy view GET /runs/:id and the approve
 * route use. Reads only; the AI calls go through the Zero-PII-to-LLM path in copilot-agent and fall
 * back to deterministic text, so a model outage never fails the task.
 */
export async function synthesizeRunDecision(
  db: Database.Database,
  ref: { sessionId: string; runId: string; evidenceTaskId: string },
): Promise<RunDecisionSynthesis> {
  const skipped: RunDecisionSynthesis = { evidenceTaskId: ref.evidenceTaskId, decisionBrief: null, estateAdvisory: null };
  const run = getRun(db, ref.sessionId, ref.runId);
  if (!run) return skipped;

  const view = evaluateRunPolicy(run, listTasks(db, ref.sessionId, { runId: run.run_id }));
  const evidence = view.evidenceTask;
  // A newer FinQL result replaced this evidence before we started; its own synthesis writes the brief.
  if (!evidence?.result_payload || evidence.task_id !== ref.evidenceTaskId) return skipped;

  // Brief + PB4 family draft share one budget, well inside the 120s synthesis lease.
  const deadlineAt = aiDeadline(SYNTHESIS_AI_BUDGET_MS);
  const decisionBrief = await synthesizeDecisionBrief({
    playbook: run.playbook_type,
    rawFinqlResult: evidence.result_payload,
    policy: view.policy,
    citedTaskIds: view.estateEvidence ? [evidence.task_id, view.estateEvidence.taskId] : [evidence.task_id],
    ...(view.estatePhase ? { estatePhase: view.estatePhase } : {}),
    deadlineAt,
  });

  const audit = run.playbook_type === 'PLAYBOOK_4_ESTATE' ? asEstateAudit(evidence.result_payload) : null;
  const estateAdvisory = audit ? await buildHtkhEstateAdvisory(audit, { deadlineAt }) : null;
  return { evidenceTaskId: ref.evidenceTaskId, decisionBrief, estateAdvisory };
}

/** True while `evidenceTaskId` is still the run's latest playbook evidence. */
export function isLatestEvidence(db: Database.Database, sessionId: string, runId: string, evidenceTaskId: string): boolean {
  const run = getRun(db, sessionId, runId);
  if (!run) return false;
  return latestEvidenceTask(listTasks(db, sessionId, { runId }), run.playbook_type)?.task_id === evidenceTaskId;
}

/** `result_payload` of a finished synthesis task. A superseded synthesis keeps nothing to display. */
export function synthesisResultPayload(synthesis: RunDecisionSynthesis, current: boolean): Record<string, unknown> {
  if (!current || !synthesis.decisionBrief) return { evidenceTaskId: synthesis.evidenceTaskId, superseded: true };
  return {
    evidenceTaskId: synthesis.evidenceTaskId,
    superseded: false,
    decisionBrief: synthesis.decisionBrief,
    ...(synthesis.estateAdvisory ? { estateAdvisory: synthesis.estateAdvisory } : {}),
  };
}

const AiModeSchema = z.enum(['bedrock', 'gemini', 'fallback']);

const HtkhEstateAdvisorySchema = z.object({
  internalUrgentAlert: z.object({
    postMortemDrainingDetected: z.boolean(),
    autoDebitCountPending: z.number(),
    headline: z.string(),
  }),
  assetAndObligationTable: z.object({
    walletBalanceVnd: z.number(),
    savingsBalanceVnd: z.number(),
    obligationGroups: z.array(
      z.object({
        category: z.enum(['PARTNER_LOAN', 'AUTO_DEBIT_BANK', 'RECURRING_SUBSCRIPTION', 'PENDING_DISPUTE_FEE']),
        totalVnd: z.number(),
        itemCount: z.number(),
      }),
    ),
    projectedNetEstateVnd: z.number(),
  }),
  familyCondolenceDraft: z.object({
    greeting: z.string(),
    body: z.string(),
    nextSteps: z.array(z.string()),
    aiMode: AiModeSchema,
  }),
});

/**
 * PB4 HTKH advisory stored by the run's latest SUCCEEDED COPILOT_SYNTHESIS task.
 * GET /runs/:id only reads stored results; it never calls a model.
 */
export function latestEstateAdvisory(tasks: readonly Task[]): HtkhEstateAdvisory | null {
  for (let i = tasks.length - 1; i >= 0; i--) {
    const t = tasks[i];
    if (t.task_type !== 'COPILOT_SYNTHESIS' || t.status !== 'SUCCEEDED') continue;
    const parsed = HtkhEstateAdvisorySchema.safeParse(t.result_payload?.estateAdvisory);
    if (parsed.success) return parsed.data;
  }
  return null;
}
