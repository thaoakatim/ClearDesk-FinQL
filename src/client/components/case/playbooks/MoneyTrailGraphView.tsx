import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { MoneyTrailEdge, MoneyTrailGraph, RunDetailResponse } from '@shared/types';
import { Ban, Snowflake, TriangleAlert } from 'lucide-react';
import { Card, Pill } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { formatDateTime, formatVnd } from '@client/lib/format';
import { isMoneyTrailPayload, latestFinqlPayload } from '@client/lib/run-rules';
import {
  buildTrailModel,
  deriveFreezeScope,
  HIGH_RISK_THRESHOLD,
  walletDisplayName,
  walletPhoneSuffix,
  walletRoleShort,
  type TrailModel,
  type TrailNode,
} from './money-trail-model';

const BRAND = '#A50064';
const DANGER = '#D92D20';
const BRAND_SOFT = '#FEC8DC';
const INK = '#101828';
const NODE_R = 22;
const ROW_GAP = 96;
const PAD_X = 80;
const COL_GAP = 190;

function trailGraph(detail: RunDetailResponse): MoneyTrailGraph | null {
  return latestFinqlPayload(detail, isMoneyTrailPayload) as unknown as MoneyTrailGraph | null;
}

const idKey = (id: string): string => id.trim().toUpperCase();

interface Point {
  x: number;
  y: number;
}

interface Layout {
  width: number;
  height: number;
  positions: Map<string, Point>;
}

/** Columns by hop level, nodes of one column spread evenly on the vertical axis. */
function layoutTrail(model: TrailModel): Layout {
  const width = Math.max(480, PAD_X * 2 + (model.columns - 1) * COL_GAP);
  const columns: TrailNode[][] = Array.from({ length: model.columns }, () => []);
  for (const node of model.nodes) columns[Math.min(node.depth, model.columns - 1)].push(node);
  const tallest = Math.max(1, ...columns.map((c) => c.length));
  const height = Math.max(240, (tallest - 1) * ROW_GAP + 150);

  const positions = new Map<string, Point>();
  columns.forEach((nodes, col) => {
    const x = model.columns === 1 ? width / 2 : PAD_X + (col * (width - PAD_X * 2)) / (model.columns - 1);
    nodes.forEach((node, i) => {
      positions.set(node.id, { x, y: height / 2 + (i - (nodes.length - 1) / 2) * ROW_GAP });
    });
  });
  return { width, height, positions };
}

function nodeRoleText(node: TrailNode): string {
  if (node.isRoot) return 'Ví gốc truy vết (nạn nhân)';
  return `${node.highRisk ? 'Ví đích nguy cơ cao' : 'Ví trung gian'} · hop F${node.depth}`;
}

function riskTone(score: number | null): 'danger' | 'warning' | 'neutral' {
  if (score === null) return 'neutral';
  return score >= HIGH_RISK_THRESHOLD ? 'danger' : 'warning';
}

function EdgeRow({ edge }: { edge: MoneyTrailEdge }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[10px] border border-line bg-surface px-2.5 py-1.5">
      <span className="font-mono text-[12px] text-ink">
        {edge.from_account_id} → {edge.to_account_id}
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] font-semibold tabular-nums text-ink">{formatVnd(edge.amount_vnd)}</span>
        {edge.device_shared && <Pill tone="warning">Chung thiết bị</Pill>}
        <Pill tone={riskTone(edge.target_risk_score)} className="tabular-nums">
          Risk {edge.target_risk_score}
        </Pill>
        <span className="type-caption tabular-nums text-ink-muted">{formatDateTime(edge.timestamp)}</span>
      </span>
    </li>
  );
}

