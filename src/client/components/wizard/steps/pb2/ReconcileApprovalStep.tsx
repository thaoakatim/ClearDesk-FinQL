import { useRef, useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { buildOptions, pickPrimaryOption, type DecisionOption } from '@client/components/case/ApprovalBar';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { ReconcileMatrixPanel } from '@client/components/case/playbooks/ReconcileFakeBillView';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import type { ApprovalDecision } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { useWizardAction, useWizardGuard } from '../../wizard-controls';
import { ApprovalPanel, type DecisionResult } from './ApprovalPanel';
import { latestReconcile, reconcileCaseOf, resolveApprovalAction } from './pb2-logic';
import { RejectConfirmModal } from './RejectConfirmModal';

/**
 * PB2 step 2: 3-way matrix, policy, AI decision brief and the approval. The primary button of the action bar
 * signs `APPROVED` (permission `APPROVE_PB2`, same `can()` as the server) and moves on to the Saga step;
 * `Từ chối` is a secondary button with a confirmation modal.
 */
export function ReconcileApprovalStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  const { actorRole, submitDecision } = useWorkspace();
  const [sending, setSending] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<DecisionResult | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  // Synchronous guard: two clicks in the same frame must not send two decisions.
  const inFlightRef = useRef(false);

  const runId = detail.run.run_id;
  const options = buildOptions(detail, actorRole);
  const primary = pickPrimaryOption(options);
  const caseKind = reconcileCaseOf(latestReconcile(detail), detail.policyEvaluation);
  const action = resolveApprovalAction(detail, options, caseKind);
  const rejectOption = options.find((o) => o.decision === 'REJECTED') ?? null;

  useWizardGuard(sending !== null, 'Quyết định đang được gửi lên máy chủ');

  /** Returns true when the server recorded the decision. */
  const decide = async (option: DecisionOption): Promise<boolean> => {
    if (inFlightRef.current || option.lock || option.done || detail.run.status !== 'WAITING_HUMAN') return false;
    inFlightRef.current = true;
    setSending(option.decision);
    setError(null);
    setResult(null);
    try {
      const response = await submitDecision(runId, option.decision);
      setResult({ decision: option.decision, response });
      return true;
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, `Không gửi được quyết định "${option.label}"`);
      return false;
    } finally {
      inFlightRef.current = false;
      setSending(null);
    }
  };

  useWizardAction({
    label: action.label,
    disabled: action.disabled,
    disabledReason: action.disabledReason,
    loading: sending !== null,
    onClick: async () => {
      if (action.mode === 'CONTINUE') {
        goNext();
        return;
      }
      if (action.mode !== 'APPROVE' || !action.option) return;
      if (await decide(action.option)) goNext();
    },
  });

  const confirmReject = async () => {
    if (!rejectOption) return;
    setRejectOpen(false);
    await decide(rejectOption);
  };

  return (
    <div className="space-y-3">
      <ReconcileMatrixPanel detail={detail} />
      {detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} />}
      <DecisionBriefCard ticket={detail.ticket} />
      <ApprovalPanel
        detail={detail}
        caseKind={caseKind}
        options={options}
        primary={primary}
        sending={sending}
        result={result}
        error={error}
        onReject={() => setRejectOpen(true)}
      />
      <RejectConfirmModal
        open={rejectOpen}
        busy={sending !== null}
        onConfirm={() => void confirmReject()}
        onCancel={() => setRejectOpen(false)}
      />
    </div>
  );
}
