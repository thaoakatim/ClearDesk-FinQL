import { useCallback, useMemo, useRef, useState } from 'react';
import type { MoneyTrailGraph, RunDetailResponse } from '@shared/types';
import { can } from '@shared/permissions';
import { personaDisplayName } from '@shared/personas';
import { Snowflake, TriangleAlert, XCircle } from 'lucide-react';
import { buildOptions } from '@client/components/case/ApprovalBar';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { PolicyCard } from '@client/components/case/PolicyCard';
import {
  deriveFreezeScope,
  walletDisplayName,
  walletPhoneSuffix,
} from '@client/components/case/playbooks/money-trail-model';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Button, Card, Pill } from '@client/components/ui';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatDateTime, formatVnd } from '@client/lib/format';
import { findApproval, isMoneyTrailPayload, latestFinqlPayload, type ApprovalDecision } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { NotFrozenCard, RejectFreezeModal, Tier2Prompt } from './FreezeGateCards';
import { buildDangerFlags, evaluateFreezeGate, traceState } from './pb3-logic';

type FreezeDecision = Extract<ApprovalDecision, 'APPROVED' | 'REJECTED'>;

const IN_FLIGHT_REASON = 'Đang gửi quyết định khóa ví. Rời đi bây giờ có thể làm mất kết quả.';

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
      {isApproved ? 'Đã xác nhận khóa ví' : 'Đã từ chối khóa ví'} bởi{' '}
      <span className="font-semibold">{personaDisplayName(record.approver_id)}</span> lúc {formatDateTime(record.signed_at)}
    </div>
  );
}

/**
 * PB3 step 3 ("Xác nhận phong tỏa"): 6:4 split fitting one desktop viewport.
 * Left: red cards for target wallets with danger flags + green protected wallets + compact PolicyCard.
 * Right: DecisionBriefCard (explanation + customer reassurance) + Risk Ops approval with red Reject button.
 */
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
          notifyApiError(apiErr, decision === 'APPROVED' ? 'Không gửi được lệnh khóa ví' : 'Không gửi được quyết định từ chối');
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
    canGoBack: sending === null,
  });

  const rejectDisabled = sending !== null || reject === null || reject.lock !== null || reject.done !== null;
  const rejectHint = reject?.lock ?? undefined;

  return (
    <>
      <StepGrid cols="6:4">
        <StepPane>
          <Card className="space-y-3 border-danger-border text-sm" aria-label="Ví sẽ bị khóa chiều tiền ra">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="type-card-label flex items-center gap-1.5 text-danger-text">
                <Snowflake className="h-4 w-4 text-danger-solid" aria-hidden="true" />
                Ví sẽ bị khóa chiều tiền ra
              </div>
              {scope && (
                <Pill tone={scope.targets.length > 0 ? 'danger' : 'neutral'} className="tabular-nums">
                  {scope.targets.length} ví
                </Pill>
              )}
            </div>

            {!scope || scope.targets.length === 0 ? (
              <p className="type-caption text-ink-muted">Không có ví đích nguy cơ cao nào đủ điều kiện khóa.</p>
            ) : (
              <ul className="space-y-2">
                {scope.targets.map((node) => {
                  const flags = buildDangerFlags(node);
                  const suffix = walletPhoneSuffix(node.phone);
                  return (
                    <li
                      key={node.id}
                      className="space-y-1.5 rounded-xl border border-danger-border bg-danger-bg/30 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[13px] font-semibold text-ink">
                            {walletDisplayName(node)}
                            {suffix && <span className="ml-1.5 font-mono text-xs font-normal text-ink-secondary">{suffix}</span>}
                          </span>
                          <span className="block font-mono text-[11px] text-ink-muted">{node.id}</span>
                        </div>
                        <Pill tone="danger" className="tabular-nums">
                          Nhận {formatVnd(node.receivedVnd)}
                        </Pill>
                      </div>
                      {flags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {flags.map((flag) => (
                            <span
                              key={flag}
                              className="inline-flex items-center gap-1 rounded-full border border-danger-border bg-surface px-2 py-0.5 text-[11px] font-medium text-danger-text"
                            >
                              <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {flag}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <NotFrozenCard graph={graph} scope={scope} />
          {detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} compact />}
        </StepPane>

        <StepPane className="pb-12">
          <DecisionBriefCard ticket={detail.ticket} />

          <Card className="space-y-3 text-sm" aria-label="Xác nhận của Risk Ops Hội sở">
            <div className="space-y-0.5">
              <div className="type-card-label text-ink">Xác nhận của Risk Ops Hội sở</div>
              <p className="type-caption text-ink-secondary">
                Hệ thống chỉ khóa chiều tiền ra sau khi Risk Ops Hội sở xác nhận. Nút xác nhận nằm ở thanh dưới cùng.
              </p>
            </div>

            {waitingHuman && !roleAllowed && <Tier2Prompt persona={persona} onSwitch={switchPersona} />}
            <DecisionRecord detail={detail} />
            {error && <ErrorNotice error={error} />}

            {waitingHuman && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <p className="type-caption min-w-0 flex-1 text-ink-muted">
                  {rejectHint ?? 'Không đồng ý khóa ví? Từ chối sẽ đóng hồ sơ và không khóa ví nào.'}
                </p>
                <Button
                  variant="danger"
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
        </StepPane>
      </StepGrid>

      <RejectFreezeModal
        open={rejectOpen}
        onKeep={() => setRejectOpen(false)}
        onReject={() => {
          setRejectOpen(false);
          void decide('REJECTED');
        }}
      />
    </>
  );
}
