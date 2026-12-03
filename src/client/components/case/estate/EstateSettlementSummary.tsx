import type { EstateOutboxEntry, EstateSettlementPlan, RunDetailResponse } from '@shared/types';
import { Banknote, Users } from 'lucide-react';
import { EstateSettlementTable } from '@client/components/case/estate/EstateSettlementTable';
import { LoadingLabel } from '@client/components/common/Skeleton';
import { Card, Pill } from '@client/components/ui';
import { formatVnd } from '@client/lib/format';
import { isEstatePhase2 } from '@client/lib/run-rules';

interface HeirPayout {
  fullName: string;
  sharePercent: number;
  payoutVnd: number;
}

interface SettlementNotice {
  plan: EstateSettlementPlan;
  heirs: HeirPayout[];
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseHeirs(value: unknown): HeirPayout[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): HeirPayout[] => {
    if (typeof item !== 'object' || item === null) return [];
    const rec = item as Record<string, unknown>;
    const share = num(rec.sharePercent);
    const payout = num(rec.payoutVnd);
    if (typeof rec.fullName !== 'string' || share === null || payout === null) return [];
    return [{ fullName: rec.fullName, sharePercent: share, payoutVnd: payout }];
  });
}

/** Figures of the RELEASED settlement notice (Saga Step 4), the authoritative numbers once the estate is closed. */
function readReleasedNotice(outbox: EstateOutboxEntry[], planFallback: EstateSettlementPlan | null): SettlementNotice | null {
  const entry = outbox.find((e) => e.kind === 'SETTLEMENT_NOTICE' && e.status === 'RELEASED');
  if (!entry) return null;
  const p = entry.payload_json;
  const total = num(p.totalEstateAssetsVnd);
  const deducted = num(p.deductedDebtVnd);
  const hold = num(p.holdVnd);
  const net = num(p.netPayoutVnd);
  if (total === null || deducted === null || hold === null || net === null) return null;
  return {
    plan: {
      totalEstateAssetsVnd: total,
      authorizedPartnerLoansVnd: planFallback?.authorizedPartnerLoansVnd ?? deducted,
      deductedDebtVnd: deducted,
      capApplied: p.capApplied === true,
      holdVnd: hold,
      netPayoutVnd: net,
    },
    heirs: parseHeirs(p.heirs),
  };
}

/**
 * Settlement summary of PB4: net payout KPI, the Điều 615 maths table and, once the settlement notice is
 * RELEASED, the split between heirs. Before settlement the figures are the policy's projection.
 */
export function EstateSettlementSummary({ detail }: { detail: RunDetailResponse }) {
  const projected = detail.policyEvaluation?.estateSettlement ?? null;
  const notice = readReleasedNotice(detail.outbox ?? [], projected);
  const plan = notice?.plan ?? projected;

  if (!plan) {
    return (
      <Card className="space-y-1 text-sm">
        <div className="type-card-label flex items-center gap-2 text-ink">
          <Banknote className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Tổng kết tất toán di sản
        </div>
        <LoadingLabel text="Chưa có số liệu di sản (cần kết quả AUDIT ESTATE_CLAIM)." />
      </Card>
    );
  }

  const settled = notice !== null;
  const phase2 = isEstatePhase2(detail);

  return (
    <div className="space-y-3">
      <Card className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="type-card-label flex items-center gap-2 text-ink">
            <Banknote className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
            Tổng kết tất toán di sản
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {plan.capApplied && <Pill tone="warning">Đã áp trần nợ (Điều 615)</Pill>}
            {plan.holdVnd > 0 && <Pill tone="warning">Giữ tranh chấp {formatVnd(plan.holdVnd)}</Pill>}
            <Pill tone={settled ? 'success' : 'brand'}>{settled ? 'Đã tất toán · CLOSED_ESTATE_SETTLED' : 'Số liệu dự kiến'}</Pill>
          </div>
        </div>
        <div className="rounded-tile border border-momo-pink-minus1 bg-momo-pink-minus2 px-4 py-3">
          <div className="type-caption text-ink-secondary">Chi trả ròng cho người thừa kế</div>
          <div className="type-kpi tabular-nums text-momo-pink-plus2">{formatVnd(plan.netPayoutVnd)}</div>
        </div>
      </Card>

      <EstateSettlementTable plan={plan} phase2={phase2 || settled} />

      <Card className="space-y-2.5 text-sm">
        <div className="type-card-label flex items-center gap-2 text-ink">
          <Users className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Chia cho người thừa kế
        </div>
        {notice && notice.heirs.length > 0 ? (
          <div className="overflow-hidden rounded-[10px] border border-line">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <th scope="col" className="px-3 py-2">
                    Người thừa kế
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Tỷ lệ
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Số tiền nhận
                  </th>
                </tr>
              </thead>
              <tbody>
                {notice.heirs.map((heir) => (
                  <tr key={`${heir.fullName}:${heir.sharePercent}`} className="border-b border-line last:border-b-0">
                    <td className="px-3 py-2 text-ink">{heir.fullName}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-secondary">{heir.sharePercent}%</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">{formatVnd(heir.payoutVnd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="type-caption text-ink-muted">
            Bảng chia theo tỷ lệ hưởng hiện sau khi Hội sở ký duyệt và Saga Step 4 phát hành Thông báo tất toán di sản.
          </p>
        )}
      </Card>
    </div>
  );
}
