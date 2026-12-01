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
