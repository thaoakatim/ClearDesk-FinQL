import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Bot, Cog, Crosshair, SkipBack, Smartphone, UserRound, type LucideIcon } from 'lucide-react';
import { Button } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { layoutTrace, TRACE_NODE_H, TRACE_NODE_W } from './trace-layout';
import { currentBadgeLabel, describeNodeAria, describeNodeTiming } from './trace-narrative';
import {
  TRACE_LANE_HINTS,
  TRACE_STATUS_LABELS,
  type TraceActor,
  type TraceEdgeKind,
  type TraceModel,
  type TraceNode,
  type TraceStatus,
} from './trace-types';
import { edgeVisual, EDGE_LEGEND, nodeVisual, STATUS_LEGEND, visualOfEdgeKind, visualOfStatus } from './trace-visuals';

/** Width of the column of row names on the left, which stays in view while the diagram scrolls sideways. */
const LANE_LABEL_W = 88;

const LANE_ICON: Readonly<Record<TraceActor, LucideIcon>> = {
  SYSTEM: Cog,
  AI: Bot,
  STAFF: UserRound,
  CUSTOMER: Smartphone,
};

const EDGE_KINDS: readonly TraceEdgeKind[] = ['SEQUENCE', 'DEPENDS', 'DECISION', 'ESCALATION', 'COMPENSATE'];

/** A person who asked the system for less motion gets a jump instead of a glide. */
function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The nearest ancestor that really scrolls up and down (the drawer, or the tab panel of the assistant pane). */
function verticalScrollParent(element: Element): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight + 1) return parent;
  }
  return null;
}

/** Scrolls the page of the diagram down just enough that element is not cut off by the bottom edge of what is on screen. */
function revealAboveBottomEdge(element: Element, margin: number, smooth: boolean): void {
  const parent = verticalScrollParent(element);
  if (!parent) return;
  const overshoot = element.getBoundingClientRect().bottom - (parent.getBoundingClientRect().bottom - margin);
  if (overshoot > 0) parent.scrollBy({ top: overshoot, behavior: smooth ? 'smooth' : 'auto' });
}

/** Fade at the edge of the frame that tells a person there is more to see in that direction. */
const FADE_LEFT = { background: 'linear-gradient(to right, var(--color-surface), rgb(255 255 255 / 0))' };
const FADE_RIGHT = { background: 'linear-gradient(to left, var(--color-surface), rgb(255 255 255 / 0))' };

export interface TraceDiagramProps {
  model: TraceModel;
  /** Id of the card whose detail is open. */
  selectedId: string | null;
  onSelect: (id: string) => void;
  className?: string;
}

interface ScrollState {
  /** Part of the diagram is hidden on the left (the earlier cards). */
  hiddenLeft: boolean;
  /** Part of the diagram is hidden on the right (the later cards). */
  hiddenRight: boolean;
}

/**
 * The trace of a ticket as a picture: one 168 x 72 card per job, step, staff decision or wait, arrows from left to right
 * for the order they ran in, one row per who did it (Hệ thống, AI, Nhân viên, Khách). Each card shows its name, its code,
 * the time it started and how long it took (or waited). The card the ticket is at carries a tag ("Đang ở đây") and a ring.
 *
 * Drawn as one SVG at its natural size inside a frame that scrolls sideways, like the money-trail graph; the text of a
 * card is HTML inside a `foreignObject` so the browser wraps it. Every card is a button: click, or Tab then Enter or Space.
 * The frame opens on the card that went wrong, else the card the ticket is at; a fade at its edges, and two buttons
 * ("Về đầu", "Đến ô đang ở đây"), tell a person that there is more to the left or the right.
 */
