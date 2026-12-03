import type { RunDetailResponse } from '@shared/types';
import { CornerUpLeft, Snowflake } from 'lucide-react';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { Button, Card, Pill } from '@client/components/ui';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { findApproval, RUN_STATUS_LABELS } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { frozenAccountIds, incidentReportId } from './pb3-logic';

const FINISH_LABEL = 'Hoàn tất & Về Trang chủ';
const SAGA_RUNNING_REASON = 'Saga đang chạy…';
const SAGA_RUNNING_GUARD = 'Saga phong tỏa đang chạy. Rời đi bây giờ không dừng được Saga nhưng bạn sẽ không thấy kết quả.';

/** Outcome of the freeze: accounts locked (`FROZEN_OUTBOUND`) and the incident report id. */
function FreezeOutcomeCard({ detail }: { detail: RunDetailResponse }) {
  const frozen = frozenAccountIds(detail);
  const report = incidentReportId(detail);
  const { run } = detail;

  if (frozen.length === 0 && !report) return null;

  return (
    <Card className="space-y-2.5 text-sm" aria-label="Kết quả phong tỏa">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <Snowflake aria-hidden="true" className="size-4 text-danger-solid" />
          Kết quả phong tỏa khẩn cấp
        </div>
        <Pill tone={run.status === 'COMPLETED' ? 'success' : 'brand'} className="font-mono" title={RUN_STATUS_LABELS[run.status]}>
          {run.status}
        </Pill>
      </div>

      {report && (
        <div className="type-caption text-ink-secondary">
          Biên bản sự cố: <span className="font-mono font-semibold text-ink">{report}</span>
        </div>
      )}

      {frozen.length > 0 ? (
        <ul className="space-y-1.5">
          {frozen.map((id) => (
            <li
              key={id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-surface px-3 py-2"
            >
              <span className="break-all font-mono text-[13px] font-semibold text-ink">{id}</span>
              <Pill tone="danger" className="font-mono">
                FROZEN_OUTBOUND
              </Pill>
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-caption text-ink-muted">Chưa có ví nào được ghi nhận là đã bị khóa.</p>
      )}

      <p className="type-caption text-ink-secondary">
        <span className="tabular-nums font-semibold text-ink">{frozen.length}</span> ví bị khóa chiều tiền ra. Ví nạn nhân
        và tài khoản nhạy cảm không bị ảnh hưởng. Việc phong tỏa có thể hoàn nguyên khi hồ sơ được xác minh.
      </p>
    </Card>
  );
}

function ParentRunButton({ parentRunId }: { parentRunId: string }) {
  const { selectRun } = useWorkspace();
  return (
    <Card padding="sm" surface="subtle" className="flex flex-wrap items-center justify-between gap-2">
      <span className="type-caption text-ink-secondary">
        Hồ sơ này được chuyển cấp từ <span className="font-mono font-semibold text-ink">{parentRunId}</span>.
      </span>
      <Button
        variant="secondary-brand"
        size="md"
        leftIcon={<CornerUpLeft aria-hidden="true" className="size-4" />}
        onClick={() => selectRun(parentRunId)}
      >
        Về hồ sơ gốc
      </Button>
    </Card>
  );
}

/** PB3 step 3: Saga result (`FROZEN_OUTBOUND`), incident audit trace and the way out of the wizard. */
export function SagaIncidentStep({ detail }: { detail: RunDetailResponse }) {
  const { closeWizard, setStepIndex } = useNavigation();
  const { run } = detail;
  const sagaRunning = run.status === 'EXECUTING_SAGA';
  const notStarted = run.status === 'WAITING_HUMAN' || run.status === 'INVESTIGATING';
  const rejected = findApproval(detail, 'REJECTED') !== null && detail.sagaSteps.length === 0;

  useWizardGuard(sagaRunning, SAGA_RUNNING_GUARD);

  useWizardAction(
    notStarted
      ? { label: 'Về bước Xác nhận phong tỏa', onClick: () => setStepIndex(1) }
      : {
          label: FINISH_LABEL,
          onClick: closeWizard,
          disabled: sagaRunning,
          disabledReason: sagaRunning ? SAGA_RUNNING_REASON : undefined,
          canGoBack: !sagaRunning,
        },
  );

  return (
    <div className="space-y-3">
      {sagaRunning && (
        <div role="status" className="type-caption rounded-xl border border-info-border bg-info-bg px-3 py-2 text-info-text">
          Saga phong tỏa đang chạy tuần tự. Màn hình tự cập nhật khi từng bước hoàn tất.
        </div>
      )}
      {notStarted && (
        <div role="status" className="type-caption rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-warning-text">
          Chưa có lệnh phong tỏa nào được kích hoạt nên chưa có Saga để theo dõi. Quay lại bước Xác nhận để Tier 2 quyết định.
        </div>
      )}
      {rejected && (
        <div role="status" className="type-caption rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-warning-text">
          Hồ sơ đã bị từ chối nên không ví nào bị khóa. Nhật ký bên dưới ghi lại quyết định này.
        </div>
      )}

      <FreezeOutcomeCard detail={detail} />
      <SagaProgressCard steps={detail.sagaSteps} />
      <ActivityLog logs={detail.auditLogs} />
      {run.parent_run_id && <ParentRunButton parentRunId={run.parent_run_id} />}
    </div>
  );
}
