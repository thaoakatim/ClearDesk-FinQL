import type { ReactNode } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Card, Pill } from '@client/components/ui';
import { useWizardAction } from '@client/components/wizard/wizard-controls';
import { handoffStatusInfo, runStatusInfo, walletStatusInfo } from '@client/lib/copy/status-labels';
import { formatDateTime, formatVnd } from '@client/lib/format';
import { findApproval, RUN_STATUS_LABELS } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { deriveConsolidationOutcome, type ConsolidationAccountStatus } from './pb1-rules';
import { StepNotice, type StepNoticeTone } from './StepNotice';

const FINISH_LABEL = 'Hoàn tất & Về Trang chủ';

interface Headline {
  tone: StepNoticeTone;
  busy: boolean;
  title: string;
  body: string;
}

function headlineOf(detail: RunDetailResponse): Headline {
  const { run } = detail;
  const approved = findApproval(detail, 'APPROVED') !== null;
  const rejected = findApproval(detail, 'REJECTED') !== null;
  if (rejected && !approved) {
    return {
      tone: 'info',
      busy: false,
      title: 'Hồ sơ đã bị từ chối',
      body: 'Hai ví được giữ nguyên trạng thái ban đầu và không có giao dịch nào được thực hiện.',
    };
  }
  switch (run.status) {
    case 'COMPLETED':
      return {
        tone: 'success',
        busy: false,
        title: 'Hợp nhất ví hoàn tất',
        body: 'Ví nguồn đã đóng sau hợp nhất, ví đích đã hoạt động bình thường với số điện thoại mới của khách.',
      };
    case 'ROLLED_BACK':
      return {
        tone: 'danger',
        busy: false,
        title: 'Hệ thống đã hoàn lại như ban đầu',
        body: 'Các bước trước đó đã được hoàn lại nguyên vẹn; hai ví trở về trạng thái ban đầu.',
      };
    case 'WAITING_CUSTOMER':
      return {
        tone: 'warning',
        busy: false,
        title: 'Đang chờ khách xác thực số điện thoại mới',
        body: 'Các bước chuẩn bị đã xong. Việc hợp nhất chỉ hoàn tất khi khách xác thực trong thời hạn 30 phút.',
      };
    case 'EXECUTING_SAGA':
      return {
        tone: 'info',
        busy: true,
        title: 'Đang thực hiện hợp nhất',
        body: 'Kết quả cuối sẽ tự cập nhật ngay khi các bước hoàn tất.',
      };
    default:
      return {
        tone: 'info',
        busy: false,
        title: `Ticket đang ở trạng thái "${RUN_STATUS_LABELS[run.status]}"`,
        body: 'Chưa có kết quả hợp nhất để hiển thị.',
      };
  }
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-right text-ink">{children}</dd>
    </div>
  );
}

function AccountOutcomeRow({
  tag,
  accountId,
  status,
}: {
  tag: string;
  accountId: string | null;
  status: ConsolidationAccountStatus | null;
}) {
  const statusInfo = status ? walletStatusInfo(status) : null;
  return (
    <Row label={tag}>
      <span className="flex flex-wrap items-center justify-end gap-1.5">
        <span className="break-all font-mono font-semibold">{accountId ?? '—'}</span>
        {statusInfo ? (
          <Pill tone={statusInfo.tone} title={statusInfo.explanation}>
            {statusInfo.label}
          </Pill>
        ) : (
          <Pill tone="neutral">Chưa xác định</Pill>
        )}
      </span>
    </Row>
  );
}

/**
 * PB1 Step 4 ("Kết quả"): 6:4 split fitting one desktop viewport (`desk:`).
 * Left: plain-Vietnamese summary banner, consolidation result (wallet labels, moved balance, revoked banks) and customer verification status.
 * Right: Audit log scrolling inside its frame with integrity chip, leaving bottom space for docked brief card.
 */
