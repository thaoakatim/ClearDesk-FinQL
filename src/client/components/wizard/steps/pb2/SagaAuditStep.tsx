import type { RunDetailResponse } from '@shared/types';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { Card } from '@client/components/ui';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { OutcomeCard } from './OutcomeCard';
import { resolveOutcome } from './pb2-logic';

/**
 * PB2 step 3: Saga progress, what the Saga wrote (or did not write) to the Core, and the Audit log.
 * The primary button closes the wizard once the Saga is no longer running.
 */
export function SagaAuditStep({ detail }: { detail: RunDetailResponse }) {
  const { closeWizard } = useNavigation();
  const status = detail.run.status;
  const running = status === 'EXECUTING_SAGA';
  const undecided = status === 'WAITING_HUMAN' || status === 'INVESTIGATING';

  useWizardGuard(running, 'Saga đang chạy (vẫn tiếp tục trên máy chủ nếu bạn thoát)');
  useWizardAction({
    label: 'Hoàn tất & Về Trang chủ',
    disabled: running || undecided,
    disabledReason: running ? 'Saga đang chạy…' : 'Hồ sơ chưa có quyết định ở bước 2',
    onClick: closeWizard,
  });

  return (
    <div className="space-y-3">
      {running && (
        <div
          role="status"
          className="type-caption flex items-center gap-2 rounded-xl border border-info-border bg-info-bg px-3 py-2 text-info-text"
        >
          <span
            aria-hidden="true"
            className="inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
          Saga đang chạy. Màn hình tự cập nhật khi từng bước hoàn tất.
        </div>
      )}
      {detail.sagaSteps.length > 0 ? (
        <SagaProgressCard steps={detail.sagaSteps} />
      ) : (
        <Card padding="sm" surface="subtle" className="type-caption text-ink-muted">
          Chưa có bước Saga nào: Saga chỉ được tạo sau khi nhân viên ký duyệt.
        </Card>
      )}
      <OutcomeCard outcome={resolveOutcome(detail)} />
      <ActivityLog logs={detail.auditLogs} limit={6} />
    </div>
  );
}
