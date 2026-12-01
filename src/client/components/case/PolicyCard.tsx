import type { PolicyEvaluationResult } from '@shared/types';
import { CircleAlert, ShieldCheck, TriangleAlert } from 'lucide-react';

const TIER_STYLES: Record<PolicyEvaluationResult['tier'], { text: string; className: string }> = {
  HARD_BLOCKER: { text: 'Tầng 1 · Hard Blocker', className: 'border-rose-700/60 bg-rose-950/50 text-rose-300' },
  AUTO_ESCALATE_ATO: { text: 'Tầng 2 · Tự động chuyển cấp ATO', className: 'border-rose-700/60 bg-rose-950/50 text-rose-300' },
  HUMAN_APPROVAL_REQUIRED: {
    text: 'Tầng 3 · Cần người duyệt',
    className: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300',
  },
};

/** Policy-as-Code result (F7): blockers with their codes, non-blocking warnings (amber), rules. */
export function PolicyCard({ policy }: { policy: PolicyEvaluationResult }) {
  const tier = TIER_STYLES[policy.tier];
  const warnings = policy.warnings ?? [];

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-amber-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Policy-as-Code 3 Tầng
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {policy.atoRiskScore !== undefined && (
            <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
              ATO {policy.atoRiskScore}/100
            </span>
          )}
          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tier.className}`}>{tier.text}</span>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              policy.allowedToExecute ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'
            }`}
          >
            {policy.allowedToExecute ? 'Được phép thực thi sau khi duyệt' : 'Bị chặn thực thi'}
          </span>
        </div>
      </div>

      {policy.blockers.length > 0 && (
        <div className="space-y-1">
          {policy.blockers.map((blocker, i) => (
            <div key={`${i}:${blocker}`} className="flex items-start gap-1.5 rounded border border-rose-800/60 bg-rose-950/30 px-2.5 py-1.5 text-rose-200">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <div className="min-w-0 space-y-0.5">
                {policy.errorCodes?.[i] && (
                  <code className="rounded bg-rose-950 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">{policy.errorCodes[i]}</code>
                )}
                <div>{blocker}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="space-y-1">
          {warnings.map((warning, i) => (
            <div
              key={`${i}:${warning.code}`}
              className="flex items-start gap-1.5 rounded border border-amber-700/60 bg-amber-950/30 px-2.5 py-1.5 text-amber-100"
            >
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 space-y-0.5">
                <code className="rounded bg-amber-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">{warning.code}</code>
                <div>{warning.message}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {policy.deterministicRules.length > 0 && (
        <ul className="space-y-0.5 text-slate-300">
          {policy.deterministicRules.map((rule, i) => (
            <li key={`${i}:${rule}`}>• {rule}</li>
          ))}
        </ul>
      )}
      <div className="text-slate-400">
        <span className="font-semibold text-slate-300">Khuyến nghị: </span>
        {policy.recommendedAction}
      </div>
    </div>
  );
}
