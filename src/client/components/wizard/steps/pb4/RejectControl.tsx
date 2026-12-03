import { useId, useState } from 'react';
import { XCircle } from 'lucide-react';
import { Button, Card, Modal } from '@client/components/ui';

interface RejectControlProps {
  /** Why the viewer cannot reject now (role, run state); null = may reject. */
  lock: string | null;
  /** A decision is being sent. */
  busy: boolean;
  /** What rejecting does in this phase (shown in the confirmation). */
  consequence: string;
  onConfirm: () => void;
}

/** Secondary `Từ chối` action with a confirmation modal. Rejecting ends the run without running a Saga. */
export function RejectControl({ lock, busy, consequence, onConfirm }: RejectControlProps) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const bodyId = useId();

  return (
    <Card className="type-caption flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="type-card-label text-ink">Không đủ điều kiện xử lý hồ sơ này?</div>
        <p className="text-ink-muted">{lock ?? 'Từ chối sẽ kết thúc run, không chạy Saga và không thay đổi số dư.'}</p>
      </div>
      <Button
        variant="exit"
        size="md"
        disabled={lock !== null || busy}
        title={lock ?? undefined}
        leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        Từ chối
      </Button>

      <Modal open={open} onClose={() => setOpen(false)} width={400} labelledBy={titleId} describedBy={bodyId} className="p-6">
        <h2 id={titleId} className="text-lg font-bold leading-snug text-black">
          Từ chối hồ sơ này?
        </h2>
        <p id={bodyId} className="mt-2 text-sm leading-normal text-ink-secondary">
          {consequence}
        </p>
        <div className="mt-6 grid grid-cols-2 gap-[10px]">
          <Button
            variant="exit"
            size="lg"
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            Từ chối hồ sơ
          </Button>
          <Button variant="primary" size="lg" data-autofocus onClick={() => setOpen(false)}>
            Giữ nguyên
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
