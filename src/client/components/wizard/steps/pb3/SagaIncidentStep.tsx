import type { MoneyTrailGraph, RunDetailResponse } from '@shared/types';
import { CornerUpLeft, Snowflake } from 'lucide-react';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { walletDisplayName, walletPhoneSuffix } from '@client/components/case/playbooks/money-trail-model';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Button, Card, Pill } from '@client/components/ui';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { runStatusInfo } from '@client/lib/copy/status-labels';
import { findApproval, isMoneyTrailPayload, latestFinqlPayload } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { frozenAccountIds, incidentReportId } from './pb3-logic';

const FINISH_LABEL = 'Hoàn tất & Về Trang chủ';
const RUNNING_REASON = 'Đang thực thi khóa ví…';
const RUNNING_GUARD = 'Hệ thống đang khóa ví. Rời đi bây giờ không dừng được tiến trình nhưng bạn sẽ không thấy kết quả.';

function FreezeOutcomeCard({ detail }: { detail: RunDetailResponse }) {
  const frozen = frozenAccountIds(detail);
  const report = incidentReportId(detail);
  const { run } = detail;
  const statusInfo = runStatusInfo(run.status);
  const graph = latestFinqlPayload(detail, isMoneyTrailPayload) as unknown as MoneyTrailGraph | null;
  const walletById = new Map((graph?.wallets ?? []).map((w) => [w.account_id, w]));

  if (frozen.length === 0 && !report) return null;

  return (
    <Card className="space-y-2.5 text-sm" aria-label="Kết quả phong tỏa">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <Snowflake aria-hidden="true" className="size-4 text-danger-solid" />
          Kết quả khóa ví
        </div>
        <Pill tone={statusInfo.tone} title={statusInfo.explanation}>
          {statusInfo.label}
        </Pill>
      </div>

      {report && (
        <div className="type-caption text-ink-secondary">
          Mã biên bản sự cố: <span className="font-mono font-semibold text-ink">{report}</span>
        </div>
      )}

      {frozen.length > 0 ? (
        <ul className="space-y-1.5">
          {frozen.map((id) => {
            const w = walletById.get(id);
            const name = walletDisplayName({ id, holderName: w?.holder_name ?? null });
            const suffix = walletPhoneSuffix(w?.phone ?? null);
            return (
              <li
                key={id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-surface px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="text-[13px] font-semibold text-ink">
                    {name}
                    {suffix && <span className="ml-1.5 font-mono text-xs font-normal text-ink-secondary">{suffix}</span>}
                  </span>
                  <span className="block font-mono text-[11px] text-ink-muted">{id}</span>
                </span>
                <Pill tone="danger">Đã khóa chiều tiền ra</Pill>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="type-caption text-ink-muted">Chưa có ví nào được ghi nhận là đã bị khóa.</p>
      )}

      <p className="type-caption text-ink-secondary">
        <span className="tabular-nums font-semibold text-ink">{frozen.length}</span> ví đã bị khóa chiều tiền ra. Ví nạn
        nhân và tài khoản được bảo vệ không bị ảnh hưởng. Việc khóa ví có thể mở lại sau khi xác minh xong.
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
        Về ticket gốc
      </Button>
    </Card>
  );
}

/** PB3 step 4 ("Kết quả và Audit log"): 6:4 split fitting one desktop viewport. */
export function SagaIncidentStep({ detail }: { detail: RunDetailResponse }) {
  const { closeWizard, setStepIndex } = useNavigation();
  const { run } = detail;
  const running = run.status === 'EXECUTING_SAGA';
  const notStarted = run.status === 'WAITING_HUMAN' || run.status === 'INVESTIGATING';
  const rejected = findApproval(detail, 'REJECTED') !== null && detail.sagaSteps.length === 0;

  useWizardGuard(running, RUNNING_GUARD);

  useWizardAction(
    notStarted
      ? { label: 'Về bước Xác nhận phong tỏa', onClick: () => setStepIndex(2) }
      : {
          label: FINISH_LABEL,
          onClick: closeWizard,
          disabled: running,
          disabledReason: running ? RUNNING_REASON : undefined,
        },
  );

  return (
    <StepGrid cols="6:4">
      <StepPane>
        {notStarted && !rejected && (
          <Card role="status" surface="subtle" className="type-caption text-ink-secondary">
            Chưa có lệnh khóa ví nào được thực hiện. Quay lại bước Xác nhận phong tỏa để Risk Ops Hội sở ký duyệt.
          </Card>
        )}

        {rejected && (
          <Card role="status" className="space-y-1 border-warning-border bg-warning-bg text-warning-text">
            <div className="type-card-label">Hồ sơ đã bị từ chối</div>
            <p className="type-caption">Không có ví nào bị khóa. Quyết định từ chối đã được ghi nhận vào Audit log.</p>
          </Card>
        )}

        <FreezeOutcomeCard detail={detail} />
        {run.parent_run_id && <ParentRunButton parentRunId={run.parent_run_id} />}
      </StepPane>

      <StepPane className="pb-12">
        <SagaProgressCard steps={detail.sagaSteps} />
        <ActivityLog logs={detail.auditLogs} />
      </StepPane>
    </StepGrid>
  );
}
