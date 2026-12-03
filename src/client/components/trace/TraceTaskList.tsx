import { useMemo } from 'react';
import { ListTree, TriangleAlert } from 'lucide-react';
import type { RunDetailResponse } from '@shared/types';
import { SagaProgressCard } from '@client/components/case/SagaProgressCard';
import { Button, Card, Pill } from '@client/components/ui';
import { taskStatusInfo } from '@client/lib/copy/status-labels';
import { cx } from '@client/lib/cx';
import { describeNodeTiming } from './trace-narrative';
import { explainFailure } from './trace-remedy';
import type { TraceModel, TraceNode } from './trace-types';

export interface TraceTaskListProps {
  detail: RunDetailResponse;
  model: TraceModel;
  /** Shows the card of this task on the trace diagram. */
  onShowInDiagram: (nodeId: string) => void;
}

function TaskRow({ node, model, onShowInDiagram }: { node: TraceNode; model: TraceModel; onShowInDiagram: (nodeId: string) => void }) {
  const info = taskStatusInfo(node.meta.taskStatus);
  const timing = describeNodeTiming(node, model.now);
  const failure = node.status === 'FAILED' ? explainFailure(node, model) : null;
  const attempts = node.meta.attempts ?? 0;
  return (
    <li
      className={cx(
        'type-caption space-y-1.5 rounded-xl border px-3 py-2.5',
        node.status === 'FAILED' ? 'border-danger-border bg-danger-bg' : 'border-line bg-subtle',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">{node.label}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-ink-muted">
            <code className="break-all font-mono text-[11px]">{node.displayId}</code>
            {timing.clock !== '' && <span className="tabular-nums">Bắt đầu {timing.clock}</span>}
            <span>{timing.span}</span>
            {attempts > 1 && <span>Đã thử {attempts} lần</span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Pill tone={info.tone} title={info.explanation}>
            {info.label}
          </Pill>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px]" onClick={() => onShowInDiagram(node.id)}>
            Xem trên sơ đồ
          </Button>
        </div>
      </div>
      {failure && (
        <div className="space-y-0.5 rounded-lg border border-danger-border bg-surface px-2.5 py-1.5 text-ink-secondary">
          <p className="flex items-start gap-1.5">
            <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0 text-danger-solid" />
            <span>
              <span className="font-semibold text-danger-text">Nguyên nhân:</span> {failure.cause}
            </span>
          </p>
          <p>
            <span className="font-semibold text-ink">Nên làm:</span> {failure.nextSteps.join(' ')}
          </p>
          {node.errorCode && (
            <p className="text-ink-muted">
              Mã lỗi để báo kỹ thuật: <code className="break-all font-mono text-[11px] font-semibold text-danger-text">{node.errorCode}</code>
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * "Tasks": the jobs the system did for this ticket (lookups, AI texts, OCR readings), one row each in plain words: what it
 * is, its code in small type, how it ended, when it started and how long it took, how many tries, and for a job that
 * failed why and what to do. Under it, the steps of "Tiến độ thực hiện".
 */
export function TraceTaskList({ detail, model, onShowInDiagram }: TraceTaskListProps) {
  const nodes = useMemo(
    () => model.nodes.filter((n) => n.kind === 'TASK').sort((a, b) => (a.startedAt ?? '').localeCompare(b.startedAt ?? '')),
    [model],
  );
  const failed = nodes.filter((n) => n.status === 'FAILED').length;
  const open = nodes.filter((n) => n.status === 'RUNNING' || n.status === 'WAITING' || n.status === 'PENDING').length;
  const done = nodes.filter((n) => n.status === 'DONE').length;

  return (
    <div className="space-y-3">
      <Card as="section" aria-label="Tasks" padding="sm" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="type-card-label flex items-center gap-1.5 text-ink">
            <ListTree aria-hidden="true" className="size-4 text-momo-pink-plus2" />
            Tasks ({nodes.length})
          </h3>
          {nodes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Pill tone="success">{done} xong</Pill>
              {open > 0 && <Pill tone="info">{open} chưa xong</Pill>}
              {failed > 0 && <Pill tone="danger">{failed} lỗi</Pill>}
            </div>
          )}
        </div>
        <p className="type-caption text-ink-muted">
          Tasks là những việc hệ thống tự làm cho ticket này: tra cứu dữ liệu, AI soạn tóm tắt, đọc ảnh bằng OCR. Việc của nhân viên và của khách nằm ở sơ đồ truy vết.
        </p>
        {nodes.length === 0 ? (
          <p className="type-caption rounded-xl border border-dashed border-line-strong bg-subtle px-3 py-4 text-center text-ink-muted">
            Ticket này chưa có tác vụ nào.
          </p>
        ) : (
          <ol className="space-y-1.5">
            {nodes.map((node) => (
              <TaskRow key={node.id} node={node} model={model} onShowInDiagram={onShowInDiagram} />
            ))}
          </ol>
        )}
      </Card>
      <SagaProgressCard steps={detail.sagaSteps} />
    </div>
  );
}
