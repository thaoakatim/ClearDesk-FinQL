import { useMemo, useState } from 'react';
import type { MoneyTrailGraph, RunDetailResponse } from '@shared/types';
import { CheckCircle2, CornerUpLeft, Route, ShieldAlert, TriangleAlert } from 'lucide-react';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { buildTrailModel, walletDisplayName, walletPhoneSuffix } from '@client/components/case/playbooks/money-trail-model';
import { MoneyTrailGraphPanel } from '@client/components/case/playbooks/MoneyTrailGraphView';
import { SkeletonBlock } from '@client/components/common/Skeleton';
import { Button, Card, Pill } from '@client/components/ui';
import { useWizardAction } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { isMoneyTrailPayload, latestFinqlPayload } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { traceState, triggerSourceLabel, TRACE_PENDING_REASON } from './pb3-logic';
import { describeMoneyTrail } from './pb3-trail-text';

function OriginCard({ detail }: { detail: RunDetailResponse }) {
  const { selectRun } = useWorkspace();
  const { run } = detail;
  const parentRunId = run.parent_run_id;

  return (
    <Card padding="sm" className="space-y-2" aria-label="Nguồn kích hoạt của hồ sơ">
      <div className="flex items-center gap-1.5">
        <Route aria-hidden="true" className="size-4 shrink-0 text-danger-solid" />
        <span className="type-card-label text-ink">Nguồn hồ sơ</span>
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
      <SkeletonBlock className="h-44 w-full rounded-xl" />
      <p className="type-caption text-ink-muted">Hệ thống đang truy vết dòng tiền qua các tầng ví nhận. Đồ thị sẽ tự hiện khi xong.</p>
    </Card>
  );
}

/**
 * PB3 step 2 ("Truy vết dòng tiền"): 6:4 split fitting one desktop screen.
 * Left: case description + wallet target confirmation gate -> money-trail graph with holder names.
 * Right: trigger origin + plain-Vietnamese trail narrative & high-risk reasons.
 */
export function MoneyTrailStep({ detail }: { detail: RunDetailResponse }) {
  const { confirmTraceTarget } = useWorkspace();
  const { goNext } = useNavigation();
  const trace = traceState(detail);

  const serverConfirmed = detail.auditLogs.some((a) => a.action === 'TRACE_TARGET_CONFIRMED');
  const [localConfirmed, setLocalConfirmed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const targetConfirmed = serverConfirmed || localConfirmed;

  const graph = latestFinqlPayload(detail, isMoneyTrailPayload) as unknown as MoneyTrailGraph | null;
  const model = useMemo(() => (graph ? buildTrailModel(graph) : null), [graph]);
  const narrative = useMemo(() => describeMoneyTrail(model), [model]);

  const rootNode = model?.nodes.find((n) => n.isRoot) ?? null;
  const rootName = rootNode ? walletDisplayName(rootNode) : detail.ticket.subject_ref_id;
  const rootPhoneSuffix = rootNode ? walletPhoneSuffix(rootNode.phone) : null;

  const handleConfirmTarget = async () => {
    if (confirming || targetConfirmed) return;
    setConfirming(true);
    setError(null);
    try {
      await confirmTraceTarget(detail.run.run_id);
      setLocalConfirmed(true);
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không xác nhận được ví truy vết');
    } finally {
      setConfirming(false);
    }
  };

  useWizardAction({
    label: 'Tiếp tục',
    onClick: goNext,
    disabled: !targetConfirmed || trace === 'RUNNING',
    disabledReason: !targetConfirmed
      ? 'Cần xác nhận ví cần truy vết và xem đồ thị trước khi sang bước phong tỏa'
      : trace === 'RUNNING'
        ? TRACE_PENDING_REASON
        : undefined,
  });

  return (
    <StepGrid cols="6:4">
      <StepPane>
        <Card padding="sm" className="space-y-1.5 text-sm" aria-label="Mô tả sự việc">
          <div className="type-card-label text-ink">Mô tả sự việc</div>
          <p className="type-caption whitespace-pre-wrap text-ink-secondary">{detail.ticket.description}</p>
        </Card>

        {!targetConfirmed ? (
          <Card className="space-y-3 border-momo-pink-minus1 bg-momo-pink-minus2/40 text-sm" aria-label="Xác nhận ví cần truy vết">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="type-card-label text-ink">Xác nhận ví cần truy vết</div>
              <Pill tone="warning">Chờ xác nhận</Pill>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              <dt className="text-ink-muted">Chủ ví</dt>
              <dd className="font-semibold text-ink">
                {rootName}
                {rootPhoneSuffix && <span className="ml-1.5 font-mono text-ink-secondary">{rootPhoneSuffix}</span>}
              </dd>
              <dt className="text-ink-muted">Mã ví</dt>
              <dd className="font-mono text-ink">{detail.ticket.subject_ref_id}</dd>
            </dl>
            {error && <ErrorNotice error={error} />}
            <Button
              variant="primary"
              loading={confirming}
              onClick={() => void handleConfirmTarget()}
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
            >
              Xác nhận và hiện đồ thị
            </Button>
          </Card>
        ) : trace === 'RUNNING' ? (
          <TraceSkeleton />
        ) : (
          <MoneyTrailGraphPanel detail={detail} />
        )}

        {trace === 'FAILED' && (
          <div role="alert" className="type-caption rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-danger-text">
            Truy vết dòng tiền không thành công, nên chưa có phạm vi phong tỏa. Hồ sơ này không thể kích hoạt phong tỏa.
          </div>
        )}
      </StepPane>

      <StepPane className="pb-12">
        <OriginCard detail={detail} />

        <Card className="space-y-2.5 text-sm" aria-label="Bản mô tả dòng tiền">
          <div className="type-card-label text-ink">Bản mô tả</div>
          {!targetConfirmed ? (
            <p className="type-caption text-ink-muted">
              Bấm &quot;Xác nhận và hiện đồ thị&quot; ở bên trái để hệ thống phân tích và hiển thị bản mô tả dòng tiền.
            </p>
          ) : (
            <>
              <p className="text-[13px] font-semibold text-ink">{narrative.headline}</p>
              <div className="space-y-1.5">
                {narrative.paragraphs.map((p) => (
                  <p key={p} className="type-caption text-ink-secondary">
                    {p}
                  </p>
                ))}
              </div>
            </>
          )}
        </Card>

        {targetConfirmed && narrative.riskReasons.length > 0 && (
          <Card className="space-y-2 border-danger-border bg-danger-bg/40 text-sm" aria-label="Lý do đánh dấu nguy cơ cao">
            <div className="type-card-label flex items-center gap-1.5 text-danger-text">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              Vì sao ví này bị đánh dấu nguy cơ cao
            </div>
            <ul className="type-caption list-disc space-y-1 pl-4 text-ink-secondary">
              {narrative.riskReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </Card>
        )}
      </StepPane>
    </StepGrid>
  );
}
