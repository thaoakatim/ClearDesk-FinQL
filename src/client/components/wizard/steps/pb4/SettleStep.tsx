import { useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { ROLE_LABELS } from '@shared/types';
import { STAFF_PERSONAS, findPersona } from '@shared/personas';
import { CheckCircle2, Info, UserCog } from 'lucide-react';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { EstateApprovalFlow } from '@client/components/case/estate/EstateApprovalFlow';
import { EstateSettlementSummary } from '@client/components/case/estate/EstateSettlementSummary';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { RoleBadge } from '@client/components/common/RoleBadge';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Button, Card } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { notifyApiError, toApiError } from '@client/lib/api-error';
import { estatePhase2Child } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { DecisionFeedback } from './DecisionFeedback';
import { deriveSettleAction, isSagaRunning, pickSwitchPersonaId, policyBlockers } from './pb4-step-state';
import { RejectControl } from './RejectControl';
import { useDecision } from './use-decision';

const SYNC_REASON = 'Đang đồng bộ trạng thái hồ sơ từ máy chủ…';

/**
 * PB4 step 4 ("Duyệt chi trả và đóng ví"): 6:4 split fitting one desktop viewport.
 * Left: two-person approval flow (HTKH submits, Hội sở signs) + settlement summary.
 * Right: active staff role card + execution progress + reject control + Audit log.
 */
export function SettleStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, persona, switchPersona, openEstatePhase2 } = useWorkspace();
  const { closeWizard, openRun } = useNavigation();
  const [openingPhase2, setOpeningPhase2] = useState(false);
  const decision = useDecision(detail.run.run_id);

  const options = buildOptions(detail, actorRole);
  const submitOption = options.find((o) => o.decision === 'SUBMIT_TO_HQ_LEGAL') ?? null;
  const signOption = options.find((o) => o.decision === 'APPROVED') ?? null;
  const rejectOption = options.find((o) => o.decision === 'REJECTED') ?? null;
  const state = deriveSettleAction(detail, submitOption, signOption);

  const running = isSagaRunning(detail);
  const sending = decision.sending !== null;
  const awaitingSync = (state.kind === 'SUBMIT' || state.kind === 'SIGN') && decision.result !== null;
  const loading = sending || running || awaitingSync || openingPhase2;
  const disabled = state.disabled || awaitingSync;
  const reason = awaitingSync ? SYNC_REASON : state.reason;

  useWizardGuard(sending || running, running ? 'Hệ thống đang tất toán di sản' : 'Quyết định đang được gửi lên máy chủ');
  useWizardAction({
    label: state.label,
    disabled,
    disabledReason: reason ?? undefined,
    loading,
    canGoBack: !sending && !running,
    onClick: () => {
      if (state.kind === 'SETTLED' || state.kind === 'REJECTED') {
        closeWizard();
        return;
      }
      if (state.kind === 'GO_PHASE2_CHILD') {
        const child = estatePhase2Child(detail);
        if (child) openRun(child.run_id, 'estate-notary');
        return;
      }
      if (state.kind === 'OPEN_PHASE2') {
        setOpeningPhase2(true);
        void openEstatePhase2(detail.run.run_id)
          .catch((err: unknown) => notifyApiError(toApiError(err), 'Không mở được bước chi trả thừa kế'))
          .finally(() => setOpeningPhase2(false));
        return;
      }
      if (state.decision) void decision.submit(state.decision);
    },
  });

  const switchPersonaId = state.switchTo ? pickSwitchPersonaId(state.switchTo, persona.id, STAFF_PERSONAS) : null;
  const switchTarget = switchPersonaId ? findPersona(switchPersonaId) : undefined;
  const canReject =
    (state.kind === 'SUBMIT' || state.kind === 'SIGN') && rejectOption !== null && rejectOption.roleAllowed && !awaitingSync;
  const blocked = policyBlockers(detail).length > 0;
  const needPhase2Child = state.kind === 'OPEN_PHASE2' || state.kind === 'GO_PHASE2_CHILD';

  return (
    <StepGrid cols="6:4">
      <StepPane>
        {needPhase2Child && (
          <div
            role="note"
            className="type-caption flex items-start gap-2 rounded-xl border border-info-border bg-info-bg px-3 py-2.5 text-info-text"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Bạn đang xem hồ sơ tạm khóa ví (đã hoàn tất). Bấm nút bên dưới để{' '}
              {state.kind === 'GO_PHASE2_CHILD' ? 'chuyển sang hồ sơ chi trả thừa kế' : 'mở hồ sơ chi trả thừa kế mới'} và
              xác nhận văn bản công chứng trước khi trình Hội sở.
            </p>
          </div>
        )}
        {blocked && detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} compact />}
        <EstateApprovalFlow detail={detail} role={actorRole} />
        <EstateSettlementSummary detail={detail} />
      </StepPane>

      <StepPane className="pb-12">
        <Card className="type-caption space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="type-card-label flex items-center gap-2 text-ink">
              <UserCog className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
              Người thao tác hiện tại
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-ink">{persona.displayName}</span>
              <RoleBadge role={actorRole} />
            </div>
          </div>
          <p className="text-ink-secondary">
            Quy trình hai người kiểm soát: HTKH tuyến dưới trình hồ sơ, sau đó một nhân sự Risk Ops Hội sở khác ký duyệt
            giải ngân. Sau khi ký duyệt, ví sẽ đóng vĩnh viễn và không thể hoàn tác.
          </p>
          {state.kind === 'SETTLED' && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-success-border bg-success-bg px-3 py-2 text-success-text"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Di sản đã được tất toán xong, thông báo đã gửi gia đình và ví đã đóng vĩnh viễn.</span>
            </div>
          )}
          {switchTarget && state.switchTo && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle px-3 py-2">
              <span className="text-ink-secondary">Bước tiếp theo cần {ROLE_LABELS[state.switchTo].title}.</span>
              <Button variant="secondary-brand" size="md" onClick={() => switchPersona(switchTarget.id)}>
                Chuyển sang {switchTarget.displayName} · {ROLE_LABELS[state.switchTo].title}
              </Button>
            </div>
          )}
          <DecisionFeedback controller={decision} reason={state.kind === 'SETTLED' ? null : reason} />
        </Card>

        <SagaProgressCard steps={detail.sagaSteps} />

        {canReject && (
          <RejectControl
            lock={null}
            busy={sending}
            consequence={
              state.kind === 'SIGN'
                ? 'Hội sở từ chối ký duyệt: hồ sơ đóng lại và không có khoản nào được giải ngân.'
                : 'HTKH từ chối trình Hội sở: hồ sơ đóng lại và không có khoản nào được giải ngân.'
            }
            onConfirm={() => void decision.submit('REJECTED')}
          />
        )}

        <ActivityLog logs={detail.auditLogs} limit={10} />
      </StepPane>
    </StepGrid>
  );
}
