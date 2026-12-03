import { useRef, useState } from 'react';
import type { ApproveRunResponse, RunDetailResponse } from '@shared/types';
import { personaDisplayName } from '@shared/personas';
import { AlertTriangle, CheckCircle2, ListChecks, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { buildOptions, pickPrimaryOption, type DecisionOption } from '@client/components/case/ApprovalBar';
import { DecisionBriefCard } from '@client/components/case/DecisionBriefCard';
import { EscalationCard } from '@client/components/case/EscalationCard';
import { PolicyCard } from '@client/components/case/PolicyCard';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { RoleBadge } from '@client/components/common/RoleBadge';
import { CopyButton } from '@client/components/common/CopyButton';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Button, Card } from '@client/components/ui';
import { useWizardAction, useWizardGuard } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { RUN_STATUS_LABELS } from '@client/lib/copy/status-labels';
import { cx } from '@client/lib/cx';
import { formatDateTime } from '@client/lib/format';
import { DECISION_LABELS, findApproval, permissionLock } from '@client/lib/run-rules';
import { pushToast } from '@client/lib/toast-store';
import { useNavigation } from '@client/navigation/navigation-context';
import { markHandoffOffer } from './handoff-offer';
import { escalationReason, resolveApprovalPrimary } from './pb1-rules';
import { buildCustomerGuidance } from './pb1-summary';
import { RejectConfirmModal } from './RejectConfirmModal';
import { StepNotice } from './StepNotice';

const GUARD_REASON = 'Đang gửi quyết định, chưa nhận được phản hồi từ máy chủ.';

type Busy = 'APPROVED' | 'REJECTED' | 'ESCALATE';

