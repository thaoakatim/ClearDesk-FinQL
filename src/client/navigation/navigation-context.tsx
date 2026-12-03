import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PlaybookType, RunDetailResponse, ScenarioId } from '@shared/types';
import { useWorkspace } from '@client/context/workspace-context';
import { apiClient } from '@client/lib/api-client';
import { notifyApiError, toApiError } from '@client/lib/api-error';
import { getOrCreateDemoSessionId } from '@client/lib/session';
import { deriveInitialStep } from './derive-initial-step';
import { removeDraftByRunId, savePlaybookDraft } from './draft-store';
import { clampStepIndex, getSteps, indexOfStep, type PlaybookStep } from './playbook-steps';

export { deriveInitialStep } from './derive-initial-step';
export * from './playbook-steps';

export type NavMode = 'HUB' | 'WIZARD';
export type HubTab = 'HOME' | 'FINQL_CHAT' | 'PROFILE';

export interface WizardState {
  playbook: PlaybookType;
  /** Run the wizard works on; null while a playbook was opened without any run to attach to. */
  runId: string | null;
  stepIndex: number;
}

/** Returns true while the active step holds work that leaving would lose. Supplied by task 2.2. */
export type ExitGuard = () => boolean;

interface NavigationContextValue {
  mode: NavMode;
  hubTab: HubTab;
  wizard: WizardState | null;
  /** Detail of `wizard.runId` once loaded; null for another run, no run, or while loading. */
  wizardDetail: RunDetailResponse | null;
  /** Steps of the open playbook; empty in Hub Mode. */
  steps: readonly PlaybookStep[];
  stepCount: number;
  /** A requested run, ticket or scenario is loading and the wizard will open when it lands. */
  opening: boolean;
  exitModalOpen: boolean;
  /** Full-screen "Tasks & Audit log" view mounted above the current Hub or Wizard screen. */
  traceScreenOpen: boolean;

  setHubTab: (tab: HubTab) => void;
  openTraceScreen: () => void;
  closeTraceScreen: () => void;
  /** Opens the wizard on the active run of that playbook, else its newest ticket, else without a run. */
  openPlaybook: (playbook: PlaybookType) => void;
  /** Starts a fresh intake flow on the given playbook without attaching to the active run. */
  startNewCase: (playbook: PlaybookType) => void;
  /**
   * Opens the wizard on a run once its detail has loaded, at the step derived from its state, or at `stepId` when that screen is given and
   * the playbook has it (the trace's `Mở bước liên quan`).
   */
  openRun: (runId: string, stepId?: string) => void;
  /** Opens the ticket's `latest_run_id`. Returns false when the ticket is unknown or has no run. */
  openTicket: (ticketId: string) => boolean;
  /** Injects a scenario and opens the wizard on the run it creates. Rejects with the injection error. */
  startScenario: (scenarioId: ScenarioId) => Promise<void>;
  goNext: () => void;
  /** Previous step; on step 1 it asks to exit (guarded). */
  goBack: () => void;
  setStepIndex: (index: number) => void;

