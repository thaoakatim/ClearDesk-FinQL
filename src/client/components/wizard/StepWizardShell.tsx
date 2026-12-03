import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FolderOpen } from 'lucide-react';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { Button, Card } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { notifyApiError, toApiError } from '@client/lib/api-error';
import { PLAYBOOK_LABELS, useNavigation } from '@client/navigation/navigation-context';
import { resolveActionBar, type WizardRunState } from './action-bar-state';
import { CaseBriefDock } from './CaseBriefDock';
import { CloseRunModal } from './CloseRunModal';
import { CopilotDrawer } from './CopilotDrawer';
import { RunNotices } from './RunNotices';
import { renderStepBody } from './step-registry';
import { renderPb3Step } from './steps/Pb3Steps';
import { UnsavedExitModal } from './UnsavedExitModal';
import { WizardActionBar } from './WizardActionBar';
import { WizardProgressBar } from './WizardProgressBar';
import { WizardSubHeader } from './WizardSubHeader';
import { useUnsavedChanges, useUnsavedReasons, useWizardActionState } from './wizard-controls';

/** Runs a step action; a rejected promise or a throw becomes a toast instead of an unhandled rejection. */
async function runStepAction(fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    notifyApiError(toApiError(err), 'Không thực hiện được thao tác');
  }
}

/**
 * Step-by-step workflow frame (docs/ui-design-system.md §4): top-edge progress bar, 56px sub-header, the step body and
 * the fixed 2:8 action bar, plus the "Tóm tắt ticket" box. Takes no props; everything comes from `useNavigation()`,
 * `useWizardActionState()` and the workspace. Must be rendered inside `WorkspaceProvider`, `NavigationProvider` and
 * `WizardControlsProvider`.
 *
 * Layout (plan 05, section 1). From `desk` (>= 1024px wide and >= 560px tall) the page never scrolls: the body is exactly
 * the screen between the top bars (`--wizard-top`, 61px) and the action bar (`--wizard-bottom`, 76px), centered in a
 * 1440px frame. A step built on `StepGrid` / `StepPane` fills that body and scrolls inside its panes. A step that is
 * still a stacked column simply scrolls inside the body, so nothing is cut off. Below `desk` the page scrolls as
 * usual and the body keeps clear of the action bar.
 */
