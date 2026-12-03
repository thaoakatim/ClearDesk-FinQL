import type { EstateSettlementPlan } from '@shared/types';
import { Scale } from 'lucide-react';
import { Card } from '@client/components/ui';
import { formatVnd } from '@client/lib/format';

/** Điều 615 BLDS 2015 settlement maths from `policyEvaluation.estateSettlement` (F7). Static card, never lifts. */
export function EstateSettlementTable({ plan, phase2 }: { plan: EstateSettlementPlan; phase2: boolean }) {
  const rows: Array<{ label: string; value: number; note?: string; tone?: string }> = [
    { label: 'Tổng di sản (Ví + Túi Thần Tài)', value: plan.totalEstateAssetsVnd },
    { label: 'Khoản vay đối tác có ủy quyền trích nợ', value: plan.authorizedPartnerLoansVnd, tone: 'text-ink-muted' },
    {
      label: 'Khấu trừ nợ (CAP_DEBT_TO_ESTATE)',
      value: -plan.deductedDebtVnd,
      note: plan.capApplied ? 'Đã áp trần: nợ vượt di sản, chỉ khấu trừ trong phạm vi di sản (Điều 615).' : undefined,
      tone: 'text-danger-text',
    },
    {
      label: 'Tạm giữ tranh chấp (hold_vnd)',
      value: -plan.holdVnd,
      note: plan.holdVnd > 0 ? 'Giữ riêng phần tranh chấp; không chặn chi trả phần không tranh chấp.' : undefined,
      tone: 'text-warning-text',
    },
  ];

  return (
    <Card className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-2 font-semibold text-ink">
          <Scale className="h-4 w-4 text-momo-pink-plus2" />
          Bảng tính di sản ròng
        </div>
        <span className="type-caption text-ink-muted">
          {phase2 ? 'Pha 2 · số liệu áp dụng khi tất toán' : 'Pha 1 · số liệu dự kiến'}
        </span>
      </div>
      <div className="overflow-hidden rounded-[10px] border border-line">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line bg-subtle text-left text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
              <th scope="col" className="px-3 py-2">
                Khoản mục
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Số tiền
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-line align-top">
                <td className="px-3 py-2 text-ink-secondary">
                  {row.label}
                  {row.note && <div className="text-[11px] text-warning-text">{row.note}</div>}
                </td>
                <td className={`px-3 py-2 text-right font-mono tabular-nums ${row.tone ?? 'text-ink'}`}>
                  {row.value < 0 ? `−${formatVnd(-row.value)}` : formatVnd(row.value)}
                </td>
              </tr>
            ))}
            <tr className="bg-momo-pink-minus2">
              <td className="px-3 py-2.5 font-semibold text-momo-pink-plus2">Chi trả ròng cho người thừa kế</td>
              <td className="px-3 py-2.5 text-right font-mono text-sm font-bold tabular-nums text-momo-pink-plus2">
                {formatVnd(plan.netPayoutVnd)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}