export function TraceDiagram({ model, selectedId, onSelect, className }: TraceDiagramProps) {
  const layout = useMemo(() => layoutTrace(model), [model]);
  const markerBase = useId().replace(/:/g, '');
  const frameRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(layout);
  const scrolledRun = useRef<string | null>(null);
  const [scroll, setScroll] = useState<ScrollState>({ hiddenLeft: false, hiddenRight: false });

  useLayoutEffect(() => {
    layoutRef.current = layout;
  });

  const measure = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const hiddenLeft = frame.scrollLeft > 4;
    const hiddenRight = frame.scrollLeft + frame.clientWidth < frame.scrollWidth - 4;
    setScroll((previous) => (previous.hiddenLeft === hiddenLeft && previous.hiddenRight === hiddenRight ? previous : { hiddenLeft, hiddenRight }));
  }, []);

  /** Scrolls the frame sideways so that a card is in the middle (as far as the diagram allows); no card means the start. */
  const scrollSideways = useCallback((nodeId: string | null, smooth: boolean) => {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = nodeId ? layoutRef.current.nodes[nodeId] : undefined;
    const left = rect ? Math.max(0, rect.x + rect.w / 2 - frame.clientWidth / 2) : 0;
    frame.scrollTo({ left, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
  }, []);

  /** A card in a row far down can sit below the edge of the screen: scrolls the page up just enough to show it. */
  const revealCard = useCallback((nodeId: string | null) => {
    const frame = frameRef.current;
    const card = frame && nodeId ? frame.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`) : null;
    if (card) revealAboveBottomEdge(card, 16, !prefersReducedMotion());
  }, []);

  const goToCurrent = useCallback(() => {
    scrollSideways(model.currentNodeId, true);
    revealCard(model.currentNodeId);
  }, [model.currentNodeId, scrollSideways, revealCard]);

  // Open on the card that went wrong, else (while the ticket goes on) on the one it is at, else (a ticket that finished
  // without trouble) at the start; do it again when that card changes or another ticket is opened. A rebuild of the model
  // that keeps the same card (the clock ticking) never moves the frame, so it does not fight the person who is scrolling.
  // The sideways move happens before the first paint (no flash of the start); the move up and down waits for the layout
  // to settle (the bar with the scroll buttons appears once the frame is measured).
  const failedId = model.nodes.find((n) => n.status === 'FAILED')?.id ?? null;
  const focusId = failedId ?? (model.finished ? null : model.currentNodeId);
  const runId = model.run.runId;
  useLayoutEffect(() => {
    scrollSideways(focusId, scrolledRun.current === runId);
    scrolledRun.current = runId;
  }, [focusId, runId, scrollSideways]);
  useEffect(() => {
    if (focusId === null) return undefined;
    const timer = window.setTimeout(() => revealCard(focusId), 150);
    return () => window.clearTimeout(timer);
  }, [focusId, runId, revealCard]);
  // Fade and buttons follow the scroll position and the width of the frame.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [measure, layout.width]);

  const markerId = (key: string) => `${markerBase}-${key}`;
  const selectedTouches = (from: string, to: string) => selectedId !== null && (from === selectedId || to === selectedId);

  const onKey = (event: KeyboardEvent<SVGGElement>, id: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(id);
    }
  };

  const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
  const badge = currentBadgeLabel(model);
  const badgeWidth = badge.length * 6.2 + 18;
  const overflow = scroll.hiddenLeft || scroll.hiddenRight;
  const current = model.currentNodeId ? layout.nodes[model.currentNodeId] : undefined;

  return (
    <div className={cx('space-y-1.5', className)}>
      {overflow && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="type-caption text-ink-muted">
            {scroll.hiddenLeft && scroll.hiddenRight
              ? 'Còn ô ở cả hai bên: kéo ngang để xem hết sơ đồ.'
              : scroll.hiddenLeft
                ? 'Còn các ô phía trước ở bên trái: kéo ngang hoặc bấm "Về đầu".'
                : 'Còn các ô phía sau ở bên phải: kéo ngang để xem tiếp.'}
          </p>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-[12px]"
              disabled={!scroll.hiddenLeft}
              leftIcon={<SkipBack aria-hidden="true" className="size-3.5" />}
              onClick={() => scrollSideways(null, true)}
            >
              Về đầu
            </Button>
            {current && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-[12px]"
                leftIcon={<Crosshair aria-hidden="true" className="size-3.5" />}
                onClick={goToCurrent}
              >
                {model.finished ? 'Đến ô cuối cùng' : 'Đến ô đang ở đây'}
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="relative flex overflow-hidden rounded-xl border border-line bg-surface">
        <div className="relative shrink-0 border-r border-line bg-surface" style={{ width: LANE_LABEL_W, height: layout.height }}>
          {layout.lanes.map((lane, i) => {
            const Icon = LANE_ICON[lane.actor];
            return (
              <div
                key={lane.actor}
                title={TRACE_LANE_HINTS[lane.actor]}
                className={cx(
                  'absolute inset-x-0 flex flex-col items-start justify-center gap-0.5 px-2.5 text-[12px] font-semibold text-ink-secondary',
                  i % 2 === 0 ? 'bg-subtle' : 'bg-surface',
                )}
                style={{ top: lane.y, height: lane.height }}
              >
                <Icon aria-hidden="true" className="size-4 text-ink-muted" />
                <span>{lane.label}</span>
              </div>
            );
          })}
        </div>

        <div ref={frameRef} onScroll={measure} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
          <svg
            width={layout.width}
            height={layout.height}
            role="group"
            aria-label={`Sơ đồ truy vết gồm ${model.nodes.length} ô. Dùng phím Tab để chuyển giữa các ô và phím Enter để xem chi tiết một ô.`}
            className="block max-w-none"
          >
            <defs>
              {EDGE_KINDS.map((kind) => (
                <marker key={kind} id={markerId(kind)} markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M0,1 L9.5,5 L0,9 z" className={visualOfEdgeKind(kind).head} />
                </marker>
              ))}
              <marker id={markerId('FUTURE')} markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
                <path d="M0,1 L9.5,5 L0,9 z" className={edgeVisual('SEQUENCE', 'PENDING').head} />
              </marker>
            </defs>

            {layout.lanes.map((lane, i) => (
              <rect key={lane.actor} x={0} y={lane.y} width={layout.width} height={lane.height} className={i % 2 === 0 ? 'fill-subtle' : 'fill-surface'} />
            ))}

            {/* The ring round the current card sits under the arrows, so an arrow into that card keeps its head. */}
            {model.nodes
              .filter((n) => n.isCurrent)
              .map((n) => {
                const rect = layout.nodes[n.id];
                if (!rect) return null;
                const open = n.status === 'RUNNING' || n.status === 'WAITING';
                return (
                  <rect
                    key={`ring:${n.id}`}
                    aria-hidden="true"
                    x={rect.x - 5}
                    y={rect.y - 5}
                    width={TRACE_NODE_W + 10}
                    height={TRACE_NODE_H + 10}
                    rx={17}
                    className={cx('fill-none stroke-momo-pink-minus1', open && 'motion-safe:animate-pulse')}
                    strokeWidth={5}
                  />
                );
              })}

            <g aria-hidden="true">
              {layout.edges.map((edge) => {
                const target = nodeById.get(edge.to);
                const visual = edgeVisual(edge.kind, target?.status ?? 'DONE');
                const future = target?.status === 'PENDING' || target?.status === 'SKIPPED';
                const active = selectedTouches(edge.from, edge.to);
                return (
                  <path
                    key={`${edge.from}>${edge.to}`}
                    d={edge.path}
                    fill="none"
                    className={visual.stroke}
                    strokeWidth={active ? visual.width + 0.75 : visual.width}
                    strokeDasharray={visual.dash}
                    strokeLinecap="round"
                    opacity={active || selectedId === null ? 1 : 0.7}
                    markerEnd={`url(#${markerId(future ? 'FUTURE' : edge.kind)})`}
                  />
                );
              })}
              {layout.edges.map((edge) => {
                if (edge.label === null) return null;
                const width = edge.label.length * 5.9 + 14;
                return (
                  <g key={`label:${edge.from}>${edge.to}`}>
                    <rect x={edge.labelX - width / 2} y={edge.labelY - 9} width={width} height={18} rx={9} className="fill-surface stroke-line-strong" strokeWidth={1} />
                    <text x={edge.labelX} y={edge.labelY + 4} textAnchor="middle" className="fill-ink-secondary" fontSize="11" fontWeight="600">
                      {edge.label}
                    </text>
                  </g>
                );
              })}
            </g>

            {model.nodes.map((node) => {
              const rect = layout.nodes[node.id];
              if (!rect) return null;
              const timing = describeNodeTiming(node, model.now);
              return (
                <NodeCard
                  key={node.id}
                  node={node}
                  x={rect.x}
                  y={rect.y}
                  selected={node.id === selectedId}
                  ariaLabel={describeNodeAria(node, model)}
                  clock={timing.clock}
                  span={timing.span}
                  badge={node.isCurrent ? { label: badge, width: badgeWidth } : null}
                  onSelect={() => onSelect(node.id)}
                  onKeyDown={(event) => onKey(event, node.id)}
                />
              );
            })}
          </svg>
        </div>

        {scroll.hiddenLeft && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-8" style={{ left: LANE_LABEL_W, ...FADE_LEFT }} />
        )}
        {scroll.hiddenRight && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8" style={FADE_RIGHT} />}
      </div>
    </div>
  );
}

