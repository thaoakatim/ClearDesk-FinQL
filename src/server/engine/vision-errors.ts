/**
 * Expected failure of an OCR route (POST /runs/:runId/vision and its confirm step). Same envelope as
 * WorkflowError, plus 413 for an oversized upload; vision.routes.ts turns it into
 * `{ error: { code, message, details } }` with `status`.
 */
export type VisionErrorStatus = 400 | 403 | 404 | 409 | 413;

export class VisionError extends Error {
  constructor(
    readonly status: VisionErrorStatus,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'VisionError';
  }
}
