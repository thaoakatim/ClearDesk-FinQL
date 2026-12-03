import type { RunDetailResponse, SagaStep } from '@shared/types';
import { Info, Lock } from 'lucide-react';
import { EstateAdvisoryCard } from '@client/components/case/estate/EstateAdvisoryCard';
import { EstateAlertBanner } from '@client/components/case/estate/EstateAlertBanner';
import { EstateApprovalFlow } from '@client/components/case/estate/EstateApprovalFlow';
import { EstateLegalPolicyCard } from '@client/components/case/estate/EstateLegalPolicyCard';
import { EstateObligationsTable } from '@client/components/case/estate/EstateObligationsTable';
import { EstateSettlementSummary } from '@client/components/case/estate/EstateSettlementSummary';
import { NotarySamplePicker } from '@client/components/case/estate/NotarySamplePicker';
import { OutboxCopyBar } from '@client/components/case/estate/OutboxCopyBar';
import { OutboxList } from '@client/components/case/estate/OutboxList';
import { VisionOcrPanel } from '@client/components/case/ocr/VisionOcrPanel';
import { useWorkspace } from '@client/context/workspace-context';
import { Card, Pill, type PillTone } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { isEstatePhase2, RUN_STATUS_LABELS } from '@client/lib/run-rules';

const DEATH_CERT_COPY = {
  title: 'Giấy chứng tử',
  description: 'Ngày mất đã xác nhận dùng làm mốc kiểm kê tài sản; mã hồ sơ phải trùng mã của ticket.',
} as const;

const NOTARIZED_COPY = {
  title: 'Văn bản thỏa thuận phân chia di sản (đã công chứng)',
  description:
    'Xác nhận văn bản này để chuyển sang bước thẩm định và chi trả thừa kế. Bật công tắc "< 15 ngày" ở trên nếu muốn thử trường hợp chưa đủ thời gian niêm yết.',
} as const;

// -----------------------------------------------------------------------------
// Step 1 · Intake
// -----------------------------------------------------------------------------

interface EstateIntakePanelProps {
  detail: RunDetailResponse;
  /** Set false when the caller already renders the escalation card (the legacy case pane does). Default true. */
  showAlert?: boolean;
}

/**
 * PB4 step 1 (Pha 1 Intake): death certificate sample/upload with OCR confirmation, the
 * POST_MORTEM_DRAINING_ALERT banner, the 4-group obligations table and the 3-block HTKH advisory.
 */
