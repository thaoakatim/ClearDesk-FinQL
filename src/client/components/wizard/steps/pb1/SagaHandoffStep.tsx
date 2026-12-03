import { useEffect } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Activity, RotateCcw } from 'lucide-react';
import { HandoffLauncherPanel } from '@client/components/case/playbooks/ConsolidationView';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Button, Card } from '@client/components/ui';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { explainErrorCode } from '@client/lib/copy/error-explainer';
import { compensationLabel, sagaStepShortLabel } from '@client/lib/copy/saga-labels';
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

function RollbackCard({ summary, onOpenTrace }: { summary: RollbackSummary; onOpenTrace: () => void }) {
  const errCode = summary.failedStep?.errorCode ?? null;
  const explained = errCode ? explainErrorCode(errCode) : null;
  const stepName = summary.failedStep ? sagaStepShortLabel(summary.failedStep.actionName) : null;

  const causeText = summary.viaExpiry
    ? 'Liên kết xác thực của khách hàng đã hết thời hạn 30 phút nên hệ thống tự động hoàn lại toàn bộ bước đã làm để đưa hai ví về trạng thái ban đầu.'
    : explained
      ? `${summary.failedStep ? `Bước ${summary.failedStep.stepIndex} (${stepName}) gặp sự cố: ` : ''}${explained.cause}`
      : 'Một bước thực hiện gặp sự cố nên hệ thống đã hoàn lại toàn bộ để giữ hai ví nguyên vẹn như ban đầu.';

  const whatDone =
    summary.compensated.length > 0
      ? summary.compensated
          .map((s) => `Bước ${s.stepIndex}: ${compensationLabel(s.compensateAction)}`)
          .join('; ')
      : 'Chưa có thay đổi nào cần hoàn lại trên số dư và liên kết ngân hàng.';

  const nextActionText = summary.viaExpiry
    ? 'Hai ví vẫn nguyên vẹn. Nếu khách vẫn muốn hợp nhất, hãy tạo một ticket mới và hướng dẫn khách xác thực trong vòng 30 phút.'
    : explained?.nextStep ?? 'Vui lòng kiểm tra lại nguyên nhân hoặc mở ticket mới sau khi khắc phục.';

  return (
    <Card
      role="alert"
      padding="sm"
      className="type-caption space-y-2.5 border-danger-border! bg-danger-bg!"
      aria-label="Kết quả hoàn lại các bước"
    >
      <div className="type-card-label flex items-center gap-1.5 text-danger-text">
        <RotateCcw aria-hidden="true" className="size-4 text-danger-solid" />
        Hệ thống đã dừng và hoàn lại như ban đầu
      </div>

      <div className="space-y-1.5 text-ink">
        <p>
          <span className="font-semibold">Nguyên nhân: </span>
          {causeText}
        </p>
        <p>
          <span className="font-semibold">Đã hoàn lại: </span>
          {whatDone}
        </p>
        <p>
          <span className="font-semibold">Việc nên làm: </span>
          {nextActionText}
        </p>
        {errCode && (
          <p className="text-ink-muted">
            Mã lỗi tham chiếu: <code className="font-mono text-[11px] font-semibold text-danger-text">{errCode}</code>
          </p>
        )}
      </div>

      <Button variant="outline" size="sm" leftIcon={<Activity aria-hidden="true" className="size-3.5" />} onClick={onOpenTrace}>
        Xem chi tiết trong Tasks &amp; Audit log
      </Button>
    </Card>
  );
}

