import type { ReactNode } from 'react';
import { Ban, CheckCircle2, Hourglass, OctagonAlert, ShieldOff } from 'lucide-react';
import { CopyButton } from '@client/components/common/CopyButton';
import { Card, Pill } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { formatVnd } from '@client/lib/format';
import type { Pb2Outcome } from './pb2-logic';

type Tone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

const FRAME: Record<Tone, string> = {
  success: 'border-success-border bg-success-bg/50',
  danger: 'border-danger-border bg-danger-bg/50',
  warning: 'border-warning-border bg-warning-bg/50',
  info: 'border-info-border bg-info-bg/50',
  neutral: 'border-line bg-subtle',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-all text-right text-ink">{children}</dd>
    </div>
  );
}

function Shell({
  tone,
  icon,
  title,
  badge,
  children,
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  badge?: string;
  children?: ReactNode;
}) {
  return (
    <Card className={cx('space-y-3', FRAME[tone])} aria-label="Kết quả xử lý">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span className="mt-0.5 shrink-0 text-momo-pink-plus2" aria-hidden="true">
            {icon}
          </span>
          <h3 className="type-h2 min-w-0 text-ink">{title}</h3>
        </div>
        {badge && (
          <Pill tone={tone} className="font-mono">
            {badge}
          </Pill>
        )}
      </div>
      {children}
    </Card>
  );
}

/** Result of the PB2 Saga in plain words: what was written to the Core, or why nothing was. */
export function OutcomeCard({ outcome }: { outcome: Pb2Outcome }) {
  switch (outcome.kind) {
    case 'NOT_DECIDED':
      return (
        <Shell tone="neutral" icon={<Hourglass className="h-5 w-5" />} title="Chưa có kết quả">
          <p className="type-caption text-ink-secondary">
            Hồ sơ chưa được ký duyệt ở bước 2 nên chưa có Saga nào chạy và chưa có bút toán nào.
          </p>
        </Shell>
      );
    case 'RUNNING':
      return (
        <Shell tone="info" icon={<Hourglass className="h-5 w-5" />} title="Saga đang thực thi">
          <p role="status" className="type-caption text-ink-secondary">
            Kết quả bút toán sẽ hiện ngay khi Saga hoàn tất.
          </p>
        </Shell>
      );
    case 'FAKE_BILL':
      return (
        <Shell tone="danger" icon={<Ban className="h-5 w-5" />} title="Đã xác nhận Fake Bill" badge="FAKE_BILL_CONFIRMED">
          <p className="type-body font-semibold text-ink">Không ghi bút toán nào vào Core.</p>
          <dl className="type-caption space-y-1">
            {outcome.txnId && (
              <Row label="Mã giao dịch">
                <code className="font-mono font-semibold">{outcome.txnId}</code>
              </Row>
            )}
            <Row label="Số bút toán ghi vào Core">
              <span className="font-mono font-semibold tabular-nums">{outcome.coreWrites}</span>
            </Row>
            <Row label="Bằng chứng">
              <span className="font-mono">NOT_FOUND_IN_LEDGER</span>
            </Row>
          </dl>
          {outcome.warningDraft && (
            <div className="space-y-1.5 rounded-xl border border-line bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="type-caption font-semibold text-ink">Bản nháp cảnh báo cho Chủ quán</span>
                <CopyButton text={outcome.warningDraft} label="Sao chép" />
              </div>
              <p className="type-caption whitespace-pre-wrap break-words text-ink-secondary">{outcome.warningDraft}</p>
            </div>
          )}
        </Shell>
      );
    case 'RETRY_SETTLEMENT':
    case 'REFUND': {
      const retry = outcome.kind === 'RETRY_SETTLEMENT';
      return (
        <Shell
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" />}
          title={retry ? 'Đã gạch nợ bù cho Chủ quán' : 'Đã hoàn tiền cho khách hàng'}
          badge={outcome.kind}
        >
          <dl className="type-caption space-y-1">
            {outcome.txnId && (
              <Row label="Mã giao dịch">
                <code className="font-mono font-semibold">{outcome.txnId}</code>
              </Row>
            )}
            <Row label="Số tiền">
              <span className="font-semibold tabular-nums">{formatVnd(outcome.amountVnd)}</span>
            </Row>
            {outcome.receiptId && (
              <Row label="Mã biên nhận bút toán">
                <code className="font-mono">{outcome.receiptId}</code>
              </Row>
            )}
            {outcome.idempotencyKey && (
              <Row label="Idempotency-Key">
                <code className="font-mono">{outcome.idempotencyKey}</code>
              </Row>
            )}
          </dl>
          <p className="type-caption text-ink-secondary">
            Bút toán này idempotent: gửi lại cùng Idempotency-Key sẽ không ghi thêm lần thứ hai.
          </p>
        </Shell>
      );
    }
    case 'REJECTED':
      return (
        <Shell tone="neutral" icon={<ShieldOff className="h-5 w-5" />} title="Hồ sơ đã bị từ chối">
          <p className="type-caption text-ink-secondary">
            Saga không chạy: không có bút toán nào được ghi vào Core và không có cảnh báo nào gửi cho Chủ quán.
          </p>
        </Shell>
      );
    case 'FAILED':
      return (
        <Shell tone="danger" icon={<OctagonAlert className="h-5 w-5" />} title="Saga gặp lỗi và đã hoàn nguyên" badge={outcome.errorCode ?? undefined}>
          <p className="type-caption text-ink-secondary">
            Các bước đã chạy được hoàn nguyên theo thứ tự ngược. Xem chi tiết từng bước ở khung tiến trình phía trên.
          </p>
        </Shell>
      );
  }
}
