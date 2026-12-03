import { useCallback, useEffect, useId, useReducer, useRef } from 'react';
import { ChevronUp, ClipboardList, Minimize2 } from 'lucide-react';
import type { PlaybookType, RunDetailResponse } from '@shared/types';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { Button, Modal, Pill } from '@client/components/ui';
import { TICKET_SUMMARY_LABEL } from '@client/lib/copy/terms';
import { briefDockMode, briefDockReducer, buildBriefContent, initialBriefDock } from './brief-dock-state';

export interface CaseBriefDockProps {
  /** `wizard.runId`. The box is keyed by it: a run it has not seen opens it, the same run keeps it open or folded. */
  runId: string | null;
  /** The workflow the wizard is on. */
  playbook: PlaybookType;
  /** Detail of `runId` once loaded. Nothing shows without it. */
  detail: RunDetailResponse | null;
  /** Temporarily hides the modal/card while a full-screen overlay (`TraceScreen`) covers the wizard. */
  suppressed?: boolean;
}

/**
 * "Tóm tắt ticket" (plan 05, task 2): mounted once in the wizard frame, so it covers every screen of the workflow. It
 * opens as a dialog the moment a workflow opens on a ticket (also when the wizard follows to another ticket), says in
 * one line what the workflow does, shows the ticket and the AI's summary, and folds into a small card above the
 * action bar on "Thu nhỏ". A click on the card opens it again. Without a run or its detail nothing shows.
 * The state is the pure reducer in `brief-dock-state.ts`.
 */
export function CaseBriefDock({ runId, playbook, detail, suppressed = false }: CaseBriefDockProps) {
  const [dock, dispatch] = useReducer(briefDockReducer, undefined, initialBriefDock);
  // Sync with the wizard's run while rendering (React re-renders at once), so a new run is open from its first paint.
  if (dock.runId !== runId) dispatch({ type: 'RUN_CHANGED', runId });

  const titleId = useId();
  const bodyId = useId();
  const cardRef = useRef<HTMLButtonElement>(null);
  const focusCardRef = useRef(false);
  const mode = detail ? briefDockMode(dock) : 'hidden';

  const minimize = useCallback(() => {
    focusCardRef.current = true;
    dispatch({ type: 'MINIMIZE' });
  }, []);
  const expand = useCallback(() => dispatch({ type: 'EXPAND' }), []);

  // After the user folds the box, focus moves to the corner card so a keyboard user keeps their place.
  useEffect(() => {
    const wanted = focusCardRef.current;
    focusCardRef.current = false;
    if (mode === 'minimized' && wanted) cardRef.current?.focus({ preventScroll: true });
  }, [mode]);

  if (!detail || mode === 'hidden' || suppressed) return null;
  const content = buildBriefContent(detail.ticket, playbook);

  return (
    <>
      <Modal
        open={mode === 'open'}
        onClose={minimize}
        width={560}
        labelledBy={titleId}
        describedBy={bodyId}
        className="flex flex-col"
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-line px-5 py-4">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-squircle bg-momo-pink-minus2 text-momo-pink-plus2"
          >
            <ClipboardList className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="type-h2 text-ink">
              {TICKET_SUMMARY_LABEL}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Pill tone="brand" size="md">
                {content.playbookName}
              </Pill>
              <Pill tone={content.statusTone} size="md">
                {content.statusLabel}
              </Pill>
            </div>
          </div>
        </div>

        <div id={bodyId} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <section>
            <h3 className="type-card-label text-ink">Quy trình này làm gì</h3>
            <p className="type-body mt-1 text-ink-secondary">{content.roleLine}</p>
          </section>

          <section>
            <h3 className="type-card-label text-ink">Nội dung ticket</h3>
            {content.title !== '' && <p className="type-body mt-1 font-semibold text-ink">{content.title}</p>}
            <p className="type-body mt-1 whitespace-pre-line break-words text-ink-secondary">
              {content.description !== '' ? content.description : 'Ticket này chưa có mô tả.'}
            </p>
          </section>

          {content.aiSummary && (
            <section className="rounded-xl border border-momo-pink-minus1 bg-momo-pink-minus2/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="type-card-label text-ink">Tóm tắt của AI</h3>
                <AiModeBadge mode={content.aiSummary.aiMode} />
              </div>
              <p className="type-body mt-1.5 whitespace-pre-line break-words text-ink">{content.aiSummary.text}</p>
            </section>
          )}
        </div>

        <div className="flex shrink-0 justify-end border-t border-line px-5 py-3">
          <Button
            variant="primary"
            size="lg"
            data-autofocus
            onClick={minimize}
            leftIcon={<Minimize2 aria-hidden="true" className="size-4" />}
          >
            Thu nhỏ
          </Button>
        </div>
      </Modal>

      {mode === 'minimized' && (
        // Above the action bar, at the right edge of the 1440px frame. The wrapper ignores the mouse so it never
        // blocks the screen behind it; only the card takes clicks.
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(88px_+_env(safe-area-inset-bottom,0px))] z-40 px-4 md:px-6 desk:bottom-[calc(var(--wizard-bottom)_+_16px)]">
          <div className="mx-auto flex max-w-[1440px] justify-end">
            <button
              ref={cardRef}
              type="button"
              onClick={expand}
              aria-haspopup="dialog"
              title={`Mở lại ${TICKET_SUMMARY_LABEL}`}
              className="transition-momo pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border border-momo-pink-minus1 bg-surface px-2.5 text-[13px] font-semibold text-momo-pink-plus2 shadow-card hover:border-momo-pink-plus1 hover:bg-momo-pink-minus2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1 sm:px-3"
            >
              <ClipboardList aria-hidden="true" className="size-4 shrink-0" />
              <span className="sr-only sm:not-sr-only">{TICKET_SUMMARY_LABEL}</span>
              <ChevronUp aria-hidden="true" className="hidden size-4 shrink-0 sm:block" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
