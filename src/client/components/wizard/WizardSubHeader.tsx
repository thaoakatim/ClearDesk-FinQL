import { CheckCircle2, MessageSquareCode, X } from 'lucide-react';
import { ROLE_LABELS, type StaffRole } from '@shared/types';
import { Button, Pill } from '@client/components/ui';
import { ASSISTANT_LABEL } from '@client/lib/copy/terms';

export interface WizardSubHeaderProps {
  /** Plain name of the workflow, e.g. `Hợp nhất ví`. */
  playbookName: string;
  /** PB4 only: name of the group of screens the open screen belongs to. Shown in front of the screen name. */
  stepGroup?: string;
  /** Name of the open screen, e.g. `Thông tin ticket`. */
  stepTitle: string;
  /** One plain sentence on what the screen is for. Shown as the tooltip of the screen name. */
  stepHint: string;
  role: StaffRole;
  onExit: () => void;
  onOpenCopilot: () => void;
  onCloseRun?: () => void;
  highlightCloseRun?: boolean;
}

/**
 * Sub-header right under the progress bar (docs/ui-design-system.md §4.2): 56px, so the two bars together are
 * `--wizard-top` (61px). Exit on the left, the workflow name over the screen name (with the PB4 group in front of it)
 * in the middle, the role chip and the "Trợ lý" button on the right. The content sits in the same 1440px frame as
 * the wizard body.
 */
export function WizardSubHeader({
  playbookName,
  stepGroup,
  stepTitle,
  stepHint,
  role,
  onExit,
  onOpenCopilot,
  onCloseRun,
  highlightCloseRun = false,
}: WizardSubHeaderProps) {
  const label = ROLE_LABELS[role];
  return (
    <header className="fixed inset-x-0 top-[5px] z-40 h-14 border-b border-line bg-surface px-4 md:px-6">
      {/* Three columns (`1fr auto 1fr`) keep the workflow name centered however wide the role chip is. */}
      <div className="mx-auto grid h-full max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-2">
        <Button
          variant="exit"
          size="sm"
          onClick={onExit}
          aria-label="Thoát khỏi quy trình"
          leftIcon={<X aria-hidden="true" className="size-4" />}
          className="justify-self-start"
        >
          Thoát
        </Button>

        <div className="min-w-0 px-1 text-center">
          <p className="truncate text-[15px] font-bold leading-tight text-ink-black">{playbookName}</p>
          <p className="truncate text-[11px] font-medium leading-tight text-ink-muted" title={stepHint}>
            {stepGroup && (
              <>
                <span className="font-semibold text-momo-pink-plus2">{stepGroup}</span>
                <span aria-hidden="true"> · </span>
                <span className="sr-only">. </span>
              </>
            )}
            {stepTitle}
          </p>
        </div>

        <div className="flex items-center gap-2 justify-self-end">
          <Pill tone="brand" title={`${label.title} · ${label.badge}`}>
            <span className="sr-only">Vai trò hiện tại: </span>
            {label.title}
            <span className="sr-only">. {label.badge}.</span>
            <span aria-hidden="true" className="hidden font-normal opacity-80 lg:inline">
              · {label.badge}
            </span>
          </Pill>
          {onCloseRun && (
            <Button
              variant={highlightCloseRun ? 'primary' : 'outline'}
              size="sm"
              onClick={onCloseRun}
              title="Đánh dấu hoàn thành và kết thúc phiên làm việc khi không có vấn đề hoặc không thể tiếp tục"
              leftIcon={<CheckCircle2 aria-hidden="true" className="size-4" />}
              className={
                highlightCloseRun
                  ? 'max-sm:w-9 max-sm:px-0 font-bold shadow-cta ring-3 ring-momo-pink-minus1 motion-safe:animate-pulse'
                  : 'max-sm:w-9 max-sm:px-0'
              }
            >
              <span className="sr-only sm:not-sr-only">Đóng phiên</span>
            </Button>
          )}
          <Button
            variant="secondary-brand"
            size="sm"
            onClick={onOpenCopilot}
            title="Hỏi trợ lý, FinQL Console, Tasks & Audit log"
            leftIcon={<MessageSquareCode aria-hidden="true" className="size-[18px]" />}
            className="max-sm:w-9 max-sm:px-0"
          >
            <span className="sr-only sm:not-sr-only">{ASSISTANT_LABEL}</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
