import type { EstateOutboxEntry, HtkhEstateAdvisory } from '@shared/types';
import { HeartHandshake, Landmark, Siren } from 'lucide-react';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { CopyButton } from '@client/components/common/CopyButton';
import { LoadingLabel } from '@client/components/common/Skeleton';
import { formatVnd } from '@client/lib/format';
import { OBLIGATION_CATEGORY_LABELS } from '@client/lib/run-rules';

function draftText(draft: HtkhEstateAdvisory['familyCondolenceDraft']): string {
  const steps = draft.nextSteps.map((step, i) => `${i + 1}. ${step}`).join('\n');
  return `${draft.greeting}\n\n${draft.body}${steps ? `\n\nCác bước tiếp theo:\n${steps}` : ''}`;
}

/** HTKH estate advisory, exactly 3 blocks (F7). The family draft is "Đã phát hành" only when its Outbox row is RELEASED. */
export function EstateAdvisoryCard({
  advisory,
  outbox,
}: {
  advisory: HtkhEstateAdvisory | null | undefined;
  outbox: EstateOutboxEntry[];
}) {
  if (!advisory) {
    return (
      <div className="rounded-lg border border-pink-800/50 bg-slate-900/70 p-3 text-xs space-y-1">
        <div className="font-semibold text-pink-200">Tư vấn HTKH 3 khối (Thừa kế Tài sản Ví)</div>
        <LoadingLabel text="Đang tổng hợp… (sau khi AUDIT ESTATE_CLAIM hoàn tất, bản tư vấn sẽ tự hiện)" />
      </div>
    );
  }

  const { internalUrgentAlert: alert, assetAndObligationTable: table, familyCondolenceDraft: draft } = advisory;
  const familyNotice = outbox.find((e) => e.kind === 'FAMILY_NOTICE') ?? null;
  const released = familyNotice?.status === 'RELEASED';

  return (
    <div className="rounded-lg border-[1.5px] border-pink-800/60 bg-slate-900/70 p-3 text-xs space-y-3">
      <div className="font-semibold text-pink-200">Tư vấn HTKH 3 khối (Thừa kế Tài sản Ví)</div>

      {/* Block A — internal urgent alert */}
      <div className="rounded-lg border border-amber-700/60 bg-amber-950/30 p-2.5 space-y-1 text-amber-100">
        <div className="flex items-center gap-1.5 font-semibold text-amber-300">
          <Siren className="h-3.5 w-3.5" />
          A · Cảnh báo tác nghiệp khẩn (nội bộ)
        </div>
        <p>{alert.headline}</p>
        <ul className="list-disc pl-4 text-[11px] text-amber-200/90">
          <li>
            Rút tiền sau ngày mất:{' '}
            <span className="font-semibold">{alert.postMortemDrainingDetected ? 'CÓ — cần truy vết (POST_MORTEM_DRAINING_ALERT)' : 'Không phát hiện'}</span>
          </li>
          <li>
            Lệnh trích nợ tự động đang chờ: <span className="font-semibold">{alert.autoDebitCountPending}</span>
          </li>
        </ul>
      </div>

      {/* Block B — assets and the 4 MoMo obligation groups */}
      <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-2.5 space-y-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
          <Landmark className="h-3.5 w-3.5 text-cyan-300" />B · Bảng kê tài sản & 4 nhóm nghĩa vụ
        </div>
        <table className="w-full border-collapse text-[11px]">
          <tbody>
            <tr className="border-b border-slate-800">
              <td className="py-1 text-slate-300">Số dư Ví MoMo</td>
              <td className="py-1 text-right font-mono tabular-nums text-slate-100">{formatVnd(table.walletBalanceVnd)}</td>
            </tr>
            <tr className="border-b border-slate-800">
              <td className="py-1 text-slate-300">Túi Thần Tài (tiết kiệm)</td>
              <td className="py-1 text-right font-mono tabular-nums text-slate-100">{formatVnd(table.savingsBalanceVnd)}</td>
            </tr>
            {table.obligationGroups.map((group) => (
              <tr key={group.category} className="border-b border-slate-800">
                <td className="py-1 text-slate-300">
                  {OBLIGATION_CATEGORY_LABELS[group.category] ?? group.category}
                  <span className="ml-1 font-mono text-[10px] text-slate-500">
                    {group.category} · {group.itemCount} khoản
                  </span>
                </td>
                <td className="py-1 text-right font-mono tabular-nums text-rose-300">{formatVnd(group.totalVnd)}</td>
              </tr>
            ))}
            <tr className="bg-pink-950/30">
              <td className="px-1 py-1.5 font-semibold text-pink-200">Di sản ròng dự kiến</td>
              <td className="px-1 py-1.5 text-right font-mono text-sm font-bold tabular-nums text-pink-200">
                {formatVnd(table.projectedNetEstateVnd)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Block C — family condolence draft */}
      <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-2.5 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-slate-100">
            <HeartHandshake className="h-3.5 w-3.5 text-pink-300" />C · Thông báo chia buồn & hướng dẫn gia đình
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <AiModeBadge mode={draft.aiMode} />
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                released ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'
              }`}
            >
              {released ? 'ĐÃ PHÁT HÀNH (Saga Step 4)' : 'BẢN NHÁP (chờ duyệt Saga)'}
            </span>
          </div>
        </div>
        <p className="text-slate-100">{draft.greeting}</p>
        <p className="whitespace-pre-wrap leading-relaxed text-slate-200">{draft.body}</p>
        {draft.nextSteps.length > 0 && (
          <ol className="list-decimal space-y-0.5 pl-4 text-slate-300">
            {draft.nextSteps.map((step, i) => (
              <li key={`${i}:${step}`}>{step}</li>
            ))}
          </ol>
        )}
        <CopyButton
          text={draftText(draft)}
          label={released ? 'Sao chép thông báo' : 'Sao chép bản nháp'}
          className="px-2.5 py-1 text-[11px]"
        />
      </div>
    </div>
  );
}
