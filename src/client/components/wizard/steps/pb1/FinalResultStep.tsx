import type { ReactNode } from 'react';
import type { HandoffStatus, RunDetailResponse } from '@shared/types';
import { ActivityLog } from '@client/components/case/ActivityLog';
import { Card, Pill, type PillTone } from '@client/components/ui';
import { useWizardAction } from '@client/components/wizard/wizard-controls';
import { formatDateTime, formatVnd } from '@client/lib/format';
import { findApproval, RUN_STATUS_LABELS } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { deriveConsolidationOutcome, type ConsolidationAccountStatus } from './pb1-rules';
import { StepNotice, type StepNoticeTone } from './StepNotice';

const FINISH_LABEL = 'Hoàn tất & Về Trang chủ';

const ACCOUNT_STATUS_META: Record<ConsolidationAccountStatus, { tone: PillTone; hint: string }> = {
  ACTIVE: { tone: 'success', hint: 'Ví đang hoạt động' },
  CLOSED_CONSOLIDATED: { tone: 'neutral', hint: 'Đã đóng mềm sau khi hợp nhất' },
  LOCKED_FOR_MIGRATION: { tone: 'warning', hint: 'Đang bị khóa để chuyển số dư' },
  PENDING_PHONE_BINDING: { tone: 'warning', hint: 'Chờ gắn số điện thoại mới' },
};

