import { useState, type ReactNode } from 'react';
import type { RunDetailResponse, Transaction3WayRecord, Transaction3WayResult, VisionResult } from '@shared/types';
import { samplesForTarget } from '@shared/vision-samples';
import { ArrowRight, Ban, Landmark, ScanSearch, Store, TriangleAlert, Wallet, ZoomIn } from 'lucide-react';
import { VisionOcrPanel } from '@client/components/case/ocr/VisionOcrPanel';
import { Lightbox } from '@client/components/common/Lightbox';
import { Card, Pill, type PillTone } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { formatVnd } from '@client/lib/format';
import { isReconcilePayload, latestFinqlPayload, visionResultsFor } from '@client/lib/run-rules';

/** Image-edit score from which the secondary hint is highlighted (the server uses its own threshold for the rule text). */
const ANOMALY_HINT_FROM = 70;

/**
 * PB2 step 1: bill OCR. The 1-click samples (`fake-bill-edited`, `napas-timeout-bill`), upload, OCR result
 * and the human confirmation all live in `VisionOcrPanel`; this panel adds a zoomable preview of the samples.
 */
export function BillVisionPanel({ detail }: { detail: RunDetailResponse }) {
  const samples = samplesForTarget('PB2_BILL');
  const [zoomed, setZoomed] = useState<{ src: string; caption: string } | null>(null);

  return (
    <div className="space-y-3">
      <VisionOcrPanel
        detail={detail}
        target="PB2_BILL"
        title="Lớp 1 · Đọc ảnh Bill chuyển khoản (OCR)"
        description="Mã giao dịch đã xác nhận sẽ được đối soát với Sổ cái 3 bên (RECONCILE TXN). Điểm bất thường hình ảnh chỉ là tín hiệu phụ."
      />
      {samples.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Xem trước ảnh mẫu">
          <span className="type-caption text-ink-muted">Xem cỡ lớn ảnh mẫu:</span>
          {samples.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => setZoomed({ src: sample.publicPath, caption: sample.label })}
              aria-label={`Xem ảnh ${sample.label} cỡ lớn`}
              className="group relative size-12 overflow-hidden rounded-[10px] border border-line bg-subtle transition-momo hover:border-momo-pink-minus1 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
            >
              <img src={sample.publicPath} alt="" className="h-full w-full object-cover" />
              <span className="absolute inset-0 hidden items-center justify-center bg-surface/80 group-hover:flex">
                <ZoomIn className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      )}
      {zoomed && <Lightbox src={zoomed.src} alt={zoomed.caption} onClose={() => setZoomed(null)} />}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 3-way matrix
// -----------------------------------------------------------------------------

type LedgerTone = Extract<PillTone, 'success' | 'warning' | 'danger' | 'info' | 'neutral'>;

const WALLET_META: Record<Transaction3WayRecord['wallet_ledger_status'], { tone: LedgerTone; note: string }> = {
  DEBITED: { tone: 'success', note: 'Ví đã trừ tiền khách hàng.' },
  REFUNDED: { tone: 'info', note: 'Ví đã hoàn tiền cho khách hàng.' },
  NOT_CHARGED: { tone: 'neutral', note: 'Ví chưa trừ tiền.' },
};

const NAPAS_META: Record<Transaction3WayRecord['bank_switch_status'], { tone: LedgerTone; note: string }> = {
  SETTLED: { tone: 'success', note: 'NAPAS đã quyết toán cho đối tác.' },
  TIMEOUT_68: { tone: 'warning', note: 'Mã 68: NAPAS chưa phản hồi, tiền có thể vẫn đang chờ quyết toán.' },
  FAILED: { tone: 'danger', note: 'NAPAS từ chối, tiền sẽ không tới Merchant.' },
};

const MERCHANT_META: Record<Transaction3WayRecord['merchant_ack_status'], { tone: LedgerTone; note: string }> = {
  CONFIRMED: { tone: 'success', note: 'Merchant đã xác nhận nhận tiền.' },
  UNNOTIFIED: { tone: 'warning', note: 'Merchant chưa nhận được thông báo.' },
};

const TILE_FRAME: Record<LedgerTone, string> = {
  success: 'border-success-border',
  warning: 'border-warning-border bg-warning-bg/40',
  danger: 'border-danger-border bg-danger-bg/40',
  info: 'border-info-border',
  neutral: 'border-line',
};

function LedgerTile({
  icon,
  title,
  status,
  tone,
  note,
}: {
  icon: ReactNode;
  title: string;
  status: string;
  tone: LedgerTone;
  note: string;
}) {
  return (
    <Card padding="sm" className={cx('min-w-0 space-y-2', TILE_FRAME[tone])} aria-label={`${title}: ${status}`}>
      <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        <span className="text-momo-pink-plus2">{icon}</span>
        {title}
      </div>
      <Pill tone={tone} className="font-mono">
        {status}
      </Pill>
      <p className="type-caption text-ink-secondary">{note}</p>
    </Card>
  );
}

function Banner({ tone, icon, children }: { tone: 'danger' | 'warning'; icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-[13px]',
        tone === 'danger'
          ? 'border-danger-border bg-danger-bg text-danger-text'
          : 'border-warning-border bg-warning-bg text-warning-text',
      )}
    >
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}

