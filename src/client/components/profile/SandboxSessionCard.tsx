import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { can, PERMISSION_MATRIX } from '@shared/permissions';
import { CopyButton } from '@client/components/common/CopyButton';
import { Button, Card, Modal } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { describeApiError, toApiError } from '@client/lib/api-error';
import { getOrCreateDemoSessionId } from '@client/lib/session';

function ResetDataControl() {
  const { actorRole, resetSandbox } = useWorkspace();
  const titleId = useId();
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allowed = can(actorRole, 'RESET_SANDBOX');

  const close = () => {
    if (loading) return;
    setOpen(false);
    setError(null);
  };

  const confirm = async () => {
    setLoading(true);
    setError(null);
    try {
      await resetSandbox();
      setOpen(false);
    } catch (err) {
      const text = describeApiError(toApiError(err));
      setError(`${text.title}: ${text.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <Button
        variant="outline"
        size="md"
        disabled={!allowed}
        onClick={() => setOpen(true)}
        leftIcon={<RotateCcw aria-hidden="true" className="size-4" />}
        title={allowed ? undefined : PERMISSION_MATRIX.RESET_SANDBOX.deniedReason}
      >
        Đặt lại dữ liệu thử nghiệm
      </Button>
      {!allowed && <p className="type-caption mt-1.5 text-warning-text">{PERMISSION_MATRIX.RESET_SANDBOX.deniedReason}</p>}

      <Modal
        open={open}
        onClose={close}
        closeOnBackdropClick={!loading}
        closeOnEscape={!loading}
        width={400}
        labelledBy={titleId}
        describedBy={bodyId}
        className="p-6"
      >
        <div className="flex flex-col items-center text-center">
          <div
            aria-hidden="true"
            className="flex size-12 items-center justify-center rounded-xl border border-warning-border bg-warning-bg"
          >
            <RotateCcw className="size-6 text-warning-text" />
          </div>
          <h2 id={titleId} className="mt-4 text-lg font-bold leading-snug text-black">
            Đặt lại dữ liệu thử nghiệm của phiên này?
          </h2>
          <p id={bodyId} className="mt-2 text-sm leading-normal text-ink-secondary">
            Chỉ dữ liệu thử nghiệm của tab này bị xóa và nạp lại từ đầu. Các tab và giám khảo khác giữ nguyên dữ liệu của
            họ.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-danger-border bg-danger-bg px-3 py-2.5 text-left text-xs leading-snug text-danger-text"
          >
            {error}
          </div>
        )}

        <div className="mt-6 grid grid-cols-2 gap-[10px]">
          <Button variant="back" size="lg" data-autofocus disabled={loading} onClick={close}>
            Hủy
          </Button>
          <Button variant="danger" size="lg" loading={loading} onClick={() => void confirm()}>
            {error ? 'Thử lại' : 'Đặt lại'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** "Phiên thử nghiệm": the session code of this tab and the reset of the test data of this tab only. */
export function SandboxSessionCard() {
  const sessionId = getOrCreateDemoSessionId();

  return (
    <Card as="section" aria-labelledby="profile-session-title" padding="none" className="space-y-2.5 p-3.5">
      <div>
        <h2 id="profile-session-title" className="type-h2 text-ink">
          Phiên thử nghiệm
        </h2>
        <p className="type-caption mt-0.5 text-ink-muted">
          Mỗi tab có một phiên riêng, tách biệt với các tab khác. Dữ liệu hoàn toàn là dữ liệu giả lập.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="type-caption text-ink-muted">Mã phiên</span>
        <code className="min-w-0 max-w-full break-all rounded-squircle bg-subtle px-3 py-1.5 font-mono text-xs text-ink">
          {sessionId}
        </code>
        <CopyButton text={sessionId} label="Sao chép mã phiên" className="min-h-9" />
      </div>

      <ResetDataControl />
    </Card>
  );
}
