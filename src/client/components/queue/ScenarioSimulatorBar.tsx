import { useState } from 'react';
import type { ScenarioId } from '@shared/types';
import { Loader2, Zap } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { notifyApiError, toApiError } from '@client/lib/api-error';

const SCENARIOS: Array<{ id: ScenarioId; label: string }> = [
  { id: 'duplicate-clean', label: 'PB1: Gộp ví + Handoff' },
  { id: 'duplicate-paylater-blocker', label: 'PB1: Chặn Ví Trả Sau' },
  { id: 'duplicate-ato-scam', label: 'PB1→PB3: ATO 94%' },
  { id: 'saga-rollback-fault', label: 'PB1: Fault Step 3' },
  { id: 'fake-bill-napas-timeout', label: 'PB2: Fake Bill / 68' },
  { id: 'scam-3hop', label: 'PB3: Scam 3-Hop' },
  { id: 'estate-phase1-postmortem-fraud', label: 'PB4: Thừa kế Phase 1' },
];

export function ScenarioSimulatorBar() {
  const { injectScenario } = useWorkspace();
  const [pending, setPending] = useState<ScenarioId | null>(null);

  const handleInject = async (scenarioId: ScenarioId) => {
    if (pending) return;
    setPending(scenarioId);
    try {
      await injectScenario(scenarioId);
    } catch (err) {
      notifyApiError(toApiError(err), 'Không bơm được kịch bản');
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="p-3 border-b border-slate-800 bg-slate-900/60">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-pink-300 mb-2">
        <Zap className="h-3.5 w-3.5" />
        1-Click Scenario Simulator
      </div>
      <div className="grid grid-cols-1 gap-1.5">
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={pending !== null}
            onClick={() => void handleInject(s.id)}
            className="flex items-center justify-between gap-2 text-left text-xs px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition disabled:cursor-wait disabled:opacity-60"
          >
            {s.label}
            {pending === s.id && <Loader2 className="h-3.5 w-3.5 animate-spin text-pink-300" />}
          </button>
        ))}
      </div>
    </div>
  );
}