const HANDOFF_STATUS_META: Record<HandoffStatus, { label: string; tone: PillTone }> = {
  PENDING: { label: 'Chờ khách hàng xác thực', tone: 'warning' },
  VERIFIED: { label: 'Khách hàng đã xác thực', tone: 'success' },
  EXPIRED: { label: 'Đã hết hạn (Saga hoàn nguyên)', tone: 'danger' },
  LOCKED_FRAUD: { label: 'Bị khóa nghi gian lận', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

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
      body: 'Saga hợp nhất ví không chạy; hai ví giữ nguyên trạng thái.',
    };
  }
  switch (run.status) {
    case 'COMPLETED':
      return {
        tone: 'success',
        busy: false,
        title: 'Hợp nhất ví hoàn tất',
        body: 'Ví nguồn đã được đóng mềm, ví đích hoạt động với số điện thoại mới của khách hàng.',
      };
    case 'ROLLED_BACK':
      return {
        tone: 'danger',
        busy: false,
        title: 'Saga đã hoàn nguyên',
        body: 'Các bước đã chạy được hoàn nguyên; hai ví về trạng thái ban đầu và hồ sơ chờ nhân viên quyết định lại.',
      };
    case 'WAITING_CUSTOMER':
      return {
        tone: 'warning',
        busy: false,
        title: 'Đang chờ khách hàng xác thực',
        body: 'Pha 1 đã xong. Pha 2 chỉ hoàn tất khi khách hàng xác thực số điện thoại mới trước khi TTL hết hạn.',
      };
    case 'EXECUTING_SAGA':
      return { tone: 'info', busy: true, title: 'Saga đang chạy', body: 'Kết quả cuối sẽ cập nhật tự động khi Saga xong.' };
    default:
      return {
        tone: 'info',
        busy: false,
        title: `Run ở trạng thái ${RUN_STATUS_LABELS[run.status]}`,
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

function AccountOutcomeRow({ tag, accountId, status }: { tag: string; accountId: string | null; status: ConsolidationAccountStatus | null }) {
  return (
    <Row label={tag}>
      <span className="flex flex-wrap items-center justify-end gap-1.5">
        <span className="break-all font-mono font-semibold">{accountId ?? '—'}</span>
        {status ? (
          <Pill tone={ACCOUNT_STATUS_META[status].tone} className="font-mono" title={ACCOUNT_STATUS_META[status].hint}>
            {status}
          </Pill>
        ) : (
          <Pill tone="neutral">Chưa xác định</Pill>
        )}
      </span>
    </Row>
  );
}

/** PB1 step 4: outcome of the consolidation (wallet states, money moved, handoff) and the audit hash chain. */
export function FinalResultStep({ detail }: { detail: RunDetailResponse }) {
  const { closeWizard } = useNavigation();
  useWizardAction({ label: FINISH_LABEL, onClick: closeWizard });

  const { run, customerHandoff: handoff } = detail;
  const headline = headlineOf(detail);
  const outcome = deriveConsolidationOutcome({ sagaSteps: detail.sagaSteps, handoff, runStatus: run.status });
  const handoffMeta = handoff ? HANDOFF_STATUS_META[handoff.status] : null;
  const rejectedOnly = findApproval(detail, 'REJECTED') !== null && findApproval(detail, 'APPROVED') === null;

  return (
    <div className="space-y-3">
      <StepNotice tone={headline.tone} busy={headline.busy} title={headline.title}>
        {headline.body}
      </StepNotice>

      <Card className="type-caption space-y-1" aria-label="Kết quả hợp nhất ví">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="type-card-label text-ink">Kết quả hợp nhất ví</div>
          <Pill tone="brand" className="font-mono" title={RUN_STATUS_LABELS[run.status]}>
            {run.status}
          </Pill>
        </div>

        {rejectedOnly ? (
          <p className="text-ink-muted">Không có thay đổi nào trên ví vì hồ sơ bị từ chối.</p>
        ) : (
          <dl className="divide-y divide-line">
            <AccountOutcomeRow tag="Ví A (nguồn)" accountId={outcome.sourceAccountId} status={outcome.sourceStatus} />
            <AccountOutcomeRow tag="Ví B (đích)" accountId={outcome.targetAccountId} status={outcome.targetStatus} />
            <Row label="Số dư chuyển nội bộ">
              {outcome.movedVnd === null ? (
                <span className="text-ink-muted">Chưa có bước chuyển số dư</span>
              ) : (
                <span className="flex flex-wrap items-center justify-end gap-1.5">
                  <span className="font-semibold tabular-nums text-success-text">{formatVnd(outcome.movedVnd)}</span>
                  <span className="text-ink-muted">Ví A → Ví B</span>
                  {outcome.transferReversed && <Pill tone="warning">Đã hoàn lại Ví A</Pill>}
                </span>
              )}
            </Row>
            {outcome.ledgerEntryId && (
              <Row label="Bút toán sổ cái">
                <span className="break-all font-mono">{outcome.ledgerEntryId}</span>
              </Row>
            )}
            {outcome.revokedTokenCount !== null && (
              <Row label="Token ngân hàng đã thu hồi">
                <span className="tabular-nums">{outcome.revokedTokenCount}</span>
              </Row>
            )}
          </dl>
        )}
      </Card>

      <Card className="type-caption space-y-1" aria-label="Trạng thái bàn giao khách hàng">
        <div className="type-card-label text-ink">Bàn giao khách hàng (Pha 2)</div>
        {handoff && handoffMeta ? (
          <dl className="divide-y divide-line">
            <Row label="Trạng thái">
              <Pill tone={handoffMeta.tone}>{handoffMeta.label}</Pill>
            </Row>
            <Row label="Xác thực">
              <span className="flex flex-wrap items-center justify-end gap-1">
                <Pill tone={handoff.otp_verified ? 'success' : 'neutral'}>OTP {handoff.otp_verified ? 'đã khớp' : 'chưa'}</Pill>
                <Pill tone={handoff.biometric_verified ? 'success' : 'neutral'}>
                  Sinh trắc {handoff.biometric_verified ? 'đã khớp' : 'chưa'}
                </Pill>
              </span>
            </Row>
            <Row label={handoff.completed_at ? 'Hoàn tất lúc' : 'Hết hạn lúc'}>
              <span className="tabular-nums">{formatDateTime(handoff.completed_at ?? handoff.expires_at)}</span>
            </Row>
            <Row label="Mã phiên">
              <span className="break-all font-mono">{handoff.handoff_id}</span>
            </Row>
          </dl>
        ) : (
          <p className="text-ink-muted">Run này chưa tạo phiên bàn giao khách hàng.</p>
        )}
      </Card>

      <ActivityLog logs={detail.auditLogs} limit={6} />
    </div>
  );
}
