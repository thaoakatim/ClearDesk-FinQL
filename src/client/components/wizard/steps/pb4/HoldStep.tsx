import type { RunDetailResponse } from '@shared/types';
import { ShieldCheck } from 'lucide-react';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { EstateHoldPanel } from '@client/components/case/playbooks/EstateSettlementView';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { Card } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { DecisionFeedback } from './DecisionFeedback';
import { deriveHoldAction, isPhase1Done, isSagaRunning } from './pb4-step-state';
import { RejectControl } from './RejectControl';
import { useDecision } from './use-decision';

const SYNC_REASON = 'Đang đồng bộ trạng thái Saga Pha 1 từ máy chủ…';

/**
 * PB4 step 2 (Pha 1 · Bảo vệ Di sản): 1-click Phase 1 approval, then the Saga and the Outbox. Once the Saga has
 * released the documents (or Phase 2 is already open) the primary action moves to step 3 locally; there is no endpoint.
 */
export function HoldStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole } = useWorkspace();
  const { goNext, closeWizard } = useNavigation();
  const decision = useDecision(detail.run.run_id);

  const options = buildOptions(detail, actorRole);
  const approve = options.find((o) => o.decision === 'APPROVED') ?? null;
  const reject = options.find((o) => o.decision === 'REJECTED') ?? null;
  const state = deriveHoldAction(detail, approve);

  const sagaRunning = isSagaRunning(detail);
  const sending = decision.sending !== null;
  // The response arrived but the run detail has not caught up yet: do not offer the approval a second time.
  const awaitingSync = state.kind === 'APPROVE' && decision.result !== null;
  const loading = decision.sending === 'APPROVED' || sagaRunning || awaitingSync;
  const disabled = state.disabled || awaitingSync;
  const reason = awaitingSync ? SYNC_REASON : state.reason;

  useWizardGuard(sending || sagaRunning, sagaRunning ? 'Saga Pha 1 đang chạy' : 'Quyết định đang được gửi lên máy chủ');
  useWizardAction({
    label: state.label,
    disabled,
    disabledReason: reason ?? undefined,
    loading,
    canGoBack: !sending && !sagaRunning,
    onClick: () => {
      switch (state.kind) {
        case 'PHASE1_DONE':
        case 'PHASE2_OPEN':
          goNext();
          return;
        case 'REJECTED':
          closeWizard();
          return;
        case 'APPROVE':
          void decision.submit('APPROVED');
          return;
        default:
          return;
      }
    },
  });

  const canReject =
    state.kind === 'APPROVE' && reject !== null && reject.roleAllowed && reject.lock === null && !awaitingSync;
  const phase1Done = isPhase1Done(detail);

  return (
    <div className="space-y-3">
      {detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} />}
      <DecisionBriefCard ticket={detail.ticket} />

      <Card className="type-caption space-y-2.5">
        <div className="type-card-label flex items-center gap-2 text-ink">
          <ShieldCheck className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Ký duyệt Phong tỏa Pha 1 (có thể hoàn nguyên)
        </div>
        <p className="text-ink-secondary">
          Một lần ký chạy Saga tuần tự 4 bước: phong tỏa ví (FROZEN_ESTATE_HOLD), tạm dừng trích nợ tự động, giữ khoản vay
          và tranh chấp, rồi phát hành Outbox. Giấy xác nhận số dư chính thức và Thông báo Gia đình chỉ được phát hành ở
          Saga Step 4, sau khi Step 1–3 SUCCEEDED. Nếu một bước lỗi, hệ thống hoàn nguyên theo thứ tự ngược và không phát
          hành văn bản nào.
        </p>
        {state.kind === 'PHASE2_OPEN' && !phase1Done && (
          <p role="note" className="rounded-xl border border-info-border bg-info-bg px-3 py-2 text-info-text">
            Văn bản công chứng đã được xác nhận nên hồ sơ đang ở Pha 2. Pha 1 chưa chạy trên run này; bạn có thể tiếp tục
            sang Pha 2.
          </p>
        )}
        <DecisionFeedback controller={decision} reason={reason} />
      </Card>

      <SagaProgressCard steps={detail.sagaSteps} />
      <EstateHoldPanel detail={detail} />

      {canReject && (
        <RejectControl
          lock={null}
          busy={sending}
          consequence="Run kết thúc ở trạng thái COMPLETED, ticket được đóng và Saga phong tỏa không chạy. Ví và các khoản trích nợ giữ nguyên."
          onConfirm={() => void decision.submit('REJECTED')}
        />
      )}
    </div>
  );
}
