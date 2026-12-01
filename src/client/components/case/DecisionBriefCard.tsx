import type { Ticket } from '@shared/types';
import { Sparkles } from 'lucide-react';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { CopyButton } from '@client/components/common/CopyButton';
import { LoadingLabel } from '@client/components/common/Skeleton';

/** `ticket.decision_brief_json` (F7): written asynchronously; a `run.updated` SSE refreshes it. */
export function DecisionBriefCard({ ticket }: { ticket: Ticket }) {
  const brief = ticket.decision_brief_json;

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
          <Sparkles className="h-3.5 w-3.5 text-pink-300" />
          Decision Brief cho nhân viên
        </div>
        {brief && <AiModeBadge mode={brief.aiMode} />}
      </div>

      {!brief ? (
        <LoadingLabel text="Đang tổng hợp… (AI soạn tóm tắt từ dữ liệu đã che PII, sẽ tự hiện khi xong)" />
      ) : (
        <>
          <p className="text-slate-200">{brief.summary}</p>
          {brief.keyFindings.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
              {brief.keyFindings.map((finding, i) => (
                <li key={`${i}:${finding}`}>{finding}</li>
              ))}
            </ul>
          )}
          <div className="rounded border border-emerald-800/50 bg-emerald-950/20 px-2.5 py-1.5 text-emerald-200">
            <span className="font-semibold">Khuyến nghị: </span>
            {brief.recommendedAction}
          </div>
          {brief.customerDraftMessage && (
            <div className="rounded border border-slate-700 bg-slate-950/60 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-300">Bản nháp tin nhắn cho khách</span>
                <CopyButton text={brief.customerDraftMessage} label="Sao chép" className="px-2 py-0.5 text-[11px]" />
              </div>
              <p className="whitespace-pre-wrap text-slate-200">{brief.customerDraftMessage}</p>
            </div>
          )}
          {brief.citedTaskIds.length > 0 && (
            <div className="flex flex-wrap gap-1 text-[10px]">
              <span className="text-slate-500">Dẫn chứng:</span>
              {brief.citedTaskIds.map((id) => (
                <code key={id} className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-300">
                  {id}
                </code>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
