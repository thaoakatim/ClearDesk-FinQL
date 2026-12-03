import { useEffect } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { RotateCcw } from 'lucide-react';
import { HandoffLauncherPanel } from '@client/components/case/playbooks/ConsolidationView';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { Card, Pill } from '@client/components/ui';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { findApproval, RUN_STATUS_LABELS } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { consumeHandoffOffer } from './handoff-offer';
import {
  CONTINUE_LABEL,
  resolveSagaGate,
  SAGA_RUNNING_REASON,
  summarizeRollback,
  type RollbackSummary,
  type SagaGate,
} from './pb1-rules';
import { StepNotice } from './StepNotice';

function RollbackCard({ summary }: { summary: RollbackSummary }) {
  return (
    <Card role="alert" className="type-caption space-y-2.5 border-danger-border! bg-danger-bg!" aria-label="Kết quả hoàn nguyên Saga">
      <div className="type-card-label flex items-center gap-1.5 text-danger-text">
        <RotateCcw aria-hidden="true" className="size-4 text-danger-solid" />
        Saga đã hoàn nguyên (Rollback)
        <Pill tone="danger" className="font-mono">
          ROLLED_BACK
        </Pill>
      </div>

      <p className="text-ink">
        {summary.viaExpiry
          ? 'Phiên bàn giao khách hàng đã hết hạn (TTL 30 phút hoặc Expire Now), nên các bước đã chạy được hoàn nguyên theo thứ tự ngược để đưa hai ví về trạng thái ban đầu.'
          : 'Một bước của Saga gặp lỗi, nên các bước đã chạy được hoàn nguyên theo thứ tự ngược để đưa hai ví về trạng thái ban đầu.'}{' '}
        Hồ sơ quay lại trạng thái chờ nhân viên quyết định.
      </p>

      {summary.failedStep && (
        <div className="rounded-xl border border-danger-border bg-surface px-3 py-2">
          <div className="text-ink-muted">Bước gặp lỗi</div>
          <div className="font-mono text-ink">
            Step {summary.failedStep.stepIndex}: {summary.failedStep.actionName}
          </div>
          {summary.failedStep.errorCode && (
            <code className="font-mono text-[11px] font-semibold text-danger-text">{summary.failedStep.errorCode}</code>
          )}
        </div>
      )}

      {summary.compensated.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold text-ink">Thứ tự hoàn nguyên (ngược)</div>
          <ol className="space-y-1">
            {summary.compensated.map((step) => (
              <li key={step.stepIndex} className="flex flex-wrap items-center gap-1.5 rounded-xl border border-warning-border bg-warning-bg px-3 py-1.5">
                <span className="font-mono text-ink">
                  Step {step.stepIndex}: {step.actionName}
                </span>
                {step.compensateAction && <Pill tone="warning" className="font-mono">↩ {step.compensateAction}</Pill>}
                <Pill tone="warning" className="font-mono">
                  COMPENSATED
                </Pill>
              </li>
            ))}
          </ol>
        </div>
      )}

      {summary.reason && (
        <div className="text-ink-muted">
          Lý do ghi nhật ký: <span className="font-mono">{summary.reason}</span>
        </div>
      )}
    </Card>
  );
}

