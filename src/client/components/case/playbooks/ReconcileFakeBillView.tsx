import type { RunDetailResponse, Transaction3WayResult } from '@shared/types';
import { VisionOcrPanel } from '@client/components/case/ocr/VisionOcrPanel';
import { formatVnd } from '@client/lib/format';
import { isReconcilePayload, latestFinqlPayload } from '@client/lib/run-rules';

function StatusCell({ label, value, warn }: { label: string; value: string; warn: boolean }) {
  return (
    <div className={`rounded p-2 ${warn ? 'border border-amber-700/60 bg-amber-950/30 text-amber-200' : 'bg-slate-950'}`}>
      <div className="font-sans text-[10px] text-slate-500">{label}</div>
      {value}
    </div>
  );
}

/** PB2 Hybrid Forensics: layer 1 OCR of the bill (O8), layer 2 the 3-way ledger reconciliation. */
export function ReconcileFakeBillView({ detail }: { detail: RunDetailResponse }) {
  const recon = latestFinqlPayload(detail, isReconcilePayload) as unknown as Transaction3WayResult | null;

  return (
    <div className="space-y-3">
      <VisionOcrPanel
        detail={detail}
        target="PB2_BILL"
        title="Lớp 1 · Đọc ảnh Bill chuyển khoản (OCR)"
        description="Mã giao dịch đã xác nhận sẽ được đối soát với Sổ cái 3 bên (RECONCILE TXN). Điểm bất thường hình ảnh chỉ là tín hiệu phụ."
      />

      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1.5">
        <div className="font-semibold text-white">Lớp 2 · Đối chiếu Sổ cái 3 bên (Ground Truth)</div>
        {!recon ? (
          <p className="text-slate-400">Chưa có kết quả RECONCILE TXN — xác nhận mã giao dịch ở Lớp 1 để đối soát.</p>
        ) : recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER' ? (
          <div className="p-2 rounded bg-rose-950/60 border border-rose-600/50 text-rose-200 font-mono">
            NOT_FOUND_IN_LEDGER — Mã {recon.txn_id} không tồn tại trên Core Ledger → 100% Fake Bill
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="font-mono text-[11px] text-slate-300">
              {recon.record.txn_id} · {formatVnd(recon.record.amount_vnd)} · merchant {recon.record.merchant_id}
              {recon.record.error_code && <span className="text-amber-300"> · {recon.record.error_code}</span>}
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
              <StatusCell label="Ví (Wallet)" value={recon.record.wallet_ledger_status} warn={false} />
              <StatusCell label="NAPAS" value={recon.record.bank_switch_status} warn={recon.record.bank_switch_status !== 'SETTLED'} />
              <StatusCell label="Merchant" value={recon.record.merchant_ack_status} warn={recon.record.merchant_ack_status !== 'CONFIRMED'} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