/** Newest confirmed bill OCR with a score, else the newest one with a score; the score is only a hint. */
function billAnomaly(detail: RunDetailResponse): VisionResult | null {
  const scored = visionResultsFor(detail, 'PB2_BILL').filter((r) => r.visualAnomalyScore !== null);
  if (scored.length === 0) return null;
  const confirmed = scored.filter((r) => r.status === 'CONFIRMED');
  const pool = confirmed.length > 0 ? confirmed : scored;
  return pool[pool.length - 1];
}

function AnomalyHint({ result }: { result: VisionResult }) {
  const score = result.visualAnomalyScore as number;
  return (
    <div
      className={cx(
        'type-caption flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[10px] border px-3 py-2',
        score >= ANOMALY_HINT_FROM ? 'border-warning-border bg-warning-bg text-warning-text' : 'border-line bg-subtle text-ink-secondary',
      )}
    >
      <Pill tone="neutral">Tín hiệu phụ</Pill>
      <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />
      <span>
        Điểm bất thường hình ảnh <span className="font-mono font-semibold tabular-nums">{score}/100</span>. Chỉ để tham
        khảo: kết luận Fake Bill luôn dựa trên Sổ cái, không dựa trên ảnh.
      </span>
    </div>
  );
}

/**
 * PB2 step 2: the 3-way matrix Wallet ledger / NAPAS switch / Merchant ack. The verdict comes only from the ledger
 * (`RECONCILE TXN`); the OCR image score is shown last, as a hint.
 */
