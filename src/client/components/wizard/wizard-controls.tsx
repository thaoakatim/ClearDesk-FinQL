import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useNavigation } from '@client/navigation/navigation-context';
import {
  ActionRegistry,
  GuardRegistry,
  makeStepKey,
  type ResolvedWizardAction,
  type WizardActionConfig,
} from './wizard-registry';

export type { ResolvedWizardAction, WizardActionConfig } from './wizard-registry';
export { isWizardActionBlocked } from './wizard-registry';

/**
 * Wizard controls: what the active step tells the wizard frame.
 *
 * - `useWizardGuard(flag, reason?)`: the step has unsaved work (OCR pending confirmation, edited form,
 *   decision in flight, Saga running). Any number of steps/panels may register at once; the exit guard
 *   is the OR of all flags. Flags disappear on unmount.
 * - `useWizardAction(config)`: the step defines the primary button of the bottom action bar. The latest
 *   registration of the current step wins; it disappears on unmount and is ignored after the step changes.
 * - `useWizardActionState()` / `useUnsavedChanges()` / `useUnsavedReasons()`: readers for the frame
 *   (action bar, exit modal, `beforeunload`).
 *
 * REQUIRED PROVIDER ORDER (outermost first):
 *
 *   <WorkspaceProvider>
 *     <NavigationProvider>
 *       <WizardControlsProvider>   // reads useNavigation(), wires registerExitGuard
 *         ...wizard frame and step bodies...
 *
 * `WizardControlsProvider` must be a descendant of `NavigationProvider` (it reads the open step and
 * registers the exit guard there) and an ancestor of the wizard frame and every step body.
 */

interface WizardControlsContextValue {
  guards: GuardRegistry;
  actions: ActionRegistry;
  /** Identifies the visible step; actions of other steps are ignored. */
  stepKey: string;
}

const WizardControlsContext = createContext<WizardControlsContextValue | null>(null);

function useControls(hook: string): WizardControlsContextValue {
  const ctx = useContext(WizardControlsContext);
  if (!ctx) throw new Error(`${hook} must be used inside WizardControlsProvider`);
  return ctx;
}

export function WizardControlsProvider({ children }: { children: ReactNode }) {
  const { wizard, registerExitGuard } = useNavigation();
  const registries = useMemo(() => ({ guards: new GuardRegistry(), actions: new ActionRegistry() }), []);
  const stepKey = makeStepKey(wizard?.playbook ?? null, wizard?.runId ?? null, wizard?.stepIndex ?? 0);

  // Navigation's `requestExit` asks this predicate: true while any registered flag is set.
  useEffect(() => registerExitGuard(registries.guards.isDirty), [registerExitGuard, registries]);

  const value = useMemo<WizardControlsContextValue>(
    () => ({ guards: registries.guards, actions: registries.actions, stepKey }),
    [registries, stepKey],
  );
  return <WizardControlsContext.Provider value={value}>{children}</WizardControlsContext.Provider>;
}

/** Registers "this step has unsaved changes" while `flag` is true. `reason` is shown by the exit modal. */
export function useWizardGuard(flag: boolean, reason?: string): void {
  const { guards } = useControls('useWizardGuard');
  const token = useId();

  useEffect(() => {
    guards.set(token, flag, reason);
  }, [guards, token, flag, reason]);

  useEffect(
    () => () => {
      guards.remove(token);
    },
    [guards, token],
  );
}

/** Defines the primary action of the bottom action bar for the step that calls it. */
export function useWizardAction(config: WizardActionConfig): void {
  const { actions, stepKey } = useControls('useWizardAction');
  const token = useId();
  const { label, disabled, disabledReason, loading, tone, canGoBack, hideBack, backLabel } = config;

  // The registered handler is a stable wrapper, so a new `onClick` closure on every render does not
  // re-register the action; the wrapper always calls the latest closure.
  const onClickRef = useRef(config.onClick);
  useEffect(() => {
    onClickRef.current = config.onClick;
  }, [config.onClick]);
  const stableOnClick = useMemo(() => () => onClickRef.current(), []);

  useEffect(() => {
    actions.set(token, stepKey, {
      label,
      onClick: stableOnClick,
      disabled,
      disabledReason,
      loading,
      tone,
      canGoBack,
      hideBack,
      backLabel,
    });
  }, [actions, token, stepKey, stableOnClick, label, disabled, disabledReason, loading, tone, canGoBack, hideBack, backLabel]);

  useEffect(
    () => () => {
      actions.remove(token);
    },
    [actions, token],
  );
}

/** For the action bar: the action registered by the current step, or null when the step defines none. */
export function useWizardActionState(): ResolvedWizardAction | null {
  const { actions, stepKey } = useControls('useWizardActionState');
  const version = useSyncExternalStore(actions.subscribe, actions.getVersion, actions.getVersion);
  // `version` is the change signal of the external store; the memo recomputes when it moves.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => actions.active(stepKey), [actions, stepKey, version]);
}

/** True while any step/panel has registered an unsaved-changes flag. */
export function useUnsavedChanges(): boolean {
  const { guards } = useControls('useUnsavedChanges');
  return useSyncExternalStore(guards.subscribe, guards.isDirty, guards.isDirty);
}

/** Reasons given with the active flags (for the exit modal). */
export function useUnsavedReasons(): string[] {
  const { guards } = useControls('useUnsavedReasons');
  const version = useSyncExternalStore(guards.subscribe, guards.getVersion, guards.getVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => guards.reasons(), [guards, version]);
}
