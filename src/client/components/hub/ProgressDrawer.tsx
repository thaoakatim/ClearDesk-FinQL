import { Activity, Inbox } from 'lucide-react';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { ProgressTracePanel } from '@client/components/trace/ProgressTracePanel';
import { Button, Drawer, IconTile } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { FEATURE_TITLES, PLAYBOOK_NAMES } from '@client/lib/copy/terms';
import { useMediaQuery } from '@client/lib/use-media-query';
import { SheetHeader } from './SheetHeader';

const TITLE_ID = 'progress-drawer-title';

/** Width of the panel from 768px up (never wider than the screen): four columns of the trace diagram fit in it. */
export const PROGRESS_DRAWER_WIDTH = 920;
/** On a screen of 1600px or more there is room for two more columns. */
export const PROGRESS_DRAWER_WIDTH_WIDE = 1180;

export interface ProgressDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Called from the empty state: closes the drawer and opens the recent tickets list under the bell. */
  onPickTicket: () => void;
}

/**
 * "Tasks & Audit log": a right slide-over (920px on desktop, 1180px from 1600px up, 100vw on mobile) with the trace diagram, the tasks and the
 * Audit log of the open ticket. Closes itself when "Mở bước liên quan" moves the workflow to another screen.
 */
export function ProgressDrawer({ open, onClose, onPickTicket }: ProgressDrawerProps) {
  const { activeRunId, activeRunDetail } = useWorkspace();
  const wide = useMediaQuery('(min-width: 1600px)');
  const subtitle = activeRunDetail
    ? `${PLAYBOOK_NAMES[activeRunDetail.run.playbook_type]} · ${activeRunDetail.run.run_id}`
    : (activeRunId ?? 'Dấu vết, công việc và nhật ký của ticket đang mở');
  return (
    <Drawer open={open} onClose={onClose} labelledBy={TITLE_ID} width={wide ? PROGRESS_DRAWER_WIDTH_WIDE : PROGRESS_DRAWER_WIDTH}>
      <SheetHeader
        titleId={TITLE_ID}
        title={FEATURE_TITLES.audit}
        subtitle={subtitle}
        onClose={onClose}
        closeLabel="Đóng bảng Tasks và Audit log"
        leading={<IconTile icon={Activity} size={44} tint="info" />}
        className="sticky top-0 z-10 border-b border-line bg-surface"
      />
      <div className="flex-1 p-4 md:p-5">
        {activeRunId ? (
          <ErrorBoundary scope="pane" label="Tasks và Audit log">
            <ProgressTracePanel onNavigate={onClose} />
          </ErrorBoundary>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-line-strong bg-subtle p-8 text-center">
            <Inbox size={32} aria-hidden="true" className="text-ink-disabled" />
            <p className="type-body text-ink-secondary">
              Chưa có ticket nào đang mở. Hãy chọn một ticket ở danh sách gần đây để xem sơ đồ truy vết, Tasks và Audit log của ticket đó.
            </p>
            <Button variant="secondary-brand" onClick={onPickTicket}>
              Chọn ticket
            </Button>
          </div>
        )}
      </div>
    </Drawer>
  );
}
