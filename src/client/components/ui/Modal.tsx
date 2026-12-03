import type { ReactNode } from 'react';
import { cx } from '@client/lib/cx';
import { Overlay, type OverlayProps } from './Overlay';

/** Props shared by Modal, BottomSheet and Drawer. */
export interface OverlayShellProps
  extends Pick<
    OverlayProps,
    'open' | 'onClose' | 'closeOnBackdropClick' | 'closeOnEscape' | 'labelledBy' | 'ariaLabel' | 'describedBy' | 'initialFocusRef'
  > {
  /** Extra classes for the dialog panel (padding, overflow). The panel has no padding by default. */
  className?: string;
  children: ReactNode;
}

export interface ModalProps extends OverlayShellProps {
  /** Panel width in px, capped at 92vw. Default 440. */
  width?: number;
}

/**
 * Centered dialog: radius 20, white surface, blurred backdrop, 180ms scale-in.
 * Supply `labelledBy` (id of your title) or `ariaLabel`. Mark the safe control with `data-autofocus`
 * when the first focusable element is not the one to focus.
 */
export function Modal({ width = 440, className, children, ...overlay }: ModalProps) {
  return (
    <Overlay
      {...overlay}
      placement="center"
      containerClassName="items-center justify-center p-4"
      panelClassName={cx(
        'max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-modal bg-surface shadow-modal animate-momo-scale-in',
        className,
      )}
      panelStyle={{ maxWidth: `min(${width}px, 92vw)` }}
    >
      {children}
    </Overlay>
  );
}
