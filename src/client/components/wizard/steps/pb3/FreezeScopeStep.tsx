import { useCallback, useMemo, useRef, useState } from 'react';
import type { MoneyTrailGraph, RunDetailResponse } from '@shared/types';
import { can } from '@shared/permissions';
import { personaDisplayName } from '@shared/personas';
import { XCircle } from 'lucide-react';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { FreezeScopePanel } from '@client/components/case/playbooks/MoneyTrailGraphView';
import { deriveFreezeScope } from '@client/components/case/playbooks/money-trail-model';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { Button, Card } from '@client/components/ui';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatDateTime } from '@client/lib/format';
import { findApproval, isMoneyTrailPayload, latestFinqlPayload, type ApprovalDecision } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { NotFrozenCard, RejectFreezeModal, Tier2Prompt } from './FreezeGateCards';
import { evaluateFreezeGate, traceState } from './pb3-logic';

type FreezeDecision = Extract<ApprovalDecision, 'APPROVED' | 'REJECTED'>;

const IN_FLIGHT_REASON = 'Đang gửi quyết định phong tỏa. Rời đi bây giờ có thể làm mất kết quả.';

/** Latest decision already on the run, so a reopened step explains why the freeze button is gone. */
function DecisionRecord({ detail }: { detail: RunDetailResponse }) {
  const rejected = findApproval(detail, 'REJECTED');
  const approved = findApproval(detail, 'APPROVED');
  const record = approved ?? rejected;
  if (!record) return null;
  const isApproved = record === approved;
  return (
    <div
      role="status"
      className={
        isApproved
          ? 'type-caption rounded-xl border border-success-border bg-success-bg px-3 py-2 text-success-text'
          : 'type-caption rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-warning-text'
      }
    >
      {isApproved ? 'Đã kích hoạt phong tỏa' : 'Đã từ chối phong tỏa'} bởi{' '}
      <span className="font-semibold">{personaDisplayName(record.approver_id)}</span> lúc {formatDateTime(record.signed_at)} ·{' '}
      <span className="break-all font-mono">{record.approval_id}</span>
    </div>
  );
}

/** PB3 step 2: freeze scope, policy, brief and the Tier 2 emergency-freeze decision (the only danger-toned primary). */
export function FreezeScopeStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, persona, switchPersona, submitDecision } = useWorkspace();
  const { goNext } = useNavigation();
  const [sending, setSending] = useState<FreezeDecision | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const inFlightRef = useRef(false);

  const runId = detail.run.run_id;
  const graph = latestFinqlPayload(detail, isMoneyTrailPayload) as unknown as MoneyTrailGraph | null;
  const scope = useMemo(() => (graph ? deriveFreezeScope(graph) : null), [graph]);

  const options = buildOptions(detail, actorRole);
  const approve = options.find((o) => o.decision === 'APPROVED') ?? null;
  const reject = options.find((o) => o.decision === 'REJECTED') ?? null;
  const roleAllowed = can(actorRole, 'APPROVE_PB3_EMERGENCY_FREEZE');
  const waitingHuman = detail.run.status === 'WAITING_HUMAN';

  const gate = evaluateFreezeGate({
    runStatus: detail.run.status,
    roleAllowed,
    approveLock: approve?.lock ?? null,
    approvedAlready: Boolean(approve?.done),
    traceRunning: traceState(detail) === 'RUNNING',
    targetCount: scope ? scope.targets.length : null,
    sending: sending === 'APPROVED',
  });

  const decide = useCallback(
    async (decision: FreezeDecision) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setSending(decision);
      setError(null);
      try {
        await submitDecision(runId, decision);
        if (decision === 'APPROVED') goNext();
      } catch (err) {
        const apiErr = toApiError(err);
        setError(apiErr);
        if (isTransportError(apiErr)) {
          notifyApiError(apiErr, decision === 'APPROVED' ? 'Không gửi được lệnh phong tỏa' : 'Không gửi được quyết định từ chối');
        }
      } finally {
        inFlightRef.current = false;
        setSending(null);
      }
    },
    [submitDecision, runId, goNext],
  );

  useWizardGuard(sending !== null, IN_FLIGHT_REASON);

  useWizardAction({
    label: gate.label,
    tone: gate.tone,
    disabled: gate.disabled,
    disabledReason: gate.disabledReason,
    loading: gate.loading,
    onClick: gate.mode === 'APPROVE' ? () => decide('APPROVED') : goNext,
    // Going back while the freeze request is on the wire would orphan the result.
    canGoBack: sending === null,
  });

  const rejectDisabled = sending !== null || reject === null || reject.lock !== null || reject.done !== null;
  const rejectHint = reject?.lock ?? undefined;

  return (
    <div className="space-y-3">
      <FreezeScopePanel detail={detail} />
      <NotFrozenCard graph={graph} scope={scope} />
      {detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} />}
      <DecisionBriefCard ticket={detail.ticket} />

      <Card className="space-y-3 text-sm" aria-label="Xác nhận phong tỏa khẩn cấp">
        <div className="space-y-0.5">
          <div className="type-card-label text-ink">Xác nhận của Risk Ops Hội sở (Tier 2)</div>
          <p className="type-caption text-ink-secondary">
            Phong tỏa khẩn cấp chỉ chạy sau khi Tier 2 xác nhận. Nút kích hoạt nằm ở thanh dưới cùng của màn hình.
          </p>
        </div>

        {waitingHuman && !roleAllowed && <Tier2Prompt persona={persona} onSwitch={switchPersona} />}
        <DecisionRecord detail={detail} />
        {error && <ErrorNotice error={error} />}

        {waitingHuman && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <p className="type-caption min-w-0 flex-1 text-ink-muted">
              {rejectHint ?? 'Không đồng ý phong tỏa? Từ chối sẽ kết thúc hồ sơ và không khóa ví nào.'}
            </p>
            <Button
              variant="outline"
              size="md"
              disabled={rejectDisabled}
              loading={sending === 'REJECTED'}
              title={rejectHint}
              leftIcon={<XCircle aria-hidden="true" className="size-4" />}
              onClick={() => setRejectOpen(true)}
            >
              Từ chối
            </Button>
          </div>
        )}
      </Card>

      <RejectFreezeModal
        open={rejectOpen}
        onKeep={() => setRejectOpen(false)}
        onReject={() => {
          setRejectOpen(false);
          void decide('REJECTED');
        }}
      />
    </div>
  );
}
