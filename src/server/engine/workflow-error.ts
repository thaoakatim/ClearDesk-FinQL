import { can, PERMISSION_MATRIX, type PermissionAction } from '@shared/permissions';
import type { ActorRole } from '@shared/types';

/**
 * Expected business-rule failure of a workflow command (approve, escalate). The HTTP error
 * handler turns it into `{ error: { code, message, details } }` with `status`.
 */
export class WorkflowError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'WorkflowError';
  }
}

/** Throws the standard `403 ERR_ROLE_FORBIDDEN` (with the action name) when `role` may not do `action`. */
export function assertCan(role: ActorRole, action: PermissionAction): void {
  if (!can(role, action)) {
    throw new WorkflowError(403, 'ERR_ROLE_FORBIDDEN', PERMISSION_MATRIX[action].deniedReason, { action, role });
  }
}
