import type Database from 'better-sqlite3';
import type { CustomerHandoff, Run } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { getHandoffByRun, listRunsByStatus, listSagaSteps } from '@server/db/repositories/workflow.repo';
import { resumeApprovedSaga } from './approval-service';
import {
  compensateSagaFromStep,
  completePlaybook1Phase2,
  finishRecoveredSaga,
  markStepSucceeded,
  planOutcome,
  sagaPlanOf,
  type SagaPlanId,
} from './saga-orchestrator';

export type RecoveryStrategy = 'FINISH' | 'COMPENSATE' | 'RESUME' | 'SKIPPED';

export interface RecoveredRun {
  sessionId: string;
  runId: string;
  strategy: RecoveryStrategy;
  ok: boolean;
}

function audit(db: Database.Database, run: Run, action: string, detail: Record<string, unknown>): void {
  appendAuditLog(db, {
    sessionId: run.session_id,
    runId: run.run_id,
    actorType: 'AGENT_2_SAGA',
    actorId: 'saga-recovery',
    action,
    detail,
  });
}

/**
 * EXECUTING_SAGA after a restart (crash, deploy, finalization error):
 * - every staff step SUCCEEDED → FINISH (record the plan's final status);
 * - a step FAILED or compensation started → COMPENSATE from the first step that did not succeed;
 * - otherwise the Saga stopped mid-way → RESUME it (idempotent adapter writes).
 * PB1 with its Handoff already created only missed the final status → FINISH.
 */
async function recoverExecutingRun(db: Database.Database, run: Run): Promise<RecoveryStrategy> {
  const steps = listSagaSteps(db, run.session_id, run.run_id);
  const planId: SagaPlanId | null = sagaPlanOf(steps);
  if (!planId) return 'SKIPPED';
  const outcome = planOutcome(planId);
  const staffSteps = steps.filter((s) => s.step_index <= outcome.lastStaffStep);

  if (planId === 'PB1_CONSOLIDATION' && getHandoffByRun(db, run.session_id, run.run_id)) {
    if (staffSteps.find((s) => s.step_index === 4)?.status !== 'SUCCEEDED') markStepSucceeded(db, run.session_id, run.run_id, 4);
    finishRecoveredSaga(db, run.session_id, run.run_id, planId);
    return 'FINISH';
  }
  if (staffSteps.length > 0 && staffSteps.every((s) => s.status === 'SUCCEEDED')) {
    finishRecoveredSaga(db, run.session_id, run.run_id, planId);
    return 'FINISH';
  }
  const failing = steps.some((s) => s.status === 'FAILED' || s.status === 'COMPENSATING' || s.status === 'COMPENSATED');
  if (failing && outcome.compensable) {
    const firstOpen = staffSteps.find((s) => s.status !== 'SUCCEEDED')?.step_index ?? 1;
    await compensateSagaFromStep(db, run.session_id, run.run_id, firstOpen, 'Saga interrupted before completion (startup recovery)');
    return 'COMPENSATE';
  }
  await resumeApprovedSaga(db, run.session_id, run, planId);
  return 'RESUME';
}

/**
 * PB1 WAITING_CUSTOMER whose Handoff is over: VERIFIED → finish the customer phase (Steps 5–7,
 * idempotent); EXPIRED / LOCKED_FRAUD / CANCELLED → the rollback did not finish, compensate now.
 */
async function recoverCustomerPhase(db: Database.Database, run: Run, handoff: CustomerHandoff): Promise<RecoveryStrategy> {
  if (handoff.status === 'PENDING') return 'SKIPPED';
  if (handoff.status === 'VERIFIED' && handoff.new_phone_input) {
    await completePlaybook1Phase2(db, run.session_id, run.run_id, {
      sourceAccountId: handoff.source_account_id,
      targetAccountId: handoff.target_account_id,
      newPhone: handoff.new_phone_input,
    });
    return 'RESUME';
  }
  await compensateSagaFromStep(db, run.session_id, run.run_id, 5, `Customer Handoff ${handoff.status} (startup recovery)`);
  return 'COMPENSATE';
}

/**
 * Runs once at startup, before the worker and the HTTP server: no request or task can race it.
 * Each run is handled on its own; a failure is logged and audited (SAGA_RECOVERY_FAILED) and the
 * run is left for the next start.
 */
export async function recoverInterruptedSagas(db: Database.Database): Promise<RecoveredRun[]> {
  const results: RecoveredRun[] = [];
  const handle = async (run: Run, recover: () => Promise<RecoveryStrategy>) => {
    try {
      const strategy = await recover();
      if (strategy !== 'SKIPPED') audit(db, run, 'SAGA_RECOVERED', { strategy, from_status: run.status });
      results.push({ sessionId: run.session_id, runId: run.run_id, strategy, ok: true });
    } catch (err) {
      console.error(`[Recovery] Run ${run.run_id} could not be recovered:`, err);
      audit(db, run, 'SAGA_RECOVERY_FAILED', {
        from_status: run.status,
        error_code: err instanceof Error && /^ERR_[A-Z0-9_]+$/.test(err.message) ? err.message : 'ERR_RECOVERY',
      });
      results.push({ sessionId: run.session_id, runId: run.run_id, strategy: 'SKIPPED', ok: false });
    }
  };

  for (const run of listRunsByStatus(db, 'EXECUTING_SAGA')) {
    await handle(run, () => recoverExecutingRun(db, run));
  }
  for (const run of listRunsByStatus(db, 'WAITING_CUSTOMER')) {
    const handoff = getHandoffByRun(db, run.session_id, run.run_id);
    if (handoff) await handle(run, () => recoverCustomerPhase(db, run, handoff));
  }

  const done = results.filter((r) => r.strategy !== 'SKIPPED' || !r.ok);
  if (done.length > 0) {
    console.warn(`[Recovery] ${done.map((r) => `${r.runId}:${r.ok ? r.strategy : 'FAILED'}`).join(', ')}`);
  }
  return results;
}
