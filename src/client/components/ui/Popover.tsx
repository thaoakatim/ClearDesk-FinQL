import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@client/lib/cx';
import { placePopover } from './popover-position';

/**
 * Non-modal panel that hangs under an anchor element (the bell on the Home header).
 * - No backdrop and no scroll lock: the page behind stays usable.
 * - Closes on a press outside the panel and the anchor, on Escape, and when focus moves outside (Tab away).
 *   A press on the anchor itself is left to the anchor's own click handler, so it can toggle the popover.
 * - Moves focus into the panel when it opens and gives it back to the anchor when it closes.
 * - Portals to document.body at z-index var(--z-popover) (55): above the navigation, below modal overlays.
 * Below the `lg` breakpoint callers show a `BottomSheet` instead (see hub/NotificationPopover.tsx).
 */

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /** The element the panel hangs from. Presses on it never count as "outside". */
  anchorRef: RefObject<HTMLElement | null>;
  /** `end` lines the panel's right edge up with the anchor's right edge (default), `start` the left edges. */
  align?: 'start' | 'end';
  /** Panel width in px, capped to the viewport. Default 380. */
  width?: number;
  /** Id of the element that titles the panel (`aria-labelledby`). */
  labelledBy?: string;
  /** Accessible name when there is no visible title. */
  ariaLabel?: string;
  /** Extra classes for the panel. It has no padding by default. */
  className?: string;
  children: ReactNode;
}

function PopoverContent({
  onClose,
  anchorRef,
  align = 'end',
  width = 380,
  labelledBy,
  ariaLabel,
  className,
  children,
}: Omit<PopoverProps, 'open'>) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // The placement is written straight to the element before the first paint. That avoids a hidden first
  // frame (a hidden element cannot take focus) and an extra render.
  useLayoutEffect(() => {
    const place = () => {
      const panel = panelRef.current;
      const anchor = anchorRef.current;
      if (!panel || !anchor) return;
      const spot = placePopover(
        anchor.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight },
        { width, align },
      );
      panel.style.top = `${spot.top}px`;
      panel.style.left = `${spot.left}px`;
      panel.style.width = `${spot.width}px`;
      panel.style.maxHeight = `${spot.maxHeight}px`;
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchorRef, align, width]);

  // Mount only: focus in, dismissal listeners and focus back to the anchor.
  useEffect(() => {
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    panel?.focus({ preventScroll: true });

    const isInside = (target: EventTarget | null): boolean =>
      target instanceof Node && (panel?.contains(target) === true || anchor?.contains(target) === true);

    const handlePointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) onCloseRef.current();
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (!isInside(event.target)) onCloseRef.current();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A modal overlay on top of the page owns Escape.
      if (document.querySelector('[data-overlay-placement]')) return;
      onCloseRef.current();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleKeyDown);
      // Focus was inside the panel (or lost with it): hand it back to the anchor. If the user pressed another
      // control, that control already has focus and is left alone.
      const active = document.activeElement;
      if ((active === null || active === document.body) && anchor?.isConnected) {
        anchor.focus({ preventScroll: true });
      }
    };
  }, [anchorRef]);

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : ariaLabel}
      tabIndex={-1}
      className={cx(
        'fixed overflow-y-auto overscroll-contain rounded-card border border-line bg-surface shadow-modal outline-none animate-momo-scale-in',
        align === 'end' ? 'origin-top-right' : 'origin-top-left',
        className,
      )}
      style={{ zIndex: 'var(--z-popover)' }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Renders nothing while closed; every open/close cycle mounts a fresh panel. */
export function Popover({ open, ...rest }: PopoverProps) {
  if (!open) return null;
  return <PopoverContent {...rest} />;
}
