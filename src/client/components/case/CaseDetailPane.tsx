import type { RunDetailResponse } from '@shared/types';
import { RefreshCw } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { SkeletonBlock, SkeletonCard } from '@client/components/common/Skeleton';
import { ErrorBoundary } from '@client/components/layout/ErrorBoundary';
import { describeApiError } from '@client/lib/api-error';
import { ApprovalBar } from './ApprovalBar';
import { DecisionBriefCard } from './DecisionBriefCard';
import { EscalationCard } from './EscalationCard';
import { EvidenceRerunCard } from './EvidenceRerunCard';
import { PolicyCard } from './PolicyCard';
import { RunHeaderCard } from './RunHeaderCard';
import { SagaProgressCard } from './SagaProgressCard';
import { ConsolidationView } from './playbooks/ConsolidationView';
import { EstateSettlementView } from './playbooks/EstateSettlementView';
import { MoneyTrailGraphView } from './playbooks/MoneyTrailGraphView';
import { ReconcileFakeBillView } from './playbooks/ReconcileFakeBillView';

function CaseDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Đang tải chi tiết run" className="space-y-4">
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2">
        <SkeletonBlock className="h-3 w-1/4" />
        <SkeletonBlock className="h-4 w-2/3" />
        <SkeletonBlock className="h-2.5 w-full" />
      </div>
      <SkeletonCard lines={3} />
      <SkeletonCard lines={4} />
      <SkeletonCard lines={2} />
    </div>
  );
}

function CaseDetailContent({ detail }: { detail: RunDetailResponse }) {
  const { run } = detail;
  return (
    <div className="space-y-4">
      <RunHeaderCard detail={detail} />
      <DecisionBriefCard ticket={detail.ticket} />
      {detail.policyEvaluation && <PolicyCard policy={detail.policyEvaluation} />}
      <EvidenceRerunCard detail={detail} />
      <EscalationCard detail={detail} />

      {run.playbook_type === 'PLAYBOOK_1_CONSOLIDATION' && <ConsolidationView detail={detail} />}
      {run.playbook_type === 'PLAYBOOK_2_RECONCILE' && <ReconcileFakeBillView detail={detail} />}
      {run.playbook_type === 'PLAYBOOK_3_SCAM_FREEZE' && <MoneyTrailGraphView detail={detail} />}
      {run.playbook_type === 'PLAYBOOK_4_ESTATE' && <EstateSettlementView detail={detail} />}

      <SagaProgressCard steps={detail.sagaSteps} />
      <ApprovalBar detail={detail} />
    </div>
  );
}

export function CaseDetailPane() {
  const { activeRunId, activeRunDetail, runError, runLoading, refreshActiveRun } = useWorkspace();

  if (!activeRunId) {
    return (
      <section className="p-6 flex items-center justify-center text-sm text-slate-400">
        Chọn một Ticket hoặc bấm nút trên 1-Click Scenario Simulator để bắt đầu.
      </section>
    );
  }

  if (!activeRunDetail) {
    return (
      <section className="p-4 overflow-y-auto space-y-4">
        {runError ? <ErrorNotice error={runError} onRetry={() => void refreshActiveRun()} /> : <CaseDetailSkeleton />}
      </section>
    );
  }

  return (
    <section className="p-4 overflow-y-auto space-y-3">
      {runError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-700/60 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-100">
          <span>
            Không làm mới được dữ liệu ({runError.code}: {describeApiError(runError).message}). Đang hiển thị bản gần nhất.
          </span>
          <button
            type="button"
            disabled={runLoading}
            onClick={() => void refreshActiveRun()}
            className="inline-flex items-center gap-1 rounded border border-amber-600/60 px-2 py-0.5 hover:bg-amber-900/40 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${runLoading ? 'animate-spin' : ''}`} />
            Thử lại
          </button>
        </div>
      )}
      {/* Keyed by run: switching runs resets every local form/OCR state and clears a crashed pane. */}
      <ErrorBoundary key={activeRunDetail.run.run_id} scope="pane" label="Cột chi tiết hồ sơ">
        <CaseDetailContent detail={activeRunDetail} />
      </ErrorBoundary>
    </section>
  );
}
