import type { AiMode } from '@shared/types';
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

/* ------------------------------------------------------------------ the result area below the editor */

/** Where the explanation of a result stands. `done` carries the text; `failed` carries why it could not be written. */
export type ExplainState =
  | { phase: 'idle' }
  | { phase: 'explaining' }
  | { phase: 'done'; answer: string; aiMode: AiMode }
  | { phase: 'failed'; code: string; message: string };

/** `ran`: the command made a task that has no result to explain yet (still queued), so only the status shows. */
export type ConsoleStage = 'idle' | 'running' | 'refused' | 'ran' | 'explaining' | 'explained' | 'explain-failed';

export interface ConsolePanelView {
  stage: ConsoleStage;
  /** First line of the card (the command ran, or why it was refused). Null while idle or running. */
  status: ConsoleResultView | null;
  /** The text under the status, once Nova Lite (or the fixed sentence) wrote it. */
  explanation: { answer: string; aiMode: AiMode } | null;
  /** Why the explanation could not be written, with what to do. Only for `explain-failed`. */
  problem: { title: string; nextStep: string | null; reference: string | null } | null;
  /** The button "Giải thích lại" is offered. */
  canRetryExplain: boolean;
  /** The button "Xem trong Tasks & Audit log" is offered: the command ran and made a task. */
  canOpenTrace: boolean;
}

/** A command that ran to the end has a result to explain. A refused one, or one still queued, does not. */
export function shouldExplain(outcome: ConsoleOutcomeInput | null): outcome is { ok: true; taskId: string; status: 'SUCCEEDED' } {
  return outcome !== null && outcome.ok && outcome.taskId !== null && outcome.status === 'SUCCEEDED';
}

/** What the result area shows. Pure: the tab only draws it. */
export function describeConsolePanel(input: {
  running: boolean;
  outcome: ConsoleOutcomeInput | null;
  explain: ExplainState;
}): ConsolePanelView {
  const base: ConsolePanelView = {
    stage: 'idle',
    status: null,
    explanation: null,
    problem: null,
    canRetryExplain: false,
    canOpenTrace: false,
  };
  if (input.running) return { ...base, stage: 'running' };
  if (input.outcome === null) return base;

  const status = describeConsoleOutcome(input.outcome);
  if (!input.outcome.ok) return { ...base, stage: 'refused', status };

  const canOpenTrace = input.outcome.taskId !== null;
  if (!shouldExplain(input.outcome)) return { ...base, stage: 'ran', status, canOpenTrace };

  switch (input.explain.phase) {
    case 'explaining':
      return { ...base, stage: 'explaining', status, canOpenTrace };
    case 'done':
      return {
        ...base,
        stage: 'explained',
        status,
        explanation: { answer: input.explain.answer, aiMode: input.explain.aiMode },
        canOpenTrace,
      };
    case 'failed': {
      const failure = describeConsoleOutcome({ ok: false, code: input.explain.code, message: input.explain.message });
      return {
        ...base,
        stage: 'explain-failed',
        status,
        problem: { title: failure.title, nextStep: failure.nextStep, reference: failure.reference },
        canRetryExplain: true,
        canOpenTrace,
      };
    }
    case 'idle':
      return { ...base, stage: 'explaining', status, canOpenTrace };
  }
}