export function FinalResultStep({ detail }: { detail: RunDetailResponse }) {
  const { closeWizard } = useNavigation();
  useWizardAction({ label: FINISH_LABEL, onClick: closeWizard });

  const { run, customerHandoff: handoff } = detail;
  const headline = headlineOf(detail);
  const runInfo = runStatusInfo(run.status);
  const outcome = deriveConsolidationOutcome({ sagaSteps: detail.sagaSteps, handoff, runStatus: run.status });
  const handoffInfo = handoff ? handoffStatusInfo(handoff.status) : null;
  const rejectedOnly = findApproval(detail, 'REJECTED') !== null && findApproval(detail, 'APPROVED') === null;

  return (
    <StepGrid cols="6:4">
      <StepPane as="section" aria-label="Kết quả hợp nhất ví">
        <StepNotice tone={headline.tone} busy={headline.busy} title={headline.title}>
          {headline.body}
        </StepNotice>

        <Card padding="sm" className="type-caption space-y-1" aria-label="Chi tiết kết quả hợp nhất">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="type-card-label text-ink">Kết quả hợp nhất ví</div>
            <Pill tone={runInfo.tone} title={runInfo.explanation}>
              {runInfo.label}
            </Pill>
          </div>

          {rejectedOnly ? (
            <p className="pt-1 text-ink-muted">Không có thay đổi nào trên ví vì hồ sơ đã bị từ chối.</p>
          ) : (
            <dl className="divide-y divide-line">
              <AccountOutcomeRow tag="Ví A (ví nguồn)" accountId={outcome.sourceAccountId} status={outcome.sourceStatus} />
              <AccountOutcomeRow tag="Ví B (ví đích)" accountId={outcome.targetAccountId} status={outcome.targetStatus} />
              <Row label="Số dư chuyển nội bộ">
                {outcome.movedVnd === null ? (
                  <span className="text-ink-muted">Chưa chuyển số dư</span>
                ) : (
                  <span className="flex flex-wrap items-center justify-end gap-1.5">
                    <span className="num-tabular font-semibold text-success-text">{formatVnd(outcome.movedVnd)}</span>
                    <span className="text-ink-muted">Ví A → Ví B</span>
                    {outcome.transferReversed && <Pill tone="warning">Đã hoàn lại Ví A</Pill>}
                  </span>
                )}
              </Row>
              {outcome.ledgerEntryId && (
                <Row label="Mã bút toán">
                  <span className="break-all font-mono">{outcome.ledgerEntryId}</span>
                </Row>
              )}
              {outcome.revokedTokenCount !== null && (
                <Row label="Liên kết ngân hàng đã hủy">
                  <span className="num-tabular">{outcome.revokedTokenCount}</span>
                </Row>
              )}
            </dl>
          )}
        </Card>

        <Card padding="sm" className="type-caption space-y-1" aria-label="Trạng thái khách xác thực">
          <div className="type-card-label text-ink">Khách xác thực SĐT mới</div>
          {handoff && handoffInfo ? (
            <dl className="divide-y divide-line">
              <Row label="Trạng thái">
                <Pill tone={handoffInfo.tone} title={handoffInfo.explanation}>
                  {handoffInfo.label}
                </Pill>
              </Row>
              <Row label="Kết quả xác thực">
                <span className="flex flex-wrap items-center justify-end gap-1">
                  <Pill tone={handoff.otp_verified ? 'success' : 'neutral'}>OTP {handoff.otp_verified ? 'đã khớp' : 'chưa'}</Pill>
                  <Pill tone={handoff.biometric_verified ? 'success' : 'neutral'}>
                    Khuôn mặt {handoff.biometric_verified ? 'đã khớp' : 'chưa'}
                  </Pill>
                </span>
              </Row>
              <Row label={handoff.completed_at ? 'Hoàn tất lúc' : 'Hết hạn lúc'}>
                <span className="num-tabular">{formatDateTime(handoff.completed_at ?? handoff.expires_at)}</span>
              </Row>
            </dl>
          ) : (
            <p className="pt-1 text-ink-muted">Chưa tạo phiên xác thực cho khách ở lượt xử lý này.</p>
          )}
        </Card>
      </StepPane>

      <StepPane as="aside" aria-label="Audit log của ticket" className="pb-12">
        <ActivityLog logs={detail.auditLogs} limit={12} />
      </StepPane>
    </StepGrid>
  );
}
