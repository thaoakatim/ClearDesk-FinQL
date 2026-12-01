import type { EstateSettlementPlan } from '@shared/types';
import { Scale } from 'lucide-react';
import { formatVnd } from '@client/lib/format';

/** Điều 615 BLDS 2015 settlement maths from `policyEvaluation.estateSettlement` (F7). */
export function EstateSettlementTable({ plan, phase2 }: { plan: EstateSettlementPlan; phase2: boolean }) {
  const rows: Array<{ label: string; value: number; note?: string; tone?: string }> = [
    { label: 'Tổng di sản (Ví + Túi Thần Tài)', value: plan.totalEstateAssetsVnd },
    { label: 'Khoản vay đối tác có ủy quyền trích nợ', value: plan.authorizedPartnerLoansVnd, tone: 'text-slate-400' },
    {
      label: 'Khấu trừ nợ (CAP_DEBT_TO_ESTATE)',
      value: -plan.deductedDebtVnd,
      note: plan.capApplied ? 'Đã áp trần: nợ vượt di sản, chỉ khấu trừ trong phạm vi di sản (Điều 615).' : undefined,
      tone: 'text-rose-300',
    },
    {
      label: 'Tạm giữ tranh chấp (hold_vnd)',
      value: -plan.holdVnd,
      note: plan.holdVnd > 0 ? 'Giữ riêng phần tranh chấp; không chặn chi trả phần không tranh chấp.' : undefined,
      tone: 'text-amber-300',
    },
  ];

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
          <Scale className="h-3.5 w-3.5 text-amber-300" />
          Bảng tính di sản ròng
        </div>
        <span className="text-[10px] text-slate-500">{phase2 ? 'Pha 2 · số liệu áp dụng khi tất toán' : 'Pha 1 · số liệu dự kiến'}</span>
      </div>
      <table className="w-full border-collapse">
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b border-slate-800 align-top">
              <td className="py-1.5 pr-2 text-slate-300">
                {row.label}
                {row.note && <div className="text-[10px] text-amber-200/80">{row.note}</div>}
              </td>
              <td className={`py-1.5 text-right font-mono tabular-nums ${row.tone ?? 'text-slate-100'}`}>
                {row.value < 0 ? `−${formatVnd(-row.value)}` : formatVnd(row.value)}
              </td>
            </tr>
          ))}
          <tr className="bg-pink-950/30">
            <td className="px-1 py-2 font-semibold text-pink-200">Chi trả ròng cho người thừa kế</td>
            <td className="px-1 py-2 text-right font-mono text-sm font-bold tabular-nums text-pink-200">
              {formatVnd(plan.netPayoutVnd)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
