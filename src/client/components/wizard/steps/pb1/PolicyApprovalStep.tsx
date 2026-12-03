import { useRef, useState } from 'react';
import type { ApproveRunResponse, RunDetailResponse } from '@shared/types';
import { PERMISSION_MATRIX } from '@shared/permissions';
import { personaDisplayName } from '@shared/personas';
import { Lock, XCircle } from 'lucide-react';
import { buildOptions, pickPrimaryOption, type DecisionOption } from '@client/components/case/ApprovalBar';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { EscalationCard } from '@client/components/case/EscalationCard';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { RoleBadge } from '@client/components/common/RoleBadge';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { Button, Card } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatDateTime } from '@client/lib/format';
import { approvalIdempotencyKey, DECISION_LABELS, findApproval, permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';
import { useNavigation } from '@client/navigation/navigation-context';
import { markHandoffOffer } from './handoff-offer';
import { escalationReason, resolveApprovalPrimary } from './pb1-rules';
import { RejectConfirmModal } from './RejectConfirmModal';
import { StepNotice } from './StepNotice';

const GUARD_REASON = 'Đang gửi quyết định, chưa nhận được phản hồi từ máy chủ.';

type Busy = 'APPROVED' | 'REJECTED' | 'ESCALATE';

/**
 * PB1 step 2: Policy-as-Code card, Decision Brief and the Human-in-the-Loop gate. The primary action of the
 * wizard bar posts `APPROVED` (or escalates to Playbook 3 on an ATO case); `Từ chối` posts `REJECTED` after a
 * confirmation. The workspace owns the idempotency key (`approve:<runId>:<decision>`).
 */
export function PolicyApprovalStep({ detail }: { detail: RunDetailResponse }) {
  const { actorRole, submitDecision, escalateToPb3, selectRun } = useWorkspace();
  const { goNext } = useNavigation();
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectResult, setRejectResult] = useState<ApproveRunResponse | null>(null);
  const inFlightRef = useRef(false);

  const { run, policyEvaluation: policy } = detail;
  const runId = run.run_id;
  const waitingHuman = run.status === 'WAITING_HUMAN';
  const options = buildOptions(detail, actorRole);
  const approveOption = pickPrimaryOption(options) ?? null;
  const rejectOption = options.find((o) => o.tone === 'danger') ?? null;
  const approved = findApproval(detail, 'APPROVED') !== null;
  const rejected = findApproval(detail, 'REJECTED') !== null;
  const childRun = (detail.childRuns ?? []).find((c) => c.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE') ?? null;
  const atoEscalation = policy?.tier === 'AUTO_ESCALATE_ATO' || Boolean(policy?.escalation);

  const primary = resolveApprovalPrimary({
    runStatus: run.status,
    approved,
    rejected,
    atoEscalation,
    childRunId: childRun?.run_id ?? null,
    approveLock: approveOption?.lock ?? null,
    escalateLock: permissionLock(actorRole, 'ESCALATE_TO_PB3'),
  });

  /** Runs one request at a time; a failure becomes an inline ErrorNotice (transport errors also toast). */
  const runRequest = async (kind: Busy, request: () => Promise<void>): Promise<void> => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(kind);
    setError(null);
    try {
      await request();
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không gửi được quyết định');
    } finally {
      inFlightRef.current = false;
      setBusy(null);
    }
  };

  const approve = (option: DecisionOption): Promise<void> =>
    runRequest('APPROVED', async () => {
      const response = await submitDecision(runId, option.decision);
      // The workspace already stored the token and opened the handoff modal; step 3 offers it once more.
      if (response.demoHandoffToken) markHandoffOffer(runId);
      goNext();
    });

  const reject = (option: DecisionOption): Promise<void> =>
    runRequest('REJECTED', async () => {
      setRejectResult(await submitDecision(runId, option.decision));
    });

  const escalate = (): Promise<void> =>
    runRequest('ESCALATE', async () => {
      if (!policy) return;
      const response = await escalateToPb3(runId, escalationReason(policy));
      pushToast({
        tone: 'success',
        title: response.deduplicated ? 'Run con Playbook 3 đã tồn tại, đã mở run con' : 'Đã chuyển cấp sang Playbook 3',
        message: `Run con ${response.escalatedRunId} đang truy vết dòng tiền (TRACE MONEY_TRAIL).`,
      });
    });

  const handlePrimary = async (): Promise<void> => {
    switch (primary.kind) {
      case 'continue':
        goNext();
        return;
      case 'open-child':
        if (childRun) selectRun(childRun.run_id);
        return;
      case 'approve':
        if (approveOption) await approve(approveOption);
        return;
      case 'escalate':
        await escalate();
        return;
      case 'blocked':
        return;
    }
  };

  useWizardGuard(busy !== null, GUARD_REASON);
  useWizardAction({
    label: primary.label,
    onClick: handlePrimary,
    disabled: primary.disabled,
    disabledReason: primary.disabledReason,
    loading: busy !== null,
  });

  const rejectDisabled = !waitingHuman || busy !== null || rejectOption === null || rejectOption.lock !== null || rejectOption.done !== null;
  const rejectHint = rejectOption?.lock ?? null;
  const showPrimaryReason = primary.disabled && primary.disabledReason;
  const policyBlocked = policy !== null && !policy.allowedToExecute;
  // The Hard Blocker box below already lists this reason, so the generic lock notice would repeat it.
  const reasonShownAsBlocker =
    policyBlocked && !atoEscalation && (primary.disabledReason?.startsWith('ERR_POLICY_BLOCKED') ?? false);

  return (
    <div className="space-y-3">
      {policy ? (
        <PolicyCard policy={policy} />
      ) : (
        <StepNotice tone="info" busy title="Đang chờ kết quả Policy-as-Code">
          Chưa có kết quả FinQL để đánh giá chính sách (ERR_POLICY_NOT_READY). Bước này sẽ tự cập nhật khi Worker xong.
        </StepNotice>
      )}

      <EscalationCard detail={detail} />
      <DecisionBriefCard ticket={detail.ticket} />

      <Card className="type-caption space-y-3" aria-label="Cổng ký duyệt Human-in-the-Loop">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="type-card-label text-ink">Human-in-the-Loop Approval Gate</div>
          <RoleBadge role={actorRole} />
        </div>

        <p className="text-ink-secondary">
          {approved || rejected
            ? 'Quyết định đã được ghi nhận. Bấm Tiếp tục để theo dõi kết quả.'
            : !waitingHuman
              ? `Run đang ở trạng thái ${run.status}; chỉ run WAITING_HUMAN mới nhận quyết định.`
              : atoEscalation
                ? 'Điểm rủi ro ATO vượt ngưỡng: không ký duyệt hợp nhất. Chuyển cấp sang Playbook 3 để truy vết dòng tiền.'
                : policyBlocked
                  ? 'Hồ sơ bị khóa bởi Policy-as-Code (Hard Blocker). Bạn vẫn có thể Từ chối.'
                  : (policy?.recommendedAction ?? 'Ký duyệt để Agent 2 chạy Saga tuần tự với Idempotency-Key.')}
        </p>

        {approveOption && !atoEscalation && (
          <div className="space-y-0.5 text-[11px] text-ink-muted">
            <div>Quyền cần có: {PERMISSION_MATRIX[approveOption.permission].label}</div>
            <div>
              Idempotency-Key:{' '}
              <code className="break-all font-mono">{approvalIdempotencyKey(runId, approveOption.decision)}</code>
            </div>
          </div>
        )}

        {policyBlocked && !atoEscalation && !approved && !rejected && (
          <div className="space-y-1.5">
            <StepNotice tone="danger" title="Không thể ký duyệt: Hard Blocker">
              {policy.blockers.length > 0 ? (
                <ul className="list-disc space-y-0.5 pl-4">
                  {policy.blockers.map((blocker, i) => (
                    <li key={`${i}:${blocker}`}>{blocker}</li>
                  ))}
                </ul>
              ) : (
                policy.recommendedAction
              )}
            </StepNotice>
            <div className="flex flex-wrap items-center gap-1">
              <code className="rounded border border-danger-border bg-danger-bg px-1.5 py-0.5 font-mono text-[11px] font-semibold text-danger-text">
                ERR_POLICY_BLOCKED
              </code>
              {policy.errorCodes?.map((code) => (
                <code key={code} className="rounded border border-danger-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-danger-text">
                  {code}
                </code>
              ))}
            </div>
          </div>
        )}

        {showPrimaryReason && !reasonShownAsBlocker && (
          <StepNotice tone="warning" title={`Không thể thực hiện "${primary.label}"`}>
            <span className="inline-flex items-start gap-1">
              <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>{primary.disabledReason}</span>
            </span>
          </StepNotice>
        )}

        {rejectOption && !approved && !rejected && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <Button
              variant="outline"
              size="md"
              className="text-danger-text!"
              disabled={rejectDisabled}
              title={rejectHint ?? undefined}
              leftIcon={<XCircle aria-hidden="true" className="size-4" />}
              onClick={() => setRejectOpen(true)}
            >
              Từ chối
            </Button>
            <span className="text-ink-muted">Từ chối kết thúc run, Saga không chạy.</span>
            {rejectHint && waitingHuman && (
              <span className="basis-full text-warning-text" role="note">
                {rejectHint}
              </span>
            )}
          </div>
        )}

        {rejectResult && (
          <StepNotice tone="success" title={`Đã ghi nhận: ${DECISION_LABELS.REJECTED}`}>
            <span className="break-all font-mono">{rejectResult.approvalId}</span> · run → {rejectResult.runStatus}
            {rejectResult.deduplicated && ' (quyết định này đã được ghi trước đó)'}
          </StepNotice>
        )}
        {error && <ErrorNotice error={error} />}

        {detail.approvals.length > 0 && (
          <div className="space-y-1.5 border-t border-line pt-3">
            <div className="font-semibold text-ink">Lịch sử quyết định</div>
            {detail.approvals.map((approval) => (
              <div key={approval.approval_id} className="flex flex-wrap items-center gap-1.5 text-ink-secondary">
                <span className="font-semibold text-ink">{DECISION_LABELS[approval.decision]}</span>
                <span>bởi {personaDisplayName(approval.approver_id)}</span>
                <RoleBadge role={approval.approver_role} />
                <span className="text-ink-muted">{formatDateTime(approval.signed_at)}</span>
                <code className="break-all font-mono text-[11px] text-ink-muted">{approval.approval_id}</code>
              </div>
            ))}
          </div>
        )}
      </Card>

      <RejectConfirmModal
        open={rejectOpen}
        busy={busy === 'REJECTED'}
        onCancel={() => setRejectOpen(false)}
        onConfirm={() => {
          if (!rejectOption) return;
          void reject(rejectOption).then(() => setRejectOpen(false));
        }}
      />
    </div>
  );
}
