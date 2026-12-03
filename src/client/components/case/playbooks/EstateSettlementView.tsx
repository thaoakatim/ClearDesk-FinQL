import { useState } from 'react';
import type { RunDetailResponse, VisionTarget } from '@shared/types';
import { CheckCircle2, Circle } from 'lucide-react';
import { EstateAdvisoryCard } from '@client/components/case/estate/EstateAdvisoryCard';
import { EstatePhase2Card } from '@client/components/case/estate/EstatePhase2Card';
import { EstateSettlementTable } from '@client/components/case/estate/EstateSettlementTable';
import { OutboxList } from '@client/components/case/estate/OutboxList';
import { VisionOcrPanel } from '@client/components/case/ocr/VisionOcrPanel';
import { isEstatePhase2, visionResultsFor } from '@client/lib/run-rules';

const DOCUMENTS: Array<{ target: VisionTarget; tab: string; title: string; description: string }> = [
  {
    target: 'PB4_DEATH_CERT',
    tab: 'Giấy chứng tử (Pha 1)',
    title: 'Giấy chứng tử',
    description:
      'Ngày mất đã xác nhận là EFFECTIVE_DATE của AUDIT ESTATE_CLAIM; mã hồ sơ phải trùng mã của ticket.',
  },
  {
    target: 'PB4_NOTARIZED',
    tab: 'Văn bản công chứng (Pha 2)',
    title: 'Văn bản thỏa thuận phân chia di sản (đã công chứng)',
    description:
      'Xác nhận văn bản này chuyển hồ sơ sang Pha 2. Muốn thử lỗi niêm yết < 15 ngày (Điều 59 Luật Công chứng 2024), chọn mẫu "chưa đủ 15 ngày".',
  },
];

/** PB4 Thừa kế Tài sản Ví (F7 + O8): phase, OCR of both documents, settlement table, advisory, Outbox. */
export function EstateSettlementView({ detail }: { detail: RunDetailResponse }) {
  const phase2 = isEstatePhase2(detail);
  const [activeTarget, setActiveTarget] = useState<VisionTarget>(() =>
    phase2 || visionResultsFor(detail, 'PB4_DEATH_CERT').some((v) => v.status === 'CONFIRMED') ? 'PB4_NOTARIZED' : 'PB4_DEATH_CERT',
  );
  const notarizedConfirmed = visionResultsFor(detail, 'PB4_NOTARIZED').some((v) => v.status === 'CONFIRMED');
  const plan = detail.policyEvaluation?.estateSettlement;
  const outbox = detail.outbox ?? [];

  return (
    <div className="space-y-3">
      <div
        className={`rounded-lg border p-3 text-xs space-y-1 ${
          phase2 ? 'border-cyan-700/60 bg-cyan-950/20' : 'border-amber-700/60 bg-amber-950/20'
        }`}
      >
        <div className="font-semibold text-slate-100">
          {phase2 ? 'Pha 2 · Tất toán & chi trả cho người thừa kế' : 'Pha 1 · Phong tỏa tạm thời để bảo vệ di sản'}
        </div>
        <p className="text-slate-300">
          {phase2
            ? notarizedConfirmed
              ? 'Đã có văn bản công chứng được nhân viên xác nhận. Quy trình maker-checker: HTKH Tier 1 trình Hội sở → Pháp chế Tier 2 ký duyệt giải ngân (không thể hoàn tác).'
              : 'Run Pha 2: tải Văn bản thỏa thuận phân chia di sản đã công chứng, kiểm tra các trường OCR và bấm Xác nhận trước khi trình Hội sở.'
            : 'Phong tỏa có thể hoàn nguyên (SUSPENDED_ESTATE); văn bản chính thức chỉ phát hành ở Saga Step 4 sau khi Step 1–3 thành công.'}
        </p>
      </div>

      <EstatePhase2Card detail={detail} />

      <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-1">
        <div role="tablist" aria-label="Giấy tờ thừa kế" className="grid grid-cols-2 gap-1">
          {DOCUMENTS.map((doc) => {
            const confirmed = visionResultsFor(detail, doc.target).some((v) => v.status === 'CONFIRMED');
            const active = activeTarget === doc.target;
            return (
              <button
                key={doc.target}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTarget(doc.target)}
                className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  active ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {confirmed ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <Circle className="h-3.5 w-3.5" />}
                {doc.tab}
              </button>
            );
          })}
        </div>
      </div>

      {DOCUMENTS.map((doc) => (
        <div key={doc.target} hidden={activeTarget !== doc.target}>
          <VisionOcrPanel detail={detail} target={doc.target} title={doc.title} description={doc.description} />
        </div>
      ))}

      {plan && <EstateSettlementTable plan={plan} phase2={phase2} />}
      <EstateAdvisoryCard advisory={detail.estateAdvisory} outbox={outbox} />
      <OutboxList entries={outbox} />
    </div>
  );
}
