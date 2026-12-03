import type { SagaStep, SagaStepStatus, WalletAccountStatus } from '@shared/types';
// Relative on purpose: this module is pure and is loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { isWalletStatus, type StatusTone } from '../../lib/copy/status-labels';

/**
 * Pure rules of "Tiến độ thực hiện" (`SagaProgressCard.tsx`): which steps count as done, whether the run has stopped,
 * which wallet state a step left behind. Unit-tested in tests/client-progress-activity.test.ts.
 */

export interface SagaProgress {
  total: number;
  /** Steps that finished and were not undone. */
  done: number;
  /** A step failed. */
  failed: boolean;
  /** A step is being undone right now. */
  undoing: boolean;
  /** A step is being undone or was undone. */
  undone: boolean;
  /**
   * The run has stopped: a step failed or was undone. A step that never started will not run any more, so the card shows
   * it as "Không thực hiện" and not as "Chờ đến lượt".
   */
  halted: boolean;
}

export function summarizeSagaProgress(steps: readonly SagaStep[]): SagaProgress {
  const failed = steps.some((s) => s.status === 'FAILED');
  const undoing = steps.some((s) => s.status === 'COMPENSATING');
  const undone = undoing || steps.some((s) => s.status === 'COMPENSATED');
  return {
    total: steps.length,
    done: steps.filter((s) => s.status === 'SUCCEEDED').length,
    failed,
    undoing,
    undone,
    halted: failed || undone,
  };
}

/** The chip at the top of the card: how far the steps got, or how the run stopped. */
export function progressChip(progress: SagaProgress): { label: string; tone: StatusTone } {
  if (progress.undoing) return { label: 'Đang hoàn lại', tone: 'warning' };
  if (progress.failed) return { label: progress.undone ? 'Đã dừng và hoàn lại' : 'Đã dừng do sự cố', tone: 'danger' };
  if (progress.undone) return { label: 'Đã hoàn lại', tone: 'warning' };
  return { label: `${progress.done}/${progress.total} bước xong`, tone: progress.done === progress.total ? 'success' : 'info' };
}

/** The status a step is drawn with: on a stopped run, a step that never started reads "Không thực hiện". */
export function displayedStepStatus(step: SagaStep, halted: boolean): SagaStepStatus {
  return halted && step.status === 'PENDING' ? 'SKIPPED' : step.status;
}

/** Steps in the order they run (the server sends them in that order, but the card does not rely on it). */
export function orderedSteps(steps: readonly SagaStep[]): SagaStep[] {
  return [...steps].sort((a, b) => a.step_index - b.step_index);
}

/**
 * Wallet state a finished step left behind: an explicit `accountStatus` in its result, or a scam freeze (`frozenIds`).
 * Only states the progress card explains (`isWalletStatus`) count.
 */
export function walletStatusOf(step: SagaStep): WalletAccountStatus | null {
  if (step.status !== 'SUCCEEDED' || !step.result_json) return null;
  const explicit = step.result_json.accountStatus;
  if (isWalletStatus(explicit)) return explicit;
  const frozen = step.result_json.frozenIds;
  if (Array.isArray(frozen) && frozen.length > 0) return 'FROZEN_OUTBOUND';
  return null;
}
