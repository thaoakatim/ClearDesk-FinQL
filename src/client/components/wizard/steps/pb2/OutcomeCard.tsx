import type { RunDetailResponse } from '@shared/types';
import { Check, CheckCircle2, Copy, Loader2, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Card, Pill } from '@client/components/ui';
import { explainErrorCode } from '@client/lib/copy/error-explainer';
import { formatVnd } from '@client/lib/format';
import { resolveOutcome } from './pb2-logic';

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-surface px-2 py-1 text-[11px] font-semibold text-ink-secondary hover:bg-subtle"
    >
      {copied ? <Check className="h-3 w-3 text-success-text" /> : <Copy className="h-3 w-3" />}
      {copied ? 'Đã chép' : 'Chép'}
    </button>
  );
}

/** Final outcome card of PB2: plain Vietnamese summary of what was recorded or settled. */
export function OutcomeCard({ detail }: { detail: RunDetailResponse }) {
  const outcome = resolveOutcome(detail);

  if (outcome.kind === 'NOT_DECIDED') {
    return (
      <Card className="type-caption text-ink-muted" aria-label="Kết quả đối soát">
        Chưa có quyết định. Quay lại bước trước để ký duyệt.
      </Card>
    );
  }

  if (outcome.kind === 'RUNNING') {
    return (
      <Card className="flex items-center gap-2 border-info-border bg-info-bg text-xs text-info-text" aria-label="Kết quả đối soát">
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
        <span>Hệ thống đang thực thi các bước xử lý. Kết quả sẽ tự cập nhật khi hoàn tất.</span>
      </Card>
    );
  }

  if (outcome.kind === 'REJECTED') {
    return (
      <Card className="flex items-start gap-2 text-sm" aria-label="Kết quả đối soát">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <div>
          <div className="type-card-label text-ink">Hồ sơ đã được từ chối và đóng lại</div>
          <p className="type-caption text-ink-secondary">Không thực hiện bút toán tài chính nào.</p>
        </div>
      </Card>
    );
  }

  if (outcome.kind === 'FAILED') {
    const explained = outcome.errorCode ? explainErrorCode(outcome.errorCode) : null;
    return (
      <Card className="space-y-1 border-warning-border bg-warning-bg text-warning-text" aria-label="Kết quả đối soát">
        <div className="type-card-label flex items-center gap-1.5">
          <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
          Thực thi không thành công
        </div>
        <p className="type-caption">
          Lý do: <span className="font-medium">{explained?.cause ?? 'Hệ thống gặp sự cố trong quá trình thực thi'}</span>.
          Hệ thống đã hoàn tác về trạng thái an toàn.
        </p>
      </Card>
    );
  }

  if (outcome.kind === 'FAKE_BILL') {
    return (
      <Card className="space-y-2.5 border-danger-border bg-danger-bg/40 text-sm" aria-label="Kết quả đối soát">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="type-card-label flex items-center gap-1.5 text-danger-text">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            Xác nhận giao dịch giả mạo — không ghi bút toán kế toán
          </div>
          <Pill tone="danger">Chỉ ghi nhật ký</Pill>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="text-ink-muted">Mã giao dịch</dt>
          <dd className="font-mono font-semibold text-ink">{outcome.txnId ?? '—'}</dd>
          <dt className="text-ink-muted">Bút toán tài chính</dt>
          <dd className="font-semibold text-ink">{outcome.coreWrites}</dd>
        </dl>
        {outcome.warningDraft && (
          <div className="space-y-1.5 rounded-xl border border-line bg-surface p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="type-caption font-semibold text-ink">Nội dung cảnh báo gửi Chủ quán</span>
              <CopyButton text={outcome.warningDraft} />
            </div>
            <p className="type-caption whitespace-pre-wrap text-ink-secondary">{outcome.warningDraft}</p>
          </div>
        )}
      </Card>
    );
  }

  return (
    <Card className="space-y-2.5 border-success-border bg-success-bg/40 text-sm" aria-label="Kết quả đối soát">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-success-text">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {outcome.kind === 'RETRY_SETTLEMENT' ? 'Đã gạch nợ bù cho Chủ quán' : 'Đã hoàn tiền về ví khách'}
        </div>
        <Pill tone="success">Hoàn tất một chạm</Pill>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        <dt className="text-ink-muted">Mã giao dịch</dt>
        <dd className="font-mono font-semibold text-ink">{outcome.txnId ?? '—'}</dd>
        <dt className="text-ink-muted">Số tiền</dt>
        <dd className="font-semibold tabular-nums text-ink">{formatVnd(outcome.amountVnd)}</dd>
        <dt className="text-ink-muted">Mã biên nhận</dt>
        <dd className="font-mono text-ink">{outcome.receiptId ?? '—'}</dd>
      </dl>
    </Card>
  );
}
