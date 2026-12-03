// Relative on purpose: tests load this module under tsconfig.server.json, which has no `@client/*` path.
import { explainErrorCode, isKnownErrorCode } from '../../lib/copy/error-explainer';
import { taskStatusInfo } from '../../lib/copy/status-labels';

/**
 * What the FinQL Console shows after a command ran, in plain Vietnamese. Pure: no React, no DOM.
 *
 * The input is the outcome the workspace context returns (`FinqlConsoleOutcome`): either the task ran, or the server
 * refused it with an `ERR_*` code. A refusal is explained with `explainErrorCode` (what went wrong, what to do) and the
 * code itself stays next to the text in small type so a person can quote it when they report a problem.
 */

export type ConsoleOutcomeInput =
  | { ok: true; taskId: string | null; status: string | null }
  | { ok: false; code: string; message: string };

export interface ConsoleResultView {
  tone: 'success' | 'danger';
  /** Bold first line. */
  title: string;
  /** One sentence under the title. Empty when there is nothing to add. */
  detail: string;
  /** What the staff member should do next. Failures only. */
  nextStep: string | null;
  /** Small monospaced text: the error code of a refusal, or the task id of a command that ran. */
  reference: string | null;
}

export function describeConsoleOutcome(outcome: ConsoleOutcomeInput): ConsoleResultView {
  if (outcome.ok) {
    const status = outcome.status === null ? null : taskStatusInfo(outcome.status).label;
    return {
      tone: 'success',
      title: 'Lệnh đã chạy xong',
      detail: `${status ? `Trạng thái: ${status}. ` : ''}Kết quả được ghi lại trong Tasks & Audit log của ticket.`,
      nextStep: null,
      reference: outcome.taskId,
    };
  }

  const explanation = explainErrorCode(outcome.code);
  const message = outcome.message.trim();
  // A code the explainer does not know keeps the server's own sentence, which `describeApiError` already wrote in Vietnamese
  // for the connection and rate-limit cases.
  const known = isKnownErrorCode(outcome.code);
  return {
    tone: 'danger',
    title: known || message === '' ? explanation.cause : message,
    detail: '',
    nextStep: explanation.nextStep,
    reference: outcome.code,
  };
}
