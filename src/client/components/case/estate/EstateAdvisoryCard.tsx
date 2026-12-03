import type { EstateObligationCategory, EstateOutboxEntry, HtkhEstateAdvisory } from '@shared/types';
import { HeartHandshake, Landmark, Siren } from 'lucide-react';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { CopyButton } from '@client/components/common/CopyButton';
import { LoadingLabel } from '@client/components/common/Skeleton';
import { Card, Pill } from '@client/components/ui';
import { formatVnd } from '@client/lib/format';
import { OBLIGATION_CATEGORY_LABELS } from '@client/lib/run-rules';

function draftText(draft: HtkhEstateAdvisory['familyCondolenceDraft']): string {
  const steps = draft.nextSteps.map((step, i) => `${i + 1}. ${step}`).join('\n');
  return `${draft.greeting}\n\n${draft.body}${steps ? `\n\nCác bước tiếp theo:\n${steps}` : ''}`;
}


/** The 4 MoMo obligation groups in display order; a group the server omitted is shown as empty (0 khoản). */
const OBLIGATION_ORDER = Object.keys(OBLIGATION_CATEGORY_LABELS) as EstateObligationCategory[];

/** Standalone Block B card ("B · Bảng kê tài sản & 4 nhóm nghĩa vụ") so HoldStep can place it at the top of the right pane. */
export function EstateAssetInventoryCard({
  advisory,
}: {
  advisory: HtkhEstateAdvisory | null | undefined;
}) {
  if (!advisory) {
    return (
      <Card className="space-y-1 border-line text-sm">
        <div className="type-card-label flex items-center gap-1.5 font-semibold text-ink">
          <Landmark className="h-4 w-4 text-momo-pink-plus2" />B · Bảng kê tài sản &amp; 4 nhóm nghĩa vụ
        </div>
        <LoadingLabel text="Đang tổng hợp bảng kê tài sản…" />
      </Card>
    );
  }

  const { assetAndObligationTable: table } = advisory;
  const groups = OBLIGATION_ORDER.map(
    (category) =>
      table.obligationGroups.find((g) => g.category === category) ?? { category, totalVnd: 0, itemCount: 0 },
  );

  return (
    <Card className="space-y-2 text-sm">
      <div className="flex items-center gap-1.5 font-semibold text-ink">
        <Landmark className="h-4 w-4 text-momo-pink-plus2" />B · Bảng kê tài sản &amp; 4 nhóm nghĩa vụ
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
            <tr className="border-b border-line">
              <td className="px-3 py-2 text-ink-secondary">Số dư Ví MoMo</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-ink">
                {formatVnd(table.walletBalanceVnd)}
              </td>
            </tr>
            <tr className="border-b border-line">
              <td className="px-3 py-2 text-ink-secondary">Túi Thần Tài (tiết kiệm)</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-ink">
                {formatVnd(table.savingsBalanceVnd)}
              </td>
            </tr>
            {groups.map((group) => (
              <tr key={group.category} className="border-b border-line">
                <td className="px-3 py-2 text-ink-secondary">
                  {OBLIGATION_CATEGORY_LABELS[group.category] ?? group.category}
                  <span className="ml-1 font-mono text-[11px] text-ink-muted">
                    {group.category} · {group.itemCount} khoản
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-danger-text">
                  {formatVnd(group.totalVnd)}
                </td>
              </tr>
            ))}
            <tr className="bg-momo-pink-minus2">
              <td className="px-3 py-2.5 font-semibold text-momo-pink-plus2">Di sản ròng dự kiến</td>
              <td className="px-3 py-2.5 text-right font-mono text-sm font-bold tabular-nums text-momo-pink-plus2">
                {formatVnd(table.projectedNetEstateVnd)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** HTKH estate advisory, 3 blocks (F7). The family draft is "Đã phát hành" only when its Outbox row is RELEASED. Static card, never lifts. */
export function EstateAdvisoryCard({
  advisory,
  outbox,
  hideAssetTable = false,
}: {
  advisory: HtkhEstateAdvisory | null | undefined;
  outbox: EstateOutboxEntry[];
  hideAssetTable?: boolean;
}) {
  if (!advisory) {
    return (
      <Card className="space-y-1 border-momo-pink-minus1 text-sm">
        <div className="type-card-label font-semibold text-momo-pink-plus2">Tư vấn HTKH 3 khối (Thừa kế Tài sản Ví)</div>
        <LoadingLabel text="Đang tổng hợp… (sau khi AUDIT ESTATE_CLAIM hoàn tất, bản tư vấn sẽ tự hiện)" />
      </Card>
    );
  }

  const { internalUrgentAlert: alert, assetAndObligationTable: table, familyCondolenceDraft: draft } = advisory;
  const familyNotice = outbox.find((e) => e.kind === 'FAMILY_NOTICE') ?? null;
  const released = familyNotice?.status === 'RELEASED';
  const groups = OBLIGATION_ORDER.map(
    (category) =>
      table.obligationGroups.find((g) => g.category === category) ?? { category, totalVnd: 0, itemCount: 0 },
  );

  return (
    <Card className="space-y-4 border-[1.5px] border-momo-pink-minus1 text-sm">
      <div className="type-card-label font-semibold text-momo-pink-plus2">Tư vấn HTKH 3 khối (Thừa kế Tài sản Ví)</div>

      {/* Block A — internal urgent alert */}
      <div className="space-y-1.5 rounded-tile border border-warning-border bg-warning-bg p-3 text-warning-text">
        <div className="flex items-center gap-1.5 font-semibold">
          <Siren className="h-4 w-4 text-warning-solid" />A · Cảnh báo tác nghiệp khẩn (nội bộ)
        </div>
        <p className="text-ink">{alert.headline}</p>
        <ul className="list-disc space-y-0.5 pl-4 text-xs">
          <li>
            Rút tiền sau ngày mất:{' '}
            <span className="font-semibold">
              {alert.postMortemDrainingDetected ? 'CÓ — cần truy vết (POST_MORTEM_DRAINING_ALERT)' : 'Không phát hiện'}
            </span>
          </li>
          <li>
            Lệnh trích nợ tự động đang chờ:{' '}
            <span className="font-semibold tabular-nums">{alert.autoDebitCountPending}</span>
          </li>
        </ul>
      </div>

      {/* Block B — assets and the 4 MoMo obligation groups */}
      {!hideAssetTable && (
        <div className="space-y-2 rounded-tile border border-line bg-surface p-3">
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            <Landmark className="h-4 w-4 text-momo-pink-plus2" />B · Bảng kê tài sản &amp; 4 nhóm nghĩa vụ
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
                <tr className="border-b border-line">
                  <td className="px-3 py-2 text-ink-secondary">Số dư Ví MoMo</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-ink">
                    {formatVnd(table.walletBalanceVnd)}
                  </td>
                </tr>
                <tr className="border-b border-line">
                  <td className="px-3 py-2 text-ink-secondary">Túi Thần Tài (tiết kiệm)</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-ink">
                    {formatVnd(table.savingsBalanceVnd)}
                  </td>
                </tr>
                {groups.map((group) => (
                  <tr key={group.category} className="border-b border-line">
                    <td className="px-3 py-2 text-ink-secondary">
                      {OBLIGATION_CATEGORY_LABELS[group.category] ?? group.category}
                      <span className="ml-1 font-mono text-[11px] text-ink-muted">
                        {group.category} · {group.itemCount} khoản
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-danger-text">
                      {formatVnd(group.totalVnd)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-momo-pink-minus2">
                  <td className="px-3 py-2.5 font-semibold text-momo-pink-plus2">Di sản ròng dự kiến</td>
                  <td className="px-3 py-2.5 text-right font-mono text-sm font-bold tabular-nums text-momo-pink-plus2">
                    {formatVnd(table.projectedNetEstateVnd)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Block C — family condolence draft */}
      <div className="space-y-2 rounded-tile border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            <HeartHandshake className="h-4 w-4 text-momo-pink-plus2" />C · Thông báo chia buồn &amp; hướng dẫn gia đình
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <AiModeBadge mode={draft.aiMode} />
            <Pill tone={released ? 'success' : 'warning'}>
              {released ? 'Đã phát hành' : 'Bản nháp (chờ duyệt)'}
            </Pill>
          </div>
        </div>
        <p className="text-ink">{draft.greeting}</p>
        <p className="whitespace-pre-wrap leading-relaxed text-ink-secondary">{draft.body}</p>
        {draft.nextSteps.length > 0 && (
          <ol className="list-decimal space-y-0.5 pl-4 text-ink-secondary">
            {draft.nextSteps.map((step, i) => (
              <li key={`${i}:${step}`}>{step}</li>
            ))}
          </ol>
        )}
        <CopyButton
          text={draftText(draft)}
          label={released ? 'ĐÃ PHÁT HÀNH · Sao chép thông báo' : 'Sao chép bản nháp'}
          className="h-10"
        />
      </div>
    </Card>
  );
}
