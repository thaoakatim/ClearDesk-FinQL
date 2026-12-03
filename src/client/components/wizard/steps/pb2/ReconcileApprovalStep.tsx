import { useRef, useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { ReconcileMatrixPanel } from '@client/components/case/playbooks/ReconcileFakeBillView';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction } from '../../wizard-controls';
import { ApprovalPanel } from './ApprovalPanel';
import { RejectConfirmModal } from './RejectConfirmModal';
import { latestReconcile, reconcileCaseOf, resolveApprovalAction } from './pb2-logic';

/** PB2 step 2 (Đối chiếu & Ký duyệt): 6:4 split with 3-way matrix on left, policy + approval on right. */
export function ReconcileApprovalStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, submitDecision } = useWorkspace();
  const { goNext } = useNavigation();
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const busyRef = useRef(false);

  const recon = latestReconcile(detail);
  const kase = reconcileCaseOf(recon, detail.policyEvaluation);
  const options = buildOptions(detail, actorRole);
  const action = resolveApprovalAction(detail, options, kase);

  const sendDecision = async (decision: 'APPROVED' | 'REJECTED') => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(decision === 'APPROVED' ? 'approve' : 'reject');
    setError(null);
    try {
      await submitDecision(detail.run.run_id, decision);
      setRejectOpen(false);
      goNext();
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không gửi được quyết định đối soát');
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  useWizardAction({
    label: action.label,
    onClick: action.mode === 'CONTINUE' ? goNext : () => void sendDecision('APPROVED'),
    loading: busy === 'approve',
    disabled: action.disabled || busy !== null,
    disabledReason: action.disabledReason,
  });

  return (
    <>
      <StepGrid cols="6:4">
        <StepPane>
          <ReconcileMatrixPanel detail={detail} />
        </StepPane>

        <StepPane className="pb-12">
          {detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} compact />}
          <ApprovalPanel
            detail={detail}
            busy={busy}
            error={error}
            onApprove={() => void sendDecision('APPROVED')}
            onOpenReject={() => setRejectOpen(true)}
          />
        </StepPane>
      </StepGrid>

      <RejectConfirmModal
        open={rejectOpen}
        submitting={busy === 'reject'}
        onClose={() => !busy && setRejectOpen(false)}
        onConfirm={() => void sendDecision('REJECTED')}
      />
    </>
  );
}