/** Status banner above the step progress card in plain Vietnamese. */
function StepStatusNotice({ gate, runStatus }: { gate: SagaGate; runStatus: RunDetailResponse['run']['status'] }) {
  switch (gate.kind) {
    case 'not-started':
      return (
        <StepNotice tone="warning" title="Chưa thực hiện các bước hợp nhất">
          {gate.reason}
        </StepNotice>
      );
    case 'starting':
    case 'running':
      return (
        <StepNotice tone="info" busy title="Hệ thống đang thực hiện lần lượt từng bước">
          Mỗi bước chỉ chạy sau khi bước trước thành công. Màn hình tự cập nhật, bạn không cần tải lại.
        </StepNotice>
      );
    case 'waiting-customer':
      return (
        <StepNotice tone="info" title="Đã chuẩn bị xong ví, đang chờ khách xác thực SĐT mới">
          Khách cần xác thực trong vòng 30 phút qua liên kết ở cột bên phải. Nếu quá hạn hoặc bấm mô phỏng hết hạn, hệ thống sẽ hoàn lại hai ví như ban đầu.
        </StepNotice>
      );
    case 'expiring':
      return (
        <StepNotice tone="warning" busy title="Liên kết xác thực đã hết hạn">
          Hệ thống đang hoàn lại các bước đã làm để giữ hai ví nguyên vẹn. Nút Tiếp tục sẽ mở lại ngay khi hoàn tất.
        </StepNotice>
      );
    case 'completed':
      return (
        <StepNotice tone="success" title="Đã hoàn tất hợp nhất ví">
          Khách hàng đã xác thực số điện thoại mới và hệ thống đã hoàn tất mọi bước.
        </StepNotice>
      );
    case 'rejected':
      return (
        <StepNotice tone="info" title="Hồ sơ đã bị từ chối">
          Nhân viên đã từ chối ở bước ký duyệt nên hai ví được giữ nguyên. Bấm Tiếp tục để xem kết quả và Audit log.
        </StepNotice>
      );
    case 'rolled-back':
      return null;
    case 'other':
      return (
        <StepNotice tone="warning" title={`Ticket đang ở trạng thái "${RUN_STATUS_LABELS[runStatus]}"`}>
          {gate.reason}
        </StepNotice>
      );
  }
}

/**
 * PB1 Step 3 ("Thực hiện và khách xác thực"): 6:4 split fitting one desktop viewport (`desk:`).
 * Left: plain-Vietnamese status & rollback guidance, plus live step progress card.
 * Right: compact customer new-phone verification portal launcher with bottom dock clearance (`pb-12`).
 */
export function SagaHandoffStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext, openTraceScreen } = useNavigation();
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

  const token = handoff?.demo_handoff_token ?? handoffTokenByRun[runId] ?? null;
  const offerable = token !== null && handoff?.status === 'PENDING' && run.status === 'WAITING_CUSTOMER';
  useEffect(() => {
    if (!offerable || token === null) return;
    if (!consumeHandoffOffer(runId)) return;
    if (handoffTokenOpen !== token) setHandoffTokenOpen(token);
  }, [offerable, token, runId, handoffTokenOpen, setHandoffTokenOpen]);

  const rollback = gate.kind === 'rolled-back' ? summarizeRollback(sagaSteps, detail.auditLogs, handoff?.status ?? null) : null;

  return (
    <StepGrid cols="6:4">
      <StepPane as="section" aria-label="Tiến độ thực hiện và hoàn lại">
        {rollback && <RollbackCard summary={rollback} onOpenTrace={openTraceScreen} />}
        <StepStatusNotice gate={gate} runStatus={run.status} />
        {handoff?.status === 'LOCKED_FRAUD' && (
          <StepNotice tone="danger" role="alert" title="Liên kết xác thực bị khóa do nhập sai nhiều lần">
            Hệ thống đã khóa liên kết sau các lần khách xác thực sai để bảo vệ tài khoản. Cần kiểm tra lại với khách hàng.
          </StepNotice>
        )}
        <SagaProgressCard steps={sagaSteps} />
      </StepPane>

      <StepPane as="aside" aria-label="Khách xác thực số điện thoại mới" className="pb-12">
        <HandoffLauncherPanel detail={detail} />
      </StepPane>
    </StepGrid>
  );
}
