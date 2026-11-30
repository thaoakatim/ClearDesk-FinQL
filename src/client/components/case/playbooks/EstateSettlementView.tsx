import type { RunDetailResponse } from '@shared/types';

// Compile-only placeholder for PB4 (Legal-Compliant 2-Phase Digital Estate Settlement).
// The full view (HtkhEstateAdvisory 3-block brief, obligation table) is owned by FE-DOC.
export function EstateSettlementView({ detail }: { detail: RunDetailResponse }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2 text-xs">
      <div className="font-semibold text-slate-100">Thừa kế Tài sản Ví điện tử (2 Phase)</div>
      <div className="font-mono text-[11px] text-slate-300">
        Run status: <span className="text-cyan-300">{detail.run.status}</span>
      </div>
    </div>
  );
}
