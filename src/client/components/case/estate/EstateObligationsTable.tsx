import type { EstateObligationCategory, HtkhEstateAdvisory } from '@shared/types';
import { ListChecks } from 'lucide-react';
import { LoadingLabel } from '@client/components/common/Skeleton';
import { Card } from '@client/components/ui';
import { formatVnd } from '@client/lib/format';
import { OBLIGATION_CATEGORY_LABELS } from '@client/lib/run-rules';

/** What Phase 1 and Phase 2 do with each of the 4 MoMo obligation groups (policy-engine rules). */
const CATEGORY_HANDLING: Record<EstateObligationCategory, { group: string; handling: string }> = {
  PARTNER_LOAN: {
    group: 'Nhóm 1',
    handling: 'Pha 1 tạm giữ. Pha 2 khấu trừ trong phạm vi di sản có ủy quyền trích nợ (Điều 615).',
  },
  AUTO_DEBIT_BANK: { group: 'Nhóm 2', handling: 'Pha 1 tạm dừng (SUSPENDED_ESTATE). Pha 2 hủy vĩnh viễn (CANCELLED).' },
  RECURRING_SUBSCRIPTION: { group: 'Nhóm 3', handling: 'Pha 1 tạm dừng (SUSPENDED_ESTATE). Pha 2 hủy vĩnh viễn (CANCELLED).' },
  PENDING_DISPUTE_FEE: { group: 'Nhóm 4', handling: 'Giữ riêng phần tranh chấp trong hold_vnd; không chặn chi trả phần còn lại.' },
};

const CATEGORY_ORDER = Object.keys(CATEGORY_HANDLING) as EstateObligationCategory[];

/**
 * Scan result of the 4 MoMo obligation groups with the way each group is handled per phase. Reads the group
 * totals from the HTKH advisory (an omitted group shows as 0 khoản). Static card, never lifts.
 */
export function EstateObligationsTable({ advisory }: { advisory: HtkhEstateAdvisory | null | undefined }) {
  if (!advisory) {
    return (
      <Card className="space-y-1 text-sm">
        <div className="type-card-label flex items-center gap-2 text-ink">
          <ListChecks className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Quét 4 nhóm nghĩa vụ MoMo
        </div>
        <LoadingLabel text="Đang quét… (sau khi AUDIT ESTATE_CLAIM hoàn tất, bảng nghĩa vụ sẽ tự hiện)" />
      </Card>
    );
  }

  const groups = CATEGORY_ORDER.map(
    (category) =>
      advisory.assetAndObligationTable.obligationGroups.find((g) => g.category === category) ?? {
        category,
        totalVnd: 0,
        itemCount: 0,
      },
  );
  const totalVnd = groups.reduce((sum, g) => sum + g.totalVnd, 0);
  const totalItems = groups.reduce((sum, g) => sum + g.itemCount, 0);

  return (
    <Card className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-2 text-ink">
          <ListChecks className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Quét 4 nhóm nghĩa vụ MoMo
        </div>
        <span className="type-caption tabular-nums text-ink-muted">
          {totalItems} khoản · {formatVnd(totalVnd)}
        </span>
      </div>
      <div className="overflow-x-auto rounded-[10px] border border-line">
        <table className="w-full min-w-[520px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line bg-subtle text-left text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
              <th scope="col" className="px-3 py-2">
                Nhóm nghĩa vụ
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Số khoản
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Tổng tiền
              </th>
              <th scope="col" className="px-3 py-2">
                Cách xử lý
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => {
              const info = CATEGORY_HANDLING[group.category];
              return (
                <tr key={group.category} className="border-b border-line align-top last:border-b-0">
                  <td className="px-3 py-2 text-ink">
                    <span className="font-semibold">{info.group}</span> · {OBLIGATION_CATEGORY_LABELS[group.category]}
                    <div className="font-mono text-[11px] text-ink-muted">{group.category}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-ink">{group.itemCount}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-danger-text">{formatVnd(group.totalVnd)}</td>
                  <td className="type-caption px-3 py-2 text-ink-secondary">{info.handling}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