export function ReconcileMatrixPanel({ detail }: { detail: RunDetailResponse }) {
  const recon = latestFinqlPayload(detail, isReconcilePayload) as unknown as Transaction3WayResult | null;
  const policy = detail.policyEvaluation;
  const anomaly = billAnomaly(detail);
  const mismatch = (policy?.warnings ?? []).filter((w) => w.code === 'AMOUNT_MISMATCH');

  return (
    <Card className="space-y-3 text-sm" aria-label="Đối chiếu Sổ cái 3 bên">
      <div className="type-card-label text-ink">Lớp 2 · Đối chiếu Sổ cái 3 bên (Ground Truth)</div>

      {!recon ? (
        <p className="type-caption text-ink-muted">
          Chưa có kết quả RECONCILE TXN. Hãy xác nhận mã giao dịch ở Lớp 1 để đối soát.
        </p>
      ) : recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER' ? (
        <>
          <Banner tone="danger" icon={<Ban className="h-4 w-4" aria-hidden="true" />}>
            <div className="text-[15px] font-bold">100% Fake Bill</div>
            <div>
              Mã giao dịch <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[12px] font-semibold">{recon.txn_id}</code>{' '}
              không tồn tại trên Core Ledger.
            </div>
            <div className="font-mono text-[11px]">NOT_FOUND_IN_LEDGER</div>
          </Banner>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <LedgerTile icon={<Wallet className="h-4 w-4" />} title="Sổ cái Ví" status="NOT_FOUND" tone="danger" note="Không có bút toán cho mã này." />
            <LedgerTile icon={<Landmark className="h-4 w-4" />} title="Cổng NAPAS" status="NOT_FOUND" tone="danger" note="Không có lệnh chuyển qua cổng thanh toán." />
            <LedgerTile icon={<Store className="h-4 w-4" />} title="Merchant" status="NOT_FOUND" tone="danger" note="Merchant không ghi nhận khoản thu." />
          </div>
        </>
      ) : (
        <>
          <div className="type-caption flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-secondary">
            <code className="font-mono font-semibold text-ink">{recon.record.txn_id}</code>
            <span className="font-semibold tabular-nums text-ink">{formatVnd(recon.record.amount_vnd)}</span>
            <span>
              Merchant <code className="font-mono">{recon.record.merchant_id}</code>
            </span>
            {recon.record.error_code && <Pill tone="warning" className="font-mono">{recon.record.error_code}</Pill>}
          </div>
          <div className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
            <LedgerTile
              icon={<Wallet className="h-4 w-4" />}
              title="Sổ cái Ví"
              status={recon.record.wallet_ledger_status}
              tone={WALLET_META[recon.record.wallet_ledger_status].tone}
              note={WALLET_META[recon.record.wallet_ledger_status].note}
            />
            <ArrowRight className="hidden self-center text-ink-disabled sm:block" size={16} aria-hidden="true" />
            <LedgerTile
              icon={<Landmark className="h-4 w-4" />}
              title="Cổng NAPAS"
              status={recon.record.bank_switch_status}
              tone={NAPAS_META[recon.record.bank_switch_status].tone}
              note={NAPAS_META[recon.record.bank_switch_status].note}
            />
            <ArrowRight className="hidden self-center text-ink-disabled sm:block" size={16} aria-hidden="true" />
            <LedgerTile
              icon={<Store className="h-4 w-4" />}
              title="Merchant"
              status={recon.record.merchant_ack_status}
              tone={MERCHANT_META[recon.record.merchant_ack_status].tone}
              note={MERCHANT_META[recon.record.merchant_ack_status].note}
            />
          </div>
          {recon.record.bank_switch_status === 'TIMEOUT_68' && (
            <Banner tone="warning" icon={<TriangleAlert className="h-4 w-4" aria-hidden="true" />}>
              <div className="font-semibold">TIMEOUT_68: tiền đã trừ ví nhưng NAPAS chưa phản hồi</div>
              <div>
                Hành động đề xuất:{' '}
                <span className="font-semibold">
                  {policy?.recommendedAction ?? 'Duyệt gạch nợ bù 1 chạm cho Chủ quán (Idempotent)'}
                </span>
              </div>
            </Banner>
          )}
        </>
      )}

      {mismatch.map((warning) => (
        <Banner key={`${warning.code}:${warning.message}`} tone="warning" icon={<TriangleAlert className="h-4 w-4" aria-hidden="true" />}>
          <div className="font-mono text-[11px] font-semibold">AMOUNT_MISMATCH</div>
          <div>{warning.message}</div>
        </Banner>
      ))}

      {recon?.reconciliationStatus === 'NOT_FOUND_IN_LEDGER' && policy && (
        <p className="type-caption text-ink-secondary">
          <span className="font-semibold text-ink">Đề xuất của Policy: </span>
          {policy.recommendedAction}
        </p>
      )}

      {anomaly && <AnomalyHint result={anomaly} />}
    </Card>
  );
}

/** PB2 Hybrid Forensics: layer 1 OCR of the bill (O8), layer 2 the 3-way ledger reconciliation. */
export function ReconcileFakeBillView({ detail }: { detail: RunDetailResponse }) {
  return (
    <div className="space-y-3">
      <BillVisionPanel detail={detail} />
      <ReconcileMatrixPanel detail={detail} />
    </div>
  );
}
