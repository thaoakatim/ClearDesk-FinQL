import { FolderClock, PlusCircle } from 'lucide-react';
import type { PlaybookType } from '@shared/types';
import { Button, Modal, Pill } from '@client/components/ui';
import { PLAYBOOK_NAMES } from '@client/lib/copy/terms';
import type { ResumableSession } from '@client/navigation/draft-store';
import { ticketStatusMeta } from './hub-logic';

export interface PlaybookSessionModalProps {
  open: boolean;
  playbook: PlaybookType | null;
  session: ResumableSession | null;
  onResume: () => void;
  onStartNew: () => void;
  onClose: () => void;
}

const TITLE_ID = 'playbook-session-title';
const BODY_ID = 'playbook-session-body';

/**
 * Prompts the operator when clicking a feature tile that already has an open/draft session:
 * continue the single saved session or start a fresh one.
 */
export function PlaybookSessionModal({
  open,
  playbook,
  session,
  onResume,
  onStartNew,
  onClose,
}: PlaybookSessionModalProps) {
  if (!playbook || !session) return null;
  const status = session.ticket ? ticketStatusMeta(session.ticket.status) : null;

  return (
    <Modal open={open} onClose={onClose} width={440} labelledBy={TITLE_ID} describedBy={BODY_ID} className="p-6">
      <div className="space-y-2">
        <h2 id={TITLE_ID} className="type-h2 text-ink">
          {PLAYBOOK_NAMES[playbook]}
        </h2>
        <p id={BODY_ID} className="type-body text-ink-secondary">
          Đang có 1 phiên làm việc chưa hoàn tất cho chức năng này. Bạn muốn tiếp tục phiên cũ hay tạo phiên mới?
        </p>
      </div>

      <div className="mt-4 space-y-2 rounded-tile border border-line bg-subtle p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {session.isExplicitDraft && <Pill tone="brand">Bản nháp đã lưu</Pill>}
          {status && <Pill tone={status.tone}>{status.label}</Pill>}
          {session.ticket && (
            <span className="ml-auto font-mono text-[11px] text-ink-disabled">{session.ticket.ticket_id}</span>
          )}
        </div>
        <div className="text-[13px] font-semibold text-ink">
          {session.ticket?.title ?? 'Phiên làm việc đang dở'}
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
        <Button variant="secondary-brand" onClick={onStartNew} leftIcon={<PlusCircle className="size-4" />} className="flex-1">
          Tạo phiên mới
        </Button>
        <Button
          variant="primary"
          data-autofocus
          onClick={onResume}
          leftIcon={<FolderClock className="size-4" />}
          className="flex-1"
        >
          Tiếp tục phiên cũ
        </Button>
      </div>
    </Modal>
  );
}
