/**
 * Pure placement math of `Popover` (no DOM): where a panel that hangs under an anchor goes inside the viewport.
 * Unit-tested in tests/client-popover.test.ts.
 */

export interface PopoverAnchorRect {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PopoverViewport {
  width: number;
  height: number;
}

export interface PopoverPlacementOptions {
  /** Preferred panel width in px. It shrinks to fit the viewport. */
  width: number;
  /** `end` lines the panel's right edge up with the anchor's right edge, `start` lines the left edges up. */
  align: 'start' | 'end';
  /** Space between the anchor and the panel. Default 8. */
  gap?: number;
  /** Space kept to every viewport edge. Default 8. */
  margin?: number;
  /** The panel never gets shorter than this, even when the anchor sits low in the viewport. Default 160. */
  minHeight?: number;
}

export interface PopoverPlacement {
  /** Fixed-position offsets and size, in px. */
  top: number;
  left: number;
  width: number;
  /** The panel scrolls inside this height. */
  maxHeight: number;
}

export function placePopover(
  anchor: PopoverAnchorRect,
  viewport: PopoverViewport,
  options: PopoverPlacementOptions,
): PopoverPlacement {
  const gap = options.gap ?? 8;
  const margin = options.margin ?? 8;
  const minHeight = options.minHeight ?? 160;

  const width = Math.max(0, Math.min(options.width, viewport.width - margin * 2));
  const wantedLeft = options.align === 'end' ? anchor.right - width : anchor.left;
  const farthestLeft = Math.max(margin, viewport.width - margin - width);
  const left = Math.min(Math.max(wantedLeft, margin), farthestLeft);

  const top = anchor.bottom + gap;
  const maxHeight = Math.max(minHeight, viewport.height - top - margin);

  return { top, left, width, maxHeight };
}
