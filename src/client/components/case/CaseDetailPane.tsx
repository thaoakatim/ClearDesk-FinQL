import { useWorkspace } from '@client/context/workspace-context';
import { ApprovalBar } from './ApprovalBar';
import { SagaProgressCard } from './SagaProgressCard';
import { ConsolidationView } from './playbooks/ConsolidationView';
import { EstateSettlementView } from './playbooks/EstateSettlementView';
import { MoneyTrailGraphView } from './playbooks/MoneyTrailGraphView';
import { ReconcileFakeBillView } from './playbooks/ReconcileFakeBillView';

export function CaseDetailPane() {
  const { activeRunDetail } = useWorkspace();

  if (!activeRunDetail) {
    return (
      <section className="p-6 flex items-center justify-center text-sm text-slate-400">
        Chọn một Ticket hoặc bấm nút trên 1-Click Scenario Simulator để bắt đầu.
      </section>
    );
  }

  const { ticket, run, policyEvaluation, sagaSteps } = activeRunDetail;

  return (
    <section className="p-4 overflow-y-auto space-y-4">
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-pink-300">{run.run_id}</span>
          <span className="px-2 py-0.5 rounded bg-slate-800 font-mono text-cyan-300">{run.status}</span>
        </div>
        <h2 className="text-sm font-semibold text-white">{ticket.title}</h2>
        <p className="text-xs text-slate-300">{ticket.description}</p>
      </div>

      {policyEvaluation && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1.5">
          <div className="font-semibold text-amber-300">Policy-as-Code 3 Tầng ({policyEvaluation.tier})</div>
          {policyEvaluation.blockers.map((b) => (
            <div key={b} className="text-rose-300">• {b}</div>
          ))}
          {policyEvaluation.deterministicRules.map((r) => (
            <div key={r} className="text-slate-300">• {r}</div>
          ))}
        </div>
      )}

      {run.playbook_type === 'PLAYBOOK_1_CONSOLIDATION' && <ConsolidationView detail={activeRunDetail} />}
      {run.playbook_type === 'PLAYBOOK_2_RECONCILE' && <ReconcileFakeBillView detail={activeRunDetail} />}
      {run.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE' && <MoneyTrailGraphView detail={activeRunDetail} />}
      {run.playbook_type === 'PLAYBOOK_4_ESTATE' && <EstateSettlementView detail={activeRunDetail} />}

      <SagaProgressCard steps={sagaSteps} />
      <ApprovalBar />
    </section>
  );
}
