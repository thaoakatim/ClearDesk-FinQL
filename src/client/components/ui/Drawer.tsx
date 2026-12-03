import { cx } from '@client/lib/cx';
import { Overlay } from './Overlay';
import type { OverlayShellProps } from './Modal';

export type DrawerProps = OverlayShellProps;

/** Right slide-over: 520px wide from 768px up, 100vw on mobile, full height, 180ms slide-in. */
export function Drawer({ className, children, ...overlay }: DrawerProps) {
  return (
    <Overlay
      {...overlay}
      placement="right"
      containerClassName="justify-end"
      panelClassName={cx(
        'flex h-dvh w-screen max-w-full flex-col overflow-y-auto bg-surface shadow-modal animate-momo-slide-in-right md:w-[min(520px,100vw)]',
        className,
      )}
    >
      {children}
    </Overlay>
  );
}