interface NodeCardProps {
  node: TraceNode;
  x: number;
  y: number;
  selected: boolean;
  ariaLabel: string;
  clock: string;
  span: string;
  badge: { label: string; width: number } | null;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent<SVGGElement>) => void;
}

function NodeCard({ node, x, y, selected, ariaLabel, clock, span, badge, onSelect, onKeyDown }: NodeCardProps) {
  const visual = nodeVisual(node);
  const Icon = visual.Icon;
  return (
    <g data-node-id={node.id} role="button" tabIndex={0} aria-label={ariaLabel} aria-pressed={selected} onClick={onSelect} onKeyDown={onKeyDown} className="group cursor-pointer outline-none">
      <rect
        x={x - 4}
        y={y - 4}
        width={TRACE_NODE_W + 8}
        height={TRACE_NODE_H + 8}
        rx={16}
        className="fill-none stroke-momo-pink-minus1 opacity-0 group-focus-visible:opacity-100"
        strokeWidth={4}
      />
      {selected && (
        <rect x={x - 3} y={y - 3} width={TRACE_NODE_W + 6} height={TRACE_NODE_H + 6} rx={15} className="fill-none stroke-momo-pink-plus2" strokeWidth={2.5} />
      )}
      <rect
        x={x}
        y={y}
        width={TRACE_NODE_W}
        height={TRACE_NODE_H}
        rx={12}
        className={cx(visual.fill, visual.stroke, 'transition-colors group-hover:fill-canvas')}
        strokeWidth={visual.strokeWidth}
        strokeDasharray={visual.dash}
      />
      <foreignObject x={x} y={y} width={TRACE_NODE_W} height={TRACE_NODE_H}>
        <div className="flex h-full select-none flex-col justify-between px-2.5 py-1.5">
          <div className="flex items-start gap-1">
            <span className="line-clamp-2 min-w-0 flex-1 break-words text-[12px] font-semibold leading-[15px] text-ink">{node.label}</span>
            <Icon aria-hidden="true" className={cx('mt-px size-3.5 shrink-0', visual.iconClass, visual.spin && 'motion-safe:animate-spin')} />
          </div>
          <div className="flex items-center justify-between gap-1.5 whitespace-nowrap leading-3">
            <span className="min-w-0 truncate font-mono text-[10px] text-ink-muted">{node.displayId}</span>
            {clock !== '' && <span className="shrink-0 text-[10.5px] tabular-nums text-ink-muted">{clock}</span>}
          </div>
          <div className={cx('truncate whitespace-nowrap text-[11px] font-semibold leading-[14px]', visual.spanText)}>{span}</div>
        </div>
      </foreignObject>
      {badge && (
        <g aria-hidden="true" className="pointer-events-none">
          <rect x={x + 10} y={y - 12} width={badge.width} height={18} rx={9} className="fill-momo-pink-plus2" />
          <text x={x + 10 + badge.width / 2} y={y + 0.5} textAnchor="middle" className="fill-white" fontSize="10.5" fontWeight="700">
            {badge.label}
          </text>
        </g>
      )}
    </g>
  );
}