export function StepWizardShell() {
  const nav = useNavigation();
  const { actorRole } = useWorkspace();
  const action = useWizardActionState();
  const unsaved = useUnsavedChanges();
  const unsavedReasons = useUnsavedReasons();
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const { wizard, wizardDetail, steps, stepCount, opening, goNext, goBack, closeWizard, requestExit } = nav;
  const stepIndex = wizard?.stepIndex ?? 0;
  const step = steps[stepIndex];
  const hasRunId = wizard?.runId != null;
  const runState: WizardRunState = wizardDetail ? 'ready' : hasRunId || opening ? 'loading' : 'none';

  const bar = useMemo(
    () => resolveActionBar({ action, stepIndex, stepCount, runState }),
    [action, stepIndex, stepCount, runState],
  );

  const handlePrimary = useCallback(() => {
    if (bar.disabled || bar.loading) return;
    if (bar.kind === 'next') goNext();
    else if (bar.kind === 'finish') closeWizard();
    else if (action) void runStepAction(action.onClick);
  }, [bar.disabled, bar.loading, bar.kind, action, goNext, closeWizard]);

  // Closing the tab or reloading while a step holds unsaved work asks the browser to confirm.
  useEffect(() => {
    if (!unsaved) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [unsaved]);

  // A new step: scroll to the top (the page below `desk`, the body scroller from it) and move focus to the step
  // heading (unless the user is working in an overlay or another part of the page outside the wizard).
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stepKey = wizard ? `${wizard.playbook}|${wizard.runId ?? ''}|${wizard.stepIndex}` : '';
  useEffect(() => {
    if (!stepKey) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    scrollerRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const active = document.activeElement;
    const focusIsElsewhere = active !== null && active !== document.body && !rootRef.current?.contains(active);
    if (!focusIsElsewhere) headingRef.current?.focus({ preventScroll: true });
  }, [stepKey]);

  if (!wizard || !step) return null;

  const label = PLAYBOOK_LABELS[wizard.playbook];
  const stepNumber = stepIndex + 1;
  const canCloseRun =
    wizardDetail !== null &&
    wizardDetail.run.status !== 'COMPLETED' &&
    wizardDetail.run.status !== 'ROLLED_BACK' &&
    wizardDetail.run.status !== 'EXECUTING_SAGA';
  const highlightCloseRun =
    canCloseRun &&
    (wizardDetail.run.status === 'BLOCKED_POLICY' ||
      wizardDetail.run.status === 'ESCALATED_SCAM' ||
      (wizardDetail.policyEvaluation !== null && !wizardDetail.policyEvaluation.allowedToExecute));

  let body: ReactNode;
  if (opening) {
    body = <WizardBodySkeleton />;
  } else if (wizard.runId === null && wizardDetail === null) {
    body =
      wizard.playbook === 'PLAYBOOK_3_SCAM_FREEZE' ? (
        <ErrorBoundary key={stepKey} scope="pane" label={`Bước ${stepNumber}: ${step.title}`}>
          {renderPb3Step(step.id, null)}
        </ErrorBoundary>
      ) : (
        <WizardEmptyState playbookName={label.name} onHome={closeWizard} />
      );
  } else {
    body = (
      <ErrorBoundary key={stepKey} scope="pane" label={`Bước ${stepNumber}: ${step.title}`}>
        {renderStepBody(wizard.playbook, step.id, wizardDetail)}
      </ErrorBoundary>
    );
  }

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={`${label.name}, bước ${stepNumber} trên ${stepCount}: ${step.title}`}
      className="min-h-dvh bg-canvas pt-(--wizard-top) text-ink desk:h-dvh desk:min-h-0 desk:overflow-hidden"
    >
      <WizardProgressBar stepCount={stepCount} stepIndex={stepIndex} stepTitle={step.title} />
      <WizardSubHeader
        playbookName={label.name}
        stepGroup={step.group}
        stepTitle={step.title}
        stepHint={step.subtitle}
        role={actorRole}
        onExit={requestExit}
        onOpenCopilot={() => setCopilotOpen(true)}
        onCloseRun={canCloseRun ? () => setCloseModalOpen(true) : undefined}
        highlightCloseRun={highlightCloseRun}
      />

      {/* From `desk` the body is a fixed-height clip, the scroller is as wide as the screen (its scrollbar sits at the
          screen edge) and the frame inside it is `h-full`, so a `StepGrid` can fill it. Every direct child of the frame
          keeps 12px at the bottom: a long stacked step then does not touch the action bar when scrolled to the end. */}
      <main className="desk-fit">
        {/* `desk:relative` makes the scroller the containing block of absolutely positioned children (sr-only text),
            otherwise they resolve against the page and stretch the document past the viewport. */}
        <div ref={scrollerRef} className="desk:relative desk:h-full desk:overflow-y-auto desk:[scrollbar-width:thin]">
          <div className="mx-auto w-full max-w-[1440px] px-4 pt-5 pb-action-bar-clear md:px-6 md:pt-6 desk:h-full desk:pt-3 desk:pb-0 desk:[&>:not(h1)]:pb-3">
            <h1 ref={headingRef} tabIndex={-1} className="sr-only outline-none">
              Bước {stepNumber} trên {stepCount}: {step.title}
            </h1>
            {body}
          </div>
        </div>
      </main>

      <RunNotices detail={wizardDetail} />
      <WizardActionBar model={bar} onBack={goBack} onPrimary={handlePrimary} />

      <CaseBriefDock runId={wizard.runId} playbook={wizard.playbook} detail={wizardDetail} suppressed={nav.traceScreenOpen} />
      <CopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
      <CloseRunModal
        open={closeModalOpen}
        runId={wizard.runId}
        onClose={() => setCloseModalOpen(false)}
        onCompleted={() => {
          setCloseModalOpen(false);
          closeWizard();
        }}
      />
      <UnsavedExitModal
        open={nav.exitModalOpen}
        reasons={unsavedReasons}
        busy={cancelling}
        onSaveDraft={wizard.runId && canCloseRun ? nav.saveDraftAndExit : undefined}
        onConfirm={
          wizard.runId && canCloseRun
            ? () => {
                setCancelling(true);
                void nav.cancelSessionAndExit().finally(() => setCancelling(false));
              }
            : nav.confirmExit
        }
        onCancel={nav.cancelExit}
      />
    </div>
  );
}

function WizardBodySkeleton() {
  return (
    <div role="status" aria-label="Đang mở ticket" className="space-y-3">
      <SkeletonCard lines={4} />
      <SkeletonCard lines={3} />
      <SkeletonCard lines={2} />
    </div>
  );
}

function WizardEmptyState({ playbookName, onHome }: { playbookName: string; onHome: () => void }) {
  return (
    <Card role="status" className="mx-auto flex max-w-md flex-col items-center gap-3 py-10 text-center">
      <div
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-xl border border-momo-pink-minus1 bg-momo-pink-minus2"
      >
        <FolderOpen className="size-6 text-momo-pink-plus2" />
      </div>
      <h2 className="type-h2 text-ink">Chưa có ticket để xử lý</h2>
      <p className="type-body max-w-sm text-ink-secondary">
        {playbookName} chưa có ticket nào trong phiên này. Hãy quay về Trang chủ và nạp ticket mẫu để bắt đầu.
      </p>
      <Button variant="secondary-brand" size="md" onClick={onHome}>
        Về Trang chủ
      </Button>
    </Card>
  );
}
