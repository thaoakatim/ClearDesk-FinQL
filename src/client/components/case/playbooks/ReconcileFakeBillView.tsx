import { useState } from 'react';
import type { RunDetailResponse, Transaction3WayResult } from '@shared/types';
import { Image } from 'lucide-react';

const SAMPLE_BILLS = [
  { label: 'Mẫu 1: Bill Giả (Fake Bill)', path: '/samples/fake-bill-edited.png' },
  { label: 'Mẫu 2: Bill Thật Kẹt NAPAS 68', path: '/samples/napas-timeout-bill.png' },
];

export function ReconcileFakeBillView({ detail }: { detail: RunDetailResponse }) {
  const [selectedSample, setSelectedSample] = useState(SAMPLE_BILLS[0].path);
  const finqlTask = detail.tasks.find((t) => t.task_type === 'FINQL_QUERY' && t.result_payload);
  const recon = (finqlTask?.result_payload ?? null) as unknown as Transaction3WayResult | null;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Image className="h-3.5 w-3.5 text-pink-400" />
          Chọn Ảnh Mẫu 1-Click (Playbook 2 Hybrid Forensics)
        </div>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_BILLS.map((sample) => (
            <button
              key={sample.path}
              type="button"
              onClick={() => setSelectedSample(sample.path)}
              className={`px-2.5 py-1 rounded text-xs border ${
                selectedSample === sample.path
                  ? 'border-pink-500 bg-pink-950/40 text-pink-200'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              {sample.label}
            </button>
          ))}
        </div>
        <img src={selectedSample} alt="Sample Bill" className="h-28 rounded border border-slate-700 object-contain bg-slate-950" />
      </div>

      {recon && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1.5">
          <div className="font-semibold text-white">Đối chiếu Sổ cái 3 Bên (Ground Truth)</div>
          {recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER' ? (
            <div className="p-2 rounded bg-rose-950/60 border border-rose-600/50 text-rose-200 font-mono">
              NOT_FOUND_IN_LEDGER — Mã {recon.txn_id} không tồn tại trên Core Ledger → 100% Fake Bill
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div className="p-2 rounded bg-slate-950">Wallet: {recon.record.wallet_ledger_status}</div>
              <div className="p-2 rounded bg-slate-950">NAPAS: {recon.record.bank_switch_status}</div>
              <div className="p-2 rounded bg-slate-950">Merchant: {recon.record.merchant_ack_status}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
