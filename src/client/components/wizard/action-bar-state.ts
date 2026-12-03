import type { ResolvedWizardAction } from './wizard-registry';

/**
 * Pure model of the wizard's bottom action bar (no React, unit-tested in
 * `tests/client-wizard-action-bar.test.ts`).
 *
 * A step that registered an action through `useWizardAction` drives the bar ('custom'). A step that
 * registered nothing gets a default: `Tiếp tục` (next step) or, on the last step, `Hoàn tất & Về Trang chủ`
 * (leave the wizard). The default is blocked while the run is still loading or when there is no run.
 */

/** Whether the wizard has a loaded run to show. */
export type WizardRunState = 'ready' | 'loading' | 'none';

export type ActionBarKind = 'custom' | 'next' | 'finish';

export interface ActionBarInput {
  /** Action registered by the current step, or null. */
  action: ResolvedWizardAction | null;
  stepIndex: number;
  stepCount: number;
  runState: WizardRunState;
}

export interface ActionBarModel {
  kind: ActionBarKind;
  label: string;
  tone: 'primary' | 'danger';
  disabled: boolean;
  loading: boolean;
  /** Why the primary button is disabled (Vietnamese); undefined when enabled or no reason was given. */
  reason: string | undefined;
  /** The reason names a policy/server blocker (`ERR_*` code), so it is shown in the danger tone. */
  reasonIsBlocker: boolean;
  backDisabled: boolean;
  /** Back label from the step, if any (the bar shows `Quay lại` otherwise). */
  backLabel: string | undefined;
}

export const DEFAULT_NEXT_LABEL = 'Tiếp tục';
export const DEFAULT_FINISH_LABEL = 'Hoàn tất & Về Trang chủ';
export const REASON_LOADING = 'Đang tải ticket, vui lòng chờ trong giây lát.';
export const REASON_NO_RUN = 'Chưa có ticket cho quy trình này. Hãy chọn ticket hoặc nạp ticket mẫu ở Trang chủ.';

/** A machine error code (`ERR_LEGAL_NOTICE_UNDER_15D`, `ERR_POLICY_BLOCKED`...) marks a real blocker. */
export function isBlockerReason(reason: string | undefined): boolean {
  return reason !== undefined && /\bERR_[A-Z0-9_]+/.test(reason);
}

export function resolveActionBar({ action, stepIndex, stepCount, runState }: ActionBarInput): ActionBarModel {
  if (action) {
    return {
      kind: 'custom',
      label: action.label,
      tone: action.tone,
      disabled: action.disabled,
      loading: action.loading,
      reason: action.disabled ? action.disabledReason : undefined,
      reasonIsBlocker: action.disabled && isBlockerReason(action.disabledReason),
      // `hideBack` keeps the 2:8 grid: Back stays in place but is disabled.
      backDisabled: !action.canGoBack || action.hideBack,
      backLabel: action.backLabel,
    };
  }

  const isLast = stepIndex >= stepCount - 1;
  const reason = runState === 'loading' ? REASON_LOADING : runState === 'none' ? REASON_NO_RUN : undefined;
  return {
    kind: isLast ? 'finish' : 'next',
    label: isLast ? DEFAULT_FINISH_LABEL : DEFAULT_NEXT_LABEL,
    tone: 'primary',
    disabled: runState !== 'ready',
    loading: false,
    reason,
    reasonIsBlocker: false,
    backDisabled: false,
    backLabel: undefined,
  };
}