function NodeDetails({ node, frozenTarget }: { node: TrailNode; frozenTarget: boolean }) {
  const phoneSuffix = walletPhoneSuffix(node.phone);
  return (
    <Card surface="subtle" className="space-y-2 text-sm" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-ink">
            {walletDisplayName(node)}
            {phoneSuffix && <span className="ml-1.5 font-mono text-xs font-normal text-ink-muted">{phoneSuffix}</span>}
          </div>
          <div className="type-caption text-ink-secondary">
            {nodeRoleText(node)} · <span className="font-mono text-ink-muted">{node.id}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {node.riskScore !== null && (
            <Pill tone={riskTone(node.riskScore)} className="tabular-nums">
              Rủi ro {node.riskScore}/100
            </Pill>
          )}
          {node.flagged && <Pill tone="danger">Bị gắn cờ</Pill>}
          {frozenTarget && <Pill tone="danger">Thuộc phạm vi phong tỏa</Pill>}
          {node.isRoot && <Pill tone="brand">Không phong tỏa ví nạn nhân</Pill>}
        </div>
      </div>
      <div className="type-caption text-ink-secondary">
        Tổng tiền nhận <span className="font-semibold tabular-nums text-ink">{formatVnd(node.receivedVnd)}</span> từ{' '}
        <span className="tabular-nums">{node.incoming.length}</span> giao dịch vào,{' '}
        <span className="tabular-nums">{node.outgoing.length}</span> giao dịch ra.
      </div>
      {node.incoming.length > 0 && (
        <div className="space-y-1">
          <div className="type-caption font-semibold text-ink-muted">Tiền vào</div>
          <ul className="space-y-1">
            {node.incoming.map((edge) => (
              <EdgeRow key={edge.edge_id} edge={edge} />
            ))}
          </ul>
        </div>
      )}
      {node.outgoing.length > 0 && (
        <div className="space-y-1">
          <div className="type-caption font-semibold text-ink-muted">Tiền ra</div>
          <ul className="space-y-1">
            {node.outgoing.map((edge) => (
              <EdgeRow key={edge.edge_id} edge={edge} />
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function LegendDot({ fill, stroke, label }: { fill: string; stroke: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="7" cy="7" r="5.5" fill={fill} stroke={stroke} strokeWidth="1.5" />
      </svg>
      {label}
    </span>
  );
}

/** PB3 step 1: interactive money-trail graph. Nodes are focusable buttons; selecting one shows its transfers below. */
export function MoneyTrailGraphPanel({ detail }: { detail: RunDetailResponse }) {
  const graph = trailGraph(detail);
  const markerBase = useId().replace(/:/g, '');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const model = useMemo(() => (graph ? buildTrailModel(graph) : null), [graph]);
  const layout = useMemo(() => (model ? layoutTrail(model) : null), [model]);
  const scope = useMemo(() => (graph ? deriveFreezeScope(graph) : null), [graph]);

  if (!graph || !model || !layout || graph.edges.length === 0) {
    return (
      <Card className="space-y-1 text-sm">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <TriangleAlert className="h-4 w-4 text-danger-solid" aria-hidden="true" />
          Đồ thị truy vết dòng tiền
        </div>
        <p className="type-caption text-ink-muted">
          Chưa có giao dịch dòng tiền hoặc đang đợi hệ thống truy vết xong.
        </p>
      </Card>
    );
  }

  const selected = model.nodes.find((n) => n.id === selectedId) ?? null;
  const frozenIds = new Set((scope?.targets ?? []).map((n) => n.id));
  const displayId = new Map(model.nodes.map((n) => [idKey(n.id), n.id]));
  const idleMarker = `${markerBase}-idle`;
  const activeMarker = `${markerBase}-active`;
  const touchesSelected = (edge: MoneyTrailEdge) =>
    selected !== null && (edge.from_account_id === selected.id || edge.to_account_id === selected.id);

  const toggle = (id: string) => setSelectedId((current) => (current === id ? null : id));
  const onNodeKey = (event: KeyboardEvent<SVGGElement>, id: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle(id);
    }
  };

  return (
    <Card className="space-y-3 text-sm" aria-label="Đồ thị truy vết dòng tiền">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <TriangleAlert className="h-4 w-4 text-danger-solid" aria-hidden="true" />
          Đồ thị truy vết dòng tiền
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill tone="brand" className="tabular-nums">
            Tối đa {graph.depthHops} hop · {graph.withinMinutes} phút
          </Pill>
          <Pill tone="neutral" className="tabular-nums">
            {graph.edges.length} cạnh
          </Pill>
          <Pill tone={graph.flaggedAccountIds.length > 0 ? 'danger' : 'neutral'} className="tabular-nums">
            {graph.flaggedAccountIds.length} ví nguy cơ cao
          </Pill>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="group"
          aria-label={`Đồ thị gồm ${model.nodes.length} ví và ${graph.edges.length} giao dịch. Chọn một ví để xem chi tiết.`}
          className="mx-auto block h-auto w-full"
          style={{ minWidth: Math.round(layout.width * 0.8), maxWidth: layout.width * 1.4 }}
        >
          <defs>
            <marker id={idleMarker} markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
              <path d="M0,0.5 L8.5,4.5 L0,8.5 z" fill={BRAND} fillOpacity="0.5" />
            </marker>
            <marker id={activeMarker} markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
              <path d="M0,0.5 L8.5,4.5 L0,8.5 z" fill={BRAND} />
            </marker>
          </defs>

          {graph.edges.map((edge) => {
            const from = layout.positions.get(displayId.get(idKey(edge.from_account_id)) ?? '');
            const to = layout.positions.get(displayId.get(idKey(edge.to_account_id)) ?? '');
            if (!from || !to) return null;
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const length = Math.hypot(dx, dy) || 1;
            const ux = dx / length;
            const uy = dy / length;
            const x1 = from.x + ux * (NODE_R + 3);
            const y1 = from.y + uy * (NODE_R + 3);
            const x2 = to.x - ux * (NODE_R + 6);
            const y2 = to.y - uy * (NODE_R + 6);
            const active = touchesSelected(edge);
            const label = formatVnd(edge.amount_vnd);
            const labelWidth = label.length * 6.6 + 12;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            return (
              <g key={edge.edge_id}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={BRAND}
                  strokeOpacity={active ? 1 : 0.45}
                  strokeWidth={active ? 2.5 : 1.5}
                  strokeDasharray={edge.device_shared ? '6 4' : undefined}
                  markerEnd={`url(#${active ? activeMarker : idleMarker})`}
                />
                <rect
                  x={mx - labelWidth / 2}
                  y={my - 10}
                  width={labelWidth}
                  height={20}
                  rx={10}
                  fill="#FFFFFF"
                  stroke={active ? BRAND : BRAND_SOFT}
                />
                <text
                  x={mx}
                  y={my + 4}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill={active ? BRAND : INK}
                  className="tabular-nums"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {model.nodes.map((node) => {
            const point = layout.positions.get(node.id);
            if (!point) return null;
            const isSelected = selected?.id === node.id;
            const fill = node.isRoot ? BRAND : node.highRisk ? DANGER : '#FFFFFF';
            const stroke = node.highRisk ? DANGER : BRAND;
            const textFill = node.isRoot || node.highRisk ? '#FFFFFF' : BRAND;
            const displayName = walletDisplayName(node);
            const phoneSuffix = walletPhoneSuffix(node.phone);
            const subLabel = phoneSuffix ? `${walletRoleShort(node)} · ${phoneSuffix}` : walletRoleShort(node);
            const aria = `${displayName}, ${walletRoleShort(node)}${phoneSuffix ? `, SĐT ${phoneSuffix}` : ''}${
              node.riskScore !== null ? `, rủi ro ${node.riskScore} trên 100` : ''
            }${node.flagged ? ', bị gắn cờ' : ''}`;
            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={aria}
                aria-pressed={isSelected}
                onClick={() => toggle(node.id)}
                onKeyDown={(event) => onNodeKey(event, node.id)}
                className="group cursor-pointer outline-none"
              >
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={NODE_R + 6}
                  fill="none"
                  stroke={BRAND_SOFT}
                  strokeWidth="4"
                  className="opacity-0 group-focus-visible:opacity-100"
                />
                {isSelected && <circle cx={point.x} cy={point.y} r={NODE_R + 5} fill="none" stroke={BRAND} strokeWidth="2.5" />}
                <circle cx={point.x} cy={point.y} r={NODE_R} fill={fill} stroke={stroke} strokeWidth="2" />
                <text x={point.x} y={point.y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill={textFill}>
                  {node.isRoot ? 'Gốc' : `F${node.depth}`}
                </text>
                <text
                  x={point.x}
                  y={point.y + NODE_R + 16}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill={INK}
                  stroke="#FFFFFF"
                  strokeWidth="3"
                  paintOrder="stroke"
                >
                  {displayName}
                </text>
                <text
                  x={point.x}
                  y={point.y + NODE_R + 30}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="500"
                  fill="#667085"
                  stroke="#FFFFFF"
                  strokeWidth="3"
                  paintOrder="stroke"
                >
                  {subLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="type-caption flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary" aria-label="Chú giải">
        <LegendDot fill={BRAND} stroke={BRAND} label="Ví gốc / nạn nhân" />
        <LegendDot fill={DANGER} stroke={DANGER} label={`Ví nguy cơ cao (risk ≥ ${HIGH_RISK_THRESHOLD} hoặc gắn cờ)`} />
        <LegendDot fill="#FFFFFF" stroke={BRAND} label="Ví trung gian" />
        <span className="inline-flex items-center gap-1.5">
          <svg width="26" height="8" viewBox="0 0 26 8" aria-hidden="true">
            <line x1="1" y1="4" x2="25" y2="4" stroke={BRAND} strokeWidth="1.5" strokeDasharray="5 3" />
          </svg>
          Chung thiết bị
        </span>
        <span>Nhãn trên cạnh: số tiền chuyển</span>
      </div>

      {selected ? (
        <NodeDetails node={selected} frozenTarget={frozenIds.has(selected.id)} />
      ) : (
        <p className="type-caption text-ink-muted">Chọn một ví trên đồ thị (bấm hoặc dùng phím Tab rồi Enter) để xem chi tiết dòng tiền vào và ra.</p>
      )}
    </Card>
  );
}

function Notice({ tone, icon, children }: { tone: 'danger' | 'warning' | 'neutral'; icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-[13px]',
        tone === 'danger' && 'border-danger-border bg-danger-bg text-danger-text',
        tone === 'warning' && 'border-warning-border bg-warning-bg text-warning-text',
        tone === 'neutral' && 'border-line bg-subtle text-ink-secondary',
      )}
    >
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}

/**
 * PB3 step 2: wallets the emergency freeze would lock. Targets are the flagged accounts of the trace without the
 * traced root (the victim) and without `is_sensitive_flagged` accounts, recomputed from the data in the browser.
 */
export function FreezeScopePanel({ detail }: { detail: RunDetailResponse }) {
  const graph = trailGraph(detail);
  const policy = detail.policyEvaluation;
  const scope = useMemo(() => (graph ? deriveFreezeScope(graph) : null), [graph]);

  return (
    <Card className="space-y-3 text-sm" aria-label="Phạm vi phong tỏa">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <Snowflake className="h-4 w-4 text-danger-solid" aria-hidden="true" />
          Phạm vi khóa ví khẩn cấp
        </div>
        {scope && (
          <Pill tone={scope.targets.length > 0 ? 'danger' : 'neutral'} className="tabular-nums">
            {scope.targets.length} ví sẽ bị khóa chiều tiền ra
          </Pill>
        )}
      </div>

      {!graph || !scope ? (
        <p className="type-caption text-ink-muted">Chưa có kết quả truy vết nên chưa xác định được phạm vi khóa ví.</p>
      ) : scope.targets.length === 0 ? (
        <Notice tone="warning" icon={<Ban className="h-4 w-4" aria-hidden="true" />}>
          <div className="font-semibold">Không có ví đủ điều kiện phong tỏa</div>
          <div>
            Đồ thị không có ví đích nguy cơ cao nào ngoài ví nạn nhân và các tài khoản được bảo vệ, nên không có gì để
            khóa.
          </div>
          {(policy?.blockers ?? []).map((blocker) => (
            <div key={blocker} className="font-medium">
              Policy: {blocker}
            </div>
          ))}
        </Notice>
      ) : (
        <ul className="space-y-1.5">
          {scope.targets.map((node) => (
            <li
              key={node.id}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-danger-border bg-surface px-3 py-2"
            >
              <span className="min-w-0">
                <span className="block break-all font-mono text-[13px] font-semibold text-ink">{node.id}</span>
                <span className="type-caption text-ink-muted">
                  Hop F{node.depth} · nhận <span className="tabular-nums">{formatVnd(node.receivedVnd)}</span>
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <Pill tone={riskTone(node.riskScore)} className="tabular-nums">
                  Rủi ro {node.riskScore ?? '—'}/100
                </Pill>
                <Pill tone="danger">Đã đánh dấu khóa chiều ra</Pill>
              </span>
            </li>
          ))}
        </ul>
      )}

      {scope && scope.excluded.length > 0 && (
        <div className="space-y-1.5">
          <div className="type-caption font-semibold text-ink-muted">Loại khỏi phạm vi (không bao giờ phong tỏa)</div>
          <ul className="space-y-1.5">
            {scope.excluded.map((item) => (
              <li
                key={`${item.reason}:${item.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle px-3 py-2"
              >
                <span className="break-all font-mono text-[13px] text-ink-secondary">{item.id}</span>
                <Pill tone={item.reason === 'ROOT_VICTIM' ? 'brand' : 'warning'}>
                  {item.reason === 'ROOT_VICTIM' ? 'Ví nạn nhân (gốc truy vết)' : 'Tài khoản nhạy cảm (NĐ 13/2023)'}
                </Pill>
              </li>
            ))}
          </ul>
        </div>
      )}

      {policy && (
        <p className="type-caption text-ink-secondary">
          <span className="font-semibold text-ink">Khuyến nghị xử lý: </span>
          {policy.recommendedAction}
        </p>
      )}

      <div className="type-caption space-y-1 rounded-xl border border-line bg-subtle px-3 py-2 text-ink-secondary">
        <p>
          Hệ thống chỉ khóa <span className="font-semibold text-ink">chiều tiền ra</span> của ví đích có điểm rủi ro từ{' '}
          {HIGH_RISK_THRESHOLD} trở lên hoặc bị gắn cờ, và có thể mở lại sau xác minh. Ví nạn nhân và tài khoản được
          bảo vệ đặc biệt không bao giờ bị khóa.
        </p>
        <p>Hệ thống không tự khóa ví: cần Risk Ops Hội sở xác nhận 1 chạm.</p>
      </div>
    </Card>
  );
}

/** Legacy composition (case detail pane): the graph followed by the freeze scope. */
export function MoneyTrailGraphView({ detail }: { detail: RunDetailResponse }) {
  return (
    <div className="space-y-3">
      <MoneyTrailGraphPanel detail={detail} />
      <FreezeScopePanel detail={detail} />
    </div>
  );
}
