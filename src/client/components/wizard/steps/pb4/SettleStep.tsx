import type { RunDetailResponse } from '@shared/types';
import { ROLE_LABELS } from '@shared/types';
import { STAFF_PERSONAS, findPersona } from '@shared/personas';
import { CheckCircle2, UserCog } from 'lucide-react';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { EstateSettlePanel } from '@client/components/case/playbooks/EstateSettlementView';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { RoleBadge } from '@client/components/common/RoleBadge';
import { Button, Card } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { DecisionFeedback } from './DecisionFeedback';
import { deriveSettleAction, isSagaRunning, pickSwitchPersonaId, policyBlockers } from './pb4-step-state';
import { RejectControl } from './RejectControl';
import { useDecision } from './use-decision';

const SYNC_REASON = 'Đang đồng bộ trạng thái hồ sơ từ máy chủ…';

/**
 * PB4 step 4 (Pha 2 · Duyệt dọc & Tất toán): Tier 1 `SUBMIT_TO_HQ_LEGAL`, then a different Tier 2 persona signs
 * `APPROVED`. The primary action follows the active persona; after the Saga closes the estate it ends the wizard.
 */
export function SettleStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, persona, switchPersona } = useWorkspace();
  const { closeWizard } = useNavigation();
  const decision = useDecision(detail.run.run_id);

  const options = buildOptions(detail, actorRole);
  const submitOption = options.find((o) => o.decision === 'SUBMIT_TO_HQ_LEGAL') ?? null;
  const signOption = options.find((o) => o.decision === 'APPROVED') ?? null;
  const rejectOption = options.find((o) => o.decision === 'REJECTED') ?? null;
  const state = deriveSettleAction(detail, submitOption, signOption);

  const sagaRunning = isSagaRunning(detail);
  const sending = decision.sending !== null;
  // The response arrived but the run detail has not caught up yet: do not offer the same decision again.
  const awaitingSync = (state.kind === 'SUBMIT' || state.kind === 'SIGN') && decision.result !== null;
  const loading = sending || sagaRunning || awaitingSync;
  const disabled = state.disabled || awaitingSync;
  const reason = awaitingSync ? SYNC_REASON : state.reason;

  useWizardGuard(sending || sagaRunning, sagaRunning ? 'Saga tất toán đang chạy' : 'Quyết định đang được gửi lên máy chủ');
  useWizardAction({
    label: state.label,
    disabled,
    disabledReason: reason ?? undefined,
    loading,
    canGoBack: !sending && !sagaRunning,
    onClick: () => {
      if (state.kind === 'SETTLED' || state.kind === 'REJECTED') {
        closeWizard();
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

  return (
    <div className="space-y-3">
      {blocked && detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} />}
      <EstateSettlePanel detail={detail} />

      <Card className="type-caption space-y-3">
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
          Maker-checker: HTKH Tier 1 trình hồ sơ, sau đó một nhân sự Hội sở Tier 2 khác ký duyệt giải ngân. Một persona
          không được vừa trình vừa ký. Ký duyệt kích hoạt Saga tất toán và không thể hoàn tác.
        </p>
        {state.kind === 'SETTLED' && (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-success-border bg-success-bg px-3 py-2 text-success-text">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Di sản đã tất toán (CLOSED_ESTATE_SETTLED). Thông báo tất toán được phát hành ở Saga Step 4 và ví đã đóng,
              không thể hoàn tác.
            </span>
          </div>
        )}
        {switchTarget && state.switchTo && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle px-3 py-2">
            <span className="text-ink-secondary">
              Bước tiếp theo cần {ROLE_LABELS[state.switchTo].title}.
            </span>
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
              ? 'Hội sở từ chối ký duyệt: run kết thúc, Saga tất toán không chạy và không có khoản nào được giải ngân.'
              : 'HTKH từ chối trình Hội sở: run kết thúc, Saga tất toán không chạy và không có khoản nào được giải ngân.'
          }
          onConfirm={() => void decision.submit('REJECTED')}
        />
      )}

      <ActivityLog logs={detail.auditLogs} limit={10} />
    </div>
  );
}
