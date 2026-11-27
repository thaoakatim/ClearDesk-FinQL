import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { PlaybookType, SagaStep } from '@shared/types';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { listSagaSteps } from '@server/db/repositories/workflow.repo';
import { sseHub } from './sse-hub';

export interface SagaPlanStepDef {
  stepIndex: number;
  actionName: string;
  compensateAction: string | null;
}

export function buildSagaPlan(playbook: PlaybookType): SagaPlanStepDef[] {
  switch (playbook) {
    case 'PLAYBOOK_1_CONSOLIDATION':
      return [
        { stepIndex: 1, actionName: 'LOCK_ACCOUNT_A', compensateAction: 'UNLOCK_ACCOUNT_A' },
        { stepIndex: 2, actionName: 'INTERNAL_LEDGER_TRANSFER', compensateAction: 'REVERSE_INTERNAL_TRANSFER' },
        { stepIndex: 3, actionName: 'REVOKE_BANK_TOKENS', compensateAction: 'FLAG_RELINK_NOTICE' },
        { stepIndex: 4, actionName: 'STAGE_HANDOFF_PENDING_PHONE', compensateAction: 'REVERT_STAGE_AND_TOKEN' },
        { stepIndex: 5, actionName: 'BIND_NEW_PHONE_ACTIVE', compensateAction: null },
        { stepIndex: 6, actionName: 'SOFT_CLOSE_ACCOUNT_A', compensateAction: null },
        { stepIndex: 7, actionName: 'AUDIT_AND_CLOSE_TICKET', compensateAction: null },
      ];
    case 'PLAYBOOK_2_RECONCILE':
      return [{ stepIndex: 1, actionName: 'EXECUTE_RECONCILE_DECISION', compensateAction: null }];
    case 'PLAYBOOK_3_SCAM_FREEZE':
      return [{ stepIndex: 1, actionName: 'EMERGENCY_FREEZE_OUTBOUND', compensateAction: null }];
    case 'PLAYBOOK_4_KYB':
      return [{ stepIndex: 1, actionName: 'PROVISION_MERCHANT_DEVICES', compensateAction: null }];
  }
}

