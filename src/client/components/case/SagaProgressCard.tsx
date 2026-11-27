import type { SagaStep } from '@shared/types';

export function SagaProgressCard({ steps }: { steps: SagaStep[] }) {
  if (steps.length === 0) {
    return null;
  }

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2">
      <div className="text-xs font-semibold text-cyan-300">
        Tiến trình Saga Tuần tự (Sequential Step-Chaining)
      </div>
      <div className="space-y-1.5">
        {steps.map((step) => (
          <div
            key={step.step_id}
            className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded bg-slate-950/70 border border-slate-800"
          >
            <span className="font-mono text-slate-200">
              Step {step.step_index}: {step.action_name}
            </span>
            <span
              className={`font-mono px-2 py-0.5 rounded text-[11px] ${
                step.status === 'SUCCEEDED'
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50'
                  : step.status === 'COMPENSATED'
                    ? 'bg-amber-950 text-amber-300 border border-amber-700/50'
                    : step.status === 'FAILED'
                      ? 'bg-rose-950 text-rose-300 border border-rose-700/50'
                      : 'bg-slate-800 text-slate-300'
              }`}
            >
              {step.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