/** Status banner under the Saga card: what the Saga is doing and what the user can do next. */
function SagaStatusNotice({ gate, runStatus }: { gate: SagaGate; runStatus: RunDetailResponse['run']['status'] }) {
  switch (gate.kind) {
    case 'not-started':
      return (
        <StepNotice tone="warning" title="Saga chưa chạy">
          {gate.reason}
        </StepNotice>
      );
    case 'starting':
    case 'running':
      return (
        <StepNotice tone="info" busy title="Saga đang chạy tuần tự">
          Từng bước chỉ chạy sau khi bước trước thành công. Tiến trình cập nhật theo thời gian thực, bạn không cần tải lại.
        </StepNotice>
      );
    case 'waiting-customer':
      return (
        <StepNotice tone="info" title="Pha 1 hoàn tất, đang chờ khách hàng">
          Khách hàng xác thực số điện thoại mới trong cổng bàn giao (TTL 30 phút). Quá hạn hoặc bấm Expire Now thì Saga hoàn
          nguyên. Bạn có thể bấm Tiếp tục để xem kết quả hiện tại.
        </StepNotice>
      );
    case 'expiring':
      return (
        <StepNotice tone="warning" busy title="Phiên bàn giao đã hết hạn">
          Saga đang hoàn nguyên theo thứ tự ngược. Nút Tiếp tục sẽ mở khi run chuyển sang ROLLED_BACK.
        </StepNotice>
      );
    case 'completed':
      return (
        <StepNotice tone="success" title="Saga hoàn tất">
          Khách hàng đã xác thực và Saga đã chạy xong các bước Pha 2.
        </StepNotice>
      );
    case 'rejected':
      return (
        <StepNotice tone="info" title="Hồ sơ đã bị từ chối">
          Quyết định Từ chối kết thúc run nên Saga hợp nhất ví không chạy. Bấm Tiếp tục để xem kết quả và nhật ký kiểm toán.
        </StepNotice>
      );
    case 'rolled-back':
      return null;
    case 'other':
      return (
        <StepNotice tone="warning" title={`Run ở trạng thái ${RUN_STATUS_LABELS[runStatus]}`}>
          {gate.reason}
        </StepNotice>
      );
  }
}

/**
 * PB1 step 3: live Saga progress and the Customer Handoff launcher. Holds the exit guard while the Saga works;
 * `Tiếp tục` opens once the run reaches WAITING_CUSTOMER, COMPLETED or ROLLED_BACK.
 */
export function SagaHandoffStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  const { handoffTokenByRun, handoffTokenOpen, setHandoffTokenOpen } = useWorkspace();
  const { run, sagaSteps, customerHandoff: handoff } = detail;
  const runId = run.run_id;

  const approved = findApproval(detail, 'APPROVED') !== null;
  const rejected = findApproval(detail, 'REJECTED') !== null;
  const gate = resolveSagaGate({
    runStatus: run.status,
    approved,
    rejected,
    handoffStatus: handoff?.status ?? null,
  });

  useWizardGuard(gate.running, SAGA_RUNNING_REASON);
  useWizardAction({
    label: CONTINUE_LABEL,
    onClick: goNext,
    disabled: !gate.canContinue,
    disabledReason: gate.reason,
  });

  // Offer the customer portal once after the approval that created it (marked by step 2).
  const token = handoff?.demo_handoff_token ?? handoffTokenByRun[runId] ?? null;
  const offerable = token !== null && handoff?.status === 'PENDING' && run.status === 'WAITING_CUSTOMER';
  useEffect(() => {
    if (!offerable || token === null) return;
    if (!consumeHandoffOffer(runId)) return;
    if (handoffTokenOpen !== token) setHandoffTokenOpen(token);
  }, [offerable, token, runId, handoffTokenOpen, setHandoffTokenOpen]);

  const rollback = gate.kind === 'rolled-back' ? summarizeRollback(sagaSteps, detail.auditLogs, handoff?.status ?? null) : null;

  return (
    <div className="space-y-3">
      {rollback && <RollbackCard summary={rollback} />}
      <SagaStatusNotice gate={gate} runStatus={run.status} />
      {handoff?.status === 'LOCKED_FRAUD' && (
        <StepNotice tone="danger" role="alert" title="Phiên bàn giao bị khóa nghi gian lận">
          Hệ thống đã khóa cổng khách hàng sau các lần xác thực sai. Cần nhân viên rà soát trước khi tiếp tục.
        </StepNotice>
      )}
      <SagaProgressCard steps={sagaSteps} />
      <HandoffLauncherPanel detail={detail} />
    </div>
  );
}