  /** Leaves the wizard now when nothing is unsaved, else opens the exit modal. */
  requestExit: () => void;
  confirmExit: () => void;
  /** Saves at most 1 draft for the active playbook and exits to Hub. */
  saveDraftAndExit: () => void;
  /** Cancels/closes the active session on the server and exits to Hub. */
  cancelSessionAndExit: () => Promise<void>;
  cancelExit: () => void;
  /** Leaves the wizard without asking (for a finished workflow, e.g. "Hoàn tất & Về Trang chủ"). */
  closeWizard: () => void;
  /** Registers the "unsaved changes" predicate read by `requestExit`; returns the unregister function. */
  registerExitGuard: (guard: ExitGuard) => () => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

const NO_UNSAVED_CHANGES: ExitGuard = () => false;
const NO_STEPS: readonly PlaybookStep[] = [];

/**
 * `runId` null means "the next run that becomes active, except `exceptRunId`" (a scenario being injected).
 * `stepId` is the screen to open instead of the one derived from the run's state ("Mở bước liên quan" of the trace).
 */
interface PendingOpen {
  runId: string | null;
  exceptRunId: string | null;
  stepId: string | null;
}

export function NavigationProvider({ children }: { children: ReactNode }) {
  const { persona, tickets, activeRunId, activeRunDetail, runError, selectRun, clearActiveRun, injectScenario, reloadTickets } =
    useWorkspace();
  const sessionId = getOrCreateDemoSessionId();

  const [hubTab, setHubTabState] = useState<HubTab>('HOME');
  const [wizard, setWizard] = useState<WizardState | null>(null);
  const [pending, setPending] = useState<PendingOpen | null>(null);
  const [exitModalOpen, setExitModalOpen] = useState(false);
  const [traceScreenOpen, setTraceScreenOpen] = useState(false);
  const guardRef = useRef<ExitGuard>(NO_UNSAVED_CHANGES);

  const enterWizard = useCallback((detail: RunDetailResponse, stepId?: string | null) => {
    const playbook = detail.run.playbook_type;
    // A screen that is asked for and that the playbook has wins over the screen derived from the state of the run.
    const requested = stepId ? indexOfStep(playbook, stepId) : -1;
    setWizard({ playbook, runId: detail.run.run_id, stepIndex: requested >= 0 ? requested : deriveInitialStep(playbook, detail) });
    setExitModalOpen(false);
  }, []);

  // A requested run (or freshly injected scenario) opens the wizard as soon as its detail has loaded.
  useEffect(() => {
    if (!pending || !activeRunDetail) return;
    const loadedRunId = activeRunDetail.run.run_id;
    if (loadedRunId !== (pending.runId ?? activeRunId)) return;
    if (pending.runId === null && loadedRunId === pending.exceptRunId) return;
    enterWizard(activeRunDetail, pending.stepId);
    setPending(null);
  }, [pending, activeRunId, activeRunDetail, enterWizard]);

  // The run could not be read: stay where we are (the workspace already told the user).
  useEffect(() => {
    if (pending?.runId && runError && activeRunId === pending.runId && !activeRunDetail) setPending(null);
  }, [pending, runError, activeRunId, activeRunDetail]);

  // The workspace moved to another run while the wizard is open (PB1 escalation opens a PB3 child run,
  // or a scenario was injected from a wizard that had no run): follow it.
  useEffect(() => {
    if (!wizard || pending || !activeRunDetail) return;
    if (activeRunDetail.run.run_id === wizard.runId) return;
    if (wizard.runId === null && activeRunDetail.run.playbook_type !== wizard.playbook) return;
    enterWizard(activeRunDetail);
  }, [wizard, pending, activeRunDetail, enterWizard]);

  const leave = useCallback(() => {
    setWizard(null);
    setPending(null);
    setExitModalOpen(false);
    setHubTabState('HOME');
  }, []);

  const closeWizard = useCallback(() => {
    if (wizard?.runId) {
      removeDraftByRunId(sessionId, wizard.runId);
      void reloadTickets();
    }
    leave();
  }, [wizard, sessionId, reloadTickets, leave]);

  const saveDraftAndExit = useCallback(() => {
    if (wizard?.runId) {
      savePlaybookDraft(sessionId, wizard.playbook, {
        runId: wizard.runId,
        stepIndex: wizard.stepIndex,
        savedAt: new Date().toISOString(),
      });
      void reloadTickets();
    }
    leave();
  }, [wizard, sessionId, reloadTickets, leave]);

  const cancelSessionAndExit = useCallback(async () => {
    if (wizard?.runId) {
      try {
        await apiClient.closeRun(wizard.runId, { outcome: 'CANCELLED_DRAFT' }, persona.id);
      } catch (err) {
        notifyApiError(toApiError(err), 'Không hủy được phiên làm việc');
        return;
      }
      removeDraftByRunId(sessionId, wizard.runId);
      clearActiveRun();
      void reloadTickets();
    }
    leave();
  }, [wizard, persona.id, sessionId, clearActiveRun, reloadTickets, leave]);

  const setHubTab = useCallback((tab: HubTab) => setHubTabState(tab), []);
  const openTraceScreen = useCallback(() => setTraceScreenOpen(true), []);
  const closeTraceScreen = useCallback(() => setTraceScreenOpen(false), []);

  const openRun = useCallback(
    (runId: string, stepId?: string) => {
      setTraceScreenOpen(false);
      setPending({ runId, exceptRunId: null, stepId: stepId ?? null });
      selectRun(runId);
    },
    [selectRun],
  );

  const openTicket = useCallback(
    (ticketId: string): boolean => {
      const runId = tickets.find((t) => t.ticket_id === ticketId)?.latest_run_id ?? null;
      if (!runId) return false;
      openRun(runId);
      return true;
    },
    [tickets, openRun],
  );

  const openPlaybook = useCallback(
    (playbook: PlaybookType) => {
      if (activeRunId && activeRunDetail?.run.playbook_type === playbook) {
        openRun(activeRunId);
        return;
      }
      let latest: { runId: string; createdAt: string } | null = null;
      for (const t of tickets) {
        if (t.playbook_type !== playbook || !t.latest_run_id) continue;
        if (!latest || t.created_at > latest.createdAt) latest = { runId: t.latest_run_id, createdAt: t.created_at };
      }
      if (latest) {
        openRun(latest.runId);
        return;
      }
      setPending(null);
      setExitModalOpen(false);
      setWizard({ playbook, runId: null, stepIndex: 0 });
    },
    [activeRunId, activeRunDetail, tickets, openRun],
  );

  const startNewCase = useCallback(
    (playbook: PlaybookType) => {
      clearActiveRun();
      setPending(null);
      setExitModalOpen(false);
      setWizard({ playbook, runId: null, stepIndex: 0 });
    },
    [clearActiveRun],
  );

  const startScenario = useCallback(
    async (scenarioId: ScenarioId): Promise<void> => {
      setPending({ runId: null, exceptRunId: activeRunId, stepId: null });
      try {
        await injectScenario(scenarioId);
      } catch (err) {
        setPending(null);
        throw err;
      }
    },
    [activeRunId, injectScenario],
  );

  const setStepIndex = useCallback((index: number) => {
    setWizard((w) => (w ? { ...w, stepIndex: clampStepIndex(w.playbook, index) } : w));
  }, []);

  const goNext = useCallback(() => {
    setWizard((w) => (w ? { ...w, stepIndex: clampStepIndex(w.playbook, w.stepIndex + 1) } : w));
  }, []);

  const requestExit = useCallback(() => {
    if (!wizard) return;
    const runOpen =
      activeRunDetail !== null &&
      activeRunDetail.run.run_id === wizard.runId &&
      activeRunDetail.run.status !== 'COMPLETED' &&
      activeRunDetail.run.status !== 'ROLLED_BACK' &&
      activeRunDetail.run.status !== 'EXECUTING_SAGA';
    if (guardRef.current() || runOpen) setExitModalOpen(true);
    else leave();
  }, [wizard, activeRunDetail, leave]);

  const goBack = useCallback(() => {
    if (!wizard) return;
    if (wizard.stepIndex <= 0) requestExit();
    else setWizard({ ...wizard, stepIndex: wizard.stepIndex - 1 });
  }, [wizard, requestExit]);

  const cancelExit = useCallback(() => setExitModalOpen(false), []);

  const registerExitGuard = useCallback((guard: ExitGuard) => {
    guardRef.current = guard;
    return () => {
      if (guardRef.current === guard) guardRef.current = NO_UNSAVED_CHANGES;
    };
  }, []);

  const wizardDetail =
    wizard?.runId && activeRunDetail && activeRunDetail.run.run_id === wizard.runId ? activeRunDetail : null;
  const steps = wizard ? getSteps(wizard.playbook) : NO_STEPS;

  const value = useMemo<NavigationContextValue>(
    () => ({
      mode: wizard ? 'WIZARD' : 'HUB',
      hubTab,
      wizard,
      wizardDetail,
      steps,
      stepCount: steps.length,
      opening: pending !== null,
      exitModalOpen,
      traceScreenOpen,
      setHubTab,
      openTraceScreen,
      closeTraceScreen,
      openPlaybook,
      startNewCase,
      openRun,
      openTicket,
      startScenario,
      goNext,
      goBack,
      setStepIndex,
      requestExit,
      confirmExit: leave,
      saveDraftAndExit,
      cancelSessionAndExit,
      cancelExit,
      closeWizard,
      registerExitGuard,
    }),
    [
      wizard,
      wizardDetail,
      steps,
      pending,
      hubTab,
      exitModalOpen,
      traceScreenOpen,
      setHubTab,
      openTraceScreen,
      closeTraceScreen,
      openPlaybook,
      startNewCase,
      openRun,
      openTicket,
      startScenario,
      goNext,
      goBack,
      setStepIndex,
      requestExit,
      leave,
      saveDraftAndExit,
      cancelSessionAndExit,
      cancelExit,
      closeWizard,
      registerExitGuard,
    ],
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useNavigation(): NavigationContextValue {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    throw new Error('useNavigation must be used inside NavigationProvider');
  }
  return ctx;
}
