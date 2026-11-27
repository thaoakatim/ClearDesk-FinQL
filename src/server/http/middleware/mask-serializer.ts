import type Database from 'better-sqlite3';
import type { ActorRole, Task } from '@shared/types';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { applyRbacPiiMask } from '@server/finql/pii-masker';

export function serializeTaskForActor(
  db: Database.Database,
  task: Task,
  actorRole: ActorRole,
  actorId: string,
): Task {
  if (
    actorRole === 'RISK_OPS_TIER2' &&
    task.result_payload &&
    (task.sensitivity_level === 'PII_SENSITIVE' || task.sensitivity_level === 'HIGH_RISK_ATO')
  ) {
    appendAuditLog(db, {
      sessionId: task.session_id,
      runId: task.run_id,
      taskId: task.task_id,
      actorType: 'SERIALIZER_RBAC',
      actorId,
      action: 'PII_UNMASKED_VIEW',
      detail: {
        sensitivity_level: task.sensitivity_level,
        viewed_by_role: actorRole,
      },
    });
  }

  return {
    ...task,
    result_payload: task.result_payload
      ? applyRbacPiiMask(task.result_payload, actorRole)
      : null,
  };
}

export function maskGenericPayload<T>(payload: T, actorRole: ActorRole): T {
  return applyRbacPiiMask(payload, actorRole);
}
