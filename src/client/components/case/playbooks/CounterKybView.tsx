import type { MerchantKybRecord, RunDetailResponse } from '@shared/types';

export function CounterKybView({ detail }: { detail: RunDetailResponse }) {
  const finqlTask = detail.tasks.find((t) => t.task_type === 'FINQL_QUERY' && t.result_payload);
  const kyb = (finqlTask?.result_payload ?? null) as unknown as MerchantKybRecord | null;

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2 text-xs">
      <div className="font-semibold text-slate-100">Thẩm định KYB Tại Quầy (Lightweight)</div>
      <div className="grid grid-cols-3 gap-2">
        <img src="/samples/kyb-owner-cccd.png" alt="CCCD mẫu" className="h-20 rounded border border-slate-700 object-contain bg-slate-950" />
        <img src="/samples/kyb-business-license.png" alt="GPKD mẫu" className="h-20 rounded border border-slate-700 object-contain bg-slate-950" />
        <img src="/samples/kyb-storefront.png" alt="Mặt tiền quán" className="h-20 rounded border border-slate-700 object-contain bg-slate-950" />
      </div>
      {kyb && (
        <div className="space-y-1 font-mono text-[11px] text-slate-300">
          <div>Merchant: {kyb.business_name} ({kyb.merchant_id})</div>
          <div>Chủ hộ: {kyb.owner_name} · CCCD: {kyb.owner_cccd}</div>
          <div className={kyb.shared_device_accounts > 3 ? 'text-rose-400 font-bold' : 'text-emerald-300'}>
            Shared Device Accounts: {kyb.shared_device_accounts} {kyb.shared_device_accounts > 3 ? '(CỜ ĐỎ MERCHANT MA)' : ''}
          </div>
        </div>
      )}
    </div>
  );
}
