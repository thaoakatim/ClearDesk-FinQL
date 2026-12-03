import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { Info, ShieldCheck } from 'lucide-react';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { EstateAdvisoryCard, EstateAssetInventoryCard } from '@client/components/case/estate/EstateAdvisoryCard';
import { EstateObligationsTable } from '@client/components/case/estate/EstateObligationsTable';
import { OutboxCopyBar } from '@client/components/case/estate/OutboxCopyBar';
import { OutboxList } from '@client/components/case/estate/OutboxList';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Card } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { notifyApiError, toApiError } from '@client/lib/api-error';
import { estatePhase2Child, permissionLock } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { DecisionFeedback } from './DecisionFeedback';
import { deriveHoldAction, isPhase1Done, isSagaRunning } from './pb4-step-state';
import { RejectControl } from './RejectControl';
import { useDecision } from './use-decision';

const SYNC_REASON = 'Đang đồng bộ trạng thái hồ sơ từ máy chủ…';

/**
 * PB4 step 2 ("Tạm khóa ví và thông báo gia đình"): 6:4 split fitting one desktop screen.
 * Left: 4-group asset/obligation inventory + HTKH advisory + compact policy checks.
 * Right: reversible hold approval card, execution progress, family outbox documents & reject control.
 */
export function HoldStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, openEstatePhase2 } = useWorkspace();
  const { goNext, closeWizard, openRun } = useNavigation();
  const decision = useDecision(detail.run.run_id);

  const options = buildOptions(detail, actorRole);
  const approve = options.find((o) => o.decision === 'APPROVED') ?? null;
  const reject = options.find((o) => o.decision === 'REJECTED') ?? null;
  const state = deriveHoldAction(detail, approve, permissionLock(actorRole, 'OPEN_ESTATE_PHASE2'));

  const running = isSagaRunning(detail);
  const sending = decision.sending !== null;
  const awaitingSync = state.kind === 'APPROVE' && decision.result !== null;
  const [openingPhase2, setOpeningPhase2] = useState(false);
  const loading = decision.sending === 'APPROVED' || running || awaitingSync || openingPhase2;
  const disabled = state.disabled || awaitingSync;
  const reason = awaitingSync ? SYNC_REASON : state.reason;

  useWizardGuard(sending || running, running ? 'Hệ thống đang tạm khóa ví' : 'Quyết định đang được gửi lên máy chủ');
  useWizardAction({
    label: state.label,
    disabled,
    disabledReason: reason ?? undefined,
    loading,
    canGoBack: !sending && !running,
    onClick: () => {
      switch (state.kind) {
        case 'PHASE2_OPEN':
          goNext();
          return;
        case 'GO_PHASE2_CHILD': {
          const child = estatePhase2Child(detail);
          if (child) openRun(child.run_id, 'estate-notary');
          return;
        }
        case 'OPEN_PHASE2':
          setOpeningPhase2(true);
          void openEstatePhase2(detail.run.run_id)
            .catch((err: unknown) => notifyApiError(toApiError(err), 'Không mở được bước chi trả thừa kế'))
            .finally(() => setOpeningPhase2(false));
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
  const outbox = detail.outbox ?? [];

  return (
    <StepGrid cols="6:4">
      <StepPane>
        <EstateObligationsTable advisory={detail.estateAdvisory} />
        <EstateAdvisoryCard advisory={detail.estateAdvisory} outbox={outbox} hideAssetTable />
        {detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} compact />}
      </StepPane>

      <StepPane className="pb-12">
        <EstateAssetInventoryCard advisory={detail.estateAdvisory} />
        <Card className="type-caption space-y-2.5">
          <div className="type-card-label flex items-center gap-2 text-ink">
            <ShieldCheck className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
            Tạm khóa ví để bảo vệ di sản (có thể mở lại)
          </div>
          <p className="text-ink-secondary">
            Khi ký duyệt, hệ thống tạm khóa chiều rút tiền của ví, tạm dừng trích nợ tự động, giữ riêng phần tranh chấp
            rồi mới phát hành giấy xác nhận số dư và thông báo gia đình. Nếu có bước lỗi, mọi thay đổi đều tự hoàn lại.
          </p>
          {(state.kind === 'OPEN_PHASE2' || state.kind === 'GO_PHASE2_CHILD') && (
            <p role="note" className="rounded-xl border border-info-border bg-info-bg px-3 py-2 text-info-text">
              Việc tạm khóa ví đã xong. Bước chi trả thừa kế được xử lý trong một ticket riêng liên kết với hồ sơ này:
              cần văn bản công chứng, HTKH tuyến dưới trình và Hội sở ký duyệt.
            </p>
          )}
          {state.kind === 'PHASE2_OPEN' && !phase1Done && (
            <p role="note" className="rounded-xl border border-info-border bg-info-bg px-3 py-2 text-info-text">
              Văn bản công chứng đã được xác nhận. Bạn có thể bấm Tiếp tục để sang phần thẩm định và chi trả thừa kế.
            </p>
          )}
          <DecisionFeedback controller={decision} reason={reason} />
        </Card>

        <SagaProgressCard steps={detail.sagaSteps} />

        <div className="type-caption flex items-start gap-2 rounded-xl border border-info-border bg-info-bg px-3 py-2 text-info-text">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>Văn bản gửi gia đình chỉ chuyển sang trạng thái &quot;Đã phát hành&quot; sau khi hoàn tất 3 bước đầu.</p>
        </div>

        <OutboxList entries={outbox} />
        <OutboxCopyBar entries={outbox} />

        {canReject && (
          <RejectControl
            lock={null}
            busy={sending}
            consequence="Hồ sơ kết thúc và đóng lại, ví và các khoản trích nợ giữ nguyên trạng thái ban đầu."
            onConfirm={() => void decision.submit('REJECTED')}
          />
        )}
      </StepPane>
    </StepGrid>
  );
}
