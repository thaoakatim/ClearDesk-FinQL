import { X } from 'lucide-react';
import { CopilotFinqlPane } from '@client/components/copilot/CopilotFinqlPane';
import { Drawer } from '@client/components/ui';
import { ASSISTANT_LABEL } from '@client/lib/copy/terms';

const TITLE_ID = 'wizard-copilot-drawer-title';

/** Right slide-over (520px desktop, 100vw mobile) with the assistant pane and shortcut to Tasks & Audit log. */
export function CopilotDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Drawer open={open} onClose={onClose} labelledBy={TITLE_ID}>
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
        <h2 id={TITLE_ID} className="type-h2 truncate text-ink">
          {ASSISTANT_LABEL}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Đóng ${ASSISTANT_LABEL}`}
          className="transition-momo inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-ink-secondary hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <X aria-hidden="true" className="size-[18px]" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-3 pb-safe">
        <CopilotFinqlPane onOpenTrace={onClose} />
      </div>
    </Drawer>
  );
}