/**
 * PB1 Step 2 ("Xem xét và ký duyệt"): 6:4 split fitting one desktop screen without page scroll.
 * Left: Policy condition checks, prominent plain-Vietnamese recommendation, escalation alert (when high risk),
 * and blocker notices without machine jargon.
 * Right: 5-step customer guidance (copyable, 30-min validity), concise AI summary, and clean staff decision card.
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
        title: response.deduplicated ? 'Ticket chuyển cấp đã có sẵn, đã mở ticket đó' : 'Đã chuyển sang chặn tiền lừa đảo',
        message: 'Hệ thống đang truy vết dòng tiền để kiểm tra. Chưa ví nào bị khóa.',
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
  const reasonShownAsBlocker =
    policyBlocked && !atoEscalation && (approveOption?.roleAllowed ?? true) && primary.disabledReason === approveOption?.lock;

  const guidance = buildCustomerGuidance({ ttlMinutes: 30 });

  return (
    <StepGrid cols="6:4">
      <StepPane as="section" aria-label="Điều kiện và khuyến nghị">
        {policy ? (
          <PolicyCard policy={policy} compact hideRecommendation />
        ) : (
          <StepNotice tone="info" busy title="Đang kiểm tra điều kiện">
            Hệ thống đang hoàn tất đánh giá các điều kiện hợp nhất ví. Màn hình sẽ tự cập nhật khi có kết quả.
          </StepNotice>
        )}

        {policy && (
          <Card
            as="section"
            padding="sm"
            aria-label="Khuyến nghị xử lý"
            className={cx(
              'type-caption space-y-1',
              policy.allowedToExecute ? 'border-success-border! bg-success-bg!' : 'border-warning-border! bg-warning-bg!',
            )}
          >
            <div
              className={cx(
                'type-card-label flex items-center gap-1.5',
                policy.allowedToExecute ? 'text-success-text' : 'text-warning-text',
              )}
            >
              {policy.allowedToExecute ? (
                <CheckCircle2 className="size-4 text-success-solid" aria-hidden="true" />
              ) : (
                <AlertTriangle className="size-4 text-warning-solid" aria-hidden="true" />
              )}
              Khuyến nghị
            </div>
            <p className="text-[13px] font-medium leading-[1.45] text-ink">{policy.recommendedAction}</p>
          </Card>
        )}

        <EscalationCard detail={detail} />

        {policyBlocked && !atoEscalation && !approved && !rejected && (
          <StepNotice tone="danger" title="Chưa thể ký duyệt hợp nhất vì có điều kiện chưa đạt">
            {policy.blockers.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4">
                {policy.blockers.map((blocker, i) => (
                  <li key={`${i}:${blocker}`}>{blocker}</li>
                ))}
              </ul>
            ) : (
              policy.recommendedAction
            )}
            {(policy.errorCodes?.length ?? 0) > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                {policy.errorCodes?.map((code) => (
                  <code key={code} className="rounded border border-danger-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-danger-text">
                    {code}
                  </code>
                ))}
              </div>
            )}
          </StepNotice>
        )}
      </StepPane>

      <StepPane as="aside" aria-label="Hướng dẫn khách và ký duyệt" className="pb-12">
        <Card as="section" padding="sm" aria-label={guidance.title} className="type-caption space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="type-card-label flex items-center gap-1.5 text-ink">
              <ListChecks className="size-4 text-momo-pink-plus2" aria-hidden="true" />
              {guidance.title}
            </div>
            <CopyButton text={guidance.fullText} label="Sao chép hướng dẫn" className="px-2 py-0.5 text-[11px]" />
          </div>

          <ol className="space-y-1 text-ink">
            {guidance.steps.map((step, i) => (
              <li key={step} className="grid grid-cols-[1.1rem_minmax(0,1fr)] gap-1">
                <span className="num-tabular font-semibold text-momo-pink-plus2">{i + 1}.</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <p className="rounded-xl border border-warning-border bg-warning-bg px-2.5 py-1.5 text-[11.5px] leading-[1.4] text-warning-text">
            {guidance.securityNote}
          </p>
        </Card>

        <DecisionBriefCard ticket={detail.ticket} compact hideRecommendation title="Tóm tắt" />

        <Card as="section" padding="sm" className="type-caption space-y-2.5" aria-label="Ký duyệt của nhân viên">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="type-card-label flex items-center gap-1.5 text-ink">
              <ShieldCheck className="size-4 text-momo-pink-plus2" aria-hidden="true" />
              Ký duyệt của nhân viên
            </div>
            <RoleBadge role={actorRole} />
          </div>

          <p className="text-ink-secondary">
            {approved || rejected
              ? 'Quyết định đã được ghi nhận. Bấm Tiếp tục để theo dõi kết quả.'
              : !waitingHuman
                ? `Ticket đang ở trạng thái "${RUN_STATUS_LABELS[run.status]}" nên không nhận thêm quyết định.`
                : atoEscalation
                  ? 'Hồ sơ có nguy cơ chiếm đoạt tài khoản cao: hãy chuyển sang chặn tiền lừa đảo thay vì hợp nhất.'
                  : policyBlocked
                    ? 'Hồ sơ có điều kiện chưa đạt nên chưa thể ký duyệt. Bạn vẫn có thể Từ chối nếu cần đóng hồ sơ.'
                    : 'Kiểm tra xong thông tin thì bấm nút chính ở thanh dưới để ký duyệt và thực hiện hợp nhất.'}
          </p>

          {showPrimaryReason && !reasonShownAsBlocker && (
            <StepNotice tone="warning" title={`Chưa thể "${primary.label}"`}>
              <span className="inline-flex items-start gap-1">
                <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{primary.disabledReason}</span>
              </span>
            </StepNotice>
          )}

          {rejectOption && !approved && !rejected && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
              <Button
                variant="outline"
                size="sm"
                className="border-danger-border! text-danger-text! hover:bg-danger-bg!"
                disabled={rejectDisabled}
                title={rejectHint ?? undefined}
                leftIcon={<XCircle aria-hidden="true" className="size-4" />}
                onClick={() => setRejectOpen(true)}
              >
                Từ chối
              </Button>
              <span className="text-[11.5px] text-ink-muted">Từ chối sẽ dừng xử lý và giữ nguyên hai ví.</span>
              {rejectHint && waitingHuman && (
                <span className="basis-full text-warning-text" role="note">
                  {rejectHint}
                </span>
              )}
            </div>
          )}

          {rejectResult && (
            <StepNotice tone="success" title={`Đã ghi nhận: ${DECISION_LABELS.REJECTED}`}>
              Trạng thái: {RUN_STATUS_LABELS[rejectResult.runStatus]}
              {rejectResult.deduplicated && ' (quyết định này đã được ghi nhận trước đó)'}
            </StepNotice>
          )}
          {error && <ErrorNotice error={error} />}

          {detail.approvals.length > 0 && (
            <div className="space-y-1 border-t border-line pt-2">
              <div className="font-semibold text-ink">Lịch sử quyết định</div>
              {detail.approvals.map((approval) => (
                <div key={approval.approval_id} className="flex flex-wrap items-center gap-1.5 text-ink-secondary">
                  <span className="font-semibold text-ink">{DECISION_LABELS[approval.decision]}</span>
                  <span>bởi {personaDisplayName(approval.approver_id)}</span>
                  <RoleBadge role={approval.approver_role} />
                  <span className="num-tabular text-ink-muted">{formatDateTime(approval.signed_at)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </StepPane>

      <RejectConfirmModal
        open={rejectOpen}
        busy={busy === 'REJECTED'}
        onCancel={() => setRejectOpen(false)}
        onConfirm={() => {
          if (!rejectOption) return;
          void reject(rejectOption).then(() => setRejectOpen(false));
        }}
      />
    </StepGrid>
  );
}
