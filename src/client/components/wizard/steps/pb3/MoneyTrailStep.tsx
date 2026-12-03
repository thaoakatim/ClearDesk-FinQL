import type { RunDetailResponse } from '@shared/types';
import { CornerUpLeft, Route, TriangleAlert } from 'lucide-react';
import { RunHeaderCard } from '@client/components/case/RunHeaderCard';
import { MoneyTrailGraphPanel } from '@client/components/case/playbooks/MoneyTrailGraphView';
import { SkeletonBlock } from '@client/components/common/Skeleton';
import { useWizardAction } from '@client/components/wizard/wizard-controls';
import { Card, Pill } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { useNavigation } from '@client/navigation/navigation-context';
import { traceState, triggerSourceLabel, TRACE_PENDING_REASON } from './pb3-logic';

/** Where this PB3 run came from: the trigger source and, for an escalated run, a link back to the parent. */
function OriginCard({ detail }: { detail: RunDetailResponse }) {
  const { selectRun } = useWorkspace();
  const { run } = detail;
  const parentRunId = run.parent_run_id;

  return (
    <Card padding="sm" className="space-y-2" aria-label="Nguồn kích hoạt của hồ sơ">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <Route aria-hidden="true" className="size-4 shrink-0 text-danger-solid" />
        <span className="type-card-label text-ink">Nguồn kích hoạt</span>
        <Pill tone="danger" className="font-mono" title={triggerSourceLabel(run.trigger_source)}>
          {run.trigger_source}
        </Pill>
      </div>
      <p className="type-caption text-ink-secondary">{triggerSourceLabel(run.trigger_source)}</p>
      {parentRunId && (
        <button
          type="button"
          onClick={() => selectRun(parentRunId)}
          className="type-caption flex w-full items-center gap-1.5 rounded-xl border border-line bg-subtle px-3 py-2 text-left text-ink transition-momo hover:border-momo-pink-minus1 hover:bg-momo-pink-minus2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <CornerUpLeft aria-hidden="true" className="size-3.5 shrink-0 text-momo-pink-plus2" />
          <span>
            Về hồ sơ gốc <span className="font-mono font-semibold text-momo-pink-plus2">{parentRunId}</span>
          </span>
          <span className="text-ink-muted">· bấm để mở lại</span>
        </button>
      )}
    </Card>
  );
}

function TraceSkeleton() {
  return (
    <Card role="status" aria-label="Đang truy vết dòng tiền" className="space-y-3">
      <div className="type-card-label flex items-center gap-1.5 text-ink">
        <TriangleAlert aria-hidden="true" className="size-4 text-danger-solid" />
        Đang truy vết dòng tiền…
      </div>
      <SkeletonBlock className="h-48 w-full rounded-xl" />
      <p className="type-caption text-ink-muted">
        Worker đang chạy <span className="font-mono">TRACE MONEY_TRAIL</span> (tối đa 4 hop). Đồ thị sẽ tự hiện khi xong.
      </p>
    </Card>
  );
}

/** PB3 step 1: run header, trigger origin and the interactive money-trail graph. */
export function MoneyTrailStep({ detail }: { detail: RunDetailResponse }) {
  const { goNext } = useNavigation();
  const trace = traceState(detail);

  useWizardAction({
    label: 'Tiếp tục',
    onClick: goNext,
    disabled: trace === 'RUNNING',
    disabledReason: trace === 'RUNNING' ? TRACE_PENDING_REASON : undefined,
  });

  return (
    <div className="space-y-3">
      <RunHeaderCard detail={detail} />
      <OriginCard detail={detail} />
      {trace === 'RUNNING' ? <TraceSkeleton /> : <MoneyTrailGraphPanel detail={detail} />}
      {trace === 'FAILED' && (
        <div role="alert" className="type-caption rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-danger-text">
          Truy vết dòng tiền không thành công, nên chưa có phạm vi phong tỏa. Hồ sơ này không thể kích hoạt phong tỏa.
        </div>
      )}
    </div>
  );
}