export function EstateIntakePanel({ detail, showAlert = true }: EstateIntakePanelProps) {
  const outbox = detail.outbox ?? [];
  return (
    <div className="space-y-3">
      {showAlert && <EstateAlertBanner detail={detail} />}
      <VisionOcrPanel
        detail={detail}
        target="PB4_DEATH_CERT"
        title={DEATH_CERT_COPY.title}
        description={DEATH_CERT_COPY.description}
      />
      <EstateObligationsTable advisory={detail.estateAdvisory} />
      <EstateAdvisoryCard advisory={detail.estateAdvisory} outbox={outbox} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Step 2 · Phase 1 hold + Outbox
// -----------------------------------------------------------------------------

const ACCOUNT_STATUS_COPY: Record<string, { label: string; hint: string; tone: PillTone }> = {
  FROZEN_ESTATE_HOLD: {
    label: 'Tạm khóa để bảo vệ di sản',
    hint: 'Ví đang được tạm khóa để bảo vệ di sản và có thể mở lại nếu cần.',
    tone: 'warning',
  },
  CLOSED_ESTATE_SETTLED: {
    label: 'Đã đóng sau chi trả thừa kế',
    hint: 'Di sản đã tất toán và ví đã đóng vĩnh viễn.',
    tone: 'success',
  },
};

/** Latest account status written by a SUCCEEDED Saga step (`result_json.accountStatus`). */
function latestAccountStatus(steps: SagaStep[]): string | null {
  let found: { index: number; status: string } | null = null;
  for (const step of steps) {
    const status = step.result_json?.accountStatus;
    if (step.status !== 'SUCCEEDED' || typeof status !== 'string') continue;
    if (!found || step.step_index >= found.index) found = { index: step.step_index, status };
  }
  return found?.status ?? null;
}

function Phase1StatusCard({ detail }: { detail: RunDetailResponse }) {
  const accountStatus = latestAccountStatus(detail.sagaSteps);
  const copy = accountStatus ? (ACCOUNT_STATUS_COPY[accountStatus] ?? null) : null;
  const total = detail.sagaSteps.length;
  const succeeded = detail.sagaSteps.filter((s) => s.status === 'SUCCEEDED').length;
  const status = detail.run.status;

  return (
    <Card className="space-y-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-2 text-ink">Tạm khóa ví để bảo vệ di sản</div>
        <Pill tone={status === 'ROLLED_BACK' ? 'warning' : status === 'COMPLETED' ? 'success' : 'brand'}>
          {RUN_STATUS_LABELS[status]}
        </Pill>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-subtle px-3 py-2.5">
        <span className="type-caption text-ink-muted">Trạng thái ví</span>
        {copy ? (
          <Pill tone={copy.tone}>{copy.label}</Pill>
        ) : (
          <Pill tone="neutral">Chưa tạm khóa</Pill>
        )}
        {total > 0 && (
          <span className="type-caption ml-auto tabular-nums text-ink-secondary">
            Tiến độ: {succeeded}/{total} bước xong
          </span>
        )}
      </div>
      <p className="type-caption text-ink-secondary">
        {copy
          ? copy.hint
          : status === 'WAITING_HUMAN'
            ? 'Chờ nhân viên ký duyệt để tạm khóa ví và tạm dừng các lệnh trích nợ tự động.'
            : status === 'ROLLED_BACK'
              ? 'Đã hoàn lại: ví không còn bị tạm khóa và chưa có văn bản nào được phát hành.'
              : 'Chưa có bước xử lý nào ghi trạng thái ví.'}
      </p>
    </Card>
  );
}

export function EstateHoldPanel({ detail }: { detail: RunDetailResponse }) {
  const outbox = detail.outbox ?? [];
  return (
    <div className="space-y-3">
      <Phase1StatusCard detail={detail} />
      <div className="type-caption flex items-start gap-2 rounded-xl border border-info-border bg-info-bg px-3 py-2.5 text-info-text">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Giấy xác nhận số dư chính thức và Thông báo Gia đình chỉ được phát hành sau khi 3 bước đầu hoàn tất. Nếu có
          lỗi, hệ thống tự hoàn lại và không phát hành văn bản nào.
        </p>
      </div>
      <OutboxList entries={outbox} />
      <OutboxCopyBar entries={outbox} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Step 3 · Notarized agreement + legal check
// -----------------------------------------------------------------------------

/**
 * PB4 step 3 (Pha 2 công chứng): `< 15 ngày (Điều 59)` sample switch, notarized agreement OCR with human
 * confirmation, and the legal policy card (Điều 59, 650–651, 615, Nhóm 4) rendered from `policyEvaluation`.
 */
export function EstateNotaryPanel({ detail }: { detail: RunDetailResponse }) {
  return (
    <div className="space-y-3">
      <NotarySamplePicker detail={detail} />
      <VisionOcrPanel
        detail={detail}
        target="PB4_NOTARIZED"
        title={NOTARIZED_COPY.title}
        description={NOTARIZED_COPY.description}
      />
      <EstateLegalPolicyCard policy={detail.policyEvaluation} phase2={isEstatePhase2(detail)} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Step 4 · Approval flow + settlement
// -----------------------------------------------------------------------------

/** PB4 step 4 (Pha 2 duyệt dọc và tất toán): Tier 1 → Tier 2 timeline and the settlement summary. */
export function EstateSettlePanel({ detail }: { detail: RunDetailResponse }) {
  const { actorRole } = useWorkspace();
  return (
    <div className="space-y-3">
      <EstateApprovalFlow detail={detail} role={actorRole} />
      <EstateSettlementSummary detail={detail} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Composition
// -----------------------------------------------------------------------------

/** PB4 Thừa kế Tài sản Ví (F7 + O8): phase banner followed by the four step panels. */
export function EstateSettlementView({ detail }: { detail: RunDetailResponse }) {
  const phase2 = isEstatePhase2(detail);

  return (
    <div className="space-y-3">
      <div
        className={cx(
          'type-caption space-y-1 rounded-card border p-4',
          phase2 ? 'border-momo-pink-minus1 bg-momo-pink-minus2' : 'border-warning-border bg-warning-bg',
        )}
      >
        <div className={cx('type-card-label flex items-center gap-1.5', phase2 ? 'text-momo-pink-plus2' : 'text-warning-text')}>
          {!phase2 && <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
          {phase2 ? 'Chi trả thừa kế cho người nhận di sản' : 'Tạm khóa ví để bảo vệ di sản'}
        </div>
        <p className="text-ink-secondary">
          {phase2
            ? 'Đã có văn bản công chứng được xác nhận. Quy trình hai người kiểm soát: HTKH tuyến dưới trình Hội sở, Risk Ops Hội sở ký duyệt giải ngân (không thể hoàn tác).'
            : 'Việc tạm khóa ví có thể mở lại; văn bản gửi gia đình chỉ được phát hành sau khi 3 bước đầu hoàn tất.'}
        </p>
      </div>

      {/* The legacy case pane renders EscalationCard itself, so the banner is not repeated here. */}
      <EstateIntakePanel detail={detail} showAlert={false} />
      <EstateHoldPanel detail={detail} />
      <EstateNotaryPanel detail={detail} />
      <EstateSettlePanel detail={detail} />
    </div>
  );
}
