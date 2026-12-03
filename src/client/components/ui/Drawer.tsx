import type { CSSProperties } from 'react';
import { cx } from '@client/lib/cx';
import { Overlay } from './Overlay';
import type { OverlayShellProps } from './Modal';

export interface DrawerProps extends OverlayShellProps {
  /** Panel width in px from 768px up, never wider than the screen. Default 520. Below 768px the panel is 100vw. */
  width?: number;
}

export const DRAWER_DEFAULT_WIDTH = 520;

/** Right slide-over: `width` px wide (default 520) from 768px up, 100vw on mobile, full height, 180ms slide-in. */
export function Drawer({ width = DRAWER_DEFAULT_WIDTH, className, children, ...overlay }: DrawerProps) {
  return (
    <Overlay
      {...overlay}
      placement="right"
      containerClassName="justify-end"
      panelClassName={cx(
        'flex h-dvh w-screen max-w-full flex-col overflow-y-auto bg-surface shadow-modal animate-momo-slide-in-right md:w-[min(var(--drawer-width),100vw)]',
        className,
      )}
      panelStyle={{ '--drawer-width': `${width}px` } as CSSProperties}
    >
      {children}
    </Overlay>
  );
}