/* ------------------------------------------------------------------ legend */

function StatusSwatch({ status }: { status: TraceStatus }) {
  const visual = visualOfStatus(status);
  return (
    <svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true" className="shrink-0">
      <rect x="1" y="1" width="18" height="12" rx="4" className={cx(visual.fill, visual.stroke)} strokeWidth={visual.strokeWidth} strokeDasharray={visual.dash} />
    </svg>
  );
}

function ArrowSwatch({ kind }: { kind: TraceEdgeKind }) {
  const visual = visualOfEdgeKind(kind);
  return (
    <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden="true" className="shrink-0">
      <line x1="1" y1="5" x2="19" y2="5" className={visual.stroke} strokeWidth={visual.width} strokeDasharray={visual.dash} strokeLinecap="round" />
      <path d="M17,1.5 L25,5 L17,8.5 z" className={visual.head} />
    </svg>
  );
}

/** Colours of the cards and the kinds of arrow that appear in this diagram, with the tag of the current card. */
export function TraceLegend({ model }: { model: TraceModel }) {
  const kinds = new Set(model.edges.map((e) => e.kind));
  const statuses = new Set<TraceStatus>(model.nodes.map((n) => n.status));
  const hasLink = model.nodes.some((n) => n.kind === 'PARENT_RUN' || n.kind === 'CHILD_RUN');
  return (
    <div aria-label="Chú giải" role="group" className="type-caption space-y-1.5 text-ink-secondary">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {STATUS_LEGEND.filter((status) => statuses.has(status) || status === 'DONE').map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <StatusSwatch status={status} />
            {TRACE_STATUS_LABELS[status]}
          </span>
        ))}
        {hasLink && (
          <span className="inline-flex items-center gap-1.5">
            <svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true" className="shrink-0">
              <rect x="1" y="1" width="18" height="12" rx="4" className="fill-momo-pink-minus2 stroke-momo-pink-plus1" strokeWidth={1.5} />
            </svg>
            Ticket liên quan
          </span>
        )}
        {model.currentNodeId !== null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded-full bg-momo-pink-plus2 px-2 py-0.5 text-[10.5px] font-bold text-white">{currentBadgeLabel(model)}</span>
            Việc đang xử lý hoặc vừa xong gần nhất
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {EDGE_LEGEND.filter((item) => kinds.has(item.kind)).map((item) => (
          <span key={item.kind} className="inline-flex items-center gap-1.5">
            <ArrowSwatch kind={item.kind} />
            {item.label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="shrink-0 whitespace-nowrap rounded-full border border-line-strong bg-surface px-1.5 py-px text-[10.5px] font-semibold text-ink-secondary">Chờ 1 phút</span>
          Thời gian chờ giữa hai việc (chỉ hiện khi quá 5 giây)
        </span>
      </div>
    </div>
  );
}
