import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@client/lib/cx';

/**
 * The single overlay implementation behind Modal, BottomSheet and Drawer.
 * - Portals to document.body at z-index var(--z-overlay) (60) with the shared blurred backdrop.
 * - Escape closes the topmost overlay only; optional backdrop click closes.
 * - Moves focus to the first safe control, traps Tab inside the panel, restores focus on close.
 * - Locks body scroll while at least one overlay is open.
 */

export type OverlayPlacement = 'center' | 'bottom' | 'right';

export interface OverlayProps {
  open: boolean;
  onClose: () => void;
  placement: OverlayPlacement;
  /** Closes when the backdrop is clicked. Default true. */
  closeOnBackdropClick?: boolean;
  /** Closes on Escape. Default true. */
  closeOnEscape?: boolean;
  /** Id of the element that titles the dialog (`aria-labelledby`). */
  labelledBy?: string;
  /** Accessible name when there is no visible title (`aria-label`). */
  ariaLabel?: string;
  /** Id of the element that describes the dialog (`aria-describedby`). */
  describedBy?: string;
  /** Element to focus on open. Default: first safe control, see `findInitialFocus`. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Alignment classes for the full-screen flex container. */
  containerClassName?: string;
  /** Classes for the dialog panel. */
  panelClassName?: string;
  panelStyle?: CSSProperties;
  children: ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isVisible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0;
}

function focusableIn(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute('aria-disabled') !== 'true' && isVisible(el),
  );
}

/**
 * First safe control: an element marked `data-autofocus`, otherwise the first focusable element that is not marked
 * `data-destructive` (Button sets it for the danger variant), otherwise the panel itself.
 */
function findInitialFocus(panel: HTMLElement): HTMLElement {
  const marked = panel.querySelector<HTMLElement>('[data-autofocus]');
  if (marked) return marked;
  const safe = focusableIn(panel).find((el) => !el.hasAttribute('data-destructive'));
  return safe ?? panel;
}

/* ---- shared state: stack of open overlays (Escape goes to the top one) and body scroll lock ---- */

const overlayStack: symbol[] = [];
let scrollLocks = 0;
let savedOverflow = '';
let savedPaddingRight = '';

function lockBodyScroll() {
  if (scrollLocks === 0) {
    const { body, documentElement } = document;
    savedOverflow = body.style.overflow;
    savedPaddingRight = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth + (parseFloat(getComputedStyle(body).paddingRight) || 0)}px`;
    }
    body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
}

function unlockBodyScroll() {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) {
    document.body.style.overflow = savedOverflow;
    document.body.style.paddingRight = savedPaddingRight;
  }
}

function OverlayContent({
  onClose,
  placement,
  closeOnBackdropClick = true,
  closeOnEscape = true,
  labelledBy,
  ariaLabel,
  describedBy,
  initialFocusRef,
  containerClassName,
  panelClassName,
  panelStyle,
  children,
}: Omit<OverlayProps, 'open'>) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  const initialFocusRefRef = useRef(initialFocusRef);

  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscapeRef.current = closeOnEscape;
    initialFocusRefRef.current = initialFocusRef;
  });

  // Mount only: scroll lock, stack registration, Escape handling, focus in and focus restore.
  useEffect(() => {
    const id = Symbol('overlay');
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    overlayStack.push(id);
    lockBodyScroll();

    const panel = panelRef.current;
    if (panel) {
      (initialFocusRefRef.current?.current ?? findInitialFocus(panel)).focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (overlayStack[overlayStack.length - 1] !== id || !closeOnEscapeRef.current) return;
      event.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = overlayStack.indexOf(id);
      if (index !== -1) overlayStack.splice(index, 1);
      unlockBodyScroll();
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, []);

  const trapTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = focusableIn(panel);
    if (items.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      className={cx('fixed inset-0 flex', containerClassName)}
      style={{ zIndex: 'var(--z-overlay)' }}
      data-overlay-placement={placement}
    >
      <div
        className="overlay-backdrop"
        aria-hidden="true"
        onClick={closeOnBackdropClick ? () => onCloseRef.current() : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : ariaLabel}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={trapTab}
        className={cx('relative z-[61] outline-none', panelClassName)}
        style={panelStyle}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Renders nothing while closed; every open/close cycle mounts a fresh panel (and replays the 180ms animation). */
export function Overlay({ open, ...rest }: OverlayProps) {
  if (!open) return null;
  return <OverlayContent {...rest} />;
}
