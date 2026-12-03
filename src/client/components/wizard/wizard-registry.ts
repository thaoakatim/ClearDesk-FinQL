/**
 * Pure state behind the wizard controls (no React, no DOM, unit-tested in
 * `tests/client-wizard-controls.test.ts`).
 *
 * - `GuardRegistry`: every step/panel that holds unsaved work registers a flag under its own token;
 *   the exit guard exposed to navigation is the OR of all flags.
 * - `ActionRegistry`: every step registers the primary action of the bottom action bar under its own
 *   token and its step key; the bar shows the latest registration of the CURRENT step.
 *
 * Both are tiny external stores (`subscribe` + `getVersion`) so React reads them through
 * `useSyncExternalStore`, and writers never re-render because of their own writes.
 */

export interface WizardActionConfig {
  /** Primary button label (Vietnamese), e.g. `Ký duyệt & Chạy Saga`. */
  label: string;
  onClick: () => void | Promise<void>;
  disabled?: boolean;
  /** Why the primary button is disabled; shown by the bar. Ignored when not disabled. */
  disabledReason?: string;
  /** An async step action is in flight: the bar shows a spinner and blocks clicks. */
  loading?: boolean;
  /** `danger` renders the primary button in `#D92D20` (PB3 freeze). Default `primary`. */
  tone?: 'primary' | 'danger';
  /** Set false to disable only the Back button (e.g. while a Saga runs). Default true. */
  canGoBack?: boolean;
  /** Hides the Back button (the primary button then spans the full bar). Default false. */
  hideBack?: boolean;
  /** Back button label. Default decided by the bar. */
  backLabel?: string;
}

/** `WizardActionConfig` with every default applied. */
export interface ResolvedWizardAction {
  label: string;
  onClick: () => void | Promise<void>;
  disabled: boolean;
  disabledReason: string | undefined;
  loading: boolean;
  tone: 'primary' | 'danger';
  canGoBack: boolean;
  hideBack: boolean;
  backLabel: string | undefined;
}

export function resolveWizardAction(config: WizardActionConfig): ResolvedWizardAction {
  const disabled = config.disabled === true;
  return {
    label: config.label,
    onClick: config.onClick,
    disabled,
    disabledReason: disabled ? config.disabledReason : undefined,
    loading: config.loading === true,
    tone: config.tone ?? 'primary',
    canGoBack: config.canGoBack !== false,
    hideBack: config.hideBack === true,
    backLabel: config.backLabel,
  };
}

/** True when the primary button must ignore clicks (disabled or loading). */
export function isWizardActionBlocked(action: ResolvedWizardAction): boolean {
  return action.disabled || action.loading;
}

/** Key identifying the visible step; actions registered under another key are ignored. */
export function makeStepKey(playbook: string | null, runId: string | null, stepIndex: number): string {
  if (!playbook) return 'none';
  return `${playbook}|${runId ?? ''}|${stepIndex}`;
}

type Listener = () => void;

abstract class ObservableStore {
  private readonly listeners = new Set<Listener>();
  private version = 0;

  /** Arrow properties: safe to pass straight to `useSyncExternalStore`. */
  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Increases on every real change; used as the store snapshot. */
  readonly getVersion = (): number => this.version;

  protected emit(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }
}

interface GuardEntry {
  flag: boolean;
  reason: string | undefined;
}

export class GuardRegistry extends ObservableStore {
  private readonly entries = new Map<string, GuardEntry>();

  /** Sets or clears the flag of one registrant. A false flag removes the entry. */
  set(token: string, flag: boolean, reason?: string): void {
    const current = this.entries.get(token);
    if (!flag) {
      if (current) {
        this.entries.delete(token);
        this.emit();
      }
      return;
    }
    if (current && current.reason === reason) return;
    this.entries.set(token, { flag: true, reason });
    this.emit();
  }

  /** Called on unmount. */
  remove(token: string): void {
    if (this.entries.delete(token)) this.emit();
  }

  /** OR of all flags. This is the predicate handed to navigation's `registerExitGuard`. */
  isDirty = (): boolean => this.entries.size > 0;

  /** Reasons of the active flags, in registration order, without blanks or duplicates. */
  reasons(): string[] {
    const out: string[] = [];
    for (const { reason } of this.entries.values()) {
      if (reason && !out.includes(reason)) out.push(reason);
    }
    return out;
  }
}

interface ActionEntry {
  stepKey: string;
  action: ResolvedWizardAction;
}

function sameAction(a: ResolvedWizardAction, b: ResolvedWizardAction): boolean {
  return (
    a.label === b.label &&
    a.onClick === b.onClick &&
    a.disabled === b.disabled &&
    a.disabledReason === b.disabledReason &&
    a.loading === b.loading &&
    a.tone === b.tone &&
    a.canGoBack === b.canGoBack &&
    a.hideBack === b.hideBack &&
    a.backLabel === b.backLabel
  );
}

export class ActionRegistry extends ObservableStore {
  /** Map insertion order = first registration order; updating a token keeps its position. */
  private readonly entries = new Map<string, ActionEntry>();

  set(token: string, stepKey: string, config: WizardActionConfig): void {
    const action = resolveWizardAction(config);
    const current = this.entries.get(token);
    if (current && current.stepKey === stepKey && sameAction(current.action, action)) return;
    this.entries.set(token, { stepKey, action });
    this.emit();
  }

  /** Called on unmount. */
  remove(token: string): void {
    if (this.entries.delete(token)) this.emit();
  }

  /** Latest registration made for `stepKey`; registrations of other steps never show. */
  active(stepKey: string): ResolvedWizardAction | null {
    let found: ResolvedWizardAction | null = null;
    for (const entry of this.entries.values()) {
      if (entry.stepKey === stepKey) found = entry.action;
    }
    return found;
  }
}