export function initializeSagaSteps(
  db: Database.Database,
  sessionId: string,
  runId: string,
  playbook: PlaybookType,
): SagaStep[] {
  const defs = buildSagaPlan(playbook);
  const insert = db.prepare(
    `INSERT INTO saga_steps (
       step_id, session_id, run_id, step_index, action_name, compensate_action, status, idempotency_key
     ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
  );

  for (const def of defs) {
    insert.run(
      `STP-${crypto.randomUUID().slice(0, 8)}`,
      sessionId,
      runId,
      def.stepIndex,
      def.actionName,
      def.compensateAction,
      `saga:${runId}:step:${def.stepIndex}`,
    );
  }

  return listSagaSteps(db, sessionId, runId);
}

export async function compensateSagaFromStep(
  db: Database.Database,
  sessionId: string,
  runId: string,
  failedStepIndex: number,
  reason: string,
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = listSagaSteps(db, sessionId, runId);
  const succeededBefore = steps
    .filter((s) => s.step_index < failedStepIndex && s.status === 'SUCCEEDED' && s.compensate_action)
    .sort((a, b) => b.step_index - a.step_index);

  for (const step of succeededBefore) {
    db.prepare("UPDATE saga_steps SET status = 'COMPENSATING' WHERE step_id = ?").run(step.step_id);

    if (step.action_name === 'INTERNAL_LEDGER_TRANSFER' && step.result_json?.ledgerEntryId) {
      await adapter.reverseInternalTransfer(
        String(step.result_json.ledgerEntryId),
        `comp:${runId}:step:${step.step_index}`,
      );
    } else if (step.action_name === 'LOCK_ACCOUNT_A' && step.result_json?.sourceAccountId) {
      await adapter.unlockAccount(
        String(step.result_json.sourceAccountId),
        `comp:${runId}:step:${step.step_index}`,
      );
    } else if (step.action_name === 'STAGE_HANDOFF_PENDING_PHONE' && step.result_json?.targetAccountId) {
      await adapter.unlockAccount(
        String(step.result_json.targetAccountId),
        `comp:${runId}:step:${step.step_index}`,
      );
    }

    const doneAt = new Date().toISOString();
    db.prepare("UPDATE saga_steps SET status = 'COMPENSATED', completed_at = ? WHERE step_id = ?").run(
      doneAt,
      step.step_id,
    );

    const updated = listSagaSteps(db, sessionId, runId).find((s) => s.step_id === step.step_id);
    if (updated) {
      sseHub.publish(sessionId, runId, { type: 'saga.step', payload: updated });
    }
  }

  db.prepare("UPDATE runs SET status = 'ROLLED_BACK', updated_at = ? WHERE session_id = ? AND run_id = ?").run(
    new Date().toISOString(),
    sessionId,
    runId,
  );

  const audit = appendAuditLog(db, {
    sessionId,
    runId,
    actorType: 'AGENT_2_SAGA',
    actorId: 'saga-orchestrator',
    action: 'SAGA_ROLLED_BACK',
    detail: { reason, compensatedSteps: succeededBefore.map((s) => s.action_name) },
  });
  sseHub.publish(sessionId, runId, { type: 'audit.appended', payload: audit });
}

export async function runPlaybook1Phase1(
  db: Database.Database,
  sessionId: string,
  runId: string,
  params: {
    masterCifId: string;
    sourceAccountId: string;
    targetAccountId: string;
    amountVnd: number;
    simulateFaultAtStep?: number;
  },
): Promise<{ demoHandoffToken?: string }> {
  const adapter = createFintechAdapter(db, sessionId);
  const steps = listSagaSteps(db, sessionId, runId);

  const updateStep = (
    stepIndex: number,
    status: SagaStep['status'],
    result?: Record<string, unknown>,
    errorCode?: string,
  ) => {
    const now = new Date().toISOString();
    const step = steps.find((s) => s.step_index === stepIndex);
    if (!step) return;
    db.prepare(
      `UPDATE saga_steps
       SET status = ?, result_json = COALESCE(?, result_json), error_code = ?,
           started_at = COALESCE(started_at, ?), completed_at = ?
       WHERE step_id = ?`,
    ).run(
      status,
      result ? JSON.stringify(result) : null,
      errorCode ?? null,
      now,
      status === 'SUCCEEDED' || status === 'FAILED' ? now : null,
      step.step_id,
    );
    const refreshed = listSagaSteps(db, sessionId, runId).find((s) => s.step_id === step.step_id);
    if (refreshed) {
      sseHub.publish(sessionId, runId, { type: 'saga.step', payload: refreshed });
    }
  };

  try {
    // Sequential Step-Chaining: Step 1 -> Step 2 -> Step 3 -> Step 4
    updateStep(1, 'RUNNING');
    await adapter.lockAccountForMigration(params.sourceAccountId, `pb1:${runId}:step1`);
    updateStep(1, 'SUCCEEDED', { sourceAccountId: params.sourceAccountId });

    updateStep(2, 'RUNNING');
    const transfer = await adapter.executeInternalTransfer(
      params.sourceAccountId,
      params.targetAccountId,
      params.amountVnd,
      `pb1:${runId}:step2`,
    );
    updateStep(2, 'SUCCEEDED', {
      ledgerEntryId: transfer.ledgerEntryId,
      amountVnd: params.amountVnd,
    });

    updateStep(3, 'RUNNING');
    if (params.simulateFaultAtStep === 3) {
      updateStep(3, 'FAILED', undefined, 'ERR_BANK_TOKEN_REVOKE_TIMEOUT');
      await compensateSagaFromStep(db, sessionId, runId, 3, 'Simulated fault at Step 3');
      return {};
    }
    const revoked = await adapter.revokeBankTokens(params.sourceAccountId, `pb1:${runId}:step3`);
    updateStep(3, 'SUCCEEDED', { revokedCount: revoked.revokedCount });

    updateStep(4, 'RUNNING');
    await adapter.stageAccountPendingPhone(params.targetAccountId, `pb1:${runId}:step4`);
    const plainToken = crypto.randomBytes(16).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    db.prepare(
      `INSERT INTO customer_handoffs (
         handoff_id, session_id, token_hash, demo_handoff_token, run_id,
         master_cif_id, target_account_id, source_account_id, status, expires_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
    ).run(
      `HND-${crypto.randomUUID().slice(0, 8)}`,
      sessionId,
      tokenHash,
      plainToken,
      runId,
      params.masterCifId,
      params.targetAccountId,
      params.sourceAccountId,
      expiresAt,
    );

    updateStep(4, 'SUCCEEDED', {
      targetAccountId: params.targetAccountId,
      demo_handoff_token: plainToken,
    });

    db.prepare("UPDATE runs SET status = 'WAITING_CUSTOMER', updated_at = ? WHERE session_id = ? AND run_id = ?").run(
      new Date().toISOString(),
      sessionId,
      runId,
    );
    return { demoHandoffToken: plainToken };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SAGA_STEP_ERROR';
    await compensateSagaFromStep(db, sessionId, runId, 4, message);
    return {};
  }
}

export async function completePlaybook1Phase2(
  db: Database.Database,
  sessionId: string,
  runId: string,
  params: { sourceAccountId: string; targetAccountId: string; newPhone: string },
): Promise<void> {
  const adapter = createFintechAdapter(db, sessionId);
  const now = new Date().toISOString();

  await adapter.bindNewPhoneAndActivate(params.targetAccountId, params.newPhone, `pb1:${runId}:step5`);
  db.prepare(
    "UPDATE saga_steps SET status = 'SUCCEEDED', completed_at = ? WHERE session_id = ? AND run_id = ? AND step_index = 5",
  ).run(now, sessionId, runId);

  await adapter.softCloseConsolidatedAccount(
    params.sourceAccountId,
    params.targetAccountId,
    `pb1:${runId}:step6`,
  );
  db.prepare(
    "UPDATE saga_steps SET status = 'SUCCEEDED', completed_at = ? WHERE session_id = ? AND run_id = ? AND step_index = 6",
  ).run(now, sessionId, runId);

  const audit = appendAuditLog(db, {
    sessionId,
    runId,
    actorType: 'AGENT_2_SAGA',
    actorId: 'saga-orchestrator',
    action: 'CONSOLIDATION_COMPLETED',
    detail: { sourceAccountId: params.sourceAccountId, targetAccountId: params.targetAccountId },
  });

  db.prepare(
    "UPDATE saga_steps SET status = 'SUCCEEDED', completed_at = ? WHERE session_id = ? AND run_id = ? AND step_index = 7",
  ).run(now, sessionId, runId);
  db.prepare("UPDATE runs SET status = 'COMPLETED', updated_at = ? WHERE session_id = ? AND run_id = ?").run(
    now,
    sessionId,
    runId,
  );
  db.prepare(
    "UPDATE tickets SET status = 'RESOLVED' WHERE session_id = ? AND ticket_id = (SELECT ticket_id FROM runs WHERE run_id = ?)",
  ).run(sessionId, runId);

  sseHub.publish(sessionId, runId, { type: 'audit.appended', payload: audit });
}
